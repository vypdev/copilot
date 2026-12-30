import {
  buildManagedPullRequestMarker,
  classifyManagedPullRequestMarker,
  isSafeOperationId,
  parseManagedPullRequestMarker,
} from "../managed_pull_request";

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
});
