import * as core from '@actions/core';
import * as github from '@actions/github';
import { runIsolatedBugbotShadowAction } from '../isolated_bugbot_shadow_action';
import { runIsolatedShadowPilot, IsolatedShadowPilotPhaseError } from '../../application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case';
import { createIsolatedBugbotShadowReadComposition } from '../../infrastructure/composition/isolated_bugbot_shadow_read_composition';
import { prepareGithubAgentRuntime } from '../github_action_runtime';
import { resolveBugbotShadowConfiguration } from '../../application/policies/bugbot_shadow_configuration_policy';

jest.mock('@actions/github', () => ({ context: { payload: {}, repo: { owner: 'vypdev', repo: 'copilot' } }, getOctokit: jest.fn() }));
jest.mock('@actions/core', () => ({ getInput: jest.fn(), setFailed: jest.fn(),
    summary: { addRaw: jest.fn().mockReturnThis(), write: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../github_action_input', () => ({ getGithubActionInput: jest.fn((key: string) => key === 'token' ? 'read-token' : '') }));
jest.mock('../agent_input_builder', () => ({ buildAgentTasksFromInputs: jest.fn() }));
jest.mock('../github_action_runtime', () => ({ prepareGithubAgentRuntime: jest.fn() }));
jest.mock('../../application/policies/bugbot_shadow_configuration_policy', () => ({
    readBugbotVerifierOverrides: jest.fn(() => ({})), resolveBugbotShadowConfiguration: jest.fn(),
}));
jest.mock('../../application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case', () => ({
    ...jest.requireActual('../../application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case'),
    runIsolatedShadowPilot: jest.fn(),
}));
jest.mock('../../infrastructure/composition/isolated_bugbot_shadow_read_composition', () => ({
    createIsolatedBugbotShadowReadComposition: jest.fn(),
}));
jest.mock('../../infrastructure/composition/agent_capability_composition_root', () => ({ createFindingsQueryPort: jest.fn(() => ({})) }));
jest.mock('../../infrastructure/bugbot/installed_bugbot_shadow_adapter', () => ({ createInstalledBugbotShadowVerifier: jest.fn(() => ({})) }));
jest.mock('../../infrastructure/bugbot/github_bugbot_ci_reader', () => ({ createGitHubBugbotCiReader: jest.fn(() => ({})) }));

const head = 'a'.repeat(40), base = 'b'.repeat(40);
const pair = { provider: 'codex', modelProvider: 'openai', model: 'synthetic-model', effort: 'medium' };
const pull = { number: 42, state: 'open', draft: false, baseRepository: { owner: 'vypdev', name: 'copilot', id: 7 },
    headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', headRef: 'feature/canary', headSha: head,
    baseSha: base, baseRefSha: base, baseRef: 'develop' };

beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(process.env, { GITHUB_TRIGGERING_ACTOR: 'maintainer', GITHUB_WORKFLOW_REF:
        'vypdev/copilot/.github/workflows/copilot_bugbot_isolated_shadow.yml@refs/heads/master',
        GITHUB_WORKFLOW_SHA: 'c'.repeat(40), BUGBOT_SHADOW_PILOT_CANARY_PR: '42', GITHUB_WORKSPACE: '/trusted' });
    Object.assign(github.context, { eventName: 'repository_dispatch', ref: 'refs/heads/master', actor: 'maintainer',
        serverUrl: 'https://github.com', runId: 99, repo: { owner: 'vypdev', repo: 'copilot' },
        payload: { action: 'copilot_bugbot_isolated_shadow_v1', repository: { id: 7, private: false, default_branch: 'master' },
            client_payload: { pull_number: 42, head_sha: head, base_sha: base, base_ref: 'develop' } } });
    (core.getInput as jest.Mock).mockImplementation((key: string) => ({
        'isolated-shadow-pull-number': '42', 'isolated-shadow-head-sha': head,
        'isolated-shadow-base-sha': base, 'isolated-shadow-base-ref': 'develop',
    } as Record<string, string>)[key] ?? '');
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: {
        repos: {
            getCollaboratorPermissionLevel: jest.fn().mockResolvedValue({ data: { permission: 'write' } }),
            get: jest.fn().mockResolvedValue({ data: { id: 7, visibility: 'public', private: false, default_branch: 'master' } }),
        },
        users: { getByUsername: jest.fn().mockResolvedValue({ data: { type: 'User' } }) }, actions: {},
    } });
    (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValue({
        context: { getSourceBoundPullRequest: jest.fn().mockResolvedValue(pull) }, source: {},
    });
    const tasks = { reviewer: pair, findings: pair, fixer: pair };
    jest.requireMock('../agent_input_builder').buildAgentTasksFromInputs.mockReturnValue(tasks);
    (resolveBugbotShadowConfiguration as jest.Mock).mockReturnValue(pair);
    (runIsolatedShadowPilot as jest.Mock).mockResolvedValue({ state: 'complete', phase: 'completed',
        candidates: 1, verified: 1, confirmed: 0, refuted: 1, inconclusive: 0, technical: 0, overflow: 0, bInvoked: true,
        observations: [{ number: 1, verdict: 'refuted', citations: 1 }] });
    (core.summary.addRaw as jest.Mock).mockReturnValue(core.summary);
    (core.summary.write as jest.Mock).mockResolvedValue(undefined);
});
afterEach(() => {
    for (const key of ['GITHUB_TRIGGERING_ACTOR', 'GITHUB_WORKFLOW_REF', 'GITHUB_WORKFLOW_SHA',
        'BUGBOT_SHADOW_PILOT_CANARY_PR', 'GITHUB_WORKSPACE']) delete process.env[key];
});

describe('isolated shadow Action boundary', () => {
    it('records cancellation during the first source read before starting A or B', async () => {
        const getSourceBoundPullRequest = jest.fn().mockImplementationOnce(async () => {
            (process.listeners('SIGTERM').at(-1) as () => void)();
            return pull;
        });
        (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValueOnce({ context: { getSourceBoundPullRequest }, source: {} });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **canceled**. Phase: admission.');
        expect(summary).toContain('Candidates: 0; B invoked: no;');
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
    });
    it('runs one admitted public canary and writes only the bounded Job Summary', async () => {
        await runIsolatedBugbotShadowAction();
        expect(runIsolatedShadowPilot).toHaveBeenCalledTimes(1);
        expect((createIsolatedBugbotShadowReadComposition as jest.Mock).mock.results[0].value.context.getSourceBoundPullRequest)
            .toHaveBeenCalledTimes(2);
        expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining('refuted: 1'));
        expect(core.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining('Candidate 1: refuted; citations: 1.'));
        expect(core.setFailed).not.toHaveBeenCalled();
    });
    it('suppresses completed verdicts when the source moves after B and before the summary', async () => {
        const liveHead = 'd'.repeat(40);
        const getSourceBoundPullRequest = jest.fn().mockResolvedValueOnce(pull).mockResolvedValueOnce({ ...pull, headSha: liveHead });
        (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValueOnce({ context: { getSourceBoundPullRequest }, source: {} });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **stale**. Phase: summary.');
        expect(summary).toContain('Candidates: 1; B invoked: yes; confirmed: 0; refuted: 0;');
        expect(summary).toContain('Stale identity: head.');
        expect(summary).not.toContain('Candidate 1: refuted');
        expect(summary).not.toContain(liveHead);
        expect(core.setFailed).toHaveBeenCalledWith('Isolated Bugbot shadow pilot source became stale.');
    });
    it('reports a final source read failure without publishing the completed verdict', async () => {
        const getSourceBoundPullRequest = jest.fn().mockResolvedValueOnce(pull).mockRejectedValueOnce(new Error('PRIVATE FAILURE'));
        (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValueOnce({ context: { getSourceBoundPullRequest }, source: {} });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **technical-failure**. Phase: summary-workflow.failed.');
        expect(summary).toContain('Candidates: 1; B invoked: yes; confirmed: 0; refuted: 0;');
        expect(summary).not.toContain('Candidate 1: refuted');
        expect(summary).not.toContain('PRIVATE FAILURE');
    });
    it('does not report completion when cancellation arrives during the final source read', async () => {
        const getSourceBoundPullRequest = jest.fn().mockResolvedValueOnce(pull).mockImplementationOnce(async () => {
            (process.listeners('SIGTERM').at(-1) as () => void)();
            return pull;
        });
        (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValueOnce({ context: { getSourceBoundPullRequest }, source: {} });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **canceled**. Phase: summary.');
        expect(summary).toContain('Candidates: 1; B invoked: yes;');
        expect(core.setFailed).toHaveBeenCalledWith('Isolated Bugbot shadow pilot was canceled.');
    });
    it('preserves completed B evidence when the final source read fails during cancellation', async () => {
        const getSourceBoundPullRequest = jest.fn().mockResolvedValueOnce(pull).mockImplementationOnce(async () => {
            (process.listeners('SIGTERM').at(-1) as () => void)();
            throw new Error('PRIVATE FAILURE');
        });
        (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValueOnce({ context: { getSourceBoundPullRequest }, source: {} });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **canceled**. Phase: summary.');
        expect(summary).toContain('Candidates: 1; B invoked: yes; confirmed: 0; refuted: 1;');
        expect(summary).not.toContain('PRIVATE FAILURE');
    });
    it('rejects a different PR number before agent runtime or A/B calls', async () => {
        process.env.BUGBOT_SHADOW_PILOT_CANARY_PR = '43';
        await runIsolatedBugbotShadowAction();
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('admission-validation.invalid-input'));
    });
    it.each([
        ['wrong event type', { action: 'other' }],
        ['missing base SHA', { client_payload: { pull_number: 42, head_sha: head, base_ref: 'develop' } }],
        ['extra payload field', { client_payload: { pull_number: 42, head_sha: head, base_sha: base, base_ref: 'develop', extra: 'x' } }],
    ])('rejects %s before model use', async (_name, update) => {
        Object.assign(github.context, { payload: { ...github.context.payload, ...update } });
        await runIsolatedBugbotShadowAction();
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('admission-validation.invalid-input'));
    });
    it('names a stale head without starting either provider', async () => {
        const liveHead = 'd'.repeat(40);
        (createIsolatedBugbotShadowReadComposition as jest.Mock).mockReturnValueOnce({
            context: { getSourceBoundPullRequest: jest.fn().mockResolvedValue({ ...pull, headSha: liveHead }) }, source: {},
        });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Stale identity: head.');
        expect(summary).not.toContain(liveHead);
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
    });
    it('rejects an internal repository even when the event private flag is false', async () => {
        const octokit = github.getOctokit('read-token') as ReturnType<typeof github.getOctokit>;
        (octokit.rest.repos.get as unknown as jest.Mock).mockResolvedValueOnce({ data: {
            id: 7, visibility: 'internal', private: false, default_branch: 'master',
        } });
        await runIsolatedBugbotShadowAction();
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('admission-validation.invalid-input'));
    });
    it('rejects a bot account even when it has write permission', async () => {
        const octokit = github.getOctokit('read-token') as ReturnType<typeof github.getOctokit>;
        (octokit.rest.users.getByUsername as unknown as jest.Mock).mockResolvedValueOnce({ data: { type: 'Bot' } });
        await runIsolatedBugbotShadowAction();
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('admission-validation.invalid-input'));
    });
    it('checks the original dispatch actor even when a maintainer re-runs the job', async () => {
        Object.assign(github.context, { actor: 'dispatch-bot' });
        process.env.GITHUB_TRIGGERING_ACTOR = 'maintainer';
        const octokit = github.getOctokit('read-token') as ReturnType<typeof github.getOctokit>;
        (octokit.rest.users.getByUsername as unknown as jest.Mock).mockResolvedValueOnce({ data: { type: 'Bot' } });
        await runIsolatedBugbotShadowAction();
        expect(octokit.rest.users.getByUsername).toHaveBeenCalledWith({ username: 'dispatch-bot' });
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
    });
    it('blocks a different provider before model dispatch', async () => {
        (resolveBugbotShadowConfiguration as jest.Mock).mockReturnValue({ ...pair, provider: 'opencode' });
        await runIsolatedBugbotShadowAction();
        expect(prepareGithubAgentRuntime).not.toHaveBeenCalled();
        expect(runIsolatedShadowPilot).not.toHaveBeenCalled();
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('configuration-configuration.unsupported'));
    });
    it('reports the exact safe verifier phase and no model content', async () => {
        (runIsolatedShadowPilot as jest.Mock).mockRejectedValueOnce(new IsolatedShadowPilotPhaseError('verification', 'provider-unavailable',
            new Error('PRIVATE RESPONSE MUST NOT LEAK')));
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('verification-provider-unavailable');
        expect(summary).not.toContain('PRIVATE RESPONSE MUST NOT LEAK');
        expect(core.setFailed).toHaveBeenCalled();
    });
    it('retains the candidate count and unknown B start after a verifier exception', async () => {
        (runIsolatedShadowPilot as jest.Mock).mockImplementationOnce(async (_admission, _detector, _verifier, _ports, _signal,
            onProgress: (progress: { candidates: number; verified: number; bInvoked: 'unknown' }) => void) => {
            onProgress({ candidates: 1, verified: 0, bInvoked: 'unknown' });
            throw new IsolatedShadowPilotPhaseError('verification', 'unavailable', new Error('Synthetic failure'));
        });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **technical-failure**. Phase: verification-unavailable.');
        expect(summary).toContain('Candidates: 1; B invoked: unknown; confirmed: 0; refuted: 0;');
    });
    it('retains completed B invocation after a later technical exception', async () => {
        (runIsolatedShadowPilot as jest.Mock).mockImplementationOnce(async (_admission, _detector, _verifier, _ports, _signal,
            onProgress: (progress: { candidates: number; verified: number; bInvoked: true }) => void) => {
            onProgress({ candidates: 1, verified: 1, bInvoked: true });
            throw new Error('Synthetic final freshness failure');
        });
        await runIsolatedBugbotShadowAction();
        const summary = (core.summary.addRaw as jest.Mock).mock.calls[0][0] as string;
        expect(summary).toContain('Status: **technical-failure**. Phase: analysis-workflow.failed.');
        expect(summary).toContain('Candidates: 1; B invoked: yes; confirmed: 0; refuted: 0;');
        expect(summary).toContain('B observations: 1.');
    });
});
