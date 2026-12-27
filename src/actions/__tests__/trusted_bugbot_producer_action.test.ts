import * as github from '@actions/github';
import * as core from '@actions/core';
import { runTrustedBugbotProducerAction } from '../trusted_bugbot_producer_action';
import { readTrustedBugbotProducerAuthority } from '../../infrastructure/bugbot/verification_rollout_authority_adapter';
import { readTrustedProducerTarget } from '../../infrastructure/github/github_bugbot_trusted_producer_target';
import { createPullRequestUseCaseCompositionRoot } from '../../infrastructure/composition/pull_request_use_case_composition_root';
import { createCopilotEvidenceCompositionRoot } from '../../infrastructure/composition/copilot_evidence_composition_root';
import { buildCopilotEvidence } from '../../application/policies/copilot_evidence_policy';
import { buildGithubActionExecution } from '../github_action_execution';
import { readGithubActionAiInputs } from '../github_action_ai_inputs';
import { prepareGithubAgentRuntime } from '../github_action_runtime';
import { buildAgentTasksFromInputs } from '../agent_input_builder';
import { resolveBugbotShadowConfiguration } from '../../application/policies/bugbot_shadow_configuration_policy';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

jest.mock('@actions/github', () => ({ context: { eventName: 'workflow_run', ref: 'refs/heads/master',
  actor: 'maintainer', repo: { owner: 'owner', repo: 'repo' }, payload: {} }, getOctokit: jest.fn() }));
jest.mock('@actions/core', () => ({ summary: { addRaw: jest.fn(), write: jest.fn() } }));
jest.mock('../github_action_input', () => ({ getGithubActionInput: jest.fn((name: string) => name === 'token' ? 'pat' : '') }));
jest.mock('../../infrastructure/bugbot/verification_rollout_authority_adapter', () => ({ readTrustedBugbotProducerAuthority: jest.fn() }));
jest.mock('../../infrastructure/github/github_bugbot_trusted_producer_target', () => ({ readTrustedProducerTarget: jest.fn() }));
jest.mock('../../infrastructure/composition/pull_request_use_case_composition_root', () => ({ createPullRequestUseCaseCompositionRoot: jest.fn() }));
jest.mock('../../infrastructure/composition/copilot_evidence_composition_root', () => ({ createCopilotEvidenceCompositionRoot: jest.fn() }));
jest.mock('../../application/policies/copilot_evidence_policy', () => ({ buildCopilotEvidence: jest.fn() }));
jest.mock('../github_action_execution', () => ({ buildGithubActionExecution: jest.fn(), readGithubActionSingleAction: jest.fn() }));
jest.mock('../github_action_ai_inputs', () => ({ readGithubActionAiInputs: jest.fn() }));
jest.mock('../github_action_runtime', () => ({ prepareGithubAgentRuntime: jest.fn() }));
jest.mock('../agent_input_builder', () => ({ buildAgentTasksFromInputs: jest.fn() }));
jest.mock('../github_event_inputs', () => ({ buildGithubActionEventInputs: jest.fn(() => ({})) }));
jest.mock('../../infrastructure/composition/project_board_composition_root', () => ({ createProjectBoardCompositionRoot: jest.fn(() => ({ query: {} })) }));
jest.mock('../../application/policies/bugbot_shadow_configuration_policy', () => ({
  readBugbotVerifierOverrides: jest.fn(() => ({})), resolveBugbotShadowConfiguration: jest.fn((detector: unknown) => detector),
}));

const head = 'a'.repeat(40), base = 'b'.repeat(40);
const pair = { provider: 'codex', modelProvider: 'openai', model: 'fixture', effort: 'high' };
const pull = { state: 'open', head: { sha: head, repo: { id: 17 } }, base: { sha: base, repo: { id: 17 } }, user: { login: 'author' } };
const reviewOnly = jest.fn(), publish = jest.fn();
const getWorkflowRun = jest.fn(), getSuite = jest.fn(), getPull = jest.fn(), getAuthenticated = jest.fn();

