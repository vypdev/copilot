import { Result } from "../../../../data/model/result";
import { ApplicationError } from "../../../errors/application_error";
import { DEFAULT_DEPLOYMENT_CONFIGURATION } from "../../../../domain/deployment_configuration";
import type { DeploymentOperationSnapshot, DeploymentPhase } from "../../../../domain/deployment_operation";
import type { Execution } from "../../../../data/model/execution";
import { DeploymentOrchestrationUseCase } from "../deployment_orchestration_use_case";
import { DEFAULT_COPILOT_LIFECYCLE_LABELS } from "../../../../domain/copilot_lifecycle";
import type { TargetMergeCapabilities } from "../../../policies/deployment_plan_policy";
import {
  decideDeploymentStateSave,
  readDeploymentOperationState,
} from "../../../../domain/deployment_state_fence";
import { ResolveMessageCatalogUseCase } from "../../../usecases/localization/resolve_message_catalog_use_case";
import { SingleAction } from "../../../../data/model/single_action";
import { PullRequest } from "../../../../data/model/pull_request";
import { ACTIONS } from "../../../../data/model/action_types";
import { DeploymentMergeEffectError } from "../../../errors/deployment_merge_effect_error";
import { projectDeploymentOrchestrationContext } from "../../push_single_action_contexts";
import { DeploymentOrchestrationRuntime } from "../../../services/deployment_orchestration_runtime";
import { DeploymentStateBoundary } from "../../../services/deployment_state_boundary";

const sourceSha = "a".repeat(40);
const originSha = "b".repeat(40);
const productionSha = "c".repeat(40);
let durableState: DeploymentOperationSnapshot | undefined;

const capabilities = (overrides: Partial<TargetMergeCapabilities> = {}): TargetMergeCapabilities => ({
  autoMergeAllowed: true,
  mergeQueueRequired: false,
  immediatelyMergeable: false,
  requiresStrictStatusChecks: false,
  mergeQueueProducers: [],
  mergeQueueObservationProblems: [],
  ...overrides,
});

const operation = (phase: DeploymentPhase, overrides: Partial<DeploymentOperationSnapshot> = {}): DeploymentOperationSnapshot => ({
  stateVersion: 1,
  revision: 1,
  operationId: "operation-12345678",
  locale: { repository: "en-US", issue: "en-US", pullRequest: "en-US" },
  kind: "release",
  version: "3.4.0",
  title: "Release",
  changelog: "Changes",
  phase,
  strategy: "production-lineage",
  prMode: "auto",
  selectedPrMode: "auto-merge",
  backmergeMode: "auto",
  hotfixActiveReleasePolicy: "prefer-release",
  cleanup: "all",
  issueCompletion: "close",
  presentationMode: "guided",
  diagrams: true,
  commentMode: "update",
  sourceBranch: "release/3.4.0",
  sourceSha,
  originBranch: "develop",
  originSha,
  productionBranch: "master",
  developmentBranch: "develop",
  reconciliationTree: "sync",
  promotionPullRequest: 40,
  productionSha: phase === "preparing" || phase === "promotion_pr_pending" ? undefined : productionSha,
  tag: "v3.4.0",
  publicationWorkflow: "release_workflow.yml",
  publicationVerified: ["published", "reconciliation_pending", "completed"].includes(phase),
  publicationReceipt: ["published", "reconciliation_pending", "completed"].includes(phase)
    ? {
        tag: "v3.4.0",
        productionSha,
        operationId: "operation-12345678",
        releaseUrl: "https://github.com/owner/repo/releases/tag/v3.4.0",
      }
    : undefined,
  reconciliationTargets: [],
  lastFailure: null,
  ...overrides,
});

const pr = (overrides: Record<string, unknown> = {}) => ({
  number: 40,
  nodeId: "PR_node",
  body: '<!-- copilot-deployment operation-id="operation-12345678" phase="promotion" issue="355" -->',
  headBranch: "release/3.4.0",
  headSha: sourceSha,
  baseBranch: "master",
  state: "open" as const,
  merged: false,
  autoMergeEnabled: false,
  mergeCommitSha: undefined,
  repositoryFullName: "owner/repo",
  ...overrides,
});

function execution(action: "prepare" | "continue" | "published" | "failed", current?: DeploymentOperationSnapshot): Execution {
  durableState = current;
  return {
    owner: "owner",
    repo: "repo",
    tokens: { token: "pat" },
    branches: { defaultBranch: "master", development: "develop", releaseTree: "release", hotfixTree: "hotfix" },
    workflows: { release: "release_workflow.yml", hotfix: "hotfix_workflow.yml" },
    locale: {
      repository: "en-US",
      issue: "en-US",
      pullRequest: "en-US",
    },
    labels: {
      isRelease: true,
      isHotfix: false,
      deploy: "deploy",
      deployed: "deployed",
      lifecycle: DEFAULT_COPILOT_LIFECYCLE_LABELS,
      currentIssueLabels: ["release", "deploy"],
    },
    deployment: { ...DEFAULT_DEPLOYMENT_CONFIGURATION },
    singleAction: {
      issue: 355,
      version: "3.4.0",
      title: "Release",
      changelog: "Changes",
      operationId: "operation-12345678",
      message: "Publication failed; inspect https://github.com/owner/repo/actions/runs/1",
      isPrepareDeploymentAction: action === "prepare",
      isContinueDeploymentAction: action === "continue",
      isPublishedDeploymentAction: action === "published",
      isFailedDeploymentAction: action === "failed",
    },
    pullRequest: { number: 40 },
    currentConfiguration: {
      branchType: "release",
      releaseBranch: "release/3.4.0",
      hotfixBranch: undefined,
      releaseOriginBranch: "develop",
      releaseOriginSha: originSha,
      deploymentOrchestration: current,
    },
  } as unknown as Execution;
}

