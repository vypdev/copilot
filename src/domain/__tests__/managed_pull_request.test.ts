import {
  buildManagedPullRequestMarker,
  classifyManagedPullRequestMarker,
  isManagedPullRequestOwnedByOperation,
  matchesManagedPullRequestNativeSource,
  isSafeOperationId,
  parseManagedPullRequestMarker,
} from "../managed_pull_request";
import { deploymentOperationFixture } from '../../testing/deployment_operation_fixture';

describe("managed pull request identity", () => {
  it("round-trips a promotion marker", () => {
    const marker = buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "promotion", issue: 355 });
    expect(parseManagedPullRequestMarker(marker)).toEqual({ operationId: "operation-12345678", phase: "promotion", issue: 355 });
  });

  it("round-trips a reconciliation marker embedded in prose", () => {
    const marker = buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "reconciliation", issue: 355 });
    expect(parseManagedPullRequestMarker(`Visible body\n\n${marker}`)?.phase).toBe("reconciliation");
  });

  it("classifies a single valid deployment marker without changing its identity", () => {
    const marker = buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "reconciliation", issue: 355 });
    expect(classifyManagedPullRequestMarker(`Visible body\n\n${marker}`)).toEqual({ kind: "valid", identity: {
      operationId: "operation-12345678", phase: "reconciliation", issue: 355,
    } });
  });

  it.each([
    '<!-- copilot-deployment operation-id="operation-12345678" phase="publish" issue="355" -->',
    '<!-- copilot-deployment operation-id="operation-12345678" phase="reconciliation" issue="0" -->',
    '<!-- copilot-deployment malformed -->',
    'Description\n<!-- copilot-deployment',
    `${buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "promotion", issue: 355 })}\n<!-- copilot-deployment`,
    `${buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "promotion", issue: 355 })}\n${buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "reconciliation", issue: 355 })}`,
  ])("fails closed on a malformed or duplicate deployment marker", body => {
    expect(classifyManagedPullRequestMarker(body)).toEqual({ kind: "invalid" });
  });

  it.each([
    '<!-- copilot-deployment-publication operation-id="operation-12345678" production-sha="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" -->',
    '<!-- copilot-deployment-dashboard operation-id="operation-12345678" issue="355" -->',
    '<!-- copilot-deployment-milestone operation-id="operation-12345678" name="published" -->',
  ])("keeps a distinct deployment marker outside the managed PR guard", body => {
    const identity = { operationId: "operation-12345678", phase: "promotion" as const, issue: 355 };
    expect(classifyManagedPullRequestMarker(body)).toEqual({ kind: "absent" });
    expect(classifyManagedPullRequestMarker(`${body}\n${buildManagedPullRequestMarker(identity)}`))
      .toEqual({ kind: "valid", identity });
  });

  it("keeps an ordinary PR outside the deployment marker guard", () => {
    expect(classifyManagedPullRequestMarker("Ordinary PR description")).toEqual({ kind: "absent" });
  });

  it.each([null, undefined])("treats a missing PR body as an absent marker", body => {
    expect(classifyManagedPullRequestMarker(body)).toEqual({ kind: "absent" });
  });

  it("rejects a marker with an unknown phase", () => {
    expect(parseManagedPullRequestMarker('<!-- copilot-deployment operation-id="operation-12345678" phase="publish" issue="355" -->')).toBeUndefined();
  });

  it("rejects a zero issue", () => {
    expect(parseManagedPullRequestMarker('<!-- copilot-deployment operation-id="operation-12345678" phase="promotion" issue="0" -->')).toBeUndefined();
  });

  it("rejects an unsafe operation identifier on creation", () => {
    expect(() => buildManagedPullRequestMarker({ operationId: 'unsafe" --> @team', phase: "promotion", issue: 355 })).toThrow("invalid");
  });

  it("rejects an invalid issue on creation", () => {
    expect(() => buildManagedPullRequestMarker({ operationId: "operation-12345678", phase: "promotion", issue: -1 })).toThrow("invalid");
  });

  it.each(["operation-12345678", "abc_def.123", "12345678"])("accepts safe operation id %s", (value) => {
    expect(isSafeOperationId(value)).toBe(true);
  });

  it.each(["short", " leading-123", "bad/slash-123", "bad@mention-123"])("rejects unsafe operation id %s", (value) => {
    expect(isSafeOperationId(value)).toBe(false);
  });

  it('accepts only the promotion PR recorded by the current operation', () => {
    const marker = { operationId: 'operation-12345678', phase: 'promotion' as const, issue: 355 };
    const operation = deploymentOperationFixture({ promotionPullRequest: 10 });
    expect(isManagedPullRequestOwnedByOperation(marker, 10, operation)).toBe(true);
    expect(isManagedPullRequestOwnedByOperation(marker, 11, operation)).toBe(false);
    expect(isManagedPullRequestOwnedByOperation({ ...marker, operationId: 'operation-stale' }, 10, operation)).toBe(false);
    expect(isManagedPullRequestOwnedByOperation({ ...marker, issue: 10 }, 10, operation)).toBe(false);
  });

  it('accepts one exact reconciliation target but rejects a duplicated or unrelated PR', () => {
    const marker = { operationId: 'operation-12345678', phase: 'reconciliation' as const, issue: 355 };
    const target = { targetBranch: 'develop', sourceBranch: 'release/3.4.0', sourceSha: 'a'.repeat(40),
      pullRequest: 10, status: 'pending' as const };
    const operation = deploymentOperationFixture({ promotionPullRequest: 11, reconciliationTargets: [target] });
    expect(isManagedPullRequestOwnedByOperation(marker, 10, operation)).toBe(true);
    expect(isManagedPullRequestOwnedByOperation(marker, 11, operation)).toBe(false);
    expect(isManagedPullRequestOwnedByOperation(marker, 10, { ...operation, reconciliationTargets: [target, target] })).toBe(false);
    expect(isManagedPullRequestOwnedByOperation(marker, 0, operation)).toBe(false);
  });

  it('requires the native promotion PR to come from the automation principal and exact source branches', () => {
    const marker = { operationId: 'operation-12345678', phase: 'promotion' as const, issue: 355 };
    const operation = deploymentOperationFixture({ promotionPullRequest: 10 });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'VypBot', repository: 'owner/repo', headRepository: 'OWNER/REPO',
      headRef: 'release/3.4.0', headSha: 'a'.repeat(40), baseRef: 'master', releaseTree: 'release', hotfixTree: 'hotfix',
    })).toBe(true);
  });

  it('accepts a hotfix promotion from the configured hotfix branch tree', () => {
    const marker = { operationId: 'operation-12345678', phase: 'promotion' as const, issue: 355 };
    const operation = deploymentOperationFixture({ kind: 'hotfix', sourceBranch: 'hotfix/3.4.0', promotionPullRequest: 10 });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: 'hotfix/3.4.0', headSha: 'a'.repeat(40), baseRef: 'master', releaseTree: 'release', hotfixTree: 'hotfix',
    })).toBe(true);
  });

  it.each([
    ['release', 'release/3.4.0', 'ship', 'hotfix'],
    ['release', 'release/3.4.0', undefined, 'hotfix'],
    ['hotfix', 'hotfix/3.4.0', 'release', 'repair'],
  ] as const)('uses the recorded %s source branch when current tree settings change', (kind, sourceBranch, releaseTree, hotfixTree) => {
    const marker = { operationId: 'operation-12345678', phase: 'promotion' as const, issue: 355 };
    const operation = deploymentOperationFixture({ kind, sourceBranch, promotionPullRequest: 10 });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: sourceBranch, headSha: 'a'.repeat(40), baseRef: 'master', releaseTree, hotfixTree,
    })).toBe(true);
  });

  it('rejects a recorded promotion branch whose suffix does not match the operation version', () => {
    const marker = { operationId: 'operation-12345678', phase: 'promotion' as const, issue: 355 };
    const operation = deploymentOperationFixture({ sourceBranch: 'release/3.5.0', promotionPullRequest: 10 });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: 'release/3.5.0', headSha: 'a'.repeat(40), baseRef: 'master',
    })).toBe(false);
  });

  it('requires the native reconciliation PR to match its unique target branches', () => {
    const marker = { operationId: 'operation-12345678', phase: 'reconciliation' as const, issue: 355 };
    const operation = deploymentOperationFixture({ reconciliationTargets: [{ targetBranch: 'develop',
      sourceBranch: 'release/3.4.0', sourceSha: 'a'.repeat(40), pullRequest: 10, status: 'pending' }] });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: 'release/3.4.0', headSha: 'a'.repeat(40), baseRef: 'develop',
    })).toBe(true);
  });

  it('accepts the recorded sync head for a managed reconciliation PR', () => {
    const marker = { operationId: 'operation-12345678', phase: 'reconciliation' as const, issue: 355 };
    const operation = deploymentOperationFixture({ reconciliationTargets: [{ targetBranch: 'develop',
      sourceBranch: 'master', sourceSha: 'a'.repeat(40), syncBranch: 'sync/release-to-develop',
      syncSha: 'c'.repeat(40), pullRequest: 10, status: 'pending' }] });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: 'sync/release-to-develop', headSha: 'c'.repeat(40), baseRef: 'develop',
    })).toBe(true);
  });

  it.each([
    ['source head moved', undefined, 'a', 'b'],
    ['sync head moved', 'sync/release-to-develop', 'c', 'b'],
    ['native head missing', 'sync/release-to-develop', 'c', ''],
  ] as const)('rejects a reconciliation PR when its %s', (_case, syncBranch, recorded, actual) => {
    const marker = { operationId: 'operation-12345678', phase: 'reconciliation' as const, issue: 355 };
    const operation = deploymentOperationFixture({ reconciliationTargets: [{ targetBranch: 'develop',
      sourceBranch: 'release/3.4.0', sourceSha: 'a'.repeat(40),
      ...(syncBranch ? { syncBranch, syncSha: recorded.repeat(40) } : {}),
      pullRequest: 10, status: 'pending' }] });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: syncBranch ?? 'release/3.4.0', headSha: actual.repeat(40), baseRef: 'develop',
    })).toBe(false);
  });

  it('rejects the original source branch when reconciliation owns a separate sync head', () => {
    const marker = { operationId: 'operation-12345678', phase: 'reconciliation' as const, issue: 355 };
    const operation = deploymentOperationFixture({ reconciliationTargets: [{ targetBranch: 'develop',
      sourceBranch: 'master', sourceSha: 'a'.repeat(40), syncBranch: 'sync/release-to-develop',
      syncSha: 'c'.repeat(40), pullRequest: 10, status: 'pending' }] });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: 'master', headSha: 'a'.repeat(40), baseRef: 'develop',
    })).toBe(false);
  });

  it.each([
    ['foreign PR author', { authorLogin: 'alice' }],
    ['missing native PR author', { authorLogin: undefined }],
    ['missing automation identity', { botLogin: undefined }],
    ['fork source', { headRepository: 'fork/repo' }],
    ['wrong head branch', { headRef: 'feature/ordinary' }],
    ['wrong native head SHA', { headSha: 'b'.repeat(40) }],
    ['missing native head SHA', { headSha: '' }],
    ['wrong base branch', { baseRef: 'develop' }],
  ])('rejects a matching editable launcher snapshot with %s', (_name, change) => {
    const marker = { operationId: 'operation-12345678', phase: 'promotion' as const, issue: 355 };
    const operation = deploymentOperationFixture({ promotionPullRequest: 10 });
    expect(matchesManagedPullRequestNativeSource(marker, 10, operation, {
      authorLogin: 'vypbot', botLogin: 'vypbot', repository: 'owner/repo', headRepository: 'owner/repo',
      headRef: 'release/3.4.0', headSha: 'a'.repeat(40), baseRef: 'master', releaseTree: 'release', hotfixTree: 'hotfix', ...change,
    })).toBe(false);
  });
});