describe('trusted Bugbot producer Action route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(process.env, { GITHUB_RUN_ID: '99', GITHUB_RUN_ATTEMPT: '1', GITHUB_WORKSPACE: '/fixture',
      COPILOT_EVIDENCE_TOKEN: 'evidence-token' });
    (github.context as any).eventName = 'workflow_run';
    (github.context as any).payload = { action: 'completed', repository: { id: 17, full_name: 'owner/repo', default_branch: 'master' },
      workflow_run: { id: 40, run_attempt: 1 } };
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: {
      actions: { getWorkflowRun }, checks: { getSuite }, pulls: { get: getPull }, users: { getAuthenticated },
    } });
    getWorkflowRun.mockResolvedValue({ data: { id: 99, run_attempt: 1, workflow_id: 7, check_suite_id: 8,
      head_repository: { id: 17 }, head_sha: base, event: 'workflow_run' } });
    getSuite.mockResolvedValue({ data: { app: { id: 3 } } });
    getPull.mockResolvedValue({ data: pull });
    getAuthenticated.mockResolvedValue({ data: { login: 'bot' } });
    (readTrustedBugbotProducerAuthority as jest.Mock).mockResolvedValue({ mode: 'enforced', generation: 3 });
    (resolveBugbotShadowConfiguration as jest.Mock).mockImplementation((detector: unknown) => detector);
    (readTrustedProducerTarget as jest.Mock).mockResolvedValue({ repositoryId: 17, pullNumber: 12, headSha: head, baseSha: base });
    (readGithubActionAiInputs as jest.Mock).mockReturnValue({ requestedAgentTasks: { reviewer: pair },
      bugbotReviewConfiguration: { failOnUnresolved: false } });
    (buildGithubActionExecution as jest.Mock).mockResolvedValue({ ai: { getAgentConfiguration: () => pair } });
    (createPullRequestUseCaseCompositionRoot as jest.Mock).mockReturnValue({ reviewOnly });
    (createCopilotEvidenceCompositionRoot as jest.Mock).mockReturnValue({ publish });
    reviewOnly.mockResolvedValue([{ success: true }]); publish.mockResolvedValue(undefined);
    (buildCopilotEvidence as jest.Mock).mockReturnValue({ verification: { receipt: 'fixture receipt' } });
    (core.summary.addRaw as jest.Mock).mockReturnValue(core.summary);
    (core.summary.write as jest.Mock).mockResolvedValue(undefined);
  });

  afterEach(() => {
    for (const key of ['GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'GITHUB_WORKSPACE', 'COPILOT_EVIDENCE_TOKEN']) delete process.env[key];
  });

  it('rejects a non-completed wakeup before signed admission or model dispatch', async () => {
    (github.context as any).payload.action = 'requested';
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('prerequisites');
    expect(readTrustedBugbotProducerAuthority).not.toHaveBeenCalled();
    expect(reviewOnly).not.toHaveBeenCalled();
  });

  it('rejects missing evidence credentials before signed admission', async () => {
    delete process.env.COPILOT_EVIDENCE_TOKEN;
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('prerequisites');
    expect(readTrustedBugbotProducerAuthority).not.toHaveBeenCalled();
    expect(reviewOnly).not.toHaveBeenCalled();
  });

  it('rejects an unbound current PR before model dispatch', async () => {
    (readTrustedProducerTarget as jest.Mock).mockResolvedValue(undefined);
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('No unique current');
    expect(buildGithubActionExecution).not.toHaveBeenCalled();
    expect(reviewOnly).not.toHaveBeenCalled();
  });

  it('rejects a moved or foreign PR before model dispatch', async () => {
    getPull.mockResolvedValueOnce({ data: { ...pull, head: { ...pull.head, sha: 'c'.repeat(40) } } });
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('revision moved');
    expect(buildGithubActionExecution).not.toHaveBeenCalled();
    getPull.mockResolvedValueOnce({ data: { ...pull, head: { ...pull.head, repo: { id: 99 } } } });
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('revision moved');
    expect(reviewOnly).not.toHaveBeenCalled();
  });

  it('rejects a closed PR, changed base, or foreign base before model dispatch', async () => {
    for (const change of [
      { state: 'closed' },
      { base: { ...pull.base, sha: 'c'.repeat(40) } },
      { base: { ...pull.base, repo: { id: 99 } } },
    ]) {
      getPull.mockResolvedValueOnce({ data: { ...pull, ...change } });
      await expect(runTrustedBugbotProducerAction()).rejects.toThrow('revision moved');
    }
    expect(reviewOnly).not.toHaveBeenCalled();
  });

  it('reads the native run and source App from the authenticated GitHub client', async () => {
    (readTrustedBugbotProducerAuthority as jest.Mock).mockImplementationOnce(async input => {
      expect(await input.readNativeRun()).toMatchObject({ id: 99, attempt: 1, workflowId: 7,
        checkSuiteId: 8, headRepositoryId: 17, event: 'workflow_run' });
      expect(await input.readSourceAppId(8)).toBe(3);
      return { mode: 'enforced', generation: 3 };
    });
    await runTrustedBugbotProducerAction();
    expect(getWorkflowRun).toHaveBeenCalledTimes(1);
    expect(getSuite).toHaveBeenCalledTimes(1);
  });

  it('reads the checked-out public key and effective A/B pair only through signed admission', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'bugbot-producer-test-'));
    mkdirSync(join(workspace, '.copilot'));
    writeFileSync(join(workspace, '.copilot', 'bugbot-rollout-public-key.pem'), 'fixture public key');
    process.env.GITHUB_WORKSPACE = workspace;
    const verifier = { ...pair, provider: 'claude', modelProvider: 'anthropic', model: 'verifier-fixture' };
    (buildAgentTasksFromInputs as jest.Mock).mockReturnValue({ reviewer: pair });
    (resolveBugbotShadowConfiguration as jest.Mock).mockReturnValue(verifier);
    (readTrustedBugbotProducerAuthority as jest.Mock).mockImplementationOnce(async input => {
      expect(input.readTrustedPublicKey()).toBe('fixture public key');
      expect(input.resolveEffectivePair()).toEqual({ detector: pair, verifier });
      return { mode: 'enforced', generation: 3 };
    });
    try {
      await runTrustedBugbotProducerAction();
      expect(buildAgentTasksFromInputs).toHaveBeenCalledTimes(1);
      expect(prepareGithubAgentRuntime).toHaveBeenCalledWith({ findings: verifier, fixer: verifier }, ['findings']);
      expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining('verifier-fixture'));
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  it('rejects missing or non-file public-key material during signed admission', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'bugbot-producer-test-'));
    mkdirSync(join(workspace, '.copilot'));
    process.env.GITHUB_WORKSPACE = workspace;
    (readTrustedBugbotProducerAuthority as jest.Mock).mockImplementation(async input => {
      if (!input.readTrustedPublicKey()) throw new Error('Public key unavailable');
      return { mode: 'enforced', generation: 3 };
    });
    try {
      await expect(runTrustedBugbotProducerAction()).rejects.toThrow();
      expect(reviewOnly).not.toHaveBeenCalled();
      mkdirSync(join(workspace, '.copilot', 'bugbot-rollout-public-key.pem'));
      await expect(runTrustedBugbotProducerAction()).rejects.toThrow();
      expect(reviewOnly).not.toHaveBeenCalled();
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  it('runs the admitted review and publishes only the source-bound native evidence', async () => {
    await runTrustedBugbotProducerAction();
    expect(readTrustedBugbotProducerAuthority).toHaveBeenCalledTimes(1);
    expect(readTrustedProducerTarget).toHaveBeenCalledWith('pat', { owner: 'owner', repo: 'repo', repositoryId: 17, runId: 40, attempt: 1 });
    expect(prepareGithubAgentRuntime).toHaveBeenCalled();
    expect(reviewOnly).toHaveBeenCalledWith(expect.anything(), { verificationOnly: true });
    expect(buildCopilotEvidence).toHaveBeenCalledWith(expect.objectContaining({ eventName: 'pull_request', headSha: head,
      bugbotNativeAttempt: { runId: 99, attempt: 1, repositoryId: 17, pullNumber: 12, baseSha: base } }));
    expect(publish).toHaveBeenCalledWith({ verification: { receipt: 'fixture receipt' } }, 'owner', 'repo', 'evidence-token');
    expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining('Verification receipt: recorded'));
  });

  it('fails closed if the PR moves after the review or evidence is incomplete', async () => {
    getPull.mockResolvedValueOnce({ data: pull }).mockResolvedValueOnce({ data: { ...pull, head: { ...pull.head, sha: 'c'.repeat(40) } } });
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('moved during trusted verification');
    expect(publish).not.toHaveBeenCalled();
    (buildCopilotEvidence as jest.Mock).mockReturnValue({});
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('incomplete');
    expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining('Verification receipt: incomplete'));
  });

  it('withholds completion when the PR base changes after analysis or the review returns no result', async () => {
    getPull.mockResolvedValueOnce({ data: pull }).mockResolvedValueOnce({ data: {
      ...pull, base: { ...pull.base, sha: 'c'.repeat(40) },
    } });
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('moved during trusted verification');
    expect(publish).not.toHaveBeenCalled();
    reviewOnly.mockResolvedValueOnce([]);
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('incomplete');
  });

  it('fails closed when the detector or verifier result is unsuccessful', async () => {
    reviewOnly.mockResolvedValueOnce([{ success: false }]);
    (buildCopilotEvidence as jest.Mock).mockReturnValueOnce({ conclusion: 'failure' });
    await expect(runTrustedBugbotProducerAction()).rejects.toThrow('incomplete');
    expect(publish).toHaveBeenCalledWith({ conclusion: 'failure' }, 'owner', 'repo', 'evidence-token');
  });
});