function harness() {
  const catalogResolver = new ResolveMessageCatalogUseCase();
  const catalogResolve = jest.spyOn(catalogResolver, "resolve");
  const pullRequests = {
    findManagedPullRequests: jest.fn().mockResolvedValue([]),
    createManagedPullRequest: jest.fn().mockResolvedValue(pr()),
    getPullRequest: jest.fn().mockResolvedValue(pr()),
    prepareIssueCompletion: jest.fn(),
      enableAutoMerge: jest.fn(),
    isPullRequestQueued: jest.fn().mockResolvedValue(false),
    enqueuePullRequest: jest.fn(),
    mergePullRequest: jest.fn(),
  };
  const targetRules = { getTargetCapabilities: jest.fn().mockResolvedValue(capabilities()) };
  const git = {
    getBranchSha: jest.fn().mockImplementation(async (branch) => {
      if (branch === "release/3.4.0") return sourceSha;
      if (branch === "master") return productionSha;
      if (String(branch).startsWith("sync/")) return "e".repeat(40);
      return "d".repeat(40);
    }),
    getMergeBaseSha: jest.fn().mockResolvedValue(originSha),
    isCommitReachable: jest.fn().mockResolvedValue(true),
    createOrVerifyBranch: jest.fn(),
    mergeCommitIntoBranch: jest.fn().mockResolvedValue("e".repeat(40)),
    deleteBranch: jest.fn(),
    listBranches: jest.fn().mockResolvedValue([]),
  };
  const continuation = { dispatch: jest.fn() };
  const presentation = {
    findDashboard: jest.fn().mockResolvedValue(undefined),
    createDashboard: jest.fn(),
    updateDashboard: jest.fn(),
    publishMilestone: jest.fn(),
  };
  const publication = {
    inspect: jest.fn().mockResolvedValue({
      kind: "verified",
      receipt: {
        tag: "v3.4.0",
        productionSha,
        operationId: "operation-12345678",
        releaseUrl: "https://github.com/owner/repo/releases/tag/v3.4.0",
      },
    }),
  };
  const state = {
    load: jest.fn(async () => readDeploymentOperationState(durableState)),
    save: jest.fn(async ({ expected, state: persisted }) => {
      const proposed = persisted.deploymentOrchestration;
      const decision = decideDeploymentStateSave(readDeploymentOperationState(durableState), expected, proposed);
      if (decision.kind !== "write") return decision;
      durableState = proposed;
      return { kind: "saved" as const, operation: proposed };
    }),
  };
  const stateFactory = { bind: jest.fn(() => state) };
  const labels = { getLabels: jest.fn().mockResolvedValue(["release", "deploy"]), setLabels: jest.fn() };
  const issues = { reconcileCompletion: jest.fn().mockResolvedValue([new Result({ id: 'ReconcileClosedIssueMetadataUseCase', success: true, executed: false, payload: { issueCompletion: { nativeClosed: true, reconciled: true, outcome: 'already-converged' } } })]), closeIssue: jest.fn().mockResolvedValue(true), addComment: jest.fn() };
  const dependencies = {
    pullRequests,
    targetRules,
    git,
    continuation,
    presentation,
    publication,
    state: stateFactory,
    labels,
    issues,
    operationId: () => "operation-12345678",
    catalogResolver,
  };
  const useCase = new DeploymentOrchestrationUseCase(dependencies);
  return {
    useCase,
    dependencies,
    pullRequests,
    targetRules,
    git,
    continuation,
    presentation,
    publication,
    state,
    stateFactory,
    labels,
    issues,
    catalogResolve,
  };
}

