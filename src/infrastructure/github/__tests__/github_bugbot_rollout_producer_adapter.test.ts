import * as github from '@actions/github';
import { readCurrentBugbotRolloutProducer } from '../github_bugbot_rollout_producer_adapter';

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
