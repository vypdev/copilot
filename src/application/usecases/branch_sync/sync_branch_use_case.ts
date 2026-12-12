import { BranchSyncPublicationFailure, isBranchSyncPublicationDiagnostic } from '../../../domain/branch_sync_publication';
import { Result } from "../../../data/model/result";
import { admittedBranchSyncValidationCode } from '../../../domain/branch_sync_validation';
import type { BranchSyncCommandOptions } from "../../../domain/branch_sync_command";
import { getBranchSyncConflictsPrompt } from "../../../prompts/branch_sync_conflicts";
import type { FixerQueryPort } from "../../ports/agent_fixer_ports";
import type { BoundAuthenticatedUserPort } from "../../ports/authenticated_user_ports";
import type {
  BoundBranchDependencyQueryPort,
  BranchMergePreparation,
  BranchSyncTarget,
  BoundBranchSyncWorkspacePort,
} from "../../ports/branch_sync_ports";
import type { BugbotGitMutationPort } from '../../ports/bugbot_git_ports';
import type { BranchSyncContext } from '../push_single_action_contexts';
import { logError, logInfo } from "../../ports/logging_ports";
import { MAX_VERIFY_COMMANDS, limitVerifyCommands } from "../steps/commit/bugbot/verify_command_policy";
import { runVerifyCommands } from "../steps/commit/bugbot/verify_command_runner";
import type { ParamUseCase } from "../base/param_usecase";
import {
  BRANCH_SYNC_TASK_ID,
  branchSyncConflictEligibilityFailure,
  type BranchSyncConflictFailure,
  completedBranchSyncResult,
  failedBranchSyncResult,
  failedBranchSyncPublicationResult,
  unavailableBranchSyncResult,
} from "./branch_sync_execution_policy";
import { ApplicationError, type ApplicationErrorRecovery } from '../../errors/application_error';
import type { VerificationFailure } from '../../../domain/verification_failure';
import { BranchSyncCatalogFailure, isBranchSyncCatalogDiagnostic } from '../../../domain/branch_sync_catalog_diagnostic';

export interface SyncBranchRequest {
  readonly context: BranchSyncContext;
  readonly options: BranchSyncCommandOptions;
}

/** Performs a race-safe parent-to-child merge and invokes the fixer only for eligible conflicts. */
export class SyncBranchUseCase implements ParamUseCase<SyncBranchRequest, Result[]> {
  readonly taskId = BRANCH_SYNC_TASK_ID;

  constructor(
    private readonly dependencies: BoundBranchDependencyQueryPort,
    private readonly workspace: BoundBranchSyncWorkspacePort,
    private readonly fixer: FixerQueryPort,
    private readonly authenticatedUser: BoundAuthenticatedUserPort,
    private readonly git: Pick<BugbotGitMutationPort, 'execute'>,
  ) {}

  async invoke(request: SyncBranchRequest): Promise<Result[]> {
    const { context, options } = request;
    try {
      const target = await this.dependencies.resolveTarget(context.conversationNumber);
      if (!target) return [unavailableBranchSyncResult("No linked working branch with an identifiable parent was found for this issue or pull request.")];

      const parentBranch = options.parentOverride ?? target.parentBranch;
      if (parentBranch === target.workingBranch) {
        return [unavailableBranchSyncResult("The parent and working branch must be different.")];
      }
      return await this.synchronize(context, options, target, parentBranch);
    } catch (cause) {
      const catalogFailure = cause instanceof BranchSyncCatalogFailure && isBranchSyncCatalogDiagnostic(cause.diagnostic)
        ? cause.diagnostic : undefined;
      const aborted = await this.safeAbort();
      logError("Branch synchronization failed.");
      if (catalogFailure) {
        return [failedBranchSyncResult('Branch synchronization stopped for catalog review; no commit or push was attempted.', undefined, {
          id: 'branch-sync-catalog-incompatible', variables: { ...catalogFailure, abort: aborted ? 'completed' : 'unverified' },
        })];
      }
      return [failedBranchSyncResult("Branch synchronization completion could not be verified. Inspect the current remote state before retrying.", cause)];
    }
  }

