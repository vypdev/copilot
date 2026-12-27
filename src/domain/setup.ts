import type { AgentProvider, AgentTask } from './agent';
import type { PullRequestDescriptionMode } from './pull_request_description';
import type { BugbotReviewEffort } from './bugbot/review_configuration';
import type { MergeQueueCheckAttestation } from './merge_queue_readiness';
import type {
    HotfixActiveReleasePolicy,
    OrchestrationCommentMode,
    OrchestrationPresentationMode,
    ReconciliationBackmergeMode,
    ReconciliationCleanupMode,
    ReconciliationIssueCompletionMode,
    ReconciliationPullRequestMode,
    ReconciliationStrategy,
} from './deployment_configuration';
import type { IssueWorkflowFieldMappings, IssueWorkflowKind } from './issue_workflow_profile';
import type { PullRequestApprovalPolicy } from './pull_request_approval_policy';
import type { SetupRunnerConfiguration, SetupInstallationReview } from './setup_runner';

export type SetupFeature =
    | 'issues'
    | 'pullRequests'
    | 'commits'
    | 'issueComments'
    | 'pullRequestComments'
    | 'release'
    | 'hotfix'
    | 'agentProvisioning'
    | 'credentialHealth'
    | 'inactiveIssueClosure'
    | 'issueTemplates'
    | 'pullRequestTemplate';

export interface SetupFeatures {
    [feature: string]: boolean;
}

export interface SetupAgentRoleConfiguration {
    provider: AgentProvider;
    modelProvider: string;
    model: string;
    effort?: string;
    executable?: string;
}

export type SetupAgentConfiguration = Record<AgentTask, SetupAgentRoleConfiguration>;

export interface SetupRepositoryConfiguration {
    mainBranch: string;
    developmentBranch: string;
    featureTree: string;
    bugfixTree: string;
    hotfixTree: string;
    releaseTree: string;
    docsTree: string;
    choreTree: string;
    issueManagedBranches: boolean;
    preBranchSdd: boolean;
    /** Advanced opt-in; absent legacy configuration remains disabled. */
    verificationSetup?: boolean;
    reopenIssueOnPush: boolean;
    desiredAssigneesCount: number;
    desiredReviewersCount: number;
    inactivityThresholdHours: number;
    repositoryLocale: string;
    issueLocale: string;
    pullRequestLocale: string;
    commitPrefixTransforms: string;
    releaseReconciliationStrategy: ReconciliationStrategy;
    hotfixReconciliationStrategy: ReconciliationStrategy;
    reconciliationPullRequestMode: ReconciliationPullRequestMode;
    mergeQueueCheckAttestations: readonly MergeQueueCheckAttestation[];
    reconciliationBackmergeMode: ReconciliationBackmergeMode;
    hotfixActiveReleasePolicy: HotfixActiveReleasePolicy;
    reconciliationTree: string;
    reconciliationCleanup: ReconciliationCleanupMode;
    reconciliationIssueCompletion: ReconciliationIssueCompletionMode;
    orchestrationPresentationMode: OrchestrationPresentationMode;
    orchestrationDiagrams: boolean;
    orchestrationCommentMode: OrchestrationCommentMode;
}

export interface SetupAiConfiguration {
    /** Action-wide diagnostic logging; defaults off independently of Bugbot. */
    actionDebug?: boolean;
    pullRequestDescriptionMode: PullRequestDescriptionMode;
    ignoreFiles: string;
    membersOnly: boolean;
    includeReasoning: boolean;
    bugbotSeverity: 'info' | 'low' | 'medium' | 'high';
    bugbotCommentLimit: number;
    bugbotFixVerifyCommands: string;
    bugbotDryRun: boolean;
    /** Setup never offers trusted enforcement; absent legacy values remain disabled. */
    bugbotVerificationMode?: 'disabled' | 'shadow';
    /** Empty values inherit the setup agent profile before concrete Variables are emitted. */
    bugbotVerifierProvider?: string;
    bugbotVerifierModelProvider?: string;
    bugbotVerifierModel?: string;
    bugbotVerifierEffort?: string;
    bugbotEffort: BugbotReviewEffort;
    bugbotReviewDrafts: boolean;
    bugbotTraceRules: boolean;
    bugbotSuggestedChanges: boolean;
    bugbotTelemetry: boolean;
    bugbotFailOnUnresolved: boolean;
    /** Newline-separated organization-level rules supplied by repository variables. */
    bugbotOrganizationRules: string;
    provisioningMode: 'auto' | 'always' | 'disabled';
}

