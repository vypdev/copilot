/**
 * Unit tests for runGitHubAction.
 * Mocks @actions/core, the project-board adapter, mainRun, and finish flow.
 */

import * as core from '@actions/core';
import * as github from '@actions/github';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as projectBoardCompositionRoot from '../../infrastructure/composition/project_board_composition_root';
import * as executionBuilder from '../github_action_execution';
import * as agentRuntime from '../github_action_runtime';
import * as actionCompletion from '../github_action_completion';
import * as reviewProgressComposition from '../../infrastructure/composition/bugbot_review_progress_composition_root';
import * as statusCardDispatch from '../../infrastructure/github/github_bugbot_status_card_dispatch';
import { BugbotStatusCardWriterError } from '../../infrastructure/github/github_bugbot_status_card_workflow';
import { runGitHubAction, runGitHubActionEntry } from '../github_action';
import { createPullRequestUseCaseCompositionRoot } from '../../infrastructure/composition/pull_request_use_case_composition_root';
import { ACTIONS } from '../../data/model/action_types';
import { INPUT_KEYS } from '../../application/contracts/input_keys';
import { ApplicationError } from '../../application/errors/application_error';
import { logError } from '../../utils/logger';
import { DEFAULT_PULL_REQUEST_APPROVAL_POLICY } from '../../domain/pull_request_approval_policy';

const mockResolveApprovalTargets = jest.fn();
const mockRunApprovalAction = jest.fn();
const mockSettleInterruptedCheck = jest.fn();
const mockReadRolloutAuthority = jest.fn();
const mockReadExactProducer = jest.fn();
const mockReadDeferredAcknowledgmentRuntime = jest.fn();
const mockRunDeferredAcknowledgment = jest.fn();
const mockSettleMissingDeferredHandoff = jest.fn();
const mockRunGuardedReviewWorkflowGate = jest.fn();
jest.mock('../guarded_review_workflow_gate_action', () => ({
  runGuardedReviewWorkflowGate: (...args: unknown[]) => mockRunGuardedReviewWorkflowGate(...args),
}));
jest.mock('../../infrastructure/github/github_bugbot_deferred_status_card_acknowledgment', () => ({
  readDeferredAcknowledgmentRuntime: (...args: unknown[]) => mockReadDeferredAcknowledgmentRuntime(...args),
  runGithubBugbotDeferredStatusCardAcknowledgment: (...args: unknown[]) => mockRunDeferredAcknowledgment(...args),
  settleBugbotMissingDeferredHandoff: (...args: unknown[]) => mockSettleMissingDeferredHandoff(...args),
}));
jest.mock('../../infrastructure/github/github_bugbot_rollout_producer_adapter', () => ({
  readExactTrustedBugbotRolloutProducer: (...args: unknown[]) => mockReadExactProducer(...args),
}));
const mockTrustedProducer = jest.fn();
const mockStatusCardWorkflow = jest.fn();
jest.mock('../../infrastructure/github/github_bugbot_status_card_workflow', () => ({
  ...jest.requireActual('../../infrastructure/github/github_bugbot_status_card_workflow'),
  runGithubBugbotStatusCardWorkflow: (...args: unknown[]) => mockStatusCardWorkflow(...args),
}));
jest.mock('../trusted_bugbot_producer_action', () => ({
  runTrustedBugbotProducerAction: (...args: unknown[]) => mockTrustedProducer(...args),
}));
jest.mock('../pull_request_approval_action', () => ({
  resolvePullNumbers: (...args: unknown[]) => mockResolveApprovalTargets(...args),
  runPullRequestApprovalAction: (...args: unknown[]) => mockRunApprovalAction(...args),
  settleInterruptedApprovalCheck: (...args: unknown[]) => mockSettleInterruptedCheck(...args),
}));
jest.mock('../../infrastructure/bugbot/verification_rollout_authority_adapter', () => ({
  readBugbotRolloutAuthority: (...args: unknown[]) => mockReadRolloutAuthority(...args),
}));

const mockIssueAdmission = jest.fn();
jest.mock('../issue_event_admission_action', () => ({ runIssueEventAdmissionAction: (...args: unknown[]) => mockIssueAdmission(...args) }));

jest.mock('@actions/github', () => ({
  getOctokit: jest.fn(),
  context: {
    payload: {},
    eventName: 'workflow_dispatch',
    actor: 'test-actor',
    repo: { owner: 'test-owner', repo: 'test-repo' },
  },
}));

