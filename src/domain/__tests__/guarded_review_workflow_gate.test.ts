import { decideGuardedReviewWorkflowGate, type GuardedReviewWorkflowGateFacts } from '../guarded_review_workflow_gate';

const clean = (): GuardedReviewWorkflowGateFacts => ({
    analysisJob: 'success', acknowledgmentJob: 'success', handoffValid: true,
    handoffConclusion: 'success', currentSourceValid: true, currentReviewValid: true,
    currentReviewConclusion: 'success',
});

describe('guarded Review workflow gate', () => {
    it('permits only the current authenticated complete Review', () => {
        expect(decideGuardedReviewWorkflowGate(clean())).toEqual({ state: 'clean', reason: 'current-review-complete' });
    });

    it.each([
        [{ analysisJob: 'skipped' }, 'analysis-incomplete'],
        [{ analysisJob: 'failure' }, 'analysis-incomplete'],
        [{ acknowledgmentJob: 'skipped' }, 'writer-unconfirmed'],
        [{ acknowledgmentJob: 'failure' }, 'writer-unconfirmed'],
        [{ handoffValid: false }, 'handoff-invalid'],
        [{ handoffConclusion: 'neutral' }, 'review-inconclusive'],
        [{ handoffConclusion: 'failure' }, 'review-inconclusive'],
        [{ currentSourceValid: false }, 'source-stale'],
        [{ currentReviewValid: false }, 'review-unverified'],
        [{ currentReviewConclusion: 'neutral' }, 'review-inconclusive'],
        [{ currentReviewConclusion: 'skipped' }, 'review-inconclusive'],
    ])('blocks an incomplete or inconclusive attempt', (change, reason) => {
        expect(decideGuardedReviewWorkflowGate({ ...clean(), ...change })).toEqual({ state: 'blocked', reason });
    });
});
