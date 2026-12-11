import { isTrustedProducerWorkflowPath, selectTrustedProducerTarget, type TrustedProducerPull, type TrustedProducerSourceRun } from '../bugbot_trusted_producer_target_policy';

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const run = (change: Partial<TrustedProducerSourceRun> = {}): TrustedProducerSourceRun => ({
    id: 100, attempt: 1, workflowId: 456, path: '.github/workflows/copilot_pull_request.yml',
    event: 'pull_request', status: 'completed', conclusion: 'success', repositoryId: 123,
    headRepositoryId: 123, headSha: head, headBranch: 'feature/42-change', pullNumbers: [], ...change,
});
const pull = (change: Partial<TrustedProducerPull> = {}): TrustedProducerPull => ({
    number: 42, state: 'open', headRepositoryId: 123, baseRepositoryId: 123,
    headSha: head, baseSha: base, headRef: 'feature/42-change', ...change,
});
const select = (source = run(), pulls: readonly TrustedProducerPull[] = [pull()]) =>
    selectTrustedProducerTarget(123, 100, 1, source, pulls);

describe('trusted producer PR source selection', () => {
    it('accepts only bare or exactly branch-qualified workflow paths', () => {
        expect(isTrustedProducerWorkflowPath('.github/workflows/copilot_bugbot_verification_producer.yml', 'master')).toBe(true);
        expect(isTrustedProducerWorkflowPath('.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/master', 'master')).toBe(true);
        expect(isTrustedProducerWorkflowPath('.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/feature', 'master')).toBe(false);
        expect(select(run({ path: '.github/workflows/copilot_pull_request.yml@refs/heads/feature/42-change' })))
            .toEqual({ repositoryId: 123, pullNumber: 42, headSha: head, baseSha: base });
        expect(select(run({ path: '.github/workflows/copilot_pull_request.yml@refs/heads/other' }))).toBeUndefined();
    });
    it('binds a single open same-repository PR even when GitHub omits workflow_run.pull_requests', () => {
        expect(select()).toEqual({ repositoryId: 123, pullNumber: 42, headSha: head, baseSha: base });
        expect(select(run({ conclusion: 'failure', pullNumbers: [42] }))).toEqual({
            repositoryId: 123, pullNumber: 42, headSha: head, baseSha: base,
        });
    });

    it('rejects forged, foreign, unfinished, canceled and obsolete source runs', () => {
        for (const change of [
            { id: 101 }, { attempt: 2 }, { workflowId: 0 },
            { path: '.github/workflows/other.yml' }, { event: 'push' },
            { status: 'in_progress' }, { conclusion: 'cancelled' },
            { repositoryId: 999 }, { headRepositoryId: 999 },
            { headSha: 'c'.repeat(40) }, { headBranch: 'other' },
            { pullNumbers: [43] }, { pullNumbers: [42, 43] },
        ]) expect(select(run(change))).toBeUndefined();
    });

    it('rejects moved, forked, closed, invalid or ambiguous PR targets', () => {
        for (const change of [
            { number: 0 }, { state: 'closed' }, { headRepositoryId: 999 },
            { baseRepositoryId: 999 }, { headSha: 'c'.repeat(40) },
            { baseSha: 'invalid' }, { headRef: 'other' },
        ]) expect(select(run(), [pull(change)])).toBeUndefined();
        expect(select(run(), [pull(), pull({ number: 43 })])).toBeUndefined();
    });
});
