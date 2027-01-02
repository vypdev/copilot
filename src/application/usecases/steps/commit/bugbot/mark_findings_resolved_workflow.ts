import type { BugbotFindingResolutionPorts } from '../../../../../application/ports/bugbot_finding_resolution_ports';
import { logError } from '../../../../ports/logging_ports';
import type { BugbotContext } from './types';
import type {
    BugbotFindingResolution,
    ExistingPullRequestFindingInfo,
    ExistingReviewSummaryFindingInfo,
} from '../../../../../domain/bugbot/finding';
import { resolveIssueFinding } from './resolve_issue_finding';
import { resolvePullRequestFinding } from './resolve_pull_request_finding';
import { isHumanResolver } from '../../../../../domain/bugbot/review_state';
import { bugbotMutationError } from '../../../../errors/bugbot_mutation_error';
import { ApplicationError } from '../../../../errors/application_error';
import type { BugbotContextSelectionContext } from './bugbot_review_operation_context';
import type { BugbotMessageCatalog } from '../../../../policies/bugbot_message_catalog';
import { resolvePullRequestReviewSummaryFinding } from './resolve_pull_request_review_summary_finding';

export interface MarkFindingsResolvedParam {
    operation: BugbotContextSelectionContext;
    context: BugbotContext;
    resolvedFindingIds: Set<string>;
    resolvedFindingResolutions?: ReadonlyMap<string, BugbotFindingResolution>;
    ports: BugbotFindingResolutionPorts;
    catalog?: BugbotMessageCatalog;
}

export async function markFindingsResolved(param: MarkFindingsResolvedParam): Promise<ApplicationError[]> {
    const errors: ApplicationError[] = [];
    for (const [findingId, existing] of Object.entries(param.context.existingByFindingId)) {
        await repairExistingPullRequestFinding(param.ports, param.operation, findingId, existing.pullRequest, errors, param.catalog);
        if (!param.resolvedFindingIds.has(findingId)) continue;
        await resolvePullRequestIfNeeded(param, findingId, existing.pullRequest, errors);
        await resolveReviewSummaryIfNeeded(param, findingId, existing.reviewSummary, errors);
        await resolveIssueIfNeeded(param, findingId, existing.issue, errors);
    }
    return errors;
}

async function resolveReviewSummaryIfNeeded(
    param: MarkFindingsResolvedParam,
    findingId: string,
    destination: ExistingReviewSummaryFindingInfo | undefined,
    errors: ApplicationError[],
): Promise<void> {
    if (destination == null || destination.resolved) return;
    try {
        await resolvePullRequestReviewSummaryFinding(param.ports.pullRequestComments, {
            findingId,
            destination,
            trustedAuthorLogin: param.operation.trustedAuthorLogin,
            resolution: param.resolvedFindingResolutions?.get(findingId) ?? 'fixed',
        }, param.catalog);
    } catch (cause) {
        addResolutionError(errors, 'pull request', findingId, cause);
    }
}

async function repairExistingPullRequestFinding(
    ports: BugbotFindingResolutionPorts,
    operation: BugbotContextSelectionContext,
    findingId: string,
    destination: ExistingPullRequestFindingInfo | undefined,
    errors: ApplicationError[],
    catalog?: BugbotMessageCatalog,
): Promise<void> {
    if (destination == null) return;
    if (destination.resolution === 'dismissed' && destination.threadResolved === true) {
        await tryResolvePullRequestFinding(ports, findingId, destination, errors, 'dismissed', catalog);
        return;
    }
    if (!destination.resolved
        && destination.threadResolved === true
        && destination.threadResolvedByLogin != null
        && operation.trustedAuthorLogin?.trim()
        && !isHumanResolver(destination.threadResolvedByLogin, operation.trustedAuthorLogin)) {
        try {
            await ports.pullRequestComments.unresolvePullRequestReviewThread(
                destination.pullRequestNumber,
                destination.commentIdentity,
            );
        } catch (cause) {
            addResolutionError(errors, 'pull request', findingId, cause);
        }
    }
}

async function resolvePullRequestIfNeeded(
    param: MarkFindingsResolvedParam,
    findingId: string,
    destination: ExistingPullRequestFindingInfo | undefined,
    errors: ApplicationError[],
): Promise<void> {
    if (destination != null && (!destination.resolved || destination.verificationRequired === true)) {
        await tryResolvePullRequestFinding(
            param.ports,
            findingId,
            destination,
            errors,
            param.resolvedFindingResolutions?.get(findingId),
            param.catalog,
        );
    }
}

async function resolveIssueIfNeeded(
    param: MarkFindingsResolvedParam,
    findingId: string,
    destination: { commentId: number; resolved: boolean } | undefined,
    errors: ApplicationError[],
): Promise<void> {
    if (destination == null || destination.resolved) return;
    const comment = param.context.issueComments.find(item => item.id === destination.commentId);
    if (comment?.body == null) {
        addResolutionError(errors, 'issue', findingId);
        return;
    }
    try {
        await resolveIssueFinding(param.ports.issueComments, {
            findingId,
            comment: { id: comment.id, body: comment.body },
            issueNumber: param.operation.target.issueNumber,
            resolution: param.resolvedFindingResolutions?.get(findingId),
        }, param.catalog);
    } catch (cause) {
        addResolutionError(errors, 'issue', findingId, cause);
    }
}

async function tryResolvePullRequestFinding(
    ports: BugbotFindingResolutionPorts,
    findingId: string,
    destination: ExistingPullRequestFindingInfo,
    errors: ApplicationError[],
    resolution?: BugbotFindingResolution,
    catalog?: BugbotMessageCatalog,
): Promise<void> {
    try {
        await resolvePullRequestFinding(ports.pullRequestComments, {
            findingId,
            commentIdentity: destination.commentIdentity,
            pullRequestNumber: destination.pullRequestNumber,
            resolution,
            reopened: destination.resolved && destination.verificationRequired === true && destination.threadResolved === false,
        }, catalog);
    } catch (cause) {
        addResolutionError(errors, 'pull request', findingId, cause);
    }
}

function addResolutionError(errors: ApplicationError[], destination: 'issue' | 'pull request', findingId: string, cause?: unknown): void {
    const semanticError = destination === 'pull request'
        ? bugbotMutationError(cause, 'resolution', [findingId], 'mark-resolved')
        : new ApplicationError('provider.unavailable', 'Unable to mark an issue finding as resolved.');
    logError(semanticError);
    errors.push(semanticError);
}
