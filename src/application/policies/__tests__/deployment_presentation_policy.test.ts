import type { DeploymentOperationSnapshot, DeploymentPhase } from "../../../domain/deployment_operation";
import { resolveStaticDeploymentCatalog } from "../deployment_message_catalog";
import {
  deploymentDashboardMarker,
  renderDeploymentDashboard,
  renderDeploymentJobSummary,
  renderDeploymentMilestone,
  renderPromotionPullRequest,
  renderReconciliationPullRequest,
} from "../deployment_presentation_policy";

const operation = (phase: DeploymentPhase = "promotion_pr_pending", overrides: Partial<DeploymentOperationSnapshot> = {}): DeploymentOperationSnapshot => ({
  stateVersion: 1,
  revision: 1,
  operationId: "operation-12345678",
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
  sourceSha: "a".repeat(40),
  originBranch: "develop",
  originSha: "b".repeat(40),
  productionBranch: "master",
  developmentBranch: "develop",
  reconciliationTree: "sync",
  promotionPullRequest: 401,
  productionSha: undefined,
  tag: "v3.4.0",
  publicationWorkflow: "release_workflow.yml",
  publicationVerified: false,
  reconciliationTargets: [],
  lastFailure: null,
  ...overrides,
  locale: overrides.locale ?? { repository: "en-US", issue: "en-US", pullRequest: "en-US" },
});

const context = {
  owner: "vypdev",
  repository: "copilot",
  issue: 355,
  repositoryLocale: "en-US",
  issueLocale: "en-US",
  pullRequestLocale: "en-US",
  workflowRunUrl: "https://github.com/vypdev/copilot/actions/runs/1",
  packageName: "@vypdev/copilot",
};

