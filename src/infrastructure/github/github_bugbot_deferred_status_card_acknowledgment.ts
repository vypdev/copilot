import { getOctokit } from '@actions/github';
import { ApplicationError, toApplicationError } from '../../application/errors/application_error';
import { readBugbotDeferredStatusCardHandoff } from '../../application/policies/bugbot_deferred_status_card_handoff_policy';
import { readBugbotProgressCheckObservation } from '../../application/policies/bugbot_progress_check_observation_policy';
import { decideDeferredWriterRun } from '../../application/policies/bugbot_deferred_status_card_transition_policy';
import { classifyPullRequestReviewExecutable, readApprovalWorkflowFile } from '../../data/repository/pull_request/approval_review_executable_provenance';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { parsePositiveSafeInteger } from '../../domain/positive_integer_policy';
import { createGithubBugbotVerificationArtifacts } from './github_bugbot_verification_artifact';
import { bugbotStatusCardPath, statusCardGithubErrorStatus } from './github_bugbot_status_card_installation';
import { nativeBugbotAnalysisPath } from './github_bugbot_status_card_observation';
import { nativePageSize, readCompleteNativeList } from './native_list_pagination';

const commentPath = '.github/workflows/copilot_issue_comment.yml';
const reviewCommentPath = '.github/workflows/copilot_pull_request_comment.yml';
const writerWaitMs = 90 * 60_000;
const pollMs = 15_000;

export interface DeferredStatusCardAcknowledgmentInput {
    readonly owner: string;
    readonly repository: string;
    readonly repositoryId: number;
    readonly event: string;
    readonly runId: number;
    readonly attempt: number;
    readonly sourceHead?: string;
    readonly sourceJobResult: string;
    readonly encoded: string;
    readonly token: string;
    readonly serverUrl: string;
}

const fail = (code: 'provider.contract-invalid' | 'workflow.status-card-source-unverified'
    | 'workflow.status-card-writer-queued' | 'workflow.status-card-publication-failed'
    | 'workflow.status-card-verification-receipt-stale', message: string) =>
    new ApplicationError(code, message);

