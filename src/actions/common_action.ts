import type { BugbotVerificationAuthority } from '../domain/bugbot/verification_receipt';
import { issueWorkflowDiagnostic } from '../domain/issue_workflow_diagnostic';
import type { IssueWorkflowAdmission } from '../domain/issue_workflow_profile';
import { Execution } from '../data/model/execution';
import { Result } from '../data/model/result';
import { ProjectBoardCommandPort } from '../application/ports/project_board_command_ports';
import type { LatestTagQueryPort } from '../application/ports/branch_tag_ports';
import { clearAccumulatedLogs, logDebugInfo, logInfo } from '../utils/logger';
import { resolveMainRunRoute } from './main_run_route';
import { createSetupExecutionUseCase } from '../infrastructure/composition/execution_setup_composition_root';
import { applySetupExecutionResult, projectSetupExecutionContext } from './setup_execution_boundary';
import {
    createMainRunRouteCompositionRoot,
    createClosedIssueRetirementUseCase,
    type MainRunCompositionSurface,
} from '../infrastructure/composition/main_run_route_composition_root';
import { requireRepositoryCoordinates } from './repository_context';
import { configureApplicationLogger, setGlobalLoggerDebug } from '../application/ports/logging_ports';
import { createLoggerAdapter } from '../infrastructure/logging/logger_adapter';
import type { SynchronizeLifecycleStateUseCase } from '../application/usecases/actions/synchronize_lifecycle_state_use_case';
import {
    projectLifecycleSynchronizationContext,
    type LifecycleSynchronizationOutcome,
} from '../application/usecases/actions/lifecycle_synchronization_context';
import type { SynchronizeAgentActivityUseCase } from '../application/usecases/actions/synchronize_agent_activity_use_case';
import { shouldTrackAgentActivity, type AgentActivityRoute } from '../application/policies/agent_activity_policy';
import {
    projectAgentActivityContext,
    type AgentActivityOutcome,
} from '../application/usecases/push_single_action_contexts';
import {
    logWelcomeMessage,
    runMainRoute,
    runNoIssueExecution,
    runTokenExecution,
    waitForPreviousWorkflowRuns,
} from './main_run_lifecycle';
import { decideIssueWorkflowRuntime } from '../domain/issue_workflow_runtime_policy';
import { ApplicationError, toApplicationError } from '../application/errors/application_error';
import { ISSUE_START_LABEL } from '../domain/issue_start_policy';
import { blockedDeployDispatchResult } from '../application/usecases/issue_workflow';

export type PrepareExecutionRuntime = (execution: Execution) => Promise<void> | void;