describe("deployment presentation policy", () => {
  it.each(['en-US', 'es-ES'])('shows actionable native completion failure in %s without changing published facts', repositoryLocale => {
    const state = operation('completed', { productionSha: 'c'.repeat(40), publicationVerified: true,
      publicationReceipt: { tag: 'v3.4.0', productionSha: 'c'.repeat(40), operationId: 'operation-12345678',
        releaseUrl: 'https://github.com/vypdev/copilot/releases/tag/v3.4.0' } });
    const summary = renderDeploymentJobSummary(state, { ...context, repositoryLocale, issueCompletionPending: true });
    expect(summary).toContain('# ❌'); expect(summary).not.toContain('# ✅');
    expect(summary.replace(/\u200b/gu, '')).toContain('v3.4.0@ccccccc'); expect(summary).toContain('`completed`');
    expect(state.phase).toBe('completed'); expect(state.lastFailure).toBeNull();
    expect(state.publicationVerified).toBe(true);
  });
  it("uses a stable operation-scoped dashboard marker", () => {
    expect(deploymentDashboardMarker("operation-12345678", 355))
      .toBe('<!-- copilot-deployment-dashboard operation-id="operation-12345678" issue="355" -->');
  });

  it("orders guided status before progress and technical detail", () => {
    const body = renderDeploymentDashboard(operation(), context);
    expect(body).toContain('Dashboard snapshot revision: 1');
    expect(body).toContain('comment can lag behind durable state');
    expect(body.indexOf('Dashboard snapshot revision')).toBeLessThan(body.indexOf('Status in this snapshot'));
    expect(body.indexOf("Status in this snapshot")).toBeLessThan(body.indexOf("### Progress"));
    expect(body.indexOf("### Progress")).toBeLessThan(body.indexOf("Technical details"));
  });

  it("renders a fixed-label Mermaid diagram plus text fallback", () => {
    const body = renderDeploymentDashboard(operation(), context);
    expect(body).toContain("```mermaid");
    expect(body).toContain("prepared -> production PR -> accepted -> published -> reconciled -> complete");
    expect(body).not.toContain("release/3.4.0 -->");
  });

  it("shows the durable fence and publication receipt status in the Job Summary", () => {
    const receipt = {
      tag: "v3.4.0",
      productionSha: "c".repeat(40),
      operationId: "operation-12345678",
      releaseUrl: "https://github.com/vypdev/copilot/releases/tag/v3.4.0",
    };
    const summary = renderDeploymentJobSummary(operation("published", {
      productionSha: receipt.productionSha,
      publicationVerified: true,
      publicationReceipt: receipt,
    }), context);
    expect(summary).toContain("State: version 1, revision 1");
    expect(summary).toContain("repository + launcher issue #355");
    expect(summary).toContain("Publication receipt: `v3.4.0");
    expect(summary).toContain("ccccccc`");
  });

  it("removes the diagram in compact mode", () => {
    expect(renderDeploymentDashboard(operation(undefined, { presentationMode: "compact" }), context)).not.toContain("```mermaid");
  });

  it("suppresses secondary sections in quiet mode but preserves state", () => {
    const body = renderDeploymentDashboard(operation("publishing", { presentationMode: "quiet" }), context);
    expect(body).toContain("publishing artifacts");
    expect(body).toContain('Dashboard snapshot revision: 1');
    expect(body).not.toContain("### Progress");
    expect(body).toContain("Technical details");
  });

  it("shows an explicit human action for create-only promotion", () => {
    const body = renderDeploymentDashboard(operation(), context);
    expect(body).toContain("No action is required while GitHub owns the pending transition.");
    expect(renderDeploymentDashboard(operation(undefined, { selectedPrMode: "create-only" }), context)).toContain("Action required");
  });

  it("distinguishes a blocked pre-publication operation", () => {
    const body = renderDeploymentDashboard(operation("blocked", {
      lastFailure: { category: "promotion", message: "PR was closed", retryable: true, previousPhase: "promotion_pr_pending" },
    }), context);
    expect(body).toContain("❌");
    expect(body).toContain("needs attention");
    expect(body).toContain("PR was closed");
    expect(body.indexOf("### Action required")).toBeLessThan(body.indexOf("### Progress"));
    expect(body).toContain("Production updated");
  });

  it("rejects blocked presentation state without a failure payload", () => {
    const blocked = operation("blocked", { lastFailure: null });
    expect(() => renderDeploymentDashboard(blocked, context))
      .toThrow('Blocked deployment state requires a valid failure payload.');
    expect(() => renderDeploymentJobSummary(blocked, context))
      .toThrow('Blocked deployment state requires a valid failure payload.');
  });

  it("distinguishes published-but-not-reconciled state", () => {
    const body = renderDeploymentDashboard(operation("reconciliation_pending", { publicationVerified: true, productionSha: "c".repeat(40) }), context);
    expect(body).toContain("Package status: already published");
    expect(body).toContain("waiting for development reconciliation");
  });

  it("keeps completed reconciliation visible when only cleanup is blocked", () => {
    const body = renderDeploymentDashboard(operation("blocked", {
      publicationVerified: true,
      productionSha: "c".repeat(40),
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: "c".repeat(40), pullRequest: 402, status: "completed" }],
      lastFailure: { category: "cleanup", message: "Branch deletion failed", retryable: true, previousPhase: "reconciliation_pending" },
    }), context);
    expect(body).toContain("| Yes | Yes | Yes |");
    expect(body).toContain("- [x] Development reconciliation: `develop`");
    expect(body).toContain("- [ ] Cleanup and issue completion");
  });

  it("renders completed state with a success label and final guidance", () => {
    const body = renderDeploymentDashboard(operation("completed", { publicationVerified: true }), context);
    expect(body).toContain("✅ Release `3.4.0`");
    expect(body).toContain("Deployment is complete. No further action is required.");
    expect(body).not.toContain("pending transition");
    expect(body).not.toContain("### Action required");
  });

  it("renders primary Spanish status and instructions", () => {
    const body = renderDeploymentDashboard(operation(), { ...context, issueLocale: "es-ES" });
    expect(body).toContain("Estado en esta instantánea");
    expect(body).toContain("Qué ocurrirá después");
    expect(body).toContain("No se requiere ninguna acción mientras GitHub gestiona la transición pendiente.");
    const completed = renderDeploymentDashboard(operation("completed", { publicationVerified: true }), { ...context, issueLocale: "es-ES" });
    expect(completed).toContain("El despliegue ha terminado. No se requiere ninguna acción adicional.");
    expect(completed).not.toContain("transición pendiente");
  });

  it("localizes the complete Spanish diagram and promotion PR surface", () => {
    const localized = { ...context, issueLocale: "es-ES", pullRequestLocale: "es-ES" };
    const dashboard = renderDeploymentDashboard(operation(), localized);
    const promotion = renderPromotionPullRequest(operation(), localized);
    expect(dashboard).toContain("PR de producción");
    expect(dashboard).toContain("Reconciliación con desarrollo");
    expect(promotion.body).toContain("Listo antes de revisar");
    expect(promotion.body).toContain("Después del merge");
    expect(promotion.title).toBe("release(3.4.0): promover a master");
  });

  it("falls unsupported static locales back to English", () => {
    expect(renderDeploymentDashboard(operation(), { ...context, issueLocale: "fr-FR" })).toContain("Status in this snapshot");
  });

  it("uses the bundled base-language catalog for regional Spanish locales", () => {
    expect(renderDeploymentDashboard(operation(), { ...context, issueLocale: "es-MX" })).toContain("Estado en esta instantánea");
  });

  it("renders a deterministic promotion PR with ownership marker", () => {
    const value = renderPromotionPullRequest(operation(), context);
    expect(value.title).toBe("release(3.4.0): promote to master");
    expect(value.body).toContain('phase="promotion" issue="355"');
    expect(value.body).toContain("After merge");
    expect(value.body.match(/After merge, Copilot will tag and publish the accepted production commit\./gu)).toHaveLength(1);
  });

  it("renders a reconciliation PR that cannot republish", () => {
    const target = { targetBranch: "develop", sourceBranch: "master", sourceSha: "c".repeat(40), pullRequest: 402, status: "pending" as const };
    const value = renderReconciliationPullRequest(operation("reconciliation_pending", { publicationVerified: true, productionSha: "c".repeat(40) }), target, context);
    expect(value.title).toBe("release(3.4.0): reconcile master into develop");
    expect(value.body).toContain("cannot publish the package again");
    expect(value.body).toContain('phase="reconciliation" issue="355"');
  });

  it("uses the target source fact and preserves an open launcher issue when production is pending", () => {
    const target = {
      targetBranch: "develop",
      sourceBranch: "master",
      sourceSha: "d".repeat(40),
      status: "pending" as const,
    };
    const value = renderReconciliationPullRequest(
      operation("reconciliation_pending", { issueCompletion: "keep-open", productionSha: undefined }),
      target,
      context,
    );

    expect(value.body).toMatch(/`v3\.4\.0@\u200bddddddd`/u);
    expect(value.body).toContain("Keep issue open");
  });

  it("localizes the reconciliation PR and explains a sync branch", () => {
    const target = { targetBranch: "develop", sourceBranch: "master", sourceSha: "c".repeat(40), syncBranch: "sync/release", status: "pending" as const };
    const value = renderReconciliationPullRequest(
      operation("reconciliation_pending", { publicationVerified: true, productionSha: "c".repeat(40) }),
      target,
      { ...context, pullRequestLocale: "es-ES" },
    );
    expect(value.body).toContain("ya publicado");
    expect(value.body).toContain("rama de sincronización dedicada");
  });

  it("sanitizes headings, HTML, code fences, and mentions from untrusted values", () => {
    const value = renderPromotionPullRequest(operation(undefined, { version: "3.4.0`\n# @team<script>" }), context);
    expect(value.title).not.toMatch(/[\n<>`]/);
    expect(value.body).not.toContain("@team");
    expect(value.title).toContain("@​team");
  });

  it("builds descriptive issue, PR, comparison, release and workflow links", () => {
    const body = renderDeploymentDashboard(operation("reconciliation_pending", {
      publicationVerified: true,
      productionSha: "c".repeat(40),
      reconciliationTargets: [{ targetBranch: "develop", sourceBranch: "master", sourceSha: "c".repeat(40), pullRequest: 402, status: "pending" }],
    }), context);
    expect(body).toContain("https://github.com/vypdev/copilot/issues/355");
    expect(body).toContain("https://github.com/vypdev/copilot/pull/401");
    expect(body).toContain("https://github.com/vypdev/copilot/pull/402");
    expect(body).toContain("/releases/tag/v3.4.0");
    expect(body).toContain("/actions/runs/1");
    expect(body).toContain("www.npmjs.com/package/%40vypdev%2Fcopilot/v/3.4.0");
    expect(body).toContain("/commit/");
    expect(body).toContain("/compare/");
  });

  it("replaces an untrusted workflow URL with the safe GitHub root", () => {
    const body = renderDeploymentDashboard(operation(), {
      ...context,
      workflowRunUrl: "https://example.com/@team\nunsafe",
    });

    expect(body).toContain("[Workflow run](https://github.com)");
    expect(body).not.toContain("example.com");
  });

  it("renders a pending external transition as a successful wait in the Job Summary", () => {
    const summary = renderDeploymentJobSummary(operation(), context, "preparing");
    expect(summary).toContain("Waiting externally");
    expect(summary).not.toContain("Workflow failed");
    expect(summary).not.toContain("Created promotion PR #401");
  });

  it("renders blocked retryability and sanitizes Job Summary operations", () => {
    const summary = renderDeploymentJobSummary(operation("blocked", {
      lastFailure: { category: "publication", message: "bad", retryable: true, previousPhase: "publishing" },
    }), context, "publishing");
    expect(summary).toContain("Workflow failed");
    expect(summary).toContain("| `publishing` | `blocked` | Yes |");
    expect(summary).toContain("## Action required");
    expect(summary).toContain("bad. Retry after correcting the cause.");
  });

  it("renders equivalent Spanish recovery guidance in dashboards and Job Summaries", () => {
    const blocked = operation("blocked", {
      lastFailure: { category: "promotion", message: "Falta merge_group", retryable: true, previousPhase: "preparing" },
    });
    const localized = { ...context, repositoryLocale: "es-ES", issueLocale: "es-ES" };
    expect(renderDeploymentDashboard(blocked, localized)).toContain("Vuelve a intentarlo después de corregir la causa");
    expect(renderDeploymentJobSummary(blocked, localized)).toContain("## Acción necesaria");
  });

  it("localizes semantic milestones without exposing workflow step logs", () => {
    const catalog = resolveStaticDeploymentCatalog("es-ES");
    expect(renderDeploymentMilestone({
      kind: "promotion-merged",
      pullRequest: 401,
      productionSha: "c".repeat(40),
    }, catalog)).toContain("La PR de promoción #401 se ha mergeado");
    expect(renderDeploymentMilestone({
      kind: "publication-complete",
      tag: "v3.4.0",
      productionSha: "c".repeat(40),
    }, catalog)).toContain("se ha publicado desde el SHA de producción aceptado");
    expect(renderDeploymentMilestone({
      kind: "reconciliation-blocked",
      reason: "No se puede reconciliar",
    }, catalog)).toBe("❌ Despliegue bloqueado: No se puede reconciliar");
    expect(renderDeploymentMilestone({
      kind: "orchestration-complete",
      tag: "v3.4.0",
    }, catalog)).toContain("todos los destinos de reconciliación configurados");
  });

  it("bounds managed PR titles after catalog rendering", () => {
    const long = "x".repeat(500);
    const value = renderPromotionPullRequest(operation(undefined, { productionBranch: long }), context);
    expect(value.title).toHaveLength(240);
  });
});
