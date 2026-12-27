import * as github from '@actions/github';
import { readTrustedProducerTarget } from '../github_bugbot_trusted_producer_target';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn() }));

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const source = { owner: 'vypdev', repo: 'copilot', repositoryId: 123, runId: 100, attempt: 1 };
const run = (change: Record<string, unknown> = {}) => ({
    id: 100, run_attempt: 1, workflow_id: 456, path: '.github/workflows/copilot_pull_request.yml',
    event: 'pull_request', status: 'completed', conclusion: 'success', repository: { id: 123 },
    head_repository: { id: 123 }, head_sha: head, head_branch: 'feature/42-change', pull_requests: [], ...change,
});
const pull = (change: Record<string, unknown> = {}) => ({
    number: 42, state: 'open', head: { sha: head, ref: 'feature/42-change', repo: { id: 123 } },
    base: { sha: base, repo: { id: 123 } }, ...change,
});

describe('authenticated source target for trusted Bugbot producer', () => {
    const getWorkflowRun = jest.fn();
    const getPull = jest.fn();
    let listed: ReturnType<typeof pull>[];
    beforeEach(() => {
        getWorkflowRun.mockReset().mockResolvedValue({ data: run() });
        getPull.mockReset().mockResolvedValue({ data: pull() });
        listed = [pull()];
        jest.mocked(github.getOctokit).mockReturnValue({ rest: { actions: { getWorkflowRun },
            pulls: { get: getPull, list: 'list-pulls' } },
        paginate: { iterator: async function* () { yield { data: listed }; } } } as never);
    });

    it('resolves a unique current PR when GitHub omits source run associations', async () => {
        await expect(readTrustedProducerTarget('read-token', source)).resolves.toEqual({
            repositoryId: 123, pullNumber: 42, headSha: head, baseSha: base,
        });
        expect(getWorkflowRun).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', run_id: 100 });
        expect(getPull).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', pull_number: 42 });
    });

    it('uses the single authenticated source-run association without listing unrelated PRs', async () => {
        getWorkflowRun.mockResolvedValue({ data: run({ pull_requests: [{ number: 42 }] }) });
        const iterator = jest.fn();
        jest.mocked(github.getOctokit).mockReturnValue({ rest: { actions: { getWorkflowRun },
            pulls: { get: getPull, list: 'list-pulls' } }, paginate: { iterator } } as never);
        await expect(readTrustedProducerTarget('read-token', source)).resolves.toEqual({
            repositoryId: 123, pullNumber: 42, headSha: head, baseSha: base,
        });
        expect(iterator).not.toHaveBeenCalled();
    });

    it('rejects ambiguous run associations and more than 3000 unassociated open PRs', async () => {
        getWorkflowRun.mockResolvedValue({ data: run({ pull_requests: [{ number: 42 }, { number: 43 }] }) });
        await expect(readTrustedProducerTarget('read-token', source)).resolves.toBeUndefined();
        expect(getPull).not.toHaveBeenCalled();
        getWorkflowRun.mockResolvedValue({ data: run() });
        listed = Array.from({ length: 3001 }, (_, index) => pull({ number: index + 100,
            head: { sha: 'c'.repeat(40), ref: 'other', repo: { id: 123 } } }));
        await expect(readTrustedProducerTarget('read-token', source)).resolves.toBeUndefined();
        expect(getPull).not.toHaveBeenCalled();
    });

    it('rejects ambiguous PRs and a head moved between listing and exact read', async () => {
        listed = [pull(), pull({ number: 43 })];
        await expect(readTrustedProducerTarget('read-token', source)).resolves.toBeUndefined();
        expect(getPull).not.toHaveBeenCalled();
        listed = [pull()];
        getPull.mockResolvedValue({ data: pull({ head: { sha: 'c'.repeat(40), ref: 'feature/42-change', repo: { id: 123 } } }) });
        await expect(readTrustedProducerTarget('read-token', source)).resolves.toBeUndefined();
    });

    it('rejects an unrelated or canceled workflow before model dispatch', async () => {
        for (const change of [{ path: '.github/workflows/other.yml' }, { conclusion: 'cancelled' },
            { head_repository: { id: 999 } }, { run_attempt: 2 }]) {
            getWorkflowRun.mockResolvedValue({ data: run(change) });
            await expect(readTrustedProducerTarget('read-token', source)).resolves.toBeUndefined();
        }
    });
});