export async function mainRun(
    execution: Execution,
    projectBoardCommandPort: ProjectBoardCommandPort,
    latestTagQueryPort: LatestTagQueryPort,
    compositionSurface: MainRunCompositionSurface,
    lifecycleStateUseCase?: SynchronizeLifecycleStateUseCase,
    agentActivityUseCase?: SynchronizeAgentActivityUseCase,
    prepareRuntime?: PrepareExecutionRuntime,
    setupProgress?: (effect: import('../domain/setup').SetupOperationEffect) => void,
    verificationAuthority?: BugbotVerificationAuthority,
    reviewProgress?: import('../application/ports/bugbot_review_progress_ports').BugbotReviewProgressPort,
    statusCard?: import('../application/ports/bugbot_reconciliation_ports').BugbotStatusCardTerminalPort,
): Promise<Result[]> {
    configureApplicationLogger(createLoggerAdapter());
    setGlobalLoggerDebug(execution.debug, execution.inputs === undefined);
    const repository = requireRepositoryCoordinates({
        owner: execution.owner,
        repo: execution.repo,
    });

    logInfo('GitHub Action: starting main run.');
    logDebugInfo(`Event: ${execution.eventName}, actor: ${execution.actor}, repo: ${repository.owner}/${repository.repo}, debug: ${execution.debug}`);

    if (process.env.GITHUB_ACTIONS === 'true' && !execution.singleAction.isPublishIssueCommentAction) {
        // Verify native resource/lane coordination or retain the predecessor
        // fence before setup. Failure notifications must remain runnable.
        await waitForPreviousWorkflowRuns(execution.tokens.token, repository, {
            isSingleAction: execution.isSingleAction,
            pullRequestNumber: execution.inputs?.pull_request?.number,
            issueNumber: execution.inputs?.issue?.number,
        });
    }

    const setupExecution = createSetupExecutionUseCase(latestTagQueryPort, {
        owner: repository.owner,
        repository: repository.repo,
        token: execution.tokens.token,
    });
    try {
        applySetupExecutionResult(execution, await setupExecution.invoke(projectSetupExecutionContext(execution)));
    } catch (cause: unknown) {
        throw toApplicationError(cause, 'unexpected',
            'Execution setup failed before the requested action could run. The cause was not classified.', {
                recovery: { id: 'execution-setup-unclassified', variables: {} },
            });
    }
    clearAccumulatedLogs();

    logDebugInfo(`Setup done. Issue number: ${execution.issueNumber}, isSingleAction: ${execution.isSingleAction}, isIssue: ${execution.isIssue}, isPullRequest: ${execution.isPullRequest}, isPush: ${execution.isPush}`);

    if (!execution.isSingleAction && execution.isIssue && execution.eventName === 'issues'
        && execution.inputs?.issue?.state === 'closed') {
        // Later edits and label callbacks must not restart closed work or retry
        // lifecycle cleanup. Only the native close action reconciles closed work.
        if (execution.inputs.action !== 'closed') return [];
        return createClosedIssueRetirementUseCase({ owner: repository.owner, repository: repository.repo, token: execution.tokens.token })
            .invoke({ issueNumber: execution.issueNumber, locale: execution.locale.issue, trustedBotLogin: execution.tokenUser,
                completionLabels: Object.freeze({ lifecycle: Object.freeze({ ...execution.labels.lifecycle }),
                    protectedLabels: Object.freeze([...execution.labels.completionProtectedLabels]) }) });
    }

    const runtimeDecision = decideIssueWorkflowRuntime({
        admission: execution.currentIssueWorkflowAdmission,
        unlinkedPullRequest: execution.isPullRequest && execution.issueNumber < 1,
        route: issueWorkflowRoute(execution),
        explicit: isExplicitIssueWorkflowIntent(execution),
        singleAction: execution.singleAction.currentSingleAction,
        hasManagedState: hasManagedIssueWorkflowState(execution),
        hasDurableOperation: execution.previousConfiguration?.deploymentOrchestration !== undefined,
    });
    if (runtimeDecision.mode === 'noop' || runtimeDecision.mode === 'block') {
        const blockedDeploy = execution.isIssue && execution.eventName === 'issues'
            ? blockedDeployDispatchResult({
                issue: execution.issue,
                deployLabel: execution.labels.deploy,
                release: execution.release,
                hotfix: execution.hotfix,
                admission: execution.currentIssueWorkflowAdmission,
            }, 'DeployAddedUseCase', 'admission')
            : undefined;
        execution.issueWorkflowRuntimeMode = blockedDeploy ? 'block' : runtimeDecision.mode;
        const admissionResult = issueWorkflowAdmissionResult(execution.issueWorkflowRuntimeMode,
            runtimeDecision.message, execution.currentIssueWorkflowAdmission);
        return blockedDeploy ? [admissionResult, blockedDeploy] : [admissionResult];
    }
    execution.issueWorkflowRuntimeMode = runtimeDecision.mode;
    await prepareRuntime?.(execution);

    const routeHandlers = reviewProgress || statusCard
        ? createMainRunRouteCompositionRoot(projectBoardCommandPort, compositionSurface, setupProgress, verificationAuthority, reviewProgress,
            ...(statusCard ? [statusCard] as const : []))
        : createMainRunRouteCompositionRoot(projectBoardCommandPort, compositionSurface, setupProgress,
            ...(verificationAuthority ? [verificationAuthority] as const : []));
    
    if (execution.runnedByToken) {
        return runTrackedRoute(execution, 'single-action', () => runTokenExecution(execution, routeHandlers), undefined, agentActivityUseCase);
    }

    if (execution.issueNumber === -1 && !execution.isPullRequest) {
        return runTrackedRoute(execution, 'single-action', () => runNoIssueExecution(execution, routeHandlers), undefined, agentActivityUseCase);
    }

    logWelcomeMessage(execution);
    const route = resolveMainRunRoute({
        isSingleAction: execution.isSingleAction,
        isIssue: execution.isIssue,
        isIssueComment: execution.issue.isIssueComment,
        isPullRequest: execution.isPullRequest,
        isPullRequestReviewComment: execution.pullRequest.isPullRequestReviewComment,
        isPush: execution.isPush,
    });
    if (route === 'unhandled') return runMainRoute(execution, route, routeHandlers);
    return runTrackedRoute(
        execution,
        route,
        () => runMainRoute(execution, route, routeHandlers),
        lifecycleStateUseCase,
        agentActivityUseCase,
    );
}

