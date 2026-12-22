import { issueWorkflowDiagnostic } from '../../domain/issue_workflow_diagnostic';
import type { Execution } from "../../data/model/execution";
import { Result } from "../../data/model/result";
import { ApplicationError } from '../errors/application_error';
import { logInfo } from "../ports/logging_ports";
import { getTaskEmoji } from "../../utils/task_emoji";
import { ParamUseCase } from "./base/param_usecase";
import type { IssueWorkflowSteps } from "./issue_workflow_steps";
import { blockedDeployDispatchResult, runIssueWorkflow, type IssueWorkflowRouteContext } from "./issue_workflow";
import type { BoundActorAuthorizationPort } from '../ports/actor_authorization_ports';
import type { BoundIssueCommentQueryPort } from '../ports/issue_lifecycle_ports';
import { projectCheckPermissionsContext } from './steps/common/check_permissions_workflow';
import { projectUpdateTitleContext } from './steps/common/update_title_workflow';
import { projectIssueContentLinkContext } from './steps/common/project_content_link_workflow';
import {
  projectIssueWorkflowStepContexts,
  type AnswerIssueHelpContext,
} from './issue_workflow_context';
import {
  projectRecommendStepsContext,
  type RecommendStepsContext,
  type RecommendStepsOutcome,
} from './push_single_action_contexts';
import type { BranchConfigurationPatch } from './issue_workflow_context';
import { CONTRACT_CHANGE_LABEL, ISSUE_START_LABEL, SDD_REQUIRED_LABEL } from '../../domain/issue_start_policy';
import type { PreBranchSddGateUseCase } from './sdd/pre_branch_sdd_gate_use_case';

export class IssueUseCase implements ParamUseCase<Execution, Result[]> {
  taskId: string = "IssueUseCase";

  constructor(
    private readonly recommendStepsUseCase: ParamUseCase<RecommendStepsContext, RecommendStepsOutcome>,
    private readonly answerIssueHelpUseCase: ParamUseCase<AnswerIssueHelpContext, Result[]>,
    private readonly workflowSteps: IssueWorkflowSteps,
    private readonly issueCommentQueryPort: BoundIssueCommentQueryPort,
    private readonly actorAuthorizationPort?: BoundActorAuthorizationPort,
    private readonly preBranchSddGate?: PreBranchSddGateUseCase,
  ) {}

  async invoke(param: Execution): Promise<Result[]> {
    logInfo(`${getTaskEmoji(this.taskId)} Executing ${this.taskId}.`);
    if (param.inputs?.issue?.state === 'closed') {
      return [new Result({ id: this.taskId, success: true, executed: false,
        steps: ['The native issue is closed; open-issue branch and SDD preparation were skipped.'] })];
    }
    const admission = param.issueWorkflowAdmission;
    const unmanagedBranchMessage = !param.issue.issueManagedBranches
      ? param.preBranchSdd
        ? 'pre-branch-sdd requires issue-managed-branches; correct the Action configuration before starting work.'
        : admission?.status === 'eligible' && (admission.kind === 'release' || admission.kind === 'hotfix')
          ? `${admission.kind} issues require issue-managed-branches before work can start.`
          : undefined
      : undefined;
    if (unmanagedBranchMessage) {
      const result = new Result({
        id: this.taskId, success: false, executed: true, steps: [unmanagedBranchMessage],
        errors: [new ApplicationError('configuration.invalid', unmanagedBranchMessage)],
      });
      const blockedDeploy = blockedDeployDispatchResult(
        { issue: param.issue, deployLabel: param.labels.deploy, release: param.release, hotfix: param.hotfix, admission },
        this.workflowSteps.deployAdded.taskId,
        'branch-unmanaged',
      );
      return blockedDeploy ? [result, blockedDeploy] : [result];
    }
    if (param.isIssue && admission && admission.status !== 'eligible') {
      const admissionResult = buildIssueWorkflowAdmissionResult(this.taskId, admission);
      const blockedDeploy = blockedDeployDispatchResult(
        { issue: param.issue, deployLabel: param.labels.deploy, release: param.release, hotfix: param.hotfix, admission },
        this.workflowSteps.deployAdded.taskId,
        'admission',
      );
      return blockedDeploy ? [admissionResult, blockedDeploy] : [admissionResult];
    }
    const outcome = await runIssueWorkflow(projectIssueWorkflowRouteContext(param), this.taskId, {
      recommendStepsUseCase: this.recommendStepsUseCase,
      answerIssueHelpUseCase: this.answerIssueHelpUseCase,
      workflowSteps: this.workflowSteps,
      actorAuthorizationPort: this.actorAuthorizationPort,
      preBranchSddGate: this.preBranchSddGate,
      issueCommentQueryPort: this.issueCommentQueryPort,
      sharedContexts: {
        permissions: projectCheckPermissionsContext(param),
        title: projectUpdateTitleContext(param),
        projectLink: projectIssueContentLinkContext(param),
        steps: projectIssueWorkflowStepContexts(param),
      },
    });
    applyBranchConfigurationPatch(param, outcome.branchConfigurationPatch);
    if (outcome.recommendationStatePatch) {
      param.currentConfiguration.recommendationState = { ...outcome.recommendationStatePatch.recommendationState };
    }
    return [...outcome.results];
  }
}

