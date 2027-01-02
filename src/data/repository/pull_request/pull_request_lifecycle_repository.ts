import { PullRequestReviewOperationError } from '../../../application/ports/pull_request_review_errors';
import { toPullRequestReviewOperationError } from './pull_request_review_error_metadata';
import { canonicalGitObjectId } from '../../../domain/git_object_id';
import { logDebugInfo, logError } from "../../../utils/logger";
import type { PullRequestDescriptionDetails } from '../../../application/ports/pull_request_description_ports';
import type { PullRequestHeadShaPort } from '../../../application/ports/issue_management_ports';
import type { GithubClientPort } from "../../../infrastructure/github/ports/github_client_provider_port";
import type {
    GithubPullRequestLifecycleClient,
    GithubPullRequestSummary,
    GithubPullRequestLinkageResponse,
} from "../../../infrastructure/github/ports/github_pull_request_provider_ports";
import { ApplicationError, toApplicationError } from '../../../application/errors/application_error';
import { getGithubErrorStatus, githubReadErrorCode, githubReadFailureReason, isGithubRateLimited } from '../github/github_error_policy';
import type { BugbotPullRequestIdentity } from '../../../domain/bugbot/context';

export class PullRequestLifecycleRepository implements PullRequestHeadShaPort {
    constructor(private readonly githubClient: GithubClientPort<GithubPullRequestLifecycleClient>) {}
    /**
     * Returns the list of open pull request numbers whose head branch equals the given branch.
     * Used to sync size/progress labels from the issue to PRs when they are updated on push.
     */
    getOpenPullRequestNumbersByHeadBranch = async (
        owner: string,
        repository: string,
        headBranch: string,
        token: string,
    ): Promise<number[]> => {
        const octokit = this.githubClient.getClient(token);
        try {
            const pullRequests = await this.listOpenPullRequests(octokit, owner, repository, {
                head: `${owner}:${headBranch}`,
            });
            const numbers = pullRequests.map((pr) => pr.number);
            logDebugInfo(`Found ${numbers.length} open PR(s) for head branch "${headBranch}": ${numbers.join(', ') || 'none'}`);
            return numbers;
        } catch (error) {
            logError(toApplicationError(error, 'provider.unavailable', `Unable to list pull requests for branch ${headBranch}.`));
            throw error;
        }
    };

    getBugbotPullRequestIdentity = async (
        owner: string,
        repository: string,
        pullRequestNumber: number,
        token: string,
    ): Promise<BugbotPullRequestIdentity> => {
        try {
            return await this.readBugbotPullRequestIdentity(owner, repository, pullRequestNumber, token);
        } catch (error) {
            const semanticError = toApplicationError(
                error,
                'provider.unavailable',
                `Unable to verify pull request #${pullRequestNumber}.`,
            );
            logError(semanticError);
            throw semanticError;
        }
    };

    private async readBugbotPullRequestIdentity(owner: string, repository: string, pullRequestNumber: number,
        token: string): Promise<BugbotPullRequestIdentity> {
        const octokit = this.githubClient.getClient(token);
        if (!octokit.rest.pulls.get) throw new Error('Pull-request identity query is not available.');
        const { data } = await octokit.rest.pulls.get({ owner, repo: repository, pull_number: pullRequestNumber });
        try { return toBugbotPullRequestIdentity(data); }
        catch { throw new PullRequestReviewOperationError('get-source-bound-pr', { providerFailure: 'response-invalid' }); }
    }

