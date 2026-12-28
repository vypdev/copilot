# Guarded Pull-Request Approval

- Status: Draft — local implementation in progress; controlled live evidence pending
- Date: 2026-09-17
- Catalog capability ID: `guarded-pull-request-approval`
- Last verified: not applicable; current-state evidence inspected 2026-12-16; live approval evidence remains pending
- Owners: Copilot product and engineering maintainers
- Scope: decide whether the workflow PAT's bot may submit one native GitHub approval for a verified pull-request revision, and explain every other outcome.
- Related issues/PRs: [#1092](https://github.com/vypdev/copilot/issues/1092) closes the exact Review Check acknowledgment gap; [#1097](https://github.com/vypdev/copilot/issues/1097) addresses executable provenance; [#1138](https://github.com/vypdev/copilot/issues/1138) requires a branch-protected Review before native approval; [#1167](https://github.com/vypdev/copilot/issues/1167) retains pending observer wakeups; the setup/doctor contract is in [the companion SDD](./guarded-pull-request-approval-setup-and-doctor.md).
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none in this proposal; reviewers must approve the default risk boundary before implementation.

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
6. In `guarded`, the target branch MUST require `Copilot / Review` as a status check pinned to the GitHub Actions App before Copilot submits a native approval. Stale-review dismissal alone cannot block a later failed Review on the same head. `recommend` does not require this merge rule because it never submits `APPROVE`.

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
2. Effective target rules are readable and require dismissal of stale approvals. For native `guarded` approval, they also require `Copilot / Review` from the GitHub Actions App so GitHub blocks merge if that Review later fails on the same head. The branch's required status producers are enumerated with source identity. If `Copilot / Approval` itself is configured as a required check, the configuration is invalid and approval blocks; it is never silently removed from the rule set to break a cycle. Required test and declared coverage producers are selected by setup, not guessed from a label.
3. Each required status/test/coverage producer has exactly one authoritative latest attempt with `success` for the current PR revision; pending, `neutral`, `skipped`, duplicate/ambiguous, missing, or a result from an unexpected App is not sufficient. GitHub `pull_request` workflows normally attach checks to the synthetic merge commit, not the head SHA. The observer reads `merge_commit_sha` and requires its two commit parents to be the current base SHA and head SHA before using its checks; a missing/unverified merge ref blocks approval. The current base SHA comes from the same repository's native `refs/heads/<baseRef>` commit object, never from cached PR `base.sha`. Denied, malformed or mismatched ref evidence fails closed. Revalidation also checks that the PR still targets the same branch. Checks attached directly to the head are accepted only when no verified test-merge check exists for that selected producer. The observer maps Check Run IDs through the current workflow-run attempt's jobs so an older rerun result cannot authorize or mask the latest attempt. A latest failed test-merge retry supersedes an older head success. A selected producer that cannot be observed has a named blocker.
4. Bugbot has one valid complete current-head telemetry/projection, no dry-run/partial/superseded/unknown state, full in-scope changed-file coverage, and zero `open`, `reopened`, `verification-required`, `unknown`, or — by default — human-`dismissed` findings. Any filtered code path not explicitly classified as safe generated output blocks. Approval mode requires `bugbot-severity=info`; otherwise the card says the review floor hides possible findings.
5. Native human review state is paginated and current. Any active human `CHANGES_REQUESTED` blocks. A pending code-owner review is never claimed satisfied; GitHub continues to enforce its rule. If existing human approvals already satisfy the effective policy, the default is not to add a redundant bot approval.
6. Immediately before `APPROVE`, the use case re-reads PR head/base, effective rule fingerprint, current evidence identifiers, bot identity, and bot reviews. A mismatch returns `superseded`; the review API receives the captured head as `commit_id`. After submission it re-reads the PR and exact review ID to report `approved`, `superseded-after-submit`, or `publication-unknown` truthfully.

For a review without a signed model-verification receipt, successful native workflow and event-specific terminal jobs establish the source attempt but do not identify which custom Check the protected writer observed. The protected default-branch status-card writer therefore uploads an immutable, attempt-scoped Actions artifact after successful terminal publication or an admitted comment recheck. Its closed schema records repository/PR, base/head/policy, source run/attempt, exact Review Check ID, and writer run/attempt. Guarded approval resolves the artifact by the selected Check ID, authenticates the successful installed default-branch writer run and artifact metadata, and compares every recorded identity with the current source run and Check. GitHub's `issue_comment` run API can omit `pull_requests`; only for these comment workflows may the protected writer's exact PR/Check receipt supply that missing association. An explicit contradictory association is always rejected, and an ordinary PR run still requires its native PR association. A missing, expired, malformed, foreign, or older-attempt artifact blocks approval with a specific `review-*` diagnostic and `review-check-source`; a terminal job alone never authorizes a different Check. Signed verification receipts retain their own exact Check-ID binding. Artifact lookup is read-only and bounded; no model response, private case, or credential enters the artifact.

For an ordinary `pull_request` Review, the observer also reads the workflow file at the authenticated current base and PR head commits. Both bounded, canonical file responses MUST contain identical bytes, and the sole `copilot` producer step MUST use the published `vypdev/copilot@v3` Action or an exact 40-character commit reference. Local `./`, dynamic or foreign action references, changed workflow bytes, and unavailable reads block guarded approval with `review-executable-untrusted` or a named `review-executable-*` diagnostic. The source repository PR workflow uses the published Action for this reason; independent CI still builds and tests candidate code. An `issue_comment` recheck instead requires the native run's head branch to equal the repository's default branch and its head object ID to be canonical SHA-1 or SHA-256. GitHub's `pull_request_review_comment` runs on a PR merge ref and remain non-authorizing until a separate executable proof exists. The separately signed verification workflow retains its signed policy, source-head and exact Check-ID binding. This additional gate does not change recommendation-only assessments or authorize a PR that changes any fixed protected path.

### 6.2 Alternative paths

- `recommend` computes the same assessment but performs no native approval. `off` performs no assessment/publication and installs no observer.
- Bot-authored PRs, including Action-managed PRs opened with `PAT`, may show a human-ready recommendation after complete analysis but never a native bot approval. The existing bot-actor skip must gain a narrowly scoped same-repository `opened`/`reopened`/`synchronize` **analysis-only** exception; bot-authored review/metadata events remain loop-guarded. The approval observer itself does not run Bugbot.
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

`A8` The workflow PAT needs only the already documented Pull requests write plus read permissions needed for PR/check/rule queries and Actions Variables read for both recommendation and guarded assessment; an independently privileged setup PAT never enters Actions. The [repository-variable API](https://docs.github.com/en/rest/actions/variables#get-a-repository-variable) requires the fine-grained repository Variables read permission. Use the job-local `GITHUB_TOKEN` for read-only Checks metadata where appropriate, but never let `GITHUB_TOKEN` substitute the bot identity for native approval. GitHub documents that most [`GITHUB_TOKEN`-created events do not start new workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), another reason not to conflate credentials.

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
read target branch rules → Review required from GitHub Actions? → no: blocked, zero APPROVE posts
                                      yes → verify current Review and other evidence
                                          → reread rules before POST → one head-bound APPROVE
later Review fails on same head → GitHub's required Review Check blocks merge
accepted APPROVE + ineligible reread → reread unchanged guarded policy
    changed/unavailable → no compensating POST or card; fail observer, inspect earlier review
    unchanged → bot REQUEST_CHANGES on same head → reread native reviews
                 confirmed → blocked assessment; unknown → pending assessment
```

Text equivalent: the pure domain policy requires the branch's effective `Copilot / Review` status context pinned to GitHub Actions (App ID 15368) only in `guarded` mode. The GitHub adapter reads classic protection and effective rulesets; every matching Review requirement must pin that App, and the application use case rereads that evidence immediately before submitting. `recommend` retains its assessment without a native approval. `copilot doctor` reports `approval.rules=fail` for a guarded target missing or unpinned requirement and gives the operator the branch-rule action. An assessment card says: “Native approval blocked: require Copilot / Review from GitHub Actions in the target branch rules, then rerun the observer.” After an accepted approval becomes ineligible while rules remain readable, stale-review dismissal is active, and the required Review rule remains App-pinned, the observer asks the same bot to request changes on that head and confirms the newest bot review before declaring a settled block. An unconfirmed POST or readback yields `compensation-unknown`, not a settled block; a confirmed change request yields `approval-compensated`. The older native approval remains in history, and the new review is linked from the card. No new PAT privilege, Check name, Variable, runner, model call, workflow trigger, or automatic dismissal is introduced.

The requirement must remain non-configurable. Setup and doctor inspect every selected target, while runtime rechecks the actual PR base. A branch-rule change between the pre-submit reread and GitHub's acceptance is an external administrator race: the observer reports the new state and attempts a same-head compensating review only while rules remain readable, stale-review dismissal is active, and the required Review rule remains App-pinned. If any prerequisite disappears, it posts no change request, reports `compensation-superseded` after an accepted approval, and leaves the older native review for operator assessment. It reports a settled `approval-compensated` only after confirming the change request and rereading effective stale-dismissal and App-pinned Review rules. Operators must restore the Review requirement or dismiss the older approval manually before merging. Existing approvals are not retroactively rewritten. Rollback to `recommend` or `off` stops new native approvals but retains GitHub's review history; an earlier approval requires operator assessment.

Before any compensating `REQUEST_CHANGES`, the application rereads `PR_APPROVAL_POLICY` and requires the exact guarded policy bytes first observed. It also confirms fresh readable rules, stale-review dismissal, and the App-pinned required `Copilot / Review` rule. A changed policy yields `compensation-policy-changed`; an unreadable policy yields `compensation-policy-unavailable`. Both leave the earlier approval unsettled, skip the native review and PR card/Check write, and fail the observer run with a causal Job Summary and operator recovery. This closes the rollback race without making `recommend` or `off` mutating. The policy read and GitHub review POST are not atomic; later changes still require a fresh observation and operator assessment of any earlier native review.

The final [#1141 Review](https://github.com/vypdev/copilot/pull/1141) found two more races. A pending Review after an earlier approval is a wait, not established ineligibility: it MUST remain `review-check-pending` and MUST NOT trigger `REQUEST_CHANGES`, including immediately after an accepted approval POST. For a terminal ineligible decision, the observer MUST reread PR evidence immediately before compensation and require the bound repository, PR number, head, base, base ref, bot identity, Review branch requirement and pinned producer to match the captured snapshot. It also requires complete review history, the bot's latest same-head review to remain approved, and fresh evidence still to be ineligible. A changed fact yields `compensation-superseded`; an unreadable or diagnosed snapshot yields `compensation-evidence-unavailable`. Both skip the native POST and assessment publication, fail the observer with a specific Job Summary recovery, and leave the earlier approval for operator inspection. The reread and POST are not atomic, so the existing post-submit confirmation remains required. These findings and the neutral Review result remain negative evidence until the final SHA passes review.

```mermaid
flowchart LR
  A[Earlier bot approval] --> B{Latest decision}
  B -->|pending| C[Wait; keep earlier review visible]
  B -->|terminal ineligible| D[Reread policy and PR evidence]
  D -->|changed or unreadable| E[No POST; causal recovery]
  D -->|Review rule absent| E
  D -->|same revision and unsafe| F[One REQUEST_CHANGES]
  F --> G[Read back native review]
```

The neutral [#1146 Review](https://github.com/vypdev/copilot/pull/1146) found a further compensation gap, tracked in [#1148](https://github.com/vypdev/copilot/issues/1148): an earlier approval and equally absent required Review rule could reach `REQUEST_CHANGES` and leave an unconfirmed mutation. Preserve that Review result. An older approval observed without readable rules, stale-review dismissal, or an App-pinned required Review MUST cause no compensating native review. A rule lost after an accepted approval MUST return `compensation-superseded` without a PR card write.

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

This update adds a minimum of **26 distinct cases**; the retained owner’s existing budget and controls remain in force. One positive case proves exactly one dispatch and two more prove valid whitespace variants. Twelve independent rejection cases cover irrelevant comments, missing PR identity, closed/fork PRs, stale head/base, wrong run/attempt, failed/missing/ambiguous Review. One case checks a named dispatch failure without exposing provider text. Two workflow cases verify the source and consumer contracts, including the enforced-mode exclusion and read-only job permissions; one cross-boundary case verifies that every parser-accepted recheck spelling passes the coarse workflow prefilter. Two validator mutation cases reject a Check-write token on the new job. Four setup cases cover configured and default migration, changed installed helper, and foreign helper rejection; one role case keeps the helper out of agent runner routing. The observer's existing integration and idempotency tests continue to prove that a wakeup cannot itself approve and that repeated observations do not post duplicate reviews. Count each case once; no real waits or live provider are used.

The global coverage thresholds and changed-module expectations remain those in the Approval owner. Use deterministic event and provider evidence, with assertions on dispatch and check outcomes; do not rely on sleeps or live services. Run `pnpm test -- --runInBand src/tooling/__tests__/approval_recheck_wakeup.test.ts`, `pnpm run validate:workflows`, `pnpm run validate:specifications`, and the repository full hook and coverage gate. The observer's existing tests cover the later authorization decision.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Wakeup and identity | 15 | Three valid parser-supported spellings and twelve distinct rejected identities/states. |
| Dispatch recovery | 1 | A failed observer dispatch names the missing installation/PAT action safely. |
| Workflow contracts | 3 | Source and consumer boundaries plus parser-to-prefilter coverage. |
| Validator mutations | 2 | Reject Check-write permission on source and consumer wakeup jobs. |
| Setup migration and runner role | 5 | Configured and default upgrades, tampering and foreign-helper rejection, observer routing. |
| **Total** | **26** | Distinct executable cases; existing observer coverage remains required. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory1-C01 | application/state | SDD-I1317-U1-R1, SDD-I1317-U1-R2 | A successful accepted recheck for the same PR and head completes Review; exactly one bounded Approval observation follows, verifies the PR/head and producer evidence, and does not repeat the bot-authored analysis event. |
| inventory1-C02 | adapters/provider contracts | SDD-I1317-U1-R1 | A recheck completion with a different PR, different head, or invalid producer evidence causes no authorizing Approval observation. |
| inventory1-C03 | application/state | SDD-I1317-U1-R2 | When the current-head Review is missing, unsuccessful, or otherwise invalid, the observation does not issue native approval and the earlier neutral Approval result remains available as historical evidence. |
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
