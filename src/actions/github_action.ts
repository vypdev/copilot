import type { BugbotVerificationAuthority } from '../domain/bugbot/verification_receipt';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NativeBugbotReviewCancellationAdapter } from '../infrastructure/bugbot/native_review_cancellation_adapter';
import { readBugbotVerifierOverrides, resolveBugbotShadowConfiguration } from '../application/policies/bugbot_shadow_configuration_policy';
import { buildAgentTasksFromInputs } from './agent_input_builder';
import { runIssueEventAdmissionAction } from './issue_event_admission_action';
import { runNativeVerificationEntry } from '../infrastructure/native_verification_controller';
import { createNativeStatusReadPort } from '../infrastructure/composition/issue_completion_composition_root';
import * as core from '@actions/core';
import * as github from '@actions/github';
import { ConfigurationHandler } from '../manager/description/configuration_handler';
import { GitCliRepository } from '../data/repository/git_cli_repository';
import { createIssueContentCompositionRoot } from '../infrastructure/composition/issue_content_composition_root';
import { createProjectBoardCompositionRoot } from '../infrastructure/composition/project_board_composition_root';
import { emitBugbotShadowSummary, finishBotAuthoredPullRequestReview, finishGithubAction } from './github_action_completion';
import { getGithubActionInput } from './github_action_input';
import { isEnabledInput, parseIssueWorkflowBoolean } from './input_boolean_policy';
import { buildGithubActionExecution, hydrateGithubActionExecutionProjects, readGithubActionSingleAction } from './github_action_execution';
import { buildGithubActionEventInputs } from './github_event_inputs';
import { mainRun } from './common_action';
import { INPUT_KEYS } from '../application/contracts/input_keys';
import { logDebugInfo, logError, logInfo } from '../utils/logger';
import { createGithubExecutionAdmissionUseCase } from '../infrastructure/composition/github_execution_admission_composition_root';
import { createSynchronizeLifecycleStateUseCase } from '../infrastructure/composition/lifecycle_state_composition_root';
import { createCopilotEvidenceCompositionRoot } from '../infrastructure/composition/copilot_evidence_composition_root';
import { createGithubActionSummaryCompositionRoot } from '../infrastructure/composition/github_action_summary_composition_root';
import { createGithubBugbotReviewProgress } from '../infrastructure/composition/bugbot_review_progress_composition_root';
import { createSynchronizeAgentActivityUseCase } from '../infrastructure/composition/agent_activity_composition_root';
import { readGithubActionAiInputs } from './github_action_ai_inputs';
import { activeAgentTasks, isUnaddressedCommentEvent } from '../application/policies/agent_task_activation_policy';
import { createActorAuthorizationRepository } from '../infrastructure/composition/actor_authorization_composition_root';
import { runAtApplicationErrorBoundary } from '../application/errors/application_error_context';
import { ApplicationError, toApplicationError } from '../application/errors/application_error';
import { renderApplicationErrorMarkdown, renderApplicationErrorText } from '../application/policies/application_error_presentation_policy';
import { bindIssueCommentPublication } from '../infrastructure/composition/push_single_action_capability_port_binding';
import { bindPublicationSourceQuery } from '../infrastructure/composition/shared_capability_port_binding';
import { GithubPublicationSourceRepository } from '../data/repository/github_publication_source_repository';
import { createBranchClient } from '../infrastructure/composition/github_branch_client_factory';
import { createLanguageQueryPort } from '../infrastructure/composition/agent_capability_composition_root';
import { ResolveMessageCatalogUseCase } from '../application/usecases/localization/resolve_message_catalog_use_case';
import { readGithubActionLocaleInputs } from './github_action_locale_inputs';
import { publicationLocaleNeedsDynamicCatalog } from '../application/policies/publication_message_catalog';
import { resolveActionSummaryCatalog } from '../application/policies/action_summary_message_catalog';
import {
    resolveStaticApplicationErrorCatalog,
    type ApplicationErrorMessageReader,
} from '../application/policies/application_error_message_catalog';
import { prepareGithubAgentRuntime } from './github_action_runtime';
import { resolvePullNumbers, runPullRequestApprovalAction, settleInterruptedApprovalCheck } from './pull_request_approval_action';
import { isBotPullRequestAnalysisEvent, isConfiguredBotPullRequestActor } from '../application/policies/bot_pull_request_analysis_policy';
import { createPullRequestUseCaseCompositionRoot } from '../infrastructure/composition/pull_request_use_case_composition_root';
import { BugbotStatusCardWriterError, runGithubBugbotStatusCardWorkflow } from '../infrastructure/github/github_bugbot_status_card_workflow';
import { createGithubBugbotStatusCardDispatcher } from '../infrastructure/github/github_bugbot_status_card_dispatch';
import { readBugbotRolloutAuthority } from '../infrastructure/bugbot/verification_rollout_authority_adapter';
import { readExactTrustedBugbotRolloutProducer, type ExactTrustedBugbotProducerRun } from '../infrastructure/github/github_bugbot_rollout_producer_adapter';
import { runTrustedBugbotProducerAction } from './trusted_bugbot_producer_action';
import { runIsolatedBugbotShadowAction } from './isolated_bugbot_shadow_action';
import { readDeferredAcknowledgmentRuntime, runGithubBugbotDeferredStatusCardAcknowledgment,
    settleBugbotMissingDeferredHandoff } from '../infrastructure/github/github_bugbot_deferred_status_card_acknowledgment';
