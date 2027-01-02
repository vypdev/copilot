import { nativePageSize, readCompleteNativeList } from './native_list_pagination';
import { ApplicationError, type ApplicationErrorCode } from '../../application/errors/application_error';
import { getOctokit } from '@actions/github';
import type { BugbotStatusCardSkipReason, BugbotStatusCardSnapshot, BugbotStatusCardSource } from '../../application/policies/bugbot_status_card_publication_policy';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { PullRequestLifecycleRepository } from '../../data/repository/pull_request/pull_request_lifecycle_repository';
import { createPullRequestLifecycleClient } from '../composition/github_pull_request_client_factory';
import { createBugbotCompositionRoot } from '../composition/bugbot_composition_root';
import { decodeGithubBugbotStatusCardHandoff, githubBugbotStatusCardOperation } from './github_bugbot_status_card_handoff';
import { runAdmittedGithubBugbotStatusCardJob } from './github_bugbot_status_card_lane';
import { nativeBugbotAnalysisPath, readNativeBugbotCompletedFindingCheckId,
    readNativeBugbotSourceReviewCheckId, readNativeBugbotStatusCardReview,
    readNativeBugbotCommentProgressReview, type NativeGithubRun, type NativeGithubCheck } from './github_bugbot_status_card_observation';
import { bugbotStatusCardPath } from './github_bugbot_status_card_installation';
import { publishGithubBugbotStatusCardReviewReceipt } from './github_bugbot_status_card_review_receipt';
import { classifyPullRequestReviewExecutable, readApprovalWorkflowFile } from '../../data/repository/pull_request/approval_review_executable_provenance';

const sourceEvents = new Map([
    [nativeBugbotAnalysisPath, 'pull_request'],
    ['.github/workflows/copilot_pull_request_review_state.yml', 'pull_request_review'],
    ['.github/workflows/copilot_pull_request_comment.yml', 'pull_request_review_comment'],
    ['.github/workflows/copilot_issue_comment.yml', 'issue_comment'],
    ['.github/workflows/copilot_commit.yml', 'push'],
]);

const skipMessages: Record<BugbotStatusCardSkipReason, string> = {
    'invalid-wakeup': 'The status card handoff has an invalid source or attempt identity.',
    'lane-mismatch': 'The trusted writer lane does not match the authorized repository, PR, or bot identity.',
    'source-unavailable': 'The PR source is no longer an open matching comparison.',
    'review-unavailable': 'The native review observation became unavailable before the card write.',
    'comments-unavailable': 'The complete PR comment inventory is unavailable.',
    'ambiguous-card': 'Multiple bot-owned canonical status cards require reconciliation before publication.',
    'snapshot-unavailable': 'The trusted writer could not read a complete current status card snapshot.',
    'snapshot-mismatch': 'The status card snapshot no longer matches the authorized source or attempt.',
    'projection-invalid': 'The terminal card projection is invalid for the current PR head.',
    'body-too-large': 'The terminal card exceeds the bounded comment size.',
    'currentness-lost': 'The PR, review, or canonical card changed before the final status card write.',
};

/** Only this trusted adapter constructs these fixed operator-safe guard messages. */
export class BugbotStatusCardWriterError extends ApplicationError {
    readonly publicReason: string;

    constructor(code: ApplicationErrorCode, publicReason: string) {
        super(code, publicReason);
        this.publicReason = publicReason;
    }
}
const nativeVisibilityAttempts = 8;
const nativeVisibilityPollMs = 2_000;
interface DeferredJobNames {
    readonly producer: string;
    readonly acknowledgment: string;
    readonly allowSingleCompletedProducer: boolean;
    readonly optionalJob?: string;
}
const deferredJobNames = new Map<string, DeferredJobNames>([
    [nativeBugbotAnalysisPath, { producer: 'Copilot - Pull Request', acknowledgment: 'Acknowledge Bugbot status card',
        allowSingleCompletedProducer: true, optionalJob: 'Copilot / Guarded Merge Gate' }],
    ['.github/workflows/copilot_issue_comment.yml', {
        producer: 'copilot-issues / Copilot', acknowledgment: 'copilot-issues / Acknowledge Bugbot status card',
        allowSingleCompletedProducer: false, optionalJob: 'Refresh Approval after current-head recheck',
    }],
]);

