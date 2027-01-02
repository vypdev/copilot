export type BugbotContextCoverageStatus = "complete" | "partial";
export type BugbotContextSource = "selection" | "previous-findings" | "human-conversation" | "issue-comments" | "pull-request-comments" | "pull-request-reviews" | "review-threads" | "diff" | "rules";
export interface BugbotSourceCoverage {
    readonly source: BugbotContextSource;
    readonly status: BugbotContextCoverageStatus;
    readonly pagesFetched: number;
    readonly itemsFetched: number;
    readonly itemsRetained: number;
    readonly omittedItems: number;
    readonly truncatedItems: number;
    /** Exact bounded provider identities of retained conversation items truncated by the prompt. */
    readonly truncatedItemIds?: readonly string[];
    readonly limitReached: boolean;
    /** True when the provider page cap prevents fetching additional records. */
    readonly providerLimitReached?: boolean;
}
export interface BugbotContextCoverage {
    readonly status: BugbotContextCoverageStatus;
    readonly sources: readonly BugbotSourceCoverage[];
}
export interface BugbotReviewTarget {
    readonly repository: {
        readonly owner: string;
        readonly name: string;
        readonly id?: number;
    };
    readonly triggerKind: string;
    readonly issueNumber?: number;
    readonly headOwner: string;
    readonly headRef: string;
    readonly expectedHeadSha?: string;
    readonly pullRequestSelection: {
        readonly kind: "event";
        readonly number?: number;
    } | {
        readonly kind: "exact-head";
        readonly required: boolean;
    };
}
export interface BugbotPullRequestIdentity {
    /** Required by source-bound framed reviews; supplied by canonical provider facts. */
    readonly baseSha?: string;
    /** Live target branch tip; PR base.sha may retain an earlier comparison revision. */
    readonly baseRefSha?: string;
    readonly baseRef?: string;
    readonly changedFileCount?: number;
    readonly number: number;
    readonly state: "open" | "closed";
    readonly draft: boolean;
    readonly baseRepository: {
        readonly owner: string;
        readonly name: string;
        readonly id?: number;
    };
    readonly headRepositoryOwner: string;
    /** Optional for read-only review; repository writes require the provider-owned name. */
    readonly headRepositoryName?: string;
    readonly headRef: string;
    readonly headSha: string;
}
export type BugbotCanonicalPullRequestSelection = {
    readonly kind: "canonical";
    readonly pullRequest: BugbotPullRequestIdentity;
    readonly reason: "event" | "exact-head";
} | {
    readonly kind: "none";
} | {
    readonly kind: "ambiguous";
    readonly candidateCount: 2;
} | {
    readonly kind: "stale";
    readonly reason: string;
};
export declare function selectCanonicalBugbotPullRequest(target: BugbotReviewTarget, candidates: readonly BugbotPullRequestIdentity[], source: "event" | "exact-head"): BugbotCanonicalPullRequestSelection;
export declare function summarizeBugbotCoverage(sources: readonly BugbotSourceCoverage[]): BugbotContextCoverage;
export declare function completeBugbotSourceCoverage(source: BugbotContextSource, items: number, pagesFetched?: number): BugbotSourceCoverage;