import { parsePositiveSafeInteger } from '../domain/positive_integer_policy';
import { runGuardedReviewWorkflowGate } from './guarded_review_workflow_gate_action';
import { githubUsersMatch, isValidGithubLogin } from '../domain/github_user_policy';
import { parsePullRequestApprovalPolicy } from '../domain/pull_request_approval_policy';
import { readEffectiveApprovalPolicy } from '../data/repository/pull_request/pull_request_approval_repository';

export async function runGitHubAction(verificationAuthority?: BugbotVerificationAuthority): Promise<void> {
    if (process.env.COPILOT_GUARDED_REVIEW_GATE === 'verify-v1') {
        await runGuardedReviewWorkflowGate(getGithubActionInput(INPUT_KEYS.TOKEN, { required: true }));
        return;
    }
    if (process.env.COPILOT_ISOLATED_SHADOW_PILOT === 'read-v1') {
        await runIsolatedBugbotShadowAction();
        return;
    }
    if (process.env.COPILOT_BUGBOT_STATUS_CARD_ACK === 'read-v1') {
        const runtime = readDeferredAcknowledgmentRuntime(process.env);
        const repositoryId = parsePositiveSafeInteger(github.context.payload.repository?.id);
        if (!runtime || !repositoryId) {
            throw new ApplicationError('provider.contract-invalid', 'The Bugbot status card acknowledgment runtime is incomplete.');
        }
        const request = {
            ...runtime,
            owner: github.context.repo.owner,
            repository: github.context.repo.repo,
            repositoryId,
            event: github.context.eventName,
            token: getGithubActionInput(INPUT_KEYS.TOKEN, { required: true }),
        };
        if (!runtime.encoded) {
            const pullNumber = github.context.eventName === 'pull_request'
                ? parsePositiveSafeInteger(github.context.payload.pull_request?.number)
                : github.context.eventName === 'issue_comment' && github.context.payload.issue?.pull_request
                    ? parsePositiveSafeInteger(github.context.payload.issue.number)
                    : github.context.eventName === 'pull_request_review_comment'
                        ? parsePositiveSafeInteger(github.context.payload.pull_request?.number) : undefined;
            const eventHead = ['pull_request', 'pull_request_review_comment'].includes(github.context.eventName)
                ? github.context.payload.pull_request?.head.sha : undefined;
            await settleBugbotMissingDeferredHandoff(request, pullNumber, eventHead);
            logInfo('No same-attempt live Bugbot Review Check requires deferred acknowledgment.');
            return;
        }
        await runGithubBugbotDeferredStatusCardAcknowledgment(request);
        logInfo('The exact Bugbot status card writer and Review Check were acknowledged.');
        return;
    }
    if (process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW === 'write-v1') {
        const token = getGithubActionInput(INPUT_KEYS.TOKEN, { required: true });
        const { repo, eventName, payload, ref, actor, serverUrl } = github.context;
        const effect = await runGithubBugbotStatusCardWorkflow({
            owner: repo.owner, repository: repo.repo, token,
            evidenceToken: process.env.COPILOT_EVIDENCE_TOKEN ?? token,
            event: eventName, ref, actor, server: serverUrl, workflowRef: process.env.GITHUB_WORKFLOW_REF ?? '',
            locale: readGithubActionLocaleInputs(getGithubActionInput).pullRequest,
            policy: verificationAuthority?.policyDigest ?? 'default',
            developmentBranch: getGithubActionInput(INPUT_KEYS.DEVELOPMENT_BRANCH),
            inputs: { pullNumber: payload.inputs?.pull_number, work: payload.inputs?.work, operation: payload.inputs?.operation },
        });
        if (effect === 'obsolete') core.notice('The optional Bugbot progress wake is obsolete; no card or receipt was written.');
        else logInfo('Bugbot status card publication ' + effect + '.');
        return;
    }
    if (process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP === '1') {
        // Only the isolated bootstrap owns this input; ordinary JSON input maps
        // must not redirect the mutation entry into a successful read-only no-op.
        await runIssueEventAdmissionAction(core.getInput('issue-event-admission-mode', { required: true }));
        return;
    }
    if (isEnabledInput(getGithubActionInput('trusted-bugbot-producer'))) {
        await runTrustedBugbotProducerAction();
        return;
    }
    if (isEnabledInput(getGithubActionInput('pr-approval-observer'))) {
        const token = getGithubActionInput(INPUT_KEYS.TOKEN, { required: true });
        const pullNumbers = await resolvePullNumbers(token, github.context.repo.owner, github.context.repo.repo);
        if (pullNumbers.length === 0) {
            await runPullRequestApprovalAction(token, undefined, pullNumbers);
            return;
        }
        let authority: BugbotVerificationAuthority | undefined;
        let boundProducer: ExactTrustedBugbotProducerRun | undefined;
        try {
            authority = verificationAuthority ?? await readBugbotRolloutAuthority({
            eventName: github.context.eventName,
            ref: github.context.ref,
            observerWorkflowRef: process.env.GITHUB_WORKFLOW_REF ?? '',
            observerWorkflowSha: process.env.GITHUB_WORKFLOW_SHA ?? '',
            repository: {
                id: github.context.payload.repository?.id ?? 0,
                fullName: github.context.payload.repository?.full_name ?? '',
                defaultBranch: github.context.payload.repository?.default_branch ?? '',
            },
            producer: {
                workflowId: github.context.payload.workflow_run?.workflow_id ?? 0,
                checkSuiteId: github.context.payload.workflow_run?.check_suite_id ?? 0,
                headSha: github.context.payload.workflow_run?.head_sha ?? '',
            },
            environment: process.env,
            readInput: getGithubActionInput,
            resolveEffectivePair: () => {
                const tasks = buildAgentTasksFromInputs(getGithubActionInput, process.env);
                const detector = tasks.reviewer ?? tasks.findings;
                return { detector, verifier: resolveBugbotShadowConfiguration(detector,
                    readBugbotVerifierOverrides(getGithubActionInput, process.env)) };
            },
            readTrustedPublicKey: () => {
                const workspace = process.env.GITHUB_WORKSPACE;
                if (!workspace) return undefined;
                const path = join(workspace, '.copilot', 'bugbot-rollout-public-key.pem');
                if (!lstatSync(path).isFile()) return undefined;
                return readFileSync(path, 'utf8');
            },
            readSourceAppId: async checkSuiteId => {
                const response = await github.getOctokit(token).rest.checks.getSuite({
                    owner: github.context.repo.owner, repo: github.context.repo.repo, check_suite_id: checkSuiteId,
                });
                return response.data.app?.id;
            },
            resolveAuthenticatedProducer: async workflowId => {
                if (pullNumbers.length !== 1) return undefined;
                const eventRun = github.context.payload.workflow_run;
                const sourceSha = /^Copilot verification · ([a-f0-9]{40})$/u.exec(eventRun?.display_title ?? '')?.[1];
                if (!eventRun || !sourceSha) return undefined;
                boundProducer = await readExactTrustedBugbotRolloutProducer(token, {
                    owner: github.context.repo.owner, repo: github.context.repo.repo,
                    repositoryId: github.context.payload.repository?.id ?? 0,
                    pullNumber: pullNumbers[0], workflowId, runId: eventRun.id,
                    attempt: eventRun.run_attempt ?? 0,
                    defaultBranch: github.context.payload.repository?.default_branch ?? '',
                    defaultSha: process.env.GITHUB_WORKFLOW_SHA ?? '', sourceSha,
                });
                return boundProducer;
            },
            });
        } catch (error) {
            try { await settleInterruptedApprovalCheck(); } catch {
                core.info('The interrupted Bugbot progress check could not be closed. See its native run for the final status.');
            }
            throw error;
        }
        if (authority?.mode === 'enforced' && !boundProducer) {
            throw new Error('The exact trusted Bugbot producer run is unavailable.');
        }
        await runPullRequestApprovalAction(token, authority, pullNumbers, boundProducer);
        return;
    }
    const eventInputs = buildGithubActionEventInputs({
        payload: github.context.payload as Record<string, unknown>,
        eventName: github.context.eventName,
        actor: github.context.actor,
        repo: github.context.repo,
    });
    logInfo('GitHub Action: runGitHubAction started.');
    const debug = isEnabledInput(getGithubActionInput(INPUT_KEYS.DEBUG));
    if (debug) {
        logInfo('Debug mode is enabled. Full logs will be included in the report.');
    }

    const token = getGithubActionInput(INPUT_KEYS.TOKEN, { required: true });
    const singleAction = readGithubActionSingleAction(getGithubActionInput);
    const admission = await createGithubExecutionAdmissionUseCase().invoke({
        actor: eventInputs.actor,
        token,
        isSingleAction: singleAction.enabledSingleAction,
        validSingleAction: singleAction.validSingleAction,
    });
    const configuredBotLogin = process.env.COPILOT_BOT_LOGIN;
    const pullRequestContext = eventInputs.eventName.startsWith('pull_request')
        || eventInputs.eventName === 'issue_comment' && Boolean(github.context.payload.issue?.pull_request);
    if (pullRequestContext && configuredBotLogin
        && (!isValidGithubLogin(configuredBotLogin) || !githubUsersMatch(configuredBotLogin, admission.tokenUser))) {
        let mode: string;
        try {
            const effective = await readEffectiveApprovalPolicy(github.getOctokit(token), {
                owner: github.context.repo.owner, repository: github.context.repo.repo,
            });
            mode = parsePullRequestApprovalPolicy(effective?.value).mode;
        } catch {
            throw new ApplicationError('configuration.invalid',
                'The PR approval mode could not be read while COPILOT_BOT_LOGIN differs from the authenticated workflow PAT user. Restore Actions Variable read access, then rerun the PR workflow; no review or approval was posted.');
        }
        if (mode === 'guarded') {
            throw new ApplicationError('configuration.invalid',
                'COPILOT_BOT_LOGIN does not match the authenticated workflow PAT user. Correct the effective Actions Variable or PAT, then rerun the protected PR workflow. No review or approval was posted.');
        }
    }
    const botAnalysisOnly = !singleAction.enabledSingleAction && isBotPullRequestAnalysisEvent({
        eventName: eventInputs.eventName,
        action: eventInputs.action,
        actor: eventInputs.actor,
        tokenUser: admission.tokenUser,
        configuredBotLogin: process.env.COPILOT_BOT_LOGIN,
        repositoryId: github.context.payload.repository?.id,
        pullRequest: eventInputs.pull_request,
    });
    // Review-state events from the configured bot cannot select lifecycle work even with single-action inputs.
    if (!botAnalysisOnly && (eventInputs.eventName === 'pull_request_review' || !singleAction.enabledSingleAction)
        && isConfiguredBotPullRequestActor({
        eventName: eventInputs.eventName, actor: eventInputs.actor,
        configuredBotLogin: process.env.COPILOT_BOT_LOGIN,
    })) {
        logInfo('GitHub Action: configured bot PR event is outside the review-only route. Skipping lifecycle work.');
        return;
    }
    const botClosedIssueOnly = !singleAction.enabledSingleAction && eventInputs.eventName === 'issues'
        && eventInputs.action === 'closed' && eventInputs.issue?.state === 'closed'
        && typeof eventInputs.issue.number === 'number' && Number.isSafeInteger(eventInputs.issue.number) && eventInputs.issue.number > 0;
    if (admission.decision === 'discard' && !botAnalysisOnly && !botClosedIssueOnly) {
        logInfo('GitHub Action: event actor matches the PAT user. Skipping normal pipeline before queue and mutation work.');
        return;
    }
    const preBranchSddEnabled = parseIssueWorkflowBoolean(
        getGithubActionInput(INPUT_KEYS.PRE_BRANCH_SDD), INPUT_KEYS.PRE_BRANCH_SDD, false,
    );
    if (isUnaddressedCommentEvent(eventInputs, admission.tokenUser, preBranchSddEnabled)) {
        logInfo('GitHub Action: comment does not address Copilot. Skipping before project, AI, and agent runtime work.');
        return;
    }

    const localeInputs = readGithubActionLocaleInputs(getGithubActionInput);
    const aiInputs = readGithubActionAiInputs(getGithubActionInput, undefined, verificationAuthority);
    const activeRuntimeAgentTasks = activeAgentTasks(
        eventInputs,
        singleAction,
        admission.tokenUser,
        aiInputs.pullRequestDescriptionMode !== 'disabled',
        preBranchSddEnabled,
    );
    const requestedActiveAgentTasks = [...new Set([
        ...activeRuntimeAgentTasks,
        ...([localeInputs.repository, localeInputs.issue, localeInputs.pullRequest]
            .some(publicationLocaleNeedsDynamicCatalog) ? ['planner' as const] : []),
    ])];
    const memberOnlyAgentTaskAuthorizationRequired = !botAnalysisOnly
        && aiInputs.membersOnly
        && requestedActiveAgentTasks.length > 0;
    let memberOnlyAgentTasksAuthorized = !memberOnlyAgentTaskAuthorizationRequired;
    let languageRuntimeAvailable = false;

    const projectBoard = createProjectBoardCompositionRoot();

    const execution = await buildGithubActionExecution({
        debug,
        eventInputs,
        getInput: getGithubActionInput,
        projectQuery: projectBoard.query,
        token,
        tokenUser: admission.tokenUser,
        singleAction,
        aiInputs,
        activeAgentTasks: requestedActiveAgentTasks,
        agentRuntimeAuthorized: memberOnlyAgentTasksAuthorized,
        localeInputs,
    });
    const shadowSettings = aiInputs.bugbotReviewConfiguration.shadowVerification;
    const prepareShadowRuntime = () => {
        if (!shadowSettings || (!botAnalysisOnly && !requestedActiveAgentTasks.some(task => task === 'reviewer' || task === 'findings'))) return;
        const detection = execution.ai.getAgentConfiguration(execution.isPullRequest ? 'reviewer' : 'findings');
        const verifier = resolveBugbotShadowConfiguration(detection, shadowSettings);
        if (verifier.provider === detection.provider && verifier.modelProvider === detection.modelProvider) return;
        try {
            prepareGithubAgentRuntime({ findings: verifier, fixer: verifier }, ['findings']);
        } catch {
            logInfo('The shadow verifier runtime could not be prepared. The ordinary review can still complete.');
        }
    };
    const repositoryBinding = {
        owner: execution.owner,
        repository: execution.repo,
        token: execution.tokens.token,
    };
    const reviewMode = aiInputs.bugbotReviewConfiguration.publicationMode;
    const dispatcher = reviewMode === 'publish' ? await createGithubBugbotStatusCardDispatcher({
        ...repositoryBinding,
        repositoryId: github.context.payload.repository?.id,
        defaultBranch: github.context.payload.repository?.default_branch,
        evidenceToken: process.env.COPILOT_EVIDENCE_TOKEN?.trim() || token,
        event: github.context.eventName,
        policy: verificationAuthority?.policyDigest ?? 'default',
    }) : undefined;
    const evidence = createCopilotEvidenceCompositionRoot();
    const summary = createGithubActionSummaryCompositionRoot();
    // Comment reviews select the current PR revision during analysis. Their
    // earlier authenticated workflow capture remains a recovery identity, not
    // a pin for the live Check on the revision actually reviewed.
    const commentReview = ['issue_comment', 'pull_request_review_comment'].includes(eventInputs.eventName);
    // A reopened PR can be observed just after its target branch advances.
    // Select the base from the authenticated current PR, while keeping the
    // event head pinned to this workflow attempt.
    const reopenedReview = eventInputs.eventName === 'pull_request' && eventInputs.action === 'reopened';
    const reviewProgress = createGithubBugbotReviewProgress({
        ...repositoryBinding, pullNumber: Number(execution.pullRequest.number),
        expectedHead: commentReview ? undefined : execution.inputs?.pull_request?.head?.sha,
        expectedBase: commentReview || reopenedReview ? undefined : execution.inputs?.pull_request?.base?.sha,
        allowSelectedHead: commentReview,
        allowSelectedBase: commentReview || reopenedReview,
        policy: verificationAuthority?.policyDigest,
        ...(dispatcher ? { wakeStatusCard: dispatcher.wake } : {}),
    }, evidence, summary);
    if (botAnalysisOnly) {
        // Bypass the normal lifecycle/issue route entirely. The only permitted
        // side effect is Bugbot's PR analysis and its own bounded presentation.
        execution.issueNumber = execution.pullRequest.number;
        prepareGithubAgentRuntime(aiInputs.requestedAgentTasks, ['reviewer']);
        let botLanguageRuntimeAvailable = false;
        if (publicationLocaleNeedsDynamicCatalog(execution.locale.pullRequest)) {
            try {
                prepareGithubAgentRuntime(aiInputs.requestedAgentTasks, ['planner']);
                botLanguageRuntimeAvailable = true;
            } catch {
                logInfo('Bot-authored PR review translation is unavailable; using the bundled catalog fallback.');
            }
        }
        prepareShadowRuntime();
        const results = await createPullRequestUseCaseCompositionRoot({
            owner: execution.owner,
            repository: execution.repo,
            token,
            reviewCancellation: new NativeBugbotReviewCancellationAdapter(),
            ...(shadowSettings ? { shadow: { workspace: process.env.GITHUB_WORKSPACE } } : {}),
            ...(verificationAuthority ? { verificationAuthority } : {}),
            ...(reviewProgress ? { reviewProgress } : {}),
            ...(dispatcher ? { statusCard: dispatcher.terminal } : {}),
        }).reviewOnly(execution);
        const botCatalog = await resolveActionSummaryCatalog(
            execution.locale.pullRequest,
            execution.ai.getAgentConfiguration('planner'),
            new ResolveMessageCatalogUseCase(botLanguageRuntimeAvailable ? createLanguageQueryPort() : undefined),
        );
        const optionalReviewDiagnostic = await finishBotAuthoredPullRequestReview(execution, results, evidence,
            dispatcher?.pendingTerminal(), verificationAuthority, botCatalog);
        const shadowSummary = emitBugbotShadowSummary(results, verificationAuthority?.mode,
            execution.ai.getBugbotReviewConfiguration().publicationMode === 'dry-run');
        await core.summary.addRaw([botCatalog.message('summary.botAuthoredReview'),
            shadowSummary, optionalReviewDiagnostic].filter(Boolean).join('\n\n')).write();
        return;
    }
    logDebugInfo(
        `Execution built. Event will be resolved in mainRun. Single action: ${execution.singleAction.currentSingleAction ?? 'none'}, ` +
        `AI PR description mode: ${execution.ai.getPullRequestDescriptionMode()}, bugbot min severity: ${execution.ai.getBugbotMinSeverity()}.`,
    );

    const results = await mainRun(
        execution,
        projectBoard.command,
        new GitCliRepository(token),
        'github-workflow',
        createSynchronizeLifecycleStateUseCase(repositoryBinding),
        createSynchronizeAgentActivityUseCase(repositoryBinding),
        async (admittedExecution) => {
            await hydrateGithubActionExecutionProjects(admittedExecution, {
                getInput: getGithubActionInput,
                projectQuery: projectBoard.query,
                token,
            });
            if (admittedExecution.isIssue && admittedExecution.issueWorkflowRuntimeMode !== 'execute') return;
            if (memberOnlyAgentTaskAuthorizationRequired) {
                // Agent-task admission is intentionally membership-based. File-changing
                // commands enforce their separate repository-write authorization later.
                memberOnlyAgentTasksAuthorized = await createActorAuthorizationRepository()
                    .isActorAllowedToUseMemberOnlyAutomation(
                        eventInputs.repo.owner,
                        eventInputs.repo.repo,
                        eventInputs.actor,
                        token,
                    );
                if (memberOnlyAgentTasksAuthorized) {
                    admittedExecution.ai.enableAuthorizedAgentTasks(aiInputs.requestedAgentTasks);
                }
            }
            if (!memberOnlyAgentTasksAuthorized) {
                logInfo('Skipping agent runtime preparation because ai-members-only is enabled and the actor is not authorized.');
                return;
            }
            if (!singleAction.isCloseInactiveIssuesAction && requestedActiveAgentTasks.length > 0) {
                prepareGithubAgentRuntime(aiInputs.requestedAgentTasks, requestedActiveAgentTasks);
                prepareShadowRuntime();
                languageRuntimeAvailable = requestedActiveAgentTasks.includes('planner');
            }
        },
        undefined,
        verificationAuthority,
        reviewProgress,
        ...(dispatcher ? [dispatcher.terminal] as const : []),
    );
    const issueContentPort = createIssueContentCompositionRoot();
    const configurationHandler = new ConfigurationHandler(issueContentPort);
    await finishGithubAction(
        execution,
        results,
        bindIssueCommentPublication(issueContentPort, repositoryBinding),
        {
            update: (context) => configurationHandler.update({
                ...repositoryBinding,
                issueNumber: context.issueNumber,
            }, context),
        },
        evidence,
        summary,
        new ResolveMessageCatalogUseCase(
            languageRuntimeAvailable ? createLanguageQueryPort() : undefined,
        ),
        bindPublicationSourceQuery(
            new GithubPublicationSourceRepository(createBranchClient()),
            repositoryBinding,
            createNativeStatusReadPort(repositoryBinding),
        ),
        verificationAuthority,
        dispatcher?.pendingTerminal(),
    );
}

