import * as github from '@actions/github';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ApprovalReadinessFacts, SetupApprovalReadinessPort } from '../application/ports/setup_approval_readiness_port';
import type { SetupConfiguration } from '../domain/setup';
import { renderApprovalObserverWorkflow } from '../domain/setup_approval_workflow';
import { GUARDED_REVIEW_WORKFLOW_PATH, inspectGuardedRequiredWorkflow } from '../domain/guarded_required_workflow';
import { hasGuardedStaleApprovalRule, hasGuardedStrictUpToDateRule } from '../domain/guarded_stale_approval_rule';
import { GUARDED_HUMAN_ROSTER_PATH, matchesGuardedHumanRosterSnapshot,
    parseGuardedHumanRosterSnapshot } from '../domain/guarded_human_roster_snapshot';
import { verifyGuardedWorkflowSource } from './github/guarded_workflow_source_provenance';

const ROOT_CONTENT_TYPES = new Set(['file', 'dir', 'symlink', 'submodule']);

export class GithubSetupApprovalReadinessAdapter implements SetupApprovalReadinessPort {
    async inspect(owner: string, repository: string, setupToken: string, configuration: Readonly<SetupConfiguration>,
        expectedHumanIds?: ReadonlySet<number>): Promise<ApprovalReadinessFacts> {
        const octokit = github.getOctokit(setupToken);
        const policy = configuration.pullRequestApproval;
        const branches = policy.targetRoles.map(role => ({
            role,
            branch: role === 'development' ? configuration.repository.developmentBranch : configuration.repository.mainBranch,
        }));
        const rules = await Promise.all(branches.map(async ({ role, branch }) => {
            try {
                const effective = await octokit.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', {
                    owner, repo: repository, branch,
                });
                if (!Array.isArray(effective.data) || effective.data.some((item: unknown) => !record(item)
                    || typeof record(item)?.type !== 'string' || record(item)?.type === '')) {
                    throw new Error('GitHub returned an invalid effective rules inventory.');
                }
                const items = effective.data as Array<Record<string, unknown>>;
                const rosterSnapshot = policy.mode === 'guarded'
                    ? await readProtectedRoster(octokit, owner, repository, branch, expectedHumanIds)
                    : 'not-applicable';
                const guardedWorkflow = inspectGuardedRequiredWorkflow(items);
                const trustedWorkflow = guardedWorkflow.sourceSha !== undefined && await verifyGuardedWorkflowSource(
                    guardedWorkflow.sourceSha,
                    async sha => (await octokit.rest.repos.compareCommits({ owner: 'vypdev', repo: 'copilot',
                        base: sha, head: 'master' })).data,
                    async sha => (await octokit.rest.repos.getContent({ owner: 'vypdev', repo: 'copilot',
                        path: GUARDED_REVIEW_WORKFLOW_PATH, ref: sha })).data,
                );
                let classic: Record<string, unknown> | undefined;
                try {
                    const response = await octokit.rest.repos.getBranchProtection({ owner, repo: repository, branch });
                    classic = response.data as unknown as Record<string, unknown>;
                } catch (error) { if (statusOf(error) !== 404) throw error; }
                const reviews = items.filter(item => item.type === 'pull_request');
                const classicReview = classic?.required_pull_request_reviews;
                const dismissesStaleReviews = (reviews.length > 0 || classicReview != null)
                    && reviews.every(item => record(item.parameters)?.dismiss_stale_reviews_on_push === true)
                    && (classicReview == null || record(classicReview)?.dismiss_stale_reviews === true);
                const classicChecks = record(classic?.required_status_checks);
                const required = [
                    ...array(classicChecks?.contexts),
                    ...array(classicChecks?.checks).map(check => record(check)?.context),
                    ...items.filter(item => item.type === 'required_status_checks')
                        .flatMap(item => array(record(item.parameters)?.required_status_checks).map(check => record(check)?.context)),
                ];
                const classicReviewSources = array(classicChecks?.checks)
                    .map(check => record(check)).filter(check => check?.context === 'Copilot / Review');
                const reviewSources: unknown[] = [
                    ...classicReviewSources.map(check => check?.app_id),
                    ...(classicReviewSources.length === 0 && array(classicChecks?.contexts).includes('Copilot / Review')
                        ? [undefined] : []),
                    ...items.filter(item => item.type === 'required_status_checks')
                        .flatMap(item => array(record(item.parameters)?.required_status_checks)
                            .map(check => record(check)).filter(check => check?.context === 'Copilot / Review')
                            .map(check => check?.integration_id)),
                ];
                return { role, branch, readable: true, dismissesStaleReviews,
                    approvalCheckCycle: required.includes('Copilot / Approval'),
                    reviewCheckRequired: required.includes('Copilot / Review'),
                    reviewCheckPinnedToActions: reviewSources.length > 0 && reviewSources.every(id => id === 15368),
                    guardedWorkflowRequired: guardedWorkflow.required,
                    guardedWorkflowPinnedToTrustedSource: trustedWorkflow,
                    staleApprovalRulePresent: hasGuardedStaleApprovalRule(items),
                    strictUpToDate: hasGuardedStrictUpToDateRule(items), rosterSnapshot };
            } catch {
                return { role, branch, readable: false, dismissesStaleReviews: false,
                    approvalCheckCycle: false, reviewCheckRequired: false, reviewCheckPinnedToActions: false,
                    guardedWorkflowRequired: false, guardedWorkflowPinnedToTrustedSource: false,
                    staleApprovalRulePresent: false, strictUpToDate: false, rosterSnapshot: 'unavailable' as const };
            }
        }));
        const defaultBranchWorkflow = await this.compareDefaultBranchWorkflow(octokit, owner, repository, configuration);
        const requiredNames = [...new Set(['Copilot - Pull Request', ...policy.testChecks.map(check => check.workflowName)])];
        let missingWorkflowNames: string[];
        try {
            const workflows = await octokit.paginate(octokit.rest.actions.listRepoWorkflows, { owner, repo: repository, per_page: 100 }) as Array<{ state: string; name: string }>;
            const names = new Set(workflows.filter(workflow => workflow.state === 'active').map(workflow => workflow.name));
            missingWorkflowNames = requiredNames.filter(name => !names.has(name));
        } catch {
            missingWorkflowNames = requiredNames;
        }
        return { defaultBranchWorkflow, rules, missingWorkflowNames };
    }

    private async compareDefaultBranchWorkflow(
        octokit: ReturnType<typeof github.getOctokit>,
        owner: string,
        repository: string,
        configuration: Readonly<SetupConfiguration>,
    ): Promise<ApprovalReadinessFacts['defaultBranchWorkflow']> {
        try {
            const repo = await octokit.rest.repos.get({ owner, repo: repository });
            const response = await octokit.rest.repos.getContent({
                owner, repo: repository, path: '.github/workflows/copilot_pull_request_approval.yml', ref: repo.data.default_branch,
            });
            if (Array.isArray(response.data) || response.data.type !== 'file' || !('content' in response.data)) return 'drift';
            const installed = Buffer.from(response.data.content, 'base64').toString('utf8');
            if (owner.toLowerCase() === 'vypdev' && repository.toLowerCase() === 'copilot') {
                // The source repository runs the unreleased local Action only from its
                // trusted default branch. This is a reviewed variant, not template drift.
                const sourceObserver = readFileSync(join(__dirname, '..', '..', 'setup', 'source-workflows', 'copilot_pull_request_approval.yml'), 'utf8');
                return installed === sourceObserver ? 'matching' : 'drift';
            }
            const source = readFileSync(join(__dirname, '..', '..', 'setup', 'workflows', 'copilot_pull_request_approval.yml'), 'utf8');
            const expected = renderApprovalObserverWorkflow(source, configuration.pullRequestApproval);
            return installed === expected ? 'matching' : 'drift';
        } catch (error) {
            return statusOf(error) === 404 ? 'missing' : 'unavailable';
        }
    }
}

