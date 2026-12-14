import { hasVisibleCommentContent } from '../../../domain/comment_content_policy';
import { logDebugInfo, logError } from "../../../utils/logger";
import type { GithubClientPort } from "../../../infrastructure/github/ports/github_client_provider_port";
import type {
    GithubIssueComment,
    GithubIssueContentClient,
} from "../../../infrastructure/github/ports/github_issue_provider_ports";
import { requireArrayPage } from "../github/github_pagination_policy";
import { toApplicationError } from '../../../application/errors/application_error';
import { getGithubErrorStatus, githubIssueDescriptionReadReason, githubReadErrorCode, isGithubPermissionDenied } from '../github/github_error_policy';
import type { IssueCommentRemovalOutcome } from '../../../application/ports/issue_lifecycle_ports';

export interface IssueComment {
    id: number;
    body: string | null;
    user?: { login?: string };
    createdAt?: string;
}

export class IssueContentRepository {
    constructor(private readonly githubClient: GithubClientPort<GithubIssueContentClient>) {}
    updateDescription = async (
        owner: string,
        repo: string,
        issueNumber: number,
        description: string,
        token: string,
    ): Promise<void> => {
        const octokit = this.githubClient.getClient(token);
        try {
            await octokit.rest.issues.update({
                owner,
                repo,
                issue_number: issueNumber,
                body: description,
            });
        } catch (error) {
            logError(toApplicationError(error, 'provider.unavailable', 'Unable to update the issue description.'));
            throw error;
        }
    };

    getDescription = async (
        owner: string,
        repo: string,
        issueNumber: number,
        token: string,
    ): Promise<string | undefined> => {
        if (issueNumber === -1) {
            return undefined;
        }
        const octokit = this.githubClient.getClient(token);
        try {
            const { data: issue } = await octokit.rest.issues.get({
                owner,
                repo,
                issue_number: issueNumber,
            });
            return issue.body ?? '';
        } catch (error) {
            const reason = githubIssueDescriptionReadReason(error);
            throw toApplicationError(error, githubReadErrorCode(error),
                `GitHub issues.get could not read the issue or pull-request description (${reason}).`, {
                    recovery: { id: 'issue-description-read-failed', variables: {
                        operation: 'issues.get', reason, permission: 'issues-read',
                    } },
                });
        }
    };

    getIssueDescription = async (
        owner: string,
        repository: string,
        issueNumber: number,
        token: string,
    ): Promise<string> => {
        const octokit = this.githubClient.getClient(token);
        const { data: issue } = await octokit.rest.issues.get({
            owner,
            repo: repository,
            issue_number: issueNumber,
        });
        return issue.body ?? '';
    };

    addComment = async (
        owner: string,
        repository: string,
        issueNumber: number,
        comment: string,
        token: string,
        options?: { commitSha?: string },
    ): Promise<void> => {
        if (!hasVisibleCommentContent(comment)) {
            logDebugInfo(`Skipped empty comment publication for Issue ${issueNumber}.`);
            return;
        }

        void options;
        const octokit = this.githubClient.getClient(token);
        await octokit.rest.issues.createComment({
            owner,
            repo: repository,
            issue_number: issueNumber,
            body: comment,
        });
        logDebugInfo(`Comment added to Issue ${issueNumber}.`);
    };

    updateComment = async (
        owner: string,
        repository: string,
        issueNumber: number,
        commentId: number,
        comment: string,
        token: string,
        options?: { commitSha?: string },
    ): Promise<void> => {
        if (!hasVisibleCommentContent(comment)) {
            logDebugInfo(`Skipped empty comment update for Issue ${issueNumber}.`);
            return;
        }

        void options;
        const octokit = this.githubClient.getClient(token);
        await octokit.rest.issues.updateComment({
            owner,
            repo: repository,
            comment_id: commentId,
            body: comment,
        });
        logDebugInfo(`Comment ${commentId} updated in Issue ${issueNumber}.`);
    };

    removeComment = async (
        owner: string,
        repository: string,
        issueNumber: number,
        commentId: number,
        token: string,
    ): Promise<IssueCommentRemovalOutcome> => {
        const octokit = this.githubClient.getClient(token);
        try {
            await octokit.rest.issues.deleteComment({
                owner,
                repo: repository,
                comment_id: commentId,
            });
            logDebugInfo(`Duplicate comment ${commentId} removed from Issue ${issueNumber}.`);
            return 'removed';
        } catch (error) {
            const status = getGithubErrorStatus(error);
            if (status === 404) {
                logDebugInfo(`Duplicate comment ${commentId} was already absent from Issue ${issueNumber}.`);
                return 'removed';
            }
            if (isGithubPermissionDenied(error)) {
                logDebugInfo(`Duplicate comment ${commentId} cannot be removed from Issue ${issueNumber}; compacting it instead.`);
                return 'compaction-required';
            }
            throw error;
        }
    };

    listIssueComments = async (
        owner: string,
        repository: string,
        issueNumber: number,
        token: string,
    ): Promise<IssueComment[]> => {
        const octokit = this.githubClient.getClient(token);
        const all: IssueComment[] = [];
        for await (const response of octokit.paginate.iterator(octokit.rest.issues.listComments, {
            owner,
            repo: repository,
            issue_number: issueNumber,
            per_page: 100,
        })) {
            const page = requireArrayPage<GithubIssueComment>(response.data, 'issue comments');
            for (const comment of page) {
                all.push({
                    id: comment.id,
                    body: comment.body ?? null,
                    user: comment.user as { login?: string } | undefined,
                    ...(comment.created_at ? { createdAt: comment.created_at } : {}),
                });
            }
        }
        return all;
    };

}
