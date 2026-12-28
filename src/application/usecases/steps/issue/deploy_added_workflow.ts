import { Result } from "../../../../data/model/result";
import type { BoundBranchWorkflowPort } from "../../../ports/branch_workflow_ports";
import { injectJsonAsMarkdownBlock } from "../../../../utils/content_utils";
import type { ParamUseCase } from "../../base/param_usecase";
import { resolveDeployWorkflowPlan } from "../../../policies/deploy_workflow_policy";
import { workflowDispatchFailure } from '../../../errors/workflow_dispatch_failure';
import { toApplicationError } from '../../../errors/application_error';
import type { DeployAddedContext, MoveIssueToInProgressContext } from '../../issue_workflow_context';

export async function runDeployAddedWorkflow(
  param: DeployAddedContext,
  taskId: string,
  branchWorkflowPort: BoundBranchWorkflowPort,
  moveIssueToInProgressUseCase: ParamUseCase<MoveIssueToInProgressContext, Result[]>,
): Promise<Result[]> {
  const plan = resolveDeployWorkflowPlan(param);
  if (!plan) return [new Result({ id: taskId, success: true, executed: false })];

  const parameters = {
    version: plan.version,
    title: plan.title,
    changelog: plan.changelog,
    issue: `${plan.issue}`,
  };
  try {
    await branchWorkflowPort.executeWorkflow(
      plan.branch,
      plan.workflow,
      parameters,
    );
  } catch (error) {
    const semanticError = workflowDispatchFailure(error);
    return [
      new Result({
        id: taskId,
        success: false,
        executed: true,
        steps: [`${plan.kind} workflow ${plan.workflow} on ${plan.branch} was not confirmed as dispatched. Inspect the workflow run list before retrying the same issue; a dispatch response may have been lost.`],
        errors: [semanticError],
      }),
    ];
  }
  const branchUrl = `${param.repositoryWebUrl}/tree/${encodeURIComponent(plan.branch)}`;
  const dispatchResult = new Result({
    id: taskId,
    success: true,
    executed: true,
    steps: [
      `Requested ${plan.kind} workflow [**${plan.workflow}**](${param.repositoryWebUrl}/actions/workflows/${encodeURIComponent(plan.workflow)}) on [**${plan.branch}**](${branchUrl}). Inspect the workflow run before treating preparation as complete.\n\n${injectJsonAsMarkdownBlock("Workflow Parameters", parameters)}`,
    ],
  });
  try {
    const boardResults = await moveIssueToInProgressUseCase.invoke(param.moveToInProgress);
    return [dispatchResult, ...boardResults];
  } catch (error) {
    return [dispatchResult, new Result({
      id: 'MoveIssueToInProgressUseCase',
      success: false,
      executed: true,
      steps: ['The workflow was requested, but the project board update was not confirmed. Inspect the issue project state before retrying the board update.'],
      errors: [toApplicationError(error, 'workflow.failed', 'Project board update failed after workflow dispatch.')],
    })];
  }
}
