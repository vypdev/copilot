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
        created_at: '2026-12-11T10:00:00Z',
        event: 'workflow_run', path: '.github/workflows/copilot_bugbot_verification_producer.yml',
        head_repository: { id: 123 }, repository: { id: 123 }, head_branch: 'master', head_sha: defaultSha,
        display_title: `Copilot verification · ${sourceSha}`, status: 'completed', conclusion: 'success', ...change,
    });
    const getWorkflowRun = jest.fn();
    const getPull = jest.fn();
    const listWorkflowRuns = jest.fn();
    let runs: ReturnType<typeof native>[];
    beforeEach(() => {
        getWorkflowRun.mockReset().mockResolvedValue({ data: native() });
        getPull.mockReset().mockResolvedValue({ data: { number: 42, state: 'open',
            head: { sha: sourceSha, repo: { id: 123 } }, base: { repo: { id: 123 } } } });
        runs = [native()];
        listWorkflowRuns.mockReset().mockImplementation(async ({ created, page }) => ({ data: {
            total_count: runs.length,
            workflow_runs: created === '>=2026-12-11T10:00:00Z' ? runs.slice((page - 1) * 100, page * 100) : [],
        } }));
        jest.mocked(github.getOctokit).mockReturnValue({ rest: {
            actions: { getWorkflowRun, listWorkflowRuns }, pulls: { get: getPull },
        } } as never);
    });

    it('binds only the completed native producer run and current PR source', async () => {
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toEqual({
            workflowId: 456, checkSuiteId: 200, runId: 500, attempt: 1,
            defaultSha, sourceSha,
        });
        expect(listWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ workflow_id: 456,
            created: '>=2026-12-11T10:00:00Z', page: 1, per_page: 100 }));
    });

    it('does not scan unrelated workflow history before the authenticated run', async () => {
        // The API is queried with the producer timestamp, so a repository with
        // thousands of older runs still returns the bounded current window.
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toMatchObject({ runId: 500 });
        expect(listWorkflowRuns).toHaveBeenCalledTimes(1);
        expect(listWorkflowRuns.mock.calls[0][0].created).toBe('>=2026-12-11T10:00:00Z');
    });

    it('checks every newer page before accepting the authenticated run', async () => {
        runs = [...Array.from({ length: 100 }, (_, index) => native({ id: 700 + index,
            display_title: 'Copilot verification · another revision' })), native()];
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toMatchObject({ runId: 500 });
        expect(listWorkflowRuns).toHaveBeenCalledTimes(2);
        expect(listWorkflowRuns).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    });

    it('fails closed if the filtered window exceeds GitHub search completeness', async () => {
        listWorkflowRuns.mockResolvedValue({ data: { total_count: 1001, workflow_runs: [native()] } });
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
        expect(listWorkflowRuns).toHaveBeenCalledTimes(1);
    });

    it('fails closed on incomplete or malformed filtered pages', async () => {
        listWorkflowRuns.mockResolvedValueOnce({ data: { total_count: 2, workflow_runs: [native()] } });
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
        listWorkflowRuns.mockResolvedValueOnce({ data: { total_count: 1, workflow_runs: undefined } });
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
        runs = [...Array.from({ length: 100 }, (_, index) => native({ id: 700 + index,
            display_title: 'Copilot verification · another revision' })), native()];
        listWorkflowRuns.mockImplementation(async ({ page }) => ({ data: {
            total_count: 101, workflow_runs: page === 1 ? runs.slice(0, 100) : undefined,
        } }));
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
    });

    it('rejects a later attempt for the same source run and a missing current attempt', async () => {
        runs = [native({ run_attempt: 2 }), native()];
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
        runs = [native({ id: 501, display_title: 'Copilot verification · another revision' })];
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
    });

    it('fails closed when the authenticated producer creation time is unavailable', async () => {
        getWorkflowRun.mockResolvedValue({ data: native({ created_at: 'invalid' }) });
        await expect(readExactTrustedBugbotRolloutProducer('read-token', scope)).resolves.toBeUndefined();
        expect(listWorkflowRuns).not.toHaveBeenCalled();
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
