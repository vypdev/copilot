import type { SetupPlanPresenterPort } from '../application/ports/setup_terminal_ports';
import { SETUP_AGENT_TASKS, SETUP_FEATURE_DESCRIPTIONS } from '../application/policies/setup_configuration_policy';
import type { SetupPlan } from '../domain/setup';
import { color, doctorIcon, formatTask, renderBox } from './setup_prompt_rendering';
import { FIXED_APPROVAL_EXCLUSIONS } from '../domain/pull_request_approval_policy';
import { workflowPatStorageCopy } from './setup_workflow_pat_storage_copy';
import { renderSetupInstallationReview } from './setup_installation_review_presenter';

export class ConsoleSetupPlanPresenter implements SetupPlanPresenterPort {
  present(plan: SetupPlan): void {
    console.log(renderSetupPlan(plan));
  }
}

export function renderSetupPlan(plan: SetupPlan): string {
  const approval = plan.configuration.pullRequestApproval;
  const variables = new Map(plan.variables.map(variable => [variable.name, variable.value]));
  const enabledFeatures = Object.entries(plan.configuration.features)
    .filter(([, enabled]) => enabled)
    .map(([feature]) => `  ${color('✓', 32)} ${SETUP_FEATURE_DESCRIPTIONS[feature] ?? feature}`)
    .join('\n');
  const agents = SETUP_AGENT_TASKS
    .map((task) => `  ${formatTask(task)}: ${plan.configuration.agents[task].provider} / ${plan.configuration.agents[task].modelProvider}/${plan.configuration.agents[task].model}`)
    .join('\n');
  const content = [
    color('Capabilities', 36), enabledFeatures || '  (none)', '',
    color('Agent routing', 36), agents, '',
    ...(plan.installationReview ? [renderSetupInstallationReview(plan.installationReview), ''] : []),
    color('Pull-request approval', 36),
    `  Mode: ${approval.mode} (new setup; absent runtime policy stays off)`,
    `  Scope: ${approval.targetRoles.join(', ')} / ${approval.branchKinds.join(', ')}; linked issue ${approval.requireLinkedIssue ? 'required' : 'optional'}`,
    `  Protected paths: ${FIXED_APPROVAL_EXCLUSIONS.length} fixed trust-boundary patterns; ${approval.additionalExcludedPaths.length} extra`,
    `  Test producers: ${approval.testChecks.map(check => `${check.name} [App ${check.sourceAppId}, ${check.workflowName}]`).join('; ') || '(not selected)'}`,
    `  Producer/coverage enforcement: ${approval.producerAttested ? 'operator-attested' : 'not attested'}`,
    `  Coverage: ${approval.coverage.mode} / ${approval.coverage.checkName || '(not selected)'}`,
    ...(approval.coverage.mode === 'numeric' ? [`  Numeric reporter: ${approval.coverage.artifactWorkflowName || '(not selected)'}; threshold ${approval.coverage.minDiffPercent}%; ${approval.coverage.reporterAttested ? 'installed (operator-attested)' : 'not attested'}`] : []),
    `  Bugbot: ${plan.configuration.ai.bugbotSeverity} floor, telemetry ${plan.configuration.ai.bugbotTelemetry ? 'on' : 'off'}, dry-run ${plan.configuration.ai.bugbotDryRun ? 'on' : 'off'}`,
    `  Verification: ${variables.get('BUGBOT_VERIFICATION_MODE') ?? 'disabled'}; debug ${variables.get('DEBUG') ?? 'false'}; verifier B ${variables.get('BUGBOT_VERIFIER_PROVIDER')}/${variables.get('BUGBOT_VERIFIER_MODEL_PROVIDER')}/${variables.get('BUGBOT_VERIFIER_MODEL')}`,
    `  Verifier effort: ${variables.get('BUGBOT_VERIFIER_EFFORT') ?? '(not set; inherits only for matching backend)'}`,
    `  Observer: ${approval.mode === 'off' ? 'not installed' : 'copilot_pull_request_approval.yml (active only after default-branch installation)'}`,
    '  Runtime PAT: Secret PAT; bot identity and Pull requests write need verification.',
    `  Outcome: ${approval.mode === 'off' ? 'disabled' : approval.mode === 'recommend' ? 'recommendation only' : 'eligible PRs may be approved after default-branch installation and live evidence'}`,
    '  Native approval still requires readable stale-dismissal rules and a distinct runtime PAT bot.', '',
    color('Repository changes', 36),
    `  Production/development branches: ${plan.configuration.repository.mainBranch} / ${plan.configuration.repository.developmentBranch}`,
    `  Projects: ${plan.configuration.projects.ids || '(none)'}`,
    `  Files selected: ${plan.selectedFiles.length}`,
    `  Variables to write: ${plan.configuration.manageRepositoryVariables ? (plan.organizationReuse?.repositoryWrites.length ?? plan.variables.length) : 0}`,
    ...(plan.organizationReuse ? [`  Retained organization Variables: ${plan.organizationReuse.organizationVariables.length}; repository overrides: ${plan.organizationReuse.repositoryVariables.length}. Shared values and existing Secret values remain unchanged.`] : []),
    `  Secret options to validate/provision: ${plan.configuration.manageRepositorySecrets ? plan.credentialRequirements.length : 0}`,
    `  Variable storage: ${storageLabel(plan.configuration.storage.variables)}`,
    `  Secret storage: ${storageLabel(plan.configuration.storage.secrets)}`,
    '  Labels and issue types: always checked by Copilot setup',
    `  Initial tag: ${plan.configuration.createInitialTag ? 'v1.0.0 when no version tag exists' : 'not needed by selected issue workflows'}`, '',
    color('Temporary PAT write checks after approval', 33),
    ...(plan.permissionProbes?.length
      ? plan.permissionProbes.map(item => `  ${item.scope} ${item.permission}: create, read, remove a disposable resource`)
      : ['  (none)']),
    '  Issues checks create a visible Issue. If GitHub denies deletion, setup closes it, reports its number, and stops.',
    '  Actions, Issues, and Pull request checks may leave history or notifications after cleanup.', '',
    ...(plan.permissionProbes?.some(item => item.permission === 'Secrets')
      ? ['  GitHub Secret writes are upserts. A private random name and absence check reduce collision risk, but GitHub offers no atomic create-only guarantee; an unexpected update stops setup for inspection.', '']
      : []),
    ...(plan.presentationDefaults?.length ? [color('Advanced defaults retained in basic setup', 36),
      ...plan.presentationDefaults.map(item => `  ${item.group}: ${item.count} settings not asked; use :edit at plan confirmation to review or change.`), ''] : []),
    ...(plan.mergeQueueReadiness.length > 0 ? [
      color('Merge queue readiness', 36),
      ...plan.mergeQueueReadiness.map((check) => `  ${doctorIcon(check.status)} ${check.id}: ${check.summary}`),
      '',
    ] : []),
    ...(plan.approvalReadiness.length > 0 ? [
      color('Approval readiness', 36),
      ...plan.approvalReadiness.map((check) => `  ${doctorIcon(check.status)} ${check.id}: ${check.summary}`),
      '',
    ] : []),
    color('Strictly required Secrets', 33), `  ${plan.requiredSecrets.join(', ') || '(none)'}`,
    ...(plan.workflowPatStorage ? ['', color('Bot PAT storage', 33), workflowPatStorageCopy(plan.workflowPatStorage)] : []),
    ...(plan.warnings.length > 0 ? ['', color('Important notes', 33), ...plan.warnings.map((warning) => `  ⚠ ${warning}`)] : []),
  ].join('\n');
  return renderBox(content, 'Setup Plan', 32);
}

function storageLabel(policy: SetupPlan['configuration']['storage']['variables']): string {
  return `${policy.defaultScope} scope${policy.defaultScope === 'organization' ? ` (${policy.organizationVisibility})` : ''}`;
}
