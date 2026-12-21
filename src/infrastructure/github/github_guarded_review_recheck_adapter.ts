import * as github from '@actions/github';
import { parsePullRequestApprovalPolicy } from '../../domain/pull_request_approval_policy';
import { inspectGuardedRequiredWorkflow, GUARDED_REVIEW_WORKFLOW_PATH } from '../../domain/guarded_required_workflow';
import { readApprovalReviewCheckIdentity, isApprovalReviewCheckForOtherPull } from '../../domain/pull_request_approval';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { ApplicationError } from '../../application/errors/application_error';
import type { GuardedReviewRecheckPort, GuardedReviewRecheckTarget } from '../../application/ports/guarded_review_recheck_port';
import { readEffectiveApprovalPolicy } from '../../data/repository/pull_request/pull_request_approval_repository';
import { verifyGuardedWorkflowRunSource, verifyGuardedWorkflowSource } from './guarded_workflow_source_provenance';
import { readCompleteNativeList, nativePageSize } from './native_list_pagination';

const fail = (reason: string): ApplicationError => new ApplicationError('workflow.invalid-event',
    reason === 'required-workflow-missing'
        ? 'Guarded Review recheck stopped (required-workflow-missing). Restore the pinned required PR workflow on this protected target branch before retrying; an ordinary comment Review cannot replace its merge gate.'
        : `Guarded Review recheck stopped (${reason}). The current protected PR workflow must be completed and source-bound; inspect the PR checks, then retry on the same head.`);

const workflowRunFileQuery = `query($id: ID!) {
  node(id: $id) {
    ... on WorkflowRun { databaseId file { path repositoryName repositoryFileUrl } }
  }
}`;

export class GithubGuardedReviewRecheckAdapter implements GuardedReviewRecheckPort {
    private readonly api: ReturnType<typeof github.getOctokit>;
    constructor(token: string, private readonly pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
        private readonly branches: { readonly mainBranch: string; readonly developmentBranch: string } = {
            mainBranch: 'master', developmentBranch: 'develop',
        }) {
        this.api = github.getOctokit(token);
    }