jest.mock('@actions/core', () => ({
  getInput: jest.fn(),
  info: jest.fn(),
  notice: jest.fn(),
  setSecret: jest.fn(),
  setFailed: jest.fn(),
  setOutput: jest.fn(),
  summary: { addRaw: jest.fn().mockReturnThis(), write: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../../utils/logger', () => ({
  logInfo: jest.fn(),
  logError: jest.fn(),
  logDebugInfo: jest.fn(),
}));


const mockMainRun = jest.fn();
jest.mock('../common_action', () => ({
  mainRun: (...args: unknown[]) => mockMainRun(...args),
}));

const mockReviewOnly = jest.fn();
jest.mock('../../infrastructure/composition/pull_request_use_case_composition_root', () => ({
  createPullRequestUseCaseCompositionRoot: jest.fn(() => ({ reviewOnly: mockReviewOnly })),
}));

const mockLanguageQuery = jest.fn();
const mockCreateLanguageQueryPort = jest.fn(() => ({ query: mockLanguageQuery }));
jest.mock('../../infrastructure/composition/agent_capability_composition_root', () => ({
  createLanguageQueryPort: () => mockCreateLanguageQueryPort(),
}));

const mockExecutionAdmissionInvoke = jest.fn();
jest.mock('../../infrastructure/composition/github_execution_admission_composition_root', () => ({
  createGithubExecutionAdmissionUseCase: jest.fn().mockImplementation(() => ({
    invoke: mockExecutionAdmissionInvoke,
  })),
}));

const mockIsActorAllowedToModifyFiles = jest.fn();
const mockIsActorAllowedToUseMemberOnlyAutomation = jest.fn();
jest.mock('../../infrastructure/composition/actor_authorization_composition_root', () => ({
  createActorAuthorizationRepository: jest.fn().mockImplementation(() => ({
    isActorAllowedToModifyFiles: mockIsActorAllowedToModifyFiles,
    isActorAllowedToUseMemberOnlyAutomation: mockIsActorAllowedToUseMemberOnlyAutomation,
  })),
}));

const mockProvision = jest.fn();
jest.mock('../../data/repository/agent_cli_provisioner', () => ({
  AgentCliProvisioner: jest.fn().mockImplementation(() => ({ provision: mockProvision })),
}));

const mockPublishInvoke = jest.fn();
const mockStoreInvoke = jest.fn();
const mockConfigurationUpdate = jest.fn();
jest.mock('../../application/usecases/steps/common/publish_resume_use_case', () => ({
  PublishResultUseCase: jest.fn().mockImplementation(() => ({ invoke: mockPublishInvoke })),
}));
jest.mock('../../application/usecases/steps/common/store_configuration_use_case', () => ({
  ...jest.requireActual('../../application/usecases/steps/common/store_configuration_use_case'),
  StoreConfigurationUseCase: jest.fn().mockImplementation(() => ({ invoke: mockStoreInvoke })),
}));
jest.mock('../../manager/description/configuration_handler', () => ({
  ConfigurationHandler: jest.fn().mockImplementation(() => ({ update: mockConfigurationUpdate })),
}));

const mockGetProjectDetail = jest.fn();
jest.mock('../../data/repository/project/project_board_query_repository', () => ({
  ProjectBoardQueryRepository: jest.fn().mockImplementation(() => ({
    getProjectDetail: mockGetProjectDetail,
  })),
}));

const projectCompositionSpy = jest.spyOn(projectBoardCompositionRoot, 'createProjectBoardCompositionRoot');
const executionBuilderSpy = jest.spyOn(executionBuilder, 'buildGithubActionExecution');
const agentProvisioningSpy = jest.spyOn(agentRuntime, 'prepareGithubAgentRuntime');
const finishActionSpy = jest.spyOn(actionCompletion, 'finishGithubAction');
const finishBotReviewSpy = jest.spyOn(actionCompletion, 'finishBotAuthoredPullRequestReview');

describe('runGitHubAction', () => {
  const payloadRepository = (id: number) => ({ id, name: 'test-repo', owner: { login: 'test-owner' } });
  const reviewStatePayload = () => ({
    repository: payloadRepository(17), action: 'submitted',
    pull_request: { number: 42, state: 'open', user: { login: 'alice' },
      head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
      base: { ref: 'develop', sha: 'b'.repeat(40) } },
    review: { state: 'approved' },
  });
  const approvalMode = (mode: 'off' | 'recommend' | 'guarded') => {
    const policy = { ...DEFAULT_PULL_REQUEST_APPROVAL_POLICY, mode,
      ...(mode !== 'off' ? { producerAttested: true,
        testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
        coverage: { mode: 'check' as const, checkName: 'CI Check' } } : {}) };
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: { actions: {
      getRepoVariable: jest.fn().mockResolvedValue({ data: { value: JSON.stringify(policy) } }),
    } } });
  };
  const previousOpenAiApiKey = process.env.OPENAI_API_KEY;
  const previousCodexHome = process.env.CODEX_HOME;
  const previousStatusCardAck = process.env.COPILOT_BUGBOT_STATUS_CARD_ACK;
  const previousStatusCardWriter = process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW;
  const previousGuardedGate = process.env.COPILOT_GUARDED_REVIEW_GATE;
  const previousBotLogin = process.env.COPILOT_BOT_LOGIN;

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'fixture-openai-key-not-a-credential';
    process.env.CODEX_HOME = `${process.cwd()}/.fixture-no-codex-auth-${process.pid}`;
    delete process.env.COPILOT_BUGBOT_STATUS_CARD_ACK;
    delete process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW;
    delete process.env.COPILOT_GUARDED_REVIEW_GATE;
    delete process.env.COPILOT_BOT_LOGIN;
    jest.clearAllMocks();
    (github.getOctokit as jest.Mock).mockReset();
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockGetProjectDetail.mockResolvedValue({ id: 'p1', title: 'Board', url: 'https://example.com' });
    mockMainRun.mockImplementation(async (...args: unknown[]) => {
      const prepareRuntime = args[6] as ((execution: unknown) => Promise<void>) | undefined;
      if (prepareRuntime) await prepareRuntime(args[0]);
      return [];
    });
    mockReviewOnly.mockResolvedValue([]);
    mockPublishInvoke.mockResolvedValue(undefined);
    mockStoreInvoke.mockResolvedValue([]);
    mockConfigurationUpdate.mockResolvedValue(undefined);
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'token-user' });
    mockIsActorAllowedToModifyFiles.mockResolvedValue(true);
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(true);
    mockRunDeferredAcknowledgment.mockResolvedValue(undefined);
    mockSettleMissingDeferredHandoff.mockResolvedValue(undefined);
    github.context.eventName = 'workflow_dispatch';
    github.context.payload = {};
  });

  afterAll(() => {
    if (previousOpenAiApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAiApiKey;
    if (previousCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previousCodexHome;
    if (previousStatusCardAck === undefined) delete process.env.COPILOT_BUGBOT_STATUS_CARD_ACK;
    else process.env.COPILOT_BUGBOT_STATUS_CARD_ACK = previousStatusCardAck;
    if (previousStatusCardWriter === undefined) delete process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW;
    else process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW = previousStatusCardWriter;
    if (previousGuardedGate === undefined) delete process.env.COPILOT_GUARDED_REVIEW_GATE;
    else process.env.COPILOT_GUARDED_REVIEW_GATE = previousGuardedGate;
    if (previousBotLogin === undefined) delete process.env.COPILOT_BOT_LOGIN;
    else process.env.COPILOT_BOT_LOGIN = previousBotLogin;
  });

  it('dispatches the guarded terminal job before any ordinary action path', async () => {
    process.env.COPILOT_GUARDED_REVIEW_GATE = 'verify-v1';
    mockRunGuardedReviewWorkflowGate.mockResolvedValue(undefined);

    await runGitHubAction();

    expect(mockRunGuardedReviewWorkflowGate).toHaveBeenCalledWith('fake-token');
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('reports an obsolete optional progress wake as a visible successful no-op', async () => {
    process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW = 'write-v1';
    mockStatusCardWorkflow.mockResolvedValue('obsolete');

    await runGitHubAction();

    expect(core.notice).toHaveBeenCalledWith(
      'The optional Bugbot progress wake is obsolete; no card or receipt was written.');
    expect(core.setFailed).not.toHaveBeenCalled();
    expect(mockStatusCardWorkflow).toHaveBeenCalledTimes(1);
  });

  it('shows the fixed trusted writer guard beside its semantic failure', async () => {
    process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW = 'write-v1';
    mockStatusCardWorkflow.mockRejectedValue(new BugbotStatusCardWriterError(
      'workflow.status-card-observation-unavailable', 'The native review run inventory is incomplete.'));

    await runGitHubActionEntry();

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining(
      'Status card guard: The native review run inventory is incomplete.'));
  });

  it('does not expose the message from an untyped writer error', async () => {
    process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW = 'write-v1';
    mockStatusCardWorkflow.mockRejectedValue(new ApplicationError(
      'workflow.status-card-source-unverified', 'private fixture content'));

    await runGitHubActionEntry();

    const publicFailure = String((core.setFailed as jest.Mock).mock.calls[0]?.[0]);
    expect(publicFailure).toContain('workflow.status-card-source-unverified');
    expect(publicFailure).not.toContain('private fixture content');
  });

  it('routes a complete deferred handoff only to the exact writer acknowledger', async () => {
    process.env.COPILOT_BUGBOT_STATUS_CARD_ACK = 'read-v1';
    github.context.eventName = 'pull_request';
    github.context.payload = { repository: payloadRepository(17), pull_request: { number: 42 } };
    mockReadDeferredAcknowledgmentRuntime.mockReturnValue({ runId: 11, attempt: 1,
      sourceJobResult: 'success', encoded: 'bounded-public-handoff', serverUrl: 'https://github.com' });

    await runGitHubAction();

    expect(mockRunDeferredAcknowledgment).toHaveBeenCalledWith({ owner: 'test-owner', repository: 'test-repo',
      repositoryId: 17, event: 'pull_request', runId: 11, attempt: 1, sourceJobResult: 'success',
      encoded: 'bounded-public-handoff', serverUrl: 'https://github.com', token: 'fake-token' });
    expect(mockSettleMissingDeferredHandoff).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['pull_request', { repository: payloadRepository(17), pull_request: { number: 42,
      head: { sha: 'a'.repeat(40) } } }, 42, 'a'.repeat(40)],
    ['issue_comment', { repository: payloadRepository(17), issue: { number: 43, pull_request: {} } }, 43, undefined],
    ['issue_comment', { repository: payloadRepository(17), issue: { number: 43 } }, undefined, undefined],
    ['pull_request_review_comment', { repository: payloadRepository(17), pull_request: { number: 44,
      head: { sha: 'b'.repeat(40) } } }, 44, 'b'.repeat(40)],
  ])('settles a missing deferred handoff only for a live %s PR source', async (event, payload, pullNumber, eventHead) => {
    process.env.COPILOT_BUGBOT_STATUS_CARD_ACK = 'read-v1';
    github.context.eventName = event;
    github.context.payload = payload;
    mockReadDeferredAcknowledgmentRuntime.mockReturnValue({ runId: 11, attempt: 1,
      sourceJobResult: 'success', encoded: '', serverUrl: 'https://github.com' });

    await runGitHubAction();

    expect(mockSettleMissingDeferredHandoff).toHaveBeenCalledWith(expect.objectContaining({
      owner: 'test-owner', repository: 'test-repo', repositoryId: 17, event,
      runId: 11, attempt: 1, token: 'fake-token', serverUrl: 'https://github.com',
    }), pullNumber, eventHead);
    expect(mockRunDeferredAcknowledgment).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, { repository: payloadRepository(17) }],
    [{ runId: 11, attempt: 1, sourceJobResult: 'success', encoded: 'bounded', serverUrl: 'https://github.com' },
      { repository: payloadRepository(0) }],
  ])('fails closed before provider calls when the deferred runtime or repository identity is incomplete',
    async (runtime, payload) => {
      process.env.COPILOT_BUGBOT_STATUS_CARD_ACK = 'read-v1';
      github.context.payload = payload;
      mockReadDeferredAcknowledgmentRuntime.mockReturnValue(runtime);

      await expect(runGitHubAction()).rejects.toMatchObject({ code: 'provider.contract-invalid' });

      expect(mockRunDeferredAcknowledgment).not.toHaveBeenCalled();
      expect(mockSettleMissingDeferredHandoff).not.toHaveBeenCalled();
      expect(mockMainRun).not.toHaveBeenCalled();
    });

  it('builds Execution and calls mainRun', async () => {
    await runGitHubAction();

    expect(core.getInput).toHaveBeenCalledWith(INPUT_KEYS.TOKEN, { required: true });
    expect(mockMainRun).toHaveBeenCalledTimes(1);
    const execution = mockMainRun.mock.calls[0][0];
    expect(execution).toBeDefined();
    expect(execution.tokens).toBeDefined();
    expect(execution.ai).toBeDefined();
    expect(execution.singleAction).toBeDefined();
    expect(execution.owner).toBe('test-owner');
    expect(execution.repo).toBe('test-repo');
    expect(execution.actor).toBe('test-actor');
  });

  it('retains normal signal handling on a non-review Action route with shadow configured', async () => {
    const input = (core.getInput as jest.Mock).getMockImplementation()!;
    (core.getInput as jest.Mock).mockImplementation((key: string, options?: unknown) =>
      key === 'bugbot-verification-mode' ? 'shadow' : input(key, options));
    const once = jest.spyOn(process, 'once');
    try {
      await runGitHubAction();
      expect(mockMainRun).toHaveBeenCalledTimes(1);
      expect(once.mock.calls.filter(([event]) => event === 'SIGINT' || event === 'SIGTERM')).toEqual([]);
    } finally { once.mockRestore(); }
  });

  it('discards a normal PAT-triggered run before composing dependencies or entering the queue', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });

    await runGitHubAction();

    expect(mockExecutionAdmissionInvoke).toHaveBeenCalledWith({
      actor: 'test-actor',
      token: 'fake-token',
      isSingleAction: false,
      validSingleAction: false,
    });
    expect(projectCompositionSpy).not.toHaveBeenCalled();
    expect(executionBuilderSpy).not.toHaveBeenCalled();
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockCreateLanguageQueryPort).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
    expect(mockGetProjectDetail).not.toHaveBeenCalled();
    expect(mockPublishInvoke).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('runs only Bugbot review for a same-repository PAT-authored PR event', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: { id: 17, name: 'test-repo', owner: { login: 'test-owner' } }, action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };

    await runGitHubAction();

    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(mockReviewOnly.mock.calls[0][0].issueNumber).toBe(42);
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
  });

  it('routes bot-triggered synchronize on a human PR to review only', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'synchronize',
      pull_request: { number: 42, state: 'open', user: { login: 'alice' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'b'.repeat(40) } },
    };

    await runGitHubAction();

    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('keeps a configured bot out of PR lifecycle mutation when its login differs from the PAT owner', async () => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode('recommend');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'synchronize',
      pull_request: { number: 42, state: 'open', user: { login: 'alice' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'b'.repeat(40) } },
    };

    await runGitHubAction();

    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it.each(['off', 'recommend'] as const)('skips configured bot review-state events in %s mode', async mode => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode(mode);
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    github.context.eventName = 'pull_request_review';
    github.context.payload = reviewStatePayload();

    await runGitHubAction();

    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('keeps human review-state reconciliation available in recommend mode', async () => {
    process.env.COPILOT_BOT_LOGIN = 'other-bot';
    approvalMode('recommend');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    github.context.eventName = 'pull_request_review';
    github.context.payload = reviewStatePayload();

    await runGitHubAction();

    expect(mockMainRun).toHaveBeenCalledTimes(1);
    expect(mockReviewOnly).not.toHaveBeenCalled();
  });

  it('skips a configured bot review-state event even with single-action inputs', async () => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode('off');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.SINGLE_ACTION) return ACTIONS.CREATE_TAG;
      if (key === INPUT_KEYS.SINGLE_ACTION_ISSUE) return '42';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    github.context.eventName = 'pull_request_review';
    github.context.payload = reviewStatePayload();

    await runGitHubAction();

    expect(mockMainRun).not.toHaveBeenCalled();
    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it.each([
    ['off', 'opened'], ['off', 'closed'], ['recommend', 'opened'], ['recommend', 'closed'],
  ] as const)('blocks a configured bot PR %s/%s event with explicit single-action inputs', async (mode, action) => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode(mode);
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.SINGLE_ACTION) return ACTIONS.CREATE_TAG;
      if (key === INPUT_KEYS.SINGLE_ACTION_ISSUE) return '42';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action,
      pull_request: { number: 42, state: action === 'closed' ? 'closed' : 'open', user: { login: 'alice' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'b'.repeat(40) } },
    };

    await runGitHubAction();

    expect(mockMainRun).not.toHaveBeenCalled();
    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('retains the guarded PAT identity check before skipping a configured bot review event', async () => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode('guarded');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    github.context.eventName = 'pull_request_review';
    github.context.payload = reviewStatePayload();

    await expect(runGitHubAction()).rejects.toThrow('COPILOT_BOT_LOGIN does not match');
    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('skips a configured bot review-state event with a matching guarded PAT identity', async () => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode('guarded');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request_review';
    github.context.payload = reviewStatePayload();

    await runGitHubAction();

    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('never sends a configured bot close event through the PR lifecycle route', async () => {
    process.env.COPILOT_BOT_LOGIN = 'test-actor';
    approvalMode('off');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'execute', tokenUser: 'pat-owner' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'closed',
      pull_request: { number: 42, state: 'closed', merged: true, user: { login: 'alice' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'b'.repeat(40) } },
    };

    await runGitHubAction();

    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('includes an optional bot-authored Review Check diagnostic in the Job Summary', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };
    finishBotReviewSpy.mockResolvedValueOnce('### Optional Check Run publication not confirmed');

    await runGitHubAction();

    expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining(
      '### Optional Check Run publication not confirmed',
    ));
    expect(core.summary.write).toHaveBeenCalledTimes(1);
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('keeps bot-authored review available when an optional PR translation runtime fails', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return key === INPUT_KEYS.PULL_REQUESTS_LOCALE ? 'fr-FR' : '';
    });
    agentProvisioningSpy.mockImplementationOnce(() => undefined).mockImplementationOnce(() => {
      throw new Error('fixture translation runtime failure');
    });

    await runGitHubAction();

    expect(agentProvisioningSpy).toHaveBeenNthCalledWith(1, expect.anything(), ['reviewer']);
    expect(agentProvisioningSpy).toHaveBeenNthCalledWith(2, expect.anything(), ['planner']);
    expect(mockCreateLanguageQueryPort).not.toHaveBeenCalled();
    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(core.summary.addRaw).toHaveBeenCalledWith(
      'Copilot analyzed this bot-triggered pull request. This review-only run does not submit a native approval.',
    );
  });

  it('uses the available planner to localize a bot-authored PR review', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return key === INPUT_KEYS.PULL_REQUESTS_LOCALE ? 'fr-FR' : '';
    });
    agentProvisioningSpy.mockImplementationOnce(() => undefined).mockImplementationOnce(() => undefined);

    await runGitHubAction();

    expect(agentProvisioningSpy).toHaveBeenNthCalledWith(2, expect.anything(), ['planner']);
    expect(mockCreateLanguageQueryPort).toHaveBeenCalled();
    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
  });

  it('passes an installed status-card wake to the live Review progress port', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'b'.repeat(40) } },
    };
    const wake = jest.fn().mockResolvedValue(undefined);
    const terminal = { publish: jest.fn().mockResolvedValue('published') };
    const dispatcher = jest.spyOn(statusCardDispatch, 'createGithubBugbotStatusCardDispatcher')
      .mockResolvedValue({ wake, terminal, pendingTerminal: () => undefined } as never);
    const progress = jest.spyOn(reviewProgressComposition, 'createGithubBugbotReviewProgress')
      .mockReturnValue({ observe: jest.fn() });
    try {
      await runGitHubAction();
      expect(progress).toHaveBeenCalledWith(expect.objectContaining({ wakeStatusCard: wake }), expect.anything(), expect.anything());
      expect(jest.mocked(createPullRequestUseCaseCompositionRoot).mock.calls[0][0].statusCard).toBe(terminal);
    } finally { progress.mockRestore(); dispatcher.mockRestore(); }
  });

  it.each(['ready', 'unavailable'] as const)('preserves a bot-authored review with a distinct %s verifier runtime', async status => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: { id: 17, name: 'test-repo', owner: { login: 'test-owner' } }, action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return ({ 'bugbot-verification-mode': 'shadow', 'bugbot-verifier-provider': 'opencode',
        'bugbot-verifier-model-provider': 'anthropic', 'bugbot-verifier-model': 'fixture-claude',
        'bugbot-verifier-effort': 'high' } as Record<string, string>)[key] ?? '';
    });
    agentProvisioningSpy.mockImplementationOnce(() => undefined).mockImplementationOnce(() => {
      if (status === 'unavailable') throw new Error('runtime unavailable');
    });
    const listeners = process.listenerCount('SIGTERM');
    mockReviewOnly.mockImplementationOnce(async execution => {
      expect(execution.bugbotReviewSignal).toBeUndefined();
      const binding = jest.mocked(createPullRequestUseCaseCompositionRoot).mock.calls[0][0];
      await binding.reviewCancellation!.withSignal(undefined, async signal => {
        expect(signal.aborted).toBe(false);
        process.emit('SIGTERM', 'SIGTERM');
        expect(signal.aborted).toBe(true);
      });
      return [];
    });

    await runGitHubAction();

    expect(process.listenerCount('SIGTERM')).toBe(listeners);
    expect(mockReviewOnly.mock.calls[0][0].bugbotReviewSignal).toBeUndefined();
    expect(agentProvisioningSpy).toHaveBeenNthCalledWith(1, expect.anything(), ['reviewer']);
    expect(agentProvisioningSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ findings: {
      provider: 'opencode', modelProvider: 'anthropic', model: 'fixture-claude', effort: 'high',
    } }), ['findings']);
    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(mockReviewOnly.mock.calls[0][0].ai.getAgentConfiguration('reviewer')).toMatchObject({
      provider: 'codex', model: 'gpt-6-luna',
    });
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('passes the live Review Check progress port to a bot-authored PR review', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: { id: 17, name: 'test-repo', owner: { login: 'test-owner' } }, action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'b'.repeat(40) } },
    };
    const observe = jest.fn();
    const progress = jest.spyOn(reviewProgressComposition, 'createGithubBugbotReviewProgress')
      .mockReturnValue({ observe });
    try {
      await runGitHubAction();
      expect(jest.mocked(createPullRequestUseCaseCompositionRoot).mock.calls[0][0].reviewProgress)
        .toEqual({ observe });
      expect(progress).toHaveBeenCalledWith(expect.objectContaining({
        expectedHead: 'a'.repeat(40), expectedBase: 'b'.repeat(40),
      }), expect.anything(), expect.anything());
    } finally { progress.mockRestore(); }
  });

  it('pins a reopened PR head but selects its current base for Review progress', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: { id: 17, name: 'test-repo', owner: { login: 'test-owner' } }, action: 'reopened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop', sha: 'c'.repeat(40) } },
    };
    const progress = jest.spyOn(reviewProgressComposition, 'createGithubBugbotReviewProgress')
      .mockReturnValue({ observe: jest.fn() });
    try {
      await runGitHubAction();
      expect(progress).toHaveBeenCalledWith(expect.objectContaining({
        expectedHead: 'a'.repeat(40), expectedBase: undefined,
        allowSelectedHead: false, allowSelectedBase: true,
      }), expect.anything(), expect.anything());
    } finally { progress.mockRestore(); }
  });

  it('fails a same-repository PAT-authored PR event when its review-only analysis fails', async () => {
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    mockReviewOnly.mockResolvedValue([{ success: false }]);
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: { id: 17, name: 'test-repo', owner: { login: 'test-owner' } }, action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };

    await expect(runGitHubAction()).rejects.toThrow('Bot-triggered pull-request analysis did not complete.');

    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(core.summary.write).not.toHaveBeenCalled();
  });

  it.each(['other-bot', 'bad_login'])(
    'blocks PR analysis when the configured bot login %s differs from the authenticated PAT user', async login => {
    process.env.COPILOT_BOT_LOGIN = login;
    approvalMode('guarded');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };

    await expect(runGitHubAction()).rejects.toThrow('COPILOT_BOT_LOGIN does not match');
    expect(mockReviewOnly).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('keeps guarded PR analysis available when the configured login matches the authenticated PAT user', async () => {
    process.env.COPILOT_BOT_LOGIN = 'TEST-ACTOR';
    approvalMode('guarded');
    mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
    github.context.eventName = 'pull_request';
    github.context.payload = {
      repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'test-actor' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17, owner: { login: 'test-owner' } } },
        base: { ref: 'develop' } },
    };
    await runGitHubAction();
    expect(mockReviewOnly).toHaveBeenCalledTimes(1);
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('blocks an identity mismatch when approval mode cannot be read', async () => {
    process.env.COPILOT_BOT_LOGIN = 'other-bot';
    github.context.eventName = 'pull_request';
    github.context.payload = { repository: payloadRepository(17), action: 'opened',
      pull_request: { number: 42, state: 'open', user: { login: 'alice' },
        head: { ref: 'feature/42', sha: 'a'.repeat(40), repo: { id: 17 } }, base: { ref: 'develop' } } };
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: { actions: {
      getRepoVariable: jest.fn().mockRejectedValue({ status: 403 }),
    } } });
    await expect(runGitHubAction()).rejects.toThrow('approval mode could not be read');
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it.each([['closed', 42, true], ['closed', 0, false], ['labeled', 42, false]] as const)(
    'admits only a safe native closed bot issue event (%s, %s)', async (action, number, allowed) => {
      mockExecutionAdmissionInvoke.mockResolvedValue({ decision: 'discard', tokenUser: 'test-actor' });
      github.context.eventName = 'issues';
      github.context.payload = { action, issue: { number, state: 'closed' } };
      mockMainRun.mockResolvedValue([]);
      await runGitHubAction();
      expect(mockMainRun).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(mockReviewOnly).not.toHaveBeenCalled(); expect(mockProvision).not.toHaveBeenCalled();
      expect(mockLanguageQuery).not.toHaveBeenCalled(); expect(mockStoreInvoke).not.toHaveBeenCalled();
    },
  );

  it('discards an unaddressed comment before project, AI, runtime, or result work', async () => {
    github.context.eventName = 'issue_comment';
    github.context.payload = {
      action: 'created',
      issue: { number: 42 },
      comment: { id: 101, body: 'Automated coverage report' },
    };

    await runGitHubAction();

    expect(mockExecutionAdmissionInvoke).toHaveBeenCalledTimes(1);
    expect(projectCompositionSpy).not.toHaveBeenCalled();
    expect(executionBuilderSpy).not.toHaveBeenCalled();
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockIsActorAllowedToModifyFiles).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
  });

  it('delegates unmanaged live-state admission to mainRun without preparing early', async () => {
    github.context.eventName = 'issues';
    github.context.payload = {
      action: 'opened',
      issue: { number: 42, labels: [{ name: 'priority: high' }] },
    };

    mockMainRun.mockResolvedValueOnce([]);
    await runGitHubAction();

    expect(executionBuilderSpy).toHaveBeenCalled();
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockCreateLanguageQueryPort).not.toHaveBeenCalled();
    expect(mockMainRun).toHaveBeenCalled();
    expect(mockMainRun.mock.calls[0][6]).toEqual(expect.any(Function));
  });

  it('prepares the planner after live admission for an in-progress label event', async () => {
    github.context.eventName = 'issues';
    github.context.payload = {
      action: 'labeled', label: { name: 'in-progress' },
      issue: { number: 42, labels: [{ name: 'documentation' }, { name: 'in-progress' }] },
    };

    await runGitHubAction();

    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({ activeAgentTasks: ['planner'] }));
    expect(agentProvisioningSpy).toHaveBeenCalledWith(expect.anything(), ['planner']);
  });

  it('routes an SDD answer to the enabled gate with a prepared planner', async () => {
    github.context.eventName = 'issue_comment';
    github.context.payload = {
      action: 'created', issue: { number: 42, labels: [{ name: 'feature' }, { name: 'in-progress' }] },
      comment: { id: 101, body: 'SDD Q1: Display pending questions and verified commit evidence.' },
    };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.PRE_BRANCH_SDD) return 'true';
      return '';
    });

    await runGitHubAction();

    expect(mockMainRun).toHaveBeenCalledTimes(1);
    expect(agentProvisioningSpy).toHaveBeenCalledWith(expect.anything(), ['planner']);
    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({ activeAgentTasks: ['planner'] }));
  });

  it('does not query membership or prepare an agent for continuation-only live-state admission', async () => {
    github.context.eventName = 'issues';
    github.context.payload = {
      action: 'opened',
      issue: { number: 42, labels: [{ name: 'priority: high' }] },
    };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockRejectedValue(new Error('membership unavailable'));
    mockMainRun.mockImplementationOnce(async (...args: unknown[]) => {
      const execution = args[0] as { issueWorkflowRuntimeMode: string };
      execution.issueWorkflowRuntimeMode = 'continuation-only';
      const prepareRuntime = args[6] as (source: unknown) => Promise<void>;
      await prepareRuntime(execution);
      return [];
    });

    await runGitHubAction();

    expect(mockIsActorAllowedToUseMemberOnlyAutomation).not.toHaveBeenCalled();
    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      agentRuntimeAuthorized: false,
    }));
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockCreateLanguageQueryPort).not.toHaveBeenCalled();
  });

  it.each([
    ['/copilot recheck', 'reviewer'],
    ['/copilot test-plan', 'tester'],
    ['/copilot description', 'planner'],
  ])('prepares the %s PR conversation runtime independently of issue admission', async (command, role) => {
    github.context.eventName = 'issue_comment';
    github.context.payload = {
      action: 'created',
      issue: { number: 42, pull_request: {} },
      comment: { id: 101, body: command },
    };
    mockMainRun.mockImplementationOnce(async (...args: unknown[]) => {
      const execution = args[0] as { issueWorkflowRuntimeMode: string };
      execution.issueWorkflowRuntimeMode = 'continuation-only';
      await (args[6] as (source: unknown) => Promise<void>)(execution);
      return [];
    });

    await runGitHubAction();

    expect(agentProvisioningSpy).toHaveBeenCalledWith(expect.anything(), [role]);
  });

  it('lets PR conversation progress follow the reviewed head while retaining the recovery capture', async () => {
    const previous = [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT,
      process.env.GITHUB_REPOSITORY, process.env.GITHUB_SERVER_URL,
      process.env.COPILOT_BUGBOT_SOURCE_HEAD, process.env.COPILOT_BUGBOT_SOURCE_BASE];
    Object.assign(process.env, { GITHUB_RUN_ID: '11', GITHUB_RUN_ATTEMPT: '1',
      GITHUB_REPOSITORY: 'test-owner/test-repo', GITHUB_SERVER_URL: 'https://github.com',
      COPILOT_BUGBOT_SOURCE_HEAD: 'a'.repeat(64), COPILOT_BUGBOT_SOURCE_BASE: 'b'.repeat(64) });
    const observe = jest.fn();
    const progress = jest.spyOn(reviewProgressComposition, 'createGithubBugbotReviewProgress')
      .mockReturnValue({ observe });
    github.context.eventName = 'issue_comment';
    github.context.payload = { action: 'created', issue: { number: 42, pull_request: {} },
      comment: { id: 101, body: '/copilot recheck' } };
    try {
      await runGitHubAction();
      expect(progress).toHaveBeenCalledWith(expect.objectContaining({
        pullNumber: 42, allowSelectedHead: true,
      }), expect.anything(), expect.anything());
      expect(progress.mock.calls[0][0].expectedHead).toBeUndefined();
      expect(progress.mock.calls[0][0].expectedBase).toBeUndefined();
      expect(mockMainRun.mock.calls[0]).toContainEqual({ observe });
    } finally {
      progress.mockRestore();
      for (const [index, key] of ['GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'GITHUB_REPOSITORY',
        'GITHUB_SERVER_URL', 'COPILOT_BUGBOT_SOURCE_HEAD', 'COPILOT_BUGBOT_SOURCE_BASE'].entries()) {
        if (previous[index] === undefined) delete process.env[key];
        else process.env[key] = previous[index];
      }
    }
  });

  it('passes a disabled profile to live-state admission without event-payload preflight', async () => {
    github.context.eventName = 'issues';
    github.context.payload = {
      action: 'opened',
      issue: { number: 42, labels: [{ name: 'bug' }] },
    };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.ISSUE_WORKFLOW_PROFILE) return '{"schemaVersion":1,"enabled":["feature"]}';
      return '';
    });

    mockMainRun.mockResolvedValueOnce([]);
    await runGitHubAction();

    expect(projectCompositionSpy).toHaveBeenCalled();
    expect(executionBuilderSpy).toHaveBeenCalled();
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockMainRun.mock.calls[0][0].issueWorkflowProfile.enabled).toEqual(['feature']);
  });

  it('passes a valid single action through admission and the normal lifecycle', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.SINGLE_ACTION) return ACTIONS.CREATE_TAG;
      if (key === INPUT_KEYS.SINGLE_ACTION_ISSUE) return '42';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });

    await runGitHubAction();

    expect(mockExecutionAdmissionInvoke).toHaveBeenCalledWith({
      actor: 'test-actor',
      token: 'fake-token',
      isSingleAction: true,
      validSingleAction: true,
    });
    expect(mockMainRun).toHaveBeenCalledTimes(1);
    expect(mockMainRun.mock.calls[0][0].tokenUser).toBe('token-user');
  });

  it('maps issue-comment publication inputs into the single-action model', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      const values: Record<string, string> = {
        [INPUT_KEYS.SINGLE_ACTION]: ACTIONS.PUBLISH_ISSUE_COMMENT,
        [INPUT_KEYS.SINGLE_ACTION_ISSUE]: '42',
        [INPUT_KEYS.SINGLE_ACTION_MESSAGE]: 'Deployment failed.',
        [INPUT_KEYS.SINGLE_ACTION_COMMENT_ID]: '101',
        [INPUT_KEYS.SINGLE_ACTION_COMMENT_MODE]: 'append',
      };
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return values[key] ?? '';
    });

    await runGitHubAction();

    expect(mockMainRun.mock.calls[0][0].singleAction).toMatchObject({
      currentSingleAction: ACTIONS.PUBLISH_ISSUE_COMMENT,
      issue: 42,
      message: 'Deployment failed.',
      commentId: 101,
      commentMode: 'append',
    });
  });

  it('does not prepare an agent runtime for an unauthorized members-only event', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'opened', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(false);

    await runGitHubAction();

    expect(mockIsActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledWith(
      'test-owner',
      'test-repo',
      'test-actor',
      'fake-token',
    );
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockCreateLanguageQueryPort).not.toHaveBeenCalled();
    expect(mockMainRun).toHaveBeenCalledTimes(1);
  });

  it('projects denied members-only authorization into disabled execution task models', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'opened', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(false);

    await runGitHubAction();

    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      agentRuntimeAuthorized: false,
    }));
    for (const task of ['findings', 'fixer', 'planner', 'reviewer', 'tester'] as const) {
      expect(mockMainRun.mock.calls[0][0].ai.getAgentConfiguration(task)).toEqual(expect.objectContaining({
        model: '',
      }));
    }
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
  });

  it('restores requested task models only after admitted members-only authorization', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'opened', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(true);

    await runGitHubAction();

    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      agentRuntimeAuthorized: false,
    }));
    expect(mockMainRun.mock.invocationCallOrder[0])
      .toBeLessThan(mockIsActorAllowedToUseMemberOnlyAutomation.mock.invocationCallOrder[0]);
    for (const task of ['findings', 'fixer', 'planner', 'reviewer', 'tester'] as const) {
      expect(mockMainRun.mock.calls[0][0].ai.getAgentConfiguration(task).model).not.toBe('');
    }
    expect(agentProvisioningSpy).toHaveBeenCalled();
  });

  it('fails closed after live admission when members-only authorization is unavailable', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'opened', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockRejectedValue(new Error('membership unavailable'));

    await expect(runGitHubAction()).rejects.toThrow('membership unavailable');

    expect(mockMainRun).toHaveBeenCalledTimes(1);
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockMainRun.mock.calls[0][0].ai.getAgentConfiguration('findings').model).toBe('');
  });

  it('fails closed when PAT identity cannot be resolved', async () => {
    mockExecutionAdmissionInvoke.mockRejectedValue(new Error('identity lookup failed'));

    await expect(runGitHubAction()).rejects.toThrow('identity lookup failed');

    expect(projectCompositionSpy).not.toHaveBeenCalled();
    expect(executionBuilderSpy).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(finishActionSpy).not.toHaveBeenCalled();
  });

  it('rejects an invalid repository locale before project or agent preparation', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.REPOSITORY_LOCALE) return 'und';
      return '';
    });

    await expect(runGitHubAction()).rejects.toThrow('Invalid locale tag');
    expect(projectCompositionSpy).not.toHaveBeenCalled();
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('prepares the planner capability when a valid locale needs dynamic product copy', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.REPOSITORY_LOCALE) return 'fr-FR';
      return '';
    });

    await runGitHubAction();

    expect(agentProvisioningSpy).toHaveBeenCalledWith(expect.anything(), expect.arrayContaining(['planner']));
    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      localeInputs: expect.objectContaining({ repository: 'fr-FR', issue: 'fr-FR', pullRequest: 'fr-FR' }),
      activeAgentTasks: expect.arrayContaining(['planner']),
    }));
    expect(mockCreateLanguageQueryPort).toHaveBeenCalledTimes(1);
  });

  it('authorizes a locale-only planner after executable live admission', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'labeled', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.REPOSITORY_LOCALE) return 'fr-FR';
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(true);

    await runGitHubAction();

    expect(mockIsActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledTimes(1);
    expect(mockIsActorAllowedToModifyFiles).not.toHaveBeenCalled();
    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      agentRuntimeAuthorized: false,
      activeAgentTasks: ['planner'],
    }));
    expect(agentProvisioningSpy).toHaveBeenCalledWith(expect.anything(), ['planner']);
  });

  it('does not prepare a locale-only planner when members-only authorization denies it', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'labeled', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.REPOSITORY_LOCALE) return 'fr-FR';
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(false);

    await runGitHubAction();

    expect(mockIsActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledTimes(1);
    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      agentRuntimeAuthorized: false,
      activeAgentTasks: ['planner'],
    }));
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
    expect(mockCreateLanguageQueryPort).not.toHaveBeenCalled();
  });

  it('still checks membership for an active task when a dynamic catalog is also requested', async () => {
    github.context.eventName = 'issues';
    github.context.payload = { action: 'opened', issue: { number: 42 } };
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      if (key === INPUT_KEYS.REPOSITORY_LOCALE) return 'fr-FR';
      if (key === INPUT_KEYS.AI_MEMBERS_ONLY) return 'true';
      return '';
    });
    mockIsActorAllowedToUseMemberOnlyAutomation.mockResolvedValue(false);

    await runGitHubAction();

    expect(mockIsActorAllowedToUseMemberOnlyAutomation).toHaveBeenCalledTimes(1);
    expect(executionBuilderSpy).toHaveBeenCalledWith(expect.objectContaining({
      agentRuntimeAuthorized: false,
      activeAgentTasks: ['planner'],
    }));
    expect(agentProvisioningSpy).not.toHaveBeenCalled();
  });

  it('publishes results but skips configuration persistence when no issue target exists', async () => {
    await runGitHubAction();

    expect(mockPublishInvoke).toHaveBeenCalledTimes(1);
    expect(mockStoreInvoke).not.toHaveBeenCalled();
  });

  it('binds the repository identity before configuration persistence', async () => {
    await runGitHubAction();
    const configurationStore = finishActionSpy.mock.calls[0][3];
    const context = { issueNumber: 42, currentConfiguration: { branchType: 'feature' } };

    await configurationStore.update(context);

    expect(mockConfigurationUpdate).toHaveBeenCalledWith({
      owner: 'test-owner',
      repository: 'test-repo',
      token: 'fake-token',
      issueNumber: 42,
    }, context);
  });

  it('uses INPUT_VARS_JSON when set for getInput', async () => {
    const inputVarsJson = JSON.stringify({
      INPUT_TOKEN: 'from-env-token',
      INPUT_DEBUG: 'true',
    });
    const orig = process.env.INPUT_VARS_JSON;
    process.env.INPUT_VARS_JSON = inputVarsJson;
    (core.getInput as jest.Mock).mockImplementation(() => '');

    await runGitHubAction();

    const execution = mockMainRun.mock.calls[0][0];
    expect(execution).toBeDefined();
    process.env.INPUT_VARS_JSON = orig;
  });
  it('calls setFailed when finishWithResults runs with single action throwError and results have errors', async () => {
    const { Result } = require('../../data/model/result');
    (core.getInput as jest.Mock).mockImplementation((key: string, opts?: { required?: boolean }) => {
      if (key === INPUT_KEYS.SINGLE_ACTION) return ACTIONS.CREATE_RELEASE;
      if (key === INPUT_KEYS.SINGLE_ACTION_ISSUE) return '42';
      if (opts?.required && key === INPUT_KEYS.TOKEN) return 'fake-token';
      return '';
    });
    mockMainRun.mockResolvedValue([
      new Result({ id: 'a', success: false, executed: true, errors: [new ApplicationError('workflow.failed', 'First error')] }),
    ]);

    await runGitHubAction();

    expect(mockPublishInvoke).toHaveBeenCalled();
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.failed'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('First error'));
  });

  it('calls logError when INPUT_VARS_JSON is invalid JSON', async () => {
    const orig = process.env.INPUT_VARS_JSON;
    process.env.INPUT_VARS_JSON = 'not valid json';
    const { logError } = require('../../utils/logger');

    await runGitHubAction();

    expect(logError).toHaveBeenCalledWith(expect.objectContaining({
      code: 'configuration.invalid',
      message: expect.stringContaining('INPUT_VARS_JSON'),
    }));
    process.env.INPUT_VARS_JSON = orig;
  });

  it('keeps an unrelated workflow wakeup read-only before rollout authority is inspected', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'pr-approval-observer' ? 'true' : key === INPUT_KEYS.TOKEN ? 'fake-token' : '');
    github.context.eventName = 'workflow_run';
    github.context.payload = { repository: { id: 17 } } as unknown as typeof github.context.payload;
    mockResolveApprovalTargets.mockResolvedValue([]);
    await runGitHubAction();
    expect(mockReadRolloutAuthority).not.toHaveBeenCalled();
    expect(mockRunApprovalAction).toHaveBeenCalledWith('fake-token', undefined, []);
    expect(mockMainRun).not.toHaveBeenCalled();
  });

  it('routes the trusted producer input exclusively through its admission boundary', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'trusted-bugbot-producer' ? 'true' : '');
    github.context.eventName = 'workflow_run';
    await runGitHubAction();
    expect(mockTrustedProducer).toHaveBeenCalledTimes(1);
    expect(mockMainRun).not.toHaveBeenCalled();
    expect(mockRunApprovalAction).not.toHaveBeenCalled();
  });

  it('passes only the exact authenticated producer to enforced approval', async () => {
    const sourceSha = 'a'.repeat(40), defaultSha = 'd'.repeat(40);
    const producer = { workflowId: 456, checkSuiteId: 789, runId: 500, attempt: 1,
      defaultSha, sourceSha };
    const authority = { mode: 'enforced', generation: 3, workflowId: 456,
      sourceAppId: 12, policyDigest: 'e'.repeat(64) };
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'pr-approval-observer' ? 'true' : key === INPUT_KEYS.TOKEN ? 'fake-token' : '');
    github.context.eventName = 'workflow_run';
    github.context.payload = { repository: { id: 17, full_name: 'test-owner/test-repo', default_branch: 'master' },
      workflow_run: { id: 500, run_attempt: 1, workflow_id: 456, check_suite_id: 789,
        head_sha: defaultSha, display_title: `Copilot verification · ${sourceSha}` } } as unknown as typeof github.context.payload;
    process.env.GITHUB_WORKFLOW_SHA = defaultSha;
    mockResolveApprovalTargets.mockResolvedValue([42]);
    mockReadExactProducer.mockResolvedValue(producer);
    mockReadRolloutAuthority.mockImplementationOnce(async input => {
      expect(await input.resolveAuthenticatedProducer(456)).toBe(producer);
      return authority;
    });
    try {
      await runGitHubAction();
      expect(mockReadExactProducer).toHaveBeenCalledWith('fake-token', expect.objectContaining({
        repositoryId: 17, pullNumber: 42, runId: 500, attempt: 1, defaultSha, sourceSha,
      }));
      expect(mockRunApprovalAction).toHaveBeenCalledWith('fake-token', authority, [42], producer);
      expect(mockMainRun).not.toHaveBeenCalled();
    } finally { delete process.env.GITHUB_WORKFLOW_SHA; }
  });

  it('rejects enforced approval when the producer title is not source-bound', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'pr-approval-observer' ? 'true' : key === INPUT_KEYS.TOKEN ? 'fake-token' : '');
    github.context.eventName = 'workflow_run';
    github.context.payload = { repository: { id: 17 }, workflow_run: {
      id: 500, display_title: 'Copilot verification · invalid',
    } } as unknown as typeof github.context.payload;
    mockResolveApprovalTargets.mockResolvedValue([42]);
    mockReadRolloutAuthority.mockImplementationOnce(async input => {
      expect(await input.resolveAuthenticatedProducer(456)).toBeUndefined();
      return { mode: 'enforced' };
    });
    await expect(runGitHubAction()).rejects.toThrow('exact trusted Bugbot producer run is unavailable');
    expect(mockReadExactProducer).not.toHaveBeenCalled();
    expect(mockRunApprovalAction).not.toHaveBeenCalled();
  });

  it('cannot bind a producer to multiple PRs or a missing source run', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'pr-approval-observer' ? 'true' : key === INPUT_KEYS.TOKEN ? 'fake-token' : '');
    github.context.eventName = 'workflow_run';
    github.context.payload = { repository: { id: 17 }, workflow_run: {
      id: 500, display_title: `Copilot verification · ${'a'.repeat(40)}`,
    } } as unknown as typeof github.context.payload;
    mockResolveApprovalTargets.mockResolvedValueOnce([42, 43]).mockResolvedValueOnce([42]);
    mockReadRolloutAuthority.mockImplementationOnce(async input => {
      expect(await input.resolveAuthenticatedProducer(456)).toBeUndefined();
      return { mode: 'disabled' };
    });
    await runGitHubAction();
    github.context.payload = { repository: { id: 17 } } as unknown as typeof github.context.payload;
    mockReadRolloutAuthority.mockImplementationOnce(async input => {
      expect(await input.resolveAuthenticatedProducer(456)).toBeUndefined();
      return { mode: 'disabled' };
    });
    await runGitHubAction();
    expect(mockReadExactProducer).not.toHaveBeenCalled();
  });

  it('passes effective model identities, public key and source App from trusted reads', async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-observer-authority-'));
    const keyDirectory = path.join(workspace, '.copilot');
    fs.mkdirSync(keyDirectory);
    fs.writeFileSync(path.join(keyDirectory, 'bugbot-rollout-public-key.pem'), 'fixture-public-key');
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'pr-approval-observer' ? 'true' : key === INPUT_KEYS.TOKEN ? 'fake-token' : '');
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: { checks: { getSuite: jest.fn().mockResolvedValue({
      data: { app: { id: 12 } },
    }) } } });
    github.context.eventName = 'workflow_run';
    github.context.payload = { repository: { id: 17 } } as unknown as typeof github.context.payload;
    mockResolveApprovalTargets.mockResolvedValue([42]);
    mockReadRolloutAuthority.mockImplementationOnce(async input => {
      const pair = input.resolveEffectivePair();
      expect(pair.detector.provider).toBe('codex');
      expect(pair.verifier.model).toBe(pair.detector.model);
      delete process.env.GITHUB_WORKSPACE;
      expect(input.readTrustedPublicKey()).toBeUndefined();
      process.env.GITHUB_WORKSPACE = workspace;
      expect(input.readTrustedPublicKey()).toBe('fixture-public-key');
      expect(await input.readSourceAppId(789)).toBe(12);
      return { mode: 'disabled' };
    });
    try {
      await runGitHubAction();
      expect(mockRunApprovalAction).toHaveBeenCalledWith('fake-token', { mode: 'disabled' }, [42], undefined);
    } finally {
      delete process.env.GITHUB_WORKSPACE;
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it('requires rollout admission before observing an identified PR', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === 'pr-approval-observer' ? 'true' : key === INPUT_KEYS.TOKEN ? 'fake-token' : '');
    github.context.eventName = 'workflow_run';
    github.context.payload = { repository: { id: 17 } } as unknown as typeof github.context.payload;
    mockResolveApprovalTargets.mockResolvedValue([42]);
    const failure = new Error('rollout admission rejected');
    mockReadRolloutAuthority.mockRejectedValue(failure);
    mockSettleInterruptedCheck.mockRejectedValueOnce(new Error('check recovery unavailable'));
    await expect(runGitHubAction()).rejects.toBe(failure);
    expect(mockSettleInterruptedCheck).toHaveBeenCalledTimes(1);
    expect(core.info).toHaveBeenCalledWith(expect.stringContaining('progress check could not be closed'));
    expect(mockRunApprovalAction).not.toHaveBeenCalled();
  });
});

