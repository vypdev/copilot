import { GithubDeploymentGitRepository } from "../github_deployment_git_repository";
import { GithubManagedPullRequestRepository } from "../github_managed_pull_request_repository";
import { GithubTargetMergeCapabilitiesInspector } from "../github_target_merge_capabilities_inspector";
import type { GithubDeploymentClient, GithubDeploymentPullRequest } from "../../../../infrastructure/github/ports/github_deployment_provider_port";

const pullRequest = (overrides: Partial<GithubDeploymentPullRequest> = {}): GithubDeploymentPullRequest => ({
  number: 40,
  node_id: "PR_node",
  body: '<!-- copilot-deployment operation-id="operation-12345678" phase="promotion" issue="355" -->',
  state: "open",
  merged: false,
  head: { ref: "release/3.4.0", sha: "a".repeat(40), repo: { full_name: "owner/repo" } },
  base: { ref: "master", repo: { full_name: "owner/repo" } },
  ...overrides,
});

function harness() {
  const readiness = { headRefOid: "a".repeat(40), mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", isDraft: false };
  const pulls = {
    list: jest.fn(),
    create: jest.fn(),
    get: jest.fn(),
    merge: jest.fn(),
  };
  const repos = {
    get: jest.fn().mockResolvedValue({ data: { id: 100, allow_auto_merge: true } }),
    getBranchProtection: jest.fn().mockResolvedValue({ data: { required_status_checks: { strict: true } } }),
    getContent: jest.fn(),
    compareCommits: jest.fn(),
    listBranches: jest.fn(),
    merge: jest.fn(),
  };
  const apps = {
    getBySlug: jest.fn().mockResolvedValue({ data: { id: 15368, slug: "github-actions" } }),
  };
  const git = {
    getRef: jest.fn().mockResolvedValue({ data: { object: { sha: "f".repeat(40) } } }),
    createRef: jest.fn(),
    deleteRef: jest.fn(),
  };
  const graphql = jest.fn().mockImplementation((graphqlQuery: string) => {
    if (graphqlQuery.includes("DeploymentPullRequestReadiness")) return { repository: { pullRequest: readiness } };
    if (graphqlQuery.includes("EnableDeploymentAutoMerge")) return { enablePullRequestAutoMerge: { pullRequest: { id: "PR_node" } } };
    if (graphqlQuery.includes("DeploymentPullRequestQueue")) return { node: { mergeQueueEntry: null } };
    if (graphqlQuery.includes("EnqueueDeploymentPullRequest")) return { enqueuePullRequest: { mergeQueueEntry: { id: "queue-entry" } } };
    if (graphqlQuery.includes("DeploymentWorkflowContracts")) return { repository: { object: { entries: [] } } };
    return { repository: { ref: { id: "target-ref" }, mergeQueue: null } };
  });
  const request = jest.fn().mockResolvedValue({ data: [] });
  const paginate = jest.fn();
  const client = { request, graphql, paginate, rest: { apps, pulls, repos, git } } as unknown as GithubDeploymentClient;
  const clientProvider = { getClient: () => client };
  return {
    pullRequests: new GithubManagedPullRequestRepository(clientProvider),
    targetRules: new GithubTargetMergeCapabilitiesInspector(clientProvider),
    gitRepository: new GithubDeploymentGitRepository(clientProvider),
    client,
    apps,
    pulls,
    repos,
    git,
    request,
    graphql,
    paginate,
    readiness,
  };
}

const workflowEntry = (content: string, name = "ci.yml") => ({
  name,
  type: "blob",
  object: { text: content, byteSize: content.length, isBinary: false },
});

const workflowContent = (content: string) => ({
  content: Buffer.from(content, "utf8").toString("base64"),
  encoding: "base64",
  size: Buffer.byteLength(content),
});

const supportedWorkflow = `
on:
  merge_group:
    types: [checks_requested]
jobs:
  check:
    name: CI Check
    runs-on: ubuntu-latest
    steps: []
`;

const query = {
  owner: "owner",
  repository: "repo",
  operationId: "operation-12345678",
  phase: "promotion" as const,
  issue: 355,
  headBranch: "release/3.4.0",
  baseBranch: "master",
  token: "token",
};

describe("GitHub deployment repository", () => {
  it("finds a PR only through the exact managed marker", async () => {
    const value = harness();
    value.paginate.mockResolvedValue([
      pullRequest(),
      pullRequest({ number: 41, body: '<!-- copilot-deployment operation-id="another-12345678" phase="promotion" issue="355" -->' }),
    ]);
    await expect(value.pullRequests.findManagedPullRequests(query)).resolves.toEqual([expect.objectContaining({ number: 40 })]);
  });

  it("does not reuse a PR identified only by its branches", async () => {
    const value = harness();
    value.paginate.mockResolvedValue([pullRequest({ body: "same title and branches" })]);
    await expect(value.pullRequests.findManagedPullRequests(query)).resolves.toEqual([]);
  });

  it("creates a same-repository managed PR without maintainer head mutation", async () => {
    const value = harness();
    value.pulls.create.mockResolvedValue({ data: pullRequest() });
    await value.pullRequests.createManagedPullRequest({ ...query, title: "release: promote", body: pullRequest().body! });
    expect(value.pulls.create).toHaveBeenCalledWith(expect.objectContaining({
      head: "release/3.4.0", base: "master", maintainer_can_modify: false,
    }));
  });

  it("maps authoritative merged PR state", async () => {
    const value = harness();
    value.pulls.get.mockResolvedValue({ data: pullRequest({ state: "closed", merged: true, merge_commit_sha: "c".repeat(40) }) });
    await expect(value.pullRequests.getPullRequest("owner", "repo", 40, "token"))
      .resolves.toEqual(expect.objectContaining({ state: "closed", merged: true, mergeCommitSha: "c".repeat(40) }));
  });

  it("recognizes a merged PR list response without the detail-only merged flag", async () => {
    const value = harness();
    value.paginate.mockResolvedValue([pullRequest({ state: "closed", merged: undefined, merged_at: "2026-10-15T20:53:40Z", merge_commit_sha: "c".repeat(40) })]);
    await expect(value.pullRequests.findManagedPullRequests(query))
      .resolves.toEqual([expect.objectContaining({ state: "closed", merged: true, mergeCommitSha: "c".repeat(40) })]);
  });

  it("maps the provider's auto-merge receipt", async () => {
    const value = harness();
    value.pulls.get.mockResolvedValue({ data: pullRequest({ auto_merge: {} }) });
    await expect(value.pullRequests.getPullRequest("owner", "repo", 40, "token"))
      .resolves.toEqual(expect.objectContaining({ autoMergeEnabled: true }));
  });

  it("reads auto-merge, queue and strict target capabilities", async () => {
    const value = harness();
    value.graphql.mockResolvedValue({ repository: { ref: { id: "target-ref" }, mergeQueue: { id: "target-queue" } } });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual({
        autoMergeAllowed: true,
        mergeQueueRequired: true,
        immediatelyMergeable: false,
        requiresStrictStatusChecks: true,
        mergeQueueProducers: [],
        mergeQueueObservationProblems: [],
      });
    expect(value.graphql).toHaveBeenCalledWith(expect.stringContaining("mergeQueue(branch: $branch)"), {
      owner: "owner", repository: "repo", qualifiedName: "refs/heads/master", branch: "master",
    });
    expect(value.graphql.mock.calls[0][0]).not.toContain("requiresMergeQueue");
  });

  it("reports an immediately mergeable managed PR when GitHub marks it clean", async () => {
    const value = harness();
    value.readiness.mergeStateStatus = "CLEAN";
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", { pullRequest: 40 }))
      .resolves.toEqual(expect.objectContaining({ immediatelyMergeable: true }));
    expect(value.graphql).toHaveBeenCalledWith(expect.stringContaining("headRefOid mergeable mergeStateStatus isDraft"), {
      owner: "owner", repository: "repo", pullRequest: 40,
    });
  });

  it("recognizes a ready PR with non-passing advisory checks", async () => {
    const value = harness();
    value.readiness.mergeStateStatus = "UNSTABLE";
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", { pullRequest: 40 }))
      .resolves.toEqual(expect.objectContaining({ immediatelyMergeable: true }));
  });

  it.each([
    ["BLOCKED", "MERGEABLE", false],
    ["BEHIND", "MERGEABLE", false],
    ["DIRTY", "MERGEABLE", false],
    ["UNKNOWN", "MERGEABLE", false],
    ["HAS_HOOKS", "MERGEABLE", false],
    ["FUTURE_STATE", "MERGEABLE", false],
    ["CLEAN", "UNKNOWN", false],
    ["UNSTABLE", "CONFLICTING", false],
    ["CLEAN", "MERGEABLE", true],
    ["UNSTABLE", "MERGEABLE", true],
  ])("never merges directly for GitHub readiness %s/%s/draft=%s", async (mergeStateStatus, mergeable, isDraft) => {
    const value = harness();
    Object.assign(value.readiness, { mergeStateStatus, mergeable, isDraft });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", { pullRequest: 40 }))
      .resolves.toEqual(expect.objectContaining({ immediatelyMergeable: false }));
  });

  it.each([
    null,
    { repository: null },
    { repository: { pullRequest: null } },
    { repository: { pullRequest: {} } },
    ...[
      { headRefOid: "short" }, { mergeable: "FUTURE" }, { mergeStateStatus: "" }, { isDraft: undefined },
    ].map((fields) => ({ repository: { pullRequest: {
      headRefOid: "a".repeat(40), mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", isDraft: false, ...fields,
    } } })),
  ])("fails closed on incomplete authoritative readiness %j", async (response) => {
    const value = harness();
    const original = value.graphql.getMockImplementation()!;
    value.graphql.mockImplementation((query: string) => query.includes("DeploymentPullRequestReadiness") ? response : original(query));
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", { pullRequest: 40 });
    expect(result.immediatelyMergeable).toBe(false);
    expect(result.mergeQueueObservationProblems).toEqual([
      expect.objectContaining({ area: "workflow-contract", message: expect.stringContaining("incomplete pull-request") }),
    ]);
  });

  it("fails closed without leaking a readiness provider error", async () => {
    const value = harness();
    const original = value.graphql.getMockImplementation()!;
    value.graphql.mockImplementation((query: string) => {
      if (query.includes("DeploymentPullRequestReadiness")) throw new Error("secret provider diagnostics");
      return original(query);
    });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", { pullRequest: 40 });
    expect(result.immediatelyMergeable).toBe(false);
    expect(result.mergeQueueObservationProblems).toEqual([
      { area: "workflow-contract", message: "GitHub pull-request merge readiness could not be inspected." },
    ]);
  });

  it("treats an unprotected branch as non-strict", async () => {
    const value = harness();
    value.repos.getBranchProtection.mockRejectedValue({ status: 404 });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "develop", "token"))
      .resolves.toEqual(expect.objectContaining({
        requiresStrictStatusChecks: false, mergeQueueRequired: false, mergeQueueObservationProblems: [],
      }));
  });

  it("enables merge-commit auto-merge through GraphQL", async () => {
    const value = harness();
    await value.pullRequests.enableAutoMerge("owner", "repo", "PR_node", "a".repeat(40), "token");
    expect(value.graphql).toHaveBeenCalledWith(expect.stringContaining("enablePullRequestAutoMerge"), expect.objectContaining({ pullRequestId: "PR_node", expectedHeadOid: "a".repeat(40) }));
  });

  it.each([undefined, {}, { enablePullRequestAutoMerge: null },
    { enablePullRequestAutoMerge: { pullRequest: null } },
    { enablePullRequestAutoMerge: { pullRequest: { id: "wrong" } } },
  ])("requires native auto-merge acknowledgement for the same PR: %j", async (response) => {
    const value = harness(); value.graphql.mockResolvedValue(response);
    await expect(value.pullRequests.enableAutoMerge("owner", "repo", "PR_node", "a".repeat(40), "token"))
      .rejects.toEqual(expect.objectContaining({code:"provider.contract-invalid", action:"enable-auto-merge", readinessChanged:false}));
  });

  it("maps a native clean rejection without losing its safe action", async () => {
    const value = harness(); value.graphql.mockRejectedValue({ errors:[{type:"UNPROCESSABLE",path:["enablePullRequestAutoMerge"],message:"Pull request Pull request is in clean status"}] });
    await expect(value.pullRequests.enableAutoMerge("owner", "repo", "PR_node", "a".repeat(40), "token"))
      .rejects.toEqual(expect.objectContaining({code:"provider.conflict",action:"enable-auto-merge",readinessChanged:true}));
  });

  it("maps a REST readiness rejection into one reinspection opportunity", async () => {
    const value = harness(); value.pulls.merge.mockRejectedValue({status:405, message:"secret request payload"});
    await expect(value.pullRequests.mergePullRequest("owner", "repo", 40, "a".repeat(40), "token"))
      .rejects.toEqual(expect.objectContaining({code:"provider.conflict",action:"merge",readinessChanged:true,
        message:"GitHub rejected merge (readiness-changed; HTTP 405)."}));
  });

  it.each([undefined,"", "not-a-sha"])("rejects incomplete merge success receipts: %j", async (sha) => {
    const value = harness(); value.pulls.merge.mockResolvedValue({data:{merged:true,sha}});
    await expect(value.pullRequests.mergePullRequest("owner", "repo", 40, "a".repeat(40), "token"))
      .rejects.toEqual(expect.objectContaining({code:"provider.contract-invalid",readinessChanged:false}));
  });

  it("enqueues a managed PR through GraphQL", async () => {
    const value = harness();
    await value.pullRequests.enqueuePullRequest("owner", "repo", "PR_node", "a".repeat(40), "token");
    expect(value.graphql).toHaveBeenCalledWith(expect.stringContaining("expectedHeadOid"), expect.objectContaining({
      pullRequestId: "PR_node",
      expectedHeadOid: "a".repeat(40),
    }));
  });

  it("rejects partial queue-membership and enqueue responses", async () => {
    const membership = harness();
    membership.graphql.mockResolvedValue({ node: {} });
    await expect(membership.pullRequests.isPullRequestQueued("owner", "repo", "PR_node", "token"))
      .rejects.toThrow("no authoritative merge-queue membership");

    const enqueue = harness();
    enqueue.graphql.mockResolvedValue({ enqueuePullRequest: {} });
    await expect(enqueue.pullRequests.enqueuePullRequest("owner", "repo", "PR_node", "a".repeat(40), "token"))
      .rejects.toThrow("did not confirm");
  });

  it("detects strict checks and merge queue from effective rulesets without classic protection", async () => {
    const value = harness();
    value.repos.getBranchProtection.mockRejectedValue({ status: 404 });
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: { strict_required_status_checks_policy: true, required_status_checks: [] } },
    ] });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({ mergeQueueRequired: true, requiresStrictStatusChecks: true }));
  });

  it("verifies a required GitHub Actions check on both target and candidate workflow trees", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    value.graphql.mockImplementation((graphqlQuery: string) => {
      if (graphqlQuery.includes("DeploymentWorkflowContracts")) {
        return { repository: { object: { entries: [workflowEntry(supportedWorkflow)] } } };
      }
      return { repository: { ref: { id: "target-ref" }, mergeQueue: null } };
    });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", {
      candidateHeadSha: "a".repeat(40),
    });
    expect(result.mergeQueueProducers).toEqual([
      expect.objectContaining({ name: "CI Check", support: "supported", integrationId: 15368 }),
    ]);
    expect(value.graphql).toHaveBeenCalledWith(expect.stringContaining("DeploymentWorkflowContracts"),
      expect.objectContaining({ expression: "master:.github/workflows" }));
    expect(value.graphql).toHaveBeenCalledWith(expect.stringContaining("DeploymentWorkflowContracts"),
      expect.objectContaining({ expression: `${"a".repeat(40)}:.github/workflows` }));
  });

  it("reports a GitHub Actions check as unsupported when its workflow omits merge_group", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [workflowEntry("jobs:\n  check:\n    name: CI Check\n    runs-on: ubuntu-latest\n")] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({
        mergeQueueProducers: [expect.objectContaining({ name: "CI Check", support: "unsupported" })],
      }));
  });

  it("leaves a non-GitHub Actions required check unknown for exact attestation", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "External CI", integration_id: 999 }],
      } },
    ] });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({
        mergeQueueProducers: [expect.objectContaining({ name: "External CI", integrationId: 999, support: "unknown" })],
      }));
  });

  it("records an observation problem when effective rules cannot be read", async () => {
    const value = harness();
    value.request.mockRejectedValue({ status: 403, message: "Forbidden github_pat_abcdefghijklmnopqrstuvwxyz123456" });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems).toEqual([
      expect.objectContaining({ area: "effective-rules", message: expect.stringContaining("provider request failed") }),
    ]);
    expect(result.mergeQueueObservationProblems[0].message).not.toContain("Forbidden");
    expect(result.mergeQueueObservationProblems[0].message).not.toContain("github_pat_");
    expect(result.mergeQueueObservationProblems[0].message).not.toContain("github_pat_");
  });

  it("treats malformed and oversized effective-rule responses as unknown policy", async () => {
    for (const response of [
      { data: {} },
      { data: [null] },
      { data: Array.from({ length: 1_001 }, () => ({ type: "pull_request" })) },
    ]) {
      const value = harness();
      value.request.mockResolvedValue(response);
      const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
      expect(result.mergeQueueObservationProblems).toEqual([
        expect.objectContaining({ area: "effective-rules" }),
      ]);
    }
  });

  it.each([
    [{}],
    [{ type: "required_status_checks" }],
    [{ type: "required_status_checks", parameters: { required_status_checks: [null] } }],
    [{ type: "required_status_checks", parameters: {
      strict_required_status_checks_policy: "yes",
      required_status_checks: [],
    } }],
    [{ type: "workflows" }],
    [{ type: "workflows", parameters: { workflows: [null] } }],
  ])("keeps malformed effective rule entries unknown: %p", async (rule) => {
    const value = harness();
    value.request.mockResolvedValue({ data: [rule] });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "effective-rules", message: expect.stringContaining("invalid") }),
    ]));
  });

  it("fails closed when the candidate head is not a full SHA", async () => {
    const value = harness();
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", {
      candidateHeadSha: "main",
    });
    expect(result.mergeQueueObservationProblems).toEqual([
      expect.objectContaining({ area: "workflow-contract", message: expect.stringContaining("candidate head SHA is invalid") }),
    ]);
  });

  it("fails closed when the pull request head moves during final readiness inspection", async () => {
    const value = harness();
    Object.assign(value.readiness, { headRefOid: "b".repeat(40), mergeStateStatus: "CLEAN" });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token", {
      pullRequest: 40,
      candidateHeadSha: "a".repeat(40),
    });
    expect(result.mergeQueueObservationProblems).toEqual([
      expect.objectContaining({ area: "workflow-contract", message: expect.stringContaining("head changed") }),
    ]);
    expect(result.immediatelyMergeable).toBe(false);
  });

  it("treats partial classic policy responses as unknown", async () => {
    const invalidProtection = harness();
    invalidProtection.repos.getBranchProtection.mockResolvedValue({ data: null });
    const protectionResult = await invalidProtection.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(protectionResult.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("invalid classic") }),
    ]));

    const missingTargetRef = harness();
    missingTargetRef.graphql.mockResolvedValue({ repository: {} });
    const missingTargetResult = await missingTargetRef.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(missingTargetResult.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("no target ref") }),
    ]));

    const unprotectedQueue = harness();
    unprotectedQueue.graphql.mockResolvedValue({ repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    await expect(unprotectedQueue.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({ mergeQueueRequired: false }));

    const missingQueueRule = harness();
    missingQueueRule.graphql.mockResolvedValue({ repository: { ref: { id: "target-ref" } } });
    const queueResult = await missingQueueRule.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(queueResult.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("omitted") }),
    ]));

    const malformedQueueRule = harness();
    malformedQueueRule.graphql.mockResolvedValue({ repository: {
      ref: { id: "target-ref" }, mergeQueue: { id: 42 },
    } });
    const malformedQueueResult = await malformedQueueRule.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(malformedQueueResult.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("invalid branch merge-queue") }),
    ]));

    const malformedChecks = harness();
    malformedChecks.repos.getBranchProtection.mockResolvedValue({ data: {
      required_status_checks: {
        strict: "true",
        checks: [{ context: "CI Check", app_id: "15368" }],
      },
    } });
    malformedChecks.request.mockResolvedValue({ data: [{ type: "merge_queue" }] });
    const malformedResult = await malformedChecks.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(malformedResult.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("invalid required status check") }),
    ]));
  });

  it.each([
    [],
    { checks: {} },
    { checks: [null] },
    { contexts: {} },
  ])("keeps malformed classic status-check shapes unknown: %p", async (requiredStatusChecks) => {
    const value = harness();
    value.repos.getBranchProtection.mockResolvedValue({ data: {
      required_status_checks: requiredStatusChecks,
    } });
    value.request.mockResolvedValue({ data: [{ type: "merge_queue" }] });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("invalid required status check") }),
    ]));
  });

  it("records independent classic protection and merge-queue observation failures", async () => {
    const value = harness();
    value.repos.getBranchProtection.mockRejectedValue({ status: 403, message: "Protection forbidden" });
    value.graphql.mockRejectedValue({ status: 502, message: "GraphQL unavailable" });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("provider request failed") }),
      expect.objectContaining({ area: "classic-protection", message: expect.stringContaining("provider request failed") }),
    ]));
  });

  it("maps a classic any-source context to an exact unknown producer identity", async () => {
    const value = harness();
    value.repos.getBranchProtection.mockResolvedValue({ data: {
      required_status_checks: { strict: true, contexts: ["Legacy CI"] },
    } });
    value.request.mockResolvedValue({ data: [{ type: "merge_queue" }] });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers).toEqual([
      expect.objectContaining({ name: "Legacy CI", integrationId: "any", support: "unknown" }),
    ]);
    expect(value.apps.getBySlug).not.toHaveBeenCalled();
  });

  it("deduplicates a classic context already represented by an exact check", async () => {
    const value = harness();
    value.repos.getBranchProtection.mockResolvedValue({ data: {
      required_status_checks: {
        checks: [{ context: "Legacy CI", app_id: null }],
        contexts: ["Legacy CI"],
      },
    } });
    value.request.mockResolvedValue({ data: [{ type: "merge_queue" }] });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers).toEqual([
      expect.objectContaining({ name: "Legacy CI", integrationId: "any", support: "unknown" }),
    ]);
  });

  it("fails producer identity closed when the GitHub Actions app cannot be resolved", async () => {
    const value = harness();
    value.apps.getBySlug.mockRejectedValue(new Error("app lookup unavailable"));
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers).toEqual([
      expect.objectContaining({ support: "unknown", reason: expect.stringContaining("provider request failed") }),
    ]);
  });

  it("records an unavailable workflow tree as an observation problem", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: null } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems).toEqual([
      expect.objectContaining({ area: "workflow-contract", message: expect.stringContaining("no valid .github/workflows tree") }),
    ]);
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({ support: "unknown" }));
  });

  it("bounds the number of workflow entries inspected", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: Array.from({ length: 501 }, () => workflowEntry("jobs: {}")) } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems[0].message).toContain("more than 500 workflow entries");
  });

  it("keeps malformed and oversized workflow definitions explicit instead of matching them", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [
        workflowEntry("jobs: [", "malformed.yml"),
        { ...workflowEntry("jobs: {}", "large.yml"), object: { text: "jobs: {}", byteSize: 1_000_001, isBinary: false } },
        { name: "binary.yml", type: "blob", object: { text: "jobs: {}", byteSize: 8, isBinary: true } },
        { name: "notes.txt", type: "blob", object: { text: "ignored", byteSize: 7, isBinary: false } },
      ] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({
      support: "unknown",
      reason: expect.stringContaining("2 workflow file(s) could not be parsed"),
    }));
  });

  it("uses a literal job id as the check name when the job has no display name", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "ci-check", integration_id: 15368 }],
      } },
    ] });
    const content = "on:\n  merge_group:\n    types: checks_requested\njobs:\n  ci-check:\n    runs-on: ubuntu-latest\n";
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [workflowEntry(content)] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({
        mergeQueueProducers: [expect.objectContaining({ name: "ci-check", support: "supported" })],
      }));
  });

  it.each([
    "on: merge_group",
    "on: [pull_request, merge_group]",
    "on:\n  merge_group:",
    "on:\n  merge_group: {}",
  ])("accepts a valid unfiltered merge_group trigger: %s", async (trigger) => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    const content = `${trigger}\njobs:\n  check:\n    name: CI Check\n    runs-on: ubuntu-latest\n`;
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [workflowEntry(content)] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({ support: "supported" }));
  });

  it.each([
    ["a missing merge_group trigger", "on:\n  pull_request:\njobs:\n  check:\n    name: CI Check\n", "unsupported"],
    ["an invalid merge_group trigger", "on:\n  merge_group: false\njobs:\n  check:\n    name: CI Check\n", "unsupported"],
    ["a non-object jobs value", "on: merge_group\njobs: []\n", "unknown"],
  ])("handles %s without claiming support", async (_case, content, support) => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [workflowEntry(content)] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({ support }));
  });

  it("keeps matrix job check names unknown instead of claiming a static match", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    const content = [
      "on:",
      "  merge_group:",
      "jobs:",
      "  check:",
      "    name: CI Check",
      "    strategy:",
      "      matrix:",
      "        node: [20, 22]",
      "    runs-on: ubuntu-latest",
    ].join("\n");
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [workflowEntry(content)] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({
      support: "unknown",
      reason: expect.stringContaining("No exact static workflow job"),
    }));
  });

  it.each([
    ["dynamic", "    name: \"${{ github.job }}\"\n    runs-on: ubuntu-latest"],
    ["reusable", "    name: CI Check\n    uses: owner/shared/.github/workflows/ci.yml@main"],
  ])("keeps %s job names unknown", async (_kind, jobDefinition) => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: {
        required_status_checks: [{ context: "CI Check", integration_id: 15368 }],
      } },
    ] });
    const content = `on:\n  merge_group:\njobs:\n  check:\n${jobDefinition}\n`;
    value.graphql.mockImplementation((graphqlQuery: string) => graphqlQuery.includes("DeploymentWorkflowContracts")
      ? { repository: { object: { entries: [workflowEntry(content)] } } }
      : { repository: { ref: { id: "target-ref" }, mergeQueue: null } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({ support: "unknown" }));
  });

  it("verifies an exact required workflow rule", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "workflows", parameters: { workflows: [
        { path: ".github/workflows/required.yml", repository_id: 100, ref: "master" },
      ] } },
    ] });
    value.repos.getContent.mockResolvedValue({ data: workflowContent(supportedWorkflow) });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({
        mergeQueueProducers: [expect.objectContaining({
          kind: "workflow",
          path: ".github/workflows/required.yml",
          support: "supported",
        })],
      }));
  });

  it("reports an exact required workflow without merge-group support as unsupported", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "workflows", parameters: { workflows: [
        { path: ".github/workflows/required.yml", repository_id: 100 },
      ] } },
    ] });
    value.repos.getContent.mockResolvedValue({ data: workflowContent("on: pull_request\njobs: {}\n") });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({
        mergeQueueProducers: [expect.objectContaining({
          kind: "workflow",
          support: "unsupported",
          reason: expect.stringContaining("does not handle merge_group"),
        })],
      }));
  });

  it.each([
    [null, "one workflow file"],
    [{ encoding: "base64", size: 4, content: "***=" }, "valid bounded base64"],
    [{ encoding: "utf-8", size: 4, content: "test" }, "content is unavailable"],
    [{ encoding: "base64", content: Buffer.from("jobs: {}", "utf8").toString("base64") }, "size metadata is unavailable"],
    [{ encoding: "base64", size: 1_000_001, content: "" }, "1 MB inspection limit"],
    [{ encoding: "base64", size: 1_000_000, content: Buffer.alloc(1_000_001).toString("base64") }, "1 MB inspection limit"],
    [{ encoding: "base64", size: 99, content: Buffer.from("jobs: {}", "utf8").toString("base64") }, "does not match"],
    [{ encoding: "base64", size: 2, content: "/+4=" }, "valid UTF-8"],
    [workflowContent("[]\n"), "YAML must be an object"],
  ])("keeps invalid required-workflow content unknown: %s", async (content, reason) => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "workflows", parameters: { workflows: [
        { path: ".github/workflows/required.yml", repository_id: 100 },
      ] } },
    ] });
    value.repos.getContent.mockResolvedValue({ data: content });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({
      support: "unknown",
      reason: expect.stringContaining(reason),
    }));
  });

  it("fails closed on malformed required-workflow rule entries without inventing an identity", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "workflows", parameters: { workflows: [
        { path: ".github/workflows/missing-id.yml" },
        { path: ".github/workflows/invalid-id.yml", repository_id: -1 },
      ] } },
    ] });
    await expect(value.targetRules.getTargetCapabilities("owner", "repo", "master", "token"))
      .resolves.toEqual(expect.objectContaining({
        mergeQueueProducers: [],
        mergeQueueObservationProblems: [expect.objectContaining({
          area: "effective-rules",
          message: expect.stringContaining("invalid required workflow"),
        })],
      }));
  });

  it("fails closed on malformed required status-check identities", async () => {
    const value = harness();
    value.request.mockResolvedValue({ data: [
      { type: "merge_queue" },
      { type: "required_status_checks", parameters: { required_status_checks: [
        { context: "", integration_id: 15368 },
        { context: "CI Check", integration_id: -1 },
      ] } },
    ] });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueObservationProblems).toEqual([
      expect.objectContaining({ area: "effective-rules", message: expect.stringContaining("invalid required status check") }),
    ]);
  });

  it("resolves and verifies a required workflow from another repository", async () => {
    const value = harness();
    value.request.mockImplementation((route: string) => route.includes("/rules/branches/")
      ? { data: [
        { type: "merge_queue" },
        { type: "workflows", parameters: { workflows: [
          { path: ".github/workflows/required.yml", repository_id: 200, sha: "b".repeat(40) },
        ] } },
      ] }
      : { data: { full_name: "shared/policies" } });
    value.repos.getContent.mockResolvedValue({ data: workflowContent(supportedWorkflow) });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({ support: "supported" }));
    expect(value.repos.getContent).toHaveBeenCalledWith(expect.objectContaining({
      owner: "shared", repo: "policies", ref: "b".repeat(40),
    }));
  });

  it("keeps a required workflow unknown when an external repository has no identity", async () => {
    const value = harness();
    value.request.mockImplementation((route: string) => route.includes("/rules/branches/")
      ? { data: [
        { type: "merge_queue" },
        { type: "workflows", parameters: { workflows: [
          { path: ".github/workflows/required.yml", repository_id: 200 },
        ] } },
      ] }
      : { data: {} });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({
      support: "unknown",
      reason: expect.stringContaining("repository identity is unavailable"),
    }));
  });

  it.each([
    ["../unsafe.yml", 100, "unsafe or unsupported"],
    [".github/workflows/required.yml", 200, "repository identity is unavailable"],
  ])("leaves an uninspectable required workflow unknown", async (path, repositoryId, reason) => {
    const value = harness();
    value.request.mockImplementation((route: string) => route.includes("/rules/branches/")
      ? { data: [
        { type: "merge_queue" },
        { type: "workflows", parameters: { workflows: [{ path, repository_id: repositoryId }] } },
      ] }
      : { data: { full_name: "invalid/name/shape" } });
    const result = await value.targetRules.getTargetCapabilities("owner", "repo", "master", "token");
    expect(result.mergeQueueProducers[0]).toEqual(expect.objectContaining({
      support: "unknown", reason: expect.stringContaining(reason),
    }));
  });

  it.each([
    [{ node: { mergeQueueEntry: { id: "MQE_1" } } }, true],
    [{ node: { mergeQueueEntry: null } }, false],
  ])("reads merge queue membership idempotently", async (response, expected) => {
    const value = harness();
    value.graphql.mockResolvedValue(response);
    await expect(value.pullRequests.isPullRequestQueued("owner", "repo", "PR_node", "token")).resolves.toBe(expected);
  });

  it("rejects a merge that GitHub did not perform", async () => {
    const value = harness();
    value.pulls.merge.mockResolvedValue({ data: { merged: false, message: "checks pending" } });
    await expect(value.pullRequests.mergePullRequest("owner", "repo", 40, "a".repeat(40), "token")).rejects.toEqual(expect.objectContaining({code:"provider.contract-invalid"}));
  });

  it("returns the merge SHA after GitHub performs the merge", async () => {
    const value = harness();
    value.pulls.merge.mockResolvedValue({ data: { merged: true, sha: "c".repeat(40) } });
    await expect(value.pullRequests.mergePullRequest("owner", "repo", 40, "a".repeat(40), "token")).resolves.toBe("c".repeat(40));
    expect(value.pulls.merge).toHaveBeenCalledWith({
      owner: "owner", repo: "repo", pull_number: 40, merge_method: "merge", sha: "a".repeat(40),
    });
  });

  it("propagates GitHub's rejection when the head changes after readiness inspection", async () => {
    const value = harness();
    const conflict = Object.assign(new Error("Head branch was modified"), { status: 409 });
    value.pulls.merge.mockRejectedValue(conflict);
    await expect(value.pullRequests.mergePullRequest("owner", "repo", 40, "a".repeat(40), "token")).rejects.toEqual(expect.objectContaining({code:"provider.conflict", action:"merge", readinessChanged:false}));
    expect(value.pulls.merge).toHaveBeenCalledTimes(1);
    expect(value.graphql).not.toHaveBeenCalled();
  });

  it("returns an exact merge base and rejects a missing one", async () => {
    const value = harness();
    value.repos.compareCommits.mockResolvedValueOnce({ data: { merge_base_commit: { sha: "a".repeat(40) } } });
    await expect(value.gitRepository.getMergeBaseSha("owner", "repo", "master", "release/3.4.0", "token"))
      .resolves.toBe("a".repeat(40));
    value.repos.compareCommits.mockResolvedValueOnce({ data: {} });
    await expect(value.gitRepository.getMergeBaseSha("owner", "repo", "master", "release/3.4.0", "token"))
      .rejects.toThrow("no merge base");
  });

  it("verifies reachability from the merge base", async () => {
    const value = harness();
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "a".repeat(40) } } });
    await expect(value.gitRepository.isCommitReachable("owner", "repo", "master", "a".repeat(40), "token")).resolves.toBe(true);
  });

  it("creates a missing reconciliation ref at an exact SHA", async () => {
    const value = harness();
    value.git.getRef.mockRejectedValue({ status: 404 });
    await value.gitRepository.createOrVerifyBranch("owner", "repo", "sync/release", "a".repeat(40), "token");
    expect(value.git.createRef).toHaveBeenCalledWith({ owner: "owner", repo: "repo", ref: "refs/heads/sync/release", sha: "a".repeat(40) });
  });

  it("blocks an existing reconciliation ref at another SHA", async () => {
    const value = harness();
    value.git.getRef.mockResolvedValue({ data: { object: { sha: "b".repeat(40) } } });
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "b".repeat(40) } } });
    await expect(value.gitRepository.createOrVerifyBranch("owner", "repo", "sync/release", "a".repeat(40), "token"))
      .rejects.toThrow("different SHA");
  });

  it("merges the trusted source SHA into an ephemeral branch", async () => {
    const value = harness();
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "f".repeat(40) } } });
    value.repos.merge.mockResolvedValue({ data: { sha: "c".repeat(40) } });
    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", "a".repeat(40), "token"))
      .resolves.toBe("c".repeat(40));
  });

  it("rejects a branch merge response without a commit receipt", async () => {
    const value = harness();
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "f".repeat(40) } } });
    value.repos.merge.mockResolvedValue({ data: {} });
    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", "a".repeat(40), "token"))
      .rejects.toThrow("Could not reconcile");
  });

  it("accepts a no-content merge only after a stable immutable-head source proof", async () => {
    const value = harness();
    const source = "a".repeat(40);
    const current = "c".repeat(40);
    value.git.getRef.mockResolvedValueOnce({ data: { object: { sha: "e".repeat(40) } } })
      .mockResolvedValue({ data: { object: { sha: current } } });
    value.repos.compareCommits.mockResolvedValueOnce({ data: { merge_base_commit: { sha: "f".repeat(40) } } })
      .mockResolvedValueOnce({ data: { merge_base_commit: { sha: source } } });
    value.repos.merge.mockResolvedValue({ status: 204, data: {} });
    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", source, "token"))
      .resolves.toBe(current);
    expect(value.repos.compareCommits).toHaveBeenLastCalledWith({
      owner: "owner", repo: "repo", base: source, head: current,
    });
    expect(value.git.getRef).toHaveBeenCalledTimes(3);
  });

  it("refuses a no-content merge without stable source reachability", async () => {
    const value = harness();
    const source = "a".repeat(40);
    value.git.getRef.mockResolvedValueOnce({ data: { object: { sha: "e".repeat(40) } } })
      .mockResolvedValue({ data: { object: { sha: "c".repeat(40) } } });
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "f".repeat(40) } } });
    value.repos.merge.mockResolvedValue({ status: 204, data: {} });
    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", source, "token"))
      .rejects.toMatchObject({ code: "provider.conflict", retryable: true });
  });

  it("refuses a no-content merge when the sync ref moves during readback", async () => {
    const value = harness();
    const source = "a".repeat(40);
    value.git.getRef.mockResolvedValueOnce({ data: { object: { sha: "e".repeat(40) } } })
      .mockResolvedValueOnce({ data: { object: { sha: "c".repeat(40) } } })
      .mockResolvedValueOnce({ data: { object: { sha: "d".repeat(40) } } });
    value.repos.compareCommits.mockResolvedValueOnce({ data: { merge_base_commit: { sha: "f".repeat(40) } } })
      .mockResolvedValueOnce({ data: { merge_base_commit: { sha: source } } });
    value.repos.merge.mockResolvedValue({ status: 204, data: {} });
    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", source, "token"))
      .rejects.toMatchObject({ code: "provider.conflict", retryable: true });
  });

  it("reuses an advanced sync branch that still contains its target base", async () => {
    const value = harness();
    value.git.getRef.mockResolvedValue({ data: { object: { sha: "e".repeat(40) } } });
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "a".repeat(40) } } });
    await expect(value.gitRepository.createOrVerifyBranch("owner", "repo", "sync/release", "a".repeat(40), "token")).resolves.toBeUndefined();
    expect(value.git.createRef).not.toHaveBeenCalled();
  });

  it("does not re-merge a source already reachable from a sync branch", async () => {
    const value = harness();
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "a".repeat(40) } } });
    value.git.getRef.mockResolvedValue({ data: { object: { sha: "e".repeat(40) } } });
    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", "a".repeat(40), "token"))
      .resolves.toBe("e".repeat(40));
    expect(value.repos.merge).not.toHaveBeenCalled();
  });

  it("does not return an unrelated head observed after a mutable-branch reachability check", async () => {
    const value = harness();
    const source = "a".repeat(40);
    const unrelatedHead = "e".repeat(40);
    const mergedHead = "c".repeat(40);
    value.git.getRef.mockResolvedValue({ data: { object: { sha: unrelatedHead } } });
    value.repos.compareCommits.mockImplementation(async ({ head }: { head: string }) => ({
      data: { merge_base_commit: { sha: head === "sync/release" ? source : "f".repeat(40) } },
    }));
    value.repos.merge.mockResolvedValue({ data: { sha: mergedHead } });

    await expect(value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", source, "token"))
      .resolves.toBe(mergedHead);
    expect(value.repos.compareCommits).toHaveBeenCalledWith({
      owner: "owner", repo: "repo", base: source, head: unrelatedHead,
    });
    expect(value.repos.merge).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "invalid credential", cause: { status: 401 }, code: "authorization.credential-invalid", retryable: false },
    { name: "permission denied", cause: { status: 403 }, code: "authorization.denied", retryable: false },
    { name: "secondary rate limit", cause: { status: 403, response: { headers: { "retry-after": "60" } } }, code: "provider.rate-limited", retryable: true },
    { name: "merge conflict", cause: { status: 409 }, code: "provider.conflict", retryable: true },
    { name: "invalid request", cause: { status: 400 }, code: "provider.contract-invalid", retryable: false },
    { name: "missing resource", cause: { status: 404 }, code: "provider.not-found", retryable: false },
    { name: "invalid contract", cause: { status: 422 }, code: "provider.contract-invalid", retryable: false },
    { name: "rate limit", cause: { status: 429 }, code: "provider.rate-limited", retryable: true },
    { name: "provider unavailable", cause: { status: 503 }, code: "provider.unavailable", retryable: true },
    { name: "unknown transport", cause: new Error("private provider response"), code: "provider.unavailable", retryable: true },
  ])("classifies a GitHub branch merge $name without exposing provider text", async ({ cause, code, retryable }) => {
    const value = harness();
    value.repos.compareCommits.mockResolvedValue({ data: { merge_base_commit: { sha: "f".repeat(40) } } });
    value.repos.merge.mockRejectedValue(cause);
    const error = await value.gitRepository.mergeCommitIntoBranch("owner", "repo", "sync/release", "a".repeat(40), "token")
      .then(() => undefined, cause => cause);
    expect(error).toMatchObject({ code, retryable });
    expect(error.message).toContain("sync/release");
    if (code === "provider.conflict") expect(error.message).toContain("create its managed PR before review and merge");
    expect(error.message).not.toContain("private provider response");
    expect(value.git.createRef).not.toHaveBeenCalled();
    expect(value.git.deleteRef).not.toHaveBeenCalled();
  });

  it("deletes a branch idempotently when it is already absent", async () => {
    const value = harness();
    value.git.getRef.mockRejectedValue({ status: 404 });
    await expect(value.gitRepository.deleteBranch("owner", "repo", "sync/release", "a".repeat(40), "token")).resolves.toBeUndefined();
    expect(value.git.deleteRef).not.toHaveBeenCalled();
  });

  it("refuses to delete a branch that moved after its cleanup receipt", async () => {
    const value = harness();
    value.git.getRef.mockResolvedValue({ data: { object: { sha: "b".repeat(40) } } });
    await expect(value.gitRepository.deleteBranch("owner", "repo", "sync/release", "a".repeat(40), "token"))
      .rejects.toThrow("refusing cleanup");
    expect(value.git.deleteRef).not.toHaveBeenCalled();
  });

  it("filters active branches by the configured tree", async () => {
    const value = harness();
    value.paginate.mockResolvedValue([{ name: "release/3.5.0" }, { name: "feature/x" }]);
    await expect(value.gitRepository.listBranches("owner", "repo", "release", "token")).resolves.toEqual(["release/3.5.0"]);
  });
});
