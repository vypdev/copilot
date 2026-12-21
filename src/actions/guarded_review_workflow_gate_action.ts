import * as core from '@actions/core';
import * as github from '@actions/github';
import { readBugbotDeferredStatusCardHandoff } from '../application/policies/bugbot_deferred_status_card_handoff_policy';
import { decideGuardedExcludedReview, decideGuardedReviewWorkflowGate } from '../domain/guarded_review_workflow_gate';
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

/** A fork has no analysis secrets. Only an authenticated skip with no surviving bot approval can finish cleanly. */
async function runGuardedForkWorkflowGate(token: string): Promise<void> {
    const repositoryId = parsePositiveSafeInteger(github.context.payload.repository?.id);
    const pullNumber = parsePositiveSafeInteger(github.context.payload.pull_request?.number);
    const runId = parsePositiveSafeInteger(github.context.runId);
    const attempt = parsePositiveSafeInteger(github.context.runAttempt);
    const eventHead = canonicalGitObjectId(github.context.payload.pull_request?.head?.sha);
    const eventBase = canonicalGitObjectId(github.context.payload.pull_request?.base?.sha);
    const eventBaseRef = github.context.payload.pull_request?.base?.ref;
    const eventHeadRepositoryId = parsePositiveSafeInteger(github.context.payload.pull_request?.head?.repo?.id);
    const eventBaseRepositoryId = parsePositiveSafeInteger(github.context.payload.pull_request?.base?.repo?.id);
    if (github.context.eventName !== 'pull_request' || !repositoryId || !pullNumber || !runId || !attempt
        || !eventHead || !eventBase || typeof eventBaseRef !== 'string' || !eventBaseRef
        || !eventHeadRepositoryId || eventHeadRepositoryId === repositoryId
        || eventBaseRepositoryId !== repositoryId) stop('fork-unverified');
    const scope = { owner: github.context.repo.owner, repo: github.context.repo.repo };
    const api = github.getOctokit(token);
    let pull: Awaited<ReturnType<typeof api.rest.pulls.get>>['data'];
    let sourceRun: Awaited<ReturnType<typeof api.rest.actions.getWorkflowRun>>['data'];
    try {
        [{ data: pull }, { data: sourceRun }] = await Promise.all([
            api.rest.pulls.get({ ...scope, pull_number: pullNumber }),
            api.rest.actions.getWorkflowRun({ ...scope, run_id: runId }),
        ]);
    } catch { stop('source-stale'); }
    if (pull.state !== 'open' || pull.number !== pullNumber || pull.base.repo.id !== repositoryId
        || pull.base.ref !== eventBaseRef
        || pull.head.repo?.id !== eventHeadRepositoryId
        || canonicalGitObjectId(pull.head.sha) !== eventHead || canonicalGitObjectId(pull.base.sha) !== eventBase
        || sourceRun.id !== runId || sourceRun.repository.id !== repositoryId
        || sourceRun.event !== 'pull_request' || typeof sourceRun.path !== 'string'
        || sourceRun.path.split('@', 1)[0] !== workflowPath
        || sourceRun.run_attempt !== attempt || sourceRun.status !== 'in_progress') stop('source-stale');
    try {
        const { data: ref } = await api.rest.git.getRef({ ...scope, ref: `heads/${pull.base.ref}` });
        if (ref.ref !== `refs/heads/${pull.base.ref}` || ref.object.type !== 'commit'
            || canonicalGitObjectId(ref.object.sha) !== eventBase) stop('source-stale');
    } catch { stop('source-stale'); }
    const botLogin = (process.env.COPILOT_BOT_LOGIN ?? '').trim();
    if (!/^[a-z\d][a-z\d-]{0,38}$/iu.test(botLogin)) stop('bot-identity-unverified');
    let botId: number | undefined;
    try {
        const { data: bot } = await api.rest.users.getByUsername({ username: botLogin });
        botId = bot.login.toLowerCase() === botLogin.toLowerCase() ? parsePositiveSafeInteger(bot.id) : undefined;
    } catch { stop('bot-identity-unverified'); }
    if (!botId) stop('bot-identity-unverified');
    let reviewHistoryComplete = false;
    let activeBotApproval = false;
    try {
        for (let page = 1; page <= 31; page++) {
            const { data: reviews } = await api.rest.pulls.listReviews({ ...scope, pull_number: pullNumber, per_page: 100, page });
            if (!Array.isArray(reviews) || reviews.length > 100) break;
            if (reviews.some(review => !parsePositiveSafeInteger(review.id)
                || !parsePositiveSafeInteger(review.user?.id) || typeof review.state !== 'string')) break;
            // An older APPROVED review can still satisfy branch rules when stale dismissal is off.
            // Review bodies are user-controlled: a copied marker cannot identify a previous bot.
            // Only the authenticated configured bot ID is evidence of its active approval.
            if (reviews.some(review => review.state === 'APPROVED'
                && review.user?.id === botId)) {
                activeBotApproval = true;
                break;
            }
            if (reviews.length < 100) { reviewHistoryComplete = true; break; }
        }
    } catch { /* An incomplete inventory cannot authorize the exception. */ }
    const decision = decideGuardedExcludedReview({ analysisJob: 'skipped', acknowledgmentJob: 'skipped',
        forkVerified: true, currentSourceValid: true, botIdentityValid: true,
        reviewHistoryComplete, activeBotApproval });
    if (decision.state !== 'human') stop(decision.reason);
    await core.summary.addRaw(`Guarded Review did not run for fork PR #${pullNumber} at ${eventHead.slice(0, 12)}. The trusted workflow observed no active approval by the configured bot. A maintainer must decide under the repository's branch rules; no automatic approval was issued.`).write();
}