export interface SetupProjectConfiguration {
    ids: string;
    issueCreatedColumn: string;
    pullRequestCreatedColumn: string;
    issueInProgressColumn: string;
    pullRequestInProgressColumn: string;
}

export interface SetupConfiguration {
    /** Absent legacy configuration retains installed routing. */
    runners?: SetupRunnerConfiguration;
    features: SetupFeatures;
    agents: SetupAgentConfiguration;
    repository: SetupRepositoryConfiguration;
    ai: SetupAiConfiguration;
    pullRequestApproval: PullRequestApprovalPolicy;
    projects: SetupProjectConfiguration;
    /** Derived from the enabled release/hotfix issue workflows, never prompted. */
    createInitialTag: boolean;
    manageRepositoryVariables: boolean;
    /** Whether setup should provision repository secrets after validating them. */
    manageRepositorySecrets: boolean;
    /** Extra non-secret action inputs accepted by config files for advanced use cases. */
    actionInputs: Record<string, string>;
    /** Independent storage policies for non-sensitive variables and secrets. */
    storage: SetupStorageConfiguration;
    /** Issue Forms/workflows that the action is allowed to process. */
    issueWorkflows: {
        enabled: readonly IssueWorkflowKind[];
        fieldMappings?: IssueWorkflowFieldMappings;
    };
    /** Generated repository guidance for human and agent collaborators. */
    repositoryAgentGuidance: {
        enabled: boolean;
        agentsPointer: 'prompt' | 'create-if-missing' | 'disabled';
    };
}

export type SetupResourceScope = 'repository' | 'organization';
export type SetupOrganizationVisibility = 'all' | 'private' | 'selected';

export interface SetupResourceStoragePolicy {
    defaultScope: SetupResourceScope;
    organizationVisibility: SetupOrganizationVisibility;
    /** Keep an already-effective resource instead of creating a shadowing override. */
    preserveExisting: boolean;
    /** Per-resource exceptions for mixed repository/organization configurations. */
    overrides: Record<string, SetupResourceScope>;
}

export interface SetupResourceTarget {
    scope: SetupResourceScope;
    organizationVisibility: SetupOrganizationVisibility;
    repositoryId?: number;
}

/** Storage facts only; the previous or replacement PAT value is never included. */
export interface SetupWorkflowPatStorageNotice {
    readonly operation?: 'retain';
    readonly scope: SetupResourceScope;
    readonly destination: string;
    readonly replacesExisting: boolean;
}

export interface SetupStorageConfiguration {
    secrets: SetupResourceStoragePolicy;
    variables: SetupResourceStoragePolicy;
}

export type SetupCredentialKind = 'workflowPat' | 'apiKey';
export type SetupCredentialStatus = 'valid' | 'invalid' | 'missing' | 'unverifiable' | 'not_required';

/** A credential requirement is metadata only; never put a secret value in this object. */
export interface SetupCredentialRequirement {
    name: string;
    kind: SetupCredentialKind;
    description: string;
    provider?: string;
    model?: string;
    /** Credential groups are satisfied when any member is available. */
    alternativeGroups?: readonly string[];
    /** Groups that may instead be satisfied by authentication already present on the target runner. */
    runnerAuthenticationGroups?: readonly string[];
    /** Custom providers cannot always be checked through a public endpoint. */
    validation?: 'metadata' | 'unverifiable';
}

export interface SetupCredentialCheck {
    name: string;
    status: SetupCredentialStatus;
    message: string;
    account?: string;
    sourceScope?: SetupResourceScope;
    /** Adapter-constructed link to exact trusted workflow evidence; never an arbitrary provider URL. */
    verificationRunUrl?: string;
}

export interface SetupCredentialValue {
    name: string;
    value: string;
}

export type SetupCredentialDecision = 'keep' | 'replace' | 'skip';

export interface SetupCredentialCollection {
    workflowPat?: SetupCredentialValue;
    apiKeys: SetupCredentialValue[];
    /** Metadata-only bindings kept by an explicitly selected reuse journey. */
    retainedSecrets?: readonly { readonly name: string; readonly scope: SetupResourceScope; readonly status: SetupCredentialStatus }[];
}

export type SetupOwnerType = 'User' | 'Organization' | 'Unknown';
export type SetupRepositoryVisibility = 'public' | 'private' | 'internal' | 'unknown';
export type SetupCredentialHealthWorkflowState = 'installed' | 'missing' | 'unavailable' | 'unknown';