    /** Large reviews additionally pin the current target branch, independently of cached PR base.sha. */
    getBugbotSourceBoundPullRequestIdentity = async (
        owner: string, repository: string, pullRequestNumber: number, token: string,
    ): Promise<BugbotPullRequestIdentity> => {
        try {
            const identity = await this.readBugbotPullRequestIdentity(owner, repository, pullRequestNumber, token);
            if (!identity.baseRef) throw new ApplicationError('provider.contract-invalid', 'The canonical pull request has no verified base ref.');
            const git = this.githubClient.getClient(token).rest.git;
            if (!git) throw new ApplicationError('configuration.unsupported', 'The source-bound branch identity query is unavailable.');
            const result = await git.getRef({ owner, repo: repository, ref: `heads/${identity.baseRef}` });
            const sha = canonicalGitObjectId(result.data?.object?.sha);
            if (result.data?.ref !== `refs/heads/${identity.baseRef}` || result.data?.object?.type !== 'commit' || !sha) {
                throw new ApplicationError('provider.contract-invalid', 'The live target branch identity could not be verified.');
            }
            return { ...identity, baseRefSha: sha };
        } catch (error) {
            if (error instanceof ApplicationError || error instanceof PullRequestReviewOperationError) throw error;
            const diagnostic = toPullRequestReviewOperationError(error, 'get-source-bound-pr');
            if (diagnostic.providerStatus === undefined && diagnostic.providerReference === undefined) throw error;
            throw diagnostic;
        }
    };

    findOpenBugbotPullRequestsByExactHead = async (
        owner: string,
        repository: string,
        headOwner: string,
        headRef: string,
        token: string,
    ): Promise<readonly BugbotPullRequestIdentity[]> => {
        const octokit = this.githubClient.getClient(token);
        let response: Awaited<ReturnType<typeof octokit.rest.pulls.list>>;
        try {
            response = await octokit.rest.pulls.list({
                owner,
                repo: repository,
                state: 'open',
                head: `${headOwner}:${headRef}`,
                per_page: 2,
                page: 1,
            });
        } catch (error) {
            const reason = githubReadFailureReason(error);
            throw toApplicationError(error, githubReadErrorCode(error),
                `GitHub pulls.list could not resolve the exact-head pull request (${reason}).`, {
                    recovery: { id: 'bugbot-exact-head-read-failed', variables: {
                        operation: 'pulls.list', reason, permission: 'pull-requests-read',
                    } },
                });
        }
        const { data } = response;
        if (!Array.isArray(data)) throw new ApplicationError('provider.contract-invalid',
            'GitHub pulls.list returned an invalid exact-head response.');
        try { return data.slice(0, 2).map(toBugbotPullRequestIdentity); }
        catch { throw new ApplicationError('provider.contract-invalid',
            'GitHub pulls.list returned an invalid exact-head pull-request identity.'); }
    };

    private async listOpenPullRequests(
        octokit: GithubPullRequestLifecycleClient,
        owner: string,
        repository: string,
        filters: Record<string, unknown> = {},
    ): Promise<GithubPullRequestSummary[]> {
        const allPullRequests: GithubPullRequestSummary[] = [];
        const maximumPages = 100;
        for (let page = 1; page <= maximumPages; page += 1) {
            const { data } = await octokit.rest.pulls.list({
                owner,
                repo: repository,
                state: 'open',
                per_page: 100,
                page,
                ...filters,
            });
            allPullRequests.push(...(data ?? []));
            if ((data ?? []).length < 100) return allPullRequests;
        }
        throw new Error(`Open pull request pagination exceeded ${maximumPages} pages.`);
    }