/** Read-only terminal job of the organization-required PR workflow. */
export async function runGuardedReviewWorkflowGate(token: string): Promise<void> {
    if (github.context.payload.action === 'closed') stop('pull-closed');
    const analysisJob = process.env.COPILOT_GUARDED_ANALYSIS_JOB ?? '';
    const acknowledgmentJob = process.env.COPILOT_GUARDED_ACK_JOB ?? '';
    if (analysisJob === 'skipped' && acknowledgmentJob === 'skipped') {
        await runGuardedForkWorkflowGate(token);
        return;
    }
    const preliminary = decideGuardedReviewWorkflowGate({ analysisJob, acknowledgmentJob,
        handoffValid: true, handoffConclusion: 'success',
        currentSourceValid: false, currentReviewValid: false });
    if (preliminary.state === 'blocked' && preliminary.reason !== 'source-stale') stop(preliminary.reason);
    const encodedHandoff = process.env.COPILOT_GUARDED_HANDOFF;
    if (!encodedHandoff) stop('handoff-missing');
    const handoff = readBugbotDeferredStatusCardHandoff(encodedHandoff);
    if (!handoff) stop('handoff-invalid');
    if (handoff.evidence.conclusion !== 'success') stop('review-inconclusive');

    const repositoryId = parsePositiveSafeInteger(github.context.payload.repository?.id);
    const pullNumber = parsePositiveSafeInteger(github.context.payload.pull_request?.number);
    const runId = parsePositiveSafeInteger(github.context.runId);
    const attempt = parsePositiveSafeInteger(github.context.runAttempt);
    const eventHead = canonicalGitObjectId(github.context.payload.pull_request?.head?.sha);
    const eventBase = canonicalGitObjectId(github.context.payload.pull_request?.base?.sha);
    const eventBaseRef = github.context.payload.pull_request?.base?.ref;
    if (github.context.eventName !== 'pull_request' || !repositoryId || !pullNumber || !runId || !attempt
        || !eventHead || !eventBase || typeof eventBaseRef !== 'string' || !eventBaseRef
        || handoff.repositoryId !== repositoryId || handoff.pullNumber !== pullNumber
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
    if (pull.base.repo.id !== repositoryId || pull.base.ref !== eventBaseRef
        || pull.head.repo?.id !== repositoryId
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
