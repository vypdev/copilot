import type { BugbotContextPorts } from '../../application/ports/bugbot_context_ports';
import type { BugbotReviewSourcePort } from '../../application/ports/bugbot_review_source_ports';
import { BugbotIssueCommentQueryRepository } from '../../data/repository/issue/bugbot_issue_comment_query_repository';
import { PullRequestChangesRepository } from '../../data/repository/pull_request/pull_request_changes_repository';
import { PullRequestLifecycleRepository } from '../../data/repository/pull_request/pull_request_lifecycle_repository';
import { PullRequestReviewCommentQueryRepository } from '../../data/repository/pull_request/pull_request_review_comment_query_repository';
import { PullRequestReviewThreadRepository } from '../../data/repository/pull_request/pull_request_review_thread_repository';
import { BugbotGitReviewSourceAdapter } from '../filesystem/bugbot_git_review_source_adapter';
import { WorkspaceBugbotRulesRepository } from '../filesystem/workspace_bugbot_rules_repository';
import { createGraphqlTransportClient } from './github_project_client_factory';
import { createPullRequestChangesClient, createPullRequestLifecycleClient, createPullRequestReviewCommentClient } from './github_pull_request_client_factory';
import { completeBugbotSourceCoverage } from '../../domain/bugbot/context';

/** Read capabilities only. The pilot never constructs publication, review, check or receipt ports. */
export function createIsolatedBugbotShadowReadComposition(binding: {
    readonly owner: string; readonly repository: string; readonly token: string; readonly workspace: string;
}): { readonly context: BugbotContextPorts; readonly source: BugbotReviewSourcePort } {
    const { owner, repository, token } = binding;
    const lifecycle = new PullRequestLifecycleRepository(createPullRequestLifecycleClient());
    const changes = new PullRequestChangesRepository(createPullRequestChangesClient());
    const review = new PullRequestReviewCommentQueryRepository(createPullRequestReviewCommentClient());
    const graph = createGraphqlTransportClient();
    const issues = new BugbotIssueCommentQueryRepository(graph);
    const threads = new PullRequestReviewThreadRepository(graph);
    const rules = new WorkspaceBugbotRulesRepository(binding.workspace);
    return {
        source: new BugbotGitReviewSourceAdapter(binding.workspace),
        context: {
            getSourceBoundPullRequest: number => lifecycle.getBugbotSourceBoundPullRequestIdentity(owner, repository, number, token),
            getPullRequest: number => lifecycle.getBugbotSourceBoundPullRequestIdentity(owner, repository, number, token),
            findOpenPullRequestsByExactHead: (headOwner, headRef) =>
                lifecycle.findOpenBugbotPullRequestsByExactHead(owner, repository, headOwner, headRef, token),
            listIssueComments: async number => {
                const result = await issues.listBugbotIssueCommentsBounded(owner, repository, number, token);
                return { value: result.items, coverage: result.coverage };
            },
            listPullRequestReviewComments: async number => {
                const result = await review.listBugbotPullRequestReviewCommentsBounded(owner, repository, number, token);
                return { value: result.items, coverage: result.coverage };
            },
            listPullRequestReviews: async number => {
                const value = await review.listPullRequestReviews(owner, repository, number, token);
                return { value, coverage: completeBugbotSourceCoverage('pull-request-reviews', value.length, Math.ceil(value.length / 100)) };
            },
            listPullRequestReviewThreadStates: async number => {
                const result = await threads.listBugbotPullRequestReviewThreadStatesBounded(owner, repository, number, token);
                return { value: result.states, coverage: result.coverage };
            },
            getReviewDiffSnapshot: async (number, expectedHeadSha) => {
                const result = await changes.getBoundedBugbotReviewDiffSnapshot(owner, repository, number, token, expectedHeadSha);
                return { value: result.snapshot, coverage: result.coverage };
            },
            getPullRequestHeadSha: number => changes.getPullRequestHeadSha(owner, repository, number, token),
            getPullRequestReviewCommentBody: (number, commentId) =>
                review.getPullRequestReviewCommentBody(owner, repository, number, commentId, token),
            loadRules: (paths, revision) => rules.loadRules(paths, revision),
        },
    };
}
