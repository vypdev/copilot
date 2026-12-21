export interface GuardedReviewWorkflowGateFacts {
    readonly analysisJob: string;
    readonly acknowledgmentJob: string;
    readonly handoffValid: boolean;
    readonly handoffConclusion?: string;
    readonly currentSourceValid: boolean;
    readonly currentReviewValid: boolean;
    readonly currentReviewConclusion?: string | null;
}

export type GuardedReviewWorkflowGateDecision =
    | { readonly state: 'clean'; readonly reason: 'current-review-complete' }
    | { readonly state: 'blocked'; readonly reason: 'analysis-incomplete' | 'writer-unconfirmed'
        | 'handoff-invalid' | 'review-inconclusive' | 'source-stale' | 'review-unverified' };

/** A required Actions job must fail, not finish neutral or skipped, for every inconclusive attempt. */
export function decideGuardedReviewWorkflowGate(facts: GuardedReviewWorkflowGateFacts): GuardedReviewWorkflowGateDecision {
    if (facts.analysisJob !== 'success') return { state: 'blocked', reason: 'analysis-incomplete' };
    if (facts.acknowledgmentJob !== 'success') return { state: 'blocked', reason: 'writer-unconfirmed' };
    if (!facts.handoffValid) return { state: 'blocked', reason: 'handoff-invalid' };
    if (facts.handoffConclusion !== 'success') return { state: 'blocked', reason: 'review-inconclusive' };
    if (!facts.currentSourceValid) return { state: 'blocked', reason: 'source-stale' };
    if (!facts.currentReviewValid) return { state: 'blocked', reason: 'review-unverified' };
    if (facts.currentReviewConclusion !== 'success') return { state: 'blocked', reason: 'review-inconclusive' };
    return { state: 'clean', reason: 'current-review-complete' };
}