/**
 * Runs the action entrypoint without forcing a successful process exit.
 *
 * `@actions/core.setFailed` deliberately communicates failure through
 * `process.exitCode`. Calling `process.exit(0)` after a resolved workflow would
 * overwrite that signal (for example when Bugbot is configured to fail on
 * unresolved findings), so this boundary must let Node exit naturally.
 */
export async function runGitHubActionEntry(
    run: () => Promise<void> = runGitHubAction,
): Promise<void> {
    return runAtApplicationErrorBoundary(async () => {
        try {
            await run();
        } catch (cause: unknown) {
            const semanticError = toApplicationError(cause, 'unexpected',
                'GitHub Action failed before a classified result was available.');
            logError(semanticError);
            const message = earlyGithubActionErrorMessage();
            const writerGuard = process.env.COPILOT_BUGBOT_STATUS_CARD_WORKFLOW === 'write-v1'
                && semanticError instanceof BugbotStatusCardWriterError
                ? `\nStatus card guard: ${semanticError.publicReason}` : '';
            core.setFailed(renderApplicationErrorText(semanticError, message) + writerGuard);
            if (semanticError.code === 'unexpected'
                || semanticError.recovery?.id.startsWith('stored-configuration-')

                || semanticError.recovery?.id === 'issue-description-read-failed'
                || semanticError.recovery?.id === 'execution-setup-pending-link-invalid') {

                try {
                    await createGithubActionSummaryCompositionRoot().publish(renderApplicationErrorMarkdown(semanticError, message));
                } catch (summaryCause) {
                    logError(toApplicationError(summaryCause, 'provider.unavailable', 'Unable to publish the early failure summary.'));
                }
            }
        }
    });
}

function earlyGithubActionErrorMessage(): ApplicationErrorMessageReader {
    try {
        const locale = readGithubActionLocaleInputs(getGithubActionInput).repository;
        return resolveStaticApplicationErrorCatalog(locale).message;
    } catch {
        return resolveStaticApplicationErrorCatalog('en-US').message;
    }
}

// Only auto-run when executed as the action entry (not when imported by tests)
/* istanbul ignore next -- the bundled production entry is covered by the Action smoke path. */
if (typeof process.env.JEST_WORKER_ID === 'undefined' && process.env.COPILOT_ISSUE_ADMISSION_BOOTSTRAP !== '1') {
    void runGitHubActionEntry(() => runNativeVerificationEntry(runGitHubActionEntry));
}