  private async synchronize(
    context: BranchSyncContext,
    options: BranchSyncCommandOptions,
    target: BranchSyncTarget,
    parentBranch: string,
  ): Promise<Result[]> {
    const preparation = await this.workspace.prepare(parentBranch, target.workingBranch);
    if (preparation.kind === "aligned") {
      return [this.completed(preparation, parentBranch, target, "already-aligned", 0)];
    }
    if (options.dryRun) {
      await this.workspace.abort();
      const outcome = preparation.kind === "clean" ? "dry-run-clean" : "dry-run-conflicted";
      return [this.completed(preparation, parentBranch, target, outcome, 0)];
    }

    const conflictResolution = await this.resolveConflicts(context, preparation, parentBranch, target, options.useAgent);
    if (conflictResolution.failure) return [await this.abortFailure(conflictResolution.failure.reason, conflictResolution.failure.recovery)];

    const verification = await this.verifyPreparedMerge(context, preparation);
    if (verification.failure) {
      if (verification.diagnostic) {
        const restored = await this.safeAbort();
        const childSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(preparation.childSha) ? preparation.childSha : 'unavailable';
        return [failedBranchSyncResult(verification.safeError ?? 'Branch synchronization verification failed; no synchronization commit or push was attempted.', undefined, {
          id: 'branch-sync-verification-failed', variables: { ...verification.diagnostic, childSha, restoration: restored ? 'restored' : 'unverified' },
        })];
      }
      return [await this.abortFailure(verification.failure, verification.recovery)];
    }

    const author = await this.authenticatedUser.getUserDetails();
    const remoteValidation = await this.workspace.assertRemoteHeadsUnchanged(
      parentBranch,
      preparation.parentSha,
      target.workingBranch,
      preparation.childSha,
    );
    if (!remoteValidation.valid) {
      return [await this.abortFailure(remoteValidation.reason ?? "A branch changed while synchronization was running; retry from the latest heads.", validationRecovery(remoteValidation.code))];
    }

    let commitSha: string;
    try {
      commitSha = await this.workspace.commitAndPush(target.workingBranch,
        `Merge ${parentBranch} into ${target.workingBranch}`, author);
    } catch (cause) {
      if (cause instanceof BranchSyncPublicationFailure && isBranchSyncPublicationDiagnostic(cause.diagnostic)) {
        if (cause.diagnostic.originalSha !== preparation.childSha) {
          throw new ApplicationError('provider.contract-invalid', 'Publication facts do not match the prepared branch head.');
        }
        if (cause.diagnostic.remoteState === 'published') {
          return [this.completed(preparation, parentBranch, target, 'merged-verified-remotely',
            verification.commandCount, cause.diagnostic.candidateSha)];
        }
        return [failedBranchSyncPublicationResult(cause.diagnostic)];
      }
      throw cause;
    }
    const outcome = conflictResolution.agentUsed ? "merged-with-agent" : "merged-cleanly";
    return [this.completed(preparation, parentBranch, target, outcome, verification.commandCount, commitSha)];
  }

