import { type BugbotFreshnessDiagnostic } from '../../domain/bugbot/review_freshness_failure';
import { type BugbotPartitionQueryDiagnostic } from '../../domain/bugbot/response_failure';
import { type ProgressBatchDiagnostic } from '../../domain/progress_batch_diagnostic';
import { type BranchSyncPublicationDiagnostic } from '../../domain/branch_sync_publication';
import { type BugbotReviewBlockFacts } from '../../domain/bugbot/framed_review';
import { type ProgressScopeCapacityFacts } from '../../domain/progress_response_diagnostic';
import { type ProgressCompletionDiagnostic } from '../../domain/progress_completion_diagnostic';
import { type ProgressInventoryDiagnostic } from '../../domain/progress_inventory_diagnostic';
import { type ProgressCapacityDiagnostic } from '../../domain/progress_capacity_diagnostic';
import { type ProgressResponseDiagnosticFacts } from '../../domain/progress_response_diagnostic';
import { type ProgressPartitionLengthDiagnostic, type ProgressPartitionByteDiagnostic } from '../../domain/progress_partition_length_failure';
import { type ProgressAssessmentLengthDiagnostic } from '../../domain/progress_assessment_length_failure';
import { type ProgressBinaryEvidenceFacts } from '../../domain/progress_binary_evidence_diagnostic';
import { type IssueWorkflowDiagnosticFacts } from '../../domain/issue_workflow_diagnostic';
import { type ChangeSizeReconciliationFacts } from '../../domain/change_size_reconciliation';
import { type IssueAssignmentDiagnostic } from '../../domain/issue_assignment_diagnostic';
import { type CopilotCommandValidationReason } from '../../domain/copilot_command_validation';
import type { CopilotCommandName } from '../../domain/copilot_command';
import { type ClosedIssueReconciliationFacts } from '../../domain/closed_issue_reconciliation';
import { type ApprovalEvidenceDiagnostic } from '../../domain/approval_evidence_diagnostic';
import { type IssueDescriptionReadDiagnostic } from '../../domain/issue_description_read_diagnostic';
import { type BugbotExactHeadReadDiagnostic } from '../../domain/bugbot/exact_head_read_diagnostic';
import { type BranchComparisonReadDiagnostic } from '../../domain/branch_comparison_read_diagnostic';
import { type BranchSyncValidationCode } from '../../domain/branch_sync_validation';
import { type BranchSyncVerificationFailure } from '../../domain/verification_failure';
import { type BranchSyncCatalogDiagnostic } from '../../domain/branch_sync_catalog_diagnostic';
import { type SddSourceContextDiagnostic } from '../../domain/agent_source_snapshot';
import { type SddDraftMinimumDiagnostic } from '../../domain/sdd_validation_diagnostic';
export type ApplicationErrorKind = 'configuration' | 'authorization' | 'provider' | 'agent' | 'validation' | 'workflow' | 'unknown';
export type ApplicationErrorCode = 'configuration.invalid' | 'configuration.unsupported' | 'authorization.denied' | 'authorization.credential-invalid' | 'provider.not-found' | 'provider.conflict' | 'provider.rate-limited' | 'provider.unavailable' | 'provider.contract-invalid' | 'agent.policy-rejected' | 'agent.failed' | 'locale.output-invalid' | 'locale.translation-failed' | 'validation.invalid-input' | 'validation.evidence-too-large' | 'validation.evidence-unavailable' | 'workflow.invalid-event' | 'workflow.stale' | 'workflow.cancelled' | 'workflow.failed' | 'workflow.guarded-review-gate-blocked' | 'workflow.actionable-findings' | 'workflow.review-incomplete' | 'workflow.deployment-presentation-failed' | 'workflow.presentation-pending' | 'workflow.review-presentation-failed' | 'workflow.status-card-publication-failed' | 'workflow.status-card-receipt-unavailable' | 'workflow.status-card-verification-receipt-stale' | 'workflow.status-card-observation-unavailable' | 'workflow.status-card-source-unverified' | 'workflow.status-card-writer-queued' | 'timeout' | 'unexpected';
export declare const APPLICATION_ERROR_RECOVERY_IDS: readonly ["comment-command-length", "comment-command-name-missing", "comment-command-name-unknown", "comment-command-argument-count", "comment-command-arguments-unexpected", "comment-command-arguments-missing", "comment-command-finding-quoting", "comment-command-review-format", "comment-command-review-effort", "comment-command-review-boolean", "comment-command-review-option", "comment-command-sync-option", "comment-command-sync-parent", "pull-request-link-restored", "pull-request-link-base-retained", "pull-request-link-reference-retained", "pull-request-link-base-and-reference-retained", "managed-branch-enrichment-failed", "inactivity-explanation-failed", "bugbot-review-blocks-pending", "branch-sync-agent-disabled", "branch-sync-fixer-unavailable", "branch-sync-sensitive-paths", "branch-sync-conflict-limit", "branch-sync-resolution-invalid", "branch-sync-verification-failed", "branch-sync-catalog-incompatible", "branch-sync-workflow-write-required", "branch-sync-publication-failed", "sdd-draft-size-exceeded", "sdd-draft-response-too-short", "sdd-catalog-unsupported-profile", "sdd-catalog-format-invalid", "sdd-catalog-missing-trusted-source", "sdd-source-context-unavailable", "sdd-draft-format-invalid", "sdd-draft-case-identity-invalid", "sdd-draft-case-budget-invalid", "sdd-draft-requirement-mapping-invalid", "sdd-draft-repository-path-invalid", "deployment-publication-context-missing", "native-candidate-preparation-unverified", "deploy-dispatch-admission-blocked", "deploy-dispatch-issue-not-started", "deploy-dispatch-branch-preparation-blocked", "deploy-dispatch-sdd-gate-unready", "deploy-dispatch-sdd-unpublished", "deploy-dispatch-branch-unmanaged", "deploy-dispatch-link-unverified", "workspace-changes-rejected", "closed-issue-reconciliation-failed", "approval-evidence-read-failed", "guarded-review-human-required", "issue-description-read-failed", "bugbot-exact-head-read-failed", "branch-comparison-read-failed", "execution-setup-pending-link-invalid", "execution-setup-unclassified", "change-size-reconciliation-failed", "issue-assignment-failed", "issue-assignment-count-invalid", "issue-workflow-admission-blocked", "progress-binary-evidence-unavailable", "progress-inventory-incomplete", "progress-evidence-capacity-exceeded", "bugbot-review-incomplete", "progress-result-contract-invalid", "progress-partition-length-invalid", "progress-partition-bytes-invalid", "progress-assessment-length-invalid", "bugbot-partition-query-exhausted", "bugbot-freshness-before-publication", "bugbot-freshness-after-publication", "progress-assessment-capacity-exceeded", "progress-scope-clause-limit", "progress-sdd-seed-unverified", "progress-batch-retained", "progress-completion-recovery-exhausted", "stored-configuration-schema-missing", "stored-configuration-schema-unsupported", "stored-configuration-invalid"];
export type ApplicationErrorRecoveryId = typeof APPLICATION_ERROR_RECOVERY_IDS[number];
interface ApplicationErrorRecoveryVariables extends Readonly<Record<CopilotCommandValidationReason, Readonly<{
    command: CopilotCommandName;
}>>> {
    readonly 'stored-configuration-schema-missing': Readonly<{
        issueNumber: number;
        expectedVersion: number;
    }>;
    readonly 'stored-configuration-schema-unsupported': Readonly<{
        issueNumber: number;
        expectedVersion: number;
        actualVersion: number;
    }>;
    readonly 'stored-configuration-invalid': Readonly<{
        issueNumber: number;
        expectedVersion: number;
    }>;
    readonly 'closed-issue-reconciliation-failed': ClosedIssueReconciliationFacts;
    readonly 'approval-evidence-read-failed': ApprovalEvidenceDiagnostic;
    readonly 'guarded-review-human-required': Readonly<Record<string, never>>;
    readonly 'issue-description-read-failed': IssueDescriptionReadDiagnostic;
    readonly 'bugbot-exact-head-read-failed': BugbotExactHeadReadDiagnostic;
    readonly 'branch-comparison-read-failed': BranchComparisonReadDiagnostic;
    readonly 'execution-setup-pending-link-invalid': Readonly<Record<string, never>>;
    readonly 'execution-setup-unclassified': Readonly<Record<string, never>>;
    readonly 'change-size-reconciliation-failed': ChangeSizeReconciliationFacts;
    readonly 'issue-assignment-failed': IssueAssignmentDiagnostic;
    readonly 'issue-assignment-count-invalid': Readonly<Record<string, never>>;
    readonly 'issue-workflow-admission-blocked': IssueWorkflowDiagnosticFacts;
    readonly 'progress-binary-evidence-unavailable': ProgressBinaryEvidenceFacts;
    readonly 'progress-inventory-incomplete': ProgressInventoryDiagnostic;
    readonly 'progress-evidence-capacity-exceeded': ProgressCapacityDiagnostic;
    readonly 'bugbot-review-incomplete': BugbotReviewBlockFacts;
    readonly 'progress-result-contract-invalid': ProgressResponseDiagnosticFacts;
    readonly 'progress-partition-length-invalid': ProgressPartitionLengthDiagnostic;
    readonly 'progress-partition-bytes-invalid': ProgressPartitionByteDiagnostic;
    readonly 'progress-assessment-length-invalid': ProgressAssessmentLengthDiagnostic;
    readonly 'bugbot-partition-query-exhausted': BugbotPartitionQueryDiagnostic;
    readonly 'bugbot-freshness-before-publication': BugbotFreshnessDiagnostic;
    readonly 'bugbot-freshness-after-publication': BugbotFreshnessDiagnostic;
    readonly 'progress-assessment-capacity-exceeded': ProgressResponseDiagnosticFacts;
    readonly 'progress-sdd-seed-unverified': Readonly<Record<string, never>>;
    readonly 'progress-batch-retained': ProgressBatchDiagnostic;
    readonly 'progress-scope-clause-limit': ProgressScopeCapacityFacts;
    readonly 'progress-completion-recovery-exhausted': ProgressCompletionDiagnostic;
    readonly 'pull-request-link-restored': Readonly<Record<string, never>>;
    readonly 'pull-request-link-base-retained': Readonly<Record<string, never>>;
    readonly 'pull-request-link-reference-retained': Readonly<Record<string, never>>;
    readonly 'pull-request-link-base-and-reference-retained': Readonly<Record<string, never>>;
    readonly 'managed-branch-enrichment-failed': Readonly<{
        branchName: string;
    }>;
    readonly 'inactivity-explanation-failed': Readonly<{
        issueNumber: number;
    }>;
    readonly 'bugbot-review-blocks-pending': Readonly<{
        pendingCount: number;
    }>;
    readonly 'branch-sync-agent-disabled': Readonly<{
        command: '/copilot sync-branch';
    }>;
    readonly 'branch-sync-fixer-unavailable': Readonly<{
        command: '/copilot sync-branch';
    }>;
    readonly 'branch-sync-sensitive-paths': Readonly<{
        command: '/copilot sync-branch';
        conflictCount: number;
        sensitiveCount: number;
    }>;
    readonly 'branch-sync-conflict-limit': Readonly<{
        command: '/copilot sync-branch';
        conflictCount: number;
        limit: 20;
    }>;
    readonly 'branch-sync-resolution-invalid': Readonly<{
        validationCode: BranchSyncValidationCode;
        command: '/copilot sync-branch';
    }>;
    readonly 'branch-sync-verification-failed': BranchSyncVerificationFailure;
    readonly 'branch-sync-catalog-incompatible': BranchSyncCatalogDiagnostic & Readonly<{
        abort: 'completed' | 'unverified';
    }>;
    readonly 'branch-sync-workflow-write-required': BranchSyncPublicationDiagnostic;
    readonly 'branch-sync-publication-failed': BranchSyncPublicationDiagnostic;
    readonly 'sdd-draft-size-exceeded': Readonly<Record<string, never>>;
    readonly 'sdd-draft-response-too-short': SddDraftMinimumDiagnostic;
    readonly 'sdd-catalog-unsupported-profile': Readonly<Record<string, never>>;
    readonly 'sdd-catalog-format-invalid': Readonly<Record<string, never>>;
    readonly 'sdd-catalog-missing-trusted-source': Readonly<Record<string, never>>;
    readonly 'sdd-source-context-unavailable': SddSourceContextDiagnostic;
    readonly 'sdd-draft-format-invalid': Readonly<Record<string, never>>;
    readonly 'sdd-draft-case-identity-invalid': Readonly<Record<string, never>>;
    readonly 'sdd-draft-case-budget-invalid': Readonly<Record<string, never>>;
    readonly 'sdd-draft-requirement-mapping-invalid': Readonly<Record<string, never>>;
    readonly 'sdd-draft-repository-path-invalid': Readonly<Record<string, never>>;
    readonly 'deployment-publication-context-missing': Readonly<Record<string, never>>;
    readonly 'native-candidate-preparation-unverified': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-admission-blocked': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-issue-not-started': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-branch-preparation-blocked': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-sdd-gate-unready': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-sdd-unpublished': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-branch-unmanaged': Readonly<Record<string, never>>;
    readonly 'deploy-dispatch-link-unverified': Readonly<Record<string, never>>;
    readonly 'workspace-changes-rejected': Readonly<Record<string, never>>;
}
export type ApplicationErrorRecovery = {
    readonly [Id in ApplicationErrorRecoveryId]: Readonly<{
        id: Id;
        variables: ApplicationErrorRecoveryVariables[Id];
    }>;
}[ApplicationErrorRecoveryId];
interface ApplicationErrorMetadata {
    readonly kind: ApplicationErrorKind;
    readonly retryable: boolean;
    readonly impact: string;
    readonly action: string;
    readonly retainedState: string;
}
export declare const APPLICATION_ERROR_METADATA: Readonly<Record<ApplicationErrorCode, ApplicationErrorMetadata>>;
export interface SemanticApplicationErrorOptions {
    readonly retryable?: boolean;
    readonly recovery?: ApplicationErrorRecovery;
    readonly correlationId: string;
    readonly cause?: unknown;
}
export interface ApplicationErrorPublicRecord {
    readonly name: 'ApplicationError';
    readonly message: string;
    readonly code: ApplicationErrorCode;
    readonly kind: ApplicationErrorKind;
    readonly retryable: boolean;
    readonly impact: string;
    readonly action: string;
    readonly retainedState: string;
    readonly correlationId: string;
    readonly recovery?: ApplicationErrorRecovery;
}
export declare function isApplicationErrorCorrelationId(value: string): boolean;
/** Semantic error contract whose public fields are safe to serialize and present. */
export declare class ApplicationError extends Error {
    #private;
    readonly name: 'ApplicationError';
    readonly code: ApplicationErrorCode;
    readonly kind: ApplicationErrorKind;
    readonly retryable: boolean;
    readonly impact: string;
    readonly action: string;
    readonly retainedState: string;
    readonly correlationId: string;
    readonly recovery?: ApplicationErrorRecovery;
    constructor(code: ApplicationErrorCode, message: string, options: SemanticApplicationErrorOptions);
    toJSON(): ApplicationErrorPublicRecord;
}
export {};