async function readProtectedRoster(octokit: ReturnType<typeof github.getOctokit>, owner: string, repo: string,
    branch: string, expectedHumanIds: ReadonlySet<number> | undefined): Promise<ApprovalReadinessFacts['rules'][number]['rosterSnapshot']> {
    try {
        const { data: file } = await octokit.rest.repos.getContent({ owner, repo,
            path: GUARDED_HUMAN_ROSTER_PATH, ref: branch });
        if (Array.isArray(file) || file.type !== 'file' || file.encoding !== 'base64'
            || !('content' in file) || typeof file.content !== 'string' || file.content.length > 8192) return 'invalid';
        const snapshot = parseGuardedHumanRosterSnapshot(Buffer.from(file.content, 'base64').toString('utf8'));
        if (!snapshot) return 'invalid';
        if (!expectedHumanIds) return 'unavailable';
        return matchesGuardedHumanRosterSnapshot(snapshot, expectedHumanIds) ? 'matching' : 'mismatch';
    } catch (error) {
        if (statusOf(error) !== 404) return 'unavailable';
        try {
            // A private repository with insufficient Contents access can also return 404.
            // Confirm the same branch is readable before reporting a missing roster.
            const { data: root } = await octokit.rest.repos.getContent({ owner, repo, path: '', ref: branch });
            if (!Array.isArray(root) || root.some(entry => {
                const item = record(entry);
                return !item || typeof item.type !== 'string' || !ROOT_CONTENT_TYPES.has(item.type)
                    || typeof item.path !== 'string' || item.path.length === 0;
            })) return 'unavailable';
            return 'missing';
        } catch { return 'unavailable'; }
    }
}

function statusOf(error: unknown): number | undefined {
    return error && typeof error === 'object' && 'status' in error ? Number((error as { status: unknown }).status) : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