describe('runGitHubActionEntry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['en-US', 'Inspect the pending PR link'],
    ['es-ES', 'Inspecciona el vínculo pendiente'],
  ])('publishes the known pending-link setup failure in both early surfaces for %s', async (locale, action) => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === INPUT_KEYS.REPOSITORY_LOCALE ? locale : '');
    const failure = new ApplicationError('configuration.invalid', 'PRIVATE-PENDING-LINK-CAUSE', {
      recovery: { id: 'execution-setup-pending-link-invalid', variables: {} },
    });

    await runGitHubActionEntry(async () => { throw failure; });

    const annotation = (core.setFailed as jest.Mock).mock.calls[0][0] as string;
    const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
    for (const surface of [annotation, summary]) {
      expect(surface).toContain('configuration.invalid');
      expect(surface).toContain(failure.correlationId);
      expect(surface).toContain(action);
      expect(surface).not.toContain('PRIVATE-PENDING-LINK-CAUSE');
    }
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['en-US', '{"branchType":"feature"}', 'has no schema version', 'Retryable: No'],
    ['es-MX', '{"schemaVersion":2}', 'versión de esquema almacenada 2', 'Reintentable: No'],
    ['fr-FR', '{"schemaVersion":99}', 'stored schema version 99', 'Retryable: No'],
  ])('preserves real stored-configuration diagnostics in the annotation and summary for %s', async (locale, json, causeText, retryText) => {
    (core.getInput as jest.Mock).mockImplementation((key: string) => key === INPUT_KEYS.REPOSITORY_LOCALE ? locale : '');
    const { ConfigurationHandler: RealHandler } = jest.requireActual<typeof import('../../manager/description/configuration_handler')>('../../manager/description/configuration_handler');
    const updateDescription = jest.fn();
    const reader = new RealHandler({
      getDescription: jest.fn(async () => '<!-- copilot-configuration-start\n' + json + '\ncopilot-configuration-end -->'),
      updateDescription,
    });
    const failure = await reader.get({ owner: 'o', repository: 'r', issueNumber: 144, token: 'fixture' }).catch(error => error);
    await runGitHubActionEntry(async () => { throw failure; });
    const annotation = (core.setFailed as jest.Mock).mock.calls[0][0] as string;
    const markdown = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
    for (const surface of [annotation, markdown]) {
      expect(surface).toContain(causeText);
      expect(surface).toContain('144');
      expect(surface).toContain('configuration.invalid');
      expect(surface).toContain(failure.correlationId);
      expect(surface).toContain('#unsupported-stored-configuration');
      expect(surface).not.toContain('workflow.failed');
      expect(surface).not.toContain(json);
    }
    expect(annotation).toContain(retryText);
    expect(core.summary.write).toHaveBeenCalledTimes(1);
    expect(core.setFailed).toHaveBeenCalledTimes(1);
    expect(updateDescription).not.toHaveBeenCalled();
  });

  it('keeps the configuration failure when summary publication fails', async () => {
    (core.getInput as jest.Mock).mockReturnValue('');
    (core.summary.write as jest.Mock).mockRejectedValueOnce(new Error('PRIVATE-SUMMARY-FAILURE'));
    const failure = new ApplicationError('configuration.invalid', 'Safe detail.', {
      recovery: { id: 'stored-configuration-schema-missing', variables: { issueNumber: 144, expectedVersion: 3 } },
    });
    await expect(runGitHubActionEntry(async () => { throw failure; })).resolves.toBeUndefined();
    expect(core.setFailed).toHaveBeenCalledTimes(1);
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('configuration.invalid'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('PRIVATE-SUMMARY-FAILURE'));
  });

  it('publishes the same safe description-read recovery in the early annotation and Job Summary', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === INPUT_KEYS.REPOSITORY_LOCALE ? 'es-ES' : '');
    const failure = new ApplicationError('provider.rate-limited', 'PRIVATE-PROVIDER-BODY', {
      recovery: { id: 'issue-description-read-failed', variables: {
        operation: 'issues.get', reason: 'http-403', permission: 'issues-read',
      } },
    });

    const { ConfigurationHandler: RealHandler } = jest.requireActual<typeof import('../../manager/description/configuration_handler')>('../../manager/description/configuration_handler');
    const reader = new RealHandler({
      getDescription: jest.fn().mockRejectedValue(failure),
      updateDescription: jest.fn(),
    });
    const propagated = await reader.get({ owner: 'o', repository: 'r', issueNumber: 144, token: 'fixture' })
      .catch(error => error);
    expect(propagated).toBe(failure);
    expect(logError).not.toHaveBeenCalled();

    await runGitHubActionEntry(async () => { throw propagated; });

    const annotation = (core.setFailed as jest.Mock).mock.calls[0][0] as string;
    const markdown = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
    for (const surface of [annotation, markdown]) {
      expect(surface).toContain('issues.get');
      expect(surface).toContain('http-403');
      expect(surface).toContain('issues-read');
      expect(surface).toContain('provider.rate-limited');
      expect(surface).toContain(failure.correlationId);
      expect(surface).not.toContain('PRIVATE-PROVIDER-BODY');
    }
    expect(core.summary.write).toHaveBeenCalledTimes(1);
    expect(core.setFailed).toHaveBeenCalledTimes(1);
    expect(jest.mocked(logError).mock.calls.filter(([error]) => error === failure)).toHaveLength(1);
  });

  it('keeps a description-read failure when its early summary cannot be written', async () => {
    (core.getInput as jest.Mock).mockReturnValue('');
    (core.summary.write as jest.Mock).mockRejectedValueOnce(new Error('PRIVATE-SUMMARY-FAILURE'));
    const failure = new ApplicationError('provider.unavailable', 'Safe detail.', {
      recovery: { id: 'issue-description-read-failed', variables: {
        operation: 'issues.get', reason: 'transport-timeout', permission: 'issues-read',
      } },
    });

    await expect(runGitHubActionEntry(async () => { throw failure; })).resolves.toBeUndefined();
    expect(core.setFailed).toHaveBeenCalledTimes(1);
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('transport-timeout'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('PRIVATE-SUMMARY-FAILURE'));
  });

  it('lets Node preserve an existing failure exit code after a resolved run', async () => {
    const previousExitCode = process.exitCode;
    process.exitCode = 1;
    const run = jest.fn().mockResolvedValue(undefined);

    try {
      await runGitHubActionEntry(run);

      expect(run).toHaveBeenCalledTimes(1);
      expect(process.exitCode).toBe(1);
      expect(core.setFailed).not.toHaveBeenCalled();
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it('converts an unhandled rejection into an action failure without forcing process exit', async () => {
    await runGitHubActionEntry(jest.fn().mockRejectedValue(new Error('PRIVATE-entry failed')));

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: unexpected'));
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Retryable: No'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('GitHub Action execution failed.'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('PRIVATE-entry failed'));
    expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining('unexpected'));
    expect(core.summary.addRaw).not.toHaveBeenCalledWith(expect.stringContaining('PRIVATE-entry failed'));
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });

  it('keeps the original unclassified failure when its diagnostic summary cannot be written', async () => {
    (core.summary.write as jest.Mock).mockRejectedValueOnce(new Error('PRIVATE-SUMMARY-FAILURE'));

    await expect(runGitHubActionEntry(jest.fn().mockRejectedValue(new Error('PRIVATE-SETUP-FAILURE'))))
      .resolves.toBeUndefined();

    expect(core.setFailed).toHaveBeenCalledTimes(1);
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: unexpected'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('PRIVATE-SETUP-FAILURE'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('PRIVATE-SUMMARY-FAILURE'));
  });

  it.each([
    ['en-US', 'Execution setup stopped before the requested action could run.'],
    ['es-MX', 'La preparación de la ejecución se detuvo antes de iniciar la acción solicitada.'],
  ])('shows the closed setup stage in both early failure surfaces for %s', async (locale, stage) => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === INPUT_KEYS.REPOSITORY_LOCALE ? locale : '');
    const failure = new ApplicationError('unexpected', 'PRIVATE-UNTRUSTED-SETUP-DETAIL', {
      recovery: { id: 'execution-setup-unclassified', variables: {} },
    });

    await runGitHubActionEntry(async () => { throw failure; });

    const annotation = (core.setFailed as jest.Mock).mock.calls[0][0] as string;
    const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
    for (const surface of [annotation, summary]) {
      expect(surface).toContain(stage);
      expect(surface).toContain(failure.correlationId);
      expect(surface).not.toContain('PRIVATE-UNTRUSTED-SETUP-DETAIL');
    }
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });

  it('uses a bundled repository locale for failures before execution is available', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === INPUT_KEYS.REPOSITORY_LOCALE ? 'es-MX' : '');

    await runGitHubActionEntry(jest.fn().mockRejectedValue(new Error('entry failed')));

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Impacto:'));
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Código de error: unexpected'));
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Reintentable: No'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Impact:'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('entry failed'));
  });

  it('falls back atomically to English when the early locale input is invalid', async () => {
    (core.getInput as jest.Mock).mockImplementation((key: string) =>
      key === INPUT_KEYS.REPOSITORY_LOCALE ? 'not a locale' : '');

    await runGitHubActionEntry(jest.fn().mockRejectedValue(new Error('entry failed')));

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Impact:'));
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: unexpected'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Impacto:'));
    expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('entry failed'));
  });
});


