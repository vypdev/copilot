import type { BugbotVerificationAuthority } from '../domain/bugbot/verification_receipt';
import { readBugbotVerificationMode } from '../application/policies/bugbot_shadow_configuration_policy';
import { renderApplicationErrorText } from '../application/policies/application_error_presentation_policy';
import { resolveStaticApplicationErrorCatalog } from '../application/policies/application_error_message_catalog';
import type { ApplicationError } from '../application/errors/application_error';
import * as core from '@actions/core';
import * as github from '@actions/github';
import { ObservePullRequestApprovalUseCase } from '../application/usecases/pull_request_approval/observe_pull_request_approval_use_case';
import { PullRequestApprovalRepository } from '../data/repository/pull_request/pull_request_approval_repository';
import type { ApprovalObservationTarget } from '../application/ports/pull_request_approval_ports';
import { getGithubActionInput } from './github_action_input';
import { parseDelimitedValues } from './input_values_policy';
import { readGithubActionLocaleInputs } from './github_action_locale_inputs';
import { renderApprovalRunSummary } from '../application/policies/pull_request_approval_presentation_policy';
import { configureApplicationLogger } from '../application/ports/logging_ports';
import { createLoggerAdapter } from '../infrastructure/logging/logger_adapter';
import { readInterruptedBugbotReview, settleInterruptedBugbotCheck } from '../infrastructure/github/github_bugbot_interrupted_check';
import type { ExactTrustedBugbotProducerRun } from '../infrastructure/github/github_bugbot_rollout_producer_adapter';
import { isTrustedProducerWorkflowPath } from '../application/policies/bugbot_trusted_producer_target_policy';

/** Dedicated trusted-default-branch route. It never calls the agent or checks out PR code. */
export async function runPullRequestApprovalAction(
    token: string, verificationAuthority?: BugbotVerificationAuthority, resolvedPullNumbers?: readonly number[],
    trustedProducer?: ExactTrustedBugbotProducerRun,
): Promise<void> {
    configureApplicationLogger(createLoggerAdapter());
    const repository = github.context.payload.repository;
    const repositoryId = repository?.id;
    if (!Number.isSafeInteger(repositoryId) || !repositoryId || repositoryId <= 0) {
        throw new Error('Approval observer requires a bound repository ID.');
    }
    const owner = github.context.repo.owner;
    const repo = github.context.repo.repo;
    let locale = 'en-US';
    try { locale = readGithubActionLocaleInputs(getGithubActionInput).pullRequest; } catch {
        // A malformed optional locale must not change approval eligibility.
    }
    const checkToken = process.env.COPILOT_APPROVAL_CHECK_TOKEN;
    const dryRun = getGithubActionInput('bugbot-dry-run') === 'true';
    await settleInterruptedApprovalCheck();
    const targetNumbers = resolvedPullNumbers ?? await resolvePullNumbers(token, owner, repo);
    if (targetNumbers.length === 0) {
        await core.summary.addRaw('Copilot approval: no unambiguous same-repository PR matched this wakeup.').write();
        return;
    }
    readBugbotVerificationMode(getGithubActionInput, verificationAuthority);
    const port = new PullRequestApprovalRepository(token, {
        mainBranch: getGithubActionInput('main-branch') || 'master',
        developmentBranch: getGithubActionInput('development-branch') || 'develop',
        branchPrefixes: {
            feature: getGithubActionInput('feature-tree') || 'feature',
            bugfix: getGithubActionInput('bugfix-tree') || 'bugfix',
            documentation: getGithubActionInput('docs-tree') || 'docs',
            chore: getGithubActionInput('chore-tree') || 'chore',
        },
        bugbotSeverity: getGithubActionInput('bugbot-severity') || 'low',
        bugbotDryRun: dryRun,
        bugbotIgnorePatterns: parseDelimitedValues(getGithubActionInput('ai-ignore-files')),
        githubToken: checkToken,
        ...(verificationAuthority ? {
            readBugbotVerificationPolicy: async () => ({ ...verificationAuthority, requireReceipt: true as const }),
        } : {}),
        ...(trustedProducer && targetNumbers.length === 1 ? { trustedProducerRun: {
            id: trustedProducer.runId, workflow_id: trustedProducer.workflowId,
            head_sha: trustedProducer.defaultSha, source_head_sha: trustedProducer.sourceSha,
            check_suite_id: trustedProducer.checkSuiteId, run_attempt: trustedProducer.attempt,
            status: 'completed', conclusion: 'success', pull_requests: [{ number: targetNumbers[0] }],
        } } : {}),
        locale,
    });
    const useCase = new ObservePullRequestApprovalUseCase(port);
    const failedPulls: number[] = [];
    let firstFailure: ApplicationError | undefined;
    for (const pullNumber of targetNumbers) {
        const target: ApprovalObservationTarget = { owner, repository: repo, repositoryId, pullNumber };
        const result = await useCase.execute(target);
        if (result.failure) {
            firstFailure ??= result.failure;
            const diagnostic = renderApplicationErrorText(result.failure, resolveStaticApplicationErrorCatalog(locale).message);
            core.info(diagnostic);
            core.summary.addRaw(`<pre>${diagnostic.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')}</pre>\n`);
        }
        const safeCode = result.decision.code.replace(/[^a-z0-9-]/gu, '').slice(0, 60);
        core.info(`PR #${pullNumber}: ${result.decision.status} (${safeCode}); assessment ${result.publication}.`);
        if (result.publication === 'failed' || [
            'invalid-policy', 'policy-unavailable', 'evidence-unavailable', 'target-mismatch',
            'pre-submit-unavailable', 'publication-unknown',
            'compensation-policy-changed', 'compensation-policy-unavailable',
            'compensation-evidence-unavailable', 'compensation-superseded',
        ].includes(result.decision.code) || result.failure) failedPulls.push(pullNumber);
        if (result.evidence) {
            core.summary.addRaw(renderApprovalRunSummary({
                target, evidence: result.evidence, decision: result.decision,
                ...(result.reviewId ? { reviewId: result.reviewId } : {}),
                mode: result.mode ?? 'unknown', publication: result.publication,
                wakeup: github.context.eventName, locale,
            }) + '\n');
        } else {
            core.summary.addRaw(`PR #${pullNumber}: ${result.decision.status} (${safeCode}). Assessment: ${result.publication}.\n`);
            if (result.decision.code === 'policy-unavailable') {
                core.summary.addRaw('No approval assessment was published because the installed policy could not be read from GitHub. Verify the runtime PAT can read Actions Variables, then rerun this observer. Existing PRs and reviews are unchanged.\n');
            } else if (result.decision.code === 'invalid-policy') {
                core.summary.addRaw('The installed policy was read but is invalid. Run copilot doctor, correct PR_APPROVAL_POLICY, then rerun this observer. Existing PRs and reviews are unchanged.\n');
            }
        }
    }
    await core.summary.write();
    if (firstFailure) throw firstFailure;
    if (failedPulls.length > 0) {
        throw new Error(`Approval observation needs attention for PR(s) ${failedPulls.join(', ')}; inspect the Job Summary and rerun after recovery.`);
    }
}