    /** Reads at most 200 closing references through the credential-bound API. */
    isLinked = async (
        owner: string,
        repository: string,
        pullRequestNumber: number,
        issueNumber: number,
        token: string,
    ): Promise<boolean> => {
        try {
            if (![pullRequestNumber, issueNumber].every(number => Number.isSafeInteger(number) && number > 0)) {
                throw new ApplicationError('validation.invalid-input', 'Linkage requires positive PR and issue numbers.');
            }
            const client = this.githubClient.getClient(token);
            if (!client.graphql) throw new ApplicationError('configuration.unsupported', 'Authenticated PR linkage queries are not supported by this installation.');
            const expectedRepository = `${owner}/${repository}`.toLowerCase();
            let cursor: string | null = null;
            for (let page = 0; page < 2; page += 1) {
                const result: GithubPullRequestLinkageResponse = await client.graphql<GithubPullRequestLinkageResponse>(`
                    query PullRequestIssueLinkage($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
                        repository(owner: $owner, name: $repo) {
                            nameWithOwner
                            pullRequest(number: $number) {
                                number
                                closingIssuesReferences(first: 100, after: $cursor) {
                                    nodes { number repository { nameWithOwner } }
                                    pageInfo { hasNextPage endCursor }
                                }
                            }
                        }
                    }`, { owner, repo: repository, number: pullRequestNumber, cursor });
                const resource = result?.repository;
                if (resource === null || resource?.pullRequest === null) {
                    throw new ApplicationError('provider.not-found', 'The requested pull request is unavailable to the configured credential.');
                }
                const pr = resource?.pullRequest;
                const references = pr?.closingIssuesReferences;
                if (typeof resource?.nameWithOwner !== 'string' || resource.nameWithOwner.toLowerCase() !== expectedRepository || pr?.number !== pullRequestNumber
                    || !Array.isArray(references?.nodes) || references.nodes.length > 100
                    || typeof references.pageInfo?.hasNextPage !== 'boolean'
                    || references.nodes.some(node => !node || !Number.isSafeInteger(node.number) || node.number <= 0
                        || typeof node.repository?.nameWithOwner !== 'string' || !node.repository.nameWithOwner)) {
                    throw new ApplicationError('provider.contract-invalid', 'GitHub did not return verifiable PR linkage evidence.');
                }
                if (references.nodes.some(node => node.number === issueNumber
                    && node.repository.nameWithOwner.toLowerCase() === expectedRepository)) return true;
                if (!references.pageInfo.hasNextPage) return false;
                const nextCursor = references.pageInfo.endCursor;
                if (typeof nextCursor !== 'string' || !nextCursor || nextCursor === cursor) {
                    throw new ApplicationError('provider.contract-invalid', 'GitHub returned incomplete linkage pagination.');
                }
                cursor = nextCursor;
            }
            throw new ApplicationError('provider.contract-invalid', 'PR linkage exceeds the fixed 200-reference inspection bound.');
        } catch (error) {
            const status = getGithubErrorStatus(error);
            const types = typeof error === 'object' && error !== null && 'errors' in error && Array.isArray(error.errors)
                ? error.errors.map((entry: { type?: string }) => entry?.type) : [];
            const code = isGithubRateLimited(error) || types.includes('RATE_LIMITED') ? 'provider.rate-limited'
                : status === 401 ? 'authorization.credential-invalid'
                : status === 403 || types.includes('FORBIDDEN') || types.includes('UNAUTHORIZED') ? 'authorization.denied'
                : status === 404 || types.includes('NOT_FOUND') ? 'provider.not-found' : 'provider.unavailable';
            const semanticError = toApplicationError(error, code, `Unable to inspect issue linkage for pull request #${pullRequestNumber}.`);
            logError(semanticError);
            throw semanticError;
        }
    };

    updateBaseBranch = async (
        owner: string,
        repository: string,
        pullRequestNumber: number,
        branch: string,
        token: string,
    ) => {
        const octokit = this.githubClient.getClient(token);
        await octokit.rest.pulls.update({
            owner: owner,
            repo: repository,
            pull_number: pullRequestNumber,
            base: branch,
        });

        logDebugInfo(`Changed base branch to ${branch}`);
    }

    updateDescription = async (
        owner: string,
        repository: string,
        pullRequestNumber: number,
        description: string,
        token: string,
    ) => {
        const octokit = this.githubClient.getClient(token);
        await octokit.rest.pulls.update({
            owner: owner,
            repo: repository,
            pull_number: pullRequestNumber,
            body: description,
        });

        logDebugInfo(`Updated PR #${pullRequestNumber} description with: ${description}`);
    }

