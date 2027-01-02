import * as core from '@actions/core';
import * as github from '@actions/github';
import { readBugbotDeferredStatusCardHandoff } from '../application/policies/bugbot_deferred_status_card_handoff_policy';
import { decideGuardedExcludedReview, decideGuardedReviewWorkflowGate } from '../domain/guarded_review_workflow_gate';
import { canonicalGitObjectId } from '../domain/git_object_id';
import { guardedRequiredApprovalCount, hasGuardedStrictUpToDateRule } from '../domain/guarded_stale_approval_rule';
import { inspectGuardedRequiredWorkflow } from '../domain/guarded_required_workflow';
import { githubUsersMatch, isValidGithubLogin } from '../domain/github_user_policy';
import { parseGuardedHumanIds } from '../domain/guarded_human_identity_policy';
import { GUARDED_HUMAN_ROSTER_PATH, matchesGuardedHumanRosterSnapshot,
    parseGuardedHumanRosterSnapshot } from '../domain/guarded_human_roster_snapshot';
import { parsePositiveSafeInteger } from '../domain/positive_integer_policy';
import { parsePullRequestApprovalPolicy } from '../domain/pull_request_approval_policy';
import { readCompleteNativeList, nativePageSize } from '../infrastructure/github/native_list_pagination';
import { GUARDED_WORKFLOW_RUN_FILE_QUERY, verifyGuardedWorkflowRunSource,
    verifyGuardedWorkflowSource } from '../infrastructure/github/guarded_workflow_source_provenance';
import { ApplicationError } from '../application/errors/application_error';

const workflowPath = '.github/workflows/copilot_pull_request.yml';

function stop(reason: string): never {
    const cause = reason === 'handoff-missing'
        ? 'The analysis job emitted no Review handoff for this attempt.'
        : reason === 'handoff-invalid'
            ? 'The Review handoff from the analysis job could not be decoded.'
            : reason === 'draft-unverified'
                ? 'A gate started while this PR was draft cannot authorize a ready PR. Synchronize its branch or reopen the ready PR for a fresh required attempt.'
                : reason === 'human-review-required'
                    ? 'This PR needs a current-head approval from a human reviewer listed in the protected target-branch roster with repository write permission before this gate can pass.'
                    : reason === 'human-permission-unverified'
                        ? 'The gate could not verify repository write permission for a current-head human reviewer. Inspect the gate token and repository access, then rerun the required workflow.'
                        : reason === 'human-approval-rule-missing'
                            ? 'The target branch has no effective ruleset requiring an approval after a human review is dismissed. Require one approval with stale-review dismissal, then rerun the workflow.'
                            : reason === 'human-approval-rule-unverified'
                                ? 'The gate could not read the target branch approval rule. Restore Metadata read access, then rerun the workflow.'
                        : reason === 'bot-identity-unverified'
                            ? 'The gate could not verify COPILOT_BOT_LOGIN as the runtime bot identity. Set it to the PAT owner and rerun the required workflow.'
                        : reason === 'human-roster-unverified'
                            ? 'The gate could not verify COPILOT_TRUSTED_HUMAN_IDS. Set a nonempty comma-separated list of operator-attested human GitHub account IDs, exclude automation accounts, then rerun the required workflow.'
                        : reason === 'approval-policy-unverified'
                            ? 'The gate could not read a valid PR_APPROVAL_POLICY. Repair the effective Actions Variable and rerun the required workflow.'
                        : reason === 'roster-snapshot-missing'
                            ? 'The target branch has no .copilot/guarded-human-roster.json snapshot. Commit it through branch protection and rerun the required workflow.'
                        : reason === 'roster-snapshot-invalid'
                            ? 'The target branch human roster snapshot is malformed. Correct its version and numeric account IDs before rerunning.'
                        : reason === 'roster-snapshot-mismatch'
                            ? 'The effective COPILOT_TRUSTED_HUMAN_IDS Variable differs from the protected target-branch snapshot. Align the Variable with the committed policy, synchronize the PR and rerun.'
                        : reason === 'roster-snapshot-unavailable'
                            ? 'The gate could not read the target branch human roster snapshot. Restore Contents read access and retry.'
                        : reason === 'roster-base-rule-unverified'
                            ? 'The gate could not inspect the target branch up-to-date rule. Restore rules read access before rerunning.'
                        : reason === 'roster-base-rule-missing'
                            ? 'The target branch does not require PR heads to be up to date with its protected roster snapshot. Require strict status checks before guarded approval.'
                        : reason === 'trusted-workflow-rule-unverified'
                            ? 'The gate could not read the target branch required-workflow rules. Restore rules read access and rerun the workflow.'
                        : reason === 'trusted-workflow-rule-missing'
                            ? 'The target branch does not require the organization PR workflow. Pin it to the trusted repository and ref before guarded Review can pass.'
                        : reason === 'trusted-workflow-rule-unpinned'
                            ? 'The required PR workflow rule is ambiguous or not pinned to the trusted repository and ref. Repair the effective rule before rerunning.'
                        : reason === 'trusted-workflow-source-unverified'
                            ? 'The pinned PR workflow source could not be verified on reviewed master. Repair the rule source and rerun the workflow.'
                        : reason === 'trusted-workflow-run-unverified'
                            ? 'The current workflow run could not be bound to the pinned source file. Inspect its source revision and rerun the trusted workflow.'
            : 'The required Review workflow cannot authorize this revision.';
    throw new ApplicationError('workflow.guarded-review-gate-blocked',
        `guarded-review-gate.${reason}: ${cause} Inspect the analysis and acknowledgment jobs, then rerun the complete workflow on the current head.`,
        reason === 'human-review-required'
            ? { recovery: { id: 'guarded-review-human-required', variables: {} } }
            : undefined);
}

