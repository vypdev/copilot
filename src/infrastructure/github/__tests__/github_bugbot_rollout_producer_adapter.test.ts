import * as github from '@actions/github';
import { readCurrentBugbotRolloutProducer, readExactTrustedBugbotRolloutProducer } from '../github_bugbot_rollout_producer_adapter';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn() }));

const target = { owner: 'vypdev', repo: 'copilot', repositoryId: 123, pullNumber: 42, workflowId: 456 };
const pull = () => ({ head: { sha: 'a'.repeat(40), repo: { id: 123 } },
    base: { repo: { id: 123 } }, merge_commit_sha: 'b'.repeat(40) });
const run = (overrides: Record<string, unknown> = {}) => ({ id: 100, workflow_id: 456,
    check_suite_id: 200, head_repository: { id: 123 }, head_sha: 'a'.repeat(40),
    run_attempt: 1, status: 'completed', conclusion: 'success', pull_requests: [{ number: 42 }], ...overrides });

describe('authenticated Bugbot producer read', () => {
    const get = jest.fn();
    const listWorkflowRuns = jest.fn();
    beforeEach(() => {
        get.mockReset().mockResolvedValue({ data: pull() });
        listWorkflowRuns.mockReset().mockImplementation(async ({ head_sha }) => ({ data: {
            workflow_runs: head_sha === 'a'.repeat(40) ? [run()] : [],
        } }));
        jest.mocked(github.getOctokit).mockReturnValue({ rest: { pulls: { get }, actions: { listWorkflowRuns } } } as never);
    });

    it('reads only exact producer workflow runs for the current PR head and merge', async () => {
        await expect(readCurrentBugbotRolloutProducer('read-token', target))
            .resolves.toEqual({ workflowId: 456, checkSuiteId: 200 });
        expect(listWorkflowRuns).toHaveBeenCalledTimes(2);
        expect(listWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ workflow_id: 456,
            head_sha: 'a'.repeat(40), per_page: 100 }));
    });

    it('stops at a foreign PR repository before reading workflow runs', async () => {
        get.mockResolvedValue({ data: { ...pull(), head: { sha: 'a'.repeat(40), repo: { id: 999 } } } });
        await expect(readCurrentBugbotRolloutProducer('read-token', target)).resolves.toBeUndefined();
        expect(listWorkflowRuns).not.toHaveBeenCalled();
    });

    it('rejects a producer run associated with another PR', async () => {
        listWorkflowRuns.mockResolvedValue({ data: { workflow_runs: [run({ pull_requests: [{ number: 43 }] })] } });
        await expect(readCurrentBugbotRolloutProducer('read-token', target)).resolves.toBeUndefined();
    });
});

describe('exact trusted default-branch producer wakeup', () => {
    const sourceSha = 'a'.repeat(40);
    const defaultSha = 'd'.repeat(40);
    const scope = { ...target, runId: 500, attempt: 1, defaultBranch: 'master', defaultSha, sourceSha };
    const native = (change: Record<string, unknown> = {}) => ({
        id: 500, run_attempt: 1, workflow_id: 456, check_suite_id: 200,
        event: 'workflow_run', path: '.github/workflows/copilot_bugbot_verification_producer.yml',
        head_repository: { id: 123 }, repository: { id: 123 }, head_branch: 'master', head_sha: defaultSha,
        display_title: `Copilot verification · ${sourceSha}`, status: 'completed', conclusion: 'success', ...change,
    });
    const getWorkflowRun = jest.fn();
    const getPull = jest.fn();
    let runs: ReturnType<typeof native>[];
    beforeEach(() => {
        getWorkflowRun.mockReset().mockResolvedValue({ data: native() });
        getPull.mockReset().mockResolvedValue({ data: { number: 42, state: 'open',
            head: { sha: sourceSha, repo: { id: 123 } }, base: { repo: { id: 123 } } } });
        runs = [native()];
        jest.mocked(github.getOctokit).mockReturnValue({ rest: {
            actions: { getWorkflowRun, listWorkflowRuns: 'list-runs' }, pulls: { get: getPull },
        }, paginate: { iterator: async function* () { yield { data: runs }; } } } as never);
    });

    it('binds only the completed native producer run and current PR source', async () => {
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toEqual({
            workflowId: 456, checkSuiteId: 200, runId: 500, attempt: 1,
            defaultSha, sourceSha,
        });
    });

    it('accepts a producer path qualified by the authenticated default branch only', async () => {
        getWorkflowRun.mockResolvedValue({ data: native({ path: '.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/master' }) });
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toMatchObject({ runId: 500, sourceSha });
        getWorkflowRun.mockResolvedValue({ data: native({ path: '.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/feature' }) });
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
    });

    it('rejects PR-head, foreign, failed and older producer runs', async () => {
        for (const change of [
            { head_sha: sourceSha }, { head_repository: { id: 999 } },
            { path: '.github/workflows/copilot_pull_request.yml' },
            { conclusion: 'failure' }, { display_title: 'Copilot verification · invalid' },
        ]) {
            getWorkflowRun.mockResolvedValue({ data: native(change) });
            await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
        }
        getWorkflowRun.mockResolvedValue({ data: native() });
        runs = [native({ id: 501, conclusion: 'failure' }), native()];
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
    });
});
