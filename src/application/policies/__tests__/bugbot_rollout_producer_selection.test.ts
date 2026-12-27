import { selectBugbotRolloutProducer, type BugbotRolloutProducerRun } from '../bugbot_rollout_producer_selection';

const scope = { repositoryId: 123, pullNumber: 42, workflowId: 456, headSha: 'a'.repeat(40),
    testedMergeSha: 'b'.repeat(40) };
const run = (overrides: Partial<BugbotRolloutProducerRun> = {}): BugbotRolloutProducerRun => ({
    id: 100, workflowId: 456, checkSuiteId: 200, headRepositoryId: 123, headSha: 'a'.repeat(40),
    attempt: 1, status: 'completed', conclusion: 'success', pullNumbers: [42], ...overrides,
});

describe('Bugbot rollout producer selection', () => {
    it('selects the newest completed same-repository run for the same PR and head', () => {
        expect(selectBugbotRolloutProducer(scope, [run({ id: 99 }), run()]))
            .toEqual({ workflowId: 456, checkSuiteId: 200 });
    });

    it('accepts a source-bound tested merge revision', () => {
        expect(selectBugbotRolloutProducer(scope, [run({ headSha: 'b'.repeat(40) })]))
            .toEqual({ workflowId: 456, checkSuiteId: 200 });
    });

    it('rejects foreign PRs, forks, workflows, and revisions', () => {
        for (const foreign of [
            run({ pullNumbers: [43] }), run({ headRepositoryId: 999 }),
            run({ workflowId: 999 }), run({ headSha: 'c'.repeat(40) }),
        ]) expect(selectBugbotRolloutProducer(scope, [foreign])).toBeUndefined();
    });

    it('does not fall back to an older clean run when the latest is failed or incomplete', () => {
        for (const latest of [run({ id: 101, conclusion: 'failure' }),
            run({ id: 101, status: 'in_progress', conclusion: null })]) {
            expect(selectBugbotRolloutProducer(scope, [run(), latest])).toBeUndefined();
        }
    });

    it('rejects duplicate latest attempt identities and invalid check-suite IDs', () => {
        expect(selectBugbotRolloutProducer(scope, [run(), run()])).toBeUndefined();
        expect(selectBugbotRolloutProducer(scope, [run({ checkSuiteId: 0 })])).toBeUndefined();
    });
});