type GateApi = ReturnType<typeof github.getOctokit>;
type RepositoryScope = { owner: string; repo: string };

/** Enforce branch approval preservation; the separate human decision check proves reviewer identity. */
async function requireStaleApprovalRule(api: GateApi, scope: RepositoryScope, branch: string): Promise<number> {
    let rules: unknown;
    try {
        // GitHub documents Metadata read for this rules endpoint (and public read without a token):
        // https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch
        // Keep the job token read-only; a failed read still blocks the gate.
        ({ data: rules } = await api.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', {
            ...scope, branch,
        }));
    } catch { stop('human-approval-rule-unverified'); }
    if (!Array.isArray(rules) || rules.some(rule => rule === null || typeof rule !== 'object'
        || Array.isArray(rule) || typeof rule.type !== 'string' || !rule.type)) {
        stop('human-approval-rule-unverified');
    }
    const requiredCount = guardedRequiredApprovalCount(rules);
    if (!requiredCount) stop('human-approval-rule-missing');
    return requiredCount;
}

/** A matching workflow filename does not prove which repository revision GitHub executed. */
async function requireTrustedWorkflowSource(api: GateApi, scope: RepositoryScope, branch: string,
    runId: number, runNodeId: unknown): Promise<void> {
    let rules: unknown;
    try {
        ({ data: rules } = await api.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', {
            ...scope, branch,
        }));
    } catch { stop('trusted-workflow-rule-unverified'); }
    if (!Array.isArray(rules) || rules.some(rule => rule === null || typeof rule !== 'object'
        || Array.isArray(rule) || typeof rule.type !== 'string' || !rule.type)) {
        stop('trusted-workflow-rule-unverified');
    }
    const required = inspectGuardedRequiredWorkflow(rules);
    if (!required.required) stop('trusted-workflow-rule-missing');
    if (!required.pinnedToTrustedSource || !required.sourceSha) stop('trusted-workflow-rule-unpinned');
    const sourceValid = await verifyGuardedWorkflowSource(required.sourceSha,
        async sha => (await api.rest.repos.compareCommits({ owner: 'vypdev', repo: 'copilot',
            base: sha, head: 'master' })).data,
        async sha => (await api.rest.repos.getContent({ owner: 'vypdev', repo: 'copilot',
            path: workflowPath, ref: sha })).data);
    if (!sourceValid) stop('trusted-workflow-source-unverified');
    const runFile = typeof runNodeId === 'string' && runNodeId.length > 0
        ? await api.graphql(GUARDED_WORKFLOW_RUN_FILE_QUERY, { id: runNodeId }).catch(() => undefined)
        : undefined;
    if (!verifyGuardedWorkflowRunSource(runFile, runId, required.sourceSha, github.context.serverUrl)) {
        stop('trusted-workflow-run-unverified');
    }
}

/** GitHub cannot invalidate a Check when an Actions Variable changes; the protected base snapshot is authoritative. */
async function requireVersionedHumanRoster(api: GateApi, scope: RepositoryScope, branch: string,
    baseSha: string, runtimeIds: ReadonlySet<number>): Promise<void> {
    let rules: unknown;
    try {
        ({ data: rules } = await api.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', {
            ...scope, branch,
        }));
    } catch { stop('roster-base-rule-unverified'); }
    if (!hasGuardedStrictUpToDateRule(rules)) stop('roster-base-rule-missing');
    let file: Awaited<ReturnType<typeof api.rest.repos.getContent>>['data'];
    try {
        ({ data: file } = await api.rest.repos.getContent({ ...scope,
            path: GUARDED_HUMAN_ROSTER_PATH, ref: baseSha }));
    } catch (error) {
        if (error && typeof error === 'object' && 'status' in error
            && Number((error as { status: unknown }).status) === 404) stop('roster-snapshot-missing');
        stop('roster-snapshot-unavailable');
    }
    if (Array.isArray(file) || file.type !== 'file' || file.encoding !== 'base64'
        || !('content' in file) || typeof file.content !== 'string' || file.content.length > 8192) stop('roster-snapshot-invalid');
    const snapshot = parseGuardedHumanRosterSnapshot(Buffer.from(file.content, 'base64').toString('utf8'));
    if (!snapshot) stop('roster-snapshot-invalid');
    if (!matchesGuardedHumanRosterSnapshot(snapshot, runtimeIds)) stop('roster-snapshot-mismatch');
}

