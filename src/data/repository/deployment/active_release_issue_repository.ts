import { ApplicationError } from '../../../application/errors/application_error';
import type { BoundActiveReleaseIssueQueryPort } from '../../../application/ports/deployment_orchestration_ports';
import type { ActiveReleaseIssue } from '../../../application/policies/deployment_plan_policy';
import type { BoundIssueDescriptionQueryPort } from '../../../application/ports/issue_description_ports';
import type { BoundIssueInactivityQueryPort } from '../../../application/ports/issue_inactivity_ports';
import { Config, requireCurrentConfigurationPayload } from '../../model/config';
import { readConfigurationBlock } from '../../../domain/configuration_markers';
import { BRANCH_READY_LABEL } from '../../../domain/issue_start_policy';
import { projectDeploymentIssueCompletion } from '../../../domain/deployment_issue_completion';

/** GitHub's open-issue state is the lifecycle authority; preserved refs are not. */
export class ActiveReleaseIssueRepository implements BoundActiveReleaseIssueQueryPort {
  constructor(
    private readonly issues: BoundIssueInactivityQueryPort,
    private readonly descriptions: BoundIssueDescriptionQueryPort,
  ) {}

  async listOpenReleaseIssues(releaseLabel: string): Promise<readonly ActiveReleaseIssue[]> {
    const issues = await this.issues.listOpenIssuesByLabel(releaseLabel);
    const current: ActiveReleaseIssue[] = [];
    for (const issue of issues) {
      if (issue.isPullRequest || !hasLabel(issue.labels, releaseLabel)) continue;
      const branchReady = hasLabel(issue.labels, BRANCH_READY_LABEL);
      const description = await this.descriptions.getDescription(issue.number);
      const block = readConfigurationBlock(description);
      if (block.kind === 'absent') {
        if (branchReady) throw invalidReleaseIssue(issue.number);
        continue; // An issue not yet admitted has no branch.
      }
      if (block.kind === 'invalid') throw invalidReleaseIssue(issue.number);
      let config: Config;
      try {
        config = new Config(requireCurrentConfigurationPayload(JSON.parse(block.content)));
      } catch {
        throw invalidReleaseIssue(issue.number);
      }
      if (config.branchType !== 'release') throw invalidReleaseIssue(issue.number);
      const operation = config.deploymentOrchestration;
      if (operation && (operation.kind !== 'release' || !config.releaseBranch
        || operation.sourceBranch !== config.releaseBranch)) throw invalidReleaseIssue(issue.number);
      if (!config.releaseBranch) {
        if (branchReady) throw invalidReleaseIssue(issue.number);
        continue; // Admission has not published a branch yet.
      }
      if (projectDeploymentIssueCompletion(operation) === 'complete') continue;
      // The label is a readiness projection, not branch ownership evidence. A
      // missing projection with a stored binding is ambiguous, so do not route
      // a published hotfix to either target until the issue is reconciled.
      if (!branchReady) throw invalidReleaseIssue(issue.number);
      current.push({ issueNumber: issue.number, branch: config.releaseBranch });
    }
    return current;
  }
}

function hasLabel(labels: readonly string[], expected: string): boolean {
  const normalized = expected.trim().toLowerCase();
  return labels.some(label => label.trim().toLowerCase() === normalized);
}

function invalidReleaseIssue(issueNumber: number): ApplicationError {
  return new ApplicationError('configuration.invalid',
    `Open release issue #${issueNumber} has an invalid, conflicting, or unready branch binding. Review its stored configuration and branch readiness before hotfix reconciliation.`);
}
