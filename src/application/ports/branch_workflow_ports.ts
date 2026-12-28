/** Values accepted by GitHub's workflow_dispatch input contract. */
export type WorkflowDispatchInputs = Readonly<Record<string, string | boolean>>;

export interface BranchWorkflowPort {
    executeWorkflow(owner: string, repository: string, branch: string, workflow: string, inputs: WorkflowDispatchInputs, token: string): Promise<void>;
}

/** Repository-credential-bound workflow dispatch authority. */
export interface BoundBranchWorkflowPort {
    executeWorkflow(branch: string, workflow: string, inputs: WorkflowDispatchInputs): Promise<void>;
}