async function resolveConfiguredBotIdentity(api: GateApi): Promise<{ id: number; login: string }> {
    const botLogin = process.env.COPILOT_BOT_LOGIN;
    if (!botLogin || !isValidGithubLogin(botLogin)) stop('bot-identity-unverified');
    try {
        const { data: bot } = await api.rest.users.getByUsername({ username: botLogin });
        const botId = bot.login.toLowerCase() === botLogin.toLowerCase() ? parsePositiveSafeInteger(bot.id) : undefined;
        if (botId) return { id: botId, login: botLogin };
    } catch { /* An unresolved identity cannot authorize the gate. */ }
    stop('bot-identity-unverified');
}

async function readCurrentHeadHumanDecision(api: GateApi, scope: RepositoryScope, pullNumber: number,
    eventHead: string, authorId: number, botId: number, trustedHumanIds: ReadonlySet<number>,
    requiredCount: number): Promise<{
        reviewHistoryComplete: boolean; activeBotApproval: boolean;
        eligibleHumanApproval: boolean; permissionUnverified: boolean;
    }> {
    let reviewHistoryComplete = false;
    let activeBotApproval = false;
    const latestHumanReviews = new Map<number, { id: number; reviewerId: number; state: string; login: string;
        commitId: string | undefined }>();
    try {
        for (let page = 1; page <= 31; page++) {
            const { data: reviews } = await api.rest.pulls.listReviews({ ...scope, pull_number: pullNumber, per_page: 100, page });
            if (!Array.isArray(reviews) || reviews.length > 100) break;
            if (reviews.some(review => !parsePositiveSafeInteger(review.id)
                || !parsePositiveSafeInteger(review.user?.id) || typeof review.state !== 'string')) break;
            // An older APPROVED review can still satisfy branch rules when stale dismissal is off.
            // Review bodies are user-controlled: a copied marker cannot identify a previous bot.
            if (reviews.some(review => review.state === 'APPROVED'
                && review.user?.id === botId)) {
                activeBotApproval = true;
                break;
            }
            for (const review of reviews) {
                const reviewerId = parsePositiveSafeInteger(review.user?.id);
                if (!reviewerId || reviewerId === botId || reviewerId === authorId
                    || review.user?.type !== 'User' || typeof review.user.login !== 'string') continue;
                const previous = latestHumanReviews.get(reviewerId);
                if (!previous || review.id > previous.id) latestHumanReviews.set(reviewerId, {
                    id: review.id, reviewerId, state: review.state, login: review.user.login,
                    commitId: canonicalGitObjectId(review.commit_id),
                });
            }
            if (reviews.length < 100) { reviewHistoryComplete = true; break; }
        }
    } catch { /* An incomplete inventory cannot authorize the exception. */ }
    let eligibleHumanApproval = false;
    let permissionUnverified = false;
    let activeWriterApprovals = 0;
    if (reviewHistoryComplete && !activeBotApproval) {
        const candidates = [...latestHumanReviews.values()]
            .filter(review => review.state === 'APPROVED' && review.commitId === eventHead
                && isValidGithubLogin(review.login))
            .sort((left, right) => right.id - left.id);
        for (const review of candidates) {
            try {
                const { data: permission } = await api.rest.repos.getCollaboratorPermissionLevel({
                    ...scope, username: review.login,
                });
                if (['admin', 'maintain', 'write'].includes(permission.permission)) {
                    activeWriterApprovals += 1;
                    if (trustedHumanIds.has(review.reviewerId)) eligibleHumanApproval = true;
                    if (eligibleHumanApproval && activeWriterApprovals >= requiredCount) break;
                }
            } catch { permissionUnverified = true; }
        }
    }
    return { reviewHistoryComplete, activeBotApproval,
        eligibleHumanApproval: eligibleHumanApproval && activeWriterApprovals >= requiredCount,
        permissionUnverified };
}