it('routes the isolated issue subaction before identity setup, agents, mainRun or completion', async () => {
  mockMainRun.mockClear(); mockExecutionAdmissionInvoke.mockClear(); mockProvision.mockClear();
  jest.mocked(core.getInput).mockImplementation(name => name === 'issue-event-admission-mode' ? 'inspect' : '');
  mockIssueAdmission.mockResolvedValue(undefined);
  const before = process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP;
  process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP = '1';
  try {
    await runGitHubAction();
    expect(mockIssueAdmission).toHaveBeenCalledWith('inspect');
    expect(mockMainRun).not.toHaveBeenCalled(); expect(mockExecutionAdmissionInvoke).not.toHaveBeenCalled(); expect(mockProvision).not.toHaveBeenCalled();
  } finally {
    if (before === undefined) delete process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP;
    else process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP = before;
  }
});


it('keeps private admission-mode keys out of ordinary root input maps', async () => {
  const beforeFlag = process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP; const beforeJson = process.env.INPUT_VARS_JSON;
  delete process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP;
  process.env.INPUT_VARS_JSON = '{"issue-event-admission-mode":"inspect"}';
  mockIssueAdmission.mockClear(); mockExecutionAdmissionInvoke.mockClear();
  jest.mocked(core.getInput).mockImplementation(name => name === 'token' ? 'product' : name === 'issue-event-admission-mode' ? 'inspect' : '');
  mockExecutionAdmissionInvoke.mockRejectedValueOnce(new Error('NORMAL_ENTRY_REACHED'));
  try {
    await expect(runGitHubAction()).rejects.toThrow('NORMAL_ENTRY_REACHED');
    expect(mockIssueAdmission).not.toHaveBeenCalled(); expect(mockExecutionAdmissionInvoke).toHaveBeenCalledTimes(1);
  } finally {
    if (beforeFlag === undefined) delete process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP; else process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP = beforeFlag;
    if (beforeJson === undefined) delete process.env.INPUT_VARS_JSON; else process.env.INPUT_VARS_JSON = beforeJson;
  }
});