  private async resolveConflicts(
    context: BranchSyncContext,
    preparation: BranchMergePreparation,
    parentBranch: string,
    target: BranchSyncTarget,
    useAgent: boolean,
  ): Promise<{ readonly agentUsed: boolean; readonly failure?: BranchSyncConflictFailure }> {
    if (preparation.kind !== "conflicted") return { agentUsed: false };
    const failure = branchSyncConflictEligibilityFailure(preparation, useAgent, context.agentConfiguration);
    if (failure) return { agentUsed: false, failure };

    const configuredBuild = limitVerifyCommands([...context.verifyCommands])
      .some(command => command.trim() === 'pnpm run build');
    logInfo(`Invoking the fixer agent for ${preparation.conflictPaths.length} merge conflict(s).`);
    const response = await this.fixer.fix({
      configuration: context.agentConfiguration,
      prompt: getBranchSyncConflictsPrompt({
        owner: context.repository.owner,
        repo: context.repository.name,
        parentBranch,
        workingBranch: target.workingBranch,
        conflictPaths: preparation.conflictPaths.map((path) => `- ${path}`).join("\n"),
      }, configuredBuild),
    });
    if (!response?.text?.trim()) {
      return { agentUsed: false, failure: { reason: "The conflict-resolution agent returned no usable response." } };
    }
    const validation = configuredBuild
      ? await this.workspace.validatePreparedMerge(preparation.conflictPaths, true)
      : await this.workspace.validatePreparedMerge(preparation.conflictPaths);
    if (!validation.valid && isBranchSyncCatalogDiagnostic(validation.catalogDiagnostic)) throw new BranchSyncCatalogFailure(validation.catalogDiagnostic);
    return validation.valid
      ? { agentUsed: true }
      : { agentUsed: false, failure: {
        reason: validation.reason ?? "The agent resolution did not pass workspace safety validation.",
        recovery: validationRecovery(validation.code),
      } };
  }

  private async verifyPreparedMerge(
    context: BranchSyncContext,
    preparation: BranchMergePreparation,
  ): Promise<{ readonly commandCount: number; readonly failure?: string; readonly diagnostic?: VerificationFailure; readonly safeError?: string; readonly recovery?: ApplicationErrorRecovery }> {
    const commands = limitVerifyCommands([...context.verifyCommands]);
    if (commands.length === MAX_VERIFY_COMMANDS) logInfo(`Branch sync verification is capped at ${MAX_VERIFY_COMMANDS} commands.`);
    const verification = await runVerifyCommands(
      commands,
      (program, args) => this.git.execute(program, args, { untrusted: true, verifyRuntimePrerequisites: true }),
    );
    if (!verification.success) {
      return {
        commandCount: commands.length,
        failure: verification.error ?? `Verification failed: ${verification.failedCommand ?? "unknown command"}.`,
        diagnostic: verification.failure,
        safeError: verification.safeError,
      };
    }
    const conflictPaths = preparation.kind === "conflicted" ? preparation.conflictPaths : [];
    const validation = await this.workspace.validatePreparedMerge(conflictPaths);
    if (!validation.valid && isBranchSyncCatalogDiagnostic(validation.catalogDiagnostic)) throw new BranchSyncCatalogFailure(validation.catalogDiagnostic);
    return validation.valid
      ? { commandCount: commands.length }
      : { commandCount: commands.length, failure: validation.reason ?? "Verification commands changed the prepared merge unexpectedly.", recovery: validationRecovery(validation.code) };
  }

  private completed(
    preparation: BranchMergePreparation,
    parentBranch: string,
    target: BranchSyncTarget,
    outcome: Parameters<typeof completedBranchSyncResult>[0]["outcome"],
    verificationCount: number,
    commitSha?: string,
  ): Result {
    return completedBranchSyncResult({
      preparation,
      parentBranch,
      workingBranch: target.workingBranch,
      outcome,
      verificationCount,
      commitSha,
    });
  }

  private async abortFailure(reason: string, recovery?: ApplicationErrorRecovery): Promise<Result> {
    await this.safeAbort();
    if (recovery?.id === 'branch-sync-resolution-invalid') {
      logInfo(`Branch synchronization validation rejected: ${recovery.variables.validationCode}.`);
    }
    return failedBranchSyncResult(reason, undefined, recovery);
  }

  private async safeAbort(): Promise<boolean> {
    try {
      await this.workspace.abort();
      return true;
    } catch {
      logError("Unable to abort the in-progress branch merge cleanly.");
      return false;
    }
  }
}

function validationRecovery(code: unknown): ApplicationErrorRecovery {
  return { id: 'branch-sync-resolution-invalid', variables: { validationCode: admittedBranchSyncValidationCode(code), command: '/copilot sync-branch' } };
}