interface NativeGithubJob {
    readonly id: number;
    readonly name: string;
    readonly head_sha: string;
    readonly run_attempt?: number;
    readonly status: string;
    readonly conclusion: string | null;
}

/** GitHub can expose a terminal Review Check before its job conclusion settles. */
function nativeProducerMaySettle(job: NativeGithubJob): boolean {
    return job.conclusion === null
        && ['requested', 'waiting', 'pending', 'queued', 'in_progress', 'completed'].includes(job.status);
}

function compareNativeRunOrder(left: NativeGithubRun, right: NativeGithubRun): number {
    return (Date.parse(left.created_at ?? '') || 0) - (Date.parse(right.created_at ?? '') || 0)
        || left.id - right.id;
}

export async function runGithubBugbotStatusCardWorkflow(binding: {
    owner: string; repository: string; event: string; ref: string; workflowRef: string;
    actor: string; token: string; evidenceToken: string; server: string;
    locale: string; policy: string; developmentBranch: string;
    inputs: { pullNumber: unknown; work: unknown; operation: unknown };
}, pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
    const request = decodeGithubBugbotStatusCardHandoff(binding.inputs);
    const correlation = typeof binding.inputs.operation === 'string'
        ? binding.inputs.operation.match(/^(0|[1-9]\d*):[a-f0-9]{64}$/u)?.[1] : undefined;
    const sequence = correlation === undefined ? undefined : Number(correlation);
    const repository = binding.owner + '/' + binding.repository;
    if (binding.event !== 'workflow_dispatch' || binding.workflowRef !== repository + '/' + bugbotStatusCardPath + '@' + binding.ref
        || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/iu.test(binding.server) || !request
        || request.kind === 'progress' && (sequence === undefined || !Number.isSafeInteger(sequence))
        || typeof binding.inputs.work !== 'string'
        || binding.inputs.operation !== githubBugbotStatusCardOperation(binding.inputs.work, request.kind === 'progress' ? sequence : undefined)) {
        throw new BugbotStatusCardWriterError('workflow.status-card-source-unverified',
            'The status card dispatch event, workflow identity, or encoded handoff is invalid.');
    }
    const api = getOctokit(binding.evidenceToken);
    const scope = { owner: binding.owner, repo: binding.repository };
    const [authenticated, repo] = await Promise.all([
        getOctokit(binding.token).rest.users.getAuthenticated(),
        api.rest.repos.get(scope),
    ]);
    if (authenticated.data.login !== binding.actor || repo.data.id !== request.source.repositoryId
        || binding.ref !== 'refs/heads/' + repo.data.default_branch || binding.policy !== request.source.policy) {
        throw new BugbotStatusCardWriterError('workflow.status-card-source-unverified',
            'The trusted writer actor, repository, default branch, or policy does not match the handoff.');
    }

    const { scm } = createBugbotCompositionRoot(binding);
    const pullRequests = new PullRequestLifecycleRepository(createPullRequestLifecycleClient());
    const { source, runId, attempt, kind } = request;
    const repositoryUrl = binding.server + '/' + repository;
    type ObservedSource = BugbotStatusCardSource & { readonly targetBranch: string };
    const readRun = async () => (await api.rest.actions.getWorkflowRun({ ...scope, run_id: runId })).data;
    const readSource = async (): Promise<ObservedSource | undefined> => {
        const identity = await pullRequests.getBugbotSourceBoundPullRequestIdentity(binding.owner, binding.repository,
            source.pullNumber, binding.evidenceToken);
        const { number: pullNumber, baseRepository, headRepositoryOwner, headRepositoryName, state } = identity;
        const base = canonicalGitObjectId(identity.baseSha);
        const baseRef = canonicalGitObjectId(identity.baseRefSha);
        const head = canonicalGitObjectId(identity.headSha);
        if (pullNumber !== source.pullNumber || baseRepository.id !== source.repositoryId
            || headRepositoryOwner !== binding.owner || headRepositoryName !== binding.repository) {
            throw new BugbotStatusCardWriterError('workflow.status-card-source-unverified',
                'The PR repository, number, or head ownership does not match the authorized status card handoff.');
        }
        if (!base || !baseRef || !head || !identity.baseRef) {
            throw new BugbotStatusCardWriterError('workflow.status-card-observation-unavailable',
                'The current PR comparison identity is incomplete.');
        }
        return state === 'open' ? { repositoryId: baseRepository.id, pullNumber, base, baseRef, head,
                targetBranch: identity.baseRef, policy: binding.policy } : undefined;
    };
    const initial = await readSource();
    const sameSource = (current: ObservedSource | undefined): boolean => current !== undefined
        && current.repositoryId === source.repositoryId && current.pullNumber === source.pullNumber
        && current.base === source.base && current.baseRef === source.baseRef
        && current.head === source.head && current.policy === source.policy
        && current.targetBranch === initial?.targetBranch;
    if (!sameSource(initial)) {
        if (kind === 'progress') {
            let origin: NativeGithubRun;
            try {
                origin = await readRun();
            } catch {
                throw new BugbotStatusCardWriterError('workflow.status-card-observation-unavailable',
                    'The source workflow run could not be read before classifying optional progress as obsolete.');
            }
            const originEvent = sourceEvents.get(origin.path ?? '');
            if (origin.id !== runId || origin.run_attempt !== attempt || origin.repository?.id !== source.repositoryId
                || origin.head_repository?.id !== source.repositoryId
                || (originEvent !== 'pull_request' && originEvent !== 'issue_comment')
                || originEvent !== origin.event
                || originEvent === 'pull_request' && canonicalGitObjectId(origin.head_sha) !== source.head
                || originEvent === 'issue_comment' && (origin.head_branch !== repo.data.default_branch
                    || canonicalGitObjectId(origin.head_sha) !== origin.head_sha)) {
                throw new BugbotStatusCardWriterError('workflow.status-card-source-unverified',
                    'The source workflow run identity does not match the authorized status card handoff.');
            }
            return 'obsolete';
        }
        throw new BugbotStatusCardWriterError('workflow.status-card-source-unverified',
            'The PR source is no longer open with the authorized base, target, and head.');
    }

    type BoundReview = BugbotStatusCardSnapshot['review'] & { readonly checkRunId?: number };
    type ReviewRead = { readonly review: BoundReview }
        | { readonly reason: string; readonly retryable: boolean; readonly missingAcknowledgment?: boolean;
            readonly obsolete?: boolean };
    const readReviewOnce = async (): Promise<ReviewRead> => {
        const [origin, runs]: [NativeGithubRun, readonly NativeGithubRun[] | undefined] = await Promise.all([readRun(), readCompleteNativeList<NativeGithubRun>(async page => {
            const { data } = await api.rest.actions.listWorkflowRuns({
                ...scope, workflow_id: 'copilot_pull_request.yml', event: 'pull_request', head_sha: source.head,
                per_page: nativePageSize, page,
            });
            return { total: data.total_count, items: data.workflow_runs };
        })]);
        const originEvent = sourceEvents.get(origin.path ?? '');
        if (origin.id !== runId || origin.run_attempt !== attempt || origin.repository?.id !== source.repositoryId
            || origin.head_repository?.id !== source.repositoryId || !originEvent || originEvent !== origin.event) {
            return { reason: 'The source workflow run identity does not match the authorized status card handoff.', retryable: false };
        }
        // PR review comments, review-state callbacks and branch pushes execute
        // a PR-controlled local Action. Their run and Check IDs cannot attest
        // the executable that produced a proposed canonical card.
        if (originEvent !== 'pull_request' && originEvent !== 'issue_comment') {
            return { reason: 'The source workflow cannot attest a trusted status card producer executable.',
                retryable: false };
        }
        const issueCommentHead = originEvent === 'issue_comment' ? canonicalGitObjectId(origin.head_sha) : undefined;
        if (originEvent === 'issue_comment' && (origin.head_branch !== repo.data.default_branch
            || !issueCommentHead || issueCommentHead !== origin.head_sha)) {
            return { reason: 'The issue-comment source did not run from the trusted default branch.', retryable: false };
        }
        if (originEvent === 'pull_request') {
            if (initial?.targetBranch !== repo.data.default_branch
                && initial?.targetBranch !== binding.developmentBranch) {
                return { reason: 'The native PR target is not an allowed trusted branch.', retryable: false };
            }
            let baseWorkflow: Buffer | undefined;
            let headWorkflow: Buffer | undefined;
            let authoritativeWorkflow: Buffer | undefined;
            try {
                [baseWorkflow, headWorkflow, authoritativeWorkflow] = await Promise.all([
                    source.base, source.head, repo.data.default_branch,
                ].map(async ref => {
                    const response = await api.rest.repos.getContent({ ...scope, path: nativeBugbotAnalysisPath, ref });
                    return readApprovalWorkflowFile(response.data);
                }));
            } catch {
                return { reason: 'The native PR workflow content is unavailable for executable verification.',
                    retryable: true };
            }
            if (!baseWorkflow || !headWorkflow || !authoritativeWorkflow) {
                return { reason: 'The native PR workflow content is incomplete or invalid; its Review cannot be trusted.',
                    retryable: false };
            }
            const provenance = classifyPullRequestReviewExecutable(baseWorkflow, headWorkflow, authoritativeWorkflow);
            if (provenance !== 'trusted') {
                const reason = provenance === 'head-changes-workflow'
                    ? 'This PR changes the protected Review workflow. Its native run cannot attest itself; use the trusted-default workflow migration procedure for this exact head.'
                    : provenance === 'base-differs-from-default'
                        ? 'The target branch Review workflow differs from the trusted default. Align the protected source branches before requesting a new Review.'
                        : 'The protected Review workflow does not select exactly one published Copilot Action step.';
                return { reason, retryable: false };
            }
        }
        const readChecks = () => readCompleteNativeList<NativeGithubCheck>(async page => {
            const { data } = await api.rest.checks.listForRef({
                ...scope, ref: source.head, check_name: 'Copilot / Review', filter: 'all', per_page: nativePageSize, page,
            });
            return { total: data.total_count, items: data.check_runs };
        });
        const actionableSource = kind === 'analysis-result' && origin.path === nativeBugbotAnalysisPath
            || kind === 'state-refresh' && origin.path === '.github/workflows/copilot_issue_comment.yml';
        const findingChecks = actionableSource
            ? await readChecks() : undefined;
        if (actionableSource && !findingChecks) {
            return { reason: 'The native Review Check inventory is incomplete.', retryable: true };
        }
        const findingCheckRunId = findingChecks ? readNativeBugbotCompletedFindingCheckId(
            { source, runId, attempt, dryRun: false }, repositoryUrl, origin,
            { total_count: findingChecks.length, check_runs: findingChecks }) : undefined;
        const completedFinding = findingCheckRunId !== undefined;
        if (kind === 'analysis-result' && origin.status === 'completed'
            && origin.conclusion === 'failure' && !completedFinding) {
            return { reason: 'The failed native Review has no authenticated completed actionable Check for this attempt.',
                retryable: false };
        }
        if (kind === 'state-refresh' && origin.path === '.github/workflows/copilot_issue_comment.yml'
            && origin.status === 'completed' && origin.conclusion === 'failure' && !completedFinding) {
            return { reason: 'The failed issue-comment Review has no authenticated completed actionable Check for this attempt.',
                retryable: false };
        }
        if (completedFinding && origin.path === '.github/workflows/copilot_issue_comment.yml'
            && !Number.isSafeInteger(Date.parse(origin.created_at ?? ''))) {
            return { reason: 'The issue-comment source run has no valid creation time for terminal ordering.', retryable: false };
        }
        if (completedFinding && !(origin.status === 'in_progress' && origin.conclusion == null
            || origin.status === 'completed' && origin.conclusion === 'failure')) {
            return { reason: 'The native run outcome contradicts the completed actionable Review Check.', retryable: false };
        }
        let observedOrigin = origin;
        if (kind !== 'progress' && (origin.status !== 'in_progress' || completedFinding)) {
            // GitHub can project the native run as completed between the producer
            // finishing and its dependent acknowledgment becoming visible. Only
            // exact, currently active jobs from this run/attempt may bridge it.
            // originEvent above has already established that the path is present.
            const jobNames = deferredJobNames.get(origin.path!);
            if (!jobNames
                || origin.status === 'completed' && origin.conclusion !== 'success' && !completedFinding
                    && origin.conclusion !== null
                || origin.status !== 'in_progress'
                    && !['completed', 'queued', 'waiting', 'pending', 'requested'].includes(origin.status ?? '')) {
                return { reason: 'The source workflow run is no longer active for this status card handoff.', retryable: false };
            }
            const jobs = await readCompleteNativeList<NativeGithubJob>(async page => {
                const { data } = await api.rest.actions.listJobsForWorkflowRun({
                    ...scope, run_id: runId, filter: 'latest', per_page: nativePageSize, page,
                });
                return { total: data.total_count, items: data.jobs };
            });
            // Issue-comment job SHA follows its default-branch native run,
            // while source.head remains the PR revision Bugbot reviewed.
            const jobHead = origin.path === nativeBugbotAnalysisPath
                ? source.head : canonicalGitObjectId(origin.head_sha);
            const missingAcknowledgmentReason = completedFinding
                ? 'The completed actionable Review has no visible dependent acknowledgment job for this handoff.'
                : 'The successful native producer has no visible dependent acknowledgment job for this handoff.';
            // Staged PR workflows have one terminal producer job. Only a
            // completed successful run with its one exact job may bridge the
            // handoff; comment workflows still require an active ACK job.
            if (jobNames.allowSingleCompletedProducer && origin.status === 'completed'
                && origin.conclusion === 'success' && jobs?.length === 1) {
                const [producer] = jobs;
                if (!jobHead || producer.name !== jobNames.producer
                    || producer.head_sha !== jobHead || producer.run_attempt !== attempt) {
                    return { reason: 'The single native PR job does not match this successful source attempt.', retryable: false };
                }
                if (producer.status !== 'completed' || producer.conclusion !== 'success') {
                    return { reason: nativeProducerMaySettle(producer)
                        ? 'The native producer job has not settled for this Review Check.'
                        : 'The single native PR job does not match this successful source attempt.',
                    retryable: nativeProducerMaySettle(producer) };
                }
                observedOrigin = { ...origin, status: 'in_progress' };
            } else if (!jobs || jobs.length < 2) {
                const [producer] = jobs ?? [];
                if (producer && (!jobHead || producer.name !== jobNames.producer
                    || producer.head_sha !== jobHead || producer.run_attempt !== attempt)) {
                    return { reason: 'The native producer job does not match this source attempt.', retryable: false };
                }
                if (producer && producer.conclusion !== null
                    && producer.conclusion !== (completedFinding ? 'failure' : 'success')) {
                    return { reason: 'The native producer job contradicts this Review Check.', retryable: false };
                }
                // A producer-only inventory is an eventual-consistency observation:
                // readReview retries it while the PR source stays current. This flag
                // identifies the diagnostic only if the bounded wait is exhausted.
                const missingAcknowledgment = jobs?.length === 1
                    && producer.status === 'completed' && producer.conclusion === (completedFinding ? 'failure' : 'success');
                return { reason: missingAcknowledgment
                    ? missingAcknowledgmentReason
                    : 'The native producer and acknowledgment jobs are not yet visible together.',
                retryable: true, missingAcknowledgment };
            } else if (jobNames.optionalJob && jobs.length === 2
                && jobs.some(job => job.name === jobNames.producer)
                && jobs.some(job => job.name === jobNames.optionalJob)) {
                const [producer] = jobs.filter(job => job.name === jobNames.producer);
                const companion = jobNames.optionalJob === 'Copilot / Guarded Merge Gate'
                    ? 'guarded gate' : 'Approval refresh job';
                if (!jobHead || jobs.some(job => job.run_attempt !== attempt || job.head_sha !== jobHead)) {
                    return { reason: `The native producer or ${companion} does not match this source attempt.`, retryable: false };
                }
                if (producer.status !== 'completed'
                    || producer.conclusion !== (completedFinding ? 'failure' : 'success')) {
                    return { reason: nativeProducerMaySettle(producer)
                        ? 'The native producer job has not settled for this Review Check.'
                        : `The native producer or ${companion} does not match this source attempt.`,
                    retryable: nativeProducerMaySettle(producer) };
                }
                return { reason: missingAcknowledgmentReason, retryable: true, missingAcknowledgment: true };
            } else {
                const [producer] = jobs.filter(job => job.name === jobNames.producer);
                const [acknowledgment] = jobs.filter(job => job.name === jobNames.acknowledgment);
                const optionalJobCount = jobNames.optionalJob
                    ? jobs.filter(job => job.name === jobNames.optionalJob).length : 0;
                if (jobNames.optionalJob === 'Refresh Approval after current-head recheck') {
                    if (optionalJobCount > 1) {
                        return { reason: 'The issue-comment Approval refresh job appears more than once in this source attempt.', retryable: false };
                    }
                    const allowed = new Set([jobNames.producer, jobNames.acknowledgment, jobNames.optionalJob]);
                    if (jobs.some(job => !allowed.has(job.name))) {
                        return { reason: 'The issue-comment source contains an unrecognized native job.', retryable: false };
                    }
                    if (jobHead && jobs.some(job => job.name === jobNames.optionalJob
                        && (job.run_attempt !== attempt || job.head_sha !== jobHead))) {
                        return { reason: 'The issue-comment Approval refresh job belongs to another head or attempt.', retryable: false };
                    }
                }
                if (jobs.length !== 2 + optionalJobCount || optionalJobCount > 1
                    || jobs.filter(job => job.name === jobNames.producer).length !== 1
                    || jobs.filter(job => job.name === jobNames.acknowledgment).length !== 1
                    || !producer || !acknowledgment
                    || !jobHead || jobs.some(job => job.run_attempt !== attempt || job.head_sha !== jobHead)) {
                    return { reason: completedFinding
                        ? 'The failed native producer or acknowledgment does not match the documented actionable Review attempt.'
                        : 'The native producer or acknowledgment job does not match this successful source attempt.', retryable: false };
                }
                const expectedProducerConclusion = completedFinding ? 'failure' : 'success';
                // A contradictory producer and a terminal ACK are final observations,
                // even while the other job's conclusion has not settled.
                if (producer.conclusion !== null && producer.conclusion !== expectedProducerConclusion) {
                    return { reason: 'The native producer job contradicts this Review Check.', retryable: false };
                }
                if (acknowledgment.status !== 'in_progress' || acknowledgment.conclusion !== null) {
                    return { reason: acknowledgment.status === 'completed'
                        ? 'The native acknowledgment job has already ended before this status card publication.'
                        : 'The native acknowledgment job is not yet active for this status card publication.',
                    retryable: acknowledgment.conclusion === null
                        && ['queued', 'waiting', 'pending', 'requested'].includes(acknowledgment.status) };
                }
                if (producer.status !== 'completed' || producer.conclusion !== expectedProducerConclusion) {
                    return { reason: nativeProducerMaySettle(producer)
                        ? 'The native producer job has not settled for this Review Check.'
                        : completedFinding
                            ? 'The failed native producer or acknowledgment does not match the documented actionable Review attempt.'
                            : 'The native producer or acknowledgment job does not match this successful source attempt.',
                    retryable: nativeProducerMaySettle(producer) };
                }
                observedOrigin = { ...origin, status: 'in_progress' };
            }
        }
        if (!runs) return { reason: 'The native review run inventory is incomplete.', retryable: true };
        const [active] = runs.filter(record => record.pull_requests?.some(pull => pull.number === source.pullNumber
            && pull.head.sha === source.head && pull.base.sha === source.base))
            .sort((left, right) => compareNativeRunOrder(right, left));
        if (origin.path === nativeBugbotAnalysisPath && active?.id !== runId) {
            const superseded = active !== undefined && compareNativeRunOrder(active, origin) > 0;
            return { reason: superseded ? 'A newer native review run superseded this status card handoff.'
                : 'The exact native review run is not yet visible in the complete run inventory.',
            retryable: !superseded, obsolete: superseded };
        }
        if (kind === 'analysis-result' && origin.path !== nativeBugbotAnalysisPath) {
            return { reason: 'A terminal analysis result requires the native pull-request workflow.', retryable: false };
        }
        const commentProgress = kind === 'progress' && origin.path === '.github/workflows/copilot_issue_comment.yml';
        if (commentProgress && (origin.status === 'completed'
            || active && compareNativeRunOrder(origin, active) < 0)) {
            return { reason: 'The optional recheck progress wake is obsolete.', retryable: false, obsolete: true };
        }
        if (!active && kind !== 'state-refresh' && !commentProgress) {
            return { reason: 'The native review run is not yet visible.', retryable: true };
        }
        const checks = findingChecks ?? await readChecks();
        if (!checks) return { reason: 'The native Review Check inventory is incomplete.', retryable: true };
        if (commentProgress) {
            const review = readNativeBugbotCommentProgressReview({ source, runId, attempt, dryRun: false }, repositoryUrl,
                origin, { total_count: checks.length, check_runs: checks });
            return review === 'obsolete'
                ? { reason: 'The optional recheck progress Check reached its terminal stage.', retryable: false, obsolete: true }
                : review ? { review: { ...review, createdAt: origin.created_at } }
                    : { reason: 'The exact current recheck Review Check or progress marker is unavailable.', retryable: true };
        }
        const commentRefresh = kind === 'state-refresh'
            && (origin.path === '.github/workflows/copilot_issue_comment.yml'
                || origin.path === '.github/workflows/copilot_pull_request_comment.yml');
        const commentCreated = Date.parse(origin.created_at ?? '');
        if (commentRefresh && (!Number.isSafeInteger(commentCreated) || commentCreated <= 0)) {
            return { reason: 'The comment recheck source run has no valid creation time for terminal ordering.',
                retryable: false };
        }
        if (commentRefresh && active && compareNativeRunOrder(origin, active) < 0) {
            return { reason: 'A newer native review superseded this comment recheck.', retryable: false };
        }
        if (completedFinding) {
            if (origin.path === nativeBugbotAnalysisPath) {
                return active?.run_attempt === attempt
                    ? { review: { runId, attempt, state: 'complete', closeAttempt: true,
                        createdAt: origin.created_at, checkRunId: findingCheckRunId } }
                    : { reason: 'The native Review attempt changed before the actionable result was published.', retryable: false };
            }
            return { review: { runId, attempt, state: 'complete', closeAttempt: true,
                createdAt: origin.created_at, checkRunId: findingCheckRunId } };
        }
        const sourceCheckRunId = kind === 'state-refresh'
            ? readNativeBugbotSourceReviewCheckId({ source, runId, attempt, dryRun: false }, repositoryUrl,
                observedOrigin, { total_count: checks.length, check_runs: checks }) : undefined;
        if (commentRefresh && !sourceCheckRunId) {
            return { reason: 'The exact current recheck Review Check is unavailable for terminal publication.', retryable: true };
        }
        if (commentRefresh && sourceCheckRunId && active?.status === 'completed'
            && ['failure', 'cancelled', 'timed_out'].includes(active.conclusion ?? '')) {
            // The recheck owns a new live Check. The previous native Check may
            // retain a successful analysis marker despite failed publication;
            // it cannot supply the recheck's card projection or receipt.
            return { review: { runId, attempt, state: 'complete', closeAttempt: true,
                createdAt: origin.created_at, checkRunId: sourceCheckRunId } };
        }
        if (!active && !sourceCheckRunId) {
            return { reason: 'The exact source Review Check is unavailable while no native PR run matches this head.',
                retryable: true };
        }
        if (!active) return { review: { runId, attempt, state: 'complete',
            ...(commentRefresh ? { closeAttempt: true, createdAt: origin.created_at } : {}),
            checkRunId: sourceCheckRunId } };
        const currentWork = { source, runId: active.id, attempt: active.run_attempt ?? 0, dryRun: false };
        // The list establishes the latest PR attempt. The exact run endpoint
        // provides its current state while GitHub catches up the list projection.
        const observedRun = origin.path === nativeBugbotAnalysisPath ? observedOrigin : active;
        const current = readNativeBugbotStatusCardReview(currentWork, repositoryUrl, observedRun,
            { total_count: checks.length, check_runs: checks });
        if (kind === 'progress' && origin.path === nativeBugbotAnalysisPath
            && observedRun.status === 'completed' && observedRun.conclusion === 'success') {
            return { reason: 'The exact native review already completed before optional progress publication.',
                retryable: false, obsolete: true };
        }
        if (kind === 'analysis-result') {
            return current?.state === 'active'
                ? { review: { runId, attempt, state: 'complete', closeAttempt: true,
                    createdAt: origin.created_at, checkRunId: current.checkRunId } }
                : { reason: 'The exact live Review Check or its progress marker is unavailable for terminal publication.', retryable: true };
        }
        if (current) return { review: kind === 'state-refresh'
            ? { ...current, createdAt: observedRun.created_at, checkRunId: sourceCheckRunId }
            : { ...current, createdAt: observedRun.created_at } };
        // A managed branch sync is bot-authored, so its native PR workflow is
        // skipped. An explicit PR conversation or review-comment recheck is
        // still an authenticated current source run and may refresh the card.
        const skippedAfterRecheck = active.conclusion === 'skipped'
            && (origin.path === '.github/workflows/copilot_issue_comment.yml'
                || origin.path === '.github/workflows/copilot_pull_request_comment.yml');
        return kind === 'state-refresh' && active.status === 'completed'
            && (active.conclusion === 'success' || skippedAfterRecheck)
            ? { review: { runId, attempt, state: 'complete',
                ...(commentRefresh && sourceCheckRunId ? { closeAttempt: true, createdAt: origin.created_at } : {}),
                ...(sourceCheckRunId ? { checkRunId: sourceCheckRunId } : {}) } }
            : { reason: 'The exact live Review Check or its progress marker is unavailable.', retryable: true };
    };
    let obsoleteProgress = false;
    const readReview = async (): Promise<BoundReview | undefined> => {
        // The admission, snapshot, and final guards each need a fresh bounded
        // observation. A prior successful read must not exhaust a later guard.
        let nativeObservations = 0;
        let lastReason = 'The native review observation could not be completed.';
        while (nativeObservations < nativeVisibilityAttempts) {
            nativeObservations += 1;
            const result = await readReviewOnce();
            if ('review' in result) return result.review;
            lastReason = result.reason;
            if (kind === 'progress') {
                if (result.obsolete) { obsoleteProgress = true; return undefined; }
                throw new BugbotStatusCardWriterError(result.retryable ? 'workflow.status-card-observation-unavailable'
                    : 'workflow.status-card-source-unverified', result.reason);
            }
            if (!result.retryable || nativeObservations === nativeVisibilityAttempts) {
                throw new BugbotStatusCardWriterError(result.missingAcknowledgment || !result.retryable
                    ? 'workflow.status-card-source-unverified'
                    : 'workflow.status-card-observation-unavailable', result.reason);
            }
            const current = await readSource();
            if (!sameSource(current)) {
                throw new BugbotStatusCardWriterError('workflow.status-card-source-unverified',
                    'The pull request base or head changed while awaiting the native review observation.');
            }
            await pause(nativeVisibilityPollMs);
        }
        throw new BugbotStatusCardWriterError('workflow.status-card-observation-unavailable', lastReason);
    };

    const observed = await readReview();
    if (!observed) return 'obsolete';
    let skipReason: BugbotStatusCardSkipReason | undefined;
    const effect = await runAdmittedGithubBugbotStatusCardJob({ source, runId: observed.runId, attempt: observed.attempt, dryRun: false }, {
        repositoryId: repo.data.id, pullNumber: source.pullNumber, trustedAuthorLogin: authenticated.data.login, repositoryUrl,
        locale: binding.locale, ...(request.kind !== 'progress' ? { verifiedBody: request.verifiedBody } : {}),
        readSource, readReview,
        async readComments() {
            const observation = await scm.context.listIssueComments(source.pullNumber);
            return observation.coverage.status === 'complete' ? observation.value : undefined;
        },
        createComment: body => scm.reconciliation.presentation.comments.addComment(source.pullNumber, body, { commitSha: source.head }),
        updateComment: (id, body) => scm.reconciliation.presentation.comments.updateComment(source.pullNumber, id, body, { commitSha: source.head }),
    }, reason => { skipReason ??= reason; });
    if (effect === 'skipped') {
        const checkSource = skipReason === 'snapshot-mismatch' || skipReason === 'currentness-lost';
        const sourceChanged = skipReason === 'source-unavailable'
            || (checkSource && !sameSource(await readSource()));
        if (kind === 'progress' && (sourceChanged || obsoleteProgress)) return 'obsolete';
        throw new BugbotStatusCardWriterError(sourceChanged ? 'workflow.status-card-source-unverified'
            : skipReason === 'review-unavailable' || skipReason === 'comments-unavailable'
                || skipReason === 'snapshot-unavailable' ? 'workflow.status-card-observation-unavailable'
                : 'workflow.status-card-publication-failed',
        skipReason ? skipMessages[skipReason] : 'The trusted writer rejected the current status card handoff.');
    }
    if (kind !== 'progress' && effect !== 'obsolete' && effect !== 'dry-run') {
        if (kind === 'analysis-result' && !observed.checkRunId) {
            throw new BugbotStatusCardWriterError('workflow.status-card-receipt-unavailable',
                'The terminal Review Check ID was unavailable after protected publication.');
        }
        if (observed.checkRunId) await publishGithubBugbotStatusCardReviewReceipt(source, runId, attempt, observed.checkRunId);
    }
    return effect;
}