export interface SetupRemoteConfiguration {
    ownerType: SetupOwnerType;
    /** Read from authenticated GitHub metadata, not inferred from local branch names. */
    defaultBranch?: string;
    repositoryId?: number;
    repositoryVisibility: SetupRepositoryVisibility;
    repositorySecrets: readonly string[];
    /** Metadata-only rotation fingerprints; absent legacy snapshots do not establish freshness. */
    repositorySecretRevisions?: readonly { readonly name: string; readonly updatedAt: string }[];
    repositorySecretsAccess: 'available' | 'unavailable' | 'unknown';
    organizationSecrets: readonly string[];
    organizationSecretRevisions?: readonly { readonly name: string; readonly updatedAt: string }[];
    /** Organization namespace PAT metadata, including a Secret not yet shared with this repository. */
    organizationWorkflowPat?: 'present' | 'absent' | 'unavailable';
    repositoryVariables: readonly SetupVariable[];
    repositoryVariablesAccess: 'available' | 'unavailable' | 'unknown';
    organizationVariables: readonly SetupVariable[];
    organizationAccess: 'available' | 'unavailable' | 'not_applicable' | 'unknown';
    organizationSecretsAccess: 'available' | 'unavailable' | 'not_applicable' | 'unknown';
    organizationVariablesAccess: 'available' | 'unavailable' | 'not_applicable' | 'unknown';
    /** Optional for additive compatibility with callers that supply legacy remote snapshots. */
    credentialHealthWorkflow?: SetupCredentialHealthWorkflowState;
}

export interface SetupWorkflowComparison {
    file: string;
    destination: string;
    status: 'missing' | 'unchanged' | 'changed' | 'unmanaged';
}

export type DoctorCheckStatus = 'pass' | 'warn' | 'fail' | 'skipped';
export interface DoctorCheck {
    /** Stable machine-readable identity; presentation labels are derived separately. */
    id: string;
    status: DoctorCheckStatus;
    summary: string;
    action?: string;
    evidence: Readonly<Record<string, string | number | boolean>>;
    blockedBy: readonly string[];
}

export interface DoctorReport {
    checks: readonly DoctorCheck[];
    healthy: boolean;
    totals: Readonly<Record<DoctorCheckStatus, number>>;
}

export interface SetupVariable {
    name: string;
    value: string;
}

export interface SetupPlan {
    installationReview?: SetupInstallationReview;
    deliveryMode?: 'local' | 'pull-request';
    organizationReuse?: {
        readonly imported: number;
        readonly needsReview: number;
        readonly organizationVariables: readonly string[];
        readonly repositoryVariables: readonly string[];
        readonly repositoryWrites: readonly string[];
    };
    workflowPatStorage?: SetupWorkflowPatStorageNotice;
    /** Informational only: advanced defaults not asked in basic presentation. */
    presentationDefaults?: readonly { group: string; count: number }[];
    /** Temporary PAT write probes disclosed before final approval. */
    permissionProbes?: readonly { scope: 'repository' | 'organization'; permission: string }[];
    configuration: SetupConfiguration;
    workflowFiles: string[];
    issueTemplateFiles: string[];
    selectedFiles: string[];
    variables: SetupVariable[];
    requiredSecrets: string[];
    credentialRequirements: SetupCredentialRequirement[];
    mergeQueueReadiness: DoctorCheck[];
    approvalReadiness: DoctorCheck[];
    warnings: string[];
}

/** Structured, value-free receipt for the local setup workflow. */
export interface SetupOperationEffect {
    readonly id: 'files' | 'secrets' | 'labels' | 'issue-types' | 'variables' | 'initial-tag';
    readonly state: 'completed' | 'skipped' | 'needs-inspection' | 'not-started' | 'in-progress';
    readonly scope: 'local' | 'repository' | 'organization' | 'mixed';
}

/** Value-free failures crossing the Variable provisioning boundary. */
export interface SetupVariableWriteFailure {
    name: string;
    scope: SetupResourceScope;
    phase: 'create' | 'update' | 'repository-access';
    reason: 'authorization' | 'invalid-input' | 'conflict' | 'rate-limited' | 'unavailable';
}

export interface SetupVariablesWriteResult {
    created: number;
    updated: number;
    errors: string[];
    failures?: readonly SetupVariableWriteFailure[];
    /** Messages not represented by failures. If absent, consumers retain all errors. */
    unclassifiedErrors?: readonly string[];
}