function buildIssueWorkflowAdmissionResult(
  taskId: string,
  admission: NonNullable<Execution['issueWorkflowAdmission']>,
): Result {
  if (admission.status === 'unmanaged') {
    return new Result({
      id: taskId,
      success: true,
      executed: false,
      steps: ['⏭️ Issue is unmanaged: no recognized enabled issue workflow label was found.'],
    });
  }
  const message = admission.status === 'disabled'
    ? `Issue workflow "${admission.kind}" is disabled in the repository profile.`
    : admission.status === 'conflict'
      ? `Issue has conflicting workflow labels: ${admission.kinds.join(', ')}.`
      : admission.status === 'invalid'
        ? `The ${admission.kind} Issue Form is incomplete; ${admission.missingHeadings.length > 0
          ? `missing headings: ${admission.missingHeadings.join(', ')}`
          : `invalid fields: ${admission.invalidFields?.join(', ') ?? 'unknown'}`}.`
        : 'Issue workflow admission failed.';
  const diagnostic = issueWorkflowDiagnostic(admission);
  return new Result({
    id: taskId,
    success: false,
    executed: true,
    steps: [`🛑 ${message}`],
    errors: [new ApplicationError('configuration.invalid', message, diagnostic ? { recovery: { id: 'issue-workflow-admission-blocked', variables: diagnostic } } : {})],
  });
}

function projectIssueWorkflowRouteContext(param: Execution): IssueWorkflowRouteContext {
  const started = param.issueStartDecision.started;
  const preserveSddTitle = param.preBranchSdd && (param.issueWorkflowKind === 'feature'
    || param.labels.currentIssueLabels.some(label => [CONTRACT_CHANGE_LABEL, SDD_REQUIRED_LABEL.toLowerCase()].includes(label.toLowerCase())));
  const startEvent = param.issue.labeled && param.issue.labelAdded === ISSUE_START_LABEL;
  const recommendation = !started || (!startEvent && !param.issue.descriptionEdited && !param.issue.opened)
    ? undefined
    : param.labels.isRelease || param.labels.isHotfix
        ? undefined
        : param.labels.isQuestion || param.labels.isHelp
          ? 'answer-help' as const
          : 'recommend' as const;
  const recommendSteps = projectRecommendStepsContext(param);
  return Object.freeze({
    started,
    reopened: param.eventName === 'issues' && param.inputs?.action === 'reopened',
    sddRequired: param.issueStartDecision.sddRequired,
    preserveSddTitle,
    issueNumber: param.issue.number,
    branchName: param.currentConfiguration.workingBranch,
    sddContext: param.issueStartDecision.sddRequired ? {
      issueNumber: param.issue.number,
      issueTitle: param.issue.title,
      issueBody: param.issue.body,
      issueAuthor: param.issue.creator,
      issueUrl: param.issue.url,
      issueLocale: param.locale.issue,
      admittedKind: param.issueWorkflowKind ?? 'unknown',
      profileDigest: param.issueWorkflowProfileDigest,
      workingBranch: param.currentConfiguration.workingBranch,
      baseBranch: param.labels.isHotfix ? (param.hotfix.baseBranch ?? param.branches.main) : param.branches.development,
      tokenUser: param.tokenUser ?? '',
      agentConfiguration: recommendSteps.agentConfiguration,
    } : undefined,
    cleanIssueBranches: param.cleanIssueBranches,
    branchRequired: param.issueStartDecision.branchRequired,
    membersOnly: param.ai.getAiMembersOnly(),
    actor: param.actor,
    newIssue: param.eventName === 'issues' && param.inputs?.action === 'opened',
    onboardingEligible: !param.labels.isRelease && !param.labels.isHotfix,
    ...(param.tokenUser ? { tokenUser: param.tokenUser } : {}),
    ...(recommendation ? { recommendation } : {}),
    recommendSteps,
  });
}

function applyBranchConfigurationPatch(param: Execution, patch: BranchConfigurationPatch | undefined): void {
  if (!patch) return;
  if (patch.parentBranch !== undefined) param.currentConfiguration.parentBranch = patch.parentBranch;
  if (patch.workingBranch !== undefined) param.currentConfiguration.workingBranch = patch.workingBranch;
  if (patch.releaseBranch !== undefined) param.currentConfiguration.releaseBranch = patch.releaseBranch;
  if (patch.releaseOriginBranch !== undefined) param.currentConfiguration.releaseOriginBranch = patch.releaseOriginBranch;
  if (patch.releaseOriginSha !== undefined) param.currentConfiguration.releaseOriginSha = patch.releaseOriginSha;
  if (patch.hotfixBranch !== undefined) param.currentConfiguration.hotfixBranch = patch.hotfixBranch;
  if (patch.hotfixOriginSha !== undefined) param.currentConfiguration.hotfixOriginSha = patch.hotfixOriginSha;
}
