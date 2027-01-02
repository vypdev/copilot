import * as github from '@actions/github';
import { parsePullRequestApprovalPolicy } from '../../domain/pull_request_approval_policy';
import { inspectGuardedRequiredWorkflow, GUARDED_REVIEW_WORKFLOW_PATH } from '../../domain/guarded_required_workflow';
import { readApprovalReviewCheckIdentity, isApprovalReviewCheckForOtherPull } from '../../domain/pull_request_approval';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { ApplicationError } from '../../application/errors/application_error';
import type { GuardedReviewRecheckPort, GuardedReviewRecheckReceipt, GuardedReviewRecheckTarget } from '../../application/ports/guarded_review_recheck_port';
import { readEffectiveApprovalPolicy } from '../../data/repository/pull_request/pull_request_approval_repository';
import { GUARDED_WORKFLOW_RUN_FILE_QUERY, verifyGuardedWorkflowRunSource, verifyGuardedWorkflowSource } from './guarded_workflow_source_provenance';
import { readCompleteNativeList, nativePageSize } from './native_list_pagination';

const fail = (reason: string): ApplicationError => new ApplicationError('workflow.invalid-event',
    reason === 'required-workflow-missing'
        ? 'Guarded Review recheck stopped (required-workflow-missing). Restore the pinned required PR workflow on this protected target branch before retrying; an ordinary comment Review cannot replace its merge gate.'
        : reason === 'check-token-unavailable'
            ? 'Guarded Review recheck stopped (check-token-unavailable). Restore the comment job GITHUB_TOKEN with Checks read before retrying; the workflow PAT cannot replace that read.'
        : reason === 'source-stale'
            ? 'Guarded Review recheck stopped (source-stale). The PR head, base, or branch changed; start a new recheck on the current revision.'
        : reason === 'source-run-association-unverified'
            ? 'Guarded Review recheck stopped (source-run-association-unverified). The selected workflow run is not associated with this PR and its current head and base. Inspect the linked workflow run, then start a fresh Review on this PR head before retrying.'
            : reason === 'source-revision-unavailable'
                ? 'Guarded Review recheck stopped (source-revision-unavailable). GitHub did not return the current PR revision; inspect the PR before retrying.'
        : reason === 'new-gate-inventory-unavailable'
            ? 'Guarded Review recheck stopped (new-gate-inventory-unavailable). The rerun was accepted, but the new attempt job inventory is unreadable. Inspect the linked workflow attempt and its terminal gate before retrying or treating the recheck as complete.'
        : reason === 'new-gate-missing'
            ? 'Guarded Review recheck stopped (new-gate-missing). The new workflow attempt completed without a guarded merge gate in its job inventory. Inspect the linked attempt before retrying; no Review result was certified.'
        : reason === 'new-attempt-status-unavailable'
            ? 'Guarded Review recheck stopped (new-attempt-status-unavailable). GitHub showed the requested workflow attempt without a recognized status. Inspect that attempt before retrying or treating its gate as complete.'
        : reason === 'new-attempt-superseded'
            ? 'Guarded Review recheck stopped (new-attempt-superseded). A later workflow attempt replaced the requested attempt. Inspect the workflow attempts and their gates before retrying.'
        : reason === 'new-attempt-not-observed'
            ? 'Guarded Review recheck stopped (new-attempt-not-observed). The rerun was requested, but GitHub did not show a new workflow attempt. Inspect the original run before retrying to avoid duplicate attempts.'
        : `Guarded Review recheck stopped (${reason}). The current protected PR workflow must be completed and source-bound; inspect the PR checks, then retry on the same head.`);

const terminalGateConclusions = new Set(['success', 'failure', 'cancelled', 'skipped', 'timed_out',
    'neutral', 'action_required', 'stale', 'startup_failure']);

function trustedHttpsBaseUrl(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || !url.hostname || url.username || url.password
            || url.search || url.hash) return undefined;
        return url.href.replace(/\/$/u, '');
    } catch { return undefined; }
}

function completedGateError(runUrl: string, conclusion: string): ApplicationError {
    return new ApplicationError('workflow.invalid-event',
        `Guarded Review recheck stopped (new-gate-already-terminal). The new attempt's required gate concluded ${conclusion} before the comment receipt. Inspect ${runUrl} and its Review Check; a pending recheck was not certified.`);
}

