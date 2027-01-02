import { canonicalGitObjectId } from '../git_object_id';

export type BugbotContextCoverageStatus = "complete" | "partial";

export type BugbotContextSource =
  | "selection"
  | "previous-findings"
  | "human-conversation"
  | "issue-comments"
  | "pull-request-comments"
  | "pull-request-reviews"
  | "review-threads"
  | "diff"
  | "rules";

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
  readonly pullRequestSelection:
    | { readonly kind: "event"; readonly number?: number }
    | { readonly kind: "exact-head"; readonly required: boolean };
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

export type BugbotCanonicalPullRequestSelection =
  | { readonly kind: "canonical"; readonly pullRequest: BugbotPullRequestIdentity; readonly reason: "event" | "exact-head" }
  | { readonly kind: "none" }
  | { readonly kind: "ambiguous"; readonly candidateCount: 2 }
  | { readonly kind: "stale"; readonly reason: string };

export function selectCanonicalBugbotPullRequest(
  target: BugbotReviewTarget,
  candidates: readonly BugbotPullRequestIdentity[],
  source: "event" | "exact-head",
): BugbotCanonicalPullRequestSelection {
  if (source === "exact-head" && candidates.length === 0) return { kind: "none" };
  if (source === "exact-head" && candidates.length > 1) {
    return { kind: "ambiguous", candidateCount: 2 };
  }
  if (candidates.length !== 1) {
    return { kind: "stale", reason: "The event pull request could not be verified." };
  }
  const candidate = candidates[0];
  const headSha = canonicalGitObjectId(candidate.headSha);
  if (headSha === undefined) {
    return { kind: "stale", reason: "The selected pull request head revision is invalid." };
  }
  const canonicalCandidate = headSha === candidate.headSha
    ? candidate
    : { ...candidate, headSha };
  const mismatch = identityMismatch(target, canonicalCandidate);
  return mismatch
    ? { kind: "stale", reason: mismatch }
    : { kind: "canonical", pullRequest: canonicalCandidate, reason: source };
}

export function summarizeBugbotCoverage(
  sources: readonly BugbotSourceCoverage[],
): BugbotContextCoverage {
  return {
    status: sources.some((source) => source.status === "partial") ? "partial" : "complete",
    sources,
  };
}

export function completeBugbotSourceCoverage(
  source: BugbotContextSource,
  items: number,
  pagesFetched: number = items > 0 ? 1 : 0,
): BugbotSourceCoverage {
  return {
    source,
    status: "complete",
    pagesFetched,
    itemsFetched: items,
    itemsRetained: items,
    omittedItems: 0,
    truncatedItems: 0,
    limitReached: false,
  };
}

function identityMismatch(
  target: BugbotReviewTarget,
  candidate: BugbotPullRequestIdentity,
): string | undefined {
  if (candidate.state !== "open") return "The selected pull request is not open.";
  const eventSelection = target.pullRequestSelection;
  if (eventSelection.kind === "event"
    && eventSelection.number !== undefined
    && candidate.number !== eventSelection.number) {
    return "The selected pull request does not match the event target.";
  }
  if (!matchesBaseRepository(target, candidate)) {
    return "The selected pull request belongs to a different base repository.";
  }
  // issue_comment identifies a PR by its provider marker and number but does not
  // include head repository/ref fields. Constrain the head only when the trigger
  // actually supplied a ref; the verified provider identity then becomes the
  // revision used by both freshness checks.
  if (!matchesConstrainedHead(target, candidate)) {
    return "The selected pull request head does not match the review target.";
  }
  if (target.expectedHeadSha !== undefined) {
    const expectedHeadSha = canonicalGitObjectId(target.expectedHeadSha);
    if (expectedHeadSha === undefined || candidate.headSha !== expectedHeadSha) {
      return "The selected pull request head revision is stale.";
    }
  }
  return undefined;
}

function matchesBaseRepository(
  target: BugbotReviewTarget,
  candidate: BugbotPullRequestIdentity,
): boolean {
  const targetRepository = target.repository;
  const candidateRepository = candidate.baseRepository;
  return (targetRepository.id === undefined || candidateRepository.id === targetRepository.id)
    && candidateRepository.owner.toLowerCase() === targetRepository.owner.toLowerCase()
    && candidateRepository.name.toLowerCase() === targetRepository.name.toLowerCase();
}

function matchesConstrainedHead(
  target: BugbotReviewTarget,
  candidate: BugbotPullRequestIdentity,
): boolean {
  return target.headRef === ""
    || (candidate.headRepositoryOwner.toLowerCase() === target.headOwner.toLowerCase()
      && candidate.headRef === target.headRef);
}
