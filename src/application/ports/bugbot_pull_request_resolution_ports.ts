import type {
  PullRequestReviewThreadStateQueryPort,
  BoundPullRequestReviewThreadStateQueryPort,
  PullRequestReviewComment,
  PullRequestReviewSummary,
  PullRequestReviewCommentListQueryPort,
  PullRequestReviewCommentUpdatePort,
  PullRequestReviewSummaryQueryPort,
  PullRequestReviewSummaryUpdatePort,
  PullRequestReviewThreadCommandPort,
} from "./pull_request_review_comment_ports";

export interface BugbotPullRequestResolutionPort
  extends
    PullRequestReviewCommentListQueryPort,
    PullRequestReviewCommentUpdatePort,
    PullRequestReviewSummaryQueryPort,
    PullRequestReviewSummaryUpdatePort,
    PullRequestReviewThreadCommandPort,
    Partial<PullRequestReviewThreadStateQueryPort> {}

/** Re-adjudicating a withdrawn dismissal requires the optional fresh-thread query. */
export interface BoundBugbotPullRequestResolutionPort extends Partial<BoundPullRequestReviewThreadStateQueryPort> {
  listPullRequestReviewComments(pullRequestNumber: number): Promise<PullRequestReviewComment[]>;
  listPullRequestReviews(pullRequestNumber: number): Promise<PullRequestReviewSummary[]>;
  updatePullRequestReview(pullRequestNumber: number, reviewIdentity: string, body: string): Promise<void>;
  updatePullRequestReviewComment(commentIdentity: string, body: string): Promise<void>;
  resolvePullRequestReviewThread(
    pullRequestNumber: number,
    commentIdentity: string,
  ): Promise<void>;
  unresolvePullRequestReviewThread(
    pullRequestNumber: number,
    commentIdentity: string,
  ): Promise<void>;
}
