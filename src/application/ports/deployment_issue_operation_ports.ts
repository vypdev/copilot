import type { DeploymentStateLoadOutcome } from '../../domain/deployment_state_fence';

/** Reads the current operation from a native issue in the credential-bound repository. */
export interface BoundDeploymentIssueOperationQueryPort {
    readOperation(issueNumber: number): Promise<DeploymentStateLoadOutcome>;
}
