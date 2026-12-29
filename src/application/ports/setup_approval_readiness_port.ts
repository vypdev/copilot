import type { SetupConfiguration } from '../../domain/setup';

export interface ApprovalReadinessFacts {
    readonly defaultBranchWorkflow: 'matching' | 'missing' | 'drift' | 'unavailable';
    readonly rules: readonly { role: 'development' | 'main'; branch: string; readable: boolean;
        dismissesStaleReviews: boolean; approvalCheckCycle: boolean; reviewCheckRequired: boolean;
        reviewCheckPinnedToActions: boolean; guardedWorkflowRequired: boolean;
        guardedWorkflowPinnedToTrustedSource: boolean; staleApprovalRulePresent: boolean;
        strictUpToDate: boolean;
        rosterSnapshot: 'matching' | 'missing' | 'invalid' | 'mismatch' | 'unavailable' | 'not-applicable' }[];
    readonly missingWorkflowNames: readonly string[];
}

/** Read-only remote facts; no mutation capability is injected into doctor. */
export interface SetupApprovalReadinessPort {
    inspect(owner: string, repository: string, setupToken: string, configuration: Readonly<SetupConfiguration>,
        expectedHumanIds?: ReadonlySet<number>): Promise<ApprovalReadinessFacts>;
}
