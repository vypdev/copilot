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

export interface GuardedExcludedReviewFacts {
    readonly analysisJob: string;
    readonly acknowledgmentJob: string;
    readonly forkVerified: boolean;
    readonly currentSourceValid: boolean;
    readonly botIdentityValid: boolean;
    readonly reviewHistoryComplete: boolean;
    readonly activeBotApproval: boolean;
    readonly eligibleHumanApproval: boolean;
}

export type GuardedExcludedReviewDecision = { readonly state: 'human'; readonly reason: 'fork-requires-human-decision' }
    | { readonly state: 'blocked'; readonly reason: 'analysis-incomplete' | 'fork-unverified'
        | 'source-stale' | 'bot-identity-unverified' | 'review-history-incomplete' | 'prior-bot-approval'
        | 'human-review-required' };

/** Forks cannot receive secrets or guarded bot approval; an older approval may not survive this exception. */
export function decideGuardedExcludedReview(facts: GuardedExcludedReviewFacts): GuardedExcludedReviewDecision {
    if (facts.analysisJob !== 'skipped' || facts.acknowledgmentJob !== 'skipped') {
        return { state: 'blocked', reason: 'analysis-incomplete' };
    }
    if (!facts.forkVerified) return { state: 'blocked', reason: 'fork-unverified' };
    if (!facts.currentSourceValid) return { state: 'blocked', reason: 'source-stale' };
    if (!facts.botIdentityValid) return { state: 'blocked', reason: 'bot-identity-unverified' };
    if (facts.activeBotApproval) return { state: 'blocked', reason: 'prior-bot-approval' };
    if (!facts.reviewHistoryComplete) return { state: 'blocked', reason: 'review-history-incomplete' };
    if (!facts.eligibleHumanApproval) return { state: 'blocked', reason: 'human-review-required' };
    return { state: 'human', reason: 'fork-requires-human-decision' };
}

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
