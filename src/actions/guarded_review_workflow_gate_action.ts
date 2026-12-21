import * as core from '@actions/core';
import * as github from '@actions/github';
import { readBugbotDeferredStatusCardHandoff } from '../application/policies/bugbot_deferred_status_card_handoff_policy';
import { decideGuardedReviewWorkflowGate } from '../domain/guarded_review_workflow_gate';
import { canonicalGitObjectId } from '../domain/git_object_id';
import { parsePositiveSafeInteger } from '../domain/positive_integer_policy';
import { readCompleteNativeList, nativePageSize } from '../infrastructure/github/native_list_pagination';
import { ApplicationError } from '../application/errors/application_error';

const workflowPath = '.github/workflows/copilot_pull_request.yml';

function stop(reason: string): never {
    const cause = reason === 'handoff-missing'
        ? 'The analysis job emitted no Review handoff for this attempt.'
        : reason === 'handoff-invalid'
            ? 'The Review handoff from the analysis job could not be decoded.'
            : 'The required Review workflow cannot authorize this revision.';
    throw new ApplicationError('workflow.guarded-review-gate-blocked',
        `guarded-review-gate.${reason}: ${cause} Inspect the analysis and acknowledgment jobs, then rerun the complete workflow on the current head.`);
}

/** Read-only terminal job of the organization-required PR workflow. */
export async function runGuardedReviewWorkflowGate(token: string): Promise<void> {
    if (github.context.payload.action === 'closed') stop('pull-closed');
    const analysisJob = process.env.COPILOT_GUARDED_ANALYSIS_JOB ?? '';
    const acknowledgmentJob = process.env.COPILOT_GUARDED_ACK_JOB ?? '';
    const encodedHandoff = process.env.COPILOT_GUARDED_HANDOFF;
    if (!encodedHandoff) stop('handoff-missing');
    const handoff = readBugbotDeferredStatusCardHandoff(encodedHandoff);
    if (!handoff) stop('handoff-invalid');
    const preliminary = decideGuardedReviewWorkflowGate({ analysisJob, acknowledgmentJob,
        handoffValid: true, handoffConclusion: handoff.evidence.conclusion,
        currentSourceValid: false, currentReviewValid: false });
    if (preliminary.state === 'blocked' && preliminary.reason !== 'source-stale') stop(preliminary.reason);

    const repositoryId = parsePositiveSafeInteger(github.context.payload.repository?.id);
    const pullNumber = parsePositiveSafeInteger(github.context.payload.pull_request?.number);
    const runId = parsePositiveSafeInteger(github.context.runId);
    const attempt = parsePositiveSafeInteger(github.context.runAttempt);
    const eventHead = canonicalGitObjectId(github.context.payload.pull_request?.head?.sha);
    const eventBase = canonicalGitObjectId(github.context.payload.pull_request?.base?.sha);
    if (github.context.eventName !== 'pull_request' || !repositoryId || !pullNumber || !runId || !attempt
        || !eventHead || !eventBase || handoff.repositoryId !== repositoryId || handoff.pullNumber !== pullNumber
        || handoff.sourceRunId !== runId || handoff.sourceAttempt !== attempt
        || handoff.headSha !== eventHead || handoff.baseSha !== eventBase) stop('source-stale');

    const owner = github.context.repo.owner;
    const repo = github.context.repo.repo;
    const scope = { owner, repo };
    const api = github.getOctokit(token);
    const [{ data: pull }, { data: sourceRun }] = await Promise.all([
        api.rest.pulls.get({ ...scope, pull_number: pullNumber }),
        api.rest.actions.getWorkflowRun({ ...scope, run_id: runId }),
    ]);
    const baseRef = pull.base.ref;
    if (pull.state !== 'open') stop('pull-closed');
    if (pull.base.repo.id !== repositoryId || pull.head.repo?.id !== repositoryId
        || canonicalGitObjectId(pull.head.sha) !== handoff.headSha
        || canonicalGitObjectId(pull.base.sha) !== handoff.baseSha
        || sourceRun.id !== runId || sourceRun.repository.id !== repositoryId
        || sourceRun.event !== 'pull_request' || typeof sourceRun.path !== 'string'
        || sourceRun.path.split('@', 1)[0] !== workflowPath
        || sourceRun.run_attempt !== attempt || sourceRun.status !== 'in_progress') stop('source-stale');
    const { data: ref } = await api.rest.git.getRef({ ...scope, ref: `heads/${baseRef}` });
    if (ref.ref !== `refs/heads/${baseRef}` || ref.object.type !== 'commit'
        || canonicalGitObjectId(ref.object.sha) !== handoff.baseRefSha) stop('source-stale');

    const externalId = ['bugbot', pullNumber, handoff.baseSha, handoff.headSha,
        handoff.policyDigest, runId, attempt].join(':');
    const checks = await readCompleteNativeList(async page => {
        const { data } = await api.rest.checks.listForRef({ ...scope, ref: handoff.headSha,
            check_name: 'Copilot / Review', filter: 'all', per_page: nativePageSize, page });
        return { total: data.total_count, items: data.check_runs };
    });
    const runUrl = `${github.context.serverUrl}/${owner}/${repo}/actions/runs/${runId}/attempts/${attempt}`;
    const matching = checks?.filter(check => check.name === 'Copilot / Review'
        && check.head_sha === handoff.headSha && check.external_id === externalId
        && check.app?.slug === 'github-actions'
        && (check.details_url === runUrl || check.details_url === `${github.context.serverUrl}/${owner}/${repo}/runs/${check.id}`)) ?? [];
    const [review] = matching;
    const decision = decideGuardedReviewWorkflowGate({ analysisJob, acknowledgmentJob,
        handoffValid: true, handoffConclusion: handoff.evidence.conclusion,
        currentSourceValid: true, currentReviewValid: checks !== undefined && matching.length === 1
            && review.status === 'completed', currentReviewConclusion: review?.conclusion });
    if (decision.state !== 'clean') stop(decision.reason);
    await core.summary.addRaw(`Guarded Review gate passed for PR #${pullNumber} at ${handoff.headSha.slice(0, 12)}. The current workflow attempt, protected writer acknowledgment and native Review Check all completed successfully.`).write();
}
