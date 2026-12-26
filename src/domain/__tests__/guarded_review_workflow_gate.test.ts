import { decideGuardedExcludedReview, decideGuardedReviewWorkflowGate, type GuardedReviewWorkflowGateFacts } from '../guarded_review_workflow_gate';

const clean = (): GuardedReviewWorkflowGateFacts => ({
    analysisJob: 'success', acknowledgmentJob: 'success', handoffValid: true,
    handoffConclusion: 'success', currentSourceValid: true, currentReviewValid: true,
    currentReviewConclusion: 'success',
});

describe('guarded fork exclusion', () => {
    const excluded = () => ({ analysisJob: 'skipped', acknowledgmentJob: 'skipped', forkVerified: true,
        currentSourceValid: true, botIdentityValid: true, reviewHistoryComplete: true,
        activeBotApproval: false, eligibleHumanApproval: true });
    it('leaves a verified fork with an eligible human approval for the human decision path', () => {
        expect(decideGuardedExcludedReview(excluded())).toEqual({ state: 'human', reason: 'fork-requires-human-decision' });
    });
    it.each([
        [{ analysisJob: 'failure' }, 'analysis-incomplete'],
        [{ acknowledgmentJob: 'success' }, 'analysis-incomplete'],
        [{ forkVerified: false }, 'fork-unverified'],
        [{ currentSourceValid: false }, 'source-stale'],
        [{ botIdentityValid: false }, 'bot-identity-unverified'],
        [{ reviewHistoryComplete: false }, 'review-history-incomplete'],
        [{ activeBotApproval: true }, 'prior-bot-approval'],
        [{ eligibleHumanApproval: false }, 'human-review-required'],
    ])('blocks an unproved exception or retained bot approval', (change, reason) => {
        expect(decideGuardedExcludedReview({ ...excluded(), ...change })).toEqual({ state: 'blocked', reason });
    });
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