describe("DeploymentOrchestrationUseCase", () => {
  it('does not convert a dashboard write failure into a second deployment failure', async () => {
    const value = harness();
    value.presentation.createDashboard.mockRejectedValueOnce(new Error('write rejected'));
    const input = execution('prepare');

    const [result] = await value.useCase.invoke(input);

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([expect.objectContaining({ code: 'workflow.deployment-presentation-failed' })]);
    expect(durableState).toEqual(expect.objectContaining({ revision: 1, phase: 'preparing', lastFailure: null }));
    expect(value.state.save).toHaveBeenCalledTimes(1);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("prepares a durable operation and opens exactly one promotion PR", async () => {
    const value = harness();
    const source = execution("prepare");
    source.singleAction = new SingleAction(ACTIONS.PREPARE_DEPLOYMENT, '355', '3.4.0', 'Release', 'Changes');
    const input = projectDeploymentOrchestrationContext(source);
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.createManagedPullRequest).toHaveBeenCalledTimes(1);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({ phase: "promotion_pr_pending", promotionPullRequest: 40 }));
  });

  it("rejects a deployment command with no selected phase instead of reporting an empty success", async () => {
    const value = harness();
    const input = execution("prepare");
    Object.assign(input.singleAction, { isPrepareDeploymentAction: false });
    const results = await value.useCase.invoke(input);

    expect(results).toHaveLength(1);
    expect(results[0].success).toBe(false);
    expect(value.state.save).not.toHaveBeenCalled();
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it("resolves one catalog per destination and snapshots the effective locale profile", async () => {
    const value = harness();
    const input = execution("prepare");
    input.locale = {
      repository: "fr-FR",
      issue: "es-ES",
      pullRequest: "de-DE",
      issueOverride: "es-ES",
      pullRequestOverride: "de-DE",
    };
    Object.assign(input, { agentConfiguration: { provider: "codex", model: "planner-model" } });

    await value.useCase.invoke(input);

    expect(value.catalogResolve).toHaveBeenCalledTimes(2);
    expect(value.catalogResolve.mock.calls.map(([request]) => request.targetLocale).sort())
      .toEqual(["de-DE", "es-ES"]);
    expect(value.catalogResolve).toHaveBeenCalledWith(expect.objectContaining({
      configuration: { provider: "codex", model: "planner-model" },
    }));
    expect(input.currentConfiguration.deploymentOrchestration?.locale).toEqual(input.locale);
    expect(Object.isFrozen(input.currentConfiguration.deploymentOrchestration?.locale)).toBe(true);
  });

  it("snapshots the exact release origin SHA and workflow", async () => {
    const value = harness();
    const input = execution("prepare");
    await value.useCase.invoke(input);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      originBranch: "develop", originSha, publicationWorkflow: "release_workflow.yml",
    }));
  });

  it("persists the operation before requesting native auto-merge", async () => {
    const value = harness();
    const order: string[] = [];
    const save = value.state.save.getMockImplementation()!;
    value.state.save.mockImplementation(async (command) => {
      const outcome = await save(command);
      order.push("persist");
      return outcome;
    });
    value.pullRequests.enableAutoMerge.mockImplementation(async () => { order.push("merge"); });
    await value.useCase.invoke(execution("prepare"));
    expect(order.indexOf("persist")).toBeLessThan(order.indexOf("merge"));
  });

  it("does not request auto-merge again when the provider already confirms it", async () => {
    const value = harness();
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({ autoMergeEnabled: true }));
    await value.useCase.invoke(execution("prepare"));
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
  });

  it("merges immediately only after persisting identity when GitHub reports every requirement satisfied", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ immediatelyMergeable: true }));
    await value.useCase.invoke(execution("prepare"));
    expect(value.pullRequests.mergePullRequest).toHaveBeenCalledWith(40, sourceSha);
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
  });

  it("no-ops before side effects when a newer durable revision wins the save fence", async () => {
    const value = harness();
    value.state.save.mockResolvedValue({
      kind: "stale",
      operation: operation("promotion_pr_pending", { revision: 2 }),
    });
    const result = await value.useCase.invoke(execution("prepare"));
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("reuses a pending promotion instead of duplicating it", async () => {
    const value = harness();
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr()]);
    await value.useCase.invoke(execution("prepare", operation("promotion_pr_pending")));
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("updates the owned dashboard with the operation locale snapshot", async () => {
    const value = harness();
    value.presentation.findDashboard.mockResolvedValue({ id: 99 });
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr()]);
    const input = execution("prepare", operation("promotion_pr_pending", {
      locale: { repository: "es-ES", issue: "es-ES", pullRequest: "es-ES" },
    }));
    input.locale = { repository: "en-US", issue: "en-US", pullRequest: "en-US" };

    await value.useCase.invoke(input);

    expect(value.presentation.createDashboard).not.toHaveBeenCalled();
    expect(value.presentation.updateDashboard).toHaveBeenCalledWith(
      355,
      99,
      expect.stringContaining("Estado en esta instantánea"),
    );
  });

  it("blocks if the frozen release head changed after preparation", async () => {
    const value = harness();
    value.git.getBranchSha.mockResolvedValue("f".repeat(40));
    const input = execution("prepare", operation("promotion_pr_pending"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
  });

  it("does not clear an unrelated publication block when prepare mode is replayed", async () => {
    const value = harness();
    const blocked = operation("blocked", {
      lastFailure: { category: "publication", message: "npm unavailable", retryable: true, previousPhase: "publishing" },
    });
    const input = execution("prepare", blocked);
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(blocked);
  });

  it("fails closed before creating a PR when a required merge-queue producer is incompatible", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({
      mergeQueueRequired: true,
      mergeQueueProducers: [{
        kind: "check",
        name: "CI Check",
        integrationId: 15368,
        support: "unsupported",
        reason: "The workflow does not handle merge_group.checks_requested.",
      }],
    }));
    const input = execution("prepare");
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked",
      lastFailure: expect.objectContaining({ message: expect.stringContaining("CI Check [unsupported]") }),
    }));
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("allows an exact attestation for an unknown external check and enqueues with the verified head SHA", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({
      mergeQueueRequired: true,
      mergeQueueProducers: [{
        kind: "check",
        name: "External CI",
        integrationId: 999,
        support: "unknown",
        reason: "External producer.",
      }],
    }));
    const input = execution("prepare");
    input.deployment = {
      ...input.deployment,
      mergeQueueCheckAttestations: [{ context: "External CI", integrationId: 999, targets: ["production"] }],
    };
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.enqueuePullRequest).toHaveBeenCalledWith(
      "PR_node", sourceSha,
    );
  });

  it("revalidates the policy immediately before enqueue and blocks if it changed", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities
      .mockResolvedValueOnce(capabilities({ mergeQueueRequired: true }))
      .mockResolvedValueOnce(capabilities({
        mergeQueueRequired: true,
        mergeQueueProducers: [{
          kind: "check",
          name: "CI Check",
          integrationId: 15368,
          support: "unsupported",
          reason: "The candidate workflow no longer handles merge_group.",
        }],
      }));
    const input = execution("prepare");
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(value.pullRequests.createManagedPullRequest).toHaveBeenCalledTimes(1);
    expect(value.pullRequests.enqueuePullRequest).not.toHaveBeenCalled();
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .toContain("CI Check [unsupported]: does not support merge groups");
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .not.toContain("candidate workflow");
  });

  it("does not enqueue a PR twice when GitHub already reports queue membership", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ mergeQueueRequired: true }));
    value.pullRequests.isPullRequestQueued.mockResolvedValue(true);
    const result = await value.useCase.invoke(execution("prepare"));
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.isPullRequestQueued).toHaveBeenCalled();
    expect(value.pullRequests.enqueuePullRequest).not.toHaveBeenCalled();
  });

  it("recovers an ambiguous enqueue without issuing a second mutation once membership is authoritative", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ mergeQueueRequired: true }));
    value.pullRequests.enqueuePullRequest.mockRejectedValueOnce(
      new Error("enqueue response lost github_pat_abcdefghijklmnopqrstuvwxyz123456"),
    );
    const first = execution("prepare");
    expect((await value.useCase.invoke(first))[0].success).toBe(false);
    expect(first.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
    expect(first.currentConfiguration.deploymentOrchestration?.lastFailure?.message).not.toContain("github_pat_");

    value.pullRequests.isPullRequestQueued.mockResolvedValue(true);
    const retry = execution("prepare", first.currentConfiguration.deploymentOrchestration);
    expect((await value.useCase.invoke(retry))[0].success).toBe(true);
    expect(value.pullRequests.enqueuePullRequest).toHaveBeenCalledTimes(1);
  });

  it("keeps create-only as the explicit human-owned path for unknown producers", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({
      mergeQueueRequired: true,
      mergeQueueProducers: [{
        kind: "check", name: "External CI", integrationId: 999, support: "unknown", reason: "External producer.",
      }],
      mergeQueueObservationProblems: [{ area: "workflow-contract", message: "Producer cannot be inspected." }],
    }));
    const input = execution("prepare");
    input.deployment = { ...input.deployment, reconciliationPullRequestMode: "create-only" };
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.createManagedPullRequest).toHaveBeenCalledTimes(1);
    expect(value.pullRequests.enqueuePullRequest).not.toHaveBeenCalled();
  });

  it("localizes merge-queue recovery for a Spanish launcher issue", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({
      mergeQueueRequired: true,
      mergeQueueProducers: [{
        kind: "check", name: "CI Check", integrationId: 15368, support: "unsupported", reason: "Falta merge_group.",
      }],
    }));
    const input = execution("prepare");
    input.locale = { repository: "es-ES", issue: "es-ES", pullRequest: "es-ES" } as never;
    await value.useCase.invoke(input);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .toContain("Añade merge_group: checks_requested");
  });

  it("blocks automatic mutation when the effective target policy cannot be observed", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({
      mergeQueueObservationProblems: [{ area: "effective-rules", message: "GitHub returned 403." }],
    }));
    const input = execution("prepare");
    input.locale = { repository: "es-ES", issue: "es-ES", pullRequest: "es-ES" } as never;
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .toContain("Restaura el acceso de lectura");
  });

  it('publishes a semantic reason when explicitly requested auto-merge is unavailable', async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ autoMergeAllowed: false }));
    const input = execution('prepare');
    input.deployment = { ...input.deployment, reconciliationPullRequestMode: 'auto-merge' };

    const result = await value.useCase.invoke(input);

    expect(result[0].success).toBe(false);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .toBe('Native auto-merge is disabled for this repository.');
    expect(value.catalogResolve).toHaveBeenCalledTimes(1);
  });

  it("blocks a promotion PR closed without merge and never dispatches publication", async () => {
    const value = harness();
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr({ state: "closed" })]);
    const result = await value.useCase.invoke(execution("prepare", operation("preparing")));
    expect(result[0].success).toBe(false);
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it('retains the saved block and reports a dashboard write failure explicitly', async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: 'closed', merged: false }));
    value.presentation.findDashboard.mockResolvedValue({ id: 99 });
    value.presentation.updateDashboard.mockRejectedValueOnce(new Error('write rejected'));
    const source = execution('continue', operation('promotion_pr_pending'));
    source.singleAction = new SingleAction(ACTIONS.CONTINUE_DEPLOYMENT, '355', '3.4.0', 'Release', 'Changes', '', '', '', 'operation-12345678');
    source.pullRequest = new PullRequest(1, 1, { pull_request: { number: 40 } } as PullRequest['inputs']);
    const input = projectDeploymentOrchestrationContext(source);

    const [result] = await value.useCase.invoke(input);

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({ code: 'workflow.failed', retryable: true }),
      expect.objectContaining({ code: 'workflow.deployment-presentation-failed', retryable: true }),
    ]);
    expect(result.steps).toEqual(expect.arrayContaining([
      expect.stringContaining('closed without merge'),
      expect.stringContaining('revision 2 was saved'),
    ]));
    expect(durableState).toEqual(expect.objectContaining({ revision: 2, phase: 'blocked',
      lastFailure: expect.objectContaining({ category: 'promotion', previousPhase: 'promotion_pr_pending' }) }));
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
    expect(value.presentation.createDashboard).not.toHaveBeenCalled();
  });

  it('renders the fenced saved revision after a closed promotion, not the pre-save proposal', async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: 'closed', merged: false }));
    value.presentation.findDashboard.mockResolvedValue({ id: 99 });
    const source = execution('continue', operation('promotion_pr_pending'));
    source.singleAction = new SingleAction(ACTIONS.CONTINUE_DEPLOYMENT, '355', '3.4.0', 'Release', 'Changes', '', '', '', 'operation-12345678');
    source.pullRequest = new PullRequest(1, 1, { pull_request: { number: 40 } } as PullRequest['inputs']);

    const [result] = await value.useCase.invoke(projectDeploymentOrchestrationContext(source));

    expect(result.success).toBe(false);
    expect(durableState?.revision).toBe(2);
    expect(value.presentation.updateDashboard).toHaveBeenCalledWith(355, 99,
      expect.stringContaining('Dashboard snapshot revision: 2'));
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['another operation', operation('promotion_pr_pending', { operationId: 'other-operation', revision: 3 })],
    ['older', operation('promotion_pr_pending', { revision: 1 })],
  ])('renders the supplied dashboard snapshot when the cached state is %s', async (_label, cached) => {
    const value = harness();
    const supplied = operation('promotion_pr_pending', { revision: 2 });
    const context = projectDeploymentOrchestrationContext(execution('continue', supplied));
    context.currentConfiguration.deploymentOrchestration = cached;
    const runtime = new DeploymentOrchestrationRuntime(value.dependencies,
      new DeploymentStateBoundary(value.dependencies.state, value.dependencies.labels));

    await runtime.publishDashboard(context, supplied);

    expect(value.presentation.createDashboard).toHaveBeenCalledWith(355,
      expect.stringContaining('Dashboard snapshot revision: 2'));
    expect(value.presentation.createDashboard).toHaveBeenCalledWith(355,
      expect.not.stringContaining('other-operation'));
  });

  it('reports a milestone write failure after saving the blocked revision', async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: 'closed', merged: false }));
    value.presentation.publishMilestone.mockRejectedValueOnce(new Error('write rejected'));
    const source = execution('continue', operation('promotion_pr_pending', { commentMode: 'milestones' }));
    source.singleAction = new SingleAction(ACTIONS.CONTINUE_DEPLOYMENT, '355', '3.4.0', 'Release', 'Changes', '', '', '', 'operation-12345678');
    source.pullRequest = new PullRequest(1, 1, { pull_request: { number: 40 } } as PullRequest['inputs']);

    const [result] = await value.useCase.invoke(projectDeploymentOrchestrationContext(source));

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({ code: 'workflow.failed', retryable: true }),
      expect.objectContaining({ code: 'workflow.deployment-presentation-failed', retryable: true }),
    ]);
    expect(durableState).toEqual(expect.objectContaining({ revision: 2, phase: 'blocked' }));
    expect(value.presentation.createDashboard).toHaveBeenCalledWith(355,
      expect.stringContaining('Dashboard snapshot revision: 2'));
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it("advances an already merged promotion discovered during a retry", async () => {
    const value = harness();
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr({ state: "closed", merged: true, mergeCommitSha: productionSha })]);
    await value.useCase.invoke(execution("prepare", operation("preparing")));
    expect(value.continuation.dispatch).toHaveBeenCalledWith("release_workflow.yml", "master", "operation-12345678", 355, "3.4.0");
  });

  it("verifies and dispatches publication for a merged promotion event", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: "closed", merged: true, mergeCommitSha: productionSha }));
    const source = execution("continue", operation("promotion_pr_pending"));
    source.singleAction = new SingleAction(ACTIONS.CONTINUE_DEPLOYMENT, '355', '3.4.0', 'Release', 'Changes', '', '', '', 'operation-12345678');
    source.pullRequest = new PullRequest(1, 1, { pull_request: { number: 40 } } as PullRequest['inputs']);
    const input = projectDeploymentOrchestrationContext(source);
    await value.useCase.invoke(input);
    expect(value.pullRequests.getPullRequest).toHaveBeenCalledWith(40);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({ phase: "publishing", productionSha }));
    expect(value.continuation.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each(['dashboard', 'milestone', 'both'] as const)(
    'dispatches publication after a %s presentation failure without blocking durable state', async surface => {
      const value = harness();
      value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: 'closed', merged: true, mergeCommitSha: productionSha }));
      if (surface !== 'milestone') value.presentation.createDashboard.mockRejectedValueOnce(new Error('write rejected'));
      if (surface !== 'dashboard') value.presentation.publishMilestone.mockRejectedValueOnce(new Error('write rejected'));
      const initial = operation('promotion_pr_pending', { commentMode: surface === 'dashboard' ? 'update' : 'milestones' });

      const [result] = await value.useCase.invoke(execution('continue', initial));

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([expect.objectContaining({ code: 'workflow.deployment-presentation-failed' })]);
      expect(result.steps).toEqual(expect.arrayContaining([
        expect.stringContaining('publication continuation was dispatched'),
        expect.stringContaining('revision 3 remains publishing'),
      ]));
      expect(durableState).toEqual(expect.objectContaining({ revision: 3, phase: 'publishing', lastFailure: null }));
      expect(value.continuation.dispatch).toHaveBeenCalledTimes(1);
      expect(value.state.save).toHaveBeenCalledTimes(2);
      if (surface === 'both') expect(value.presentation.publishMilestone).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects a forged operation marker", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ body: '<!-- copilot-deployment operation-id="forged-12345678" phase="promotion" issue="355" -->' }));
    const result = await value.useCase.invoke(execution("continue", operation("promotion_pr_pending")));
    expect(result[0].success).toBe(false);
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it("rejects a cross-repository promotion event", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ repositoryFullName: "attacker/fork", state: "closed", merged: true, mergeCommitSha: productionSha }));
    const result = await value.useCase.invoke(execution("continue", operation("promotion_pr_pending")));
    expect(result[0].success).toBe(false);
  });

  it("rejects a merged PR whose head does not match the prepared SHA", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ headSha: "f".repeat(40), state: "closed", merged: true, mergeCommitSha: productionSha }));
    const input = execution("continue", operation("promotion_pr_pending"));
    await value.useCase.invoke(input);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
  });

  it('keeps a non-retryable promotion block authoritative when its dashboard write fails', async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      headSha: 'f'.repeat(40), state: 'closed', merged: true, mergeCommitSha: productionSha,
    }));
    value.presentation.findDashboard.mockResolvedValue({ id: 99 });
    value.presentation.updateDashboard.mockRejectedValueOnce(new Error('dashboard write rejected'));
    const input = execution('continue', operation('promotion_pr_pending'));

    const [result] = await value.useCase.invoke(input);

    expect(result.errors).toEqual([
      expect.objectContaining({ code: 'workflow.failed', retryable: false }),
      expect.objectContaining({ code: 'workflow.deployment-presentation-failed', retryable: true }),
    ]);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure).toEqual(
      expect.objectContaining({ category: 'promotion', retryable: false }),
    );
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it("ignores a duplicate promotion event after publication started", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: "closed", merged: true, mergeCommitSha: productionSha }));
    await value.useCase.invoke(execution("continue", operation("publishing")));
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it("projects verified publication into labels and one reconciliation PR", async () => {
    const value = harness();
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({ number: 41, nodeId: "PR_reconcile", body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->', headBranch: "master", headSha: productionSha, baseBranch: "develop" }));
    const input = execution("published", operation("publishing"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(value.labels.setLabels).toHaveBeenCalledWith(
      355, expect.arrayContaining(["release", "deployed", "state:working"]),
    );
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({ phase: "reconciliation_pending", publicationVerified: true }));
    expect(value.pullRequests.enableAutoMerge).toHaveBeenCalledWith("PR_reconcile", productionSha);
    expect(value.pullRequests.mergePullRequest).not.toHaveBeenCalled();
  });

  it("merges a ready reconciliation PR at the verified production head", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ immediatelyMergeable: true }));
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({
      number: 41, nodeId: "PR_reconcile",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master", headSha: productionSha, baseBranch: "develop",
    }));
    const input = execution("published", operation("publishing"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.mergePullRequest).toHaveBeenCalledWith(41, productionSha);
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "reconciliation_pending", publicationVerified: true,
    }));
  });

  it("retains a retryable promotion after GitHub rejects the pinned head", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ immediatelyMergeable: true }));
    value.pullRequests.mergePullRequest.mockRejectedValue(Object.assign(new Error("Head branch was modified"), { status: 409 }));
    const input = execution("prepare");
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked", promotionPullRequest: 40,
      lastFailure: expect.objectContaining({ retryable: true }),
    }));
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
    expect(value.continuation.dispatch).not.toHaveBeenCalled();
  });

  it("recovers initial reconciliation when required validation appears after ready inspection", async () => {
    const value = harness();
    let ready = true;
    value.targetRules.getTargetCapabilities.mockImplementation(async () => capabilities({ immediatelyMergeable: ready }));
    const reconcile = pr({ number: 41, nodeId: "PR_reconcile", headBranch: "master", headSha: productionSha,
      baseBranch: "develop", body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->' });
    value.pullRequests.createManagedPullRequest.mockResolvedValue(reconcile);
    value.pullRequests.getPullRequest.mockResolvedValue(reconcile);
    value.pullRequests.mergePullRequest.mockImplementation(async () => {
      ready = false;
      throw new DeploymentMergeEffectError("merge", true, "provider.conflict", "GitHub rejected merge (readiness-changed; HTTP 405).");
    });
    const input = execution("published", operation("publishing"));
    expect((await value.useCase.invoke(input))[0].success).toBe(true);
    expect(value.pullRequests.createManagedPullRequest).toHaveBeenCalledTimes(1);
    expect(value.pullRequests.enableAutoMerge).toHaveBeenCalledWith("PR_reconcile", productionSha);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "reconciliation_pending", publicationVerified: true, lastFailure: null,
    }));
  });

  it("keeps permission failures nonretryable in both returned and durable state", async () => {
    const value = harness();
    value.pullRequests.enableAutoMerge.mockRejectedValue(new DeploymentMergeEffectError(
      "enable-auto-merge", false, "authorization.denied", "GitHub rejected enable-auto-merge (authorization.denied; HTTP 403).",
    ));
    const input = execution("prepare");
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(result[0].errors[0]).toEqual(expect.objectContaining({ code: "authorization.denied", retryable: false }));
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure).toEqual(expect.objectContaining({
      category: "promotion", retryable: false, message: expect.stringContaining("enable-auto-merge (authorization.denied; HTTP 403)"),
    }));
    expect(value.pullRequests.getPullRequest).not.toHaveBeenCalled();
    expect(value.pullRequests.mergePullRequest).not.toHaveBeenCalled();
  });

  it("retains the semantic denial when dashboard publication also fails", async () => {
    const value = harness();
    value.pullRequests.enableAutoMerge.mockRejectedValue(new DeploymentMergeEffectError(
      "enable-auto-merge", false, "authorization.denied", "GitHub rejected enable-auto-merge (authorization.denied; HTTP 403).",
    ));
    value.presentation.findDashboard.mockResolvedValue({ id: 99 });
    value.presentation.updateDashboard.mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("dashboard write rejected"));
    const input = execution("prepare");

    const [result] = await value.useCase.invoke(input);

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({ code: "authorization.denied", retryable: false }),
      expect.objectContaining({ code: "workflow.deployment-presentation-failed", retryable: true }),
    ]);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure).toEqual(expect.objectContaining({
      category: "promotion", retryable: false,
    }));
  });

  it("blocks retryably when the serialized workflow cannot prove a publication effect", async () => {
    const value = harness();
    value.publication.inspect.mockResolvedValue({ kind: "absent", effect: "release" });
    const input = execution("published", operation("publishing"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked",
      publicationVerified: false,
      lastFailure: expect.objectContaining({ category: "publication", retryable: true }),
    }));
  });

  it("fails closed when a publication receipt conflicts with the durable identity", async () => {
    const value = harness();
    value.publication.inspect.mockResolvedValue({ kind: "conflict", reason: "Tag points to a different SHA." });
    const input = execution("published", operation("publishing"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure)
      .toEqual(expect.objectContaining({ retryable: false }));
  });

  it("preserves successful publication when reconciliation queue readiness blocks", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({
      mergeQueueRequired: true,
      mergeQueueProducers: [{
        kind: "check", name: "CI Check", integrationId: 15368, support: "unsupported", reason: "Development lacks merge_group.",
      }],
    }));
    const input = execution("published", operation("publishing"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked",
      publicationVerified: true,
      lastFailure: expect.objectContaining({ category: "reconciliation" }),
    }));
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("does not republish or duplicate reconciliation after a duplicate notification", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, nodeId: "PR_reconcile", autoMergeEnabled: true,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master", headSha: productionSha, baseBranch: "develop",
    }));
    await value.useCase.invoke(execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    })));
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
  });

  it("resumes merge configuration for an already recorded pending reconciliation PR", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, nodeId: "PR_reconcile",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master", headSha: productionSha, baseBranch: "develop",
    }));
    const input = execution("published", operation("reconciliation_pending", {
      phase: "blocked",
      lastFailure: { category: "reconciliation", message: "GitHub merge setup failed", retryable: true, previousPhase: "reconciliation_pending" },
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    await value.useCase.invoke(input);
    expect(value.pullRequests.enableAutoMerge).toHaveBeenCalledWith("PR_reconcile", productionSha);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(value.publication.inspect).toHaveBeenCalled();
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "reconciliation_pending", publicationVerified: true, lastFailure: null,
    }));
  });

  it.each([
    { body: "missing marker" },
    { body: '<!-- copilot-deployment operation-id="different-operation" phase="reconciliation" issue="355" -->' },
    { body: '<!-- copilot-deployment operation-id="operation-12345678" phase="promotion" issue="355" -->' },
    { body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="356" -->' },
    { repositoryFullName: "foreign/repo" }, { number: 42 }, { headBranch: "other" },
    { baseBranch: "other" }, { headSha: "f".repeat(40) },
  ])("rejects a recorded reconciliation PR with changed identity %j", async (overrides) => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "master", headSha: productionSha, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->', ...overrides,
    }));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.retryable).toBe(false);
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
    expect(value.pullRequests.mergePullRequest).not.toHaveBeenCalled();
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it.each(["operationId", "version"])("rejects stale recovery %s before any effect", async (field) => {
    const value = harness();
    const input = execution("published", operation("reconciliation_pending"));
    Object.assign(input.singleAction, { [field]: "different-value" });
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(value.publication.inspect).not.toHaveBeenCalled();
    expect(value.pullRequests.getPullRequest).not.toHaveBeenCalled();
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it.each([false, true])("does not retry merge when external receipts are missing/conflicting (%s)", async (conflict) => {
    const value = harness();
    value.publication.inspect.mockResolvedValue(conflict ? { kind: "conflict", reason: "Tag moved." } : { kind: "absent", effect: "tag" });
    const input = execution("published", operation("reconciliation_pending", {
      phase: "blocked", lastFailure: { category: "reconciliation", message: "Merge setup failed", retryable: true, previousPhase: "reconciliation_pending" },
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(value.pullRequests.getPullRequest).not.toHaveBeenCalled();
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
    expect(value.git.deleteBranch).not.toHaveBeenCalled();
  });

  it.each([false, true])("recovers a recorded sync PR using its persisted head (merged=%s)", async (merged) => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: "e".repeat(40), baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged, state: merged ? "closed" : "open", mergeCommitSha: merged ? "f".repeat(40) : undefined,
    }));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: "e".repeat(40), pullRequest: 41, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(true);
    expect(value.git.createOrVerifyBranch).not.toHaveBeenCalled();
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    if (merged) expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
    else expect(value.pullRequests.enableAutoMerge).toHaveBeenCalled();
  });

  it("completes a merged sync PR after a reviewed descendant head replaced the stored head", async () => {
    const value = harness();
    const storedHead = "e".repeat(40);
    const reviewedHead = "9".repeat(40);
    const mergeHead = "f".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha: mergeHead,
    }));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: storedHead, pullRequest: 41, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(true);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(reviewedHead, storedHead);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(reviewedHead, productionSha);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(mergeHead, reviewedHead);
    expect(value.git.deleteBranch).toHaveBeenCalledWith("sync/recovery", reviewedHead);
    expect(input.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].syncSha).toBe(reviewedHead);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("pins a verified reviewed descendant on a merged reconciliation event before cleanup", async () => {
    const value = harness();
    const storedHead = "e".repeat(40);
    const reviewedHead = "9".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha: "f".repeat(40),
    }));
    const input = execution("continue", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: storedHead, pullRequest: 41, status: "pending" }],
    }));
    input.pullRequest = { number: 41 } as never;
    expect((await value.useCase.invoke(input))[0].success).toBe(true);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(reviewedHead, storedHead);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(reviewedHead, productionSha);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith("f".repeat(40), reviewedHead);
    expect(value.git.deleteBranch).toHaveBeenCalledWith("sync/recovery", reviewedHead);
    expect(input.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].syncSha).toBe(reviewedHead);
  });

  it("blocks a merged reconciliation event whose reviewed descendant cannot be proven", async () => {
    const value = harness();
    const storedHead = "e".repeat(40);
    const reviewedHead = "9".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha: "f".repeat(40),
    }));
    value.git.isCommitReachable.mockImplementation(async (head: string, ancestor: string) =>
      !(head === reviewedHead && ancestor === storedHead));
    const input = execution("continue", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: storedHead, pullRequest: 41, status: "pending" }],
    }));
    input.pullRequest = { number: 41 } as never;
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(value.git.deleteBranch).not.toHaveBeenCalled();
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it.each([
    ["continue", "merge-reachability"],
    ["continue", "published-source"],
    ["published", "merge-reachability"],
    ["published", "published-source"],
  ] as const)("keeps %s recovery retryable when %s ancestry cannot be read", async (action, missing) => {
    const value = harness();
    const storedHead = "e".repeat(40);
    const reviewedHead = "9".repeat(40);
    const mergeHead = "f".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha: mergeHead,
    }));
    value.git.isCommitReachable.mockImplementation(async (head: string, ancestor: string) => {
      if (head === "develop" && ancestor === (missing === "merge-reachability" ? mergeHead : productionSha)) {
        throw action === "published"
          ? new ApplicationError("provider.unavailable", "private provider response")
          : new Error("private provider response");
      }
      return true;
    });
    const input = execution(action, operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: storedHead, pullRequest: 41, status: "pending" }],
    }));
    if (action === "continue") input.pullRequest = { number: 41 } as never;
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(result[0].errors[0]).toMatchObject({ code: "provider.unavailable", retryable: true });
    expect(result[0].errors[0].message).not.toContain("private provider response");
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked", publicationVerified: true,
      lastFailure: expect.objectContaining({ category: "reconciliation", retryable: true }),
    }));
    expect(value.git.deleteBranch).not.toHaveBeenCalled();
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("retains publication when the sync branch moves beyond the verified reviewed head before cleanup", async () => {
    const value = harness();
    const storedHead = "e".repeat(40);
    const reviewedHead = "9".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha: "f".repeat(40),
    }));
    value.git.deleteBranch.mockImplementation(async (branch: string, expectedSha: string) => {
      if (branch === "sync/recovery" && expectedSha === reviewedHead) {
        throw new ApplicationError("provider.conflict", "Sync branch moved after review.");
      }
    });
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: storedHead, pullRequest: 41, status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(value.git.deleteBranch).toHaveBeenCalledWith("sync/recovery", reviewedHead);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked", publicationVerified: true,
      lastFailure: expect.objectContaining({ category: "cleanup", retryable: true }),
    }));
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("keeps an open sync PR blocked when its head moves beyond the recorded SHA", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: "9".repeat(40), baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: false, state: "open",
    }));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: "e".repeat(40), pullRequest: 41, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
    expect(value.git.isCommitReachable).not.toHaveBeenCalledWith("9".repeat(40), "e".repeat(40));
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("retains publication with a retryable diagnostic when merged-head ancestry cannot be read", async () => {
    const value = harness();
    const reviewedHead = "9".repeat(40);
    const mergeCommitSha = "f".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha,
    }));
    value.git.isCommitReachable.mockImplementation(async (head: string, ancestor: string) => {
      if (head === mergeCommitSha && ancestor === reviewedHead) throw new Error("private provider response");
      return true;
    });
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: "e".repeat(40), pullRequest: 41, status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(mergeCommitSha, reviewedHead);
    expect(result[0].errors[0]).toMatchObject({ code: "provider.unavailable", retryable: true });
    expect(result[0].errors[0].message).not.toContain("private provider response");
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked", publicationVerified: true,
      lastFailure: expect.objectContaining({ category: "reconciliation", retryable: true }),
    }));
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it.each(["stored-head", "published-source", "merge-head"])("blocks merged sync recovery with unproven %s ancestry", async missing => {
    const value = harness();
    const storedHead = "e".repeat(40);
    const reviewedHead = "9".repeat(40);
    const mergeHead = "f".repeat(40);
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "sync/recovery", headSha: reviewedHead, baseBranch: "develop",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      merged: true, state: "closed", mergeCommitSha: mergeHead,
    }));
    value.git.isCommitReachable.mockImplementation(async (head: string, ancestor: string) =>
      !(missing === "stored-head" && head === reviewedHead && ancestor === storedHead)
      && !(missing === "published-source" && head === reviewedHead && ancestor === productionSha)
      && !(missing === "merge-head" && head === mergeHead && ancestor === reviewedHead));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/recovery", syncSha: storedHead, pullRequest: 41, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it.each(["closed", "missing-sync-sha", "nonretryable"])("keeps unsafe reconciliation recovery blocked: %s", async (scenario) => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "master", headSha: productionSha, baseBranch: "develop", state: "closed",
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
    }));
    const input = execution("published", operation("reconciliation_pending", {
      ...(scenario === "nonretryable" ? { phase: "blocked", lastFailure: { category: "reconciliation", message: "Identity conflict", retryable: false, previousPhase: "reconciliation_pending" } } : {}),
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        ...(scenario === "missing-sync-sha" ? { syncBranch: "sync/recovery" } : {}), pullRequest: 41, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(value.pullRequests.enableAutoMerge).not.toHaveBeenCalled();
    expect(value.pullRequests.mergePullRequest).not.toHaveBeenCalled();
    expect(value.git.deleteBranch).not.toHaveBeenCalled();
  });

  it("preserves a useful safe failure when native merge configuration fails", async () => {
    const value = harness();
    value.pullRequests.enableAutoMerge.mockRejectedValue(new Error("secret provider payload"));
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({
      number: 41, headBranch: "master", headSha: productionSha, baseBranch: "develop",
    }));
    const input = execution("published", operation("publishing"));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure).toEqual(expect.objectContaining({
      category: "reconciliation", retryable: true,
      message: expect.stringContaining("configure automatic merge for PR #41"),
    }));
    expect(JSON.stringify(input.currentConfiguration)).not.toContain("secret provider payload");
  });

  it("recovers a reconciliation PR after cancellation between plan persistence and PR creation", async () => {
    const value = harness();
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({
      number: 41,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master",
      headSha: productionSha,
      baseBranch: "develop",
    }));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(value.pullRequests.createManagedPullRequest).toHaveBeenCalledTimes(1);
    expect(input.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].pullRequest).toBe(41);
  });

  it("fails the publication continuation when the recovered reconciliation PR was closed unmerged", async () => {
    const value = harness();
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr({
      number: 41,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master",
      headSha: productionSha,
      baseBranch: "develop",
      state: "closed",
    })]);
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
  });

  it("records a publication workflow failure in durable state and the dashboard", async () => {
    const value = harness();
    const input = execution("failed", operation("publishing", { commentMode: "milestones" }));
    input.singleAction.message = "::error:: @team <!-- unsafe -->";
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked",
      lastFailure: expect.objectContaining({ category: "publication", previousPhase: "publishing", retryable: true }),
    }));
    expect(value.presentation.createDashboard).toHaveBeenCalled();
    expect(value.presentation.publishMilestone).toHaveBeenCalledWith(
      355,
      expect.stringContaining('name="reconciliation-blocked"'),
      expect.stringContaining("﹕﹕error﹕﹕"),
    );
    const milestone = value.presentation.publishMilestone.mock.calls[0]?.[2] as string;
    expect(milestone).toContain("&lt;!-- unsafe --&gt;");
    expect(milestone).not.toContain("<!-- unsafe -->");
    expect(milestone).not.toContain("@team");
  });

  it("ignores a delayed failure report after completion", async () => {
    const value = harness();
    const input = execution("failed", operation("completed"));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
    expect(value.state.save).not.toHaveBeenCalled();
  });

  it("leaves a manual deployment published and keeps its issue open", async () => {
    const value = harness();
    const result = await value.useCase.invoke(execution("published", operation("publishing", { strategy: "manual", issueCompletion: "keep-open" })));
    expect(result[0].steps.join(" ")).toContain("Manual reconciliation");
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("prefers an active release as the hotfix reconciliation target", async () => {
    const value = harness();
    value.git.listBranches.mockResolvedValue(["release/3.5.0"]);
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({ number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->', headBranch: "master", headSha: productionSha, baseBranch: "release/3.5.0" }));
    const input = execution("published", operation("publishing", { kind: "hotfix", sourceBranch: "hotfix/3.4.1", publicationWorkflow: "hotfix_workflow.yml" }));
    await value.useCase.invoke(input);
    expect(input.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].targetBranch).toBe("release/3.5.0");
  });

  it("blocks a hotfix when multiple active releases are ambiguous", async () => {
    const value = harness();
    value.git.listBranches.mockResolvedValue(["release/3.5.0", "release/3.6.0"]);
    const input = execution("published", operation("publishing", { kind: "hotfix", sourceBranch: "hotfix/3.4.1" }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("blocked");
  });

  it("creates a unique sync branch for a strict advanced target", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ requiresStrictStatusChecks: true }));
    value.git.isCommitReachable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({ number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->', headBranch: "sync/release-3.4.0-to-develop-operatio", headSha: "e".repeat(40), baseBranch: "develop" }));
    await value.useCase.invoke(execution("published", operation("publishing")));
    expect(value.git.createOrVerifyBranch).toHaveBeenCalledWith("sync/release-3.4.0-to-develop-operatio", "d".repeat(40));
    expect(value.git.mergeCommitIntoBranch).toHaveBeenCalled();
  });

  it("recovers a discovered merged sync PR only after pinning its branch-contained reviewed head", async () => {
    const value = harness();
    const syncBranch = "sync/release-3.4.0-to-develop-operatio";
    const reviewedHead = "e".repeat(40);
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr({
      number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: syncBranch, headSha: reviewedHead, baseBranch: "develop",
      state: "closed", merged: true, mergeCommitSha: "f".repeat(40),
    })]);
    const input = execution("published", operation("reconciliation_pending", {
      backmergeMode: "sync-branch",
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(true);
    expect(value.git.isCommitReachable).toHaveBeenCalledWith(reviewedHead, reviewedHead);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(input.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].syncSha).toBe(reviewedHead);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
  });

  it("blocks a discovered merged sync PR whose reviewed head is absent from the sync branch", async () => {
    const value = harness();
    const syncBranch = "sync/release-3.4.0-to-develop-operatio";
    const reviewedHead = "b".repeat(40);
    value.git.isCommitReachable.mockImplementation(async (head, sha) =>
      !(head === "e".repeat(40) && sha === reviewedHead));
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr({
      number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: syncBranch, headSha: reviewedHead, baseBranch: "develop",
      state: "closed", merged: true, mergeCommitSha: "f".repeat(40),
    })]);
    const input = execution("published", operation("reconciliation_pending", {
      backmergeMode: "sync-branch",
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .toContain("head is not contained in its recorded sync branch");
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.retryable).toBe(false);
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("retains publication when the discovered merged sync branch cannot be read", async () => {
    const value = harness();
    const syncBranch = "sync/release-3.4.0-to-develop-operatio";
    value.git.getBranchSha.mockImplementation(async branch => {
      if (branch === syncBranch) throw new Error("private provider response");
      if (branch === "master") return productionSha;
      return "d".repeat(40);
    });
    value.pullRequests.findManagedPullRequests.mockResolvedValue([pr({
      number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: syncBranch, headSha: "e".repeat(40), baseBranch: "develop",
      state: "closed", merged: true, mergeCommitSha: "f".repeat(40),
    })]);
    const input = execution("published", operation("reconciliation_pending", {
      backmergeMode: "sync-branch",
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    expect((await value.useCase.invoke(input))[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      publicationVerified: true, phase: "blocked",
      lastFailure: expect.objectContaining({ category: "reconciliation", retryable: true }),
    }));
    expect(input.currentConfiguration.deploymentOrchestration?.lastFailure?.message)
      .not.toContain("private provider response");
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("retains publication and records a specific retryable sync conflict", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ requiresStrictStatusChecks: true }));
    value.git.isCommitReachable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    value.git.mergeCommitIntoBranch.mockResolvedValueOnce("d".repeat(40))
      .mockRejectedValueOnce(new ApplicationError("provider.conflict",
        "GitHub reported conflicting source and target trees for sync branch sync/recovery."));
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(result[0].errors[0]).toMatchObject({ code: "provider.conflict", retryable: true });
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked", publicationVerified: true,
      publicationReceipt: expect.objectContaining({ productionSha }),
      lastFailure: expect.objectContaining({ category: "reconciliation", retryable: true,
        message: expect.stringContaining("conflicting source and target trees") }),
    }));
    expect(input.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].syncBranch)
      .toBe("sync/release-3.4.0-to-develop-operatio");
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("resumes a prepared sync conflict into a recorded managed PR before any merge", async () => {
    const value = harness();
    const syncBranch = "sync/release-3.4.0-to-develop-operatio";
    value.targetRules.getTargetCapabilities.mockResolvedValueOnce(capabilities({ requiresStrictStatusChecks: true }))
      .mockResolvedValue(capabilities({ requiresStrictStatusChecks: false }));
    value.git.isCommitReachable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    value.git.mergeCommitIntoBranch.mockResolvedValueOnce("d".repeat(40))
      .mockRejectedValueOnce(new ApplicationError("provider.conflict", "Sync merge conflict."));
    value.pullRequests.createManagedPullRequest.mockResolvedValue(pr({
      number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: syncBranch, headSha: "e".repeat(40), baseBranch: "develop",
    }));
    const first = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, status: "pending" }],
    }));
    expect((await value.useCase.invoke(first))[0].success).toBe(false);
    expect(first.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0].syncBranch).toBe(syncBranch);
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();

    const retry = execution("published", first.currentConfiguration.deploymentOrchestration);
    expect((await value.useCase.invoke(retry))[0].success).toBe(true);
    expect(value.git.createOrVerifyBranch).toHaveBeenCalledTimes(2);
    expect(value.pullRequests.createManagedPullRequest).toHaveBeenCalledTimes(1);
    expect(retry.currentConfiguration.deploymentOrchestration?.reconciliationTargets[0])
      .toEqual(expect.objectContaining({ syncBranch, syncSha: "e".repeat(40), pullRequest: 41, status: "pending" }));
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("rejects a recorded sync branch that no longer matches the deployment identity", async () => {
    const value = harness();
    const input = execution("published", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha,
        syncBranch: "sync/unrelated", status: "pending" }],
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked", publicationVerified: true,
      lastFailure: expect.objectContaining({ category: "reconciliation", retryable: false }),
    }));
    expect(value.git.createOrVerifyBranch).not.toHaveBeenCalled();
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("blocks explicit direct reconciliation instead of merging development back into production", async () => {
    const value = harness();
    value.targetRules.getTargetCapabilities.mockResolvedValue(capabilities({ requiresStrictStatusChecks: true }));
    value.git.isCommitReachable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const input = execution("published", operation("publishing", { backmergeMode: "direct" }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked",
      lastFailure: expect.objectContaining({ category: "reconciliation", retryable: false }),
    }));
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
  });

  it("completes reconciliation, cleanup and issue closure after the managed PR merge", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master",
      baseBranch: "develop",
      state: "closed",
      merged: true,
      mergeCommitSha: "e".repeat(40),
    }));
    const input = execution("continue", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    input.pullRequest = { number: 41 } as never;
    await value.useCase.invoke(input);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
    expect(value.git.deleteBranch).toHaveBeenCalledWith("release/3.4.0", sourceSha);
    expect(value.issues.closeIssue).toHaveBeenCalled();
  });

  it("blocks a merged reconciliation that does not contain the persisted release SHA", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master",
      headSha: productionSha,
      baseBranch: "develop",
      state: "closed",
      merged: true,
      mergeCommitSha: "e".repeat(40),
    }));
    value.git.isCommitReachable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const input = execution("continue", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    input.pullRequest = { number: 41 } as never;
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(false);
    expect(value.git.deleteBranch).not.toHaveBeenCalled();
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it("retains the launcher issue when keep-open is configured", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ number: 41, body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->', headBranch: "master", baseBranch: "develop", state: "closed", merged: true, mergeCommitSha: "e".repeat(40) }));
    const input = execution("continue", operation("reconciliation_pending", {
      issueCompletion: "keep-open",
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    input.pullRequest = { number: 41 } as never;
    await value.useCase.invoke(input);
    expect(value.issues.closeIssue).not.toHaveBeenCalled();
  });

  it.each([
    ["all", ["sync/release-3.4.0", "release/3.4.0"]],
    ["source-only", ["release/3.4.0"]],
    ["sync-only", ["sync/release-3.4.0"]],
    ["none", []],
  ] as const)("applies the %s cleanup policy only after reconciliation", async (cleanup, expectedBranches) => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "sync/release-3.4.0",
      baseBranch: "develop",
      state: "closed",
      merged: true,
      mergeCommitSha: "e".repeat(40),
    }));
    const input = execution("continue", operation("reconciliation_pending", {
      cleanup,
      reconciliationTargets: [{
        targetBranch: "develop",
        sourceBranch: "master",
        sourceSha: productionSha,
        syncBranch: "sync/release-3.4.0",
        syncSha: sourceSha,
        pullRequest: 41,
        status: "pending",
      }],
    }));
    input.pullRequest = { number: 41 } as never;
    await value.useCase.invoke(input);
    expect(value.git.deleteBranch.mock.calls.map((call) => call[0])).toEqual(expectedBranches);
  });

  it("keeps cleanup failures retryable after every reconciliation target merged", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({
      number: 41,
      body: '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="355" -->',
      headBranch: "master",
      baseBranch: "develop",
      state: "closed",
      merged: true,
      mergeCommitSha: "e".repeat(40),
    }));
    value.git.deleteBranch.mockRejectedValueOnce(new Error("temporary cleanup failure"));
    const input = execution("continue", operation("reconciliation_pending", {
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "pending" }],
    }));
    input.pullRequest = { number: 41 } as never;

    const failed = await value.useCase.invoke(input);
    expect(failed[0].success).toBe(false);
    expect(input.currentConfiguration.deploymentOrchestration).toEqual(expect.objectContaining({
      phase: "blocked",
      lastFailure: expect.objectContaining({ category: "cleanup", retryable: true, previousPhase: "reconciliation_pending" }),
    }));

    const retry = execution("continue", input.currentConfiguration.deploymentOrchestration);
    retry.pullRequest = { number: 41 } as never;
    const completed = await value.useCase.invoke(retry);
    expect(completed[0].success).toBe(true);
    expect(retry.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
  });

  it("retries cleanup from durable completed-target facts when publish mode is replayed", async () => {
    const value = harness();
    const input = execution("published", operation("blocked", {
      publicationVerified: true,
      publicationReceipt: {
        tag: "v3.4.0",
        productionSha,
        operationId: "operation-12345678",
        releaseUrl: "https://github.com/owner/repo/releases/tag/v3.4.0",
      },
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: productionSha, pullRequest: 41, status: "completed" }],
      lastFailure: { category: "cleanup", message: "temporary cleanup failure", retryable: true, previousPhase: "reconciliation_pending" },
    }));
    const result = await value.useCase.invoke(input);
    expect(result[0].success).toBe(true);
    expect(input.currentConfiguration.deploymentOrchestration?.phase).toBe("completed");
    expect(value.pullRequests.createManagedPullRequest).not.toHaveBeenCalled();
    expect(value.git.deleteBranch).toHaveBeenCalledWith("release/3.4.0", sourceSha);
  });

  it("publishes bounded milestone identities only in milestone mode", async () => {
    const value = harness();
    value.pullRequests.getPullRequest.mockResolvedValue(pr({ state: "closed", merged: true, mergeCommitSha: productionSha }));
    await value.useCase.invoke(execution("continue", operation("promotion_pr_pending", { commentMode: "milestones" })));
    expect(value.presentation.publishMilestone).toHaveBeenCalledWith(
      355, expect.stringContaining('name="promotion-merged"'), expect.stringContaining("Publication is starting"),
    );
  });
});
