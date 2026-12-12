import { DEFAULT_DEPLOYMENT_CONFIGURATION } from "../../../domain/deployment_configuration";
import type { DeploymentOperationSnapshot } from "../../../domain/deployment_operation";
import {
  buildInitialDeploymentOperation,
  buildReconciliationBranchName,
  buildReconciliationTarget,
  mergeQueueReadinessFailureMessage,
  reconciliationSource,
  selectBackmergeMode,
  selectActiveReleaseBranches,
  selectPullRequestMode,
  selectReconciliationTargetBranches,
  validateInitialDeploymentInput,
  type TargetMergeCapabilities,
} from "../deployment_plan_policy";
import { resolveStaticDeploymentCatalog } from '../deployment_message_catalog';

const sha = (letter: string) => letter.repeat(40);
const locale = Object.freeze({
  repository: "en-US",
  issue: "en-US",
  pullRequest: "en-US",
});
const capabilities = (overrides: Partial<TargetMergeCapabilities> = {}): TargetMergeCapabilities => ({
  autoMergeAllowed: true,
  mergeQueueRequired: false,
  immediatelyMergeable: false,
  requiresStrictStatusChecks: false,
  mergeQueueProducers: [],
  mergeQueueObservationProblems: [],
  ...overrides,
});
const operation = (overrides: Partial<DeploymentOperationSnapshot> = {}): DeploymentOperationSnapshot => ({
  stateVersion: 1,
  revision: 1,
  operationId: "operation-12345678",
  kind: "release",
  version: "3.4.0",
  title: "Release",
  changelog: "Changes",
  phase: "published",
  strategy: "production-lineage",
  prMode: "auto",
  backmergeMode: "auto",
  hotfixActiveReleasePolicy: "prefer-release",
  cleanup: "all",
  issueCompletion: "close",
  presentationMode: "guided",
  diagrams: true,
  commentMode: "update",
  sourceBranch: "release/3.4.0",
  sourceSha: sha("a"),
  originBranch: "develop",
  originSha: sha("b"),
  productionBranch: "master",
  developmentBranch: "develop",
  reconciliationTree: "sync",
  tag: "v3.4.0",
  publicationWorkflow: "release_workflow.yml",
  productionSha: sha("c"),
  publicationVerified: true,
  publicationReceipt: {
    tag: "v3.4.0",
    productionSha: sha("c"),
    operationId: "operation-12345678",
    releaseUrl: "https://github.com/owner/repo/releases/tag/v3.4.0",
  },
  reconciliationTargets: [],
  lastFailure: null,
  ...overrides,
  locale: overrides.locale ?? { repository: "en-US", issue: "en-US", pullRequest: "en-US" },
});