/** This job has only GITHUB_TOKEN. The comment writer retains PAT on the self-hosted lane. */
export async function runGithubBugbotDeferredStatusCardAcknowledgment(
    input: DeferredStatusCardAcknowledgmentInput,
    now: () => number = Date.now,
    pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<void> {
    const handoff = readBugbotDeferredStatusCardHandoff(input.encoded);
    if (!handoff || input.repositoryId !== handoff.repositoryId
        || input.runId !== handoff.sourceRunId || !parsePositiveSafeInteger(input.attempt)
        || input.attempt < handoff.sourceAttempt
        || (input.sourceHead !== undefined && input.sourceHead !== handoff.headSha)
        || !['pull_request', 'issue_comment', 'pull_request_review_comment'].includes(input.event)
        || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/iu.test(input.serverUrl)) {
        throw fail('provider.contract-invalid', 'The deferred Bugbot status card handoff is invalid or its source job did not succeed.');
    }
    const api = getOctokit(input.token);
    const scope = { owner: input.owner, repo: input.repository };
    const repositoryUrl = `${input.serverUrl}/${input.owner}/${input.repository}`;
    const externalId = ['bugbot', handoff.pullNumber, handoff.baseSha, handoff.headSha,
        handoff.policyDigest, handoff.sourceRunId, handoff.sourceAttempt].join(':');
    const runUrl = `${repositoryUrl}/actions/runs/${handoff.sourceRunId}/attempts/${handoff.sourceAttempt}`;
    const writerUrl = `${repositoryUrl}/actions/runs/${handoff.writerRunId}/attempts/1`;
    let checkId: number | undefined;
    let progress: string | undefined;
    let superseded = false;
    const currentSource = async () => {
        const { data: pull } = await api.rest.pulls.get({ ...scope, pull_number: handoff.pullNumber });
        const baseSha = canonicalGitObjectId(pull.base.sha);
        const headSha = canonicalGitObjectId(pull.head.sha);
        const { data: baseRef } = await api.rest.git.getRef({ ...scope, ref: `heads/${pull.base.ref}` });
        const baseRefSha = canonicalGitObjectId(baseRef.object.sha);
        if (pull.state !== 'open' || pull.base.repo.id !== handoff.repositoryId
            || pull.head.repo?.id !== handoff.repositoryId || baseRef.ref !== `refs/heads/${pull.base.ref}`
            || baseRef.object.type !== 'commit' || !baseSha || !headSha || !baseRefSha) {
            throw fail('workflow.status-card-source-unverified', 'The source pull request is no longer an open same-repository review.');
        }
        if (baseSha !== handoff.baseSha || baseRefSha !== handoff.baseRefSha || headSha !== handoff.headSha) {
            superseded = true;
            throw fail('workflow.status-card-source-unverified', 'The pull request base or head changed before status card acknowledgment.');
        }
    };
    const currentCheck = async () => {
        const checks = await readCompleteNativeList(async page => {
            const { data } = await api.rest.checks.listForRef({ ...scope, ref: handoff.headSha,
                check_name: 'Copilot / Review', filter: 'all', per_page: nativePageSize, page });
            return { total: data.total_count, items: data.check_runs };
        });
        if (!checks) throw fail('workflow.status-card-source-unverified', 'The complete Bugbot Review Check inventory is unavailable.');
        const matches = checks.filter(check => check.name === 'Copilot / Review' && check.head_sha === handoff.headSha
            && check.external_id === externalId && check.app?.slug === 'github-actions'
            && (check.details_url === runUrl || check.details_url === `${repositoryUrl}/runs/${check.id}`));
        if (matches.length !== 1 || matches[0].status !== 'in_progress') {
            throw fail('workflow.status-card-source-unverified', 'The exact live Bugbot Review Check is unavailable or already settled.');
        }
        const [check] = matches;
        checkId = check.id;
        const details = [check.output?.summary, check.output?.text].filter((value): value is string => typeof value === 'string');
        const matching = details.filter(value => {
            const observation = readBugbotProgressCheckObservation(value, externalId);
            return observation && (observation.baseRefSha ?? observation.baseSha) === handoff.baseRefSha;
        });
        if (matching.length !== 1) throw fail('workflow.status-card-source-unverified', 'The exact Bugbot progress marker is unavailable.');
        progress = matching[0];
    };
    const failedWriterDiagnostic = async (defaultBranch: string): Promise<ApplicationError> => {
        if (input.event === 'pull_request') {
            try {
                const [baseWorkflow, headWorkflow, authoritativeWorkflow] = await Promise.all(
                    [handoff.baseSha, handoff.headSha, defaultBranch].map(async ref => {
                        const response = await api.rest.repos.getContent({ ...scope, path: nativeBugbotAnalysisPath, ref });
                        return readApprovalWorkflowFile(response.data);
                    }),
                );
                if (baseWorkflow && headWorkflow && authoritativeWorkflow) {
                    const provenance = classifyPullRequestReviewExecutable(baseWorkflow, headWorkflow, authoritativeWorkflow);
                    const reason = provenance === 'base-differs-from-default'
                        ? 'At acknowledgment, the target branch Review workflow differs from the trusted default workflow.'
                        : provenance === 'head-changes-workflow'
                            ? 'At acknowledgment, this PR changes the protected Review workflow; its native run cannot attest itself.'
                            : provenance === 'published-action-unverified'
                                ? 'At acknowledgment, the protected Review workflow does not select exactly one published Copilot Action step.'
                                : undefined;
                    if (reason) return fail('workflow.status-card-source-unverified', `${reason} Inspect the exact writer run: ${writerUrl}`);
                }
            } catch { /* The writer failure remains authoritative; this read only improves its diagnostic. */ }
        }
        return fail('workflow.status-card-publication-failed',
            `The exact status card writer run failed. Inspect its source-verification result and publication step: ${writerUrl}`);
    };
    try {
        await currentCheck();
        if (input.sourceJobResult !== 'success') {
            throw fail('workflow.status-card-publication-failed', 'The source analysis job did not succeed; the writer cannot authorize this Review Check.');
        }
        const [{ data: repository }, { data: sourceRun }] = await Promise.all([
            api.rest.repos.get(scope), api.rest.actions.getWorkflowRun({ ...scope, run_id: handoff.sourceRunId }),
        ]);
        if (repository.id !== handoff.repositoryId || sourceRun.id !== handoff.sourceRunId
            || sourceRun.repository.id !== handoff.repositoryId || sourceRun.run_attempt !== input.attempt
            || sourceRun.event !== input.event
            || sourceRun.path !== (input.event === 'pull_request' ? nativeBugbotAnalysisPath
                : input.event === 'issue_comment' ? commentPath : reviewCommentPath)
            || sourceRun.status !== 'in_progress') {
            throw fail('workflow.status-card-source-unverified', 'The source workflow run is not the active review attempt.');
        }
        await currentSource();
        if (handoff.evidence.verification && input.attempt !== handoff.sourceAttempt) {
            throw fail('workflow.status-card-verification-receipt-stale',
                'An acknowledgment-only rerun cannot publish the original attempt-bound verification receipt. Rerun the complete Review workflow on this head.');
        }
        const deadline = now() + writerWaitMs;
        let jobVisibilityDeadline: number | undefined;
        let lastStatus = 'unavailable';
        for (;;) {
            const response = await api.rest.actions.getWorkflowRun({ ...scope, run_id: handoff.writerRunId })
                .catch((error: unknown) => {
                    if (statusCardGithubErrorStatus(error) === 404) return undefined;
                    throw error;
                });
            if (!response) {
                if (now() >= deadline) {
                    throw fail('workflow.status-card-writer-queued', 'The accepted status card writer never became visible to the acknowledgment job.');
                }
                await pause(pollMs);
                continue;
            }
            const { data: writer } = response;
            if (writer.id !== handoff.writerRunId || writer.repository.id !== handoff.repositoryId
                || writer.path !== bugbotStatusCardPath || writer.event !== 'workflow_dispatch'
                || writer.head_branch !== repository.default_branch || writer.run_attempt !== 1) {
                throw fail('workflow.status-card-source-unverified', 'The status card writer run identity does not match the handoff.');
            }
            lastStatus = writer.status ?? 'unavailable';
            const decision = decideDeferredWriterRun({ status: writer.status, conclusion: writer.conclusion,
                titleMatches: writer.display_title === handoff.writerTitle, deadlineReached: now() >= deadline });
            if (decision === 'inspect-job') {
                jobVisibilityDeadline ??= Math.min(deadline, now() + 2 * 60_000);
                const jobs = await readCompleteNativeList(async page => {
                    const { data } = await api.rest.actions.listJobsForWorkflowRun({ ...scope, run_id: handoff.writerRunId,
                        filter: 'latest', per_page: nativePageSize, page });
                    return { total: data.total_count, items: data.jobs };
                }).catch((error: unknown) => {
                    if (statusCardGithubErrorStatus(error) === 404) return undefined;
                    throw error;
                });
                if (!jobs?.length && now() < jobVisibilityDeadline) {
                    await pause(pollMs);
                    continue;
                }
                const [job] = jobs ?? [];
                if (!jobs || jobs.length !== 1 || job.name !== 'Publish Bugbot status card'
                    || job.head_sha !== writer.head_sha || job.conclusion !== 'success'
                    || job.steps?.filter(step => step.name === 'Publish canonical comment'
                        && step.conclusion === 'success').length !== 1) {
                    throw fail('workflow.status-card-publication-failed', 'The exact status card publication step did not succeed.');
                }
                break;
            }
            if (decision === 'writer-failed') {
                await currentSource();
                throw await failedWriterDiagnostic(repository.default_branch);
            }
            if (decision === 'writer-mismatched') {
                throw fail('workflow.status-card-source-unverified', 'The writer run state or correlation title does not match the handoff.');
            }
            if (decision === 'writer-queued') {
                throw fail('workflow.status-card-writer-queued', `The status card writer did not finish within the acknowledgment window (last state: ${lastStatus}).`);
            }
            await pause(pollMs);
        }
        await currentSource();
        await currentCheck();
        if (!checkId || !progress) throw fail('workflow.status-card-source-unverified', 'The exact live Review Check was lost.');
        if (handoff.evidence.verification) {
            await createGithubBugbotVerificationArtifacts().publish(checkId, handoff.evidence.verification);
        }
        await api.rest.checks.update({ ...scope, check_run_id: checkId, status: 'completed',
            conclusion: handoff.evidence.conclusion,
            output: { title: handoff.evidence.title, summary: handoff.evidence.summary, text: progress } });
    } catch (error) {
        const diagnostic = toApplicationError(error, 'provider.unavailable',
            'GitHub could not confirm the exact Bugbot status card writer and Review Check.');
        if (checkId) {
            try {
                await api.rest.checks.update({ ...scope, check_run_id: checkId, status: 'completed',
                    conclusion: superseded ? 'neutral' : 'failure',
                    output: { title: superseded ? 'Bugbot review superseded' : 'Bugbot status card unconfirmed',
                        summary: diagnostic.message,
                        ...(progress ? { text: progress } : {}) } });
            } catch { /* The failed acknowledgment job remains the terminal failure signal. */ }
        }
        throw diagnostic;
    }
}

export function readDeferredAcknowledgmentRuntime(environment: NodeJS.ProcessEnv): Pick<DeferredStatusCardAcknowledgmentInput,
    'runId' | 'attempt' | 'sourceHead' | 'sourceJobResult' | 'encoded' | 'serverUrl'> | undefined {
    const runId = parsePositiveSafeInteger(environment.GITHUB_RUN_ID);
    const attempt = parsePositiveSafeInteger(environment.GITHUB_RUN_ATTEMPT);
    const sourceHead = environment.COPILOT_BUGBOT_STATUS_CARD_HEAD?.trim();
    if (!runId || !attempt || environment.COPILOT_BUGBOT_STATUS_CARD_HANDOFF === undefined
        || !environment.COPILOT_BUGBOT_SOURCE_JOB_RESULT || !environment.GITHUB_SERVER_URL
        || (sourceHead && canonicalGitObjectId(sourceHead) !== sourceHead)) return undefined;
    return { runId, attempt, sourceJobResult: environment.COPILOT_BUGBOT_SOURCE_JOB_RESULT,
        encoded: environment.COPILOT_BUGBOT_STATUS_CARD_HANDOFF, serverUrl: environment.GITHUB_SERVER_URL,
        ...(sourceHead ? { sourceHead } : {}) };
}

/** Fail a stranded live Check when GitHub drops a job output or the producer omits it. */
export async function settleBugbotMissingDeferredHandoff(input: Omit<DeferredStatusCardAcknowledgmentInput, 'encoded'>,
    pullNumber: number | undefined, eventHead?: string): Promise<void> {
    if (!pullNumber || !parsePositiveSafeInteger(pullNumber)) return;
    try {
    const api = getOctokit(input.token);
    const scope = { owner: input.owner, repo: input.repository };
    const { data: pull } = await api.rest.pulls.get({ ...scope, pull_number: pullNumber });
    if (pull.base.repo.id !== input.repositoryId || pull.head.repo?.id !== input.repositoryId) return;
    const head = canonicalGitObjectId(input.sourceHead ?? eventHead ?? pull.head.sha);
    if (!head) throw fail('workflow.status-card-source-unverified', 'The source pull request head could not be verified.');
    const checks = await readCompleteNativeList(async page => {
        const { data } = await api.rest.checks.listForRef({ ...scope, ref: head,
            check_name: 'Copilot / Review', filter: 'all', per_page: nativePageSize, page });
        return { total: data.total_count, items: data.check_runs };
    });
    if (!checks) throw fail('workflow.status-card-source-unverified', 'The complete Bugbot Review Check inventory is unavailable.');
    const identity = new RegExp(`^bugbot:${pullNumber}:(?:[a-f0-9]{40}|[a-f0-9]{64}):${head}:(?:default|[a-f0-9]{64}):${input.runId}:(\\d+)$`, 'u');
    const matching = checks.filter(check => {
        if (check.name !== 'Copilot / Review' || check.head_sha !== head
            || check.status !== 'in_progress' || check.app?.slug !== 'github-actions'
            || typeof check.external_id !== 'string' || !identity.test(check.external_id)) return false;
        const sourceAttempt = parsePositiveSafeInteger(check.external_id.split(':').at(-1));
        if (!sourceAttempt || sourceAttempt > input.attempt) return false;
        const runUrl = `${input.serverUrl}/${input.owner}/${input.repository}/actions/runs/${input.runId}/attempts/${sourceAttempt}`;
        return check.details_url === runUrl
            || check.details_url === `${input.serverUrl}/${input.owner}/${input.repository}/runs/${check.id}`;
    });
    if (!matching.length) return;
    if (matching.length !== 1) throw fail('workflow.status-card-source-unverified', 'Multiple same-attempt Bugbot Review Checks require manual reconciliation.');
    await api.rest.checks.update({ ...scope, check_run_id: matching[0].id, status: 'completed', conclusion: 'failure',
        output: { title: 'Bugbot status card handoff missing',
            summary: 'The source workflow ended without an exact status card acknowledgment handoff. Inspect the source and writer runs; recheck this head after repair.' } });
    throw fail('workflow.status-card-publication-failed', 'The source workflow did not provide the exact status card acknowledgment handoff.');
    } catch (error) {
        throw toApplicationError(error, 'provider.unavailable',
            'GitHub could not inspect the same-attempt Bugbot Review Check after a missing handoff.');
    }
}