export class GithubGuardedReviewRecheckAdapter implements GuardedReviewRecheckPort {
    private readonly api: ReturnType<typeof github.getOctokit>;
    private readonly checkApi: ReturnType<typeof github.getOctokit> | undefined;
    constructor(token: string, private readonly pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
        private readonly branches: { readonly mainBranch: string; readonly developmentBranch: string } = {
            mainBranch: 'master', developmentBranch: 'develop',
        }, checksToken = '') {
        this.api = github.getOctokit(token);
        this.checkApi = checksToken.trim() ? github.getOctokit(checksToken.trim()) : undefined;
    }

    private checkClient(): ReturnType<typeof github.getOctokit> {
        if (!this.checkApi) throw fail('check-token-unavailable');
        return this.checkApi;
    }

    private async assertCurrentRevision(scope: { readonly owner: string; readonly repo: string },
        target: GuardedReviewRecheckTarget, expected: {
            readonly head: string; readonly base: string; readonly headRef: string; readonly baseRef: string;
            readonly headRepositoryId: number; readonly baseRepositoryId: number;
        }): Promise<void> {
        let current: Awaited<ReturnType<typeof this.api.rest.pulls.get>>['data'];
        try { ({ data: current } = await this.api.rest.pulls.get({ ...scope, pull_number: target.pullNumber })); }
        catch { throw fail('source-revision-unavailable'); }
        if (current.state !== 'open' || current.number !== target.pullNumber
            || current.head?.ref !== expected.headRef || current.base?.ref !== expected.baseRef
            || current.head?.repo?.id !== expected.headRepositoryId
            || current.base?.repo?.id !== expected.baseRepositoryId
            || canonicalGitObjectId(current.head?.sha) !== expected.head
            || canonicalGitObjectId(current.base?.sha) !== expected.base) throw fail('source-stale');
    }

