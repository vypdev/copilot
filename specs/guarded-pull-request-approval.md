# Guarded Pull-Request Approval

- Status: Draft — local implementation in progress; controlled live evidence pending
- Date: 2026-09-17
- Catalog capability ID: `guarded-pull-request-approval`
- Last verified: not applicable; current-state evidence inspected 2026-12-16; live approval evidence remains pending
- Owners: Copilot product and engineering maintainers
- Scope: decide whether the workflow PAT's bot may submit one native GitHub approval for a verified pull-request revision, and explain every other outcome.
- Related issues/PRs: [#1092](https://github.com/vypdev/copilot/issues/1092) closes the exact Review Check acknowledgment gap; [#1097](https://github.com/vypdev/copilot/issues/1097) addresses executable provenance; [#1138](https://github.com/vypdev/copilot/issues/1138) requires a branch-protected Review before native approval; [#1167](https://github.com/vypdev/copilot/issues/1167) retains pending observer wakeups; the setup/doctor contract is in [the companion SDD](./guarded-pull-request-approval-setup-and-doctor.md).
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: #1140 still lacks a proved trusted required gate for both PR events and same-head comment rechecks; reviewers must approve the default risk boundary before rollout.

## 1. Executive summary

New setup installations default to `recommend` assessment mode and offer `guarded` approval explicitly. Copilot may submit a native `APPROVE` review only for an eligible human-authored, same-repository PR when independent CI, declared coverage evidence, complete Bugbot evidence, human review state, effective branch rules, and the current head all agree. Otherwise it publishes one intelligible recommendation or blocker. This is **not** auto-merge or an AI assertion of correctness. GitHub may count the bot's review toward a generic minimum approval count; teams requiring independent human review must enforce that separately through branch governance.

```text
PR/head changes -> independent checks and Bugbot finish -> trusted approval observer wakes
-> read current PR, effective rules, checks, coverage, findings, reviews
-> pure guarded decision -> re-read head/base and bot reviews
-> eligible: one APPROVE for that head; otherwise: one bounded explanation
-> later head/rule/evidence change: reevaluate, never reuse an old decision
```

The observer runs trusted default-branch code and never checks out or executes PR-head code. The approval operation uses the workflow PAT, not the local setup PAT. GitHub's [review API](https://docs.github.com/en/rest/pulls/reviews) supports `APPROVE`, a target `commit_id`, and a fine-grained PAT with Pull requests write permission. GitHub [forbids PR authors from approving their own PRs](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request).

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Maintainers already see a useful Bugbot `state:ready` signal but must manually reconcile it with CI, test coverage, native review requirements, and freshness. A clean model result alone is not a safe approval: Bugbot may have partial context, a configured severity floor or ignored paths; tests may still be pending; and the PR may move after analysis. Conversely, a fully verified routine PR can wait unnecessarily for the bot's native approval.

### 2.2 Current behavior — observed, not proposed

1. [PR capabilities](../docs/pull-requests/capabilities.mdx) define `state:ready` as readiness for human action. Bugbot writes review snapshots, one status card, lifecycle labels, a Job Summary, and `Copilot / Review` Check; partial evidence must not claim ready.
2. The [Bugbot review-state SDD](./bugbot-review-state-reconciliation.md) makes the exact-head, read-after-write projection authoritative; review bodies, labels, and Checks are derived surfaces. The review comment adapter currently submits `COMMENT`, not `APPROVE` ([adapter](../src/data/repository/pull_request/pull_request_review_comment_command_repository.ts)).
3. The [supplied PR workflow](../setup/workflows/copilot_pull_request.yml) runs on code-change PR events, skips fork heads and bot-actor events, and has no check-completion approval observer. [Review-state observation](../setup/workflows/copilot_pull_request_review_state.yml) is separate.
4. The [CI workflow in this repository](../.github/workflows/ci_check.yml) runs `test:coverage`; its Codecov upload is advisory (`continue-on-error`), so a green CI job does not prove an arbitrary numeric diff-coverage percentage.
5. [Authentication](../docs/authentication.mdx) separates the local setup PAT from the runtime `PAT` Secret. The runtime PAT already calls for Pull requests read/write; the setup PAT must never become a second approving identity.

### 2.3 External evidence and unknowns

- GitHub [can dismiss stale approvals](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) after the diff changes, and can separately require a reviewer other than the latest pusher. Those effective rules must be inspected, not assumed.
- Actions [`check_run` and `check_suite` events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#check_run) do **not** trigger workflows for check suites made by GitHub Actions; `workflow_run: completed` does. A `workflow_run` observer has access to secrets, so [GitHub's secure-use guidance](https://docs.github.com/en/actions/reference/security/secure-use) requires strict separation from untrusted PR code/artifacts.
- GitHub API mutations are not atomic with a concurrent push. This design requires a before-write head/base guard, a review pinned to `commit_id`, a post-write read, and effective stale-approval protection. It does not claim impossible cross-API atomicity.
- Unknown: exact branch-rule/coverage-producer availability varies by consuming repository. Missing or ambiguous evidence means recommendation only, never an inferred pass.

### 2.4 Retrospective classification

Not applicable: this is a prospective feature. Section 2.2 is an observed baseline, not an as-built description of approval behavior.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| PR author | know whether bot approval is possible and what to fix | open/push/ready-for-review | PR approval card, native review, checks |
| Human reviewer or code owner | retain independent judgment | GitHub review | native review state, approval card |
| Setup owner | set risk and evidence policy | `copilot setup` | plan and doctor report |
| Operator | recover missed or failed observation | approval workflow dispatch | Job Summary, PR card |
| Workflow PAT bot | approve only verified human PRs | trusted observer | one native `APPROVE` per eligible head |

**Approval assessment** is Copilot's explainable decision for a particular PR head and base. **Native approval** is GitHub's submitted `APPROVE` review, not a label or Check. **Evidence** is a complete, source-bound current-head fact; a PR body, label, model text, or old review is not evidence. **Current head** is the exact PR head SHA read from GitHub. **Effective target policy** combines applicable rulesets and classic protection. **Coverage check mode** means a named CI check asserts a repository-owned coverage budget, not that Copilot knows a percentage. **Numeric mode** consumes the bounded attestation defined in section 7.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. `A1` Copilot MUST approve only an exact-head eligible PR with complete, independent evidence and a valid bot identity.
2. `A2` Copilot MUST provide a current, actionable reason when it waits, recommends human review, or cannot safely decide.
3. `A3` Duplicate, delayed, canceled, and retried events MUST converge without duplicate approval spam or stale success.
4. `A4` New installations MUST offer guarded approval but default to recommendation-only assessment; old installations cannot begin approving merely by upgrading the Action.

### 4.2 Non-goals

1. No automatic merge, queue enrollment, branch-rule bypass, CODEOWNERS substitution, or human review dismissal.
2. No model-generated approval decision and no interpretation of natural-language comments as authorization.
3. No universal promise that a passing arbitrary check proves test or coverage quality.
4. No approval of fork PRs, bot-authored PRs, deployment/release/hotfix/reconciliation PRs, or PRs modifying approval trust boundaries.

### 4.3 Non-configurable safety invariants

1. The setup PAT is never used at runtime; the workflow PAT identity MUST differ from the PR author. A bot-authored PR receives a recommendation for a human reviewer.
2. The approval observer MUST run trusted default-branch code with no PR-head checkout, scripts, cache restoration, executable artifacts, or agent invocation; untrusted PR text is bounded data only.
3. Missing, failed, canceled, skipped, neutral, ambiguous, partial, superseded, or wrong-SHA mandatory evidence MUST NOT approve. Neither `state:ready` nor `bugbot-fail-on-unresolved=false` weakens this gate.
4. Effective stale-approval dismissal MUST be enabled and inspectable for the target before submitting a native approval; otherwise Copilot stays in recommendation mode. No config may disable the runtime check.
5. GitHub remains the authority for whether a review counts toward merge requirements. Copilot never claims that its approval satisfies all required reviews.
6. In `guarded`, the target branch MUST require the pinned organization PR workflow with an always-running native terminal gate before Copilot submits a native approval. The observer separately authenticates the current-head `Copilot / Review` Check as approval evidence; a separate required Review status conflicts with the trusted workflow gate and blocks guarded readiness. Stale-review dismissal alone cannot block a later failed Review on the same head. `recommend` does not require this merge rule because it never submits `APPROVE`.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User/operator effect |
|---|---|---|---|
| Open/push | PR workflow begins review; CI independent | approval observer waits for declared producer completions | no premature approval |
| Bugbot complete | clean projection may say `state:ready` | exact-head finding and coverage completeness become inputs, not the decision | one consistent meaning |
| CI complete | GitHub shows check conclusions | observer rereads checks and branch rules, then computes all blockers | clear reason when not approved |
| Eligible | maintainer manually synthesizes evidence | bot emits one native approval pinned to current head | routine PR can progress |
| Ineligible | maintainer investigates multiple surfaces | one stable card names primary action and evidence links | fewer opaque waits |
| New push | previous Bot/Check state may look current | pending card replaces current claim; fresh evidence required | no stale green |

Text equivalent of the overview flow in section 1: a PR event starts independent work; trusted completion events prompt a full re-read; a pure decision either submits one native review or publishes a non-approval explanation; every later revision starts a new decision.

## 6. Functional behavior and state model

### 6.1 Decision order

`A5` The pure policy evaluates all independently observable reasons and chooses one primary reason in this order: disabled/unsupported scope; identity and branch-rule safety; PR revision drift; required evidence unavailable; evidence failed or findings present; human change request; eligible. The card may list up to four secondary reasons, but it has one primary next action. Scope may be `recommend` while still showing a quality assessment.

For `guarded`, the fixed prerequisites are:

1. Open, non-draft, same-repository PR; configured target role, branch kind, and optional distinct linked issue match. The author and current workflow PAT user are resolved by immutable GitHub user ID and differ. No excluded trust-boundary path changed; file pagination must be complete. Release/hotfix/reconciliation and bot-authored PRs never receive native approval even if a pattern matches.
2. Effective target rules are readable and require dismissal of stale approvals. For native `guarded` approval, they also require the pinned organization PR workflow with an always-running `Copilot / Guarded Merge Gate`. A separate required `Copilot / Review` status conflicts with the fork/human-review path and blocks guarded readiness. The branch's required status producers are enumerated with source identity. If `Copilot / Approval` itself is configured as a required check, the configuration is invalid and approval blocks; it is never silently removed from the rule set to break a cycle. Required test and declared coverage producers are selected by setup, not guessed from a label. The observer separately authenticates the exact current-head `Copilot / Review` Check before native approval.
3. Each required status/test/coverage producer has exactly one authoritative latest attempt with `success` for the current PR revision; pending, `neutral`, `skipped`, duplicate/ambiguous, missing, or a result from an unexpected App is not sufficient. GitHub `pull_request` workflows normally attach checks to the synthetic merge commit, not the head SHA. The observer reads `merge_commit_sha` and requires its two commit parents to be the current base SHA and head SHA before using its checks; a missing/unverified merge ref blocks approval. The current base SHA comes from the same repository's native `refs/heads/<baseRef>` commit object, never from cached PR `base.sha`. Denied, malformed or mismatched ref evidence fails closed. Revalidation also checks that the PR still targets the same branch. Checks attached directly to the head are accepted only when no verified test-merge check exists for that selected producer. The observer maps Check Run IDs through the current workflow-run attempt's jobs so an older rerun result cannot authorize or mask the latest attempt. A latest failed test-merge retry supersedes an older head success. A selected producer that cannot be observed has a named blocker.
4. Bugbot has one valid complete current-head telemetry/projection, no dry-run/partial/superseded/unknown state, full in-scope changed-file coverage, and zero `open`, `reopened`, `verification-required`, `unknown`, or — by default — human-`dismissed` findings. Any filtered code path not explicitly classified as safe generated output blocks. Approval mode requires `bugbot-severity=info`; otherwise the card says the review floor hides possible findings.
5. Native human review state is paginated and current. Any active human `CHANGES_REQUESTED` blocks. A pending code-owner review is never claimed satisfied; GitHub continues to enforce its rule. If existing human approvals already satisfy the effective policy, the default is not to add a redundant bot approval.
6. Immediately before `APPROVE`, the use case re-reads PR head/base, effective rule fingerprint, current evidence identifiers, bot identity, and bot reviews. A mismatch returns `superseded`; the review API receives the captured head as `commit_id`. After submission it re-reads the PR and exact review ID to report `approved`, `superseded-after-submit`, or `publication-unknown` truthfully.

For a review without a signed model-verification receipt, successful native workflow and event-specific terminal jobs establish the source attempt but do not identify which custom Check the protected writer observed. The protected default-branch status-card writer therefore uploads an immutable, attempt-scoped Actions artifact after successful terminal publication or an admitted comment recheck. Its closed schema records repository/PR, base/head/policy, source run/attempt, exact Review Check ID, and writer run/attempt. Guarded approval resolves the artifact by the selected Check ID, authenticates the successful installed default-branch writer run and artifact metadata, and compares every recorded identity with the current source run and Check. GitHub's `issue_comment` run API can omit `pull_requests`; only for these comment workflows may the protected writer's exact PR/Check receipt supply that missing association. An explicit contradictory association is always rejected, and an ordinary PR run still requires its native PR association. A missing, expired, malformed, foreign, or older-attempt artifact blocks approval with a specific `review-*` diagnostic and `review-check-source`; a terminal job alone never authorizes a different Check. Signed verification receipts retain their own exact Check-ID binding. Artifact lookup is read-only and bounded; no model response, private case, or credential enters the artifact.

For an ordinary `pull_request` Review, the observer also reads the workflow file at the authenticated current base and PR head commits. Both bounded, canonical file responses MUST contain identical bytes, and the sole `copilot` producer step MUST use the published `vypdev/copilot@v3` Action or an exact 40-character commit reference. Local `./`, dynamic or foreign action references, changed workflow bytes, and unavailable reads block guarded approval with `review-executable-untrusted` or a named `review-executable-*` diagnostic. The source repository PR workflow uses the published Action for this reason; independent CI still builds and tests candidate code. An `issue_comment` recheck instead requires the native run's head branch to equal the repository's default branch and its head object ID to be canonical SHA-1 or SHA-256. GitHub's `pull_request_review_comment` runs on a PR merge ref and remain non-authorizing until a separate executable proof exists. The separately signed verification workflow retains its signed policy, source-head and exact Check-ID binding. This additional gate does not change recommendation-only assessments or authorize a PR that changes any fixed protected path.

### 6.2 Alternative paths

- `recommend` computes the same assessment but performs no native approval. `off` performs no assessment/publication and installs no observer.
- Bot-authored same-repository PRs, including Action-managed PRs opened with `PAT`, receive analysis and may show a human-ready recommendation but never a native bot approval. The source PR workflow analyzes bot-authored PR events while retaining loop guards on review/metadata events. The approval observer itself does not run Bugbot. Fork PRs skip secret-bearing analysis and use the authenticated human-decision gate described in the #1285 amendment; they never receive native bot approval.
- A human dismisses a Bugbot finding: the default still asks for human review. An explicit `allowHumanDismissed=true` may treat only a verified human-resolved/dismissed record as non-blocking; `verification-required` and `unknown` are never bypassable.
- A docs-only PR may be exempted from numeric line coverage by an explicit complete file classification, but still needs configured documentation/CI checks and Bugbot evidence. A changed code file with zero measurable changed lines is not automatically exempt.
- A requested reviewer who is also the workflow PAT bot is removed from candidate assignment if approval mode is enabled; the approval use case does not infer consent from a review request.

### 6.3 State machine, replays, and cancellation

| State | Entered when | Visible meaning | Next | Recovery owner |
|---|---|---|---|---|
| `pending` | current-head producer running/missing | waiting for named evidence; no approval | assessed/blocked/superseded | automatic completion/manual recheck |
| `recommend` | quality assessed but policy/identity excludes native approval | human review next | pending/approved only after new eligible state | human reviewer |
| `blocked` | failing/unsafe/unknown evidence | no approval; named action | pending/assessed | author or setup owner |
| `eligible` | pure decision passes before mutation | transient; not advertised as approved | approved/partial/superseded | observer |
| `approved` | native review read back for current head | bot approved this revision; GitHub rules still apply | pending/superseded after change | GitHub/observer |
| `partial` | review may have been posted but confirmation/card failed | exact retained review ID/status shown | approved/blocked after read-first retry | operator |
| `superseded` | PR head/base/rules/evidence moved | old run cannot approve current state | pending | new event/recheck |

`A6` The single observer concurrency group is repository-wide; this intentionally trades throughput for stable serialization when some `workflow_run` payloads omit the PR number and others include it. No full PR analysis shares that lane. A `workflow_run` wakeup resolves associated open PRs by validated payload PR numbers, then by an exact-head same-repository API lookup when the payload omits them; it rejects ambiguous matches and never trusts an event URL. Manual dispatch takes one positive PR number and checks the dispatch actor's repository permission. Every resolved PR is reread against its current head; a stale `workflow_run` is a wakeup, not evidence. Replays first list all bot reviews, normalize by bot ID and `commit_id`, and never create a second approval for the same head if one already exists. A bot approval dismissed by a maintainer on that same head is a human decision: replay reports human review needed and does not reapprove. If an older approval is not dismissed despite a changed diff, the rule guard blocks future native approval and reports the unsafe branch policy. A cancellation before mutation leaves only pending/recommend state. A cancellation after mutation is repaired by read-first replay. No bot approval is automatically dismissed: dismissal can require privileges not granted to the runtime PAT.

`A6.1` Both normal and enforced observer jobs MUST retain their shared repository-wide group with `cancel-in-progress: false` and `queue: max` in the installed workflow and both setup copies. GitHub otherwise replaces a pending manual or automatic wakeup when a later completion arrives; run 49812671362 on #1144 was canceled before execution. The bounded queue admits up to 100 pending jobs. A canceled or rejected job is never evidence of approval; after the queue clears, guarded mode permits one current-PR manual recheck; enforced mode requires a new trusted verification-producer completion and never admits manual dispatch to its protected observer. Either permitted recovery rereads native state before any write. This workflow-owned queue is not configurable through PR content or repository Variables and does not change policy, permissions, the protected Environment, or the signed verification boundary. See [GitHub's concurrency contract](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

## 7. User-facing configuration

The canonical, versioned configuration and setup surface are specified in [the companion SDD](./guarded-pull-request-approval-setup-and-doctor.md). The runtime consumes one `PR_APPROVAL_POLICY` JSON value, forwarded through one `pr-approval-policy` Action input. Missing value means `off` for safe upgrades; a fresh `copilot setup` proposes `recommend` by default and offers `guarded` explicitly. Repository Variable overrides an accessible organization Variable; PR content and event inputs never override either. Invalid versions or unknown keys fail closed.

The observer MUST distinguish an unreadable effective Variable (`policy-unavailable`)
from a successfully read but malformed policy (`invalid-policy`). Either outcome
stops before PR evidence, card/Check publication, or native review writes. The
Job Summary MUST provide one safe recovery action and retain existing PR/review
state; raw provider diagnostics and credentials are never included. Policy-read
failure asks the operator to verify runtime PAT Actions Variables read access and
retry; malformed policy asks them to run doctor and correct `PR_APPROVAL_POLICY`.

| Field | Type/default in new setup | Bounds and behavior | Snapshot/reread |
|---|---|---|---|
| `mode` | enum `recommend` | `off`, `recommend`, `guarded` | read every observer run; fingerprint before mutation |
| `targetRoles` | `['development']` | subset of `development`, `main`; never inferred from PR title | re-evaluate exact base and rules |
| `branchKinds` | `['feature','bugfix','documentation','chore']` | nonempty subset; deployment kinds prohibited | read each run |
| `requireLinkedIssue` | boolean `true` | false only by explicit setup choice; no PR-number fallback | read each run |
| `additionalExcludedPaths` | `[]` | 0–32 safe rooted globs, each <= 120 chars; additive to fixed exclusions | read each run |
| `testChecks` | setup-selected | 1–8 exact `(name, sourceAppId, workflowName)` tuples in guarded mode | current-head query every run |
| `producerAttested` | `false` | explicit confirmation of exact producer identity and coverage-enforcing step; required for guarded | read each run |
| `coverage` | `{mode:'check'}` | `check` uses an exact trusted producer; `numeric` additionally requires `minDiffPercent` integer 0–100 and one trusted artifact producer | current-head evidence every run |
| `coverage.reporterAttested` | `false` in numeric mode | explicit confirmation that the bounded reporter is installed in trusted CI; required for guarded numeric | read each run |
| `allowHumanDismissed` | `false` | boolean; cannot override unknown/verification-required | read each run |
| `skipWhenHumanApproved` | `true` | boolean; avoids redundant notifications | read each run |

The numeric attestation schema is fixed: `version=1`, repository ID, PR number, head SHA, base SHA, workflow run ID/attempt, `coveredChangedLines`, and `totalChangedLines` (safe nonnegative integers, covered <= total). Copilot recomputes the percentage; artifact <= 16 KiB; only one artifact from the configured exact workflow path and successful current-head run is accepted. A changing base invalidates the attestation. No URL, arbitrary expression, script, or secret is configurable. Missing/invalid artifact blocks, not a zero-percent guess. The artifact is CI evidence, not an independent security boundary against a malicious contributor who controls test code. The default `check` mode makes only the narrower assertion that a declared coverage-enforcing check passed; it never displays a fabricated percentage.

Recommended first-install policy: `recommend` on the development target with linked feature/bugfix/docs/chore branches, exact test/coverage producers, and fixed trust-path exclusions. After controlled evidence and operator attestation, `guarded` enables native reviews. `off` is the explicit opt-out.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain `pull_request_approval` | immutable assessment facts, states, reason priority, freshness/idempotency invariants | Octokit, Actions, Markdown |
| Application policy/use case | evaluate snapshot, orchestrate read/guard/submit/readback, semantic error mapping | provider DTOs or workflow YAML |
| Semantic ports | exact PR/rules/checks/coverage/findings/reviews/identity queries and one approval command | token, REST paths, GitHub types |
| GitHub adapters | pagination, provider IDs, REST review `APPROVE`, provenance, 403/422/rate-limit mapping | eligibility decisions |
| Composition/entrypoint | bind immutable repository identity and PAT; translate trusted wakeup to PR number | model judgment or direct review mutation |
| Presentation | one assessment view model for card, Job Summary, and optional approval Check | provider writes or state transitions |

```mermaid
flowchart LR
  W[Trusted completion or recheck event] --> U[Assess approval use case]
  U --> P[Pure guarded policy]
  U --> Q[Semantic read/approval ports]
  G[GitHub adapters bound to repository and PAT] --> Q
  U --> V[Assessment view model]
  V --> S[PR card and Job Summary]
```

Text equivalent: a trusted event invokes the application use case; it gathers semantic facts from bound GitHub adapters, passes them through one pure policy, performs at most one guarded approval mutation, and renders one shared assessment on user surfaces.

### 8.2 Trust, state, and contract ownership

- Reuse the Bugbot **final projection** contract; do not parse PR card prose or trust `state:ready` as source. Distinguish complete in-scope review from partial context and the configured severity floor.
- The authoritative approval state is GitHub's native reviews. The PR assessment card is a derived, marker-bounded cache keyed by repository ID, PR number, head SHA, base SHA, policy digest, and selected evidence IDs. No separate database is required.
- The use case receives a bounded `ApprovalObservationRequest {repositoryId, pullNumber, wakeupKind}`. It fetches all facts itself; event-supplied check conclusions, URLs, paths, actor names, and artifacts are never authority.
- The write port receives `{repositoryId, pullNumber, headSha, sanitizedBody}`. The adapter binds the PAT and validates that returned review state/user/commit match; `403`, `422`, secondary rate limit, and unknown response become typed partial/blocked results.
- The approval observer must have its own route/composition and check name, not reuse the full PR workflow's `Copilot / Review` Check or replace its current-head telemetry.

### 8.3 Executable constraints

AST dependency tests MUST reject domain/application imports from Octokit, `@actions/*`, filesystem/process, and presentation; mutation adapter imports are permitted only in composition. Workflow contract tests MUST parse YAML and prove default-branch-only trusted execution, no PR-head checkout/agent/`run` of untrusted strings, narrow permissions, exact event filters, no `check_run`/`check_suite` dependency, and no check-name collision. Schema tests MUST reject unknown/oversized policy, attestation, or event payloads. Existing repository architecture and cycle validators remain mandatory.

## 9. UI/UX and content contract

### 9.1 Primary surface and states

One marker-bounded **Copilot approval assessment** card in the PR conversation is the primary explanation; edit it in place, never add a success comment per run. The native GitHub approval is the approval authority. `Copilot / Approval` is a supplemental exact-head Check, with `neutral` for recommendation/pending, `failure` for invalid system evidence, and `success` only after current-head native approval is confirmed. It MUST NOT be configured as its own required check or be counted as a prerequisite. The card starts with status, completed facts, next action, impact, and links; technical IDs are collapsed.

Representative English-default content (Spanish is bundled; other configured locales use the repository's complete-catalog fallback contract):

```markdown
<!-- copilot:approval-assessment:v1 -->
### Copilot approval · waiting for checks
No approval has been submitted for `abc1234`.
Bugbot finished a complete review; `CI Check` is still running.
Next: Copilot will reassess when CI finishes. No action is needed now.
[Review check](https://github.com/owner/repo/actions/runs/123)
```

```markdown
### Copilot approval · human review needed
No bot approval was submitted for `abc1234`: this PR was opened by the bot account.
Tests and Bugbot are complete. Next: ask a human reviewer to decide.
[See evidence](https://github.com/owner/repo/pull/42/checks)
```

```markdown
### Copilot approval · blocked
No approval was submitted for `abc1234`: the coverage producer did not report for this head.
Next: rerun `CI Check` or correct its configured producer in `copilot setup`.
The existing PR and review history are unchanged. [Inspect CI](https://github.com/owner/repo/actions/runs/123)
```

```markdown
### Copilot approval · publication incomplete
GitHub accepted review `987` for `abc1234`, but Copilot could not refresh this card.
The review remains in GitHub. Next: rerun the approval observer; it will read that review before any write.
[Open review](https://github.com/owner/repo/pull/42#pullrequestreview-987)
```

```markdown
### Copilot approval · approved
The bot approved `abc1234` after `CI Check`, declared coverage, and a complete Bugbot review passed.
GitHub still applies configured branch rules. A bot review can count toward a generic approval minimum; enforce independent human review separately if required. No automatic merge was started.
[Open approval](https://github.com/owner/repo/pull/42#pullrequestreview-987) · [See checks](https://github.com/owner/repo/pull/42/checks)
```

The review body itself is concise: `Copilot approved this revision (abc1234): CI Check and the configured coverage gate passed; Bugbot finished with no blocking findings. GitHub still applies branch rules; a bot review may count toward a generic approval minimum.` It includes a stable machine marker and evidence links, not raw model text or arbitrary CI output.

### 9.2 Navigation, accessibility, and noise

Cards are <= 1,800 rendered characters with at most four secondary reasons and one primary action. Use logical headings, text states (not color/emoji alone), descriptive same-repository links, and short lines readable at narrow/mobile widths. Escape Markdown, mentions, HTML markers, commands, paths, and URLs from all PR and provider data. No new issue comment or lifecycle label is necessary; `state:ready` keeps its current human-action meaning. At most one bot native approval per head, one card per PR, one approval Check per verified head, and one bounded Job Summary per run. A stale run cannot overwrite a newer card.

## 10. Failure, recovery, and cleanup

| Failure/partial state | User impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| CI/Bugbot pending | no approval yet | current PR and pending card | producer completion | none unless stuck | no review |
| missing/ambiguous current-head evidence | recommendation only | raw GitHub checks/reviews | bounded reread; next event | fix named producer/recheck | no review |
| Review executable untrusted or workflow content unavailable | no native approval | native source run and exact Review Check | fresh trusted review after correction | install the published Action, inspect `review-executable-base/head` and rerun current-head Bugbot | no review |
| protected Review Check receipt missing or mismatched | no native approval | terminal card and current Checks | complete new review | inspect `review-artifacts`, `review-writer-*`, `review-download`, or `review-parse`; rerun Bugbot on the current head | no review |
| policy Variable unreadable | no assessment or approval | existing PR/reviews | manual recheck after recovery | verify runtime PAT Actions Variables read access, then rerun | no card/Check/review |
| policy read but malformed | no assessment or approval | existing PR/reviews | manual recheck after correction | run doctor and correct PR_APPROVAL_POLICY | no card/Check/review |
| branch rules unreadable or stale dismissal off | recommendation only | existing PR/reviews | next event | setup owner fixes rules/permissions | no bypass |
| head/base moves before submit | old run stops | new head | new event | none | old card cannot claim current |
| review POST returns ambiguous timeout | possible native approval | result `publication-unknown` | read-first retry | recheck if not converged | never blindly repost |
| review accepted, card/Check fails | native approval remains | review ID and current-head facts | read-first retry | rerun observer | do not dismiss review |
| PAT `403`/`422` | no confirmed approval | assessment/card | after credentials fixed | run doctor/replace PAT | no secret in logs |
| rate limit | no confirmed new approval | existing review/evidence | bounded `Retry-After` | later recheck if exhausted | no repeated comments |

`A7` Every error presentation follows impact → cause → one action → retained state. A partial outcome never says approval failed if GitHub accepted it. Rollback of an already submitted review is not automatic; disabling the feature stops new approvals and leaves native review history for a maintainer to assess.

## 11. Security, permissions, and privacy

`A8` The workflow PAT needs the documented Pull requests write plus read permissions needed for PR/rule queries and Actions Variables read for both recommendation and guarded assessment. PR comment automation routes need repository Actions write even when approval is currently `off` or `recommend`: an authorized `/copilot recheck` must be able to inspect the live policy and rerun the trusted required PR workflow after guarded mode is enabled without reinstalling that route. A denied rerun names the missing grant, while an uncertain API response directs inspection of the workflow attempt before retry. The independently privileged setup PAT never enters Actions. The [repository-variable API](https://docs.github.com/en/rest/actions/variables#get-a-repository-variable) requires the fine-grained repository Variables read permission. Native Check identities use the job-local `GITHUB_TOKEN` with Checks read; [GitHub's Check Runs list endpoint](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) does not admit fine-grained PATs. A missing job token blocks guarded recheck before dispatch, and its Checks reads never fall back to the workflow PAT. The job token never substitutes the bot identity for native approval or the PAT's Actions write rerun. GitHub documents that most [`GITHUB_TOKEN`-created events do not start new workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), another reason not to conflate credentials.

The privileged observer uses an immutable, reviewed Action revision or installed package digest from the trusted default branch and no PR checkout, downloaded executable artifact, shared untrusted cache, or shell interpolation from the event. Numeric artifacts are parsed as bounded data with workflow/repository/run/head provenance; only supported same-repository PRs are assessed. Exact bound owner/repository and positive PR number determine every API target. Secrets, token values, raw provider errors, full PR text, and raw model output never enter card, Check, Job Summary, telemetry, or logs. Policy digest and provider IDs are safe technical details. A PR changing protected workflow, approval policy code, setup/workflow templates, or CODEOWNERS cannot approve itself.

## 12. Observability and operational UX

The observer Job Summary records wakeup, PR, head/base, configured/effective mode, all reason codes, selected producer identities and conclusions, Bugbot completeness, native-review result, card/Check publication, and one recovery action. A privacy-safe metric counts `approved`, `recommend`, `pending`, `blocked`, `superseded`, and `partial` by reason, without PR content. Correlate with repository ID, PR number, head SHA, workflow run ID/attempt, and optional GitHub review ID. Pending external checks are not a workflow failure. System/permission/unknown evidence is a failure; ineligible author/scope is a neutral recommendation. No new generic recap comments are posted.

## 13. Compatibility, migration, rollout, and rollback

`A9` Runtime absence of `PR_APPROVAL_POLICY` means `off`, even though fresh setup defaults to `recommend`; upgrading an existing consumer must not silently issue approvals. Existing Bugbot `COMMENT` reviews remain historical and are never rewritten into approvals. Already approved PRs are read before any new write; the feature does not backfill old PRs on install without an explicit recheck. Rollout sequence: recommendation-only assessments in controlled PRs, then `guarded` after setup/doctor pass and live race evidence. Rollback sets `off` or restores the prior managed workflow backup; it cannot revoke native reviews already submitted. No parallel legacy policy or indefinite dual reader is allowed.

## 14. Testing strategy and numeric budget

For #1092, the incremental budget is **eleven new adversarial/contract cases plus three strengthened existing controls**: exact private artifact publication, missing writer identity and missing artifact ID failures, strict ZIP schema and Check/writer-attempt comparison, synthetic latest Check after a successful source acknowledgment, foreign writer workflow, stale writer attempt, terminal upload failure, comment-recheck source association, protected publication of that comment Check, and guarded approval from the comment's own protected receipt; existing native observation and successful terminal/repository cases must retain the exact Check ID. The full Jest, typecheck, lint, specification, documentation, build, coverage, final-SHA CI, and Bugbot review gates still apply. The test fixtures contain only fabricated identities; no private qualification case or model response is used.

The minimum **197 distinct cases** derives from five high-risk boundaries: authorization, stale approval, multi-provider evidence, non-atomic review writes, and privileged event handling. Four additional recovery cases distinguish denied Variable access and unavailable transport from malformed JSON, and verify safe actionable summaries for both policy outcomes. Dogfooding adds 49 SDK contracts for native artifact/provenance, rule inventories, current attempts, Bugbot ownership and assessment/review publication, followed by 18 live-base contracts for cached PR metadata, obsolete numeric attestations, branch retargeting and unavailable or malformed native refs. #1167 adds eight parsed-workflow mutations: two installed/template files, two observer routes, and absent versus `single` queue declarations. Parameter rows count separately only for distinct behavior.

| Area | Minimum cases | Required risk cases |
|---|---:|---|
| Domain/eligibility and config | 30 | every reason precedence; author/bot/last-pusher; scope; exclusions; completeness; coverage modes; human reviews |
| Application/state/idempotency/races | 26 | duplicate/out-of-order wakeups, head/base/rule movement at each guard, cancellation before/after POST, read-first replay; denied/unavailable policy reads without writes |
| GitHub/coverage adapters | 86 | pagination, exact App/source/attempt, malformed artifact, 403/422/timeout/rate limit, review readback, artifact SDK encodings and identity substitutions, ruleset schema, owned assessment replay and current Bugbot cards; live base ref and cached metadata divergence |
| Workflow/schema/architecture | 27 | `workflow_run` producers, trusted default-branch code, no PR checkout/cache/agent, loop guard, permissions, no check collision; actionable safe summaries for unreadable/malformed policy; eight queue-loss mutations across both routes and both workflow copies |
| UI/localization/accessibility/sanitization | 12 | five primary states, one action, en/es/fallback, hostile links/mentions/markers, narrow output |
| Integration/security/migration | 16 | human/bot PRs, full Bugbot projection, numeric producer, stale rules, fresh vs absent config, rollback, live-shaped replay |
| **Total** | **197** | no double counting |

Global Jest gates remain 90% lines/statements, 88% functions, and 82% branches ([configuration](../jest.config.js)). New pure decision/schema/renderer modules MUST reach 100% statements/branches/functions/lines; changed application/adapters MUST meet at least 95% lines/statements and 90% branches/functions. Tests use deterministic clocks, fake GitHub ports, recorded but sanitized webhook/review fixtures, no sleeps or live mutations. Contract tests parse YAML and JSON rather than grep prose; golden Markdown is paired with semantic assertions. Controlled live evidence MUST cover human-owned approval, bot-owned recommendation, a post-approval push under stale-dismissal rules, and check-order inversion; manual review covers desktop/mobile, light/dark, and screen-reader reading order.

The effective rules inventory must be a complete native array of typed rule records. A non-array response, non-object row or absent/empty rule type cannot be substituted with an empty ruleset; it makes rules unreadable and non-authorizing even if classic stale-review protection is enabled.

Controlled SDK fixtures reproduced a malformed rules response being reported as readable with stale dismissal enabled. The correction rejects those inventories. The repository adapter's 49 new cases increase its coverage to 100% lines, 99.45% statements, 91.37% branches and 97.5% functions, satisfying the unchanged adapter thresholds above. Full local verification passed 565 suites and 7,465 tests with 35 existing platform skips (7,500 total), together with all existing coverage budgets. The five ZIP-parser cases are retained through a shared archive fixture and are not counted again. This local evidence does not certify native guarded approvals or resolve the runtime policy-access and Windows provisioning gates.

## 15. Documentation and discoverability

| Audience | Required artifact | Content | Validation/navigation |
|---|---|---|---|
| PR author/reviewer | `docs/pull-requests/capabilities.mdx`, new approval page, `docs/features.mdx` | meaning of approval vs `ready`, bot/self cases, five states, no auto-merge | routes and link checker |
| Setup owner | `docs/pull-requests/workflow-setup.mdx`, `docs/authentication.mdx` | PAT identity, workflow triggers, protected paths, stale rules, producer provenance | examples checked against workflow/config fixtures |
| Operator | Bugbot failure/troubleshooting and new approval recovery section | partial POST, missed producer, canceled pending job, recheck, disable/rollback | decision-tree tests |
| Contributor | `docs/development/architecture.mdx`, both SDDs | policy/port/adapter boundaries and trust model | architecture check |

Docs lead with the normal journey and a text-equivalent flow before internals. The companion SDD owns complete setup/doctor and configuration reference deliverables.

## 16. Acceptance scenarios

1. `A1`: Given a human-authored same-repo routine PR and complete current-head CI, coverage, Bugbot, review, and stale-rule evidence, when the last producer completes, GitHub contains exactly one bot `APPROVE` at that head and the card links it.
2. `A1/A2`: Given a bot-authored PR with identical quality evidence, no native approval is posted; the card asks for a human decision.
3. `A1`: Given a pending/neutral/skipped/failing test, missing numeric artifact, Bugbot partial/dry-run/unknown, hidden finding floor, or changed excluded path, no approval is posted and the specific blocker is shown.
4. `A1`: Given a human `CHANGES_REQUESTED` or stale-dismissal rule disabled/unreadable, no approval is posted even if labels and checks are green.
5. `A3`: Given simultaneous CI and Bugbot completions plus a duplicate replay, one assessment and at most one native approval exist for the head; a maintainer-dismissed bot approval is not reposted.
6. `A3`: Given a new push/base or rule change between assessment and submission, the old run is superseded; a later run requires fresh evidence and cannot claim the old approval as current.
7. `A3/A7`: Given a review POST timeout or card-write failure, read-first replay discovers and reports an accepted review instead of posting another one.
8. `A4/A9`: Given an upgraded repository without the new variable, no native approval occurs; a fresh setup produces guarded policy but still fails closed on missing prerequisites.
9. `A8`: Given a forged event URL, artifact, PR marker, or untrusted workflow content, the observer reads only its bound repository and neither executes PR code nor approves.
10. `A2`: Given pending, human-action, blocked, partial, and approved states, the primary card answers status, completed facts, next action, retained effect, and navigable evidence in English and Spanish without relying on color or logs.
11. Given a documentation-only PR and an explicit complete docs classification, numeric line coverage may be exempt while required docs/CI and Bugbot gates still apply; changed code with zero measurable lines is blocked.
12. Given `mode=off`, no observer review/card/Check is created; existing native reviews are retained.
13. Given `Copilot / Approval` appears among effective required checks, the observer reports a policy cycle and posts no native approval; doctor identifies the offending rule.
14. Given a `workflow_run` without a PR number, an exact-head same-repository lookup may select one open PR; zero or multiple matches produce no approval. An unauthorized manual dispatch cannot bypass eligibility.
15. Given denied Variables access or a failed policy-read transport, the run fails with `policy-unavailable`, asks the operator to verify runtime PAT Actions Variables read access and retry, and neither reads PR evidence nor writes a card, Check, or review. Successfully read malformed JSON instead reports `invalid-policy` with doctor/correction recovery. Neither summary includes raw provider diagnostics.
16. `A6.1`: Given an Approval wakeup already pending when another completion arrives, both installed and generated normal/enforced workflows retain the first job in the bounded queue; if a job is canceled or the queue limit is reached, it never counts as approval. Guarded manual recheck and enforced producer-completion recovery each reread current PR evidence; manual dispatch cannot enter the enforced observer.

## 17. Requirements traceability

| Requirement | Owner | Test/evidence | Documentation |
|---|---|---|---|
| `A1`, scope/evidence | domain eligibility policy + query ports | domain matrix, provider identity, integrated PR replay | approval page/configuration |
| `A2`, explanatory UX | view model/renderers | five-state semantic/golden/localization cases | PR capabilities/recovery |
| `A3`, freshness/idempotency | approval use case + review adapter | race, cancellation, duplicate, timeout cases; live push | workflow setup/operations |
| `A4/A9`, safe migration | runtime schema/default and setup plan | absent/unknown config and cutover cases | upgrade guide |
| `A5`, reason priority | pure policy | precedence matrix | approval page |
| `A6`, observer isolation | event route/composition/workflow | YAML/AST/security contract and live check-order evidence | architecture/workflow setup |
| `A6.1`, pending wakeup retention | workflow concurrency + contract validator | eight parsed-workflow mutation cases and native canceled-run evidence | approval recovery page |
| `A7`, partial truth | use case + presentation | POST/card failure replay | troubleshooting |
| `A8`, least privilege | composition + GitHub adapter | token/URL/artifact adversarial tests | authentication/security |

## 18. Implementation sequence

1. Agree on this runtime SDD and [the setup/doctor SDD](./guarded-pull-request-approval-setup-and-doctor.md), including default risk scope; register evidence and failing contract fixtures.
2. Add strict policy/attestation domain types, pure eligibility/reason/renderer policies, and exhaustive tests.
3. Add semantic ports, application observer/read-before-write/readback path, cancellation and race tests.
4. Add exact GitHub adapters, PAT identity validation, provenance checks, and a separate default-branch observer workflow generated by setup.
5. Integrate Bugbot final projection without parsing presentation; add the narrow bot-authored PR analysis exception and loop tests.
6. Implement card/Check/Job Summary and localization with five-state fixtures; document setup, permissions, troubleshooting, migration, and architecture in the same change.
7. Run all repository and workflow gates, then capture controlled live evidence before calling the feature implemented.

## 19. Definition of Done

- [ ] Every `MUST` and `A1`–`A9` requirement has an observable acceptance case and traceability.
- [ ] Architecture, schema, workflow safety, dependency, cycle, and package contract checks pass.
- [ ] At least 119 distinct runtime tests and stated coverage thresholds pass with deterministic race/security fixtures.
- [ ] Native reviews are exact-head, one-per-head, and never bot-self, stale, fork, deployment, or trust-path approvals.
- [ ] Pending, human-action, blocked, partial, and complete UX, localization, sanitization, accessibility, responsive behavior, and noise budgets pass.
- [ ] Setup/doctor companion gates and user/setup/operator/contributor documentation are complete.
- [ ] Failure, read-first recovery, cancellation, no-auto-merge, rollback, and retained native-review history are verified.
- [ ] `pnpm run generate:specifications`, `pnpm run validate:specifications`, test/coverage, lint, workflow, architecture, docs, build, and package validations pass at implementation time.
- [ ] Controlled live human/bot/check-order/post-approval-push evidence is reviewed; no readiness-blocking decision remains.

## 20. References and decisions

- Primary GitHub sources: [review API](https://docs.github.com/en/rest/pulls/reviews), [self-approval rule](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request), [protected-branch approvals](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), [Actions event behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), [secure-use reference](https://docs.github.com/en/actions/reference/security/secure-use).
- Related repository contracts: [Bugbot reconciliation](./bugbot-review-state-reconciliation.md), [PR lifecycle](./pull-request-lifecycle-and-enrichment.md), [setup and doctor](./setup-configuration-credentials-and-doctor.md).
- Decision: one new native approval observer, separate from analysis and review-state workflows; `workflow_run` completion is a wakeup and never authority. Rejected: `state:ready` alone, a green generic workflow, `check_run` of Actions checks, a privileged PR-head checkout, and treating the setup PAT as a second reviewer.
- Follow-up outside scope: auto-merge, arbitrary third-party webhook subscriptions, and revocation of existing native approvals.

### Read-only status implementation on managed issue #462

`/copilot status` now has dedicated frozen read-only composition and native issue-linkage ports. It projects the same canonical CI, numeric coverage, Bugbot and native review gates as approval, without invoking the observer or exposing mutation ports. Exact repository/PR/head/base/policy fences and a final issue-linkage fence prevent stale readiness; unavailable counts do not hide independent verified facts. The companion `specs/guarded-pull-request-approval-status.md` owns the 103-case budget, bounded localized presentation, implementation evidence and pending live acceptance. Native approval behavior and guarded activation are unchanged.

### Live policy-read diagnostic correction

Recommendation observer runs `38165545004` and `38165297893` failed before assessment with `policy-unavailable`. The adapter now reports only the closed scope (`repository-variable` or `organization-variable`) and one recognized HTTP code or `http-unavailable`; it never logs error messages, values, URLs, tokens or response bodies. Three additional provider cases verify organization-scope denial and containment of unrecognized string/numeric statuses, raising the minimum runtime budget from 116 to 119. The existing repository-denial case also asserts the closed diagnostic. Precedence and fail-closed behavior remain intact: only a real repository 404 reaches organization fallback; denied reads never become off and never use operator credentials. The exact live runtime failure remains unproven until a fresh instrumented run.


### Dedicated observer logging lifecycle

Native manual run `38173551844` checked out trusted default head `972e11d52dee5d6bb00df4b0b3d4ab262751b101` and failed closed with `policy-unavailable`, without an assessment or native approval. It also reproduced a separate diagnostic defect: the dedicated observer bypasses `mainRun`, so its application logging port still used the no-op default. The route now initializes the same existing runtime logger before provider reads. It does not initialize an agent, check out PR source, broaden credentials, or trust the input Variable as policy authority.

Three composed SDK/action/logger fixtures first failed, then passed for repository HTTP 403, organization HTTP 403 after repository 404, and unavailable transport status. They verify the closed diagnostic reaches both process output and accumulated logs without provider messages, response bodies or tokens. This raises the budget to 171 distinct cases. Full local verification passed 566 suites and 7,471 tests with 35 configured skips (7,506 total), alongside unchanged coverage budgets, typecheck and lint. The exact native policy-read HTTP remains unconfirmed until this correction is published and a fresh observer runs.

### Live policy recovery and current base authority (2026-10-11)

Native observer run `38176191371` reported the closed repository HTTP 403 diagnostic. After the maintainer granted Variables read at repository and organization scope, runs `38176995014` and `38177082351` read the policy and published a real `recommend` assessment for PR #465. The assessment requested human review for protected paths and submitted no native approval.

The same live PR still reported cached `base.sha=c47f612f3fceac6ae54908f62bdad9977da06a4d` while GitHub's native `refs/heads/develop` was `481d86a2df8f925d767165a75d3ec404fbee1a62`. Repeated PR reads therefore could not detect a base push. The adapter now reads and validates that native ref for evidence and again before assessment publication. Merge parentage and numeric attestations use that verified SHA; branch retargeting, denied reads and malformed identities withhold publication. Eighteen new SDK cases exercise these boundaries, raising the distinct budget from 171 to 189 without changing coverage thresholds or configuration.

Full local verification passed 566 suites and 7,502 tests with 35 configured skips (7,537 total). The changed repository adapter reaches 100% lines/statements/functions and 91.94% branches, above its unchanged thresholds. A separate live branch-sync verification failure exposed branch-specific numeric literals in the communication-budget test; those four existing cases now assert the same fixed required minima, exact retained row sums and deliberate allocation mismatch without duplicating mutable branch totals. Their focused suite, typecheck, lint, specification and documentation validators pass; this fixture correction does not change runtime validation or add to this SDD's case count. Native revalidation of the new base-ref behavior remains required after publication.

### Causal evidence diagnostics — #619 (2026-10-20)

Observed evidence: [#619](https://github.com/vypdev/copilot/issues/619) reports
released 3.9.1 observers failing before assessment after successful consumer CI.
The endpoint failure remains unknown; the defect established by source is the
loss of the cause in the evidence catch and the generic Action exception.

The adapter MUST translate evidence failures into the closed operation/reason/
permission vocabulary in `approval_evidence_diagnostic.ts`. The application
MUST retain that semantic failure, its retryability and correlation ID through
Action completion and JSON serialization. The Job Summary and final failure
MUST identify the operation even when no assessment can be published. Missing
facts MUST remain non-authorizing. Failed optional reads retain independent
facts plus diagnostics; the observer blocks approval when any required read
has failed, including its final evidence/policy reread.

```text
trusted observer -> adapter reads current evidence -> sanitized causal failure
 -> blocked assessment/use-case result -> Job Summary -> same semantic Action error
```

Text equivalent: the adapter terminates provider exceptions; application and
presentation consume fixed semantic facts, never raw provider messages. No
provider DTO enters the application port. Existing architecture, raw-error and
credential boundary tests enforce that dependency direction. The diagnostic
adds no durable state or configurable input, no new comment, and no permission.
Read bounds, producer selection, live base authority and native approval fences
remain fixed. Existing configuration precedence and migration are unchanged.

Representative operator output (technical operation identifiers are stable in
both English and Spanish):

```text
PR #190: blocked (evidence-unavailable); assessment not-applicable.
Impact: Approval evidence could not be verified: jobs (http-403).
Error code: authorization.denied
Action: Inspect actions-read access for the runtime credential and the named evidence response.
Retained state: No approval is authorized by this failed read. Existing PRs, reviews and completed external effects were preserved.
Retryable: No
```

Authorization/resource/schema failures require correction before another run;
transport, 409, rate-limit and supported 5xx failures permit a bounded new
observation after recovery. A 403 with native rate-limit headers is classified
as rate-limited without rendering headers. Classic protection 404 remains a
legitimate absence; it MUST NOT synthesize a read failure or safe stale-review
rules. Coverage diagnostics identify the fixed artifact collection, download,
ZIP/schema or provenance phase; source content, arbitrary artifact names,
headers, URLs, policy values and provider text never appear in errors. Pending
producers and complete observations retain the existing pending/completed UI.
Partial native effects remain retained; this change never retries a review POST.

Allocate **43 additional distinct cases**, separate from preceding budgets:
20 classification/serialization/localization/forgery cases, 14 SDK inventory,
rules, coverage and current-merge cases, seven application final-read/fail-closed/post-submit
cases and two Action boundary cases. Existing raw-message assertions migrate to
semantic operation/reason assertions. Repository coverage thresholds remain
90% lines/statements, 88% functions and 82% branches; the new diagnostic mapping
and adapter helper require 95% lines/statements and 90% branches/functions.
Deterministic SDK fixtures replace network calls and waits. Review the rendered
English/Spanish Job Summary text for readable recovery and intact machine IDs.

Acceptance and traceability: each failing SDK fixture yields the named operation
and closed reason; use-case fixtures prove no approval on initial or final read
failure; Action fixtures retain the same error/correlation and expose no private
text; serialization/forgery fixtures enforce bounded public records. Completed
merge-ref CI with historical PR base metadata still uses the live branch ref.
`docs/pull-requests/guarded-approval.mdx` documents this recovery table. Definition
of Done includes these 43 cases, coverage, types/lint, architecture, docs,
workflows/specification validators, generated catalog/bundles and Graphify.
Rollout is additive with no schema migration; rollback restores generic
errors but does not change native reviews. A fresh consumer run after promotion
is required to establish its actual endpoint cause; fixtures do not prove that
production diagnosis.

Primary provider semantics: [GitHub REST troubleshooting](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api)
and [classic branch protection](https://docs.github.com/en/rest/branches/branch-protection#get-branch-protection).


Policy Variables reads, including the final pre-submit reread, use the same
semantic adapter mapping; a permanent denial MUST retain operation `policy`
and nonretryable authorization classification. Post-submit evidence failures
MUST retain their causal diagnostic and any accepted review ID while keeping
`publication-unknown`. A diagnostic alongside native review facts MUST NOT be
promoted to a verified approval. This preserves read-first recovery and never
retries the review POST blindly. The three additional application cases above
cover these final-boundary risks independently of initial-read failures.


### Native Checks credential isolation — #670 (2026-10-22)

Observed 3.10.0 consumer evidence: private Platform PR #204 passed application CI
and Bugbot, but observer runs `39785896854` and `39799838760` failed with
`head-checks` / `merge-checks` HTTP 403. The adapter read Checks with the bot PAT
even though the trusted workflow supplied `COPILOT_APPROVAL_CHECK_TOKEN`. GitHub
[documents that fine-grained PATs cannot call the Checks API](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#fine-grained-personal-access-tokens-limitations).
The operator cannot add the suggested PAT permission.

The adapter MUST use the existing job-local Checks client for both head and
verified-merge Check Run pagination. Policy, bot identity, PR data, native review
POSTs and assessment comments MUST retain the bot PAT client. The native token
also retains its existing supplemental Check publication responsibility. Client
selection happens before reads; an authenticated native denial MUST NOT retry
with the PAT. Existing PAT-only callers retain their prior client selection,
bounds and non-authorizing failure behavior. No new input, permission, policy,
durable state, retry, workflow or installer behavior is introduced.

```text
trusted observer -> job-local token -> bounded head/merge Checks evidence
                 -> bot PAT -> policy, identity, PR/rules/coverage evidence
                 -> unchanged pure decision -> bot PAT native review + card
                 -> job-local token supplemental Check
```

Text equivalent: only Check Run inventory changes credential. The adapter still
terminates provider DTOs and sanitized errors; application/domain/presentation
contracts and all current-head, producer, coverage and native approval fences
remain unchanged. Existing architecture/workflow contracts enforce the trusted
entrypoint and credential boundaries.

Allocate **five additional distinct SDK cases**: one successful two-credential
read plus retained bot review identity; two independent head/merge denials with
no PAT fallback or review write; one malformed native page; and one native
inventory above 3,000 records. Existing PAT-only fixtures prove compatibility.
The changed adapter retains the repository's coverage gates and MUST meet at
least 95% lines/statements and 90% branches/functions. Deterministic SDK clients
replace network and waits. No new policy or UI state needs new domain cases.

Operator recovery for a Checks denial is to restore the generated native token
binding and job Checks permission, then rerun the observer. Representative
technical state remains `merge-checks (http-403)`, `evidence-unavailable`, no
authorized review, and retained prior PR/reviews. Pending, successful and partial
review states keep the existing card/summary content; there is no extra comment
or localization surface. The approval guide MUST distinguish this job credential
from the fine-grained PAT and explain manual setup producer entry when private
Checks discovery is unavailable.

Acceptance: native read fixtures must return the exact configured App/workflow
check for the verified merge; denials, malformed pages and overflow must retain
the named causal failure and perform no native review. Existing producer/head
and final reread cases must remain green. DoD includes these five cases, changed
adapter coverage, types/lint, architecture, workflow/docs/specification gates,
generated bundles/catalog and Graphify. Deploying the corrected Action and
rechecking the private consumer is required for live acceptance; local fixtures
do not establish production recovery. Rollback restores the previous client
selection without changing native reviews.

Local implementation evidence: five new cases first failed against the old
client selection and then passed; the complete repository adapter suite passes
137 cases. Full coverage passes 710 suites and 11,890 tests, with 35 existing
skips; global lines/statements/functions/branches are 97.81/96.94/97.69/94.30%.
The changed adapter reaches 98.90% lines, 97.42% statements, 100% functions and
90.82% branches. These local facts do not claim native consumer recovery.


### Explicit closing-reference evidence — #803 (2026-10-30)

Approval linkage and description preservation share the bounded Markdown-aware
policy specified in `pull-request-lifecycle-and-enrichment.md`. The current body
must contain an explicit top-level single-line closing reference to the configured
branch's distinct issue in this repository; source spelling, source Markdown
context and target identity are checked together. Same-repository native IDs must
match the credential-bound repository, and the branch issue cannot be the PR
itself. Quoted/code/comment/contextual text, wrong repository/number, staged `Refs`,
missing body and owned temporary linkage metadata do not authorize this fact.
Native closing metadata alone is not a fallback that promotes staged work.

A valid description replacement retains existing verified closing intent within
its owned region even if the structured model flag is false. Replay therefore
keeps publication and this evidence aligned. Protected paths, human/bot identity,
producer attestation, CI/coverage, current-head Bugbot, rules and submission
freshness remain mandatory and unchanged. No native approval is inferred from a
successful publication or a recommendation-only consumer check.

The 62 new cases are allocated once under the PR lifecycle owner SDD; do not add
them again to this document's historical budget. Cross-layer cases use the actual
workflow, credential binding, publication adapter, configuration marker writer and
approval evidence adapter with controlled providers. They assert stable published
body, configuration, retained/missing native relationships, negative scope and
protected-path decisions, zero model credential exposure and zero native approval
writes. An old provider fixture is corrected to use PR42 / branch issue43,
matching the existing distinct-issue prerequisite rather than a self reference.

### Verification receipt attribution amendment

When a trusted policy requires a Bugbot verification receipt, approval MUST
authenticate the receipt through the immutable Actions artifact of the newest
authoritative producer run and attempt. The artifact binds the exact custom
Review Check Run ID to the receipt. The consumer then validates the effective
generation, digest, repository, PR, base and head. A custom check can belong
to a different suite than the workflow job. Display name, app and SHA alone
cannot replace the native artifact.

Missing, expired, altered, duplicate or cross-run artifacts withhold approval.
A later failed, incomplete or inconclusive attempt prevents an earlier clean
receipt from authorizing the same SHA. The same rule applies after rollback.
The legacy route remains available only when the trusted policy has never
required the new receipt.

The producer owns the single `copilot-bugbot-verification.json` member and
the `copilot-bugbot-verification-v1-<runId>-<attempt>` artifact. It contains
only the closed receipt and native identities. Source and model content do
not enter the artifact. Read and download permissions are `actions:read`.
The guarded-approval diagnostics distinguish listing, download and parse
failures without exposing rejected contents.

Nine consumer cases in `pull_request_approval_repository.test.ts` cover
the authentic custom check with a distinct suite and the eight missing or
invalid artifact routes. These cases belong to the 23-case
[verification provenance amendment](./bugbot-review-state-reconciliation.md#installed-verification-provenance-and-final-closure-amendment)
and are counted once. Existing enforcement, same-head policy transition,
subsequent-attempt and rollback consumer tests must also pass.


### Review-head attribution for a synthetic-merge execution

A trusted Bugbot workflow execution on the verified synthetic merge retains that execution SHA in native artifact metadata. Its custom Review check and identical receipt are tied to the actual reviewed PR head, not to the merge commit. The consumer validates both identities in their respective roles. The merge's exact current base/head parents must already be proven; stale or foreign parents cannot authorize it. `PullRequestApprovalRepository` has positive and negative regressions for a genuine merge-run artifact with respectively a head check and an incorrect merge check. This adds no configuration and preserves all current-policy, latest-attempt and rollback fences.

### Producer-trust audit clarification (#980)

The receipt-attribution amendment authenticates data/native context, not the
producer's executable code independently of its assertions. A matching run,
artifact, App, SHA and custom check ID does not establish the actual checkout or
truth of a fabricated clean result. A configured operator producer declaration
remains a trust prerequisite. Before a future enforced profile, the maintainer
must establish the exact reviewed workflow/executable revision and acceptable
producer execution trust; independent evidence beyond candidate-controlled
contents may be required. This audit does not supply that unavailable evidence,
add a new attestation service/schema, or change existing approval policy.

The existing fixed exclusions remain material: a fabricated clean current
receipt cannot authorize approval for edits to build/**, the source workflow or
action.yml. Test with a current head on every read to distinguish protected-path
from a later stale-head fence. Preserve the authenticated-data, same-SHA policy,
latest-attempt, rollback, human-review and last-verified boundaries. The earlier
broad action-edit approval route remains refuted, not a proven exploit.

The original bounded incremental budget was **14 packaged scenarios in one Node test
wrapper**: three protected edits; foreign receipt run/artifact run/SHA/App; prior
policy and attempt; ordinary authorized current data; stale/fresh rollback data;
and human approval/changes-requested. #1161 adds a **fifteenth** packaged case
that rejects the obsolete PR acknowledgment job name. Existing consumer/domain/use-case tests
are retained rather than counted again. Every packaged case keeps the head fixed
and records all local fake mutations. Protected and invalid cases have no
approval POST; the two positive data cases have one each, only to localhost.
There is no real GitHub write, credential, model call or production-mode change.
Run the packaged wrapper through the shadow-verification script, the existing
consumer suites, docs/spec gates and current-head native review. Register the
audit/fixtures in the capability catalog and preserve unsuccessful attempts.
The implemented source contract remains unchanged; a stronger architecture or
public policy needs its official SDD review before implementation.

### Latest Review precedence and stale approval correction (#1078)

**Observed failure.** On [PR #1075](https://github.com/vypdev/copilot/pull/1075), a successful same-head recheck preceded a failed native `Copilot / Review`. A bot `APPROVED` review was then posted after the failure because the observer used the older clean status card and CI but did not evaluate the newest Review Check. The previous approval and both Review outcomes remain historical evidence. This change does not revise the #975 qualification or turn on A→B.

**Required product result.** For a current-head Review Check, the newest Check Run ID is authoritative even when an older Check, status card, or native approval is green. The Check MUST be from GitHub Actions, on the exact PR head, and carry the installed progress identity binding PR number, current base, head, policy, run and attempt. A successful unreceipted Check MUST also bind to the authenticated completed run of an active installed Review workflow, exact PR association, unique Check identity, and its successful terminal source job. A required signed receipt MUST name that same Check ID, run, attempt and policy digest. It MUST be completed with `success` before guarded approval can be submitted or reported as already approved. A missing or in-progress Check is pending; a failed, neutral, skipped, foreign, malformed, cross-PR, old-base, or wrong-head Check blocks. If `Copilot / Review` is required by branch rules, its fixed producer gate MUST handle it without adding it to configurable CI `testChecks`. Any other undeclared required check still blocks. The observer MUST reevaluate the Check immediately before approval and after the POST readback; a later failure has a causal `review-check-*` decision instead of a generic success. A human `CHANGES_REQUESTED` review takes precedence over an older bot approval.

```mermaid
flowchart LR
  C[Current PR head] --> R[Newest Review Check]
  R -->|success| T[Authenticated installed run and terminal source job, or exact signed receipt]
  T -->|bound| B[Current Bugbot evidence]
  T -->|unbound| X
  R -->|missing or running| P[Pending assessment]
  R -->|failed, neutral or foreign| X[Blocked assessment]
  B --> I[CI, coverage and native reviews]
  I --> A[One guarded approval or existing approval]
```

Text equivalent: read the current PR head, select its newest Review Check, and only then consider the current Bugbot card or receipt, CI, coverage and native reviews. Pending Review leaves the assessment pending; non-success or foreign Review blocks it. The adapter owns pagination, provider identity, latest Check selection, authenticated run/workflow/job reads and exact signed-artifact Check binding; the pure approval policy owns the PR/base/head/run identity and decision; the use case owns rereads and the single approval POST; presentation owns the bounded card and Job Summary. A PR revision can execute source analysis code, so a self-declared Check identity never suffices; approval also retains the fixed protected-path exclusions for workflow and packaged runtime changes. No new variable, secret, token permission, runner, storage schema, or provider call to a model is introduced. Existing `recommend` and `off` defaults, head/base guards, fixed path exclusions, receipt provenance and human-dismissal rules remain in force. Older one-shot Review Checks without the progress identity fail closed until the matching source workflow is installed and this head is reviewed again.

**Visible states.** Pending: “Waiting for the latest Copilot / Review Check on this PR head; no approval will be posted.” Blocked: “The latest Copilot / Review failed; an older approval may remain in history. Inspect the Review Check and request a fresh review after the cause is fixed.” Complete: “The latest Review, CI, coverage and Bugbot evidence allow one exact-head approval.” The card shows the Review status beside CI and Bugbot, links the PR checks, and retains one editable comment. English and Spanish reasons identify missing, pending, failed and foreign Check states without raw provider text. Read-only `/copilot status` uses the same Bugbot gate and cannot report a stale clean Review as satisfied.

**Merge governance and partial success.** A bot approval accepted just before a later failed Review remains in GitHub review history; this change makes the observer's assessment and supplemental Approval Check blocked but does not silently dismiss that irreversible review. The `develop` protection was strengthened on 14 December 2026 to require the GitHub Actions `Copilot / Review` Check alongside the existing `CI Check`, retaining the strict up-to-date rule. GitHub counts `neutral` required Checks as passing, so a neutral result still requires human assessment or dismissal of any older bot approval before merge; this is a separately tracked governance gap, not evidence of an eligible automatic approval. A denied or incomplete Checks read fails closed and keeps the previous native review visible. A replay updates the same card and Check without a second approval POST.

**Incremental test budget: 32 distinct cases.** Nine pure policy cases cover missing, running, failed, neutral, foreign, wrong-head, legacy unbound, cross-PR and old-base Review; two cover a required Review Check and a human changes request after bot approval; three adapter cases cover newest failed, newer pending/foreign and duplicate identity; two use-case cases cover a failed Review after an existing approval and a failure after POST readback; one presentation case covers English/Spanish retained-approval guidance. Nine pure run-binding controls cover an exact installed run and wrong workflow, attempt, PR, head, repository, inactive installation, failed terminal source job and duplicate Check. Three pure policy controls cover an unverified run, mismatched signed Check ID and mismatched policy digest; one adapter control changes the authenticated run while retaining a syntactically valid Check; two use-case controls assert that pre-submit and post-submit failure cards show the same latest Check snapshot that caused their decision. A further pre-submit failure and read-only status projection provide depth beyond the floor. The packaged #980 producer-trust fixture supplies a valid current Review identity so its fifteen controls exercise the receipt boundaries and reject an obsolete PR job name; its foreign-app case still stops at the earlier Review-source gate. The first remote static check on #1089 failed because that fixture lacked the new identity and expected the old downstream decision; its first Codecov patch was 75.68% against the configured 80% target. The same SHA's Review was neutral with two real findings: unverified run claims and stale assessment evidence. Retain all three negative results. An earlier 669-control shadow pass preceded the policy-digest binding. The committed `46c99a361` then passed the full hook but failed one of 669 historical controls: the packaged fixture used `default` in the Review Check while its signed disabled-mode authority carried a digest. The consumer correctly blocked the mismatched Check. The fixture now uses that exact authority digest; retain this negative run and repeat the complete gate on a clean commit. Existing full-suite, changed-module coverage, typecheck, lint, build, specification, documentation, workflow, final-SHA CI, Codecov and native review gates still apply. The adapter tests use controlled provider pages, with no private case payloads or live approval POST. Acceptance requires a live guarded assessment on a normal PR. A failed Review seen before submission must yield a non-success Approval Check and no new approval; a failure discovered after GitHub accepted the POST must yield a blocked assessment while retaining that native review as partial-success evidence. Branch protection must preserve its existing rules while adding the Review Check; do not claim a neutral result blocks GitHub merges.

### Independent Review executable provenance — #1097 (2026-12-14)

The [#1096](https://github.com/vypdev/copilot/pull/1096) promotion review found a separate authorization gap: a valid source run, acknowledgment and protected writer receipt identified the Check but did not prove that the Review Action itself was outside the candidate PR checkout. The promotion was closed without merge. The code check, receipt and executable facts are distinct; a clean Check without all three remains non-authorizing.

```text
native current-head Review Check + exact writer receipt
  -> authenticated source run and acknowledgment
  -> PR event: equal workflow bytes at trusted base and candidate head
       + one published Action reference in the producer step
     issue_comment event: native run on the repository default branch
     review-comment event: no executable proof; non-authorizing
  -> executable verified -> remaining guarded gates -> at most one approval
```

Text equivalent: the adapter reads bounded GitHub workflow files, checks byte equality and the producer step; the domain consumes only `executableVerified`. Failed contents access carries `review-executable-base/head` and its closed HTTP reason. An available but candidate-controlled Action returns `review-executable-untrusted`. Example card text: “Review executable could not be verified as independent of PR-controlled code. Install the published Action and rerun Bugbot on this head.” The PR card and Job Summary must use that specific reason; no raw YAML, provider response or model text enters them. Existing receipts and human reviews remain intact.

The incremental test budget is **at least 15 distinct cases**: published tag and commit references, local/foreign/dynamic references, changed workflow bytes, missing/duplicate producer steps, malformed YAML, bounded canonical file decoding, actual installed source and setup workflow contracts, repository base/head reads, denied access, comment default branch, signed-verification compatibility and pure guarded/recommend decisions. Existing 189-case minimum and global coverage thresholds remain; the new parser and pure gate target full branch coverage. No new Variable, secret, permission, runner, or rollout mode is introduced. Documentation, capability catalog, workflow contract and final-SHA Review must be updated together. Acceptance is a controlled eligible PR receiving an approval only after a published-code Review; a PR workflow executing `./` must never be its authorization source. A neutral Review finding or missing receipt still blocks approval. The #975 negative qualification and A→B disabled mode remain unchanged.

The first [#1099](https://github.com/vypdev/copilot/pull/1099) Static run failed one of 669 package/security controls because the #980 loopback provider did not yet answer the new base/head workflow-content reads. It produced the closed `review-executable-base/invalid-response` diagnostic and no approval. The fixture now serves identical published-Action workflow bytes at those two revisions; its fourteen scenario inputs and expected decisions remain unchanged. The packaged wrapper passes locally against the built Action. The failed run remains visible and the final SHA needs fresh CI and Review.

The next #1099 Review on `2aa82b75e` completed neutral with one actionable finding: `review-executable` labels a `repos.get` metadata read as `contents-read`, giving the wrong recovery permission on denial. The diagnostic now uses `repository-read`; an adapter case forces HTTP 403 on that read and asserts the exact operation, reason, permission and non-approval. The neutral Review remains historical evidence and a new final-SHA Review is required.

### Canonical comment-run IDs — #1128 (2026-12-15)

The closed [#1127](https://github.com/vypdev/copilot/pull/1127) candidate passed CI and Codecov, but its final Bugbot Review remained neutral. The approval evidence adapter accepted only 40-character run IDs for an otherwise trusted `issue_comment` recheck, even though the shared Git object ID contract supports 40- and 64-character canonical IDs. That can block an eligible SHA-256 repository without any failure in its Review Check or protected writer receipt. The previous positive and negative checks remain historical evidence; no release was merged or published.

For `issue_comment`, executable provenance MUST accept a canonical nonzero SHA-1 or SHA-256 run head ID while retaining the exact default-branch, event, repository, installed workflow, source-run, acknowledgment-job and writer-receipt checks. A short, nonhex, zero-sentinel, padded or foreign run ID MUST fail closed. The adapter uses the existing domain `canonicalGitObjectId` rule, and the domain approval decision still requires the separate `executableVerified` and producer-bound facts. The PR card keeps its existing `review-executable-untrusted` blocker and links the Review and source run; there is no new variable, permission, model mode, schema or notification. A repo operator with a blocked comment recheck should inspect the source run's branch and ID and rerun a current-head Review after correcting the source. A valid 64-character run alone does not grant approval.

Incremental budget: **six distinct adapter cases** for valid canonical 40- and 64-character IDs, a short ID, a nonhex ID, a zero sentinel and a padded ID. Retain the wrong-branch, wrong-event, foreign-repository, denied-metadata, missing-receipt and later-failed-Review controls. Acceptance is guarded eligibility only when the complete authenticated comment-run evidence passes with either supported ID length; each invalid identity keeps `review-executable-untrusted` and zero approval POSTs. Validate typecheck, lint, full hook and coverage budgets, specification and documentation gates, final-SHA CI, Codecov and Bugbot Review. The release replacement remains subject to those gates and to its own production promotion review.

### Present comment-run identity — #1131 (2026-12-15)

The closed [#1130](https://github.com/vypdev/copilot/pull/1130) candidate passed CI and Codecov on its final SHA but Bugbot Review remained neutral. `canonicalGitObjectId(undefined) === undefined` let an omitted `issue_comment` run `head_sha` satisfy the executable identity comparison. The mocked provider response confirmed `executableVerified=true` and `producerRunVerified=true` before this correction. Preserve that failed control and the candidate's positive checks; no release was merged or published.

The adapter MUST require a present string before comparing the authenticated run head to its canonical nonzero SHA-1 or SHA-256 form. An omitted or non-string value fails closed even when the Review Check, default branch and protected writer receipt otherwise match. The adapter owns this runtime validation; the pure approval decision retains its independent producer and executable gates. The PR card uses the existing `review-executable-untrusted` recovery: inspect the source run's head identity and request a current-head Review after the provider response is valid. Flow: missing `head_sha` → `executableVerified=false` → blocked approval and zero native `APPROVE` posts. No schema, variable, model routing, signed policy, permission, threshold or historical evaluator changes.

Incremental budget: **three distinct negative adapter cases** for omitted, null and numeric run IDs, alongside the retained canonical 40- and 64-character positive controls and existing malformed/foreign negatives. Acceptance: the omitted case fails before the fix and all three fail closed after it; only complete canonical identities can establish executable provenance. Run focused and full-hook tests, coverage budgets, typecheck, lint, specification and documentation validators, then final-SHA CI, Codecov and Bugbot Review. A replacement production PR requires its own independent green Review before merge.

### Authenticate recommendation Review producers — #1109 (2026-12-15)

The closed promotion reviews [#1108](https://github.com/vypdev/copilot/pull/1108) and [#1136](https://github.com/vypdev/copilot/pull/1136) found that `recommend` skipped the authenticated Review producer read but the pure decision still required `producerRunVerified`. A clean Review could therefore yield a misleading `review-check-source` blocker. Both unmerged reviews and their findings remain negative evidence; this change does not revise them.

```mermaid
flowchart LR
  C[Current-head Review Check] --> P[Authenticate run, installed workflow, terminal source job and protected writer receipt]
  P -->|invalid or unreadable| B[Block with named source or evidence diagnostic]
  P -->|valid; recommend| R[Publish recommendation for human decision]
  P -->|valid; guarded| E[Verify executable provenance and all guarded gates]
  E --> A[Eligible native approval or specific block]
```

The repository adapter MUST perform the same bounded producer and protected-writer reads for `recommend` and `guarded`, including exact run/attempt, repository, PR, head/base, workflow, acknowledgment, Check ID and receipt binding. Only `guarded` performs the additional PR workflow executable-byte proof and may submit `APPROVE`. `recommend` leaves `executableVerified=false`; a valid producer may reach `recommend-mode`, while a wrong run or stale writer receipt remains `review-check-source` or a named evidence diagnostic. The domain decision and observer remain the authority for status and publication. No new Variable, secret, runner, model, rollout mode, threshold or native review write is introduced.

Incremental budget: **three distinct adapter controls** for valid producer, mismatched native run and stale protected writer receipt in `recommend`, plus pure policy controls that a verified producer with no executable proof recommends and an unverified one blocks. Existing guarded executable and producer controls must remain green. Update the operator approval guide so the Job Summary/card recovery for `review-check-source` is unambiguous in recommendation mode. Acceptance: the valid case first fails under the old adapter, then reaches a recommendation without reading PR executable bytes; both forged cases block. Run focused and full-hook tests, changed-module and repository coverage, typecheck, lint, specification/catalog and documentation validators, and final-SHA CI, Codecov and Bugbot Review. A controlled live recommendation after the reviewed release is required before claiming runtime recovery; it must not post `APPROVE` or claim that A→B ran while verification remains disabled.

The first [#1143 Review](https://github.com/vypdev/copilot/pull/1143) was neutral with one test-isolation finding: the mismatched-run mock also invalidated the protected writer run. The corrected guarded and recommendation controls now substitute only Review run 14, preserve writer run 80, and assert that no independent receipt diagnostic appears. Retain the neutral review as negative evidence and require a new final-SHA Review before merge.
### Branch-protected Review before native approval — #1138 (2026-12-15)

The closed [#1136](https://github.com/vypdev/copilot/pull/1136) promotion review identified a post-submit race: GitHub can accept the bot's `APPROVE` while the observer's immediate reread sees a failed Review. Publishing a blocked assessment does not revoke the native review. GitHub [requires repository administration or delegated dismissal authority to dismiss a review on a protected branch](https://docs.github.com/en/rest/pulls/reviews#dismiss-a-review-for-a-pull-request); a generic runtime cannot assume that grant. GitHub [lets the same collaborator request changes and blocks merge until that collaborator approves again when pull-request review is required](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews). This feature uses a compensating `REQUEST_CHANGES` review with the existing PR-write permission, then confirms it by reading native history. The prior finding and the unmerged candidate remain historical evidence. `develop` currently requires `Copilot / Review`, but the product must protect any configured target branch.

```text
read target branch rules → pinned required PR workflow and no separate Review status? → no: blocked, zero APPROVE posts
                                      yes → verify exact current Review Check and other evidence
                                          → reread rules before POST → one head-bound APPROVE
later Review fails on same head → GitHub's required workflow gate blocks merge
accepted APPROVE + ineligible reread → reread unchanged guarded policy
    changed/unavailable → no compensating POST or card; fail observer, inspect earlier review
    unchanged → bot REQUEST_CHANGES on same head → reread native reviews
                 confirmed → blocked assessment; unknown → pending assessment
```

Current amendment to the 2026-12-15 design: the pure domain policy now requires the pinned organization PR workflow with a native terminal gate for the supported required-workflow PR activities (`opened`, `synchronize`, `reopened`) in `guarded` mode and skips the lifecycle `closed` event; a draft becoming ready must synchronize or close and reopen for a fresh required attempt, and rejects a separate required `Copilot / Review` status. The GitHub adapter reads classic protection and effective workflow rules; the application use case rereads that evidence immediately before submitting. `recommend` retains its assessment without a native approval. `copilot doctor` reports `approval.rules=fail` for a missing or untrusted workflow or a conflicting separate Review status and gives the operator the branch-rule action. After an accepted approval becomes ineligible while rules remain readable, stale-review dismissal is active, and the required workflow remains pinned, the observer asks the same bot to request changes on that head and confirms the newest bot review before declaring a settled block. An unconfirmed POST or readback yields `compensation-unknown`, not a settled block; a confirmed change request yields `approval-compensated`. The older native approval remains in history, and the new review is linked from the card. The conditional Actions write grant for guarded comment rechecks is specified in A8; no new model, runner, automatic dismissal or merge bypass is introduced.

The requirement must remain non-configurable. Setup and doctor inspect every selected target, while runtime rechecks the actual PR base. A branch-rule change between the pre-submit reread and GitHub's acceptance is an external administrator race: the observer reports the new state and attempts a same-head compensating review only while rules remain readable, stale-review dismissal is active, and the required workflow remains pinned. If any prerequisite disappears, it posts no change request, reports `compensation-superseded` after an accepted approval, and leaves the older native review for operator assessment. It reports a settled `approval-compensated` only after confirming the change request and rereading effective stale-dismissal and trusted workflow rules. Operators must restore the required workflow or dismiss the older approval manually before merging. Existing approvals are not retroactively rewritten. Rollback to `recommend` or `off` stops new native approvals but retains GitHub's review history; an earlier approval requires operator assessment.

Before any compensating `REQUEST_CHANGES`, the application rereads `PR_APPROVAL_POLICY` and requires the exact guarded policy bytes first observed. It also confirms fresh readable rules, stale-review dismissal, and the pinned required PR workflow. A changed policy yields `compensation-policy-changed`; an unreadable policy yields `compensation-policy-unavailable`. Both leave the earlier approval unsettled, skip the native review and PR card/Check write, and fail the observer run with a causal Job Summary and operator recovery. This closes the rollback race without making `recommend` or `off` mutating. The policy read and GitHub review POST are not atomic; later changes still require a fresh observation and operator assessment of any earlier native review.

The final [#1141 Review](https://github.com/vypdev/copilot/pull/1141) found two more races. A pending Review after an earlier approval is a wait, not established ineligibility: it MUST remain `review-check-pending` and MUST NOT trigger `REQUEST_CHANGES`, including immediately after an accepted approval POST. For a terminal ineligible decision, the observer MUST reread PR evidence immediately before compensation and require the bound repository, PR number, head, base, base ref, bot identity, Review branch requirement and pinned producer to match the captured snapshot. It also requires complete review history, the bot's latest same-head review to remain approved, and fresh evidence still to be ineligible. A changed fact yields `compensation-superseded`; an unreadable or diagnosed snapshot yields `compensation-evidence-unavailable`. Both skip the native POST and assessment publication, fail the observer with a specific Job Summary recovery, and leave the earlier approval for operator inspection. The reread and POST are not atomic, so the existing post-submit confirmation remains required. These findings and the neutral Review result remain negative evidence until the final SHA passes review.

```mermaid
flowchart LR
  A[Earlier bot approval] --> B{Latest decision}
  B -->|pending| C[Wait; keep earlier review visible]
  B -->|terminal ineligible| D[Reread policy and PR evidence]
  D -->|changed or unreadable| E[No POST; causal recovery]
  D -->|trusted workflow gate absent| E
  D -->|same revision and unsafe| F[One REQUEST_CHANGES]
  F --> G[Read back native review]
```

**Historical #1146 compensation requirements, superseded by the current guarded workflow gate.** The following #1146 Review chronology, 30-case budget and acceptance wording record the rule in force at that time: a separately required, App-pinned `Copilot / Review` status. They remain evidence of the earlier negative reviews. For the current contract, compensation requires the trusted pinned required PR workflow and an authenticated current-head Review Check; a separately required Review status blocks guarded readiness. The current gate and compensation requirements above and the later #1140 amendments govern implementation and new acceptance.

The neutral [#1146 Review](https://github.com/vypdev/copilot/pull/1146) found a further compensation gap, tracked in [#1148](https://github.com/vypdev/copilot/issues/1148): an earlier approval and equally absent required Review rule could reach `REQUEST_CHANGES` and leave an unconfirmed mutation. Preserve that Review result. Under the historical rule, an older approval observed without readable rules, stale-review dismissal, or an App-pinned required Review could not cause a compensating native review. A rule lost after an accepted approval returned `compensation-superseded` without a PR card write.

The incremental budget for these races is **at least eleven distinct cases**: initial and post-submit pending Review; repository, PR, head, base, required Review and pinned producer changes; evidence-read failure, a recovered Review, and an earlier approval observed while Review was never required. The existing policy rollback, ambiguous POST and confirmed readback cases remain mandatory. The action and English/Spanish card tests must distinguish `compensation-superseded` and `compensation-evidence-unavailable`; full suite, coverage, specification, documentation, final-SHA CI, Codecov and Bugbot gates still apply.

The fourth neutral #1146 Review on `a9200068d` found two further races, tracked in [#1150](https://github.com/vypdev/copilot/issues/1150). An initially eligible observation that sees a same-head bot approval and terminal ineligibility during its pre-submit reread MUST enter the same exact-revision compensation flow; a pending Review, moved revision, or changed policy MUST NOT trigger a native mutation. The policy MUST be reread after fresh evidence collection and immediately before the compensating POST. Changed or unavailable policy yields `compensation-policy-changed` or `compensation-policy-unavailable` and no PR write or assessment. Three focused regressions failed before correction and passed after it; add them to the 22-case floor for a **25-case minimum** without reducing any earlier budget. The Review also reported review-comment producer exclusion as a finding. This is the existing deliberate #1097 security contract: the installed review-comment runtime checks out a PR merge ref and calls the local Action, so even a correctly bound run and protected writer receipt MUST remain non-authorizing in guarded mode. Its neutral Review and finding remain visible until final-SHA review assesses the explicit contract and test. No policy, threshold, model, credential, runner, or rollout change is introduced.

The fifth neutral #1146 Review on `f613a8029` found the diagnosed post-submit recovery gap, tracked in [#1151](https://github.com/vypdev/copilot/issues/1151). A same-head bot approval observed after `APPROVE` while the effective rules read is diagnosed and unavailable MUST yield `compensation-evidence-unavailable`, with no compensating native review and no PR assessment/card publication. If the approval is not visible, `publication-unknown` remains pending but MUST likewise publish no assessment from that diagnosed snapshot. The typed diagnostic and its retryability remain in the Job Summary; an operator inspects native reviews and restores the named evidence read before rerunning. Two focused regressions failed before correction and passed after it, extending the previous 25-case floor to **27 distinct cases**. The fifth neutral Review stays as negative evidence until final-SHA CI, Codecov and Bugbot Review pass. No approval policy, threshold, model, credential, runner, or rollout change is introduced.

The sixth neutral #1146 Review on `8557daf36` identified [#1152](https://github.com/vypdev/copilot/issues/1152): after an accepted `APPROVE`, an older same-head approval followed by a newer native `DISMISSED` review MUST preserve the canonical `approval-dismissed` recommendation. It MUST NOT report `compensation-unknown`, whose wording implies an active approval may remain. A latest `CHANGES_REQUESTED` likewise preserves the current decision; when the latest review does not prove dismissal or a blocking change request, compensation remains unsettled. The new focused dismissal regression failed before correction and passed after it, extending this feature's race floor to **28 distinct cases**. The neutral Review remains negative evidence until final-SHA gates pass. No automatic repost or dismissal permission is added.

The seventh neutral #1146 Review on `cd2dffc5f` identified [#1155](https://github.com/vypdev/copilot/issues/1155): if a pre-submit reread first finds a same-head bot approval after the required Review rule disappears, declined compensation MUST produce `compensation-superseded` without a native review or PR assessment. The focused case failed before correction and passed after it. This extends the race floor to **29 distinct cases**; earlier neutral Reviews and the failed first CI attempt remain negative evidence.

The eighth neutral #1146 Review on `ab4aa0da9` identified [#1159](https://github.com/vypdev/copilot/issues/1159): an exactly capped native review page can be incomplete without a separate adapter diagnostic. When post-submit readback contains the accepted approval but `reviewHistoryComplete` is false, the observer MUST report `compensation-evidence-unavailable`, attach the typed `reviews/page-limit` evidence failure, and publish no assessment or compensating review. The focused case failed before correction and passed afterward, extending the race floor to **30 distinct cases**. The first CI attempt on this SHA failed on a durable I/O fixture deadline, and its same-SHA failed-job rerun passed; preserve both in #1106.

| Area | Incremental minimum | Evidence |
|---|---:|---|
| Pure policy | 2 | guarded missing Review blocks; recommend without Review stays non-mutating |
| Application and race | 19 | missing rule makes zero approval or compensation POSTs; accepted approval followed by failed Review gets one confirmed change request only while Review remains required; a removed rule after an accepted approval, including one first seen on pre-submit reread, reports `compensation-superseded` without assessment; ambiguous or failed compensation stays pending and retry reads first; diagnosed or incomplete post-submit evidence suppresses assessment, while dismissed-review readback retains its distinct safe decision; rollback to recommend/off and unreadable policy prevent compensation before and after approval POST |
| GitHub rule adapters | 3 | classic and ruleset required contexts are read; missing, unpinned and mismatched sources remain distinct from stale dismissal |
| Setup doctor and content | 4 | guarded blocks, recommend assesses; English/Spanish cards and Job Summary distinguish required Review, confirmed compensation, unknown compensation and policy rollback |
| Action boundary | 2 | policy change or unreadable policy fails the run without publishing a PR assessment |

The **30-case floor** supplements existing tests and repository-wide coverage budgets. Acceptance: with `guarded`, a complete clean Review but no required Review branch context yields `review-check-not-required`, one blocked assessment and no native review, including when an older approval exists; an unpinned or foreign source yields `review-check-source-not-required`; adding an App-pinned rule permits the ordinary eligible path. If an accepted approval becomes ineligible while Review remains required, one head-bound `REQUEST_CHANGES` from the same bot must be confirmed before a settled blocked result; a failed or ambiguous compensation stays pending without a blind duplicate POST. A rule removed after an accepted approve results in `compensation-superseded` without a change request or PR assessment. A policy change to `recommend` or `off`, or a failed policy reread, prevents that native POST and PR card write, fails the Action run, and names the earlier approval for operator assessment. A later observation sees the confirmed change request and does not approve the same head again. The branch rule independently vetoes a later failed Review. Validate SDD/catalog/docs, changed-module coverage, full hook, final-SHA CI, Bugbot Review, Codecov, and a controlled live PR without changing A→B rollout or the #975 historical result.

### Bind the installed terminal job and retain recovery without a card — #1161 (2026-12-16)

The tenth [#1146 Review](https://github.com/vypdev/copilot/pull/1146) remained neutral. The installed PR review workflow has one job, `Copilot - Pull Request`, while the producer gate expected a separate `Acknowledge Bugbot status card` job. That mismatch makes a genuine Review fail `review-check-source` even with the protected writer's exact receipt. The Review also found that a failed card publication can leave the `compensation-unknown` Job Summary without a recovery, and that the setup doctor SDD described missing guarded Review rules under incompatible states. These are tracked in [#1161](https://github.com/vypdev/copilot/issues/1161). Preserve the neutral Review and its findings as negative evidence; the independent #975 qualification is unchanged.

```mermaid
flowchart LR
  C[Current-head Review Check] --> R[Exact installed run and attempt]
  R --> J{Event-specific terminal job succeeded?}
  J -->|PR: Copilot - Pull Request| W[Exact protected writer receipt]
  J -->|Comment: acknowledgment job| W
  J -->|missing, failed or duplicate| B[Block with review-check-source]
  W --> E[Continue normal eligibility gates]
```

The producer adapter MUST bind the exact event-specific terminal job in the authenticated installed run. The current native PR workflow names its single `Copilot - Pull Request` job; admitted comment runs name their existing acknowledgment jobs. Run conclusion must be successful, and zero or multiple matching jobs fail closed. The separate protected writer receipt still binds the custom Review Check ID; terminal job success alone never authorizes approval. A later two-job PR workflow requires an explicit producer-map and test update before activation. This change does not add a producer, workflow trigger, permission, runner, Variable, review write, or model call.

When a compensating review cannot be confirmed and the card also fails to publish, the English and Spanish Job Summaries MUST state that an earlier approval may remain active, ask the operator to inspect native reviews and rerun after evidence stabilizes, and warn against relying on that earlier approval. `copilot doctor` MUST report unreadable target-rule facts as `skipped`, while an absent or unpinned required Review in `guarded` mode is `fail`; `recommend` may pass without that Review rule when its other rule facts are safe. The operator should repair the named source job, protected receipt, rule or publication failure, then run a current-head Review and observer. No historical assessment is rewritten.

Incremental budget: **at least seven distinct controls** for the installed single PR job, a nonexistent PR acknowledgment substitute, a failed run, a duplicate matching job, English and Spanish Job Summary recovery when card publication fails, and one packaged Action case that rejects the old PR acknowledgment name. Retain the comment workflow, protected receipt, wrong attempt and foreign producer controls. Acceptance: the valid PR producer first fails under the old job map and passes after correction; each invalid identity blocks, the exact receipt remains mandatory, and neither a missing card nor an unavailable recovery results in native approval. Validate the SDD and catalog, docs, full coverage and hook, then final-SHA CI, Codecov and Bugbot Review before promotion. The deliberate same-head compensation block remains in force: a confirmed bot change request requires a new head or maintainer review before approval can proceed.

The first static CI attempt on `ada6ad2b` failed its packaged approval trust control: the fixture still identified the prior acknowledgment job for a native PR source, so the corrected bundle blocked with `review-check-source` instead of reaching the expected current-head approval decision. Preserve that failed attempt. The fixture now models the one-job installed PR workflow and adds an explicit old-job-name rejection; the remaining receipt, run, attempt and review-history cases are unchanged. A new SHA must pass the full shadow verification gate before promotion.

The same SHA's Review was neutral with a separate valid protected-writer finding, tracked in [#1163](https://github.com/vypdev/copilot/issues/1163) and specified in [Bugbot review-state reconciliation](bugbot-review-state-reconciliation.md). The Approval producer's single-job authentication is insufficient if the terminal writer cannot publish its exact Check receipt after a completed one-job PR run. The writer now admits only that staged path with a successful exact run and job, then retains its Review Check, currentness and receipt gates. Comment rechecks keep their active acknowledgment requirement. Until a writer receipt exists, `recommend` and `guarded` remain blocked; no historical Review or approval is retroactively authorized. This adds the #1163 seven-control writer budget alongside the #1161 producer and presentation budget, with final-SHA CI, Codecov and Bugbot Review still required.

The subsequent `892b4799` Review remained neutral for [#1164](https://github.com/vypdev/copilot/issues/1164): a review-comment workflow executes the PR merge revision and could present an exact-looking Check to the protected writer. Independent red tests exposed the same trust-boundary gap for PR review-state and branch-push workflows that run `./`, a changed native PR workflow and an issue-comment source outside the default branch. The writer now rejects those untrusted sources before card or receipt publication. It reuses Approval's exact base/head published-Action predicate for a native PR source and requires default-branch plus canonical workflow SHA for an issue-comment recheck. Both retain their existing Check and currentness gates. The #1098 review-comment publication path is historical, not a current authorization. Retain the negative Review and require the expanded #1164 regression budget and final-SHA checks before promotion.

### Anchor native Review provenance to trusted default — #1175 (2026-12-16)

The #1174 neutral Review exposed a gap in the earlier identical-base/head predicate: a PR can select an author-controlled same-repository base, so matching candidate files do not establish trusted executable provenance. The writer and guarded Approval MUST additionally compare both bounded workflow files byte-for-byte with the workflow read from the repository's authenticated default branch. The target base ref MUST be the default branch or the existing configured development branch. A PR retargeted while a writer waits loses currentness. The pure predicate verifies the single published Action step only after this authoritative equality; all other steps are covered by whole-file equality. An unavailable or malformed authority read blocks Approval with a closed `review-executable-authority` or `review-executable-repository` diagnostic. An equal but untrusted candidate workflow yields `review-executable-untrusted` and zero native APPROVE posts. A valid default-branch issue-comment recheck retains its separate run-SHA and protected-writer receipt checks.

The scope is the existing guarded policy and its GitHub adapter; recommendation-only mode retains its advisory semantics. The trusted writer uses the existing `DEVELOPMENT_BRANCH` configuration already available to setup and installed workflows; no new model, threshold, permission, artifact schema, or public setting is introduced. If development's workflow lags the default source, native evidence remains blocked until the branches align; an authorized `/copilot recheck` from trusted default may provide a separate current-head Review. The assessment explains the blocked evidence and links the Review run, rather than suggesting that a green Check alone permits approval. Existing English/Spanish layouts and responsive card structure remain unchanged.

Additional acceptance budget: at least **four distinct guarded adapter cases** for valid authoritative workflow, equal candidate-controlled extra steps, an unconfigured target branch, and denied authoritative content. Reuse the shared pure and writer tests listed in the [Bugbot SDD](bugbot-review-state-reconciliation.md#authoritative-native-review-workflow--1175-2026-12-16). Keep the previous #1097 and #1164 failures as history. Final-SHA CI, Codecov, Review, specification and workflow validators, and the full local hook must pass before promotion; guarded Approval remains inactive wherever the organization policy is not enabled.

### Scope Review Check selection to one PR on a shared head — #1112 (2026-12-18)

Release candidate #1111 exposed a false approval block: a newer Review Check for PR B displaced PR A's own valid Check because both PRs pointed to the same head SHA. The final gate rejected B's identity, but the diagnosis for A was misleading. The historical neutral Review remains negative evidence and is not reclassified.

Before latest-ID ordering, the pure policy MUST exclude only a Review Check whose closed external identity names a different PR, whose authenticated App slug is `github-actions`, and whose identity head agrees with the Check and current head. This exclusion is a routing decision, never approval authority. Duplicate Check IDs in the complete response, malformed or missing identities, another App, and a Check whose identity disagrees with its attached head remain non-authorizing or fail closed. Among the remaining Checks, a newer result for the current PR supersedes an older success even when pending, failed, neutral, or malformed. The selected Check still requires the installed producer run, exact PR association, terminal job, writer receipt, executable provenance and all existing guarded gates. No setting, threshold, mode, permission or workflow changes.

| Evidence on one head | Selected for PR A | Consequence |
|---|---|---|
| Older valid A; newer closed Actions identity for B | A | Continue all normal source and eligibility checks. |
| Older valid A; newer malformed or untrusted foreign-looking Check | Newer ambiguous Check | Block with the existing source diagnostic. |
| Older valid A; newer pending or failed A | Newer A | Wait or block; do not recover the older success. |

The table is the operator's textual decision flow. The [guarded approval guide](../docs/pull-requests/guarded-approval.mdx) explains the shared-SHA case next to Review evidence. A narrow or mobile check list keeps the PR number and outcome in text, without relying on color. No native approval is posted by the regression tests.

The incremental floor is **three distinct cases**: one pure policy case covering foreign, malformed, wrong-head and same-PR identities; one repository case with A and B sharing a SHA; one repository case retaining ambiguous or untrusted newer Checks. Existing newest-failure, pending, foreign-App and duplicate-ID tests remain mandatory. Focused tests, typecheck, lint, repository-wide coverage, specification/catalog validation, final-SHA CI, Codecov and Bugbot Review must pass before merge. The implementation changes only the pure predicate and GitHub read adapter; the policy remains independent of provider DTOs.

Acceptance: for a common head, PR A's Review evidence selects its own latest applicable Check despite B's newer valid Check; any newer ambiguous or same-PR non-success still blocks; every later approval gate and reread uses that selected fact. The final public PR and its checks provide reviewable evidence; no live approval POST is required to prove this selection bug fix.

### Keep the guarded merge gate closed after a later inconclusive Review — #1140 (2026-12-19)

**Implementation candidate (2026-12-21; live acceptance pending).** The supplied PR workflow includes `Copilot / Guarded Merge Gate` as an `always()` native terminal job for each supported required-workflow PR activity (`opened`, `synchronize`, `reopened`). The workflow still receives `closed` for lifecycle work but skips the terminal gate on that event; closure does not start a required merge-gate attempt, and reopening establishes a fresh gate attempt before merge. The initial candidate failed the gate for every skipped source analysis, including fork PRs and bot-authored events. The later #1285 change below gives authenticated forks a narrow human-decision path and analyzes same-repository bot-authored PRs; neither path has passed its live canary yet. Other skipped or incomplete analyses still fail the gate. It compares the analysis and acknowledgment job results, the closed status-card handoff, the current PR/base/head, the source run and attempt, and the unique successful `Copilot / Review` Check. GitHub run paths may carry an `@ref` suffix, which the gate strips before comparing the workflow path; executable source identity is validated separately. The job checks out `github.workflow_sha` and executes that source, not PR-head code. PR analysis uses `queue: max` without a `cancel-in-progress` field, as required for ruleset workflows; an authorized same-head command from a PR conversation or inline comment validates the required workflow rule, the current Review identity, and GitHub GraphQL’s executed-file URL against the pinned source SHA before requesting a complete source PR workflow rerun. A PR-controlled same-path run or unavailable provenance blocks that command. A malformed workflow entry in effective branch rules is treated as guarded and blocks the ordinary comment Review route until the pinned source is proven. The source verifier shares the strict native workflow contract and rejects enabled or dynamic `continue-on-error` on protected jobs and steps while allowing literal `false`. An in-flight run that observes a closed PR fails with a named `pull-closed` reason; closure cannot turn stale evidence into a passing gate. The terminal gate reports a named semantic failure when its evidence is invalid or inconclusive. Runtime approval and setup/doctor require the exact organization workflow rule pinned to a reviewed master ancestor containing this terminal job. The local tests cover these decisions; source-rule installation, GitHub ordering, rerun behavior and C14–C17 remain live acceptance gates. The implementation is not evidence that `develop` or `master` is already guarded-safe.

**Status:** Draft. The GitHub ordering claim in R1 remains **unproven** until the controlled live sequences C14 and C15 pass with the installed product gate. This section belongs to the guarded approval capability, not to the pre-branch SDD gate. It preserves the earlier Review and approval history, including any neutral or failed attempt. The current `develop` rule requires `Copilot / Review` but has an approval minimum of zero; it cannot demonstrate what happens to an earlier native approval under a one-approval rule.

#### Problem and boundary

GitHub permits a required Check with `neutral` or `skipped` conclusion to satisfy a required-status rule ([protected branch behavior](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)). A guarded native `APPROVED` review from an older successful attempt can remain on the same head when a newer Review is inconclusive. The approval observer already selects newer evidence and can post `REQUEST_CHANGES` as compensation, but it runs after the Check and cannot guarantee that no merge window existed before its wake. The isolated public baseline below demonstrates mergeability after a skipped Review; it is not an exploitation of the installed Bugbot workflow. A green Verification Check in disabled or shadow mode does not prove model B ran.

On 2026-12-19, [synthetic PR #1254](https://github.com/vypdev/copilot/pull/1254) used an isolated protected base requiring one native approval and its GitHub Actions Review job. Run `50473601322` first produced Review success and a native approval on the same head; attempt 2 skipped Review while the earlier approval remained, and GitHub still reported `CLEAN`. It was closed without merge. [Synthetic PR #1255](https://github.com/vypdev/copilot/pull/1255) added a separate required `always()` gate on another isolated protected base. Run `50474085925` produced success then a skipped Review on the same head; the gate failed and GitHub reported `BLOCKED` while the earlier approval remained. It too was closed without merge. Both use public synthetic content and temporary isolated rules; neither proves the installed product's attempt-start ordering, comment rechecks, neutral outcomes or completed C14/C15 acceptance.

[Synthetic PR #1258](https://github.com/vypdev/copilot/pull/1258) exercised a neutral custom Review Check and an `always()` gate, both pinned to GitHub Actions on an isolated base requiring one approval. [Run `50484385898`](https://github.com/vypdev/copilot/actions/runs/50484385898) first produced a successful Review and gate plus native approval on head `c2e66731b5a499c9a30195af98416a2b7126ca5a`; GitHub reported `CLEAN`. Attempt 2 on that same head concluded Review `neutral` at 11:58:33 UTC. At 11:58:41 UTC the gate was still pending, the earlier approval remained and GitHub reported `BLOCKED`; the gate then failed at 11:58:59 UTC and GitHub remained `BLOCKED`. The PR was closed without merge. This verifies the isolated provider sequence for neutral and immediate pending behavior; it does not prove the installed product gate, its trusted receipt handling or comment rechecks. R1 and C14/C15 remain open until those product paths pass.

**Local implementation finding (2026-12-19).** The unpublished prototype starts a custom PR-head gate from the analysis progress adapter. The installed pull-request acknowledgment job has `if: always() && needs.copilot-pull-requests.result != 'skipped'`; the comment acknowledgment also excludes a skipped source job. If analysis is skipped, neither the prototype's start nor that terminal path runs. An earlier successful gate can therefore remain the latest PR-head result. Focused policy and adapter tests do not satisfy C04 or R1. The implementation must give the required GitHub gate an independent always-running job path that is pending before analysis work, reports failure for a skipped source, and preserves a blocking result if terminal verification is unavailable. A comment recheck needs its own PR-head start and terminal path; its default-branch job Check cannot itself serve as a required PR-head status. Keep this failure visible and do not activate or claim the guarded merge invariant until both paths and C14/C15 are demonstrated.

**Producer identity constraint.** [GitHub's protected-branch contract](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) pins a required check to its context and GitHub App, and warns that duplicate job names across workflows make status results ambiguous. It does not pin the rule to one workflow run or our signed Review receipt. This repository's PR analysis job currently has `checks: write`, so the design must prove the required gate cannot be replaced by another check from that same App and context. Verify the trusted producer boundary in the live C14/C15 setup; if the existing status-check rule cannot provide it, evaluate an organization ruleset required workflow or a distinct trusted publisher before activation. Do not count the observer's exact receipt validation as proof of GitHub's merge rule.

**Required-workflow event constraint (verified 2026-12-19).** GitHub's [ruleset workflow troubleshooting guide](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules) lists only `pull_request`, `pull_request_target` and `merge_group` as supported triggers for a required workflow. For PRs, the default activities are `opened`, `synchronize` and `reopened`; configured event filters are ignored. A rule created after a PR is open does not start that workflow until a new commit, branch update or close and reopen. Therefore a pinned organization workflow may secure a PR-event attempt, but cannot by itself close the merge gate when `/copilot recheck` starts an `issue_comment` attempt on the same head. The product path must either route that recheck through a trusted rerun of the actual required workflow, or prove an independently required, authenticated gate closes first. A canary that only passes on PR opening is insufficient for R1, C14 and C15. [GitHub's required-check troubleshooting guide](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) also says a newer run of the same workflow supersedes an older Check, but this ordering still needs a controlled same-head test for the exact required producer.

| ID | Requirement and invariant |
| --- | --- |
| R1 | In `guarded`, the actual required GitHub gate is pending from the start of each new same-head Review on eligible same-repository PRs, and fails closed if that Review is neutral, skipped, incomplete or timed out. A skipped same-repository Review has a trusted always-running terminal path. Authenticated fork PRs use the narrowly scoped human-decision path in #1285. Setup and doctor reject a target rule that does not require the exact gate and trusted producer. If this ordering cannot be established, R1 stays blocked and the rollout makes no merge-safety claim. |
| R2 | For same-repository analysis, only a later trusted, complete Review for the same PR, current base/head and effective policy may restore gate success. Authenticated forks use the separate current-head human decision in R1 and C18/C34/C43, without model analysis. A stale, foreign or duplicate event cannot restore an older success. |
| R3 | Keep the prior native `APPROVED` in history. The observer may add `REQUEST_CHANGES`, but the merge block does not depend on observer latency or dismissal privilege. Never claim compensation without confirmed native readback. |
| R4 | Preserve `off` and `recommend` behavior, existing policy scope, A→B model selection, coverage/CI gates, findings thresholds and source trust boundaries. No new automatic merge or weakening of `develop`/`master` protections. Guarded PR comment rechecks require the explicitly scoped runtime Actions write grant documented in A8; no other runtime privilege is added. |
| R5 | Checks, Job Summaries and cards explain pending, blocked, compensated and restored outcomes with a specific cause and recovery action. Provider, branch-rule and readback uncertainty remains visibly unresolved, with no raw model content. |

#### Operator flow and state ownership

```mermaid
stateDiagram-v2
  [*] --> Pending: new trusted Review attempt on current PR and head
  Pending --> Blocked: neutral, skipped, incomplete or timeout
  Pending --> Clean: trusted complete Review and all retained gates pass
  Blocked --> Pending: later trusted attempt starts
  Clean --> Pending: later same-head attempt starts
  Blocked --> Unresolved: gate or native readback unavailable
  Unresolved --> Pending: operator repairs evidence and reruns
```

Text equivalent: a new Review must remove the prior success from the **actual required merge gate before work begins**. Its trusted terminal writer reports failure for every outcome other than a complete clean Review. A later trusted clean attempt may reopen the gate. If GitHub cannot order or expose these transitions, `guarded` is not ready for activation on that target. The observer's native review is supplemental evidence, not the clock that closes the gate.

When a source attempt emits no deferred Review handoff, including a superseded analysis, the terminal gate fails with `handoff-missing`. A nonempty handoff that cannot be decoded fails with `handoff-invalid`. A failed or skipped analysis takes diagnostic precedence as `analysis-incomplete`, even when no handoff exists. These are distinct diagnostics and none can restore an older success.

Pure domain policy decides whether the terminal job's evidence is clean and current. The read-only terminal action validates the exact source run, PR/base/head, handoff and native Review Check; its nonzero exit is the required workflow's blocking result. The guarded comment use case asks a semantic rerun port to authenticate the rule, prior run and author before requesting a complete workflow rerun. Runtime approval and setup/doctor read the effective workflow rule and pinned source. No PR-controlled result, event timing or older Check may reauthorize a gate after a newer attempt begins. The required workflow's native result, rather than a custom Check written by the analysis job, is the merge authority; C14–C17 must prove GitHub enforces that distinction.

#### Configuration, UX and recovery

Use the existing project `PR_APPROVAL_POLICY` and `BUGBOT_VERIFICATION_MODE`; do not add a model or threshold setting. `guarded` setup and doctor must verify that the effective target rule requires the exact gate and pins its producer. Missing, unreadable or ambiguous rules block native approval and report one repair action; absence of the required gate is a configuration failure, not a warning. Existing `off` and `recommend` defaults and precedence stay intact. The policy is stored in the existing repository or organization Variable; no migration is needed. The gate transition rule is non-configurable. Recovery consists of repairing the named Review or rule failure and rerunning a trusted Review on the current head; a new head must still satisfy existing stale-approval protections.

Representative English Check/card copy: “Review pending on this revision. An earlier bot approval remains in history; this merge gate is waiting for the current Review. Open the current Review run.” “Review inconclusive: required gate failed after a neutral result. Rerun Bugbot Review on this revision.” “Compensation could not be confirmed. Inspect native reviews and rerun after the provider recovers.” “Later trusted Review passed; the current gate is restored. Check CI and coverage before merging.” Spanish equivalents: “Revisión pendiente en esta revisión; la aprobación anterior sigue en el historial y el bloqueo de merge espera la revisión actual.” “Revisión inconclusa: el bloqueo obligatorio falló tras un resultado neutral. Reejecuta Bugbot Review en esta revisión.” “No se pudo confirmar la compensación; revisa las aprobaciones nativas y reejecuta tras recuperar el proveedor.” “La revisión confiable posterior pasó y restauró el bloqueo actual; comprueba CI y cobertura antes del merge.” Each rendered state links to its current trusted run or assessment, names the PR/head when space permits, uses text rather than color alone and excludes raw prompts, responses and credentials.

#### Evidence and test budget

**Seventeen distinct new or strengthened cases minimum**, with these named cases as the budget and reciprocal requirement map. Unit and packaged tests cannot replace the controlled GitHub sequences. For C14–C17, use an isolated protected PR with an approval minimum of at least one, an actual required trusted gate, and the same head across success → native approval → neutral/skipped; record public PR, base/head, check/run IDs, attempt, mergeability and UTC times immediately after the inconclusive result and before any observer wake. C16 and C17 distinguish the required PR-event workflow from a same-head comment recheck. Do not weaken `develop` or `master` to manufacture evidence. If a race cannot be observed independently of the observer, retain R1 as blocked.

| Case | Layer and scenario | Requirements |
| --- | --- | --- |
| C01 | Pure policy: newer pending attempt supersedes older clean same-head Review. | R1, R2 |
| C02 | GitHub adapter: trusted start publishes and reads back pending on the required gate before work. | R1, R2 |
| C03 | Terminal writer: neutral attempt publishes failure, never neutral success on the required gate. | R1, R5 |
| C04 | Workflow integration: skipped Review job still reaches trusted terminal failure path. | R1 |
| C05 | Workflow integration: timeout or incomplete Review remains failed or pending, never clean. | R1, R5 |
| C06 | Use case: later trusted complete Review alone restores success with exact PR/base/head/policy. | R2 |
| C07 | Use case: duplicate and out-of-order start/finish events cannot resurrect old success. | R1, R2 |
| C08 | Adapter: changed base/head or policy blocks stale restoration and native approval. | R2, R4 |
| C09 | Adapter: foreign PR, forged App, malformed Check, wrong attempt or a PR-controlled workflow at the pinned path cannot write/release or rerun the required gate. | R1, R2, R4 |
| C10 | Observer: earlier `APPROVED` remains; confirmed `REQUEST_CHANGES` is supplemental and not needed for immediate gate block. | R3 |
| C11 | Failure/recovery: provider, effective-rule or native-readback failure is unresolved; no unconfirmed compensation claim. | R3, R5 |
| C12 | Setup/doctor: missing, unpinned or unreadable required gate fails guarded readiness. | R1, R4, R5 |
| C13 | Presentation: English/Spanish pending, blocked, compensated and restored examples identify cause, action and safe link. | R5 |
| C14 | Controlled GitHub: neutral same-head sequence blocks merge before observer wake despite prior approval. | R1, R2, R3 |
| C15 | Controlled GitHub: skipped same-head sequence blocks merge before observer wake despite prior approval. | R1, R2, R3 |
| C16 | Controlled GitHub: the required workflow executes from the pinned source on a new same-repository PR event; a skipped analysis job produces a blocking terminal result rather than an accepted skipped job. The authenticated fork exception is tested separately. | R1, R4 |
| C17 | Controlled GitHub: `/copilot recheck` from a PR conversation or inline comment on the same head proves the executed workflow file is the pinned source, closes the actual required gate before model work and keeps it closed after a neutral or skipped result despite a prior approval. | R1, R2, R3, R4 |

Traceability in the other direction: R1 → C01–C05, C07, C09, C12, C14–C17; R2 → C01–C02, C06–C09, C14–C15, C17; R3 → C10–C11, C14–C15, C17; R4 → C08–C09, C12, C16–C17; R5 → C03, C05, C11–C13. Existing guarded approval, producer identity, coverage, recovery and B-mode tests remain mandatory. Focused policy/use-case/adapter tests, workflow contract tests, full hook and coverage, specification/catalog and documentation validators, then final-SHA CI, Codecov and Bugbot Review must pass. C14–C17 are live acceptance gates before issue closure or guarded rollout of this changed contract.

Update [guarded approval setup](guarded-pull-request-approval-setup-and-doctor.md), [operator documentation](../docs/pull-requests/guarded-approval.mdx), workflow setup and the capability catalog evidence alongside any implementation. Start by proving the ordering of the actual GitHub gate in a controlled environment; implement pure decision, use case, trusted publisher and doctor checks; then exercise the seventeen cases and publish only public evidence. If the ordering guarantee is unavailable, leave R1 unresolved and report the exact missing provider or workflow capability. Definition of Done: R1–R5 hold, C01–C17 have recorded results, all specified validators and exact-head checks pass, and the negative historical #975 qualification is preserved.

### Human-review path for excluded PRs and conditional recheck grant — #1285 (2026-12-21)

The earlier separate required `Copilot / Review` status conflicts with the trusted required workflow. A present `neutral` or `skipped` Review Check can satisfy that separate required status, while an absent Review Check can leave a human-review PR blocked. The current guarded contract uses only the pinned organization PR workflow as the merge gate. The observer still requires an authenticated current-head Review Check for a native bot approval. Setup, doctor and runtime block native approval while the separate Review status is required or the trusted workflow is absent. Existing `develop` protection has not yet been migrated; local tests alone do not authorize a rollout or a branch-rule change.

The source workflow analyzes same-repository PRs, including bot-authored code changes. At this stage its repository workflow also listed `ready_for_review`, but required-workflow rules ignored that activity filter: a draft PR becoming ready needed a fresh required attempt on `synchronize` or `reopened` before the gate could pass. The later C49 amendment removes that unsupported trigger. The gate rejects both an event that began while draft and a live PR that remains draft, including when draft analysis is enabled; a same-head ready transition cannot inherit a draft success. Bot-authored PRs still require a human decision and never receive native bot approval. A fork cannot access analysis secrets and takes a read-only exception only when both secret-bearing jobs were skipped. The terminal gate authenticates the PR event, repository and fork IDs, open current head/base and base ref, source run/path/attempt, configured bot identity, and complete native review history. It also requires a current-head approval from a different human reviewer with repository write permission, independent of the branch's configured approval count. A prior review still in `APPROVED` state by the authenticated configured bot blocks the exception even when its `commit_id` is older: [GitHub can retain that approval when stale dismissal is not enforced](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches). A `DISMISSED` older review does not block by itself, but a separate still-`APPROVED` review does. Review bodies are user-controlled: a copied guarded-approval marker from another reviewer is not proof of bot identity and cannot veto the human path. The guarded policy never approves forks, so a fork cannot acquire a native approval from that policy before this exception; an operator migrating from a policy that did approve forks or rotating bot accounts must audit surviving native approvals before enabling the exception. An incomplete inventory, missing identity, stale source or malformed provider response also blocks. The success summary reports the verified human approval and issues no PR mutation. Closure and same-repository skips remain failures. No PR-controlled workflow or `pull_request_target` execution is introduced.

Guarded PR comment rechecks rerun the trusted required workflow with the runtime PAT. `copilot setup` grants repository Actions write whenever either issue-comment automation (PR conversation commands) or PR review-comment automation (inline commands) is selected, even while approval is `off` or `recommend`: `/copilot recheck` reads the live policy and may need to rerun the required workflow after guarded mode is enabled. Without either comment route or release/hotfix automation, Actions read remains sufficient; release and hotfix routes independently require Actions write. A denied rerun reports the exact grant and leaves existing reviews/checks untouched. An uncertain rerun response directs inspection of the workflow attempt before retry. The runtime bot identity remains the existing `COPILOT_BOT_LOGIN` Variable; fork exception readiness fails if it is absent or invalid. No new Variable, model, threshold, runner or release is introduced.

**Incremental budget: thirteen distinct controls C18–C30**, additional to C01–C17. C18 authenticates a current fork with complete review history and a verified human approval; C19 blocks a prior approval by the configured bot and C20 prevents a copied marker in another reviewer's body from impersonating that bot; C21 blocks absent bot identity; C22 blocks denied, malformed or page-limited review history; C23 blocks stale live head/base/ref; C24 blocks a same-repository skip disguised as fork; C25 proves bot-authored same-repository analysis with no native self-approval; C26 proves setup/doctor/runtime reject a separate required Review status or missing trusted workflow; C27 proves Actions write for each guarded comment route, denied rerun diagnostic and Actions read for recommendation parity. C28 admits `ready_for_review` for a bot-authored same-repository PR and still excludes lifecycle mutation. C29 distinguishes an older review still `APPROVED`, which remains blocking, from a provider-`DISMISSED` review, which by itself does not block a verified human path. C30 accepts another valid required-workflow filename containing spaces without treating it as an ambiguous protected source, while malformed traversal and control-character paths stay blocking. The controlled live fork and bot-authored canaries remain required before #1285 can close. The original C14–C17 same-head protected-workflow canaries remain required before #1140 can close or guarded rollout can be declared ready. Preserve the earlier failed #1284 Reviews, including the `ec04e57a6` findings on the issue-comment grant and user-controlled review marker, and all #975 negative evidence.

The first remote static check on #1284 at `847ac974c` failed because the packaged #980 consumer fixture still declared the superseded separate Review status as required. Its expected downstream decision was therefore masked by `review-check-conflicts-with-gate`. The fixture now models the pinned workflow as the merge gate; its existing fifteen producer-trust controls pass against the packaged Action. Keep that remote failure visible and repeat static CI on the corrected final SHA. This fixture correction neither weakens a production branch rule nor changes the negative #975 qualification.

The distributed `setup/workflows/copilot_pull_request.yml` runs in a consumer repository. Its `github.workflow_sha` names that consumer's workflow commit, so the gate checks out official Action code at the exact immutable commit recorded in the reviewed template, not through the mutable `v3` tag used by the analysis step. The source repository workflow retains its own immutable `github.workflow_sha`. A newly distributed template requires a release containing the pinned gate action; before then the guarded rollout remains blocked. Rotating the gate implementation requires a new reviewed commit, template pin and validation together. The effective branch rule still pins the official required workflow source, and the approval observer authenticates that rule and its run. A PR base outside the policy's configured target roles follows the ordinary comment Review path when its effective branch rules have no required guarded workflow. A selected guarded target whose workflow rule disappeared fails with `required-workflow-missing` and the operator must restore that rule before retrying. A malformed present rule remains blocking. The `issue_comment` handler dispatches an in-scope guarded recheck to the complete trusted PR workflow rerun and does not publish the merge gate itself. These are configuration and routing corrections, not live proof of C14–C17.

The Review on `4f2c277cc` failed with three findings. C28 and C30 reproduced the missing bot `ready_for_review` admission and the false ambiguity caused by a separate workflow filename with spaces before correction; both pass afterward. C29 addresses the older-approval finding with an explicit fail-closed boundary: an old review still in `APPROVED` state may count under a branch rule without stale dismissal, so the fork gate cannot infer that it is inactive from `commit_id` alone. A provider-`DISMISSED` old review permits the human path. The first local hook passed 1,006 suites and 22,304 tests but failed lint because a control-character regex violated `no-control-regex`; the path validator now uses code-point inspection, with a negative control-character fixture. Preserve this local failure and the earlier red Review. Final-SHA hook, CI, Codecov and Review remain required.

Review on `7732eec351` failed with two additional findings after CI and coverage passed. C31 asserts that the source workflow checks out its own workflow commit while the consumer setup template obtains an exact official gate commit; it cannot ask `vypdev/copilot` for a consumer commit or trust a moving tag. C32 asserts that an out-of-scope PR base without the required guarded workflow uses ordinary comment Review even if guarded policy is configured elsewhere, while a present malformed workflow remains blocking. These two strengthened controls extend C18–C30 without changing their earlier results. A distributed release containing the pinned gate and an actual pinned required-workflow canary remain separate rollout prerequisites; local tests alone cannot establish C14–C17.

Review on `84d72241e8` failed with three findings. The stale invariant above and the selected guarded target losing its workflow rule were valid; C32 now explicitly covers an out-of-scope base and C33 covers a selected target with no required workflow, including configured branch names. The reported ordinary `issue_comment` route for an in-scope guarded recheck was not reproduced: the command handler inspects the route and invokes `rerun` of the source PR workflow, with no ordinary Review invocation in that branch. The failed Review remains recorded; a passing replacement Review and protected live canary are still required.

Review on `19ca32ac2c` failed with three findings after exact-head CI and coverage passed. A fork PR has no analysis Review Check by design, so its guarded recheck must identify the prior trusted PR workflow through the newest completed native merge-gate Check associated with the exact PR, base ref, base SHA and head. C34 verifies that association and maps its linked Actions job to the source run and attempt before rerun; C35 blocks an absent or stale-base association, a newer gate with stale evidence, or mismatched job identity, and C36 blocks a mismatched fork head repository. The source file, unique gate job, attempt and new pending gate remain mandatory. If GitHub omits the native Check association on a fork, the recheck fails with a named diagnostic and a maintainer must inspect the gate; live fork acceptance remains unproven. C37 confirms that a separate bot review in `DISMISSED` state does not erase another review still in `APPROVED` state. GitHub [dismissal changes the state of the particular review](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/dismissing-a-pull-request-review), so the second finding does not justify admitting that still-active approval. The third finding corrected the wording above: an absent Review Check can block a separate required status, while a present skipped or neutral conclusion can satisfy it. Preserve this failed Review and the red gate; the replacement SHA still needs CI, coverage, Review and C14–C17 plus fork/bot live canaries.

Review on `400c92f003` failed with one valid finding after exact-head CI and coverage passed: a Check Run ID is not a guaranteed Actions job ID. C38 proves a fork recheck can correlate a Check and job with different IDs by the Check's repository-bound Actions details URL and the job's reverse `check_run_url`; C39 rejects a foreign details URL or mismatched reverse link. The existing source-run, unique gate-job, attempt and next-pending-gate checks still apply. The positive regression failed before correction and passed afterward. Preserve the failed Review and gate; the replacement SHA needs full hook, exact-head CI, coverage, Review and the live canaries before rollout.

Review on `6e00a41e35` failed after exact-head CI and coverage passed. The SDD and operator guide had incorrectly promised a required gate on PR closure; GitHub ruleset workflows use only the default PR activities `opened`, `synchronize` and `reopened`, regardless of configured `types`. An in-flight attempt can still fail with `pull-closed`; reopening establishes the new required attempt. The repository workflow's `ready_for_review` activity also cannot substitute for a fresh required attempt after a draft becomes ready. C40 reproduces the missing Spanish `guarded-workflow-not-required` reason and action before correction and passes afterward. Preserve the failed Review and red gate; final-SHA CI, coverage, Review, native gate and C14–C17 plus fork/bot canaries remain required.

Review on `a679bb0004` failed with three findings after exact-head CI and coverage passed. C41 reproduces a retargeted PR whose new base branch points to the same commit: both the ordinary and authenticated-fork gate paths must compare the live base branch name with the triggering PR event before checking the ref and Review. The two focused regressions failed before correction and pass afterward. The setup SDD now distinguishes an absent Review Check from a present skipped or neutral conclusion. The third finding concerns the consumer template's mutable `v3` gate source: the distributed gate must use an immutable reviewed source revision bound in the pinned workflow; this is addressed in the next commit after the corrected gate bundle has an immutable commit ID. Preserve the failed Review and red gate; final-SHA CI, coverage, Review and live C14–C17 plus fork/bot canaries remain required.

C42 initially rejected a mutable `v3` or different unreviewed digest as the consumer gate checkout while accepting the exact `c38b6420229de37654a03e3868273b6cc83c796d` Action commit. That commit contains the corrected gate entrypoint and compiled bundle; its complete local hook passed 1,006 suites, 22,321 tests and lint. The source repository workflow retains `github.workflow_sha`; the consumer setup template carries the immutable reviewed digest and its validator shares the same closed value. A gate implementation change requires a new digest, template and tests. C41–C42 add two distinct controls beyond C01–C40, without counting retries as cases. The `a679bb0004` Review and gate failure remain negative evidence; this change still needs final-SHA CI, coverage, Codecov, Review and the controlled C14–C17 plus fork/bot canaries before guarded rollout.

Review on `b4eb09c9b` failed with three findings after exact-head CI and coverage passed. C43 tests the authenticated fork path with no human approval, a current-head write-permission human approval, stale/dismissed or superseded reviews, unreadable permission and an author self-review. The gate must fail with `human-review-required` until it verifies an eligible human approval even if branch rules require zero reviews. C44 tests a draft PR and a draft event that became ready at the same head on both same-repository and fork paths: neither can leave a passing required gate; a new non-draft required event is needed. The third finding treated a `DISMISSED` review as if it erased a separate `APPROVED` review. C37 and the fork action test retain the blocking active approval; the contract and operator guide now say that a dismissed review does not block by itself. C43–C44 add two distinct controls beyond C01–C42, with focused negative and positive variants. The distributed template and its closed validator now pin `6658611bc11d2dd933c6962fee2987bbb3cb1089`, the exact first commit containing the updated gate source and compiled bundle; the earlier `c38b6420229de37654a03e3868273b6cc83c796d` pin remains historical evidence. Preserve the `b4eb09c9b` red Review and gate along with all earlier attempts. The replacement SHA needs full hook, exact-head CI, coverage, Codecov and Bugbot Review; C14–C17 and live fork/bot canaries remain rollout gates.

Review on `84cd1ce1c5` failed with two findings after exact-head CI and coverage passed. C45 covers a runtime PAT configured while approval is `off` or `recommend` but either PR comment review route is enabled: the command still inspects the live policy and effective branch rules, so setup must require repository Variables read, Administration read and Actions write, plus organization Variables read when the policy is stored there. The permissions policy and runtime documentation now state that contract. The other finding assumed the required workflow's `GITHUB_TOKEN` lacked Metadata read because it is absent from the editable `permissions` map. The actual protected gate job [recorded `Metadata: read`](https://github.com/vypdev/copilot/actions/runs/50890279798/job/157126452613) alongside Actions, Checks, Contents and PullRequests read, so its collaborator-permission endpoint has the documented grant. The existing fork gate retains `human-permission-unverified` when the lookup is denied. Preserve this failed Review and red gate; a replacement SHA still needs exact-head CI, coverage, Review and guarded gate, followed by C14–C17 and live fork/bot canaries before rollout.

Review on `88076297b2` failed with two actionable findings after exact-head CI and coverage passed. C46 separates the explicit PR review commands: only `/copilot recheck` can rerun the required guarded workflow; `/copilot analyze`, `/copilot review` (including supported overrides) and `/copilot findings` retain their existing review route and do not require a repository-write actor or Actions write for a rerun. The setup contract in A8 now matches C45 and the permission policy across `off`, `recommend` and `guarded` modes. Preserve this failed Review and red gate as negative evidence. The replacement SHA needs final hook, CI, coverage, Codecov, Review and guarded gate; C14–C17 and fork/bot canaries remain separate live rollout gates.

Review on `be4ce6ff0` failed with three findings after exact-head CI and coverage passed. The SDD's setup sentence contradicted A8 and C45, so it now states the actual Actions write grant for either PR comment route in every approval mode. C47 reproduces an older eligible current-head human approval hidden behind sixteen newer read-only approvals; the fork gate now checks every distinct qualifying reviewer in its complete bounded review inventory, stopping at the first verified writer. The third finding requests `administration: read` on the job-local `GITHUB_TOKEN`, but [GitHub documents Metadata read for this collaborator-permission endpoint](https://docs.github.com/en/rest/collaborators/collaborators#get-repository-permissions-for-a-user), and the [workflow permission syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions) does not offer an Administration grant. The existing protected job has already recorded Metadata read as noted above; an actual denied lookup remains `human-permission-unverified`. Preserve the red Review and all earlier negative attempts. A replacement SHA still needs full hook, exact-head CI, coverage, Codecov, Review and guarded gate; C14–C17 and live fork/bot canaries remain separate rollout gates.

Review on `0020000cd` failed with one valid finding after exact-head CI, coverage and Codecov passed: C28 admitted a PAT-authored `ready_for_review` event, but the analysis-only use case still returned without reviewing it. C48 follows that event through the use case to Bugbot, while asserting that title, description and issue-link enrichment remain untouched. Its focused regression failed before the allowlist correction and passed afterward. The source and operator guide now describe the same route, and the catalog records the use case and its test under this capability. Preserve the red Review and gate at `0020000cd` alongside earlier attempts. The replacement SHA needs full hook, exact-head CI, coverage, Codecov, Review and guarded gate; C14–C17 and live fork/bot canaries remain separate rollout gates.

Review on `394f310022` failed with two valid security findings after exact-head CI, coverage and Codecov passed. C49 supersedes the earlier C28/C48 ready-event admission: [GitHub required workflows use only the default PR activities](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules), so a `ready_for_review` run can publish an unprotected Review without a new required gate. The source and distributed workflows now subscribe only to `opened`, `reopened`, `synchronize` and lifecycle `closed`; the validator rejects adding ready back. Both normal and PAT-authored analysis skip the unsupported event, and a directly invoked terminal gate rejects it. A draft becoming ready must synchronize or close and reopen before a fresh required attempt. The earlier red Reviews and tests remain historical evidence of the prior contract; they do not prove the revised safety claim.

C50 extends the authenticated human-decision fence to a same-repository PR authored by the configured bot or another GitHub App bot. The terminal gate resolves the configured bot by immutable ID, also recognizes a GitHub `Bot` author type, and checks a complete bounded review inventory, a current-head approval from a different human with verified write permission, and absence of an active configured-bot approval. No human, stale/dismissed/read-only review, missing bot identity, incomplete history or denied permission fails with a named cause even if branch rules require zero approvals and Bugbot's Review is clean. Ordinary human PRs retain the normal exact-head Review and writer checks. The user-facing summary reports the gate outcome without publishing review text. The gate cannot guarantee that a human review will remain approved after its snapshot; rollout must verify the effective branch rule and live dismissal behavior before treating the protected workflow as sufficient for bot PRs. No production rule is changed by this patch.

**Incremental test budget: two distinct controls C49–C50**, with positive and negative variants in the gate action, use-case, admission-policy and workflow-validator suites. Acceptance requires the reviewed gate bundle and an immutable matching consumer pin, full local hook and specification validation, exact-head CI/coverage/Codecov/Review, then live C14–C17 plus bot/fork canaries. Documentation in the Bugbot detection, PR capability, workflow setup and guarded approval pages must state the supported events and the human decision boundary. Preserve the `394f310022` red Review and gate as negative evidence; this amendment does not qualify guarded rollout by itself.

The gate implementation and compiled bundle were locally validated in `fa0967813f504437d60a6e512932685bbea32109`; its full hook passed 1,006 suites, 22,359 tests, 35 configured skips and lint. The distributed template and closed validator pin that immutable source commit. The final pin commit still needs its own complete hook and exact-head remote checks. The source repository workflow continues to execute `github.workflow_sha` rather than PR-head code.

Review on `3aa75b2dd` failed with two valid findings after exact-head CI and coverage passed. C51 tests a workflow PAT prepared while approval is `off` and either PR comment route is enabled: guarded recheck reads native Check identities only through the comment job's `COPILOT_EVIDENCE_TOKEN` (`GITHUB_TOKEN`), while the PAT performs the Actions rerun. Missing job-local Checks access blocks with `check-token-unavailable`; setup does not request an unsupported fine-grained PAT Checks grant. The workflow contract already requires the comment Action step to receive that token and the job to grant Checks access. C52 tests a PR head, base commit or base branch changing after the initial read but before rerun: the adapter refreshes the PR immediately before dispatch and rejects a stale revision. It refreshes again after observing the new pending gate, so a change during dispatch cannot be reported as a successful current-head recheck. An unavailable refresh gets a named diagnostic. The pre-dispatch read cannot make GitHub's rerun API atomic with a concurrent PR update; the post-dispatch read detects the changed revision and keeps the command's outcome unresolved. These two controls extend the budget to **52 distinct cases** without counting retries or coverage variants as new cases. The failed Review and red gate remain negative evidence; C14–C17 and live fork/bot canaries remain required before guarded rollout.

Exact-head Static and Build passed on `ef34028de`; its coverage job completed all 1,006 Jest suites and the configured module coverage budgets, then failed the P024 setup-acceptance evidence gate because the ledger still named the previous permission test. The result remains red. The correction updates the existing P024 evidence name and local web setup SDD; it does not add a new guarded test case or lower any coverage threshold. The replacement SHA still needs exact-head CI, complete acceptance evidence and Review before merge.

Review on `b548e10d3` failed with two findings after exact-head CI and coverage passed. C53 follows a bot-triggered `synchronize` event on a human-authored same-repository PR through the read-only Bugbot route; ordinary lifecycle, issue and native approval mutations remain excluded. C54 rejects fork, malformed author, unrelated actor and unsupported event variants on that route. C55 resolves `COPILOT_BOT_LOGIN` with repository Variable precedence over organization and treats unreadable inventories as unverified. C56 requires guarded setup to block an absent, malformed or unreadable effective login before Apply and requires read-only doctor to name the same blocker. The protected gate still resolves the live GitHub bot ID; a syntactically valid Variable is not proof of identity or PAT permission. These **four distinct incremental controls** extend the guarded budget from 52 to **56 cases**. Setup preview may report the missing prerequisite without mutation; non-preview guarded setup cannot proceed. The bot-triggered path must still complete the exact Review handoff before the required terminal gate can pass. No branch protection, release or workflow privilege changes are part of this correction. Preserve the failed Review and red gate as negative evidence; full local and final-SHA checks plus C14–C17 and live fork/bot canaries remain required before guarded rollout.

On `d28655fabe448439b1e81ae53c68327569243204`, the exact-head CI Check passed, but Codecov reported one uncovered changed line and four partially covered changed lines. That result does not meet the required complete patch coverage. Additional variants of C52, C55 and C56 exercise an unavailable initial PR read, a personal repository, an invalid organization fallback and an offline guarded preview. They cover the previously missed branches without adding distinct cases to the **56-case** budget or changing setup behavior. The failed coverage report remains part of the evidence; a replacement SHA still needs complete Codecov patch coverage, CI and Review.

Review on `d28655fabe448439b1e81ae53c68327569243204` failed with three actionable findings after the exact-head CI Check passed, while Codecov reported one uncovered and four partially covered changed lines. C57 requires a readable effective `pull_request` ruleset rule with at least one required approval and stale dismissal before the protected gate can pass for forks or bot-authored PRs; the separate gate verifies that a qualifying human actually approved those PRs; dismissing the only qualifying approval must then block native merge even when an earlier gate succeeded. Missing or unreadable rule evidence has a distinct terminal reason, and setup and doctor report the same prerequisite. C58 requires exact supported PR activities in the pinned workflow source, rejecting `ready_for_review` and extra triggers before trusting a protected producer. C59 rejects invalid GitHub login syntax including consecutive hyphens for the configured bot and candidate human reviewer. These **three distinct incremental cases** extend the guarded budget from 56 to **59 cases**; coverage-only variants remain part of C52, C55 and C56. The previously failed Review and Codecov report remain negative evidence. The revised gate source needs a new immutable consumer pin, complete local hook, exact-head CI, Codecov and Bugbot Review. C14–C17 and live fork/bot canaries remain separate rollout gates; no production rule changes occur here.

Review on `9fc7ef4a761446e7d055067745d9926f8f0698c4` failed with two findings after exact-head CI and coverage passed. One finding correctly identified Unicode case-folding in the case-insensitive GitHub-login regex: a non-ASCII character can match an ASCII letter even though GitHub would reject that login. C60 requires ASCII letters, digits and single internal hyphens while still accepting ASCII case variants; setup, doctor and the protected gate use the same domain policy. The focused regression failed before correction and passed afterward. The other finding asserted that `GET /repos/{owner}/{repo}/rules/branches/{branch}` requires repository Administration read. [GitHub's endpoint contract](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch) instead specifies Metadata read and permits unauthenticated access for public repositories. Keep the token read-only and the gate fail-closed on read failure; no Administration permission is added. The incremental guarded budget is now **60 distinct cases**. Preserve the red Review as evidence; the replacement SHA still needs a new immutable gate-source pin, full hook, exact-head CI/coverage/Codecov/Review, and live rollout canaries C14–C17 plus fork/bot observations.

The gate implementation and compiled Action bundle were verified in immutable `865a5807b009628625ad3a2491d9c3ab60b96428`: its complete hook passed 1,008 suites, 22,421 tests, 35 configured skips, build and lint. The distributed consumer workflow and its closed validator now pin that exact commit. The first hook attempt failed only on three new test-format lint errors; after correction the complete hook passed. The earlier red Review, gate and Codecov outcomes remain visible. This pin commit itself still requires its complete hook and exact-head remote CI, coverage, Codecov and Bugbot Review. Guarded live qualification remains pending.

Review on `248b668b9778b018aade702451b52630ebf6e30c` failed with two actionable findings after exact-head CI and coverage passed. C61 requires the terminal job to skip only a lifecycle `closed` event, while still running after any open-PR activity and keeping an in-flight close fail-closed. Both the installed and distributed workflow, the trusted source recognizer and the workflow validator must agree on that exact condition; a skip for `synchronize` is rejected. C62 rejects surrounding whitespace in `COPILOT_BOT_LOGIN` during setup and at the terminal gate, matching workflows that compare the raw configured value to `github.actor`. The budget is now **62 distinct cases**. The red Review and guarded gate remain negative evidence; this change does not install a required workflow rule or qualify live guarded approval. A new immutable consumer pin, complete local hook, exact-head CI, coverage, Codecov and Review, plus live C14–C17 and fork/bot canaries, remain required before rollout.

The source implementation and compiled Action bundle passed the complete hook at `fd6dc95773e15a9fc06ea02307b67b0eb76d41eb`: 1,008 suites, 22,425 tests passed, 35 configured skips, build and lint. The distributed workflow and closed source policy now pin that exact source commit. The pin commit itself still needs its complete hook and exact-head remote CI, coverage and Review; neither this local result nor the prior failing gate qualifies guarded rollout.

Review on `308ef9f9224eaa2372a1b1c82ae3a15a2af55fab` failed with one retained actionable finding: when the configured bot login differs from the PAT owner, a same-repository bot-triggered PR event could enter the normal lifecycle path. C63 routes supported `opened`, `reopened` and `synchronize` events from either authenticated PAT identity or a syntactically valid configured bot login to review-only; forks, unsupported events and malformed logins remain excluded. C64 requires both installed and distributed PR analysis steps to pass `COPILOT_BOT_LOGIN`, and makes workflow validation and native coordination reject a missing binding. These **two distinct incremental controls** raise the guarded budget from 62 to **64 cases**. The mismatch is a configuration error to correct before relying on guarded approval; review-only admission prevents PR lifecycle mutation while it is being diagnosed. Preserve the failed Review and gate as negative evidence. The source bundle, a new immutable consumer pin, complete hooks, exact-head CI, coverage, Codecov and Review, and live C14–C17 plus fork/bot canaries remain pending.

The source implementation and compiled Action bundle passed the complete hook at `1b10e5895c4f33557a7a4307fb1a8d999aa0f647`: 1,008 suites, 22,429 tests passed, 35 configured skips, build and lint. The distributed workflow and closed source policy now pin that exact source commit. The pin commit itself still needs its complete hook and exact-head remote CI, coverage, Codecov and Review. The prior failed Review remains recorded and guarded live qualification remains pending.

Review on `f00a3ec0efb29dadcd7631917339435dac782d09` failed with two findings after exact-head CI and coverage passed. C65 makes the configured GitHub login validator compare the complete ASCII-regex match with the input and exercises final LF, CR, line separator and paragraph separator. A replay on Node v24.20.0 of the prior regex without `/m` rejected all four final terminators; the reported acceptance was not reproduced in that runtime. The explicit equality preserves the full-input contract independently of `$` behavior. C66 requires a guarded `/copilot recheck` receipt to acknowledge only dispatch of the required protected workflow and to direct the operator to its terminal gate. A same-repository PR runs model analysis; a fork intentionally skips that job and uses verified current-head human approval through the protected gate (C18, C34 and C43). The fork finding's claim that a model Review must run conflicts with this preregistered contract; the prior receipt's wording was misleading and is corrected. The added unrelated-actor variant of C63 and a single reuse of the configured login value cover the public Codecov partial branch on the policy diff. These **two incremental controls** raise the guarded budget from 64 to **66 distinct cases**. Keep the failed Review, gate and prior partial Codecov report as negative evidence. The replacement source and immutable consumer pin still require complete hooks, exact-head CI, complete patch coverage and Review; live C14–C17 and fork/bot canaries remain required before guarded rollout.

The replacement source implementation and compiled Action bundles passed the complete hook at `524f2cc49a755bf892ead0e4b9d91ac01469715f`: 1,008 suites, 22,433 tests passed, 35 configured skips, build and lint. The distributed workflow and closed trusted-source policy now pin that exact source commit. The pin commit itself still needs its complete hook and exact-head remote CI, coverage, Codecov and Bugbot Review. This local result does not qualify live guarded rollout.

The first Review on `8a6b77452e09271df969249bda044246fed5c2d4` failed on an asserted draft-to-ready gap. Required-workflow rules do not create an attempt for `ready_for_review`; C40 already requires a fresh supported event after a draft becomes ready. That finding was explicitly dismissed with a recorded bot receipt, and the same-SHA recheck preserved the failed first attempt. The recheck then failed with a different valid finding: the observer could submit a guarded native approval after the effective human-review minimum disappeared, even if a previously completed terminal gate remained green. **C67 adds one distinct rule-drift control** across the pure decision, native rules adapter and pre-submit/post-submit observer: it reads the current effective ruleset minimum with the existing Metadata grant, requires the same qualified human-review rule as the terminal gate, blocks the approval POST if it disappears, and leaves an earlier approval for operator assessment when compensation would be unsafe. Focused regressions failed before correction and passed afterward. The guarded incremental floor rises from 66 to **67 distinct cases**; no previous threshold or negative Review is revised. Full local hooks for both source and consumer pin, exact-head CI, complete Codecov patch coverage, Bugbot Review, and live C14–C17 plus fork/bot canaries remain required before guarded rollout.

The next exact-head static check on `0708bf144` failed because the packaged #980 trust fixture still modeled stale-review dismissal without an approval minimum. Its previously expected approval is correctly blocked by C67. The fixture now models one required approval for its positive controls and separately checks that removing the minimum blocks approval. This adds depth to C67 without changing the 67-case budget or revising the failed check. The same SHA's coverage job also failed when an unrelated Git source-snapshot fixture exhausted its strict object-import deadline; that failure remains separate, and complete remote coverage is still required.

The source implementation and compiled bundles passed the full hook at `be9f9ba30bd12b5e5c6ce583fadd5fa952bb1e94`: 1,008 suites, 22,440 tests passed, 35 configured skips, build and lint. The distributed workflow and closed trusted-source policy now pin that exact source commit. The pin commit still needs its own full hook and exact-head CI, coverage, Codecov and Bugbot Review; this local result does not qualify live guarded rollout.

Review on `ab809e9d10dbea76e97bdc96db581b3e55918513` failed with five new findings while exact-head CI and public Codecov diff coverage passed. Four findings are actionable. **C68** stops a configured bot's `closed` PR event before the normal lifecycle path when the bot login differs from the PAT owner. **C69** gives an unavailable-specific read-access action for an unreadable bot-login Variable. **C70** gives unavailable-specific actions for unreadable branch and human-review rules; neither suggests changing protection before evidence is readable. **C71** scopes a fork recheck's gate inventory to the target PR before ordering same-head checks, while a newer same-PR gate with stale base remains blocking. The four regressions failed before correction and passed afterward. The guarded incremental floor rises from 67 to **71 distinct cases**; earlier Review and gate failures remain negative evidence.

The fifth finding claims a guarded `/copilot recheck` only invokes the ordinary comment workflow and can leave an earlier successful gate intact. The existing command route calls `GuardedReviewRecheckPort.rerun`, whose GitHub adapter verifies the protected source and re-runs the complete required PR workflow; it waits for a new nonterminal gate attempt before reporting dispatch. The existing application and adapter tests exercise that route. This finding is a false positive against the current code path and requires a recorded dismissal, not a weakening of the gate. The revised source, immutable consumer pin, exact-head CI, complete Codecov patch coverage, Bugbot Review and live C14–C17 plus fork/bot canaries remain required before guarded rollout.

The public Codecov report for `5c36a2b23` identified one partially covered changed line in C68's bot-login helper. The second nullish fallback on that line could never execute after the preceding login-format guard, so the helper now normalizes the optional login once and tests its absent value explicitly. This strengthens C68 without inventing a new case or changing the 71-case budget. Preserve the partial report as negative evidence; the replacement source and pin need their own full hooks and exact-head remote coverage and Review.

Review on `5c36a2b23` failed with one open finding about draft-to-ready PRs; exact-head CI passed while the Codecov diff retained the partial line above. The reported `ready_for_review` event cannot supply the required workflow attempt: GitHub ruleset workflows ignore activity filters and run only for the default `opened`, `synchronize` and `reopened` PR activities. C40 and C49 already require a fresh supported event after a draft becomes ready, and the operator guide documents synchronization or close/reopen. The proposed `ready_for_review` trigger would create an unprotected review, so this finding was dismissed with a successful command receipt on the exact inline comment. The failed Review remains recorded. The coverage correction passed local source and immutable-pin hooks; exact-head remote CI, coverage, Review and guarded gate are still required.

Review on `a64aa16d174c0ac624cdc9111b1b726669760af3` failed on five current findings after exact-head CI and complete public Codecov diff coverage passed. C72 distinguishes an unknown repository owner from a confirmed missing `COPILOT_BOT_LOGIN` Variable; a valid repository override still wins. C73 preserves a fail-closed classic-only boundary across setup, runtime and the protected terminal gate: [GitHub requires Administration read for the classic branch-protection endpoint](https://docs.github.com/en/rest/branches/branch-protection#get-branch-protection), which the protected gate does not receive. Ruleset approval minimum and stale dismissal remain mandatory; unreadable inventory or any applicable rule without stale dismissal remains blocking. C74 reports a confirmed active rerun whose terminal gate has not yet appeared as accepted and pending observation; it never claims gate success, while missing attempt, unreadable job inventory, foreign gate identity and completed gate remain errors. R2 now scopes complete-model-Review restoration to same-repository analysis; authenticated forks use a current-head human decision. The required gate contract now names only supported PR activities and requires synchronization or close/reopen after draft readiness. C72–C74 add **three distinct executable controls**, raising the incremental budget from 71 to **74 cases**. The R2 and supported-activity clarifications map to existing C18/C34/C43 and C40/C49; they do not increase that budget. The earlier red attempts remain negative evidence. The revised source, immutable consumer pin, full hooks, final-SHA CI, complete Codecov patch coverage and Bugbot Review are required before merging; C14–C17 and live fork/bot canaries remain separate rollout gates.

Coverage on `a94e9761b08db86949bdc9abe29f8a747c7f2a5e` exposed three untested rejection shapes in the new-attempt gate inventory. C75–C77 exercise a gate on a foreign head, a gate from a different attempt, and duplicate terminal-gate jobs after rerun dispatch. Each must return `source-gate-unverified`; none may report an accepted pending gate. These are three distinct controls, raising the incremental floor from 74 to **77 cases**. The `a94e9761` coverage gap remains recorded as a failed merge prerequisite; the replacement SHA requires a complete exact-head Codecov diff and Review before merge.

Source commit `4249a185ad220d6203bba9b4cf1b0cbfa6498ceb` passed the full local hook (1,008 suites, 22,457 tests passed, 35 configured skips, build and lint). Its protected gate identity remains unchanged. The consumer workflow and trusted-source policy now pin that immutable source revision; the pin commit and its exact-head remote checks must pass before any merge.

The next Review found two documentation evidence gaps. P024 in the setup acceptance ledger now states only the PAT permission behavior verified by its linked Jest case; a separate workflow contract test verifies job-local `checks: read` in both the installed and setup guarded gates. This adds one distinct workflow control, raising the incremental floor to **78 cases**. The historical #1146 compensation text is explicitly superseded where it required a separately mandated Review status: the current prerequisite is the pinned required PR workflow plus an authenticated current-head Review Check. The failed Review remains recorded; the amended SHA still needs exact-head CI, complete Codecov diff coverage and a trusted Review.

The trusted-default Review of `baba1d514f5f9fd060781d99b2f5e217374ec803` found an additional malformed-path trust gap. **C79** presents a workflow rule with a non-string path but otherwise valid trusted-source fields. The regression failed first because the rule was marked pinned; `pinnedToTrustedSource` now additionally requires the sole retained entry's path to equal `GUARDED_REVIEW_WORKFLOW_PATH` and the regression passes. This raises the incremental floor to **79 cases** without changing the configured workflow path or the #975 historical result. Rebuild the Action at the corrected source commit, pin that immutable revision in the distributed workflow and source policy, then require full local hook and exact-head remote CI, coverage, Codecov and Review before merge. The prior failed Reviews remain negative evidence.

Corrected source commit `1d7ef31f39d3fba5fe581bf253a679510d709614` includes the generated Action and CLI bundles. Its full hook passed 22,460 tests with 35 configured skips, and `validate:build` confirmed the bundles match the checked-in source. The distributed workflow and trusted-source policy must both pin this SHA; the pin commit still needs its own full hook and exact-head remote gates.

Pin commit `549f91523e78f3fbda5e43dae36eb361c88f2904` passed the full local hook and remote CI. The public Codecov report for that exact SHA, matched against the PR's actual base revision, covers all 508 changed coverable lines with no misses or partials. Its native Review failed with four findings. The release/hotfix Actions-write omission in this SDD is corrected, and the guarded comment recheck no longer reports a quickly completed attempt as unseen. **C80–C85** cover successful and failed terminal gates seen on the first poll, completed attempts with a missing gate, stale queued gate or missing gate conclusion, and an unreadable job inventory after completion; all must produce a specific terminal or unavailable result without a pending receipt. This raises the incremental floor to **85 cases**. The red Review remains negative evidence and requires a new exact-head Review after the implementation is rebuilt and pinned.

Two further findings concern activity types outside GitHub's supported ruleset-workflow events. GitHub runs required PR workflows only for `opened`, `synchronize` and `reopened` even when `edited` or `ready_for_review` is listed in `types`; adding those filters cannot create a protected attempt. **C86** is a controlled live same-head base-retarget sequence: after a previously green gate and native approval, retarget to another guarded base, then prove the old gate cannot satisfy merge before a fresh supported attempt. **C87** opens a draft, marks it ready without a new commit, and proves the failed/pending gate cannot allow merge until a supported attempt runs. If either sequence remains mergeable, guarded rollout is blocked and requires a separate trusted invalidation design. These two live controls raise the floor to **87 cases**; they are pending, not simulated as proof. The operator guide requires a synchronization or close/reopen after either transition. Preserve the earlier #975 qualification failure and every red Review.

Corrected source commit `a4dd658225d998e4f8dbe1b28f6e645966723f44` includes the generated Action and CLI bundles and passed the full local hook and `validate:build`. The distributed workflow and trusted-source policy now target that immutable revision. The pin commit must pass the same hook and exact-head remote CI, coverage and Review; neither C86 nor C87 has been qualified by this local work.

Pin commit `8350c457c7a9f1a5d5a615381a457e5a672ab94c` passed exact-head CI, including the coverage job and its Codecov upload. The public Codecov report against the actual PR base has four partially covered changed lines in the guarded recheck adapter; this is incomplete diff coverage even though the CI threshold passed. **C88–C91** distinguish a requested attempt that never appears, a visible attempt with missing status, a visible attempt with unsupported status, and a later attempt that supersedes the requested one. The latter three regressions failed first with the misleading `new-attempt-not-observed` message and pass after giving each condition its own safe diagnostic. The old-attempt case preserves the existing bounded wait. The unused terminal-gate error branch is removed because the terminal gate has a separate conclusion-bearing error. This raises the incremental floor to **91 distinct cases**. Rebuild, pin and rerun full local and exact-head remote gates; C86–C87 remain pending live controls.

The exact-head Review of `8350c457c` failed with two further actionable findings. **C92–C93** retry a transient workflow-run poll after GitHub accepted a guarded recheck and retain the accepted attempt URL when every bounded poll is unreadable; neither result claims Review success or encourages a duplicate rerun. **C94–C97** block guarded PR analysis for a valid-but-mismatched or invalid configured bot login, keep a matching login working, and fail closed when the effective approval mode cannot be read during a mismatch. The non-guarded configured-bot review-only route remains available. **C98–C99** make setup and doctor warn, with an explicit live-run action, when login syntax is valid but the runtime PAT identity is not yet verified. These eight distinct controls raise the incremental floor to **99 cases**. The protected same-repository PR Action uses its authenticated PAT login and effective approval mode before analysis; fork PRs do not receive that secret-bearing analysis, so their preexisting native bot approvals still require the documented account-rotation audit. Full hooks, exact-head CI/Codecov/Review and live guarded canaries remain pending; the red Review is retained. The currently installed analysis step still uses the published `v3` Action, so the new runtime identity check is not a live safety claim until that Action is released with this source or the trusted workflow adopts a separately reviewed immutable producer ref; guarded rollout remains blocked.

The exact-head Review of `49786b835` failed after CI passed and the public Codecov diff covered all 540 changed coverable lines. Its finding asked for a human approval on every PR, including human-authored PRs. That would contradict guarded autoapproval's selected journey: an eligible human-authored PR may receive the bot's native approval after the exact-head evidence and protected gate pass. Forks and bot-authored PRs instead require the gate's separate current-head human decision. The doctor had called the branch's approval-count and stale-dismissal rule a `human-rule`, which could mislead an operator into treating that rule as proof of reviewer identity. **C100** requires the doctor to identify this as an approval-rule prerequisite and explicitly say that a passing rule does not prove human approval; the existing human-authored gate test now asserts no human-review lookup occurs on its successful path. The failing Review remains negative evidence. A replacement SHA must pass the full hook, complete exact-head CI/coverage/Review and later live guarded canaries; the published `v3` identity-check limitation and C86–C87 remain unresolved rollout blockers.

Source commit `c87b8140a61f2278ca8cc8229b2d5360e854b893` passed the complete hook with 1,008 suites, 22,476 passing tests and 35 configured skips, build and lint. The distributed workflow and trusted-source policy now pin this immutable source. The pin commit itself still requires the complete hook and exact-head remote CI, coverage and Review; neither C86–C87 nor protected live guarded qualification has been run.

Pin commit `81a681f76abb1393a09d7e15db13bb85bf0f5601` passed the complete hook and exact-head CI. The public Codecov report against the actual PR base covered all 540 changed coverable lines. Its Review failed with one valid acceptance-ledger finding: P024 in the local web setup specification named the setup PAT although its linked test exercised the workflow PAT. The ledger, linked test name and local web SDD now identify the workflow PAT explicitly; the setup PAT's separate guarded Checks grant is not claimed by P024. The case identity and 100-case guarded budget do not change. The red Review remains visible; the correction needs a new exact-head Review and full validation before merge.

The authorized same-head recheck of `2bedce52a9211cbe5075a5545c4fc6b602a6151a` failed Review with two further actionable findings. **C101** lets a verified human-authored PR with successful analysis and acknowledgment pass the terminal gate when the bot login is optional, malformed, or its lookup is unavailable; an explicit bot author still fails closed without a resolved bot identity. **C102** rejects a missing or unrecognized author identity and a mismatch between the configured bot login's resolved ID and the author ID. These two controls raise the incremental budget to **102 distinct cases**. The matching-login analysis test now actually configures `guarded`, strengthening its existing case without adding another identity. The new human-route controls failed before the correction and passed afterward. Preserve the failed recheck and both inline findings; the replacement SHA requires a complete hook and exact-head CI, Codecov and Bugbot Review. Live C86–C87, a published producer with the runtime identity check, and guarded rollout remain pending.

Source commit `65b08ccd3aa92d736020034231fc5201d1b4f270` passed the complete local hook, including 1,008 suites, 22,483 passing tests and 35 configured skips, build and lint. The distributed workflow and trusted-source policy now select this immutable source. The pin commit still requires the complete hook and exact-head remote CI, coverage, Codecov and Review; neither live C86–C87 nor protected guarded qualification is claimed.

### A9. Guard every comment-driven PR Review route (#1284)

The exact-head Review of `e3c6391c79394553e14a380cf2c244a332cba090` failed with one valid safety finding: the comment command `/copilot review` could publish a direct Review while guarded approval relies on the separate protected PR workflow. The `Copilot / Guarded Merge Gate` was red for incomplete analysis on that attempt. Both outcomes remain negative evidence; passing CI and public diff coverage do not supersede them.

For a PR governed by the installed guarded workflow, **every recognized** comment-driven Review request MUST use the same source-bound protected rerun: `/copilot recheck`, `/copilot review`, `/copilot analyze`, `/copilot findings`, and natural-language review intent in either the PR conversation or an inline comment. Explicit commands are recognized deterministically. Natural-language intent classification may precede the guarded policy inspection, but that model result only selects a route and has no approval or gate authority. Before dispatching a rerun or direct Review, the recognized route MUST inspect the live approval policy and effective branch rule, require repository write permission from the author, reject comment-level review overrides, and report dispatch as pending terminal gate observation. Posting a comment alone does not revoke a previous successful gate on the unchanged head; an operator who needs an immediate merge hold must mark the PR draft while the new attempt is queued. Missing or unreadable policy/inspector/rule MUST fail closed with a named diagnostic; it MUST NOT fall back to a direct Review. An ordinary PR or an issue retains its current review route after the PR check. After a successful guarded autofix push, the comment job MUST preserve the pushed fix and open findings but MUST NOT publish an immediate direct Review or claim a passing gate. A PAT-authenticated push can create a `pull_request` synchronize attempt, while a `GITHUB_TOKEN`-generated PR attempt can require approval to run. The comment job therefore requests inspection or a fresh protected attempt on the new head; it cannot assume that a trusted run was queued or completed. GitHub's [workflow trigger rules](https://docs.github.com/en/actions/concepts/security/github_token) govern those events.

```text
PR comment -> deterministic command or natural-language intent classification
  -> recognized Review request -> inspect live policy and required rule
  -> guarded: authorize -> rerun protected PR workflow -> await terminal gate
  -> ordinary: run direct Review
guarded autofix push -> retain fix and findings -> request fresh protected attempt
```

Text equivalent: command parsing or natural-language intent classification first identifies a Review request; the latter cannot authorize approval. A guarded request then reaches only the protected workflow after policy inspection and authorization; an ordinary PR may use direct Review. A guarded post-autofix comment run stops before direct review and names the current-head action. The application use case owns this shared routing through the existing guarded rerun port. The GitHub adapter owns policy, rule and source reads; the protected workflow owns Review and its terminal gate. No new setting, secret, runner, model configuration, approval write, or threshold is introduced. Existing approvals and findings remain inspectable; a failed policy read needs operator repair before another current-head request. The comment reply says, for example, “The protected PR workflow rerun was accepted on this PR head. Wait for its terminal gate result.” A post-autofix reply says, “Guarded autofix did not publish an immediate comment Review. Request a fresh protected PR workflow attempt on the current head.” Neither message implies merge readiness. The established English/Spanish rendering and bounded comment publication rules apply.

**Incremental test budget: eleven distinct cases (C103–C113), raising the floor to 113.** Three explicit aliases, one natural-language route, a missing inspector, post-autofix suppression, unauthorized author, forbidden override, issue passthrough, ordinary PR passthrough, and a pending-gate receipt must be exercised with deterministic fakes. Existing `/copilot recheck`, stale-head, producer-source, workflow-rule, and human-decision controls remain mandatory. Changed application code retains the 95% line/statement and 90% branch/function coverage expectation; exact-head CI, Codecov and Bugbot Review must pass after the source and immutable consumer pin are rebuilt. Documentation changes include the comment-command, autofix and guarded-approval operator pages; catalog evidence and generated view are updated together. Live guarded C86–C87, a published producer with the runtime identity check, and protected canaries remain separate rollout gates. This amendment cannot retrospectively qualify those controls or the earlier #975 result.

Source commit `2d3bd631914d103e28c311755b5f34fd33244de9` passed the complete local hook with 1,009 suites, 22,498 passing tests and 35 configured skips, build and lint. The distributed workflow and trusted-source policy select this immutable source. The pin commit, exact-head remote checks, coverage and Review remain to be verified; live C86–C87 and protected rollout qualification remain pending.

### Fast terminal gate receipt — #1140 (2026-12-25)

The first protected attempt on `6b93e679468eb0099754a506a594e1c4f4a099a7` passed CI and coverage, but its Review failed and the gate reported `analysis-incomplete`. A complete same-SHA second attempt also failed Review and the gate for the same dependency reason. Both failures remain negative evidence; resolving a review thread or a successful comment-command job does not turn either gate green. GitHub documents Metadata read, not Administration, for the rules and collaborator-permission reads named in two findings. A third finding exposed a real recovery UX gap: a newly rerun gate could finish successfully before the comment adapter emitted its receipt, yet the adapter reported that successful terminal gate as a command error.

**Incremental test budget: one distinct case (C114), raising the floor to 114.** The infrastructure test MUST race the new attempt to a completed successful gate, verify the authenticated same-head and attempt inventory, and return a terminal-success receipt. The application test MUST render that state as complete and direct the maintainer to the exact Review Check without a pending instruction or a claim of native approval. Existing controls for pending, unobserved, failed, neutral, stale, duplicate and unreadable gates remain mandatory and fail closed. The receipt is an application-port value; GitHub DTOs and polling remain inside the adapter. No token, ruleset, model or reviewer permission changes are authorized by this case. Update the comment-command and guarded-approval operator guidance, catalog evidence and generated view together. Run focused and complete hooks plus exact-head CI, Codecov and Bugbot Review after rebuilding the immutable source and pin. Live C86–C87 and the independent #975 historical qualification remain unresolved.

Source commit `082bf45075c3041bc6ff1c804e59bd02c077e81d` passed the complete local hook with 1,009 suites, 22,499 passing tests and 35 configured skips, build and lint. The distributed workflow and trusted-source policy now select this immutable source. The pin commit must pass the same hook and exact-head remote CI, coverage and Review; neither live C86–C87 nor protected rollout is qualified by this local result.

### Preserve a guarded autofix receipt when policy inspection fails — #1140 (2026-12-25)

On `dd70fd63dffaf8d0eff9d4311927666b90e60bb6`, exact-head CI and the public Codecov diff passed, but Review failed with one valid post-autofix error-path finding. The comment route could successfully push an autofix, then throw while inspecting guarded policy, losing the specific Review failure and the already recorded fix receipt behind a generic command failure. A separate `--no-agent` branch sync stopped on generated bundle conflicts and pushed no commit. Preserve both negative results.

The application use case MUST turn a failed live guarded-policy read into a nonexecuted Review result. It MUST preserve an existing semantic error or use a named provider-unavailable error for an unexpected read failure. It MUST NOT fall back to direct comment Review, rerun a workflow without verified policy, undo the successful autofix, or mark its findings verified. The successful fix receipt MUST still state that the change was pushed. Example comment outcome:

```text
Fix pushed to the PR branch. Guarded Review policy inspection could not complete.
No comment Review was published. Inspect the protected workflow on the current head.
```

**Incremental test budget: one distinct case (C115), raising the floor to 115.** Exercise the semantic and unexpected policy-read failures through the shared guarded route and a successful post-autofix push. Assert that neither path publishes direct Review, that the unexpected failure has a specific code and recovery message, and that the pushed-fix receipt remains. These are variants of one failure scenario, not three distinct cases. The application use case owns the fail-closed result; the GitHub adapter still owns policy and rule reads. No new setting, secret, runner permission, model choice, reviewer rule, or threshold is introduced. Update the autofix, comment-command, guarded-approval and catalog guidance; regenerate bundles and the catalog view. The complete local hook, exact-head CI, Codecov, Review and guarded gate must pass on the final pinned SHA before merge. Live C86–C87 and the independent #975 historical qualification remain unresolved.

Source commit `6185ba5ee3b7bc4169a31b463e1a0f9558aeec4f` passed the complete local hook with 1,009 suites, 22,502 passing tests and 35 configured skips, build and lint. The distributed workflow and trusted-source policy now pin this immutable source. The pin commit and exact-head remote checks remain to be verified; the earlier red Review and failed no-agent sync remain negative evidence.

### Deployed `v3` omits a bot sync on a human-authored PR — #1299 (2026-12-25)

The managed sync of human-authored PR #1284 succeeded and published `446afd1ab79c83f369258089c78544a98b8b9552`. The installed `v3` tag `0876bcbccdc860a6477c6156451b56a54aa3b97f` (3.19.0) requires the PR author to equal the workflow PAT user before entering its bot-triggered analysis-only path. Its [exact-head workflow](https://github.com/vypdev/copilot/actions/runs/51858824923) therefore skipped analysis when `vypbot` synchronized the human-authored PR; the protected gate failed with `handoff-missing`. The obsolete Review run for the prior head was cancelled and remains nonqualifying. This is an observed deployed-version failure, not a clean Review or a passing gate.

```text
human-authored PR -> bot-managed sync -> installed v3 skips analysis -> gate blocked
candidate source -> trusted same-repository bot actor -> Review-only path -> exact-head handoff
```

Text equivalent: a bot-managed sync currently leaves the protected gate red on a human-authored PR under deployed 3.19.0. The candidate policy admits a nonempty human PR author only when the trusted bot actor and same-repository head are verified; it still excludes lifecycle mutation, forks, unrelated actors, malformed events and native self-approval. The application policy owns that admission, the Action entrypoint owns the review-only route, and the protected workflow owns the Review handoff and merge gate. No model, variable, token grant, branch rule or runner placement changes. The operator-facing gate must retain the blocked result and its exact run link; it must not turn a missing handoff into a generic success or borrow a Review from another SHA.

The existing C25 pure-policy control and the Action integration control `routes bot-triggered synchronize on a human PR to review only` cover this precise contract, so the **distinct-case floor remains 115**; no duplicate test is counted for the same behavior. The full hook and specification validator must pass after this evidence update. For #1284, a substantive collaborator-authored commit must obtain fresh exact-head CI, Codecov, Review and guarded gate results under the installed action. That proves only the collaborator-triggered path. After the candidate source reaches trusted `v3`, #1299 additionally requires a live same-repository bot-managed sync canary on a human-authored PR: current-head Review handoff and gate success when analysis completes, with no lifecycle mutation or native self-approval. A failed, cancelled, pending or stale canary remains nonqualifying and must keep the gate blocked. The [operator recovery guide](../docs/bugbot/failure-scenarios.mdx) and this SDD retain the old skipped-run recovery route until that deployed canary succeeds.

### Fail closed when the same-repository bot identity is unavailable — #1140 (2026-12-26)

Review on `557c124b8cc868daef97142ed0e892222550d082` failed with two actionable findings after exact-head CI passed. First, the same-repository gate classified an author reported by GitHub as `User` as human without resolving `COPILOT_BOT_LOGIN`. A PAT-backed bot is also a `User`, so an absent, malformed or unreadable configured bot identity could bypass the current-head human decision. Second, the A9 prose incorrectly said bot-authored pushes never start the protected PR workflow. The protected gate also failed on that SHA. Both terminal failures remain negative evidence; this amendment does not qualify that gate or the deployed `v3` canary.

The gate MUST resolve the configured bot login to an authenticated GitHub account ID before granting any same-repository author the human path. If the variable is missing, invalid, unreadable or inconsistent with the matching author login, fail with `bot-identity-unverified` and one action: set the variable to the runtime PAT owner and rerun the required workflow. A verified author ID equal to that bot ID, or a GitHub App author of type `Bot`, requires a current-head human writer approval and the effective stale-approval rule. A different verified human author may pass with exact-head Review evidence, without adding a review mutation. The gate uses the existing read-only job token, permissions and native review APIs; it adds no variable or secret and does not change `off` or `recommend` approval behavior.

```text
same-repository PR -> resolve configured bot ID
  -> unknown or inconsistent identity: named blocked gate
  -> bot ID or Bot type: require current-head human writer decision
  -> verified different human: evaluate exact-head Review handoff
```

A guarded post-autofix comment run still preserves the pushed fix and requires a protected current-head gate. It MUST NOT infer whether that attempt has already started from the identity that performed the push. A PAT-authenticated push can trigger `pull_request` synchronize, while GitHub can leave a `GITHUB_TOKEN`-generated PR attempt awaiting approval under its [workflow trigger rules](https://docs.github.com/en/actions/concepts/security/github_token). The run or rerun, not the push alone, supplies the gate receipt. The ordinary post-autofix log names its own policy without claiming all bot pushes are discarded. The maintainer UI shows a named bot-identity prerequisite instead of a generic gate failure, and it keeps the previously failed Review visible.

**Incremental test budget: one distinct case (C116), raising the floor to 116.** A same-repository PR authored by a PAT-backed `User` with missing, malformed or unresolvable bot login MUST stop before Review success; a human-looking author cannot gain an exemption while the identity is unknown. A control with a configured, verified different human author MUST retain its eligible path, and the existing bot, fork, stale-approval, source-binding and exact-head controls remain mandatory. The three missing/invalid/unavailable variants failed before correction where applicable and pass afterward. Update `docs/pull-requests/guarded-approval.mdx`, this SDD, catalog scope and generated catalog together. Run the full local hook, specification validation, graph update and exact-head CI, public Codecov diff and Bugbot Review. Merge and any later `v3` rollout still require separate exact-head checks and the bot-managed sync canary from #1299; do not reinterpret historical failures.

Codecov on `d3c2725c355515a73e455080830aa0183a2c9fba` reported one partial branch in the changed gate action after exact-head CI and coverage passed. The same-repository gate reread the configured login with a nullish fallback after resolving its ID. C116 now uses one resolved identity tuple for both checks, removing that unreachable second fallback and preventing a changed environment value between identity validation and author classification. The focused gate suite passes and its changed branches are exercised. This is a strengthening of C116, not a second distinct case. Preserve the incomplete public Codecov result; the replacement SHA still needs the complete hook and exact-head CI, complete Codecov diff, Review and guarded gate.

### Distributed gate pin and candidate rollout — #1140 (2026-12-26)

Review on `987deb5609c01d1c65cc46003e6093247c55f9bd` failed with four findings after exact-head CI and complete public Codecov diff coverage. Its dependent guarded gate failed as well. The distributed template still selected an earlier immutable gate commit that did not contain C116's verified bot-identity decision. The template now selects the corrected `987deb5609c01d1c65cc46003e6093247c55f9bd` implementation. A failing-first setup-C93 control demonstrated that the prior provenance check validated the ruleset workflow commit but not a separate consumer gate checkout. The adapter now validates both exact revisions against reviewed `master`. Because the new gate commit is not yet an ancestor of `master`, setup and doctor must remain blocked until the release promotes it and the required workflow rule is checked again. The installed source workflow can use its own `github.workflow_sha`; neither path may treat a candidate pin or a moving tag as a trusted rollout. The failed Review and gate are retained. The next SHA still requires full checks, complete diff coverage, Review and guarded gate before merge.

### Bind same-repository guarded rechecks to the source run — #1140 (2026-12-26)

Review on `73477b53b22c38c336534303c0d6c0d90d365bba` failed with two findings after exact-head CI and complete public Codecov diff coverage passed. One exposed a same-repository comment recheck that could select a completed workflow run by a Review Check's external receipt without verifying that GitHub associated the source run itself with the target PR. A shared head SHA and plausible receipt are insufficient to rerun an unrelated workflow. The other found an obsolete setup case inventory that still described a separate required Review Check as a guarded prerequisite. Both failures remain negative evidence; this amendment does not qualify the gate or rollout.

Before a guarded recheck of a same-repository PR requests an Actions rerun, it MUST require the selected source run's `pull_requests` association to include the exact current PR number, head SHA, base SHA and base branch. Missing or conflicting association fails closed with the specific `source-run-association-unverified` reason, directs the operator to inspect the linked run and start a fresh Review on the current head, and makes no rerun request. A fork already requires a separately associated native merge-gate Check; when GitHub omits the fork source run's PR list, that Check remains its independent binding, while any nonempty contradictory run list still blocks. The PR revision is reread immediately before dispatch as before. The approval assessment's protected-writer receipt fallback is a different decision and does not authorize rerun dispatch. No new credential, model, variable, workflow permission or branch protection is introduced.

**Incremental test budget: one distinct case (C117), raising the runtime floor to 117.** Missing association, another PR and stale base are variants of the same source-binding risk; each failed before correction and passes afterward. A real same-repository workflow run exposed the expected PR/head/base/ref association through GitHub metadata. The separate setup/doctor SDD now counts six guarded branch-rule cases, including the conflict from a separately required Review status, and raises its base floor to 94 without reclassifying the historical 92-case baseline. The next SHA requires the complete hook, specification and documentation validators, exact-head CI, public diff coverage, Bugbot Review and protected gate before merge; a later installed-Action canary is still required for #1299.


### Correct comment-only workflow PAT permissions — #1140 (2026-12-26)

The same-head recheck on `12e1c8e98c9ce7febcbc275bb7c94177685203ba` failed Review with one new finding after the earlier threads were answered and resolved. The setup policy still requested repository Administration read for a comment-only Review route with approval mode `off`, even though that route calls the effective branch-rules endpoint rather than classic branch protection. [GitHub documents repository Metadata read for that endpoint](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch). The earlier C45 note recorded the Administration assumption; it remains part of the failed historical review, while this section corrects the current permission contract. A failed Review does not qualify the guarded gate or rollout.

Comment-only PR Review routing MUST retain repository Metadata read, effective policy Variables read and Actions write for a possible guarded rerun. It MUST NOT add Administration read solely because a comment route is enabled. Approval assessment and release/hotfix orchestration continue to request Administration read for their classic protection inspection. The runtime adapter still reads effective branch rules before choosing the ordinary or guarded path, including when setup mode is `off`, and an unreadable rule remains a named blocked result. This narrows the setup credential without changing the model, protected workflow, branch rule or native approval authorization.

The existing C45 comment-route permission case covers this correction; the distinct-case floor remains 117. Its setup-policy variants now assert the absence of Administration for comment-only configurations, and a focused adapter control verifies the off-mode branch-rules read. The corrected tree passed full local coverage and its validators. Update the setup/doctor SDD, catalog scope and authentication guide with the same boundary. The replacement SHA needs a full local hook, exact-head CI, complete Codecov diff coverage and a fresh Bugbot Review and protected gate before merge. The live canaries remain separate rollout gates.

### Align the guarded comment guide with Metadata read — #1140 (2026-12-26)

Review on `951c225a8f2f20b33c57376bafe3ed1b3c8565b2` failed with one new finding after exact-head CI and complete public Codecov diff coverage passed; the dependent guarded gate failed too. The guarded approval guide still named Administration read for the comment-only runtime PAT, contradicting the corrected Metadata-read contract in the authentication guide, setup policy and preceding section. The user guide now names Metadata read. The existing permission-policy and off-mode adapter controls cover the runtime boundary; this is a documentation correction, so the 117-case floor is unchanged. Retain the failed Review and gate as negative evidence. The replacement SHA needs full validation, exact-head CI, complete Codecov diff coverage, Review and guarded gate before merge.

### Operator-attested human IDs for guarded Review — #1302 (2026-12-27)

GitHub reports PAT-backed machine accounts as `User`. That type alone cannot authorize the human-authored autoapproval path or the human reviewer exception. The protected gate reads `COPILOT_TRUSTED_HUMAN_IDS` from its trusted workflow environment. The value is an operator-attested, nonempty comma-separated set of immutable positive GitHub numeric account IDs, bounded to 100 unique IDs and 4096 characters. Empty, malformed, duplicate or unsafe integers fail closed with `human-roster-unverified`; the configured runtime bot ID may not be listed. The gate never guesses human identity from account name or `User` type.

```mermaid
flowchart TD
  A[PR attempt on current head] --> B{Trusted human ID list valid?}
  B -->|no| X[Gate blocked: human-roster-unverified]
  B -->|yes| C{Author is a listed User?}
  C -->|yes| D[Exact Review and writer evidence gate]
  C -->|no| E[Current-head approval from listed human writer]
  E -->|missing or unreadable| Y[Gate blocked with specific reason]
  E -->|verified| D
```

The fork path also requires a listed human reviewer. In both paths the reviewer must differ from the author and configured bot, have an active approval for the current head in complete review history, and have repository write permission. A human-authored PR with a listed author may still be automatically approved after all other exact-head evidence succeeds. A PAT-backed automation author outside the list follows the human-decision path even if GitHub calls it `User`. A rostered account used for automation remains an operator configuration error; GitHub does not expose a reliable human/machine flag.

The Variable may be set at organization or repository level, with repository precedence. Runtime failure is explicit; setup blocks non-preview guarded installation when the effective Variable is missing, invalid or unreadable, while doctor reports `approval.human-ids`. No new Secret, privileged token, PR write in the gate, or runner change is introduced. Changing the Variable does not revoke previous native approvals or invalidate an already green GitHub check. Operators must audit surviving approvals and create a fresh protected attempt after roster changes.

Incremental test budget: **at least 20 distinct cases** covering strict parser bounds (7), unknown PAT author and listed human author (2), bot ID exclusion and unreadable roster (2), listed and unlisted current-head reviewers including fork (3), repository/organization precedence and unreadability (3), setup/doctor blocker and preview diagnosis (3), plus exact workflow Variable forwarding in both copies. Existing exact-head CI, Codecov, Review, fork, bot, source and approval rules remain mandatory. Acceptance requires focused red/green tests, full hook and coverage, spec/docs validators, final-SHA remote CI and Review, and live protected canaries before rollout. The new finding in #1284 on `d6181a68a` remains failed Review evidence until a replacement head passes; no retrospective oracle changes are allowed.

### Versioned roster revocation and mode-specific gate — #1304 (2026-12-27)

Review of #1284 at `3aa3bf563590f4a44a87864e19770ca4ea089fef` failed with five findings after public diff coverage and a same-head CI retry passed; the dependent guarded gate failed too. A mutable Actions Variable alone cannot invalidate an earlier successful Check or native bot approval. The authoritative guarded roster MUST therefore be a bounded `.copilot/guarded-human-roster.json` snapshot on the protected target branch, with `kind`, `schemaVersion` and unique positive numeric `humanActorIds`. The effective `COPILOT_TRUSTED_HUMAN_IDS` Variable MUST match the snapshot by membership before a guarded gate passes. The gate reads the file at the exact event base SHA, verifies the base is still current, and requires a strict effective status-check rule that makes a PR head stale when the base changes. A snapshot edit on the protected base is the revocation event; a Variable edit alone is an uninstalled proposal and MUST NOT be described as revocation. Existing approvals and checks remain historical evidence. The next assessment requires an updated PR head and current-head Review, coverage, gate and human decision where applicable.

```mermaid
flowchart LR
  A[Operator proposes roster change] --> B[Protected base snapshot commit]
  B --> C[Strict rule makes older PR head stale]
  C --> D[Update PR head and dismiss stale review]
  D --> E[New gate reads exact base snapshot and matching Variable]
  E --> F{Listed author or current listed human reviewer?}
  F -->|yes| G[Exact Review and CI can authorize]
  F -->|no| H[Specific blocked result]
```

Job Summary examples: `roster-snapshot-missing`, `roster-snapshot-invalid`, `roster-snapshot-mismatch` and `roster-snapshot-unavailable` distinguish the protected file states; `roster-base-rule-missing` names the absent strict rule; `approval-policy-unverified` names an absent or malformed policy Variable. The terminal job continues to verify an exact Review and writer acknowledgment in explicit `off` and `recommend` modes, but MUST NOT require guarded human IDs in those modes. A skipped Review cannot pass merely because guarded mode is off. A missing or malformed policy fails with its own reason rather than silently downgrading guarded mode. The gate remains read-only with existing token permissions. The snapshot is project-owned data, not a way for PR-controlled head contents to authorize themselves.

**Incremental test budget: at least 12 distinct cases** across snapshot syntax and membership, exact-base read, missing/mismatch, strict-rule absence, fork and bot author paths, off/recommend, missing policy and Doctor guidance. Update the setup SDD, catalog, workflow templates, generated bundles, tests and user docs together. Acceptance requires the complete local hook, specification/documentation validators, complete public diff coverage, Review and protected gate on one final SHA, followed by a live revocation canary after the trusted Action reaches the installed source. The failed Review and gate at `3aa3bf563` remain negative evidence; this amendment does not qualify the rollout by itself.

### Diagnose approval scope without changing eligibility — #1305 (2026-12-27)

The neutral `scope` result hid three different repairs on #1284: an unsupported
target role, an unsupported managed branch kind, and the missing formal issue
link required by the effective policy. The initial result remains historical
evidence. The pure decision keeps the same eligibility predicates and order,
but publishes a stable code for the first failed condition:

| Condition, in decision order | Code | Card and Job Summary repair |
|---|---|---|
| PR target role is absent or not selected | `target-role` | Target a configured destination branch. |
| Managed branch kind is absent or not selected | `branch-kind` | Use a managed branch of an allowed kind. |
| `requireLinkedIssue` is true and the explicit closing link is absent | `linked-issue` | Add a standalone closing reference such as `Closes #123` for the distinct managed branch issue. |

```mermaid
flowchart LR
  A[Open same-repository PR] --> B{Target role allowed?}
  B -- No --> C[Recommend: target-role]
  B -- Yes --> D{Branch kind allowed?}
  D -- No --> E[Recommend: branch-kind]
  D -- Yes --> F{Required closing link present?}
  F -- No --> G[Recommend: linked-issue]
  F -- Yes --> H[Continue existing safety and evidence gates]
```

The card example `Status: The pull request needs an explicit closing reference`
and `Action required: Add a standalone closing reference such as Closes #123`
corresponds to `linked-issue`; the Spanish card uses `Falta una referencia de
cierre explícita` and `Añade ... Closes #123`. A plain issue mention never
becomes linkage. The Job Summary carries the same code and recovery action.
All three results remain `recommend` and submit no native review. `off`,
unsupported PR shape, bot ownership, protected paths, Review evidence and every
later gate retain their existing priority. When `requireLinkedIssue` is false,
the link is not required. No Variable, permission, artifact or workflow changes.

The incremental budget is **12 distinct cases**: five domain facts covering
missing and disallowed role/kind plus absent linkage, one decision-order and
optional-link case, three application no-write cases, and three bilingual
card/Job Summary cases. Existing provider tests for a missing body and an
incidental issue mention retain their negative linkage evidence. The base
197-case floor and its historical results remain unchanged. Documentation
updates the [guarded approval guide](../docs/pull-requests/guarded-approval.mdx)
and [workflow setup](../docs/pull-requests/workflow-setup.mdx); the catalog
records this contract and the generated index is refreshed. Run targeted tests,
full hook, specification and documentation validators, coverage, final-SHA CI,
Codecov and Bugbot Review. Acceptance: each failure yields its distinct bounded
code and the correct en/es action; the explicit link repair advances to the
next existing gate; no failed scope fact can issue an approval.

### Protected workflow migration cannot authorize native approval — #1301 (2026-12-26)

PR #1284 changed the protected native workflow and its terminal writer rejected the attempted publication as source-unverified. The producer's successful analysis is insufficient: until base, head and trusted default workflow bytes agree, the Approval adapter MUST keep `executableVerified=false` and MUST NOT submit a native `APPROVE`, even if the candidate file still names `vypdev/copilot@v3`. A same-head comment Review run from the trusted default source can independently document the candidate during a pre-rule migration, but it does not turn the failed native attempt, its guarded gate, or the approval assessment green. When a guarded required rule is active, comment rechecks rerun that rule and cannot substitute an ordinary Review. Existing branch rules and a separately documented maintainer decision govern any migration merge; no automated approval exception is introduced.

The shared provenance classifier now distinguishes a changed PR head from target/default drift and an untrusted published Action while retaining the same strict boolean consumed by Approval. An existing repository-adapter regression is strengthened to assert `review-executable-untrusted` for a candidate-edited workflow with otherwise plausible Review evidence; pure-policy and writer cases M01–M07 live in the [Bugbot review-state SDD](bugbot-review-state-reconciliation.md#protected-workflow-migration-remains-source-bound--1301-2026-12-26). The operator [recovery guide](../docs/bugbot/failure-scenarios.mdx) defines the staged review, promotion, source alignment and fresh guarded canary. No variable, permission, runner, model, threshold, historical oracle or approval mutation is changed. Full local validation and exact-head public checks are required for code merge; controlled C14–C17 canaries still gate guarded activation. The failed #1284 Review and gate remain negative evidence.

## Proposed change: Approval check remains neutral after accepted PR recheck

- Status: Draft
- Catalog capability: guarded-pull-request-approval

### 1. Executive summary

This delta updates the retained approval observer contract in `specs/guarded-pull-request-approval.md`. It defines the bounded automatic wakeup after an accepted recheck produces a successful Review for the exact current PR head. Existing approval authorization, idempotency, exact-head evidence, native approval, and bot-event loop protections remain in force. The earlier neutral Approval result remains available as historical evidence.

### 2. Problem, current behavior, and evidence

In the reported PR #1314 sequence, the Approval observer recorded a neutral result because Review was missing. The accepted `/copilot recheck` later completed Review successfully for the same head, but Approval received no further observation. A subsequent manual Approval workflow run succeeded and recorded native approval for that head. This evidence points to a missing automatic refresh after successful recheck completion; it does not establish a failure of the approval policy. See the report’s recheck comment at https://github.com/vypdev/copilot/pull/1314#issuecomment-8130614794 and observer run at https://github.com/vypdev/copilot/actions/runs/52173041439.

The delta requires one bounded Approval observation after successful current-head Review completion. That observation must verify exact PR and head identity and recheck producer evidence. A mismatched PR or head, invalid producer evidence, or missing, unsuccessful, or otherwise invalid Review must not result in native approval. The existing bot-actor loop guard must remain effective, and approval must not precede valid Review. The prior neutral result must remain available as historical evidence.

### 3. Actors, surfaces, and terminology

The **PR analysis workflow** is the existing bot-authored analysis path subject to the bot-event loop guard. The **accepted recheck** is a user-requested PR recheck whose producer completes Review for the current PR head. The **Approval observer** is the existing observer governed by this document; this delta specifies when it wakes and what producer evidence it validates, while retaining its established authorization, idempotency, exact-head evidence, and native approval behavior. The **neutral result** is the earlier Approval observation indicating that Review was missing; it remains historical evidence after a later observation.

### 4. Goals, non-goals, and fixed invariants

**Goals.** On successful completion of an accepted recheck for the same PR and head, trigger exactly one bounded Approval observation after Review is available. Verify the PR, head, and recheck producer evidence. Preserve authorization and idempotency checks, the bot-event loop guard, and the ordering that requires valid Review before native approval. Keep the Review producer contract linked to this Approval behavior without restating Approval policy.

**Non-goals.** This delta does not relax approval gates or trust boundaries, change branch protection, or redefine Review production or approval policy. It addresses the automatic refresh after a valid recheck completes.

**Fixed invariants.** Recheck completion alone does not authorize approval: PR and head identity, producer evidence, and successful current-head Review must be valid. Invalid or mismatched evidence causes no authorizing Approval observation, and invalid Review cannot issue native approval. The existing bot-event loop guard remains in effect. The earlier neutral Approval result remains available as historical evidence. The approval observer remains owned by `specs/guarded-pull-request-approval.md`; `specs/bugbot-review-state-reconciliation.md` links to its behavior without duplicating policy.

| Requirement | Behavior |
| --- | --- |
| SDD-I1317-U1-R1 | Completion of an accepted current-head PR recheck MUST trigger one bounded Approval observation after the successful Review is available. The observation MUST verify exact PR and head identity plus the recheck producer evidence. |
| SDD-I1317-U1-R2 | The observer MUST preserve the existing bot-event loop guard, MUST NOT issue approval before Review is valid, and MUST retain the earlier neutral Approval result as historical evidence. |
| SDD-I1317-U2-R1 | After a successful current-head recheck, the Approval observer wakes and performs the existing authorization, idempotency, exact-head evidence, and native approval checks. |
| SDD-I1317-U2-R2 | The Review producer contract links to the Approval observer behavior without duplicating Approval policy. |

Both accepted PR conversation comments (`issue_comment`) and inline review comments (`pull_request_review_comment`) follow this wakeup contract. Their distinct caller jobs wait for the corresponding Review producer, then use the same independently pinned script to verify the exact run, attempt, PR, base, head, and successful Review Check. The script reads only with the job token; a step-scoped PAT dispatches the observer after that proof. A fork or configured-bot event cannot reach the wakeup through a skipped Review caller. This restores the previously missing inline route without changing the observer decision or `enforced` producer boundary.

### 5. Current versus proposed product journey

Issue #1317 adds a wakeup to the retained approval journey in `specs/guarded-pull-request-approval.md`. Today, an accepted `/copilot recheck` can finish a successful Review for the current PR head after the Approval observer has already recorded a neutral “review missing” result; the Approval observation does not follow automatically. Proposed: after an accepted recheck completes Review, trigger one bounded Approval observation. The observer rereads and verifies the exact PR and head plus producer evidence, then follows the retained authorization and approval flow. A mismatched PR/head or invalid producer evidence must not authorize an observation. The bot-authored analysis event loop guard remains in force. A prior neutral Approval result remains historical evidence; it is not rewritten as though it assessed the later Review.

### 6. Functional behavior and state model

Keep the existing decision order, guarded prerequisites, state model, authorization, idempotency, exact-head evidence, and native approval policy in the immutable owner `specs/guarded-pull-request-approval.md`. The delta is the recheck-completion wakeup: once a successful Review for the current PR head is available, make exactly one bounded Approval observation. Bind it to the same PR and head and verify the recheck producer evidence. The observer then performs the existing checks and may submit native approval only when all retained policy gates pass. Missing, unsuccessful, or otherwise invalid current-head Review evidence must never result in native approval; retain the earlier neutral Approval outcome as historical evidence. No bot-authored analysis event is repeated. The Review producer contract in `specs/bugbot-review-state-reconciliation.md` links to this Approval behavior without duplicating Approval policy.

### 7. User-facing configuration

This delta adds no user-facing configuration and changes no policy defaults or trust boundaries. The existing Approval observer consumes the same policy and applies the same authorization and evidence gates after the recheck wakeup. A recheck does not itself grant approval or bypass any existing setup choice.

### 8. Clean Architecture design

Keep the existing Clean Architecture boundaries and port ownership in `specs/guarded-pull-request-approval.md`. Route the trusted successful current-head recheck completion to the Approval application use case as a wakeup; the use case fetches and verifies PR/head identity and producer evidence through semantic ports, then invokes the retained pure policy and approval flow. Provider adapters remain responsible for translating and validating provider facts; they do not decide eligibility. The Review producer contract at `specs/bugbot-review-state-reconciliation.md` links to the Approval observer contract and does not duplicate its policy. Preserve the existing bot-event loop guard and idempotent, bounded observation behavior.

**Implementation decision.** The generated `Copilot - Issue Comment` caller adds one dependent job after its reusable comment coordinator has completed, including the terminal Review acknowledgment. It runs only for a PR recheck and outside `enforced` verification. The job checks the current same-repository open PR and a unique successful `Copilot / Review` Check whose external identity matches this caller run, attempt, PR, base and head. It then dispatches the existing trusted-default-branch Approval workflow with the PR number. This dispatch is a wakeup hint, not an eligibility fact: the observer rereads the PR, Review producer, policy, CI, coverage and branch rules before any native approval. The `enforced` path remains exclusively bound to the protected signed producer. An unsuccessful, stale, ambiguous, or absent Check causes no dispatch. The caller runs no PR code in this job and has read-only `GITHUB_TOKEN` permissions; its existing PAT is used solely to invoke the installed observer. The generated caller contract rejects changes to that dependency, runner and step shape. No new durable state or public configuration is introduced.

```text
PR recheck comment → trusted comment runtime and Review ACK → exact Check read
                   → Approval workflow dispatch → current evidence reread → decision
```

Text equivalent: a successful recheck produces and acknowledges Review; the caller checks its exact identity and wakes Approval; Approval independently decides from current evidence. GitHub documents that `workflow_dispatch` can trigger a workflow even when other `GITHUB_TOKEN`-originated events do not, and that `workflow_run` uses the default branch context rather than an issue-comment PR identity. This is why a plain added `workflow_run` subscription cannot safely target the PR.

### 9. UI/UX and content contract

The existing marker-bounded Copilot approval assessment card, supplemental `Copilot / Approval` Check, native review, and Job Summary remain the user-facing contract. After an accepted `/copilot recheck` produces a successful Review for the current PR head, the approval observer performs one bounded observation and refreshes the existing card and Check in place. The card states that the current-head Review completed, whether approval was submitted or remains pending/blocked, and the next action; it links to the relevant checks. Preserve the existing text-first status hierarchy, sanitization, localization, size, and notification limits. Do not create a success comment for each run. The earlier neutral `review missing` result remains historical evidence and must not be presented as the current assessment. The Review producer contract in `specs/bugbot-review-state-reconciliation.md` links to this Approval behavior without duplicating approval policy.

### 10. Failure, recovery, and cleanup

A missing, unsuccessful, or otherwise invalid current-head Review leaves native approval unissued; retain the earlier neutral Approval result as history and show a pending or blocked current assessment with a recovery action. A completion for another PR or head, or with invalid producer evidence, causes no authorizing observation. If a valid current-head recheck succeeds, perform one bounded observation; verify exact PR and head identity and producer evidence, then apply the existing authorization, idempotency, exact-head evidence, and native approval checks. The workflow prefilter MUST admit every recheck spelling accepted by the command parser, including additional whitespace between command words; the trusted script MUST still reject an unrelated comment containing the command text. Never issue approval before Review is valid. A retry or duplicate completion must read current provider state and converge without a duplicate approval or repeated bot-authored analysis event. Existing error, partial-success, and read-first recovery rules continue to apply.

### 11. Security, permissions, and privacy

The recheck wakeup does not weaken existing approval gates or trust boundaries. Treat the completion as a wakeup hint, not authority: verify the exact PR and head and the recheck producer evidence against current provider state before any authorizing action. Preserve the bot-event loop guard, and keep the observer's established authorization, idempotency, executable provenance, and least-privilege boundaries. Invalid, foreign, stale, or mismatched completion evidence cannot authorize an Approval observation that may submit a native review. No PR-controlled text, artifacts, or execution becomes trusted through this event.

### 12. Observability and operational UX

Record the recheck-triggered wakeup and its bounded outcome in the existing observer operational surfaces, including the verified PR/head, producer-evidence result, Review validity, and approval decision or recovery reason. Make it possible to distinguish a valid current-head Review followed by an Approval observation from a rejected mismatched or invalid completion. Keep the existing privacy limits: do not expose secrets, raw provider errors, or untrusted PR content. The successful observation must be attributable to the recheck producer evidence and must not be confused with the retained earlier neutral result.

### 13. Compatibility, migration, rollout, and rollback

This is an additive wakeup for the existing approval observer after a successful accepted current-head recheck. Existing authorization, idempotency, exact-head checks, bot-event loop guard, and neutral historical evidence remain in force. Recheck completion with a different PR/head or invalid producer evidence must not authorize an observation. Setup MUST admit the reviewed helper during both configured-runner and default upgrades without an explicit runner selection, while rejecting changed installed helpers and foreign jobs. No new approval policy or user-facing configuration is introduced by this delta. The immutable owner remains `specs/guarded-pull-request-approval.md`; the Review producer contract at `specs/bugbot-review-state-reconciliation.md` should link to the observer behavior without restating its policy. Rollout and rollback retain the owner's existing gates and controls; this delta does not authorize bypassing them.

### 14. Testing strategy and numeric budget

This update adds a minimum of **31 distinct cases**, including five inline-route cases beyond the original 26; the retained owner’s existing budget and controls remain in force. One positive case proves exactly one dispatch and two more prove valid whitespace variants. Twelve independent rejection cases cover irrelevant comments, missing PR identity, closed/fork PRs, stale head/base, wrong run/attempt, failed/missing/ambiguous Review. One case checks a named dispatch failure without exposing provider text. Two workflow cases verify the source and consumer contracts, including the enforced-mode exclusion and read-only job permissions; one cross-boundary case verifies that every parser-accepted recheck spelling passes the coarse workflow prefilter. Two validator mutation cases reject a Check-write token on the new job. Four setup cases cover configured and default migration, changed installed helper, and foreign helper rejection; one role case keeps the helper out of agent runner routing. The observer's existing integration and idempotency tests continue to prove that a wakeup cannot itself approve and that repeated observations do not post duplicate reviews. Count each case once; no real waits or live provider are used.

The global coverage thresholds and changed-module expectations remain those in the Approval owner. Use deterministic event and provider evidence, with assertions on dispatch and check outcomes; do not rely on sleeps or live services. Run `pnpm test -- --runInBand src/tooling/__tests__/approval_recheck_wakeup.test.ts`, `pnpm run validate:workflows`, `pnpm run validate:specifications`, and the repository full hook and coverage gate. The observer's existing tests cover the later authorization decision.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Wakeup and identity | 15 | Three valid parser-supported spellings and twelve distinct rejected identities/states. |
| Dispatch recovery | 1 | A failed observer dispatch names the missing installation/PAT action safely. |
| Workflow contracts | 3 | Source and consumer boundaries plus parser-to-prefilter coverage. |
| Validator mutations | 2 | Reject Check-write permission on source and consumer wakeup jobs. |
| Setup migration and runner role | 5 | Configured and default upgrades, tampering and foreign-helper rejection, observer routing. |
| Inline review-comment route | 5 | Successful exact-head wakeup; missing PR identity, fork identity, stale run and failed Review all withhold dispatch. Both installed and source callers retain the token route and pinned script. |
| **Total** | **31** | Distinct executable cases; existing observer coverage remains required. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory1-C01 | application/state | SDD-I1317-U1-R1, SDD-I1317-U1-R2 | A successful accepted recheck for the same PR and head completes Review; exactly one bounded Approval observation follows, verifies the PR/head and producer evidence, and does not repeat the bot-authored analysis event. |
| inventory1-C02 | adapters/provider contracts | SDD-I1317-U1-R1 | A recheck completion with a different PR, different head, or invalid producer evidence causes no authorizing Approval observation. |
| inventory1-C03 | application/state | SDD-I1317-U1-R2 | When the current-head Review is missing, unsuccessful, or otherwise invalid, the observation does not issue native approval and the earlier neutral Approval result remains available as historical evidence. |
| inventory1-C04 | workflow/adapters | SDD-I1317-U1-R1 | An inline review-comment recheck on an open same-repository PR wakes the observer once only after the exact successful current-head Review; missing or foreign PR identity, stale run or failed Review withhold dispatch, and source/installed workflows pin the same least-privilege script. |
| inventory2-C01 | Approval observer | SDD-I1317-U2-R1 | Given a successful current-head recheck, the Approval observer wakes; its authorization, idempotency, exact-head evidence, and native approval behavior is observed. |
| inventory2-C02 | Review producer contract | SDD-I1317-U2-R2 | Given the Review producer contract, it links to the Approval behavior and does not restate its policy. |

### 15. Documentation and discoverability

Update the contributor-facing Approval contract in `specs/guarded-pull-request-approval.md` to explain that a successful accepted current-head recheck wakes one bounded Approval observation after Review is available. State that the observer verifies PR/head identity and recheck producer evidence, then follows the retained authorization, idempotency, exact-head evidence, and native approval contract. Explain that an invalid or unsuccessful Review cannot authorize approval and that the earlier neutral result remains historical evidence. Preserve the existing bot-event loop guard.

Add a reciprocal reference from the Review producer contract in `specs/bugbot-review-state-reconciliation.md` to the Approval observer behavior, without restating Approval policy. Keep the references and relevant catalog ownership consistent with the generated catalog view. The SDK declares pnpm 10.12.4 and specification validation scripts, but no consumer-specific invocation or execution prerequisite is established by this delta; the required validation outcome remains that format, internal and cross-document consistency, and reciprocal catalog ownership, paths, and evidence agree with the generated view.

| Path | Change |
| --- | --- |
| specs/guarded-pull-request-approval.md | update |
| specs/bugbot-review-state-reconciliation.md | reference |
| scripts/generate-native-verification-workflows.cjs | generate the bounded wakeup job |
| scripts/validate-workflow-contract.cjs | enforce the narrower Check permission |
| src/utils/setup_workflow_upgrade.ts | admit only the reviewed new helper in setup migrations |
| src/application/policies/setup_runner_policy.ts | classify the helper as an observer job |
| .github/workflows/copilot_issue_comment.yml | source caller generated from the contract |
| setup/workflows/copilot_issue_comment.yml | consumer caller generated from the contract |
| .github/workflows/copilot_pull_request_comment.yml | source inline caller generated from the contract |
| setup/workflows/copilot_pull_request_comment.yml | consumer inline caller generated from the contract |
| src/tooling/__tests__/approval_recheck_wakeup.test.ts | exact-head, invalid and workflow-contract cases |
| src/tooling/__tests__/validate_workflow_contract.test.ts | source and consumer permission mutations |
| src/infrastructure/__tests__/native_verification_workflow.test.ts | bounded caller shape and credential scope |
| src/utils/__tests__/setup_workflow_upgrade.test.ts | migration, tamper and foreign-helper cases |
| src/application/policies/__tests__/setup_runner_policy.test.ts | observer runner role |
| docs/pull-requests/guarded-approval.mdx | user and operator recovery |
| docs/pull-requests/workflow-setup.mdx | setup and event behavior |

[specs/guarded-pull-request-approval.md](guarded-pull-request-approval.md) · [specs/bugbot-review-state-reconciliation.md](bugbot-review-state-reconciliation.md)

### 16. Acceptance scenarios

- `inventory1-C01`: Given an accepted recheck for the same PR and head, when its Review completes successfully, then exactly one bounded Approval observation follows, verifies PR/head identity and producer evidence, and does not repeat the bot-authored analysis event.
- `inventory1-C01a`: Given a parser-accepted `/copilot  recheck` or newline-separated command, the workflow prefilter admits it; given a quoted unrelated mention, the script returns without dispatch. This behavior applies to source and installed callers.
- `inventory1-C02`: Given a recheck completion with a different PR, a different head, or invalid producer evidence, then no authorizing Approval observation occurs.
- `inventory1-C03`: Given a missing, unsuccessful, or otherwise invalid current-head Review, then the observation does not issue native approval and the earlier neutral Approval result remains available as historical evidence.
- `inventory2-C01`: Given a successful current-head recheck, when the Approval observer wakes, then its existing authorization, idempotency, exact-head evidence, and native approval behavior is observed.
- `inventory2-C02`: Given the Review producer contract, then it links to the Approval observer behavior without restating Approval policy.
- `inventory2-C03`: Given an existing reviewed comment caller and no explicit runner selection, default setup installs the reviewed helper, retains the caller runner, and remains idempotent; altered helpers and foreign jobs still require separate review.

### 17. Requirements traceability

- `SDD-I1317-U1-R1` maps to the accepted current-head recheck completion and exact PR/head plus producer-evidence guard: `inventory1-C01`, `inventory1-C01a` and `inventory1-C02`.
- `SDD-I1317-U1-R2` maps to the bot-event loop guard, Review-before-approval ordering, and preservation of the earlier neutral result: `inventory1-C01` and `inventory1-C03`.
- `SDD-I1317-U2-R1` maps to the existing observer authorization, idempotency, exact-head evidence, and native approval behavior: `inventory2-C01`.
- `SDD-I1317-U2-R2` maps to the producer-contract link without duplicated Approval policy: `inventory2-C02`.
- The default setup migration contract maps to `inventory2-C03` and `src/utils/__tests__/setup_workflow_upgrade.test.ts`.

These mappings group the acceptance behaviors. The 19 executable wakeup and workflow cases, two validator mutations, four setup migration cases and one runner-role case cover the finer identity, parser spelling, failure, installation and workflow boundaries; the existing Approval observer tests cover its retained policy and native review behavior. Execution and remote acceptance must still be recorded.

| Requirement | Cases |
|---|---|
| SDD-I1317-U1-R1 | inventory1-C01, inventory1-C02 |
| SDD-I1317-U1-R2 | inventory1-C01, inventory1-C03 |
| SDD-I1317-U2-R1 | inventory2-C01 |
| SDD-I1317-U2-R2 | inventory2-C02 |

### 18. Implementation sequence

1. Define the accepted recheck completion as a bounded wakeup for the existing Approval observer. Bind the wakeup to the exact PR, head, and recheck producer evidence; it carries no approval decision.
2. After the successful current-head Review is available, have the observer perform one bounded observation and verify the PR/head identity and producer evidence before continuing through its existing authorization, idempotency, exact-head evidence, and native approval checks.
3. Preserve the bot-event loop guard: the recheck wakeup must not repeat bot-authored analysis, and no native approval may be issued while Review is missing, unsuccessful, or invalid. Keep an earlier neutral Approval result as historical evidence.
4. Add the Review producer contract link to the Approval observer behavior in `specs/bugbot-review-state-reconciliation.md`; keep Approval policy owned by this SDD and do not duplicate it in the producer contract.
5. Verify the distinct positive, mismatched/invalid-evidence, and invalid-Review outcomes in the assigned cases. Retain the existing owner and cases; this delta adds no new case identity or change to approval policy.

### 19. Definition of Done

- [ ] A successful accepted recheck for the same PR and head leads to exactly one bounded Approval observation after successful Review is available; PR/head identity and producer evidence are checked.
- [ ] Different PR or head identity, or invalid producer evidence, cannot authorize an Approval observation. Missing, unsuccessful, or otherwise invalid current-head Review cannot issue native approval.
- [ ] The existing bot-event loop guard remains effective, and the earlier neutral Approval result remains available as historical evidence.
- [ ] The Approval observer retains its existing authorization, idempotency, exact-head evidence, and native approval behavior. No approval-policy duplication is introduced in the Review producer contract.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The catalog entry registers this owner path alongside the two companion Approval specifications in `specs/catalog.json`.
- [ ] `pnpm run validate:specifications`, `pnpm run validate:workflows`, the full hook and coverage gate pass in this SDK. The generated consumer workflow is validated as an installation template; a live consumer requires a reviewed default-branch installation and published compatible Action.

### 20. References and decisions

- Primary issue: [#1317 — Approval check remains neutral after accepted PR recheck](https://github.com/vypdev/copilot/issues/1317). The reported #1314 sequence and manual observer run are issue-provided evidence; this draft does not independently verify those external events.
- Owning contract: `specs/guarded-pull-request-approval.md` at immutable base `a374ccbb3f1e60525a9ae9250c9cad61e48567b1`. This update assigns the automatic post-recheck observer wakeup to that existing contract and retains its approval policy and cases.
- Review producer contract: `specs/bugbot-review-state-reconciliation.md` links to the Approval observer behavior without restating Approval policy.
- Ownership evidence: `specs/catalog.json` at the selected base registers `specs/guarded-pull-request-approval.md`, `specs/guarded-pull-request-approval-setup-and-doctor.md`, and `specs/guarded-pull-request-approval-status.md` for `guarded-pull-request-approval`; observed catalog blob: `7f29bf14508f3d3839973ca46faf90a84e4fb561`.
- Decision: treat accepted recheck completion as a bounded wakeup only. Require successful current-head Review and exact PR/head plus producer evidence before the existing observer can proceed. Preserve existing authorization, idempotency, loop protection, native approval gates, and historical neutral evidence. No relaxation of approval gates or additional workflow authority is proposed.
- GitHub Actions event and dispatch semantics: [events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) and [triggering a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).

### Exact policy-mode and roster-source recovery — #1140 / #1284 (2026-12-28)

Review on `b838dee8468f269363ef29d389b41f9420852efc` failed with two
new findings. The stale consumer source pin is corrected in the setup/doctor
SDD. The policy-mode boundary remains explicit: an absent or malformed
`PR_APPROVAL_POLICY` MUST fail with `approval-policy-unverified`; an explicit
`off` or `recommend` mode MUST still verify the exact current Review and writer
acknowledgment but MUST NOT require guarded human IDs. A failed or skipped
Review cannot pass in those modes. `guarded` mode adds the protected roster
and human-decision requirements. No default-off inference may turn an absent
Variable into a passing required workflow.

The added deterministic budget is **two distinct cases**: a failed current
Review in explicit `off` mode and an absent policy Variable. The earlier
success controls for `off` and `recommend`, malformed policy controls,
guarded-roster controls and all exact-head checks remain in force. The code
comment clarifies this boundary without changing runtime behavior. The failed
Review and dependent gate remain negative evidence; a new exact-head Review
and later live canaries are required before rollout.

### Recheck wakeup credential boundary — #1346 (2026-12-30)

**Observed defect and scope.** The generated issue-comment wakeup used `PAT`
as the `actions/github-script` client for PR and Check reads as well as the
Approval observer dispatch. That contradicted the job-local read-only token
boundary specified above. The failed 3.20.0 release Review is retained as
historical evidence. This change only corrects wakeup credential composition;
it does not alter Approval eligibility, required checks, rollout mode, or the
native approval writer.

**Required flow.** The existing command parser and dependent-job prefilter
remain the admission boundary. For an accepted recheck, the wakeup MUST read
the PR and exact Review Check with the job's `GITHUB_TOKEN` limited to the
declared read permissions. It MUST construct a separate client from the
step-scoped `PAT` only after a unique successful current-head Review has been
verified, and that client MUST be used only for the existing Approval workflow
dispatch. A missing or rejected dispatch token MUST produce
`approval-recheck-observer-dispatch-unavailable`; it MUST NOT retry reads or
dispatch with the other client. Stale, failed, or ambiguous Reviews MUST NOT
construct the dispatch client. The Approval observer independently rereads
current evidence before any decision.

```mermaid
flowchart LR
  E[Accepted PR recheck] --> R[Job token: read PR and exact Review]
  R -->|unique successful current head| D[PAT client: dispatch observer]
  R -->|invalid or stale| W[Withhold wakeup]
  D --> O[Observer rereads current evidence]
  D -->|missing or rejected PAT| F[Named dispatch failure]
```

The diagram means that a successful exact Review permits one dispatch through
the PAT client. It does not itself permit approval. All other Review states
withhold the dispatch; PAT failure leaves the valid Review intact and requires
the operator to check the default-branch observer workflow and Actions access.
The existing Job Summary and historical neutral Approval remain the product
surfaces. A representative blocked result is: “Approval refresh could not be
started (`approval-recheck-observer-dispatch-unavailable`). Review remains
valid. Check the observer workflow and PAT Actions access, then rerun the
approved recheck.” This message is an example of the named recovery, not a
promise that Approval will pass. Existing English/Spanish status rendering,
headings, links, sanitization and bounded comments remain owned by the earlier
sections; this delta creates no new UI surface or configuration input.

**Architecture and safety.** The pure exact-head predicate and Approval
policy remain unchanged. The generator is the composition owner for the
source and setup workflow adapters. `actions/github-script@v9` supplies the
read client and a separate `getOctokit` capability for dispatch; the step env
holds the PAT only for this branch. The workflow validator MUST reject either
source or setup callers that replace the read client with PAT or omit the
step-scoped dispatch binding. No secret value enters a comment, Check summary,
artifact, or error detail. No schema, variable, migration, or producer change
is needed. Existing in-flight runs retain their recorded outcomes; the new
caller applies after a reviewed install. Rollback restores the prior workflow
revision but would restore the excessive read credential, so a failed rollout
must first disable the wakeup while retaining Review and Approval evidence.

**Incremental test budget: six distinct contract checks.** One positive
current-head case proves reads use the primary client and dispatch the
secondary client once; one absent-PAT case proves named recovery without
fallback; one invalid-evidence control proves no secondary client is made;
one rejected-dispatch control proves sanitization; and two workflow-contract
mutation cases cover the source and setup callers. The existing suite retains
parser variants, races, wrong-head cases, and observer authorization. Run the
focused wakeup and validator tests, generated-workflow and specification
validators, full hook and coverage gate. Documentation changes belong in
`docs/pull-requests/guarded-approval.mdx`; setup instructions retain the
existing PAT prerequisite without adding a setting. No human UX observation
is required because no new surface is introduced.

**Acceptance and traceability.** Given a successful exact Review with a valid
PAT, one bounded observer dispatch uses the secondary client and the observer
decides from fresh evidence. Given a missing PAT, the wakeup fails by name and
the Review remains valid. Given an invalid Review, no PAT client is made.
Given either generated caller with a PAT read client or missing dispatch env,
workflow validation fails. These four scenarios map to
`src/tooling/__tests__/approval_recheck_wakeup.test.ts` and
`src/tooling/__tests__/validate_workflow_contract.test.ts`, with the generated
source and setup workflows as evidence. Completion requires generated callers,
catalog evidence, documentation, focused and full checks, a green exact-head
Review, and a live recheck canary after installation; local tests alone do not
prove the last condition.

## 2026-12-30 amendment: bind the guarded terminal gate to effective branch rules (#1362)

**Evidence and product decision.** The unpublished 3.20.0 promotion candidate
[#1361](https://github.com/vypdev/copilot/pull/1361) failed native Review on its
final SHA. Two findings exposed a gap between the intended guarded contract and
the terminal job: the trusted-human-author path could skip the effective
stale-review rule, and a matching workflow pathname did not prove that the
executed file came from the protected required-workflow source. CI and coverage
passed, but the failed Review remains negative evidence. Guarded mode must fail
closed for every author type until both branch rules and run provenance pass.
No new configuration setting or reviewer authority is introduced.

```mermaid
flowchart LR
  A[Current PR head and base] --> B[Effective stale review rule]
  B --> C[Protected roster and strict checks]
  C --> D[Pinned required workflow rule]
  D --> E[Reviewed source and exact run file]
  E --> F[Current Review and terminal acknowledgment]
  B & C & D & E & F -->|Any missing or ambiguous| X[Named blocked gate]
  F -->|All verified| G[Clean gate]
```

In order, the read-only terminal job checks the current PR revision, requires
at least one effective approval with stale dismissal in every PR review rule,
matches the protected roster and strict base rule, proves the organization
workflow is pinned to the trusted repository and ref, verifies the pinned
source on reviewed `master`, and binds this Actions run to that exact workflow
file. Only then may a successful exact-head Review and writer acknowledgment
produce a clean gate. Fork and bot authors still require a distinct, current
human decision; human authors do not. `off` and `recommend` retain their
review-only path without a guarded required-workflow prerequisite.

**UX, architecture and operations.** A missing or conflicting stale rule names
`human-approval-rule-missing`; an unreadable inventory names
`human-approval-rule-unverified`. Required-workflow absence, an unpinned rule,
unverifiable reviewed source, and wrong run file each have a separate
`trusted-workflow-*` reason in the Check and Job Summary. The operator repairs
the protected target-branch rule or its read access, synchronizes or reopens
the PR if needed, and waits for a new current-head required attempt. The gate
remains read-only and never grants an approval or changes branch rules. The
domain owns rule predicates; the GitHub adapter owns effective rule, source
and run-file reads; the action composes these decisions. The shared provenance
query is reused by guarded recheck. Existing protected-run results are not
retroactively reclassified. Disabling guarded mode remains the rollback for
native approvals while preserving historical checks and reviews.

**Test budget and acceptance.** Add thirteen distinct deterministic controls:
three trusted-author stale-rule variants, eight missing, unpinned, unreadable
or wrong-source workflow variants (including a fork), and two conflicting-rule
domain variants. Strengthen existing successful human and fork paths to prove
the pinned source read. Keep the existing bot, fork, recheck and
source-provenance suites green. Run typecheck, lint, specification and docs
validation, full hook and coverage, then exact-head remote CI and Review.
Acceptance requires a guarded gate to block on each missing or ambiguous
prerequisite with the named recovery, to pass with complete pinned evidence,
and to preserve the human decision for bot and fork PRs. Update
`docs/pull-requests/guarded-approval.mdx`, workflow setup guidance and catalog
evidence. Installation on protected targets and live author, bot and fork
canaries remain required before production autoapproval; tests alone do not
qualify rollout.

### Configured bot review-state lifecycle exclusion — #1394 (2026-12-31)

The closed 3.20.0 promotion PR #1390 retained a failed Review concerning the
reusable Action's event guard. The observed source guard recognizes only
`pull_request`; a configured bot's `pull_request_review` event can reach
ordinary PR lifecycle work when the runtime PAT belongs to another account
in `off` or `recommend` mode. The generated review-state workflow already
filters that actor; no installed production mutation was observed. This is
defense in depth for the reusable Action, not evidence that the generator
failed.

```mermaid
flowchart LR
  A[PR review-state event] --> B[Read effective policy and PAT identity]
  B --> C{Actor is exact configured bot?}
  C -->|yes, off or recommend| D[Skip ordinary lifecycle work]
  C -->|yes, guarded mismatch| E[Block invalid PAT identity]
  C -->|no, human| F[Continue normal review reconciliation]
```

Text equivalent: after existing approval-policy and PAT identity checks, an
exact configured-bot `pull_request_review` event MUST stop before queue,
project, model, file or PR lifecycle mutations, even when single-action inputs are present. It MUST NOT enter the
bot-authored `pull_request` analysis-only route. An eligible human
`pull_request_review` event continues the existing reconciliation flow.
Configured-bot `pull_request` opened/reopened/synchronize events retain the
existing analysis-only route, and other PR activities retain their existing
loop guard. A guarded-mode PAT/login mismatch still fails closed before any
skip; unavailable policy remains blocked. Only a valid, exact configured login
matches; malformed, whitespace-padded or unrelated actors do not gain this
exclusion. The generated workflow actor filter remains independently intact.

The visible effect is a normal skipped bot review-state run with no duplicate
lifecycle action; human review-state runs remain eligible. No new variable,
permission, runner, model, default, token route or branch rule is introduced.
Existing in-flight runs keep their installed Action behavior, so rollout
requires a reviewed release and a live protected review-state canary.
The #1390 failed Review and the absence of a demonstrated installed
mutation remain explicit historical evidence.

**3.20.1 release correction (2027-01-01).** A configured bot's
`pull_request` event with an explicit single-action input previously made
`botAnalysisOnly` false and escaped the configured-bot guard in `off` or
`recommend` when the PAT owner differed. That route could reach `mainRun`.
The configured-bot exclusion MUST apply to all PR and PR review-state events
that are not admitted to the narrow review-only route, regardless of
single-action inputs. This leaves human single-action events eligible under
their existing admission and authorization checks. It does not change the
guarded PAT/login mismatch blocker or the review-only route for supported
bot-triggered PR events without a single action.

```mermaid
flowchart LR
  E[PR event from configured bot] --> I{Single action requested?}
  I -->|No; supported PR event| R[Review only]
  I -->|Yes| S[Skip ordinary work]
  I -->|No; other event| S
```

Text equivalent: a supported bot-triggered PR event with no single action
enters read-only review; every other configured-bot PR event stops before
ordinary lifecycle or single-action work. Four Action-level controls cover
`opened` and `closed` events in both `off` and `recommend` modes with a
different authenticated PAT owner and a configured single action. Existing
review-state, human, guarded-mismatch and supported review-only controls
remain required. The Action-level guard acts after a workflow job starts; it
does not prevent runner allocation. The generated issue workflow still starts
its `issue-admission` job on `ubuntu-latest` before choosing its main job.

**Incremental test budget: eight cases.** Cover exact bot review-state
recognition and rejection of unrelated/invalid actors; `off` and
`recommend` bot review events with a different PAT owner skip before
ordinary work; a human event still reconciles; a guarded PAT mismatch still
blocks, while a matching guarded identity also skips the bot review-state event; existing configured-bot `pull_request` analysis-only events and
other PR activities retain their route. Use an Action-level test as well as a
pure policy test. Update the Bugbot detection guide and catalog evidence.
Acceptance requires focused tests, specification validation, full hook,
remote CI/coverage, exact-head native Review, and no new PR lifecycle
mutation in the live canary. Tests do not alone qualify guarded autoapproval.

### Independent Approval wakeup token-route validation — #1384 (2026-12-30)

The closed 3.20.0 promotion PR #1379 retained a failed Review concerning the
recheck wakeup's token assertion. The checked-in source and setup workflows
currently use the required route from #1346: job `GITHUB_TOKEN` for PR and
Review reads, and step-scoped `PAT` for the observer dispatch. The workflow
contract validator also compares both callers with the generator, but that
equality alone cannot detect an unsafe change made to the generator itself.
The `refresh-approval-after-recheck` job MUST therefore receive an independent
semantic check before generated equality: exactly one `actions/github-script`
step uses `github.token` as its client token, its sole step environment binding
is the existing dispatch PAT, and the PAT is absent from job-wide environment.
The top-level `validateWorkflow` callback path MUST invoke that semantic check;
a direct helper test alone does not prove that `validate:workflows` applies it.
Because GitHub expressions can address the same secret through more than one
syntax, the single-purpose wakeup workflow and job MUST have no workflow-wide
or job-wide environment at all. Both levels are inherited by the wakeup step.
This makes the scope check independent of expression spelling; the sole step
environment remains the only PAT binding. The wakeup job MUST also have no job
container: GitHub supports `jobs.<job_id>.container.env`, which would add a
third inherited environment route outside the step binding. The validator MUST
also compare the complete wakeup script with an independently reviewed SHA-256
pin. The pin is not derived from the generator at validation time: otherwise a
coordinated generator/caller change could move PR or Review reads onto the PAT
client or bypass the unique exact-head Review check without a named failure.
An intentional script edit requires a separate review of its read/dispatch
flow, an updated pin, and mutation controls before installation.

If the token route drifts, `validate:workflows` reports the named Approval
wakeup token-route contract error for the affected source or setup caller.
The operator repairs the workflow or generator and reruns the validator before
installation. The existing recheck, Review and Approval user flow, settings,
runner choice and permissions remain as specified above. The validator owns
the static credential route; the observer continues to own the current-head
eligibility decision. The #1379 failed Review remains historical evidence.

**Incremental test budget: twenty-two mutations.** For source and setup callers,
independently reject a PAT read client, a missing step-scoped dispatch PAT,
and a PAT inherited by the job through the top-level validator. Also reject a
job-wide PAT written with bracket secret syntax and an otherwise harmless
job-wide environment binding. Also reject a workflow-wide bracket-syntax PAT
and a harmless workflow-wide binding, so the no-inherited-environment contract
is tested through the public validator. Reject a job container with a secret
environment and the container shorthand as well. Reject a script that routes
PR reads through the dispatch client and a script that weakens the unique Review
check with the named script-pin error. The existing
positive callers and generated
equality tests remain green. Acceptance requires each mutation to fail with
the named semantic error before generator comparison, then focused tests,
workflow/specification/documentation validators, full hook, complete coverage
and exact-head remote CI and Review. A passing static validator is not a live
guarded autoapproval canary.

### Specific human approval recovery for the guarded gate — #1393 (2026-12-31)

The closed promotion PR #1390 retained a failed Review whose recovery finding
showed that `guarded-review-gate.human-review-required` had a specific internal
reason but a generic visible error presentation. This amendment changes the
operator message only. The gate's eligibility, producer evidence, native review
facts, and fail-closed decision remain the existing contract.

```mermaid
flowchart LR
  A[Terminal gate finds no eligible current-head human approval] --> B[Blocked gate]
  B --> C[Specific bilingual recovery]
  C --> D[Eligible human reviews and approves current head]
  D --> E[Complete protected PR workflow reruns]
  E --> F[Terminal gate rechecks all current facts]
```

Text equivalent: a blocked bot or fork PR tells the maintainer to obtain a
current-head approval from a human whose numeric GitHub ID is in the protected
target-branch roster and effective `COPILOT_TRUSTED_HUMAN_IDS`, with repository
write permission,
then rerun the complete protected PR workflow and inspect its terminal gate
before merging. This message does not claim that Bugbot Review passed or that
the bot approved the PR. Existing findings and reviews remain visible. A stale,
dismissed, read-only or bot-authored approval still cannot satisfy the human
decision.

The gate adapter MUST attach the typed `guarded-review-human-required`
recovery only to `human-review-required`. The presentation catalog MUST render
a specific action in English and Spanish in text and GitHub Markdown, without
copying producer detail or credentials. All other guarded gate reasons retain
their existing generic fallback. A recheck on an unchanged, unapproved head is
still blocked; after human approval the protected workflow rereads evidence.
No variable, permission, runner, branch rule, model, rollout setting or historical
oracle changes. This is safe for in-flight attempts: each attempt renders from
its own installed Action revision. It does not qualify guarded production rollout.

The UI example is: **Impact:** current-head human approval is missing.
**Action:** ask a roster-listed human repository writer to review and approve this head;
rerun the protected PR workflow and confirm the terminal gate. **Retained:**
reviews and findings remain; no bot approval or passing Bugbot Review is inferred.
The same sequence is localized in Spanish. The separate error code remains
`workflow.guarded-review-gate-blocked` for existing consumers.

**Incremental test budget: seven cases.** Cover the gate's typed recovery on a
missing or superseded human approval, an unlisted writer, unchanged fallback for another gate reason,
English and Spanish text, English and Spanish Markdown, and no raw producer
detail in rendered output. Catalog coverage must include the new recovery ID.
Update the guarded approval guide, troubleshooting guidance, and catalog
evidence. Acceptance requires focused tests, specification validation, full
repository hook, CI/coverage, and exact-head native Review. A passing message
test is not a live protected workflow canary.

### Setup credential must cover the organization policy fallback — #1417 (2027-01-01)

The runtime reads repository `PR_APPROVAL_POLICY` first and reads the
organization Variable on a repository 404. Setup's storage choice does not
restrict that later fallback. For an organization-owned repository with an
approval assessment or issue/PR comment review route, the workflow PAT planner MUST
request repository and organization Actions Variables read regardless of the
current storage scope or presence of a repository Variable. A user-owned
repository MUST NOT request organization Variables; an installation with neither
route MUST NOT request either policy-read grant. Existing repository-over-
organization precedence, missing-policy `off` behavior, invalid-policy and
unreadable-policy fail-closed outcomes remain unchanged.

The setup permission preview and PAT creation link are the user-facing result:
they must name both read scopes before credential verification. If the
organization permission cannot be verified, setup remains blocked with its
existing permission recovery instead of claiming approval readiness. The
operator grants the missing scope, verifies it, and retries; a current Review,
Check or native approval is never inferred from setup. No new Variable, policy
value, schema, rollout mode, workflow runner or privileged token is introduced.

The pure application permission planner owns this requirement. The runtime
adapter retains repository-first reads and provider error mapping; setup and
presentation consume the planner output without duplicating fallback rules.
This changes only setup-time credential planning, so in-flight observations and
existing approvals keep their current state. Documentation must state the
fallback and repair for already installed PATs. **Incremental test budget:
11 distinct cases:** eight PAT-link combinations of assessment mode and storage,
two comment routes with approval off and repository storage, and one no-route
negative control. These cases supplement existing runtime precedence and
unreadable-policy tests. Acceptance requires both read scopes for every
organization policy-reading route, no organization grant for user repositories,
no grant without a route, unchanged fail-closed runtime behavior, full hook,
specification validation, and exact-head CI, coverage and Review before merge.

### Native Review selection behind comment Checks — release 3.20.0 correction (2027-01-01)

An accepted `/copilot recheck` on a guarded same-repository PR may leave a
comment-sourced Review Check newer than the protected PR Review Check at the
same head. Selecting the newest Check without inspecting its run source makes
the recheck fail even when the native PR attempt remains available. The Review
Check external identity alone does not establish a native event or trusted
workflow. This correction changes only the guarded recheck adapter; it adds no
setting, permission, runner, model call, approval decision or rollout claim.

```mermaid
flowchart LR
  A[Guarded recheck on current PR] --> B[Complete current-head Review Check inventory]
  B --> C[Authenticate newer comment source and skip it]
  C --> D[Select latest native PR source]
  D --> E[Verify exact source, PR revision and gate]
  E --> F[Rerun that protected workflow]
```

Text equivalent: the adapter reads the complete bounded Check inventory for
the current PR/head, authenticates the run behind each newer Check, ignores
only a source whose event and workflow path both identify the supported
comment workflow, then selects the latest native candidate. A malformed or
unreadable Check/run remains blocked. A newer native candidate with invalid
source, PR association, executed file, revision or terminal gate MUST block
the rerun; an older passing attempt MUST NOT replace it. The existing
post-dispatch attempt and gate observation remains unchanged. Fork gate
selection remains unchanged. The visible blocked state names
`review-source-unverified` or `source-run-unverified`; the operator inspects
the source run and current PR checks before requesting another recheck.

The provider adapter owns Check/run inventory and event classification; the
application port, pure approval policy and presentation retain their existing
boundaries. Public Check identities are untrusted until their run and pinned
workflow source are verified. No state migration is needed because each
recheck reads current provider facts. Rollback restores the prior bounded
selection but does not modify existing reviews or approvals.

**Incremental test budget: seven distinct adapter cases.** A newer authenticated
issue or inline-review comment Check must lead to the latest native PR run;
either comment-only inventory must block without dispatch; a newer invalid
native candidate must block without falling back to an older native run. A
separate regression MUST find an exact native source behind 51 newer issue
comment Checks in the complete bounded inventory. A second long-inventory
regression MUST mix issue and inline-review comment Checks across 51 newer
sources and still find the exact native source. The invalid-newer-native test
MUST return a valid older run if queried so it can prove that no fallback
occurred. The first long-inventory and invalid-newer-native cases address the
failed #1415 Review; the mixed-route case closes the seventh-case gap found by
the failed #1420 Review (#1438). Neither result is erased. Retain all existing provenance,
fork, gate and revision tests, repository coverage thresholds and full hook.
The user guide must explain the newer-comment and invalid-native recovery.
Acceptance additionally requires exact-head CI/coverage, native Review with
no actionable findings and a protected live canary after publication before
qualifying autoapproval. These tests do not qualify Luna → Sol verification.

| Distinct adapter case | Required result |
| --- | --- |
| Newer authenticated issue-comment Check | Select the native PR Review. |
| Newer authenticated inline-review-comment Check | Select the native PR Review. |
| Issue-comment Check without a native PR source | Block dispatch. |
| Inline-review-comment Check without a native PR source | Block dispatch. |
| Newer invalid native candidate with a valid older source | Block without fallback. |
| 51 newer issue-comment Checks with an older native source | Find and rerun that native source. |
| 51 mixed issue and inline-review-comment Checks with an older native source | Find and rerun that native source. |

The last two controls have separately named tests using a shared fixture.
Counting only one long-inventory test would leave the seven-case budget unmet;
this evidence remains reviewable without lowering the numeric requirement.

## 2027-01-02 amendment: effective human approval count and Enterprise fork rechecks (#1420)

For a fork, bot-authored, or unlisted-author PR, the terminal protected gate
MUST establish at least one current-head approval by a trusted-roster human
with repository write permission. If the effective pull-request rules require
more than one approval, it MUST also establish that many distinct current-head
active writer approvals before returning success. The largest valid approval
count across effective rules is the floor. Dismissed, stale, read-only,
author, and configured-bot reviews do not count; any surviving bot approval
still blocks this human-only route. An incomplete history or unreadable
permission blocks with the existing named recovery. A normal rostered human
author still follows the autoapproval path: GitHub's branch rule decides
whether later native bot approval plus other reviews reaches its count.

For guarded fork rechecks, the Check web job link and the Actions job's reverse
Check API link MUST match the exact repository, run, job and Check ID under
the trusted installation server and API URLs. The Action-provided
`GITHUB_SERVER_URL` and `GITHUB_API_URL` are the origin boundary.
A link on another host, a malformed URL, or a broken reverse association
blocks dispatch. The returned run URL uses that same trusted server. This
supports GitHub Enterprise Server without accepting a provider-supplied host
as authority.

The operator checklist and recovery guide MUST identify the pinned
`Copilot / Guarded Merge Gate` workflow as the required merge gate,
while keeping `Copilot / Review` as exact-head approval evidence.
They MUST NOT instruct users to add a standalone required Review status;
older diagnostic codes receive a migration recovery. No Variable, secret,
runner, permission or branch-rule change is performed by this correction.
The incremental budget is eight controls: effective maximum and invalid rule
counts, three fork approval-count states, Enterprise web/API host success and
two wrong-host refusals. Retain the existing author, bot, fork, source,
pagination and provenance negatives. Acceptance requires focused tests, the
full hook, specification/documentation validation, exact-head CI, coverage,
native Review without actionable findings and a protected post-release
canary. Luna → Sol remains disabled pending independent qualification.

## 2027-01-02 amendment: fork recheck guidance and comment-route permission evidence (#1420, #1430, #1431)

A successful fork recheck can yield a terminal protected gate without a successful model
Review Check because fork analysis is skipped. Operator guidance MUST direct
maintainers to the terminal gate and current-head human-review evidence for
forks; the instruction to inspect a Review Check applies only to
same-repository analysis. This changes documentation, not the gate policy.

The catalog MUST reflect the current workflow PAT contract from the setup and
doctor SDD: either enabled PR comment Review route can wake the Approval
observer after a successful exact-head recheck. That observer may inspect
classic branch protection under a live guarded organization policy even when
setup mode is `off`, so the route retains repository Administration read.
The comment command's own effective-rules lookup still uses Metadata read.
The older comment-only grant discussion records its failed historical Review;
it does not override the later observer-wakeup contract. The existing
permission matrix and runtime guide already cover this behavior. Regenerate
catalog evidence and validate specifications and documentation; no credential,
workflow permission, branch rule or policy is changed by this correction.

## 2027-01-02 amendment: draft-cycle rollout blocker and nonretryable reconciliation guidance (#1420, #1432, #1433)

The tenth candidate Review identifies a same-head ready-to-draft-to-ready
cycle that can leave an earlier passing required workflow Check available.
This is the pending live control C87, alongside C86 for a same-head base
retarget. [GitHub documents](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules#supported-ruleset-workflow-events) that ruleset-required workflows ignore activity `types`
filters and run only the supported default activities. Merely adding
`converted_to_draft` or `ready_for_review` to the source YAML cannot
invalidate the old result. Until a protected canary proves that both cycles
remain blocked before a fresh supported attempt, guarded autoapproval MUST
remain unqualified and broad guarded rollout MUST stay disabled. A narrowly
scoped protected canary may install the rule only for controlled test targets.
If either cycle is mergeable, a separate enforceable merge-time
invalidation design is required. An instruction to synchronize or reopen is
recovery guidance, not a branch protection guarantee. This release does not
claim that the two pending canaries have passed.

The same Review also found that the release SDD promised retry after a false
merged-head proof while the durable reconciliation handler correctly records
that proof failure as nonretryable. The release SDD and operator guide now
separate retryable unavailable provider reads from nonretryable failed
ancestry or merge-inclusion proofs. The specific discovered-sync diagnosis
states that automatic resume is unavailable. The already executed regression
for that case asserts the nonretryable state. No historical failed Review,
publication receipt, approval threshold or branch rule is rewritten.

## 2027-01-02 amendment: executed-workflow Enterprise origin (#1420, #1434)

The eleventh candidate Review found that the guarded comment recheck compared
GraphQL's executed-workflow file link with a fixed `github.com` URL. The
[WorkflowRunFile contract](https://docs.github.com/en/graphql/reference/actions#workflowrunfile)
identifies that link as the file in the repository storing the workflow. A
valid GitHub Enterprise Server installation therefore uses its own web
origin. The recheck and terminal gate MUST derive the expected origin from the trusted Action
server context, not from the returned file URL, while still binding the exact
source repository, path, immutable source SHA and run ID. A malformed or
non-HTTPS trusted origin, an unexpected URL host, or changed source identity
MUST fail closed with their named source-run diagnostics; the recheck MUST NOT dispatch.
This aligns same-repository provenance with the existing Enterprise fork-link
boundary without changing repository permissions, policy or branch rules.

The incremental budget is three distinct integration scenarios: a valid
Enterprise executed-file link permits the guarded rerun, a mismatched
host with otherwise matching source evidence blocks before dispatch, and a
valid Enterprise file permits the protected terminal gate. Pure
provenance tests additionally cover the public GitHub origin, wrong source
SHA/repository/path/run ID, malformed trusted origins and Enterprise matching.
Acceptance requires those focused tests, the complete hook, validated SDD and
catalog, generated bundles, and exact-head CI, coverage and Review. The
eleventh Review failure remains recorded; this correction does not qualify
the pending C86–C87 guarded canaries or Luna → Sol verification.