/** Preserve exact interrupted-check recovery even when rollout admission fails. */
export async function settleInterruptedApprovalCheck(): Promise<void> {
    const repositoryId = github.context.payload.repository?.id;
    const checkToken = process.env.COPILOT_APPROVAL_CHECK_TOKEN;
    if (!Number.isSafeInteger(repositoryId) || !repositoryId || repositoryId <= 0 || !checkToken
        || getGithubActionInput('bugbot-dry-run') === 'true') return;
    let locale = 'en-US';
    try { locale = readGithubActionLocaleInputs(getGithubActionInput).pullRequest; } catch {
        // A malformed optional locale must not change interrupted-check recovery.
    }
    const interrupted = readInterruptedBugbotReview(github.context.eventName, github.context.payload, repositoryId);
    if (interrupted) {
        try {
            await settleInterruptedBugbotCheck(github.getOctokit(checkToken).rest.checks,
                github.context.repo.owner, github.context.repo.repo, interrupted, locale);
        } catch {
            core.info('The interrupted Bugbot progress check could not be closed. See its native run for the final status.');
        }
    }
}

export async function resolvePullNumbers(token: string, owner: string, repo: string): Promise<number[]> {
    const octokit = github.getOctokit(token);
    if (github.context.eventName === 'workflow_dispatch') {
        const raw = getGithubActionInput('pr-approval-pr-number');
        const pullNumber = Number(raw);
        if (!Number.isSafeInteger(pullNumber) || pullNumber <= 0) throw new Error('A positive PR number is required for manual approval observation.');
        const permission = await octokit.rest.repos.getCollaboratorPermissionLevel({
            owner, repo, username: github.context.actor,
        });
        if (!['admin', 'maintain', 'write'].includes(permission.data.permission)) {
            throw new Error('Manual approval observation requires repository write permission.');
        }
        return [pullNumber];
    }
    if (github.context.eventName !== 'workflow_run' || github.context.payload.action !== 'completed') return [];
    const run = github.context.payload.workflow_run;
    if (!run || run.head_repository?.id !== github.context.payload.repository?.id) return [];
    const trustedProducer = isTrustedProducerWorkflowPath(run.path, github.context.payload.repository?.default_branch ?? '');
    const sourceSha = trustedProducer
        ? /^Copilot verification · ([a-f0-9]{40})$/u.exec(run.display_title ?? '')?.[1]
        : undefined;
    if (trustedProducer && !sourceSha) return [];
    const associatedPulls = Array.isArray(run.pull_requests) ? run.pull_requests as Array<{ number?: number }> : [];
    const candidates = associatedPulls.filter(pull => Number.isSafeInteger(pull.number) && Number(pull.number) > 0)
        .map(pull => Number(pull.number));
    if (!trustedProducer && new Set(candidates).size === 1) return [candidates[0]];
    if (candidates.length > 1) return [];
    const headSha = sourceSha ?? run.head_sha;
    if (!/^[a-f0-9]{40}$/iu.test(headSha ?? '')) return [];
    const matches: number[] = [];
    let scanned = 0;
    for await (const response of octokit.paginate.iterator(octokit.rest.pulls.list, { owner, repo, state: 'open', per_page: 100 })) {
        for (const pull of response.data) {
            scanned += 1;
            if (scanned > 3000) return [];
            if ((pull.head.sha === headSha || (!trustedProducer && pull.merge_commit_sha === headSha))
                && pull.head.repo?.id === github.context.payload.repository?.id) matches.push(pull.number);
        }
        if (matches.length > 1) return [];
    }
    return matches.length === 1 ? matches : [];
}
