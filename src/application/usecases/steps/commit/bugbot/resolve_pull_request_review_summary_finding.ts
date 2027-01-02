import type { BoundBugbotPullRequestResolutionPort } from '../../../../ports/bugbot_pull_request_resolution_ports';
import { PullRequestReviewOperationError } from '../../../../ports/pull_request_review_errors';
import type { ExistingReviewSummaryFindingInfo, BugbotFindingResolution } from '../../../../../domain/bugbot/finding';
import { githubUsersMatch } from '../../../../../domain/github_user_policy';
import {
  buildMarker,
  buildResolvedFindingNote,
  parseMarker,
  replaceMarkerInBody,
} from '../../../../policies/bugbot_finding_marker_policy';
import type { BugbotMessageCatalog } from '../../../../policies/bugbot_message_catalog';

/** Updates only an exact trusted review-summary marker after the reviewer resolved it. */
export async function resolvePullRequestReviewSummaryFinding(
  repository: BoundBugbotPullRequestResolutionPort,
  input: {
    findingId: string;
    destination: ExistingReviewSummaryFindingInfo;
    trustedAuthorLogin?: string;
    resolution: BugbotFindingResolution;
  },
  catalog?: BugbotMessageCatalog,
): Promise<void> {
  const { destination, findingId } = input;
  const reviews = await repository.listPullRequestReviews(destination.pullRequestNumber);
  const review = reviews.find(candidate => candidate.identity === destination.reviewIdentity);
  if (!review?.body || !input.trustedAuthorLogin?.trim()
      || !githubUsersMatch(review.authorLogin ?? '', input.trustedAuthorLogin)) {
    throw new PullRequestReviewOperationError('update-review');
  }
  const markers = parseMarker(review.body).filter(marker => marker.findingId === findingId);
  if (markers.length !== 1) throw new PullRequestReviewOperationError('update-review');
  const marker = markers[0];
  if ((destination.fingerprint && marker.fingerprint !== destination.fingerprint)
      || (destination.semanticFingerprint && marker.semanticFingerprint !== destination.semanticFingerprint)) {
    throw new PullRequestReviewOperationError('update-review');
  }
  if (marker.resolved) return;
  const replacement = `${buildResolvedFindingNote(input.resolution, catalog)}${buildMarker(
    findingId, true, marker.fingerprint, marker.semanticFingerprint, input.resolution,
  )}`;
  const updated = replaceMarkerInBody(review.body, findingId, true, replacement);
  if (!updated.found) throw new PullRequestReviewOperationError('update-review');
  if (updated.changed) {
    await repository.updatePullRequestReview(destination.pullRequestNumber, destination.reviewIdentity, updated.updated);
  }
}