    private async readForkGateIdentity(scope: { readonly owner: string; readonly repo: string },
        target: GuardedReviewRecheckTarget, head: string, base: string, baseRef: string): Promise<{ runId: number; attempt: number; gateJobId: number }> {
        const checkApi = this.checkClient();
        const checks = await readCompleteNativeList(async page => {
            const { data } = await checkApi.rest.checks.listForRef({ ...scope, ref: head,
                check_name: 'Copilot / Guarded Merge Gate', filter: 'all', per_page: nativePageSize, page });
            return { total: data.total_count, items: data.check_runs };
        }).catch(() => undefined);
        if (!checks) throw fail('fork-gate-inventory-unavailable');
        const latest = checks.filter(check => check.name === 'Copilot / Guarded Merge Gate'
            && check.app?.slug === 'github-actions' && check.head_sha === head
            && check.pull_requests?.some(pull => pull.number === target.pullNumber
                && pull.head?.sha === head))
            .sort((a, b) => b.id - a.id)[0];
        if (!latest || latest.status !== 'completed'
            || !latest.pull_requests?.some(pull => pull.number === target.pullNumber
                && pull.head?.sha === head && pull.base?.sha === base && pull.base?.ref === baseRef))
            throw fail('fork-gate-association-unverified');
        const serverUrl = trustedHttpsBaseUrl(github.context.serverUrl);
        const apiUrl = trustedHttpsBaseUrl(github.context.apiUrl);
        const jobLink = latest.details_url?.match(/\/actions\/runs\/([1-9]\d*)\/job\/([1-9]\d*)$/iu);
        const linkedRunId = Number(jobLink?.[1]);
        const linkedJobId = Number(jobLink?.[2]);
        if (!serverUrl || !apiUrl || !jobLink
            || latest.details_url?.toLowerCase() !==
                `${serverUrl}/${scope.owner}/${scope.repo}/actions/runs/${linkedRunId}/job/${linkedJobId}`.toLowerCase()
            || !Number.isSafeInteger(linkedRunId) || !Number.isSafeInteger(linkedJobId))
            throw fail('fork-gate-job-unverified');
        let job: Awaited<ReturnType<typeof this.api.rest.actions.getJobForWorkflowRun>>['data'];
        try { ({ data: job } = await this.api.rest.actions.getJobForWorkflowRun({ ...scope, job_id: linkedJobId })); }
        catch { throw fail('fork-gate-job-unverified'); }
        if (job.id !== linkedJobId || job.run_id !== linkedRunId
            || job.check_run_url?.toLowerCase() !== `${apiUrl}/repos/${scope.owner}/${scope.repo}/check-runs/${latest.id}`.toLowerCase()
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

    async rerun(target: GuardedReviewRecheckTarget): Promise<GuardedReviewRecheckReceipt> {
        const checkApi = this.checkClient();
        const scope = { owner: target.owner, repo: target.repository };
        let pull: Awaited<ReturnType<typeof this.api.rest.pulls.get>>['data'];
        try { ({ data: pull } = await this.api.rest.pulls.get({ ...scope, pull_number: target.pullNumber })); }
        catch { throw fail('source-revision-unavailable'); }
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
        let identity: { readonly runId: number; readonly attempt: number; readonly gateJobId?: number } | undefined;
        let observedNativeRun: Awaited<ReturnType<typeof this.api.rest.actions.getWorkflowRun>>['data'] | undefined;
        if (headRepositoryId !== repositoryId) {
            identity = await this.readForkGateIdentity(scope, target, head, base, pull.base.ref);
        } else {
            const checks = await readCompleteNativeList(async page => {
                const { data } = await checkApi.rest.checks.listForRef({ ...scope, ref: head,
                    check_name: 'Copilot / Review', filter: 'all', per_page: nativePageSize, page });
                return { total: data.total_count, items: data.check_runs };
            });
            if (!checks) throw fail('review-inventory-incomplete');
            const candidates = checks.filter(check => check.name === 'Copilot / Review'
                && check.app?.slug === 'github-actions'
                && !isApprovalReviewCheckForOtherPull(check.external_id, check.app?.slug,
                    check.head_sha, target.pullNumber, head)).sort((a, b) => b.id - a.id);
            // A newer comment Review Check can share this PR head. Inspect its
            // authenticated source before choosing the newest native PR attempt.
            // readCompleteNativeList already caps the complete inventory.
            // Do not add a smaller comment-count cutoff that hides an older native run.
            for (const candidate of candidates) {
                const review = readApprovalReviewCheckIdentity(candidate.external_id ?? '');
                if (!review || candidate.app?.slug !== 'github-actions' || candidate.head_sha !== head
                    || review.pullNumber !== target.pullNumber || review.headSha !== head
                    || review.baseSha !== base) throw fail('review-source-unverified');
                let sourceRun: Awaited<ReturnType<typeof this.api.rest.actions.getWorkflowRun>>['data'];
                try { ({ data: sourceRun } = await this.api.rest.actions.getWorkflowRun({ ...scope, run_id: review.runId })); }
                catch { throw fail('source-run-unverified'); }
                if (sourceRun.id !== review.runId || sourceRun.run_attempt !== review.attempt
                    || sourceRun.repository?.id !== repositoryId) throw fail('source-run-unverified');
                const sourcePath = sourceRun.path?.split('@', 1)[0];
                if (sourceRun.event === 'issue_comment' && sourcePath === '.github/workflows/copilot_issue_comment.yml'
                    || sourceRun.event === 'pull_request_review_comment'
                        && sourcePath === '.github/workflows/copilot_pull_request_comment.yml') continue;
                if (candidate.status !== 'completed') throw fail('review-source-unverified');
                identity = review;
                observedNativeRun = sourceRun;
                break;
            }
            if (!identity) throw fail('review-source-unverified');
        }
        if (!identity) throw fail('review-source-unverified');
        const run = observedNativeRun
            ?? (await this.api.rest.actions.getWorkflowRun({ ...scope, run_id: identity.runId })).data;
        if (run.id !== identity.runId || run.repository.id !== repositoryId
            || run.head_repository?.id !== headRepositoryId || run.event !== 'pull_request'
            || typeof run.path !== 'string' || run.path.split('@', 1)[0] !== GUARDED_REVIEW_WORKFLOW_PATH
            || run.head_sha !== head
            || run.head_branch !== pull.head.ref || run.run_attempt !== identity.attempt
            || run.status !== 'completed' || identity.attempt >= 50
            || Date.parse(run.created_at) < Date.now() - 30 * 24 * 60 * 60 * 1000) throw fail('source-run-unverified');
        const runAssociatedWithPull = run.pull_requests?.some(associated => associated.number === target.pullNumber
            && associated.head?.sha === head && associated.base?.sha === base
            && associated.base?.ref === pull.base.ref);
        if ((headRepositoryId === repositoryId || (run.pull_requests?.length ?? 0) > 0)
            && !runAssociatedWithPull) throw fail('source-run-association-unverified');
        const runFile = typeof run.node_id === 'string' && run.node_id.length > 0
            ? await this.api.graphql(GUARDED_WORKFLOW_RUN_FILE_QUERY, { id: run.node_id }).catch(() => undefined)
            : undefined;
        if (!verifyGuardedWorkflowRunSource(runFile, run.id, rule.sourceSha,
            github.context.serverUrl)) throw fail('source-run-unverified');
        const jobs = await readCompleteNativeList(async page => {
            const { data } = await this.api.rest.actions.listJobsForWorkflowRunAttempt({ ...scope,
                run_id: run.id, attempt_number: identity.attempt, per_page: nativePageSize, page });
            return { total: data.total_count, items: data.jobs };
        });
        const gates = jobs?.filter(job => job.name === 'Copilot / Guarded Merge Gate'
            && job.head_sha === head && job.run_attempt === identity.attempt) ?? [];
        if (gates.length !== 1 || (identity.gateJobId !== undefined && gates[0].id !== identity.gateJobId))
            throw fail('source-gate-unverified');
        const expectedRevision = { head, base, headRef: pull.head.ref, baseRef: pull.base.ref,
            headRepositoryId, baseRepositoryId: repositoryId };
        await this.assertCurrentRevision(scope, target, expectedRevision);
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
        const serverUrl = trustedHttpsBaseUrl(github.context.serverUrl);
        if (!serverUrl) throw fail('source-run-unverified');
        const runUrl = `${serverUrl}/${target.owner}/${target.repository}/actions/runs/${run.id}/attempts/${nextAttempt}`;
        let attemptObserved = false;
        let pollUnavailable = false;
        for (let poll = 0; poll < 20; poll++) {
            let current: Awaited<ReturnType<typeof this.api.rest.actions.getWorkflowRun>>['data'];
            try { ({ data: current } = await this.api.rest.actions.getWorkflowRun({ ...scope, run_id: run.id })); }
            catch {
                pollUnavailable = true;
                await this.pause(500);
                continue;
            }
            if (typeof current.run_attempt === 'number' && current.run_attempt > nextAttempt)
                throw fail('new-attempt-superseded');
            if (current.run_attempt === nextAttempt) {
                attemptObserved = true;
                if (current.head_sha !== head || current.head_repository?.id !== headRepositoryId
                    || current.head_branch !== pull.head.ref) throw fail('source-run-unverified');
                if (typeof current.status !== 'string'
                    || !['requested', 'waiting', 'pending', 'queued', 'in_progress', 'completed'].includes(current.status))
                    throw fail('new-attempt-status-unavailable');
                const currentJobs = await readCompleteNativeList(async page => {
                    const { data } = await this.api.rest.actions.listJobsForWorkflowRunAttempt({ ...scope,
                        run_id: run.id, attempt_number: nextAttempt, per_page: nativePageSize, page });
                    return { total: data.total_count, items: data.jobs };
                }).catch(() => undefined);
                if (currentJobs) {
                    const nextGates = currentJobs.filter(job => job.name === 'Copilot / Guarded Merge Gate');
                    if (nextGates.some(job => job.head_sha !== head || job.run_attempt !== nextAttempt)
                        || nextGates.length > 1) throw fail('source-gate-unverified');
                    await this.assertCurrentRevision(scope, target, expectedRevision);
                    if (nextGates[0]?.status === 'completed') {
                        const conclusion = nextGates[0].conclusion;
                        if (typeof conclusion !== 'string' || !terminalGateConclusions.has(conclusion))
                            throw fail('new-gate-inventory-unavailable');
                        if (conclusion === 'success') return { runUrl, gateObserved: true,
                            terminalGateConclusion: 'success' };
                        throw completedGateError(runUrl, conclusion);
                    }
                    if (current.status === 'completed') throw fail(nextGates.length === 0
                        ? 'new-gate-missing' : 'new-gate-inventory-unavailable');
                    return { runUrl, gateObserved: nextGates.length === 1 };
                }
                if (current.status === 'completed') throw fail('new-gate-inventory-unavailable');
            }
            await this.pause(500);
        }
        if (pollUnavailable && !attemptObserved) {
            throw new ApplicationError('workflow.invalid-event',
                `Guarded Review recheck stopped (new-attempt-poll-unavailable). GitHub accepted the rerun, but its attempt could not be confirmed because workflow-run reads failed. Inspect ${runUrl} before retrying; no Review result was certified.`);
        }
        throw fail(attemptObserved ? 'new-gate-inventory-unavailable' : 'new-attempt-not-observed');
    }
}