function issueWorkflowRoute(execution: Execution): 'issue' | 'pull-request' | 'push' | 'single-action' | 'other' {
    if (execution.isSingleAction) return 'single-action';
    if (execution.isPullRequest) return 'pull-request';
    if (execution.isPush) return 'push';
    if (execution.isIssue) return 'issue';
    return 'other';
}

function isExplicitIssueWorkflowIntent(execution: Execution): boolean {
    if (execution.isSingleAction && execution.issueNumber > 0) return true;
    if (execution.issue.isIssueComment) return true;
    if (!execution.issue.labeled) return false;
    return [ISSUE_START_LABEL, execution.labels.deploy]
        .includes(execution.issue.labelAdded);
}

function hasManagedIssueWorkflowState(execution: Execution): boolean {
    const previous = execution.previousConfiguration;
    return previous !== undefined && [
        previous.issueWorkflowKind,
        previous.branchType,
        previous.parentBranch,
        previous.workingBranch,
        previous.releaseBranch,
        previous.hotfixBranch,
    ].some(value => typeof value === 'string' && value.length > 0);
}

function issueWorkflowAdmissionResult(mode: 'noop' | 'block', message = 'Issue workflow admission stopped this run.', admission?: IssueWorkflowAdmission): Result {
    if (mode === 'noop') {
        return new Result({
            id: 'IssueWorkflowAdmission',
            success: true,
            executed: false,
            steps: [`⏭️ ${message}`],
        });
    }
    const diagnostic = issueWorkflowDiagnostic(admission);
    return new Result({
        id: 'IssueWorkflowAdmission',
        success: false,
        executed: false,
        steps: [`🛑 ${message}`],
        errors: [new ApplicationError('configuration.invalid', message, diagnostic ? { recovery: { id: 'issue-workflow-admission-blocked', variables: diagnostic } } : {})],
    });
}

async function runTrackedRoute(
    execution: Execution,
    route: AgentActivityRoute,
    run: () => Promise<Result[]>,
    lifecycleStateUseCase: SynchronizeLifecycleStateUseCase | undefined,
    agentActivityUseCase: SynchronizeAgentActivityUseCase | undefined,
): Promise<Result[]> {
    const trackActivity = agentActivityUseCase !== undefined && shouldTrackAgentActivity(execution, route);
    if (trackActivity) applyAgentActivityOutcome(execution, await agentActivityUseCase.start(projectAgentActivityContext(execution)));

    try {
        const results = await run();
        if (!lifecycleStateUseCase) return results;
        const lifecycleOutcome = await lifecycleStateUseCase.invoke({
            context: projectLifecycleSynchronizationContext(execution),
            results,
        });
        applyLifecycleSynchronizationOutcome(execution, lifecycleOutcome);
        return [...results, ...lifecycleOutcome.results];
    } finally {
        if (trackActivity) applyAgentActivityOutcome(execution, await agentActivityUseCase.finish(projectAgentActivityContext(execution)));
    }
}

function applyLifecycleSynchronizationOutcome(
    execution: Execution,
    outcome: LifecycleSynchronizationOutcome,
): void {
    const patch = outcome.labelPatch;
    if (!patch) return;
    if (patch.target.kind === 'pull-request') {
        execution.labels.currentPullRequestLabels = [...patch.labels];
    } else {
        execution.labels.currentIssueLabels = [...patch.labels];
    }
}

function applyAgentActivityOutcome(execution: Execution, outcome: AgentActivityOutcome): void {
    if (!outcome?.target || !outcome.labels) return;
    if (outcome.target.kind === 'pull-request') {
        execution.labels.currentPullRequestLabels = [...outcome.labels];
    } else {
        execution.labels.currentIssueLabels = [...outcome.labels];
    }
}