    getDetails = async (
        owner: string,
        repository: string,
        pullRequestNumber: number,
        token: string,
    ): Promise<PullRequestDescriptionDetails> => {
        const octokit = this.githubClient.getClient(token);
        if (!octokit.rest.pulls.get) throw new Error('Pull-request details query is not available.');
        const { data } = await octokit.rest.pulls.get({
            owner,
            repo: repository,
            pull_number: pullRequestNumber,
        });
        const native = toBugbotPullRequestIdentity(data);
        if (native.number !== pullRequestNumber || native.baseRepository.owner !== owner
            || native.baseRepository.name !== repository || !native.headRepositoryName) {
            throw new Error('Pull-request identity does not match the bound repository.');
        }
        return {
            body: data.body ?? '',
            ...(typeof data.user?.login === 'string' ? { authorLogin: data.user.login } : {}),
            headBranch: native.headRef,
            baseBranch: data.base?.ref ?? '',
            identity: { number: native.number, state: native.state, repository: `${owner}/${repository}`,
                headRepository: `${native.headRepositoryOwner}/${native.headRepositoryName}`,
                headRef: native.headRef, headSha: native.headSha },
        };
    };

    getPullRequestHeadSha = async (
        owner: string,
        repository: string,
        pullRequestNumber: number,
        token: string,
    ): Promise<string | undefined> => {
        const octokit = this.githubClient.getClient(token);
        if (!octokit.rest.pulls.get) return undefined;
        const { data } = await octokit.rest.pulls.get({
            owner,
            repo: repository,
            pull_number: pullRequestNumber,
        });
        return data.head?.sha ?? undefined;
    };

}

function toBugbotPullRequestIdentity(value: {
    number?: number;
    state?: string;
    draft?: boolean;
    changed_files?: number;
    head?: {
        ref?: string | null;
        sha?: string | null;
        repo?: { name?: string | null; owner?: { login?: string | null } | null } | null;
    };
    base?: {
        sha?: string | null;
        ref?: string | null;
        repo?: {
            id?: number;
            name?: string | null;
            owner?: { login?: string | null } | null;
        } | null;
    };
}): BugbotPullRequestIdentity {
    const number = value.number;
    const state = value.state;
    const baseOwner = value.base?.repo?.owner?.login?.trim();
    const baseName = value.base?.repo?.name?.trim();
    const headOwner = value.head?.repo?.owner?.login?.trim();
    const headName = typeof value.head?.repo?.name === 'string' ? value.head.repo.name.trim() : undefined;
    const headRef = value.head?.ref?.trim();
    const headSha = canonicalGitObjectId(value.head?.sha);
    if (!Number.isSafeInteger(number) || Number(number) <= 0
        || (state !== 'open' && state !== 'closed')
        || typeof value.draft !== 'boolean'
        || !baseOwner || !baseName || !headOwner || !headRef
        || !headSha) {
        throw new Error('Pull-request identity response is incomplete or invalid.');
    }
    const repositoryId = value.base?.repo?.id;
    return {
        ...(typeof value.base?.sha === 'string' ? { baseSha: value.base.sha.trim().toLowerCase() } : {}),
        ...(typeof value.base?.ref === 'string' ? { baseRef: value.base.ref.trim() } : {}),
        ...(Number.isSafeInteger(value.changed_files) && Number(value.changed_files) >= 0 ? { changedFileCount: Number(value.changed_files) } : {}),
        number: Number(number),
        state,
        draft: value.draft,
        baseRepository: {
            owner: baseOwner,
            name: baseName,
            ...(Number.isSafeInteger(repositoryId) && Number(repositoryId) > 0 ? { id: Number(repositoryId) } : {}),
        },
        headRepositoryOwner: headOwner,
        ...(headName ? { headRepositoryName: headName } : {}),
        headRef,
        headSha,
    };
}