describe("deployment plan policy", () => {
  it("snapshots a release plan from the development cut", () => {
    const value = buildInitialDeploymentOperation({
      operationId: "operation-12345678",
      locale,
      kind: "release",
      version: "3.4.0",
      title: "Release",
      changelog: "Changes",
      sourceBranch: "release/3.4.0",
      sourceSha: sha("a"),
      originBranch: "develop",
      originSha: sha("b"),
      productionBranch: "master",
      developmentBranch: "develop",
      configuration: { ...DEFAULT_DEPLOYMENT_CONFIGURATION },
      publicationWorkflow: "release_workflow.yml",
    });
    expect(value).toEqual(expect.objectContaining({ phase: "preparing", originBranch: "develop", originSha: sha("b"), tag: "v3.4.0", locale }));
    expect(Object.isFrozen(value.locale)).toBe(true);
  });

  it("selects the hotfix strategy independently", () => {
    const value = buildInitialDeploymentOperation({
      operationId: "operation-12345678", kind: "hotfix", version: "3.4.1", title: "Hotfix", changelog: "Fix",
      locale,
      sourceBranch: "hotfix/3.4.1", sourceSha: sha("a"), originBranch: "v3.4.0", originSha: sha("b"),
      productionBranch: "master", developmentBranch: "develop", publicationWorkflow: "hotfix_workflow.yml",
      configuration: { ...DEFAULT_DEPLOYMENT_CONFIGURATION, hotfixReconciliationStrategy: "canonical-gitflow" },
    });
    expect(value.strategy).toBe("canonical-gitflow");
  });

  it("selects merge queue when required by the target", () => {
    expect(selectPullRequestMode("auto", capabilities({ mergeQueueRequired: true, requiresStrictStatusChecks: true })))
      .toEqual(expect.objectContaining({ kind: "mode", mode: "merge-queue" }));
  });

  it("selects native auto-merge while checks are pending", () => {
    expect(selectPullRequestMode("auto", capabilities({ requiresStrictStatusChecks: true })))
      .toEqual(expect.objectContaining({ kind: "mode", mode: "auto-merge" }));
  });

  it("falls back to create-only when auto-merge is unavailable", () => {
    expect(selectPullRequestMode("auto", capabilities({ autoMergeAllowed: false })))
      .toEqual(expect.objectContaining({ kind: "mode", mode: "create-only" }));
  });

  it("rejects explicit auto-merge when the repository disables it", () => {
    expect(selectPullRequestMode("auto-merge", capabilities({ autoMergeAllowed: false })).kind)
      .toBe("unsupported");
  });

  it("rejects explicit queue mode on a target without a required queue", () => {
    expect(selectPullRequestMode("merge-queue", capabilities()).kind)
      .toBe("unsupported");
  });

  it("preserves explicit create-only mode", () => {
    const mode = "create-only" as const;
    expect(selectPullRequestMode(mode, capabilities({ autoMergeAllowed: false })))
      .toEqual(expect.objectContaining({ kind: "mode", mode }));
  });

  it("fails closed when the target policy cannot be observed", () => {
    const decision = selectPullRequestMode("auto", capabilities({
      mergeQueueObservationProblems: [{
        area: "effective-rules",
        message: "Forbidden\n::error::@team github_pat_abcdefghijklmnopqrstuvwxyz123456",
      }],
    }));
    expect(decision).toEqual(expect.objectContaining({
      kind: "unsupported",
      reasonCode: 'policy-observation-failed',
    }));
    expect(decision).not.toHaveProperty('diagnostic');
  });

  it("rejects explicit auto-merge when the target requires its queue", () => {
    expect(selectPullRequestMode("auto-merge", capabilities({ mergeQueueRequired: true })).kind).toBe("unsupported");
  });

  it("renders equivalent Spanish recovery guidance for merge queue failures", () => {
    const message = mergeQueueReadinessFailureMessage({
      verdict: "unsupported",
      targetRole: "production",
      targetBranch: "master",
      producers: [{ kind: "check", name: "CI Check", integrationId: 15368, verdict: "unsupported", reason: "Falta el trigger." }],
      problems: [],
    }, resolveStaticDeploymentCatalog("es-ES"));
    expect(message).toContain("preparación de la merge queue");
    expect(message).toContain("Añade merge_group: checks_requested");
    expect(message).toContain("CI Check [unsupported]");
  });

  it("renders permission recovery rather than workflow advice for observation failures", () => {
    const message = mergeQueueReadinessFailureMessage({
      verdict: "unknown",
      targetRole: "development",
      targetBranch: "develop",
      producers: [],
      problems: [{ area: "effective-rules", message: "Forbidden" }],
    }, resolveStaticDeploymentCatalog("es-ES"));
    expect(message).toContain("effective-rules: No se han podido inspeccionar las reglas efectivas");
    expect(message).not.toContain("Forbidden");
    expect(message).toContain("Restaura el acceso de lectura");
    expect(message).not.toContain("Añade merge_group");
  });

  it('renders bounded generic evidence when readiness has no producer or observation detail', () => {
    const message = mergeQueueReadinessFailureMessage({
      verdict: 'unknown',
      targetRole: 'production',
      targetBranch: 'master',
      producers: [],
      problems: [],
    }, resolveStaticDeploymentCatalog('en-US'));

    expect(message).toContain('Required producer evidence is incomplete.');
    expect(message).toContain('Make the required producer support merge groups');
  });

  it("uses a sync branch for a strict target whose source is stale", () => {
    expect(selectBackmergeMode("auto", true, false)).toEqual(expect.objectContaining({ kind: "mode", mode: "sync-branch" }));
  });

  it("allows a direct back-merge for a compatible target", () => {
    expect(selectBackmergeMode("auto", false, false)).toEqual(expect.objectContaining({ kind: "mode", mode: "direct" }));
  });

  it("rejects explicit direct back-merge when strict checks would require a reverse merge", () => {
    expect(selectBackmergeMode("direct", true, false)).toEqual(expect.objectContaining({ kind: "unsupported" }));
  });

  it("uses an isolated sync branch when the mutable reconciliation source advanced", () => {
    expect(selectBackmergeMode("auto", false, true, false))
      .toEqual(expect.objectContaining({ kind: "mode", mode: "sync-branch" }));
  });

  it("rejects an explicit direct reconciliation whose source no longer matches its stored SHA", () => {
    expect(selectBackmergeMode("direct", false, true, false))
      .toEqual(expect.objectContaining({ kind: "unsupported" }));
  });

  it("isolates reconciliation when the mutable source branch advanced past the stored SHA", () => {
    expect(selectBackmergeMode("auto", false, true, false)).toEqual(expect.objectContaining({ kind: "mode", mode: "sync-branch" }));
  });

  it("rejects an explicitly direct reconciliation from an advanced source branch", () => {
    expect(selectBackmergeMode("direct", false, true, false)).toEqual(expect.objectContaining({ kind: "unsupported" }));
  });

  it("reconciles every release into development", () => {
    expect(selectReconciliationTargetBranches(operation(), [])).toEqual({ kind: "targets", targetBranches: ["develop"] });
  });

  it("ignores preserved refs without a current open release owner", () => {
    expect(selectActiveReleaseBranches(["release/3.3.1", "release/3.3.2"], [], "release"))
      .toEqual({ kind: "branches", branches: [] });
  });

  it("keeps one current release while excluding historical refs", () => {
    expect(selectActiveReleaseBranches(["release/3.3.1", "release/3.5.0"],
      [{ issueNumber: 70, branch: "release/3.5.0" }], "release"))
      .toEqual({ kind: "branches", branches: ["release/3.5.0"] });
  });

  it("keeps concurrent current releases for the existing ambiguity gate", () => {
    const active = selectActiveReleaseBranches(["release/3.3.1", "release/3.5.0", "release/3.6.0"],
      [{ issueNumber: 70, branch: "release/3.5.0" }, { issueNumber: 71, branch: "release/3.6.0" }], "release");
    expect(active).toEqual({ kind: "branches", branches: ["release/3.5.0", "release/3.6.0"] });
    if (active.kind === "branches") {
      expect(selectReconciliationTargetBranches(operation({ kind: "hotfix" }), active.branches).kind).toBe("blocked");
    }
  });

  it.each([
    { issues: [{ issueNumber: 70, branch: "release/3.5.0" }] },
    { issues: [{ issueNumber: 70, branch: "release/3.3.1" }, { issueNumber: 71, branch: "release/3.3.1" }] },
    { issues: [{ issueNumber: 70, branch: "other/3.3.1" }] },
  ])("blocks missing, duplicate, or foreign active release bindings", ({ issues }) => {
    expect(selectActiveReleaseBranches(["release/3.3.1"], issues, "release").kind).toBe("blocked");
  });

  it("leaves manual releases published without targets", () => {
    expect(selectReconciliationTargetBranches(operation({ strategy: "manual" }), [])).toEqual({ kind: "manual" });
  });

  it("prefers the single active release for a hotfix", () => {
    expect(selectReconciliationTargetBranches(operation({ kind: "hotfix" }), ["release/3.5.0"]))
      .toEqual({ kind: "targets", targetBranches: ["release/3.5.0"] });
  });

  it("blocks ambiguous active releases", () => {
    expect(selectReconciliationTargetBranches(operation({ kind: "hotfix" }), ["release/3.5.0", "release/3.6.0"]).kind).toBe("blocked");
  });

  it("targets both active release and development in order", () => {
    expect(selectReconciliationTargetBranches(operation({ kind: "hotfix", hotfixActiveReleasePolicy: "both" }), ["release/3.5.0"]))
      .toEqual({ kind: "targets", targetBranches: ["release/3.5.0", "develop"] });
  });

  it("uses production ancestry for the default reconciliation source", () => {
    expect(reconciliationSource(operation())).toEqual({ branch: "master", sha: sha("c") });
  });

  it("uses the frozen source for canonical Gitflow", () => {
    expect(reconciliationSource(operation({ strategy: "canonical-gitflow" }))).toEqual({ branch: "release/3.4.0", sha: sha("a") });
  });

  it("creates deterministic collision-resistant sync branch names", () => {
    expect(buildReconciliationBranchName(operation(), "team/develop"))
      .toBe("sync/release-3.4.0-to-team-develop-operatio");
  });

  it("builds a target from the configured ancestry source", () => {
    expect(buildReconciliationTarget(operation(), "develop", "sync-branch"))
      .toEqual(expect.objectContaining({ sourceBranch: "master", targetBranch: "develop", syncBranch: expect.stringMatching(/^sync\//) }));
  });

  it("rejects invalid initial deployment facts", () => {
    const input = {
      operationId: "operation-12345678", kind: "release" as const, version: "v3", title: "", changelog: "",
      locale,
      sourceBranch: "master", sourceSha: "bad", originBranch: "develop", originSha: "bad",
      productionBranch: "master", developmentBranch: "develop", publicationWorkflow: "release_workflow.yml",
      configuration: { ...DEFAULT_DEPLOYMENT_CONFIGURATION },
    };
    expect(validateInitialDeploymentInput(input)).toHaveLength(4);
  });
});
