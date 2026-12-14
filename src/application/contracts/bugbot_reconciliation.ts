import type { BugbotMutationDiagnostic } from '../errors/bugbot_mutation_error';
import type { BugbotIssueComment } from '../ports/bugbot_issue_read_ports';
import type { BugbotReviewNavigation } from '../ports/bugbot_review_navigation_ports';
import type {
  PullRequestReviewComment,
  PullRequestReviewSummary,
  PullRequestReviewThreadState,
} from '../ports/pull_request_review_comment_ports';
import type {
  BugbotProjectedFinding,
  BugbotReviewProjection,
} from '../../domain/bugbot/review_projection';
import type { BugbotContextCoverage } from '../../domain/bugbot/context';
import type { AgentConfiguration } from '../../domain/agent';

export interface BugbotVerificationStatus {
  readonly mode: 'enforced';
  readonly generation: number;
  readonly detector: Readonly<AgentConfiguration>;
  readonly verifier: Readonly<AgentConfiguration>;
}

/** Narrow runtime facts required to reconcile one analyzed pull-request head. */
export interface BugbotReconciliationTarget {
  readonly pullRequestNumber: number;
  readonly linkedIssueNumber?: number;
  readonly analyzedHeadSha: string;
  readonly baseSha?: string;
  readonly baseRefSha?: string;
  readonly trustedAuthorLogin?: string;
  readonly locale: string;
  readonly verificationStatus?: BugbotVerificationStatus;
}

export type BugbotSnapshotSurfaceState =
  | 'verified'
  | 'failed'
  | 'not-applicable';

/**
 * Completeness is explicit per independently readable surface. Empty verified
 * collections and failed reads must never be confused during reconciliation.
 */
export interface BugbotSnapshotCompleteness {
  readonly linkedIssueComments: BugbotSnapshotSurfaceState;
  readonly pullRequestComments: BugbotSnapshotSurfaceState;
  readonly reviewThreads: BugbotSnapshotSurfaceState;
  readonly reviews: BugbotSnapshotSurfaceState;
  readonly conversation: BugbotSnapshotSurfaceState;
  readonly navigation: BugbotSnapshotSurfaceState;
}

export interface BugbotReconciliationSnapshot {
  readonly verifiedHeadSha: string;
  readonly linkedIssueComments: readonly BugbotIssueComment[];
  readonly pullRequestComments: readonly PullRequestReviewComment[];
  readonly reviewThreads: Readonly<Record<string, PullRequestReviewThreadState>>;
  readonly reviews: readonly PullRequestReviewSummary[];
  readonly conversationComments: readonly BugbotIssueComment[];
  readonly navigation?: BugbotReviewNavigation;
  readonly completeness: BugbotSnapshotCompleteness;
}

export type BugbotReconciliationSnapshotResult =
  | {
      readonly kind: 'current';
      readonly snapshot: BugbotReconciliationSnapshot;
    }
  | {
      readonly kind: 'superseded';
      readonly verifiedHeadSha: string;
    };

export type BugbotPresentationDiagnostic =
  | { readonly code: 'finding-mutation-failed'; readonly mutation: BugbotMutationDiagnostic }
  | { readonly code: 'operation-failed'; readonly operatorMessage: string }
  | { readonly code: 'identity-unavailable' }
  | { readonly code: 'snapshot-pull-request-comments-failed' }
  | { readonly code: 'snapshot-review-threads-failed' }
  | { readonly code: 'snapshot-reviews-failed' }
  | { readonly code: 'snapshot-conversation-failed' }
  | { readonly code: 'snapshot-linked-issue-comments-failed' }
  | { readonly code: 'snapshot-navigation-failed' }
  | { readonly code: 'marker-malformed' }
  | { readonly code: 'provider-omitted-findings'; readonly count: number }
  | { readonly code: 'published-finding-unobservable'; readonly findingId: string }
  | { readonly code: 'review-update-failed'; readonly reviewIdentity: string }
  | { readonly code: 'review-updates-pending'; readonly count: number }
  | { readonly code: 'status-card-writer-queued' }
  | { readonly code: 'status-card-source-unverified' }
  | { readonly code: 'status-card-update-failed' };

export interface BugbotReconciliationPlan {
  readonly findings: readonly BugbotProjectedFinding[];
  readonly diagnostics: readonly BugbotPresentationDiagnostic[];
  readonly coverage: BugbotContextCoverage;
}

export interface BugbotPresentationReport {
  readonly projection: BugbotReviewProjection;
  readonly reviewUpdates: number;
  readonly pendingReviewUpdates: number;
  readonly statusCardOperation: 'created' | 'updated' | 'unchanged' | 'published' | 'pending' | 'failed';
  readonly errors: readonly Error[];
}