/** A fork has no analysis secrets. Its skip needs a current-head human approval and no surviving bot approval. */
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
    if (github.context.payload.pull_request?.draft !== false) stop('draft-unverified');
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
    if (pull.draft !== false) stop('draft-unverified');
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
    const requiredCount = await requireStaleApprovalRule(api, scope, pull.base.ref);
    const { id: botId } = await resolveConfiguredBotIdentity(api);
    const trustedHumanIds = parseGuardedHumanIds(process.env.COPILOT_TRUSTED_HUMAN_IDS);
    if (!trustedHumanIds || trustedHumanIds.has(botId)) stop('human-roster-unverified');
    const authorId = parsePositiveSafeInteger(pull.user?.id);
    if (!authorId) stop('fork-unverified');
    const { reviewHistoryComplete, activeBotApproval, eligibleHumanApproval, permissionUnverified } =
        await readCurrentHeadHumanDecision(api, scope, pullNumber, eventHead, authorId, botId, trustedHumanIds,
            requiredCount);
    if (!eligibleHumanApproval && permissionUnverified) stop('human-permission-unverified');
    const decision = decideGuardedExcludedReview({ analysisJob: 'skipped', acknowledgmentJob: 'skipped',
        forkVerified: true, currentSourceValid: true, botIdentityValid: true,
        reviewHistoryComplete, activeBotApproval, eligibleHumanApproval });
    if (decision.state !== 'human') stop(decision.reason);
    await requireVersionedHumanRoster(api, scope, pull.base.ref, eventBase, trustedHumanIds);
    await requireTrustedWorkflowSource(api, scope, pull.base.ref, runId, sourceRun.node_id);
    await core.summary.addRaw(`Guarded Review did not run for fork PR #${pullNumber} at ${eventHead.slice(0, 12)}. The trusted workflow verified a current-head approval from a human with repository write permission and no active approval by the configured bot. No automatic approval was issued.`).write();
}

/** Read-only terminal job of the organization-required PR workflow. */
export async function runGuardedReviewWorkflowGate(token: string): Promise<void> {
    if (github.context.payload.action === 'closed') stop('pull-closed');
    if (github.context.payload.action === 'ready_for_review') stop('unsupported-activity');
    const analysisJob = process.env.COPILOT_GUARDED_ANALYSIS_JOB ?? '';
    const acknowledgmentJob = process.env.COPILOT_GUARDED_ACK_JOB ?? '';
    const rawApprovalPolicy = process.env.PR_APPROVAL_POLICY;
    // Explicit off/recommend keep the required Review and ACK gate in review-only mode.
    // An absent or malformed policy is never inferred as off for this trusted job.
    if (!rawApprovalPolicy?.trim()) stop('approval-policy-unverified');
    let approvalMode: 'off' | 'recommend' | 'guarded';
    try { approvalMode = parsePullRequestApprovalPolicy(rawApprovalPolicy).mode; }
    catch { stop('approval-policy-unverified'); }
    if (analysisJob === 'skipped' && acknowledgmentJob === 'skipped') {
        if (approvalMode !== 'guarded') stop('review-inconclusive');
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
    if (github.context.payload.pull_request?.draft !== false) stop('draft-unverified');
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
    if (pull.draft !== false) stop('draft-unverified');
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

    if (approvalMode === 'guarded') {
        const requiredCount = await requireStaleApprovalRule(api, scope, baseRef);
        const authorId = parsePositiveSafeInteger(pull.user?.id);
        const authorLogin = pull.user?.login;
        const authorType = pull.user?.type;
        if (!authorId || typeof authorLogin !== 'string' || !authorLogin
            || (authorType !== 'User' && authorType !== 'Bot')) stop('author-unverified');
        // GitHub reports a PAT-backed bot account as a User. Resolve its trusted ID
        // before deciding that any same-repository author is exempt from human review.
        const { id: botId, login: configuredBotLogin } = await resolveConfiguredBotIdentity(api);
        const trustedHumanIds = parseGuardedHumanIds(process.env.COPILOT_TRUSTED_HUMAN_IDS);
        if (!trustedHumanIds || trustedHumanIds.has(botId)) stop('human-roster-unverified');
        const configuredBotAuthor = githubUsersMatch(authorLogin, configuredBotLogin);
        if (configuredBotAuthor && authorId !== botId) stop('bot-identity-unverified');
        if (authorId === botId || authorType === 'Bot' || !trustedHumanIds.has(authorId)) {
            const human = await readCurrentHeadHumanDecision(api, scope, pullNumber, eventHead, authorId, botId,
                trustedHumanIds, requiredCount);
            if (human.permissionUnverified && !human.eligibleHumanApproval) stop('human-permission-unverified');
            if (human.activeBotApproval) stop('prior-bot-approval');
            if (!human.reviewHistoryComplete) stop('review-history-incomplete');
            if (!human.eligibleHumanApproval) stop('human-review-required');
        }
        await requireVersionedHumanRoster(api, scope, baseRef, eventBase, trustedHumanIds);
        await requireTrustedWorkflowSource(api, scope, baseRef, runId, sourceRun.node_id);
    }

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