    private async readForkGateIdentity(scope: { readonly owner: string; readonly repo: string },
        target: GuardedReviewRecheckTarget, head: string, base: string, baseRef: string): Promise<{ runId: number; attempt: number; gateJobId: number }> {
        const checks = await readCompleteNativeList(async page => {
            const { data } = await this.api.rest.checks.listForRef({ ...scope, ref: head,
                check_name: 'Copilot / Guarded Merge Gate', filter: 'all', per_page: nativePageSize, page });
            return { total: data.total_count, items: data.check_runs };
        }).catch(() => undefined);
        if (!checks) throw fail('fork-gate-inventory-unavailable');
        const latest = checks.filter(check => check.name === 'Copilot / Guarded Merge Gate'
            && check.app?.slug === 'github-actions' && check.head_sha === head)
            .sort((a, b) => b.id - a.id)[0];
        if (!latest || latest.status !== 'completed'
            || !latest.pull_requests?.some(pull => pull.number === target.pullNumber
                && pull.head?.sha === head && pull.base?.sha === base && pull.base?.ref === baseRef))
            throw fail('fork-gate-association-unverified');
        const jobLink = latest.details_url?.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/actions\/runs\/([1-9]\d*)\/job\/([1-9]\d*)$/iu);
        const linkedRunId = Number(jobLink?.[3]);
        const linkedJobId = Number(jobLink?.[4]);
        if (!jobLink || jobLink[1].toLowerCase() !== scope.owner.toLowerCase()
            || jobLink[2].toLowerCase() !== scope.repo.toLowerCase()
            || !Number.isSafeInteger(linkedRunId) || !Number.isSafeInteger(linkedJobId))
            throw fail('fork-gate-job-unverified');
        let job: Awaited<ReturnType<typeof this.api.rest.actions.getJobForWorkflowRun>>['data'];
        try { ({ data: job } = await this.api.rest.actions.getJobForWorkflowRun({ ...scope, job_id: linkedJobId })); }
        catch { throw fail('fork-gate-job-unverified'); }
        if (job.id !== linkedJobId || job.run_id !== linkedRunId
            || job.check_run_url?.toLowerCase() !== `https://api.github.com/repos/${scope.owner}/${scope.repo}/check-runs/${latest.id}`.toLowerCase()
            || job.name !== 'Copilot / Guarded Merge Gate'
            || job.head_sha !== head || job.status !== 'completed'
            || typeof job.run_attempt !== 'number' || !Number.isSafeInteger(job.run_attempt)
            || job.run_attempt <= 0) throw fail('fork-gate-job-unverified');
        return { runId: linkedRunId, attempt: job.run_attempt, gateJobId: linkedJobId };
    }

    async inspect(target: GuardedReviewRecheckTarget): Promise<'ordinary' | 'guarded'> {
        const scope = { owner: target.owner, repo: target.repository };
        let policy: ReturnType<typeof parsePullRequestApprovalPolicy>;
        try { policy = parsePullRequestApprovalPolicy((await readEffectiveApprovalPolicy(this.api, target))?.value); }
        catch { throw fail('policy-unavailable'); }
        const { data: pull } = await this.api.rest.pulls.get({ ...scope, pull_number: target.pullNumber });
        if (pull.state !== 'open') throw fail('pull-not-open');
        let effective: unknown;
        try {
            ({ data: effective } = await this.api.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', {
                ...scope, branch: pull.base.ref,
            }));
        } catch { throw fail('rules-unavailable'); }
        if (!Array.isArray(effective)) throw fail('rules-unavailable');
        if (inspectGuardedRequiredWorkflow(effective).required) return 'guarded';
        const selectedTarget = policy.mode === 'guarded' && (
            policy.targetRoles.includes('main') && pull.base.ref === this.branches.mainBranch
            || policy.targetRoles.includes('development') && pull.base.ref === this.branches.developmentBranch
        );
        if (selectedTarget) throw fail('required-workflow-missing');
        return 'ordinary';
    }

    async rerun(target: GuardedReviewRecheckTarget): Promise<{ readonly runUrl: string }> {
        const scope = { owner: target.owner, repo: target.repository };
        const { data: pull } = await this.api.rest.pulls.get({ ...scope, pull_number: target.pullNumber });
        const repositoryId = pull.base.repo.id;
        const headRepositoryId = pull.head.repo?.id;
        const head = canonicalGitObjectId(pull.head.sha);
        const base = canonicalGitObjectId(pull.base.sha);
        if (pull.state !== 'open' || !head || !base || typeof headRepositoryId !== 'number'
            || !Number.isSafeInteger(headRepositoryId) || headRepositoryId <= 0
            || target.expectedHeadSha && target.expectedHeadSha !== head) throw fail('source-stale');
        let effective: unknown;
        try {
            ({ data: effective } = await this.api.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', {
                ...scope, branch: pull.base.ref,
            }));
        } catch { throw fail('rules-unavailable'); }
        if (!Array.isArray(effective)) throw fail('rules-unavailable');
        const rule = inspectGuardedRequiredWorkflow(effective);
        if (!rule.sourceSha || !await verifyGuardedWorkflowSource(rule.sourceSha,
            async sha => (await this.api.rest.repos.compareCommits({ owner: 'vypdev', repo: 'copilot',
                base: sha, head: 'master' })).data,
            async sha => (await this.api.rest.repos.getContent({ owner: 'vypdev', repo: 'copilot',
                path: GUARDED_REVIEW_WORKFLOW_PATH, ref: sha })).data)) throw fail('required-workflow-unverified');
        let identity: { readonly runId: number; readonly attempt: number; readonly gateJobId?: number };
        if (headRepositoryId !== repositoryId) {
            identity = await this.readForkGateIdentity(scope, target, head, base, pull.base.ref);
        } else {
            const checks = await readCompleteNativeList(async page => {
                const { data } = await this.api.rest.checks.listForRef({ ...scope, ref: head,
                    check_name: 'Copilot / Review', filter: 'all', per_page: nativePageSize, page });
                return { total: data.total_count, items: data.check_runs };
            });
            if (!checks) throw fail('review-inventory-incomplete');
            const latest = checks.filter(check => check.name === 'Copilot / Review'
                && !isApprovalReviewCheckForOtherPull(check.external_id, check.app?.slug,
                    check.head_sha, target.pullNumber, head)).sort((a, b) => b.id - a.id)[0];
            const review = readApprovalReviewCheckIdentity(latest?.external_id ?? '');
            if (!latest || !review || latest.app?.slug !== 'github-actions' || latest.head_sha !== head
                || latest.status !== 'completed' || review.pullNumber !== target.pullNumber
                || review.headSha !== head || review.baseSha !== base) throw fail('review-source-unverified');
            identity = review;
        }
        const { data: run } = await this.api.rest.actions.getWorkflowRun({ ...scope, run_id: identity.runId });
        if (run.id !== identity.runId || run.repository.id !== repositoryId
            || run.head_repository?.id !== headRepositoryId || run.event !== 'pull_request'
            || typeof run.path !== 'string' || run.path.split('@', 1)[0] !== GUARDED_REVIEW_WORKFLOW_PATH
            || run.head_sha !== head
            || run.head_branch !== pull.head.ref || run.run_attempt !== identity.attempt
            || run.status !== 'completed' || identity.attempt >= 50
            || (headRepositoryId !== repositoryId && (run.pull_requests?.length ?? 0) > 0
                && !run.pull_requests?.some(associated => associated.number === target.pullNumber
                    && associated.head?.sha === head && associated.base?.sha === base
                    && associated.base?.ref === pull.base.ref))
            || Date.parse(run.created_at) < Date.now() - 30 * 24 * 60 * 60 * 1000) throw fail('source-run-unverified');
        const runFile = typeof run.node_id === 'string' && run.node_id.length > 0
            ? await this.api.graphql(workflowRunFileQuery, { id: run.node_id }).catch(() => undefined)
            : undefined;
        if (!verifyGuardedWorkflowRunSource(runFile, run.id, rule.sourceSha)) throw fail('source-run-unverified');
        const jobs = await readCompleteNativeList(async page => {
            const { data } = await this.api.rest.actions.listJobsForWorkflowRunAttempt({ ...scope,
                run_id: run.id, attempt_number: identity.attempt, per_page: nativePageSize, page });
            return { total: data.total_count, items: data.jobs };
        });
        const gates = jobs?.filter(job => job.name === 'Copilot / Guarded Merge Gate'
            && job.head_sha === head && job.run_attempt === identity.attempt) ?? [];
        if (gates.length !== 1 || (identity.gateJobId !== undefined && gates[0].id !== identity.gateJobId))
            throw fail('source-gate-unverified');
        try { await this.api.rest.actions.reRunWorkflow({ ...scope, run_id: run.id }); }
        catch (error) {
            if (typeof error === 'object' && error !== null && 'status' in error && error.status === 403) {
                throw new ApplicationError('authorization.credential-invalid',
                    'Guarded Review recheck requires repository Actions write on the workflow PAT. Grant that permission, then rerun the command on the current head; existing checks and reviews remain intact.');
            }
            throw new ApplicationError('workflow.invalid-event',
                'Guarded Review recheck could not confirm the workflow rerun request. Inspect the workflow attempt before retrying on the current head; existing checks and reviews remain intact.');
        }
        const nextAttempt = identity.attempt + 1;
        const runUrl = `https://github.com/${target.owner}/${target.repository}/actions/runs/${run.id}/attempts/${nextAttempt}`;
        for (let poll = 0; poll < 20; poll++) {
            const { data: current } = await this.api.rest.actions.getWorkflowRun({ ...scope, run_id: run.id });
            if (current.run_attempt === nextAttempt && current.status !== 'completed') {
                const currentJobs = await readCompleteNativeList(async page => {
                    const { data } = await this.api.rest.actions.listJobsForWorkflowRunAttempt({ ...scope,
                        run_id: run.id, attempt_number: nextAttempt, per_page: nativePageSize, page });
                    return { total: data.total_count, items: data.jobs };
                }).catch(() => undefined);
                if (currentJobs?.some(job => job.name === 'Copilot / Guarded Merge Gate'
                    && job.head_sha === head && job.run_attempt === nextAttempt
                    && job.status !== 'completed')) return { runUrl };
            }
            await this.pause(500);
        }
        throw fail('new-gate-not-observed');
    }
}
