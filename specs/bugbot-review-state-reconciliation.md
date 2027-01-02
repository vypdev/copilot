# Bugbot Pull-Request Review State Reconciliation

- Status: Implemented
- Date: 2026-09-11
- Catalog capability ID: `bugbot-review-state-reconciliation`
- Last verified: 2026-12-19 for the #1069 local diagnostics; native proof of obsolete progress remains pending. The issue #700 campaign and PR #394 retain earlier UX evidence.
- Owners: `vypdev/copilot` product and engineering maintainers
- Scope: make every Bugbot pull-request surface present one coherent, current,
  recoverable finding state without erasing the historical review record.
- Related issues/PRs: [PR #358](https://github.com/vypdev/copilot/pull/358),
  [original finding](https://github.com/vypdev/copilot/pull/358#discussion_r3972947434),
  [successful reconciliation run](https://github.com/vypdev/copilot/actions/runs/34537613448),
  [current Check Run](https://github.com/vypdev/copilot/runs/103074383528),
  [PR #363 concurrency evidence](https://github.com/vypdev/copilot/pull/363),
  [PR #378 workflow-noise evidence](https://github.com/vypdev/copilot/pull/378),
  [PR #393 partial-coverage copy evidence](https://github.com/vypdev/copilot/pull/393),
  and [PR #394 lifecycle-label evidence](https://github.com/vypdev/copilot/pull/394)
- Required review gates: product UX, architecture, testing, documentation,
  security/operations
- Open decisions blocking readiness: none

## 1. Executive summary

Before this change, Bugbot reconciled the durable finding comment and its native GitHub
thread, but it did not reconcile the parent review summary. The concrete PR
that exposed this gap is internally correct and visibly contradictory at the
same time: GitHub reports the thread as resolved, the latest Check says
`fixed=1`, and the old review card still says that there is one active problem.

The recommended solution separates history from current state and derives
every mutable surface from one verified projection:

1. a submitted review remains a **historical snapshot** of the commit that was
   analyzed;
2. a small mutable block at the top of that review states what happened to the
   findings originating there;
3. one stable **Bugbot status** comment per PR presents the current aggregate
   state and the one next action, if any;
4. inline finding comments and native thread resolution remain the durable
   per-finding evidence;
5. the Check Run, Job Summary, lifecycle labels, review status blocks, and PR
   status comment consume the same final, read-after-write projection; and
6. partial writes, human resolution, retries, duplicate events, cancellation,
   and superseded revisions converge without inventing success.

```text
PR revision -> Analyze -> Build a pure reconciliation plan
  -> verify current head -> publish/refresh/reopen active findings
  -> verify current head -> resolve/dismiss eligible findings
  -> re-read GitHub's durable state -> build one final projection
  -> update affected review status blocks -> upsert one PR status card
  -> publish Result, labels, Job Summary, Check Run, and telemetry
```

This is not a legacy compatibility feature. There will be one lifecycle, one
projection model, and one presentation contract. Existing bot-owned reviews
are normalized through the same idempotent projection path when they are next
encountered.

## 2. Problem, current behavior, and evidence

### 2.1 Problem

A maintainer must be able to answer “is this finding still active?” without
having to compare hidden markers, GraphQL thread state, Actions logs, and a
Check Run. Today those sources can disagree visibly even when the underlying
automation succeeded.

The contradiction has three product costs:

- maintainers can delay or reject a merge because an old review appears active;
- users can rerun or manually modify automation that already succeeded; and
- operators cannot distinguish a Bugbot failure from a stale presentation.

### 2.2 Verified incident on PR #358

The following facts were read from GitHub on 2026-09-11:

1. Review `PRR_kwDONSeBW88AAAABM4v5Hg`, submitted for commit `df972490`, says
   “Bugbot found **1** active potential problem(s) in this revision.”
2. Commit `e6089b9d` triggered run `34537613448` with the exact incremental
   range `010a17ef..e6089b9d`.
3. The run loaded one existing unresolved finding, produced zero current
   findings, resolved one finding, and completed successfully.
4. The provider log contains `Resolved pull request review thread.`
5. Telemetry records `candidateFindings=0`, `resolvedFindings=1`,
   `findingStates.fixed=1`, and `outcome=completed`.
6. GitHub GraphQL reports the original thread as `isResolved: true`.
7. The inline body now contains `Resolved`, `resolved:true`, and
   `finding_resolution:"fixed"`.
8. The `Copilot / Review` Check says “0 new/current findings; 1 marked as
   resolved” and reports lifecycle `ready`.
9. The parent review summary was not edited, so its historical sentence still
   looks like a current assertion.

Conclusion: Bugbot ran and resolved the finding correctly. The defect is a
missing and misleading presentation projection, not a missed workflow event or
failed analysis.

### 2.3 Verified code behavior at `e6089b9d`

- `PullRequestReviewCommentPublisher.flush()` returns immediately when there
  are no findings or overflow. A clean reconciliation therefore creates no
  replacement review and updates no review summary.
- `buildReviewSummary()` calls findings “active ... in this revision” and uses
  the generic watermark “This will update automatically on new commits.” The
  parent review body does not actually participate in that update path.
- `applyDetectedFindings()` publishes current findings first and then calls
  `markFindingsResolved()`. This protects against claiming a clean state when
  publication itself failed, but there is no final presentation reconciliation.
- `resolvePullRequestFinding()` resolves the native thread before updating the
  marker body. If the second mutation fails, a later context load can interpret
  the resolved thread plus unresolved marker as a human dismissal and lose the
  intended `fixed` or `obsolete` reason.
- `PullRequestReviewComment` does not retain its parent review identity or URL.
  No semantic port can therefore find and update the parent review.
- `listPullRequestReviewThreadStates()` returns only a boolean. It cannot
  distinguish a thread resolved by the bot from a human decision.
- `projectBugbotFindingStatuses()` correctly supplies aggregate counts to the
  Result and Check, but reviews and comments do not consume a shared final view
  model.
- The shipped workflows do not declare cross-workflow concurrency. A push and
  a PR synchronization can analyze the same branch concurrently in consumer
  repositories where both workflows apply.

### 2.4 Documentation mismatch

Current documentation says both that the review is the single source of truth
and that historical PR destinations stay in sync. It does not explain that a
review body is a historical snapshot or identify the latest Check as the
current aggregate projection. The generic watermark promises behavior that the
review summary does not implement.

### 2.5 External provider facts

- GitHub provides an authenticated endpoint to
  [update the body of a pull-request review](https://docs.github.com/en/rest/pulls/reviews#update-a-review-for-a-pull-request).
  It requires Pull requests write permission.
- GitHub provides an endpoint to
  [update an inline review comment](https://docs.github.com/en/rest/pulls/comments#update-a-review-comment-for-a-pull-request).
- GraphQL exposes `isResolved`, `isOutdated`, and `resolvedBy` on review threads,
  plus the
  [`resolveReviewThread` and `unresolveReviewThread` mutations](https://docs.github.com/en/graphql/reference/pulls).
- GitHub Check Runs support mutable status and Markdown output, including a
  summary and line annotations
  ([Checks API](https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-checks)).
- Updating a submitted review can emit `pull_request_review: edited`. The
  shipped workflow already filters bot-authored events; that protection MUST be
  retained and tested
  ([workflow events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_review)).
- GitHub documents `pull_request_review_thread` as a webhook event, but it is
  not a supported GitHub Actions trigger in the Actions event reference. The
  reusable Action therefore cannot promise an immediate run when a person only
  resolves or reopens a native thread.

### 2.6 Verified concurrency regressions and ownership correction

On three successive PR heads, an `efraespada`-authenticated metadata update
emitted `pull_request: edited` while the `synchronize` review was starting.
Because the edit used the same branch group with unconditional cancellation, it
canceled real review runs `34728370424`, `34729137152`, and `34730134528`.
Successor metadata runs completed successfully without agent analysis. Branch
Sync did not edit the PR in those runs, and bot-authored edits were already
filtered. The final Check summary exposed `Bugbot review: —`, proving that a
green job was not evidence that the head had been reviewed.

The first correction kept the shared branch group but made cancellation
conditional. Code-change and review events canceled obsolete analysis;
`pull_request: edited` waited behind the active review. GitHub's bounded pending
slot may replace an older waiting metadata event with the newest one, which is
safe because metadata normalization is idempotent and only the newest event is
current. Controlled verification on head `70585d9e` started review run
`34756303262` and then edit run `34756384500`. The edit stayed pending until the
review completed successfully, then completed itself. Bot-authored follow-ups
`34756389864` and `34756489001` were skipped by the existing loop guard.

PR #367 exposed the remaining flaw: a paired `pull_request:synchronize` run
canceled Commit run `34846885692` through the same native group after every job
step had succeeded, leaving a misleading canceled conclusion. Running Bugbot
from both event routes also made cancellation necessary only because ownership
was duplicated. The next correction therefore introduced distinct `copilot-push-…`
and `copilot-pr-…` branch groups. The Commit route retains issue progress work,
then Bugbot's read-only exact-head preflight validates whether an open
same-repository PR owns the pushed branch. A match skips review-context loading
and agent invocation; the PR synchronization event exclusively owns review for
that head. This decision uses provider discovery rather than the absent
`pull_request` field on a push payload. At that stage PR metadata retained
conditional non-preemption within the PR-specific group, and fork PR execution
remained excluded by the same-repository workflow gate.

The next head `0e039ae9` proved that ordering alone was insufficient. Review run
`34756692307` published Check `103722773263` with truthful `partial` Bugbot
telemetry. After a maintainer body edit, metadata-only run `34756981026`
published Check `103722965203` under the same `Copilot / Review` name with
`Bugbot review: —`. GitHub presented only that newer same-name Check in the PR
rollup. The final contract therefore reserves the review name for result sets
with exactly one structurally valid, current-schema Bugbot telemetry snapshot;
metadata-only or ambiguous runs retain their native
workflow outcome and Job Summary but publish no Review Check. Partial, skipped,
and superseded review outcomes are neutral, never successful.

Bugbot review `5190848886` then found a second fail-open edge in that selector:
it discarded malformed telemetry before counting snapshots, so a valid snapshot
could conceal a malformed owned sibling. The corrected contract counts every
result owning `bugbotTelemetry` first and accepts only exact cardinality one,
then validates that sole snapshot. The same audit found independent lenient
parsers for Result `findingStates`; they are replaced by one strict canonical
projection shared by Action exit, lifecycle, `/copilot status`, Job Summary,
and Check evidence.

Follow-up review `5190965601` exposed a separate absence ambiguity: a valid
current-head `completed`, `no-findings`, or `partial` snapshot could omit the
entire `findingStates` field, leaving the Check policy free to interpret absent
evidence as zero findings. The canonical projection now treats state evidence
as required for every outcome that evaluates findings (`completed`,
`no-findings`, `partial`, and `dry-run`). Absence remains valid only for
metadata-only results and terminal outcomes that cannot claim a clean analysis
(`skipped`, `superseded`, and `failed`).

Review `5191003573` on head `1d3c155d` found that the finding-state projection
still called the single-payload parser directly: valid zero counts could hide a
second owned but malformed telemetry payload from Summary, lifecycle, status,
and Action exit even though the Review Check selector rejected the pair. The
final telemetry-set projection now returns explicit `absent`, `invalid`, or
`valid` state after checking owned cardinality and schema exactly once. The
finding-state projection consumes that set result before reading counts, so a
malformed or duplicated telemetry sibling invalidates every current-state
consumer consistently.

The same PR conversation exposed two successful metadata-edit comments
(`5653191018` and `5653243319`) containing only “Waiting state cleared,” a GIF,
and debug logs. They added permanent noise after the metadata run had already
reported through its native workflow and Job Summary. Generic publication now
uses one explicit mode: `pull_request: edited` is `omit-metadata-only`, a real
Bugbot result is `omit-feature-owned`, and other routes remain `publish`.

PR #378 exposed workflow-level noise: Copilot's own description update still
emitted redundant skipped `pull_request: edited` runs, and analysis, review-state,
and merge-queue jobs shared an ambiguous visible name. The contract excludes
metadata-only edited events from the supplied PR analysis workflow and uses
event/action run names plus a distinct review-state identity. Live PR #379 then
showed that a dynamic job name can appear as its unevaluated expression when a
bot-authored review is skipped before job admission. Review-state observation
therefore has a dedicated workflow and fixed job name as well as its own
concurrency lane. A
dedicated merge-group workflow removes the skipped duplicate from normal PR
runs while intentionally retaining the same required-check context so branch
protection continues to resolve it. The quiet application publication mode
remains defense in depth for direct/API invocation.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| PR author | Know what must be fixed and request help | Push, PR open/synchronize, `/copilot review` | Status card, inline threads, Check |
| Maintainer | Decide whether the PR is ready | PR conversation/files/checks | Review status block, status card, labels, Check |
| Human reviewer | Dismiss or reopen a finding deliberately | Native resolve/unresolve action | Thread state, next reconciliation |
| Repository operator | Diagnose and recover a partial run | Actions run or `/copilot recheck` | Job Summary, Check, technical details |
| Integrator | Use Bugbot through the npm API | `BugbotReviewService.review()` | Semantic output and SCM-specific adapter |

Terms:

- **Finding record**: the trusted bot-authored inline comment, marker, parent
  review identity, and native thread facts for one finding.
- **Finding state**: `open`, `reopened`, `fixed`, `obsolete`, `dismissed`,
  `verification-required`, or `unknown`.
- **Review snapshot**: the immutable explanation of what Bugbot reported for a
  particular analyzed commit.
- **Review status block**: a bounded mutable block prepended to a bot-owned
  review snapshot. It describes only the current state of findings originating
  in that review.
- **PR status card**: the single bot-owned PR conversation comment containing
  the latest verified aggregate state.
- **Final projection**: the immutable application output built after provider
  mutations have been re-read. Every current-state surface consumes it.
- **Presentation drift**: durable finding state is correct but one or more
  derived surfaces are missing or stale.
- **State drift**: marker state and native thread state disagree.
- **Last verified head**: the exact PR head SHA for which a complete analysis
  and final provider read succeeded.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Every successful PR analysis MUST leave the inline thread, review status
   block, PR status card, Result, labels, Job Summary, Check, and telemetry
   semantically consistent.
2. A historical review MUST remain understandable as history and MUST NOT make
   an unlabeled current-state claim.
3. A maintainer MUST see the current aggregate status and next action from one
   stable PR comment without opening logs.
4. A resolution, dismissal, or reopening MUST be idempotent and recoverable
   after any individual provider mutation fails.
5. A superseded or canceled run MUST NOT overwrite a newer verified projection.
6. A human thread resolution MUST remain distinguishable from bot-owned thread
   synchronization.
7. Partial completion MUST name what changed, what did not, its impact, and the
   exact recovery action.
8. Existing trusted Bugbot reviews MUST converge through the same product path,
   without a legacy mode or permanent alternate implementation.
9. PR metadata normalization MUST NOT cancel an active code-change review or
   allow a metadata-only success to masquerade as review evidence.
10. The `Copilot / Review` Check MUST be emitted only from a result set carrying
    exactly one valid Bugbot telemetry snapshot for the exact head. Metadata-only
    or ambiguous runs MUST NOT create a newer same-name Check, and bounded
    partial/skipped/superseded outcomes MUST be neutral rather than successful.
11. All result consumers MUST use one complete seven-state finding-count
    projection. Missing or extra keys, non-safe/non-integer/negative counts, and
    aggregate overflow MUST fail or block every current-state surface.

### 4.2 Non-goals

1. Rewriting human-authored reviews or comments.
2. Treating a review summary as a database or authoritative finding store.
3. Reacting immediately to native thread-only events that GitHub Actions cannot
   subscribe to.
4. Guaranteeing atomicity across independent GitHub API mutations; the product
   instead guarantees detectable, idempotent convergence.
5. Deleting historical reviews, comments, or audit evidence.
6. Adding a configuration switch that permits visibly contradictory state.
7. Changing issue-only finding UX except where shared lifecycle correctness
   requires it.

### 4.3 Fixed product and safety invariants

1. Trusted finding markers plus verified native thread facts own durable
   per-finding state. Review bodies, the PR status card, labels, and Checks are
   derived projections only.
2. Only content authored by the authenticated configured bot identity and
   carrying a valid marker may be adopted or mutated.
3. The bot MUST never mark a finding resolved merely because it is absent from
   a model response. The strict validated `resolved_findings` contract remains
   mandatory: each entry contains an exact retained finding `id` and an explicit
   `fixed` or `obsolete` resolution. The removed id-list/reason-map fields are
   invalid and have no legacy reader or translation path. Conflicting
   classifications for one id make that id ineligible for resolution.
4. Active publication MUST complete before any unrelated finding is marked
   resolved.
5. The comment marker MUST be updated before the corresponding native thread
   mutation. A retry can then recover toward the explicit marker state.
6. An unresolved marker plus a thread resolved by a non-bot actor means
   `dismissed`; it MUST NOT be silently reopened by a model response.
7. A marker/thread mismatch that cannot be attributed safely MUST be
   `verification-required` or `unknown`, never clean.
8. Every mutation phase MUST verify that the remote PR head still matches the
   analyzed head. Superseded work stops without presenting itself as current.
9. `bugbot-dry-run` MUST perform no SCM, review, status-card, label, Check, or
   configuration mutation.
10. Sanitization, bounded content, secret redaction, and exact safe links are
    not configurable.
11. There MUST be at most one canonical Bugbot status card per PR. Normal runs
    update it in place and create no additional generic PR comments.
12. Provider or presentation failures MUST NOT roll back already successful
    GitHub mutations or describe them as failed.
13. A final provider snapshot that omits a previously observed unresolved or
    verification-required durable finding MUST retain that finding as
    `unknown` and emit one bounded reconciliation error. Only fully resolved
    durable findings may disappear without making the projection non-clean.
14. Linked-issue and pull-request evidence MUST be projected independently and
    folded conservatively. A clean state in one destination MUST NOT hide an
    actionable, verification-required, or unknown state in the other.
15. Final provider snapshot acquisition MUST verify the same pull-request head
    immediately before and after reading its surfaces. Missing or changed head
    evidence makes the run superseded and MUST produce no presentation writes.
16. Shipped PR workflows MUST exclude metadata-only edited events so they cannot
    trigger or cancel `opened`, `reopened`, `synchronize`, push, or
    review-triggered analysis.
17. Review evidence eligibility MUST be a pure application policy over semantic
    Result payloads; it MUST NOT query, copy, or merge a previous provider Check.
18. A valid `partial` Bugbot outcome MUST NOT project `state:ready`, even when
    all observed finding counts are zero. It projects `state:blocked` plus
    `state:awaiting-maintainer` because omitted evidence requires a maintainer
    decision; only complete current-head evidence may project ready.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User/operator effect |
|---|---|---|---|
| Review starts | Native workflow is running | Native workflow remains the pending authority; last verified card remains explicitly historical | Cancellation cannot leave a custom current-state claim stuck in progress |
| Metadata edit during review | Edit can cancel, hide, or duplicate analysis | No supplied PR workflow starts; the human/body edit remains visible | Reviewed-head evidence remains latest by name without run noise |
| Findings detected | One review with “active” findings | One commit-scoped review snapshot plus current status block | History and current state are visually distinct |
| Existing finding remains | Inline body refreshed | Inline body refreshed; origin review and status card use the same final projection | No counter drift |
| Finding resolved | Inline marker and thread change | Marker changes first, thread follows, provider state is re-read, all projections update | Partial failures are retryable and visible |
| Human resolves thread | Context infers dismissal but marker may remain open | Resolver identity establishes dismissal; marker is persisted on next supported reconciliation | Human decisions survive later model output |
| Finding returns | Thread/body are reopened | Pure plan records `reopened`; marker changes before unresolve; projections update | Reopening cannot be confused with dismissal |
| Clean revision | Check is correct; old review still says active | Status card says clean; origin review says all findings resolved; snapshot remains historical | The PR tells one coherent story |
| Analysis fails | Check/logs fail | Card says current head is unverified and retains last verified facts; Check fails | No false clean state |
| Projection update fails | Not modeled separately | Check and Job Summary report partial success and `/copilot recheck` | State is recoverable without guessing |

```mermaid
flowchart LR
    E[PR event or explicit recheck] --> A[Analyze exact revision]
    A --> P[Pure reconciliation plan]
    P --> H1{Head still current?}
    H1 -- no --> S[Superseded: no mutation]
    H1 -- yes --> M[Apply finding mutations]
    M --> H2{Head still current?}
    H2 -- no --> R[Stop; newer run will reconcile]
    H2 -- yes --> Q[Re-read linked issue, PR comments, reviews, and threads]
    Q --> F[Build final projection]
    F --> U[Update review blocks and status card]
    U --> O[Result, labels, Summary, Check, telemetry]
    E -->|metadata only| J[Metadata workflow + Job Summary; no Review Check]
```

Text equivalent: a PR event or explicit recheck analyzes one exact head, builds
a pure plan, verifies freshness before each mutation boundary, re-reads the
actual provider state, derives one final projection, and then updates every
user-facing surface. Superseded work stops and cannot claim current ownership.

## 6. Functional behavior and state model

### 6.1 Durable facts and precedence

The final state is derived in this order:

1. reject comments, reviews, and markers whose author is not the authenticated
   bot identity;
2. reject malformed or ambiguous marker identity as `unknown` when the object
   is otherwise provably Bugbot-owned;
3. use the validated marker lifecycle as the bot's intended durable state;
4. use native thread state and `resolvedBy` to recognize a human dismissal;
5. classify any remaining marker/thread mismatch explicitly;
6. overlay the current validated analysis only through the pure transition
   plan; and
7. after writes, re-read every durable destination (linked-issue comments, PR
   comments, reviews, and thread facts) and project what GitHub actually
   contains, not what the application intended to write;
8. verify the same remote PR head immediately before and after that concurrent
   read, discarding the entire snapshot if freshness changed; and
9. project linked-issue and PR destinations separately before applying the
   conservative cross-destination state fold.

### 6.2 Finding states

| State | Durable evidence | User-visible meaning | Merge-gate treatment | Next states |
|---|---|---|---|---|
| `open` | Open marker and open thread | Current defect requires attention | actionable | fixed, obsolete, dismissed |
| `reopened` | Previously resolved finding is current again and thread is open | The defect returned | actionable | fixed, obsolete, dismissed |
| `fixed` | Resolved marker with reason `fixed` and resolved thread | Latest verified analysis confirms the defect is fixed | clean | reopened, verification-required |
| `obsolete` | Resolved marker with reason `obsolete` and resolved thread | The original situation no longer applies | clean | reopened, verification-required |
| `dismissed` | Human-resolved thread persisted as dismissed marker | An authorized human intentionally closed it | clean but auditable | verification-required |
| `verification-required` | Safe, explainable marker/thread mismatch or human unresolve | Bugbot cannot yet confirm whether the finding is current | not clean | open, reopened, fixed, obsolete, dismissed |
| `unknown` | Missing identity, permission, malformed owned state, or ambiguous mapping | State cannot be trusted | failure | any verified state after recovery |

`open`, `reopened`, and `verification-required` count as unresolved for product
readiness. `unknown` is a system failure and fails the review regardless of
`bugbot-fail-on-unresolved`.

### 6.3 Transition matrix

| Previous evidence | Current analysis/provider event | Planned transition | Mutation order |
|---|---|---|---|
| No record | Active finding | `open` | create review/comment, then re-read |
| Open | Same active identity/fingerprint | remain `open` | update body only when semantic content changed |
| Open | Valid resolution claim `fixed` | `fixed` | update marker/body, resolve thread, re-read |
| Open | Valid resolution claim `obsolete` | `obsolete` | update marker/body, resolve thread, re-read |
| Open marker + human-resolved thread | Provider state | `dismissed` | persist dismissed marker, keep thread resolved |
| Fixed/obsolete | Active finding | `reopened` | update marker/body, unresolve thread, re-read |
| Dismissed with no verified native reopening | Model reports same finding | remain dismissed | suppress model reopening; no mutation |
| Resolved marker + open thread | Next supported review | `verification-required` | include in analysis; do not silently re-resolve |
| Open marker + bot-resolved thread | Retry after partial reopen | repair toward open | unresolve thread, re-read |
| Open marker + human-resolved thread | Human action | dismissed | persist dismissal on next reconciliation |
| Previously non-clean durable finding absent from final snapshot | Provider omission, deletion, or inconsistent pagination | unknown | preserve identity in projection; publish one bounded diagnostic; recheck |
| Any | Head changed before phase | superseded | stop phase; no current projection update |
| Any | Head changes while final surfaces are being read | superseded | discard the incoherent snapshot; perform no presentation write |
| Same finding is clean in one destination and non-clean in the other | Duplicated or partially synchronized durable evidence | most conservative observed state | retain both destination identities; publish the non-clean projection |
| Any | Malformed/ambiguous trusted state | unknown | no destructive mutation; publish diagnostic |

### 6.4 Happy path: the PR #358 scenario

1. The run loads the open finding and its parent review identity.
2. The agent returns no current findings and explicitly returns that finding id
   as fixed.
3. The policy accepts the claim because the finding exists and no active id,
   local fingerprint, or semantic fingerprint conflicts.
4. The application verifies the head SHA.
5. It updates the finding body and marker to `fixed`, including a visible link
   to the verifying commit.
6. It resolves the native thread.
7. It re-reads the comment, parent review, thread, resolver, and PR head.
8. The final projection contains `fixed=1`, `open=0`, and `verifiedHead=e6089b9d`.
9. The origin review's current-state block becomes “all findings from this
   review are resolved”; its original snapshot remains below.
10. The one PR status card becomes “no active findings; no action required.”
11. Labels, Result, Job Summary, Check, and telemetry consume those same counts.

### 6.5 Duplicate, stale, and out-of-order behavior

#### PR identity isolation — issue #687

The former head-branch key collided for simultaneous PRs to different bases.
PR number is now the fixed, non-configurable owner within each PR lane; check
names, permissions, event filters and application head/base guards stay in force.
No new domain service, persisted state or user setting is needed: workflow
adapters declare the identity and the executable workflow contract enforces it.

| Illustrative events | Native groups | Visible effect |
|---|---|---|
| PR 21 and PR 22, both from master | Separate analysis and observer groups per PR | Each PR retains its own checks |
| Two revisions of PR 21 | Same PR/lane group | Only its superseded run may be canceled |
| PR 21 analysis and PR 21 review event | Distinct lane suffixes | Observation cannot cancel analysis |

Text equivalent: one branch may own multiple PRs; each PR owns independent
analysis and review-state lanes. A later revision replaces only work within the
same PR and lane. Existing pending, complete, failed and superseded check copy
and fixed check names remain the user UI; this change adds no comment surface.
On rollout an old branch-key run can overlap a new PR-key run, so freshness and
idempotency guards remain required. Canceled old runs never certify readiness;
inspect the exact current-head result or rerun only the affected PR workflow.
Existing consumers update both workflow keys together through reviewed PRs.
Rollback restores the old templates but does not undo findings or reviews.

The additional numeric budget is **6 distinct contract cases**: two behavioral
replays (shipped/setup) exercise shared-head separation, stable PR identity and
lane separation; four mutants (two workflows × two directories) reject the old
branch key. All cases execute locally without models, timers or provider calls.
Existing coverage and freshness/security budgets remain unchanged. Acceptance
requires all six cases, workflow validation, specification validation and docs
checks, plus independent current-head review with no pending findings.


- A duplicate run for the same head and same provider state produces the same
  projection digest. Bodies that already contain that digest MUST NOT be
  updated again.
- A run whose analyzed head is no longer the PR head MUST return superseded and
  MUST NOT mutate findings or current-state projections.
- Shipped Commit, Pull Request analysis, and Pull Request review-state workflows
  MUST use distinct owner-scoped concurrency groups. Commit uses its repository
  and branch; both PR workflows use their repository and PR number, so two PRs
  sharing one head branch MUST NOT cancel each other. Pull Request code/lifecycle
  and review-state events MUST use separate lane suffixes and dedicated workflow
  files with fixed job names. Each uses cancel-in-progress semantics only
  for its own replaceable revisions, so review-state observation cannot cancel
  code analysis. On push, a read-only exact-head preflight MUST validate
  any open same-repository PR before Bugbot loads review context or invokes the
  agent; a validated match yields to the PR code-change event. The decision MUST
  NOT read PR identity from the push payload. The shipped PR workflow MUST NOT
  subscribe to metadata-only `pull_request: edited`, so description/title
  mutations cannot trigger or preempt review. Application freshness checks
  remain mandatory because API consumers and comment-triggered flows are not
  fully serialized by workflow YAML.
- If cancellation happens after a durable mutation, the next run discovers the
  marker/thread mismatch and converges. The status card still names the last
  completely verified head, so it never turns a canceled attempt into success.
- Two same-head API callers may race. Mutations MUST be naturally idempotent;
  status-card duplicate detection chooses the oldest trusted marker as
  canonical and converts any trusted duplicate to a bounded redirect instead
  of deleting audit history.

### 6.6 Manual thread actions

- A person resolving an open Bugbot thread gets immediate native GitHub visual
  feedback. Because GitHub Actions cannot subscribe to the thread webhook, the
  aggregate card converges on the next push, PR review event, reopened event, or
  explicit `/copilot recheck`.
- On that reconciliation, a non-bot `resolvedBy` persists `dismissed` in the
  marker. A later model response cannot silently reopen it.
- A person unresolving a fixed, obsolete, or dismissed Bugbot thread makes the
  next state `verification-required`. The next analysis decides whether it is
  active again; the old resolved classification is not blindly restored.
- The documentation MUST state this bounded eventual-consistency behavior next
  to the native resolve/unresolve instructions.


#### Withdrawn dismissals — issue #700 (2026-10-26)

Observed defect: an authenticated bot marker with reason 'dismissed' and a
fresh open native thread was correctly retained as 'verification-required',
but analysis suppressed both its active reports and explicit resolution
claims. Resolution publication also left an already-resolved marker's old
reason unchanged. The regression reproduces the consumer incident in
[issue #700](https://github.com/vypdev/copilot/issues/700) without provider
credentials or a live consumer mutation.

The repaired contract is:

- **R700-1:** a trusted, resolved PR dismissal is withdrawn only when its
  observed native thread is open and the context explicitly requires
  verification. A missing thread fact is not withdrawal. An independent
  issue-comment dismissal stays protected.
- **R700-2:** only a retained finding included in the prompt may receive an
  explicit, validated 'fixed' or 'obsolete' adjudication. An active report
  with the same durable identity wins over a contradictory resolution claim.
  Omission never means fixed.
- **R700-3:** before refreshing a dismissed reason or publishing its active
  report, read the original native thread again. A renewed native dismissal
  is preserved. An unavailable, missing, or invalid fact fails closed through
  the existing sanitized mutation diagnostic and recovery path.
- **R700-4:** write the verified marker/reason before resolving the thread.
  Preserve the original comment, identity, review, finding text and earlier
  notes. A failed thread mutation leaves verification required; a fresh
  replay completes the pending transition without duplicate publication.
- **R700-5:** final projection uses fresh provider evidence. Guarded approval
  with 'allowHumanDismissed: false' accepts verified fixed/obsolete findings
  only after independent current-head check and complete-review requirements
  pass. Dismissed, active, unknown, omitted, and partially reviewed evidence
  retain their existing gates.

~~~text
Human reopens native dismissal -> verification required
  -> retained finding explicitly assessed on current head
  -> revalidate original thread immediately before mutation
     -> renewed dismissal: preserve it
     -> unavailable facts: keep non-clean state and show recovery
     -> still open:
        active -> refresh original finding/open marker -> reopened
        fixed/obsolete -> refresh reason -> resolve thread -> verified projection
~~~

Text equivalent: reopening permits fresh adjudication; it does not itself
resolve the finding or grant approval. The current provider state and an
explicit outcome must agree before the projection becomes clean.

| Observed outcome | Visible current state and next action |
|---|---|
| Reopened; analysis pending or omits this finding | 'Verification required' — inspect the exact thread and run '/copilot recheck' with the relevant evidence available |
| Explicitly verified fixed/obsolete; native mutation succeeds | Latest resolution note records the verified reason; canonical status and Review Check reflect the fresh native state |
| Agent still reports the defect | Original comment/thread is reused; 'Reopened' — fix the reported defect |
| Native dismissal renewed during analysis | 'Dismissed' — preserve the human decision; guarded policy still applies |
| Marker written; resolving thread fails | 'Verification required' — completed marker update retained; correct provider failure and recheck |
| Custom adapter cannot read current native facts | Existing mutation diagnostic; no reason refresh or active overwrite — implement the fresh-thread query and recheck |

There is no new user setting, schema migration, permission expansion, change
to trusted authors, or automatic approval exception. Existing credentials
already read native thread state. Provider reads and writes are not an atomic
GitHub transaction; the pre-write check protects decisions observed during
analysis, while the existing read-after-write projection and next supported
reconciliation handle later changes.

Architecture: the shared pure eligibility policy decides whether a dismissal
is protected. Analysis consumes that decision for both active findings and
resolution claims. Application publication revalidates through the semantic
thread-query port; composition binds the existing repository adapter. The
optional bound/unbound query is additive for custom adapters: old operations
remain compatible, but re-adjudication without fresh native evidence fails
closed. Domain/application dependency and public API validation remain
mandatory.

Additional test budget: **32 distinct new cases**, beyond the existing
baseline; changes to existing composition assertions are not counted.

| Area | New minimum | Evidence |
|---|---:|---|
| Pure eligibility and independent destination protection | 8 | 'bugbot_resolution_eligibility_policy.test.ts': native withdrawal, omitted claim, six incomplete/different fact rows, independent issue dismissal |
| Analysis -> mutation -> fresh projection and guarded approval | 24 | 'reopened_dismissal_reconciliation.test.ts': fixed/obsolete, active, omission, untouched/renewed dismissal, unavailable adapters/facts, partial writes/replay, stale claims, malformed/ambiguous/untrusted identity, missing checks and incomplete evidence |
| **Total** | **32** | Each parameter row represents distinct behavior; no composition assertion is counted again |

Acceptance maps R700-1/2 to the eligibility and analysis cases, R700-3 to
renewed-dismissal and unavailable-native-fact cases, R700-4 to ordered-write
and replay cases, and R700-5 to actual guarded-policy assertions. All modified
coverable lines must pass Codecov at 100% against the PR's current base;
repository coverage budgets and mandatory hooks remain unchanged.
Documentation is updated in 'docs/bugbot/detection.mdx',
'docs/bugbot/failure-scenarios.mdx', and 'docs/bugbot/programmatic-api.mdx'.
No live consumer repair, release, or publication is implied by these
deterministic upstream regressions.


### 6.7 PR lifecycle boundaries

- Draft review behavior remains controlled by `bugbot-review-drafts`.
- Closing or merging a PR stops new Bugbot review mutations. Existing cards and
  snapshots remain audit history and identify their last verified head.
- Reopening a PR performs a full review and recreates the current projection.
- Fork PRs remain excluded by shipped workflow trust guards. API consumers must
  supply equivalent authorization and writable-provider capability.
- Issue-only analysis retains separate issue comments and does not create a PR
  status card when no PR exists.

## 7. User-facing configuration

No new public configuration is recommended. Consistent status is a correctness
guarantee, not a preference.

| Existing input | Type | Recommended default | Effect in this specification | Persistence |
|---|---|---|---|---|
| `bugbot-fail-on-unresolved` | boolean | `false` | Open/reopened/verification-required states are neutral when false and failing when true; system/unknown/projection errors always fail | read per run |
| `bugbot-comment-limit` | integer | `20` | Bounds inline findings and active rows; it does not disable the single status card | read per run |
| `bugbot-dry-run` | boolean | `false` | When true, no review/status/check/label mutation occurs | read per run |
| `repository-locale`, `pull-requests-locale` | BCP-47 locale | repository `en-US`; PR override empty | Selects the effective PR locale. English and Spanish are bundled; any other valid locale uses one complete dynamic catalog or atomically falls back to English | read once per run before the first publication mutation |
| `bugbot-telemetry` | boolean | `true` | Controls content-free telemetry only, never user-visible consistency | read per run |

Invalid combinations and fixed rules:

- `dry-run=true` plus any requested mutation still results in no mutation.
- No input may disable status reconciliation while publication remains enabled.
- No input may trust arbitrary authors, marker prefixes, URLs, Markdown, or
  resolver identities.
- Review updates use fixed, non-configurable limits of 20 per batch, four
  concurrent writes per batch, and 100 attempted reviews per run. Body-size,
  retry, and sanitization limits are also fixed safety constants.

Recommended configuration remains the shipped defaults. A meaningful
alternative is `bugbot-fail-on-unresolved=true` for repositories that want the
same active-state projection to act as a required merge gate.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Layer/boundary | Owns | Must not own/import |
|---|---|---|
| Domain | Finding lifecycle states, drift classification, transition plan, state invariants, projection digest | GitHub DTOs, Octokit, Markdown, environment variables |
| Application use cases | Phase ordering, freshness gates, mutation recovery, read-after-write, final projection publication | REST/GraphQL calls, GitHub field names, presentation string decisions |
| Semantic ports | Read/write capabilities for finding records, review snapshots, thread facts, and one PR status card | Octokit request types or pagination shapes |
| Data/provider adapters | REST/GraphQL pagination, parent review identity, resolver mapping, update-review/status-comment operations, provider error translation | Finding lifecycle policy or UX wording |
| Infrastructure/composition | Concrete client wiring, token selection, workflow evidence integration | Duplicated orchestration or state decisions |
| Presentation policies | Localized view models and bounded Markdown for cards, review blocks, Result, Summary, and Check | Provider mutation calls |
| Entrypoints/workflows | Event adaptation, trust guard, branch concurrency, permissions | Finding reconciliation logic |

```mermaid
flowchart LR
    E[Action/API entrypoint] --> U[Detect workflow]
    U --> T[Narrow reconciliation target]
    T --> S[Snapshot acquisition + double head guard]
    S --> P[Pure provider evidence projection]
    P --> D[Pure reconciliation plan]
    D --> V[Final review projection]
    V --> R[Bounded presentation synchronization]
    R --> C[Semantic command ports]
    G[Provider adapters] --> S
    G --> C
    V --> O[Result / labels / Summary / Check / telemetry]
```

Text equivalent: entrypoints invoke one application workflow; that workflow
uses pure domain policy and semantic ports; GitHub adapters implement the ports;
the final provider-backed projection feeds pure renderers and every output
surface.

### 8.2 Domain and pure policies

The implementation uses these pure modules:

- `review_state.ts`
  - defines the complete state vocabulary;
  - classifies marker/thread/resolver combinations;
  - decides whether a state is actionable or clean.
- Existing finding preparation and marker policies
  - accept existing records, normalized current findings, validated resolution
    claims, and the analyzed head;
  - keep mutation planning deterministic and provider-free.
- `review_projection.ts`
  - aggregates final records by PR and origin review;
  - computes counts, actionable flags, outcome, update digest, and bounded
    presentation inputs.
- `application/policies/bugbot_review_presentation_policy.ts`
  - renders the localized review status block and canonical PR status card;
  - never mutates provider state.

The existing identity and response-normalization policies remain responsible
for fingerprints and safe model output. They do not gain provider knowledge.

### 8.3 Application contracts and use cases

The orchestration is decomposed without creating a second pipeline:

- `runDetectPotentialProblemsWorkflow` is the only top-level sequence.
- Existing analysis/preparation policies keep the model call read-only and
  normalize its output locally.
- `publishFindings` applies active publication first with a head guard.
- `markFindingsResolved` applies marker-first resolution/dismissal and repairs
  interrupted marker/thread transitions.
- Route coordinators project immutable Bugbot fact contexts, while composition
  binds repository identity and credential once into semantic SCM/Git ports.
  No reconciliation collaborator imports the runtime aggregate or receives a
  credential contract.
- `loadBugbotReconciliationSnapshot` guards the head before and after concurrent
  reads and returns explicit per-surface completeness. A head change discards
  the snapshot before any presentation write.
- `projectBugbotProviderEvidence` parses trusted evidence independently per
  destination and folds states conservatively. A clean issue or PR destination
  cannot hide a non-clean sibling destination.
- `buildBugbotReconciliationPlan` is pure and owns malformed, missing durable,
  missing expected-publication, and overflow decisions.
- `synchronizeBugbotReviewPresentation` owns only bounded review-summary and
  canonical-card writes. It processes deterministic batches of at most 20
  reviews sequentially, with concurrency bounded to four within each batch
  and 100 attempted reviews per run. A failed batch stops later batches but
  not the canonical-card update; the report distinguishes failed attempts from
  the exact unattempted pending count.
- `reconcileBugbotReviewState` is the small orchestration shell joining those
  collaborators; it performs no direct provider read or write.
- The workflow produces the final `Result` and telemetry only from that report.
- Generic result publication receives an explicit mode from the application
  context. Metadata-only PR edits remain Job-Summary-only, while Bugbot-owned
  results keep their stable status/review surfaces; neither creates an
  independent “Automatic Actions” conversation comment.
- A shared pure telemetry-projection policy validates the minimal review outcome
  used by Job Summary and native evidence. Its set projection distinguishes
  absent, invalid, and valid evidence after checking owned-snapshot cardinality
  before validation, so malformed siblings cannot disappear.
- A shared pure finding-state projection validates and aggregates the complete
  canonical seven-state Result shape. Outcomes that evaluate findings
  (`completed`, `no-findings`, `partial`, and `dry-run`) require that evidence;
  omission is invalid, not an empty aggregate. Action exit, lifecycle state,
  status command, Job Summary, and native evidence consume only this
  projection; none keeps a private compatibility parser.
- The native evidence policy returns no `Copilot / Review` for a PR result set
  without that telemetry. It maps `partial`, `skipped`, and `superseded` to
  neutral, while failures/unknown state and configured actionable findings keep
  their existing fail-closed rules.

Inputs and outputs MUST be immutable, credential-free, and provider-neutral. Errors MUST retain
phase, operation, target identity, retryability, and whether a durable mutation
already succeeded, without including secret tokens or raw model/provider text.

### 8.4 Semantic ports

Extend narrowly instead of turning the existing gateway into an Octokit mirror:

- Review comments expose opaque `identity`, `parentReviewIdentity`, safe URL,
  author login, body, path, and line.
- Thread queries return `{ resolved, resolvedByLogin }` per comment identity.
- Review snapshot queries return opaque review identity, author, original commit
  SHA, body, and URL.
- Review commands can create a snapshot and update one bot-owned review body.
- PR status commands can list, create, and update one marker-owned conversation
  comment; identity/URL are returned only where an immediate consumer needs
  them.
- Head queries remain the freshness authority.
- A required navigation port returns trusted absolute HTTPS PR, commit, and
  optional run URLs. Application code does not construct provider URLs.

The generic `BugbotScmGateway` public API is already bound to one repository and
credential and exposes the same token-free semantic capabilities. The public
gateway is the single source of repository identity; the review request
contains no credential or duplicate repository and is projected directly into
Bugbot fact contexts without constructing `Execution`. Non-GitHub providers may render
equivalent current-state and snapshot surfaces without importing GitHub
terminology.

### 8.5 GitHub adapters

Provider work belongs under `src/data/repository/pull_request/` and the existing
GitHub protocol boundary:

1. map REST `pull_request_review_id` into an opaque parent review identity;
2. page reviews and review comments completely;
3. query thread `resolvedBy.login` together with `isResolved`;
4. use `pulls.updateReview` for bot-owned submitted review summaries;
5. use issue-comment endpoints for the single PR status card;
6. return create/update identities and URLs rather than `void` where the
   application needs navigation or idempotency evidence; and
7. map 401/403, 404, 409, 422, abuse/secondary-rate-limit, malformed response,
   and unavailable identity into typed application errors.
8. build navigation from `GITHUB_SERVER_URL` (including GitHub Enterprise),
   add the run only when repository/run environment facts match, and discard
   provider-returned links outside the same HTTPS repository.

No adapter may decide that a mismatch is a dismissal or that a PR is clean.

### 8.6 Presentation contract

Add pure Bugbot presentation policies, following the existing deployment
presentation pattern:

- one view model generated from the final projection;
- one typed catalog resolved for the effective PR locale and reused by every
  review/status/finding surface in the operation; English and Spanish are
  bundled, while any other valid BCP-47 locale resolves dynamically with every
  target-locale cardinal plural category or falls back atomically to English;
- deterministic review status block, status card, partial/failure details, and
  compact Job/Check summaries;
- surface-specific watermarks: mutable finding comments say “last reconciled,”
  historical reviews say “snapshot for commit,” and neither uses the false
  generic promise “will update automatically”;
- stable bounded markers for the review status block and PR status card; and
- semantic assertions on headings, action text, state counts, links, and marker
  uniqueness.

### 8.7 State, concurrency, and idempotency

- GitHub comments/threads remain the durable state; no database or repository
  variable is introduced.
- Final snapshot acquisition uses a head guard before and after its concurrent
  surface reads. If the head changes, no data from that acquisition is
  projected or published.
- The status card marker contains schema version, PR number, verified head SHA,
  and projection digest. It contains no model text or secret.
- Review bodies use start/end markers around only the mutable status block. The
  original snapshot below is preserved.
- A body update is skipped when its digest is unchanged.
- Existing bot-owned review bodies are adoptable only when ownership is proven
  by current bot author plus trusted child finding markers or trusted
  review-level finding markers.
- Shipped PR analysis, PR review-state, and commit workflows use distinct
  normalized repository/branch concurrency keys. Code/lifecycle and review-state
  events cancel obsolete work only in their respective lanes; metadata-only
  `pull_request: edited` is not subscribed. The
  application still performs remote head checks.
- The Review Check is single-purpose evidence. Metadata-only PR lifecycle runs
  publish no same-name Check and therefore cannot supersede the latest analyzed
  head in GitHub's latest-by-name rollup. Their native workflow check and Job
  Summary remain independently visible.
- Review-summary updates are deterministic and bounded to five sequential
  20-review batches per run. For example, 42 stale summaries complete as
  `20 -> 20 -> 2` before the one canonical status card and Check are written.
  If more than 100 remain, or a batch fails, the status card and Check report
  the exact unattempted pending count; successful writes remain durable and
  later runs continue idempotently from provider state. A pending-limit result
  is a workflow presentation state, never mislabeled provider unavailability.
- Provider retries honor `Retry-After`, use bounded attempts with jitter supplied
  through an injected delay port, and never use real waits in tests.

### 8.8 Executable architecture constraints

1. Extend `bugbot_port_boundaries.test.ts` to prevent application/domain imports
   of Octokit, `@actions/github`, REST field names, or concrete repositories.
2. Add a source dependency test ensuring renderers import only domain/application
   contracts and cannot invoke mutation ports.
3. Add a contract test proving one top-level reconciliation workflow owns phase
   ordering; entrypoints may not duplicate it.
4. Parse workflow YAML to verify the identical branch key, unconditional
   cancellation for Commit, conditional non-preemption for PR metadata edits,
   bot-event guards, expected triggers, and necessary permissions.
5. Keep API declaration generation and package smoke tests authoritative for the
   public `BugbotScmGateway` change.
6. Pure evidence-policy tests must reject metadata-only Review publication and
   enumerate complete, partial, skipped, superseded, failure, and configured
   actionable conclusions without provider I/O.
7. Coverage validation must keep both shared result-projection policies at 100%
   statements, branches, functions, and lines, including malformed siblings,
   unknown keys, invalid numeric bounds, and aggregate overflow.

## 9. UI/UX and content contract

### 9.1 Information hierarchy

Every current-state surface answers, in order:

1. current verified or unverified state;
2. what completed;
3. what happens next;
4. one required action or “No action required”;
5. impact of any partial state;
6. links to findings, commit, Check, and run; and
7. collapsed technical evidence.

Emoji supplements text and never carries state alone.

### 9.2 One canonical PR status card

The card is created once and updated in place. Example completed state:

```markdown
<!-- copilot-bugbot-status schema="1" pr="358" verified_head="e6089b9d..." digest="..." -->
## 🤖 Bugbot status

> **Current status:** No active findings on `e6089b9`.
>
> **Action required:** No action required.

### Current state

| State | Count |
| --- | ---: |
| Open or reopened | 0 |
| Fixed | 1 |
| Obsolete | 0 |
| Dismissed | 0 |

### Changed in this review

- [x] Merge-queue mode is accepted without workflow support validation — fixed

[Verified commit](...) · [Copilot / Review](...) · [Workflow run](...)

<details>
<summary>Technical details</summary>

Projection: complete · Analyzed head: e6089b9d... · Reconciliation: fixed=1

</details>
```

Action-required state:

```markdown
## 🤖 Bugbot status

> **Current status:** 2 findings require attention on `abc1234`.
>
> **Action required:** Review the linked threads or comment `/copilot fix all`.

- [ ] High — Token authorization can be bypassed — [Open thread](...)
- [ ] Medium — Retry can publish twice — [Open thread](...)

[Review findings](...) · [Copilot / Review](...) · [Workflow run](...)
```

### 9.3 Historical review with current status block

```markdown
<!-- copilot-bugbot-review schema="1" analyzed_head="df972490..." -->
<!-- copilot-bugbot-review-status:start digest="..." -->
> **Current status:** All findings originating in this review are resolved.
> Last reconciled on `e6089b9`. [See aggregate Bugbot status](...).
<!-- copilot-bugbot-review-status:end -->

## 🤖 Bugbot review snapshot

Bugbot reported **1** potential problem when commit `df972490` was analyzed.
This section is historical; use the status block above for the current state.

### Findings reported in this snapshot

- **medium**: Merge-queue mode is accepted without workflow support validation
  — `src/actions/github_action_execution.ts:81`
```

The words “active” and “current” MUST NOT appear in the immutable snapshot
sentence. Existing owned reviews are normalized to this form when encountered.

### 9.4 Pending/no-action state

While analysis is running, the native workflow check and `state:ai-processing`
label own pending status. The durable card remains explicitly “last verified”:

```markdown
> **Last verified state:** 1 active finding on `010a17e`.
> A newer revision `e6089b9` is being reviewed in [this workflow run](...).
> **Action required:** None while the review is running.
```

The card MAY show this pending note only when an idempotent event can update it;
it MUST still remain truthful if the runner is canceled. The implementation
must not create a custom required Check that can remain permanently in progress
after hard cancellation.

### 9.5 Failure before finding mutations

```markdown
## 🤖 Bugbot status

> **Current status:** Bugbot could not verify `e6089b9`.
>
> **Action required:** Fix the reported analysis problem and run `/copilot recheck`.

No finding was automatically resolved. The last complete review was `010a17e`
and reported 1 active finding.

[Failed Check](...) · [Workflow diagnostics](...)
```

### 9.6 Partial success

```markdown
## 🤖 Bugbot status

> **Current status:** Finding state was updated, but GitHub presentation is only partially synchronized.
>
> **Action required:** Run `/copilot recheck`; code changes are not required.

- Completed: 1 finding marked fixed and its thread resolved.
- Pending: 1 historical review status block could not be updated.
- Impact: the Check is failing to prevent a misleading merge decision.
- Retained state: the finding resolution will be reused on retry.

[Resolved thread](...) · [Failed operation](...)
```

Bounded context coverage uses a different, equally explicit action: it MUST say
that the review is incomplete, point to the named sources under **Incomplete
coverage**, require manual inspection of omitted items, and permit a rerun only
after the relevant scope is reduced or provider access is restored. Fixed
safety limits are not presented as user-configurable, and an unchanged
`/copilot recheck` is never offered as if it could recover omitted evidence.

### 9.7 Superseded and canceled runs

- A superseded run's own Job Summary/Check says that a newer head owns the
  result and links that head. It does not update the current card.
- A canceled run relies on GitHub's native canceled workflow state. The card
  continues to show its last verified head and cannot claim that the canceled
  revision was reviewed.

### 9.8 Accessibility, localization, and responsive behavior

- Use the effective `pull-requests-locale`, inherited from
  `repository-locale` (`en-US` by default). English and Spanish resolve from
  reviewed bundled catalogs; another valid BCP-47 locale resolves one complete
  dynamic catalog or falls back atomically to `en-US`.
- Reuse that catalog across the mutable status, historical snapshot, inline
  findings, review-level findings, overflow, and resolution notes. Skipped,
  superseded, and dry-run paths do not pay for presentation resolution.
- Status words accompany every emoji and checkbox.
- Tables contain no essential action that is absent from surrounding prose.
- Active finding lists remain readable without horizontal scrolling; technical
  identifiers live in collapsed details.
- Link labels describe destinations; raw URLs are not presented.
- Rendered Markdown is reviewed in narrow and desktop widths and in light/dark
  themes.
- Finding titles, paths, actor names, provider errors, commands, and links are
  bounded and sanitized. Untrusted text cannot mention users, inject headings,
  close markers, add HTML, or alter product commands.

### 9.9 Read-only status command

The status command consumes the same projection and never a reduced legacy
shape:

```markdown
## Copilot status
- **Lifecycle:** blocked
- **Bugbot findings:** 1 open, 2 reopened, 3 verification required, 0 unknown, 4 resolved
```

If owned evidence is malformed, the last line is instead:

```markdown
- **Bugbot findings:** invalid evidence; inspect the workflow result.
```

Text equivalent: every non-clean category is visible. Invalid evidence has no
numeric fallback and instructs the operator to inspect the producing run.

### 9.10 Noise and notification budget

- At most one Bugbot status conversation comment exists per PR.
- A normal later run creates zero generic comments and edits only changed
  surfaces.
- A run creates at most one submitted review for genuinely new findings.
- Inline comments remain bounded by `bugbot-comment-limit`.
- One partial-state update replaces the existing card; it does not add an error
  comment per failed mutation.

## 10. Failure, recovery, and cleanup

| Failure/partial state | User impact | Retained facts | Automatic behavior | Required action | Cleanup |
|---|---|---|---|---|---|
| Agent returns no/invalid analysis | Current head unverified | Previous markers and last verified card | No finding mutation; failure projection if writable | Fix agent/config, `/copilot recheck` | None |
| Head changes before active publication | Old result superseded | Existing state unchanged | Stop | None; newer run owns state | None |
| New/active finding publication fails | New state incomplete | Previous findings unchanged | Do not resolve unrelated findings | Retry run | Idempotent body dedupe |
| Marker update fails before thread resolve | Finding remains open | Native thread unchanged | Continue independent items; final projection partial | `/copilot recheck` | Retry marker first |
| Thread resolve fails after marker update | Body says fixed; thread open | Resolution reason retained | Classify verification-required, retry safely | `/copilot recheck` if not automatic | Resolve thread after fresh read |
| Marker update fails before thread unresolve | Finding remains resolved | Native thread unchanged | No false reopened claim | Retry | Retry marker first |
| Thread unresolve fails after marker update | Body says open; bot-resolved thread remains closed | Intended open state retained | Recognize bot-owned drift and retry | `/copilot recheck` | Unresolve thread |
| Human resolves open thread | Summary/card may await next event | Native dismissal is immediate | Persist dismissed next supported run | None, or `/copilot recheck` for immediate aggregate refresh | No deletion |
| Human unresolves resolved thread | Aggregate awaits verification | Native thread is open | Mark verification-required next run | `/copilot recheck` | Agent verifies |
| Review status block update fails | Old review looks stale | Finding/thread and final projection retained | Continue status-card/check publication | `/copilot recheck` | Idempotent block replacement |
| Status card update fails | Primary PR view stale/missing | Findings and review blocks retained | Check and Job Summary fail as partial | Correct permission/rate limit, rerun | Upsert same marker |
| Check publication unconfirmed | PR comments may be correct | Required result, final projection and completed effects retained | Closed localized diagnostic in log and Summary appendix; no automatic retry | Inspect exact head and named safe cause/credential route | Check whether the native write already exists before replay |
| Secondary rate limit | Some presentation updates pending | Completed provider writes retained | Honor `Retry-After`, bounded retry, then partial | Rerun after advised time | Continue from digest mismatch |
| Duplicate status cards | Confusing duplicate current views | All comments retained | Select oldest trusted canonical; rewrite extras as redirects | None unless ownership ambiguous | Never delete automatically |
| Token identity changed | Old bot content cannot be trusted/mutated | Historical GitHub record retained | Create new current card under new identity; report orphaned projections | Operator reviews migration | No implicit cross-author adoption |
| PR closes/merges mid-run | No current open target | Completed earlier writes retained | Stop and report superseded/closed | None | Preserve audit history |

Errors follow `impact -> cause -> action -> retained state`. A partial failure
never says “Bugbot failed to resolve” if the marker and thread already prove
that resolution completed.

## 11. Security, permissions, and privacy

1. Review and status mutations require Pull requests/issues write permission on
   the configured PAT; Check publication keeps using the isolated evidence
   token with Checks write permission.
2. The authenticated token identity is read from GitHub and compared
   case-insensitively with content authors. Repository text cannot nominate a
   trusted bot author.
3. Review adoption requires both trusted authorship and trusted finding
   linkage. A heading such as `Bugbot review` alone is never sufficient.
4. Model output cannot supply comment ids, review ids, URLs, authors, resolver
   identities, projection digests, or provider mutation instructions.
5. Provider identifiers remain opaque application strings and are validated in
   adapters before numeric/GraphQL conversion.
6. Markdown and HTML marker boundaries are generated locally. Untrusted content
   is normalized, redacted, length-bounded, and prevented from emitting mentions
   or marker terminators.
7. Logs and telemetry contain ids, counts, states, durations, and error
   categories only. They never contain tokens, raw diffs, prompts, comment
   bodies, or model responses.
8. Fork and untrusted-code workflows retain existing secret isolation. This
   design does not authorize running privileged mutation code from a fork.

## 12. Observability and operational UX

### 12.1 Shared correlation

Every run uses `owner:repo:pr:headSha` as its review correlation identity. Logs,
Result payload, Job Summary, Check output, and telemetry include the same
analyzed and verified head SHAs.

### 12.2 Required aggregate facts

The final projection exposes:

- state counts and actionable count;
- changed-this-run counts by transition;
- analyzed head and last verified head;
- new review identity/URL when created;
- status-card operation: `created`, `updated`, `unchanged`, or `failed`;
- review status blocks: updated, unchanged, pending, failed;
- state-drift repairs and manual dismissals;
- publication outcome: `complete`, `partial`, `failed`, `superseded`, or
  `dry-run`; and
- retryable/non-retryable error categories.

### 12.3 Conclusion policy

- Complete clean review: Check `success`.
- Complete review with actionable findings: `neutral` by default, `failure` when
  `bugbot-fail-on-unresolved=true`.
- `verification-required`: same actionable policy, clearly labeled.
- Analysis failure, unknown state, or incomplete required presentation:
  `failure` regardless of the unresolved policy.
- If a fixed presentation budget leaves review blocks pending, the Check fails
  with the exact remainder while the Action uses
  `workflow.presentation-pending` with a validated, numeric recovery descriptor
  that renders the exact remainder and Bugbot recheck guidance in both
  supported locales; the canonical card retains the literal `/copilot recheck`
  command. It does not claim a provider outage; a real provider write failure
  retains its provider diagnostic.
- Superseded: successful non-current result with no mutation.
- Dry-run: mutation-free result reported only on its invocation surface.

### 12.4 Rate limits and retry

- Reads remain paginated and bounded by current previous-finding limits.
- Body updates are skipped by digest when unchanged.
- Review status updates use sequential 20-item batches with four-way bounded
  concurrency. A failed batch, including an exhausted secondary-rate-limit
  retry, stops later batches and reports both failures and unattempted work.
- `Retry-After` is presented as an approximate next safe retry time.
- No polling loop or runner sleep is added to the normal review lifecycle.

## 13. Compatibility, migration, rollout, and rollback

### 13.1 Existing open PRs

On the next supported Bugbot reconciliation:

1. trusted existing child comments supply parent review identities;
2. trusted review-level finding markers cover unanchored findings;
3. the renderer prepends/replaces one bounded review status block;
4. the original review content is preserved under a historical snapshot
   heading;
5. the one aggregate status card is created or updated; and
6. subsequent runs use exactly the same path and digest rules.

PR #358 is the required real-shape fixture: after replay, the origin review says
all findings are resolved, the inline thread remains fixed/resolved, the status
card says no action is required, and every count is one fixed/zero active.

### 13.2 No legacy mode

- There is no old/new behavior switch.
- There is no fallback that leaves mutable review language without the status
  block.
- Existing marker identity remains the live domain contract; it is not a
  second compatibility pipeline.
- Adoption is based on current ownership and finding relationships, not a list
  of historical versions.
- Unprovable ownership is surfaced and left untouched rather than supported by
  a permissive legacy parser.

### 13.3 Rollout

1. Land pure contracts, provider fakes, and render fixtures behind no runtime
   behavior change.
2. Enable final projection and status-card creation in the repository's own PR
   workflow.
3. Replay PR #358-shaped fixtures and a controlled live PR through open,
   resolved, dismissed, reopened, partial, and retry states.
4. Update shipped setup workflows and release the new Action version only after
   live evidence passes.

No feature flag is retained after rollout. The repository has negligible
external adoption, so a clean contract cut is preferred over carrying parallel
behavior.

### 13.4 Rollback

Rolling back code stops future projection updates but does not delete comments,
reviews, or markers. The new status card remains a last-verified snapshot and
must state its verified head. A rollback release note instructs operators to use
the Check/threads as the authoritative fallback until forward-fixed.

## 14. Testing strategy and numeric budget

The minimum is derived from the state matrix, multi-mutation failure points,
provider mappings, two locales, and rollout behavior. Cases may not be double
counted across rows.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Domain lifecycle, transition planning, and projection | 32 | every state, resolver precedence, fixed/obsolete/dismissed/reopened, partial-coverage blocking, per-destination projection, conservative cross-destination fold, canonical result shape, required-outcome absence, telemetry set validity, invalid numeric bounds, overflow, aggregate counts, deterministic digests |
| Application ordering, idempotency, replay, cancellation, and races | 38 | active-before-resolution, mutation head guards, double snapshot head guard, read-after-write, per-surface completeness, missing durable evidence, resolved omission, duplicate same-head, newer-head supersession, partial mutations, retry convergence, PR close/reopen, metadata-during-review ordering, 42-review multi-batch completion, 101-review cap, failed-batch stop and replay |
| Adapters and provider error mapping | 18 | pagination, parent review id/URL, resolver identity, create/update review, status-card upsert, 401/403/404/409/422, malformed response, rate limit |
| Workflow, composition, public API, and schema contracts | 15 | shared concurrency key, conditional metadata non-preemption in active/setup copies, malformed-sibling telemetry cardinality, negative unconditional-cancel fixture, bot guard, permissions, trigger contract, strict finding/resolution schema, presentation-pending error code and validated count recovery, composition wiring, API declarations, package exports |
| UI/UX, localization, accessibility, links, and sanitization | 23 | pending, active, clean, failed, partial, skipped, superseded, metadata-only Check/generic-comment omission, missing/invalid summary and status output, every non-clean count, historical snapshot, en/es/fallback, narrow content, markers, mentions, unsafe Markdown |
| Integration, security, greenfield cutover, and live-shaped replay | 14 | PR #358 replay, new PR lifecycle, multiple reviews, overflow/unanchored, manual resolve/unresolve, identity rotation, duplicate card repair, dry-run/fork trust, missing-state completion fail-closed, latest-by-name PR #363 replay |
| **Total** | **140** | No double counting |

Coverage requirements:

- Existing repository thresholds remain: 90% lines/statements, 88% functions,
  and 82% branches globally.
- New pure lifecycle, transition, projection, and rendering policies require
  100% line/statement/function coverage and at least 95% branch coverage.
- Changed application use cases and adapters require at least 95%
  line/statement/function coverage and 90% branch coverage.
- Every provider mutation has success, already-applied, retryable failure,
  non-retryable failure, and malformed-response coverage where applicable.
- Fake clocks, delays, ids, heads, authors, and provider stores are
  deterministic. Tests use no live sleeps or services.
- Golden Markdown fixtures are paired with semantic assertions; snapshots alone
  are insufficient.
- The in-memory lifecycle E2E fake models reviews, parent-child identities,
  resolver identity, partial writes, and status comments rather than returning
  `void` for every mutation.
- A controlled GitHub test repository supplies manual evidence for review-body
  updates, resolver mapping, bot-event loop prevention, mobile/desktop,
  light/dark, and both locales.

Required commands:

```bash
pnpm test
pnpm run test:coverage
pnpm run typecheck
pnpm run lint
pnpm run validate:documentation
pnpm run validate:workflows
pnpm run build
pnpm run validate:build
pnpm run validate:npm-package
pnpm run smoke:npm-package
graphify update .
```

Local implementation evidence on 2026-09-11:

- 377 suites and 2,893 tests pass under coverage;
- global coverage is 93.12% statements, 84.43% branches, 94.22% functions,
  and 94.68% lines;
- `review_state.ts` and `review_projection.ts` are 100% covered;
- the finding domain contract, ownership/provider-projection policies,
  reconciliation planning, coherent snapshot loader, orchestration shell, and
  bounded presentation synchronizer are each 100% covered across statements,
  branches, functions, and lines;
- the presentation policy is 100% line/function and 96.72% branch covered;
- the GitHub navigation adapter is 100% line/function and 96.15% branch
  covered.

The build, npm-package validation, and typed consumer smoke test pass.
`validate:build` also passes against an isolated Git index containing the
intended generated artifacts. Against the normal worktree it intentionally
reports any generated bundle diff until that diff is committed; the rebuilt
`build/` artifacts are present and must be included in the implementation
commit.

PR #363 concurrency-correction evidence on 2026-09-13: 407 suites and 3,364
tests pass; global coverage is 95.11% statements, 88.50% branches, 95.53%
functions, and 96.45% lines. The workflow validator's 90 cases include active
and setup-copy negatives for unconditional PR-edit cancellation. All 24
workflow contracts, documentation, catalog, build/package, and Bugbot benchmark
gates pass locally. Controlled post-push ordering passed on head `70585d9e`:
review run `34756303262` completed before queued edit run `34756384500`, with
no cancellation. Bugbot
truthfully reported partial context coverage for the large 116-file PR; this is
the pre-existing bounded-context contract rather than a concurrency failure.

## 15. Documentation and discoverability

| Audience | Artifact/page | Required content | Validation/navigation |
|---|---|---|---|
| PR author | `docs/bugbot/detection.mdx` | Snapshot versus current state, status card, resolve/reopen flow, examples | Linked from Bugbot index and PR docs |
| Maintainer | `docs/bugbot/concepts.mdx` | State vocabulary, source of truth, merge-gate meaning | State table checked against domain fixture |
| Operator | `docs/bugbot/failure-scenarios.mdx` and troubleshooting | Partial mutations, stale card, permissions, rate limits, recheck recovery | Decision tree and exact messages |
| Setup owner | `docs/bugbot/configuration.mdx` and workflow setup | No new toggle, token permissions, concurrency, locale | Workflow/config contract tests |
| Contributor | `docs/bugbot/how-it-works.mdx` and architecture docs | Plan/apply/re-read/project sequence, ports, trust and state ownership | Architecture boundary test links |
| API consumer | API docs/declarations | Added semantic review/status capabilities and error model | Declaration and npm smoke tests |

Documentation MUST remove or qualify:

- “the review is the single source of truth”;
- “historical destinations stay in sync” without explaining projections;
- “This will update automatically on new commits” on historical reviews; and
- any implication that a manual native thread action immediately launches a
  GitHub Actions workflow.

Examples MUST show active, fixed, dismissed, reopened,
verification-required, failure, partial, and superseded states. The rendered
examples should reuse the same fixtures as presentation tests where practical.

## 16. Acceptance scenarios

1. Given a new finding on a current PR head, when analysis succeeds, then one
   review snapshot, one inline thread, one aggregate status card, and one
   coherent final projection are visible.
2. Given PR #358's original finding, when `e6089b9d` verifies it fixed, then the
   thread is resolved, the body names the verifying commit, the origin review
   says all its findings are resolved, and the status card/check report
   `fixed=1` and zero active.
3. Given a current finding with unchanged content, when the same head is
   replayed, then no review, comment, thread, or status body is redundantly
   mutated.
4. Given a finding whose line, file, or provider id changes but whose trusted
   fingerprint identity remains unique, then the same thread and origin review
   remain attached.
5. Given a fixed or obsolete finding that is valid again, when a fresh analysis
   reports it, then the marker changes before the thread is un-resolved and the
   state is `reopened` everywhere.
6. Given an open finding that a non-bot user resolves, when the next supported
   reconciliation runs, then it is persisted as dismissed and is not reopened
   by model output.
7. Given a human-unresolved fixed/dismissed thread, when reconciliation runs,
   then it becomes verification-required until analysis classifies it.
8. Given failure updating a marker, then the native thread is not changed and
   unrelated resolutions do not create a false clean state.
9. Given failure resolving a thread after the marker was updated, then the run
   reports partial success and a retry converges without losing the resolution
   reason.
10. Given failure unresolving a thread after an open marker update, then bot
    resolver identity prevents the state from being misclassified as a human
    dismissal.
11. Given one review-block failure after finding resolution, then the status
    card and Check state exactly what succeeded and `/copilot recheck` repairs
    only the stale projection.
12. Given status-card permission failure, then the Action/Check fail as partial,
    preserve completed finding mutations, and link the permission recovery.
13. Given 42 stale review summaries on one verified head, then sequential
    batches of 20, 20, and 2 update all 42 before the status card and Check;
    pending is zero and no repeat analysis is required for presentation repair.
    Given 101 stale summaries, at most 100 are attempted, one remains visibly
    pending, and the Check uses a presentation-pending workflow error rather
    than `provider.unavailable`. Given a failed batch, no later batch starts,
    successful writes remain durable, and a later run skips already-current
    review bodies.
14. Given two status cards from a race, then the oldest trusted marker becomes
    canonical and the other becomes a non-authoritative redirect without
    deletion.
15. Given a newer PR head before any mutation phase, then the old run becomes
    superseded and does not update current-state surfaces.
16. Given cancellation after one durable mutation, then the last verified card
    remains truthful and the next run repairs the discovered drift.
17. Given duplicate same-PR workflows, then PR-scoped workflow concurrency and
    application idempotency prevent duplicate reviews/comments.
18. Given a maintainer, external automation, or Copilot body update emits
    `pull_request: edited`, then the supplied PR workflow starts no run and the
    active `synchronize` review remains unaffected.
19. Given a response that omits a required nullable finding property or uses a
    removed resolution field, then strict native/local validation rejects the
    whole response and no finding lifecycle mutation runs.
20. Given malformed or ambiguous bot-owned state, then the projection is
    unknown, no unsafe mutation occurs, and the Check fails with recovery
    guidance.
21. Given an untrusted human comment imitating Bugbot markers, then it is neither
    adopted nor mutated and cannot affect counts.
22. Given a dry run, then the complete proposed projection is returned locally
    and no GitHub/configuration state changes.
23. Given a closed/merged PR, then no new review-state mutation occurs and
    historical evidence remains.
24. Given a reopened PR, then a full review reconstructs the current projection.
25. Given `es-ES`, every primary status/action string is Spanish; given any
    other valid BCP-47 locale, one schema-valid complete catalog is reused or
    the whole operation falls back to English; machine markers remain
    locale-neutral.
26. Given narrow/mobile rendering or no emoji/color perception, status and the
    required action remain unambiguous in text.
27. Given any active/reopened/verification-required state, then the Check
    conclusion follows `bugbot-fail-on-unresolved`; system/unknown/partial
    publication errors always fail, while bounded partial context is neutral.
28. Given review/status edits authored by the bot, then workflow actor guards
    prevent an automation loop.
29. Given the packaged npm API, a non-GitHub fake implements semantic ports
    without importing GitHub DTOs and receives the same final projection.
30. Given completed implementation, every documented example is validated
    against code fixtures and all repository/package gates pass.
31. Given a previously observed unresolved or verification-required durable
    finding that is absent from a successful final provider read, then it
    remains visible as `unknown`, its origin review cannot claim that all
    findings are resolved, one bounded diagnostic is published, and the Check
    fails. A previously observed fully resolved finding may remain absent.
32. Given that the same finding is clean in its linked issue but non-clean in
    the PR, or clean in the PR but non-clean in its linked issue, then both
    destinations retain their identities and the final state is the most
    conservative observed state; the PR cannot claim clean.
33. Given that the PR head changes between the two final snapshot guards, then
    every concurrently read surface is discarded, the run is superseded, and
    no review block or status card is created or updated from that snapshot.
34. Given a metadata-only PR result set with no Bugbot telemetry, then its Job
    Summary and workflow conclusion remain visible but neither a generic result
    comment nor `Copilot / Review` Check is created, preserving the analyzed
    same-head Check as latest by name without adding conversation noise.
35. Given complete, partial, skipped, superseded, or failed Bugbot telemetry,
    then the evidence policy emits respectively successful, neutral, neutral,
    neutral, or failed review evidence, subject to stricter finding-state policy.
36. Given one valid Bugbot telemetry snapshot plus any second owned malformed
    snapshot, then the complete set is rejected as ambiguous and no Review Check
    is emitted.
37. Given one or more complete canonical finding-state Results, then their
    counts are safely aggregated once and Action exit, lifecycle, status,
    Summary, and Check show the same non-clean decision.
38. Given a missing or extra state, a negative/fractional/non-finite/unsafe
    count, or aggregate overflow, then the Action and eligible Check fail,
    lifecycle blocks, Summary/status say `invalid`, and no surface reports clean.
39. Given valid `completed`, `no-findings`, `partial`, or `dry-run` telemetry but
    no canonical finding-state Result anywhere in the result set, then the
    shared projection is invalid. Eligible Review evidence fails, lifecycle
    blocks, Action completion fails outside dry-run mode, and Summary/status
    identify invalid evidence. Metadata-only, `skipped`, `superseded`, and
    `failed` result sets may omit counts because none can claim a clean review.
40. Given valid canonical zero counts beside malformed or duplicated owned
    telemetry, then the telemetry-set and finding-state projections are invalid.
    No Review Check is emitted; Action exit fails, lifecycle blocks, and
    Summary/status identify invalid evidence instead of reporting clean.
41. Given bounded context omission, then the canonical card names
    **Incomplete coverage**, requires manual inspection, and does not suggest
    changing fixed safety limits or rerunning unchanged evidence.
42. Given valid `partial` telemetry and canonical zero finding counts, then the
    lifecycle reconciliation replaces any stale `state:ready` label with
    `state:blocked` and retains exactly `state:awaiting-maintainer`; the neutral
    Review Check and incomplete status card cannot coexist with a ready claim.

## 17. Requirements traceability

| Requirement | Policy/use case/adapter/presentation | Test or evidence | Documentation |
|---|---|---|---|
| One coherent final state | review-state projection + top-level workflow | lifecycle E2E and PR #358 replay | Detection, Concepts |
| Historical/current separation | review projection renderer | golden/semantic UI cases | Detection, Examples |
| One stable PR status card | status-card use case and issue-comment adapter | upsert/race/duplicate cases | Detection |
| Safe resolution/reopen order | reconciliation plan/apply use case | every partial mutation boundary | How it works, Failure scenarios |
| Human dismissal precedence | lifecycle policy + resolver adapter | bot/human/unknown resolver matrix | Concepts, Detection |
| Freshness and concurrency | head guards + workflow contract | stale, duplicate, canceled, race cases | Workflow setup |
| Review ownership and metadata non-preemption | distinct push-branch/PR-number lane groups + exact-head push preflight + conditional PR cancellation | active/setup workflow parser, cross-group negative fixtures, ownership policy matrix, push-shaped detection integration, PR #363/#367 live evidence | Workflow setup, Configuration, How it works |
| Metadata/review publication ownership | result-publication mode + telemetry/evidence policies | metadata generic-comment negative, outcome matrix, completion integration, PR #363 latest-by-name/noise replay | Detection, Workflow setup, How it works, Troubleshooting |
| Canonical Result evidence | discriminated telemetry-set and finding-state projections + completion/lifecycle/status/summary/Check policies | complete aggregation, malformed/duplicate telemetry siblings, required-outcome absence, missing/extra key, numeric limits, overflow, cross-surface fail-closed cases | Detection, Observability, Comment commands, Failure scenarios |
| Coherent final snapshot | snapshot loader + explicit surface completeness | before/after head, head-change, missing-head, per-surface failure, shared issue/PR read cases | How it works, Failure scenarios |
| No false clean partial state | final read + publication report | provider failure matrix | Troubleshooting |
| Missing durable evidence | reconciliation policy + final projection | unresolved, verification-required, observed, and fully resolved omission cases | How it works, Failure scenarios |
| Cross-destination disagreement | provider evidence projection policy | clean-issue/non-clean-PR and clean-PR/non-clean-issue regressions | How it works, Failure scenarios |
| Bounded/noisy UX | renderer limits + digest policy | body/no-op/update-budget cases | Configuration |
| Localization/accessibility | presentation policy | en/es/fallback and semantic rendering | Examples |
| Trust/sanitization | marker/authorship policies | spoofing/Markdown/mention/URL cases | Security/operations |
| Public API cleanliness | semantic ports + composition | boundary/declaration/package tests | API docs, Architecture |
| No legacy mode | single adoption/projection path | existing/new review parity cases | Migration section |

## 18. Implementation sequence

### Phase 1 — Lock the contract before mutation

1. Add the complete domain state vocabulary and transition truth table.
2. Define provider-neutral records, final projection, publication report, and
   typed errors.
3. Add architecture boundary tests and failing acceptance fixtures.
4. Freeze the exact English/Spanish content fixtures and stable marker formats.

Exit gate: pure policies and contract tests compile; no production behavior has
changed.

### Phase 2 — Enrich provider reads

1. Add parent review identity and safe URL to review-comment mapping.
2. Add complete review snapshot pagination.
3. Add `resolvedByLogin` to thread state.
4. Add PR status-comment discovery by trusted marker and author.
5. Extend GitHub protocol fakes and typed error mapping.

Exit gate: adapter tests cover pagination, missing identities, authorship,
malformed responses, permissions, and rate limits.

### Phase 3 — Pure planning and final projection

1. Implement drift classification and transition planning.
2. Move aggregate state ownership out of ad-hoc Result formatting.
3. Implement origin-review grouping and projection digests.
4. Model unknown and verification-required as non-clean states.

Exit gate: 100% pure-policy line/function/statement and at least 95% branch
coverage.

### Phase 4 — Recoverable mutation orchestration

1. Replace publish-then-resolve helpers with the single plan/apply workflow.
2. Update marker/body before thread resolve/unresolve.
3. Persist human dismissals.
4. Add head guards before active publication, resolution, and final projection.
5. Re-read actual provider state after mutation.
6. Return partial results without rolling back completed operations.

Exit gate: every mutation boundary fails once and converges on retry in tests.

### Phase 5 — Product presentation

1. Add localized pure renderers.
2. Create/update the one PR status card.
3. Create historical snapshot wording for new reviews.
4. Normalize trusted existing reviews and update affected status blocks.
5. Feed Result, lifecycle labels, Job Summary, Check, and telemetry from the
   same final projection.
6. Replace the misleading generic review watermark with surface-specific copy.

Exit gate: active, clean, failure, partial, superseded, dismissed, and reopened
goldens pass in both locales.

### Phase 6 — Workflow and integration hardening

1. Add distinct branch concurrency to shipped PR/commit workflows and setup
   copies; cancel only superseded same-owner runs, queue PR metadata edits, and
   make PR synchronization the sole Bugbot owner once an open PR exists.
2. Reserve `Copilot / Review` for valid Bugbot telemetry and make incomplete
   review outcomes neutral; metadata-only completion keeps only workflow/summary
   evidence.
3. Validate exact owned-telemetry cardinality and replace all private Result
   finding-state readers with the canonical fail-closed projection.
4. Preserve bot-author guards for review/comment update events.
5. Validate permissions and workflow structure semantically.
6. Upgrade the in-memory E2E provider and public API gateway.
7. Regenerate build and declaration artifacts.

Exit gate: workflow, architecture, API, package, and build validators pass.

### Phase 7 — Documentation and controlled live evidence

1. Update every artifact in section 15 and navigation links.
2. Replay PR #358's state in deterministic tests.
3. Exercise a controlled live PR through open -> fixed -> dismissed -> reopened
   -> partial/retry.
4. Capture desktop/narrow and light/dark evidence in English and Spanish.
5. Confirm no duplicate notification/review loop occurs.

Exit gate: all acceptance scenarios and Definition of Done items have linked
evidence.

## 19. Definition of Done

- [x] Every normative requirement has an acceptance scenario and traceability.
- [x] The incident shape from PR #358 produces zero visible contradiction.
- [x] One final read-after-write projection feeds every current-state surface.
- [x] Historical review text and mutable current state are clearly separated.
- [x] Marker/thread mutation order and every partial failure converge on retry.
- [x] Human resolve/unresolve, bot repair, missing resolver, stale head,
      cancellation, duplicate events, and PR close/reopen are covered.
- [x] Architecture boundaries and workflow contracts are executable and pass.
- [x] The 134-case minimum and changed-module coverage requirements pass; the
      two shared result-projection policies are 100% covered in every metric.
- [x] Metadata-only PR runs cannot overwrite the latest Review Check, and the
      incomplete-outcome conclusion matrix is enforced by pure tests.
- [x] Metadata-only PR edits publish through the native workflow and Job
      Summary only; repeated edits do not append generic discussion comments.
- [x] Malformed sibling telemetry cannot hide behind a valid snapshot, and all
      current-state Result consumers fail closed through the same discriminated
      telemetry-set projection.
- [x] Finding-evaluating telemetry cannot claim zero findings by omitting the
      canonical state aggregate; metadata and non-clean terminal outcomes keep
      an explicit absence path.
- [x] No new correctness toggle, legacy mode, parallel pipeline, or database was
      introduced.
- [x] Status card, review block, thread body, labels, Job Summary, Check, and
      telemetry agree in every fixture.
- [ ] English, Spanish, arbitrary-locale atomic fallback, narrow/mobile,
      light/dark, non-color, links, headings, sanitization, and notification
      budget are reviewed. Catalog completeness, pluralization, scope selection,
      one-call reuse, and no-call terminal paths are automated; visual review
      remains open.
- [x] User, setup, operator, contributor, API, migration, and troubleshooting
      documentation is complete and discoverable.
- [x] Permissions, identity trust, fork isolation, secret redaction, abuse
      resistance, retries, and rate-limit behavior pass.
- [x] Generated bundles/declarations and all repository/package validation
      commands pass from a clean tree.
- [ ] Controlled live GitHub evidence confirms review update, status-card upsert,
      thread resolver mapping, loop prevention, partial recovery, and no duplicate
      surfaces.
- [ ] No readiness-blocking decision remains unresolved.

## 20. References and decisions

### 20.1 Primary sources

- [GitHub REST: update a pull-request review](https://docs.github.com/en/rest/pulls/reviews#update-a-review-for-a-pull-request)
- [GitHub REST: pull-request review comments](https://docs.github.com/en/rest/pulls/comments)
- [GitHub GraphQL pull requests and review threads](https://docs.github.com/en/graphql/reference/pulls)
- [GitHub Checks API](https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-checks)
- [GitHub Actions pull-request review events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_review)
- [GitHub webhook review-thread event](https://docs.github.com/en/webhooks/webhook-events-and-payloads#pull_request_review_thread)

### 20.2 Decisions and rejected alternatives

1. **Rely only on the Check Run — rejected.** The check was correct in the
   incident and the PR still looked wrong where the finding was discussed.
2. **Overwrite the entire old review as if it described the latest commit —
   rejected.** That destroys useful audit history and makes commit attribution
   misleading.
3. **Create a new clean review after every run — rejected.** It creates noise,
   notifications, rate-limit pressure, and multiple competing current views.
4. **Update only inline comments — rejected.** That is the current behavior and
   produced the incident.
5. **Use only one status comment and never repair review summaries — rejected.**
   A visible old review would still contain an apparently active assertion.
6. **Store lifecycle state in repository variables or a database — rejected.**
   Trusted GitHub finding/thread evidence already supplies durable state; a
   second store creates synchronization and migration risk.
7. **Add a configuration toggle for review synchronization — rejected.**
   Contradictory status is not a valid supported product mode.
8. **Immediately react to native thread resolution — rejected for the reusable
   Action.** GitHub exposes the webhook but not a GitHub Actions trigger. The
   product documents native immediate feedback plus bounded convergence on the
   next supported event.
9. **Queue PR metadata edits in the analysis workflow — rejected.** PR #363
   demonstrated that unconditional cancellation can hide the current-head
   review; conditional cancellation fixed correctness but PR #378 showed that
   automated body updates still created redundant runs. The supplied workflow
   now excludes `pull_request: edited` entirely.
10. **Read and merge the previous Review Check into metadata output — rejected.**
    It adds provider reads and a stale read/write race while still allowing a
    non-review run to impersonate review evidence. Metadata runs publish no
    Review Check; the analyzed projection remains independently authoritative.

### 20.3 Follow-up work outside this specification

- A dedicated GitHub App could consume `pull_request_review_thread` webhooks for
  immediate aggregate-card refresh, but that is a separate hosting/product
  decision and is not required for the reusable Action to be correct.
- Broader cross-SCM visual conventions may be standardized after the GitHub
  contract has controlled live evidence; the domain and ports are deliberately
  provider-neutral now.

Live PRs #459/#460 showed a 2,119-character Codecov report posted by a provider-classified User account, legitimately retained as discussion. The fixed per-item limit is 4,000 characters; the total 24,000-character and 50-item bounds remain enforced. Provider author classification remains authoritative: account names never bypass completeness. Reports above the item bound and aggregate omissions still produce partial coverage. A representative positive case and the existing clipping case cover both boundaries.


The canonical PR status card also publishes a bounded schema-1
`copilot-bugbot-state-counts` marker with PR, verified head, digest, outcome,
coverage and all seven counts. It preserves the existing canonical status and
approval marker grammars. The status command accepts this read-only marker only
from one trusted bot-owned complete current-head card; it grants no approval
or mutation authority. Marker/reader tests (24 cases) belong exclusively to
the comment automation SDD budget. User documentation explains recheck recovery
when evidence is absent or stale.


### Actionable finding mutation failures (2026-10-21, #646)

Observed: a native review and inline comment could persist before resolution
failed; the adapter and application discarded the failed operation/HTTP facts,
leaving only `provider.unavailable`. The exact consumer API cause remains unknown.
This amendment MUST preserve incomplete evidence and completed effects while
retaining closed stage (`publication`/`resolution`), adapter operation, first
finding ID, affected batch count, optional HTTP status and safe provider request
reference. Batch diagnosis names its first finding and count, without falsely
claiming which individual item failed inside an atomic provider request.

Only integer HTTP 400–599 and a 1–64-character alphanumeric/colon/hyphen request
reference are retained. Raw error prose, response bodies, URLs, request headers,
credentials and rejected provider content MUST NOT cross this diagnostic boundary.
Finding IDs use a bounded 200-character identifier alphabet; unavailable or unsafe
IDs are represented explicitly. Existing locally computed fingerprints remain
reconciliation authority; diagnostic IDs grant no mutation permission.

```text
Publish native review -> attempt durable reconciliation -> failure retains effects
-> safe diagnostic plus independent coverage -> correct cause -> normal recheck
-> fresh provider read -> reuse native finding and retained dismissal
```

Text equivalent: partial success is retained and diagnosed; a recheck discovers
existing provider state before continuing, without duplicate review/thread creation
or reversal of a durable human dismissal. There is no new automatic retry or
rollback and no change to freshness, ownership, evidence or mutation ordering.

The semantic error class MUST preserve authorization, not-found, conflict,
rate-limit, client-contract and transient-provider categories. Recovery details
in the owned status card remain localized with existing English/Spanish catalogs.
Example: “Finding mutation failed: stage=resolution; operation=resolve-thread;
finding=backend/Dockerfile:20:healthcheck-requires-curl; affected=1; http-503;
provider reference=AB12:34CD. Completed effects are retained.” Correct access and
contract failures before retrying; restore availability for transient failures,
then recheck the same PR. Existing pending, attention and successful cards remain.
No new comment stream, permission, configuration input or durable marker schema.
Absent metadata remains unavailable; no inference of a specific provider cause.

Conversation truncation MUST remain independently partial. Coverage can attach
up to 50 bounded provider identities for retained truncated sources (`issue:<id>`
or `review:<node-id>`), never comment text or arbitrary links. The aggregate shows
these identities under Incomplete coverage, separately from Recovery details.
A failed mutation cannot turn partial coverage into complete, and a coverage
limitation cannot conceal the semantic mutation failure. Existing projection
precedence (partial coverage may yield a partial projection with failed Result)
is retained. Old coverage without identities remains compatible and unverified.

Adapters own safe provider metadata; application errors own the credential-free
mutation diagnostic; publication/resolution use cases bind finding identity;
reconciliation and catalog presentation consume typed facts. Domain coverage
adds optional source identities only. Typecheck, architecture, localization and
fault-injection regressions enforce these boundaries; SDKs remain outside policy.

The additional budget is **26 distinct cases**: thirteen HTTP/classification/privacy
and error-preservation cases, five publication-stage identity/batch cases, one real
publication-to-failed-resolution-to-retry integration, two locale/projection and
independent-coverage cases, two exact-source/privacy cases and three adapter cases.
Existing global coverage/quality thresholds and all prior state/replay tests
remain required. Acceptance proves a persisted native review survives a subsequent
503, one recheck produces no duplicate native review/thread, dismissal bytes are
retained, and diagnostics distinguish that error from truncated conversation.
Documentation: Bugbot failure scenarios. Upgrade the Action and recheck the same
PR after recovery; rollback only loses richer diagnostics. Definition of Done:
all package, documentation, catalog and existing architecture gates pass; no live
consumer recovery is claimed by deterministic fixtures.


PR #651 review correction: batch mutation diagnostics MUST derive identity and
count from the publisher's actually queued new findings, excluding individually
updated or suppressed findings. Overflow summaries add their represented overflow
count; an overflow-only batch reports that count and an unavailable finding ID,
never a fabricated durable identity. The mixed/overflow cases above enforce this.


PR #651 status-classification correction: HTTP 408 and 425 MUST retain transient
`provider.unavailable` semantics rather than fall through to client-contract
failure. These are two additional cases in the budget above.
[RFC 9110 §15.5.9](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.9)
describes retry of an outstanding request after 408;
[RFC 8470 §5.2](https://www.rfc-editor.org/rfc/rfc8470.html#section-5.2)
requires a retry after 425 to avoid early data. Copilot adds no automatic replay: a
normal recheck obtains fresh provider state before continuing, preserving completed
effects and dismissal intent. Other client statuses retain their explicit mapping.


PR #651 issue-route correction: only PR review publication enters the new typed
review-mutation diagnostic. Issue-comment publication retains its existing
application normalization path and MUST NOT be relabeled as `publish-comments`
or a PR recheck target. A distinct issue-path regression enforces this boundary.

### Finding identity continuity — #655 (2026-10-21)

Observed implementation defect: fingerprint matching selected a trusted existing
comment, but publication replaced its marker ID with the current model ID. The
final read then saw the new ID and retained the previous unresolved ID as an
unlinked unknown. [Issue #655](https://github.com/vypdev/copilot/issues/655)
provides the consumer evidence; the exact historical API outage remains unknown.
The #646 amendment above already owns mutation-stage/provider diagnostics.

The matched durable key MUST be preserved while updating the same comment's
current title, file, location, evidence and locally computed fingerprints. Pure
domain matching returns both key and destination. A compatible direct ID wins;
otherwise location matching MUST be unique, followed by unique semantic matching
only when no location match exists. Ambiguous location evidence MUST NOT fall
through to a weaker semantic match. No fuzzy title comparison or model-supplied
identity authority is introduced.

```text
Current model report -> unique trusted fingerprint match -> retain original ID
 -> fold reports of that retained identity -> apply comment limit -> update thread
 -> re-read original ID -> one linked current finding -> idempotent recheck
```

Text equivalent: retain the trusted finding key throughout analysis, publication
and final projection. The original marker and native comment/review identity
trace the old finding to its refreshed current content. Several current reports
matching that one retained key MUST occupy one comment slot. Unmatched reports
and ambiguous matches remain independent evidence; no historical thread is
deleted, automatically dismissed, or arbitrarily selected to make counts clean.
Direct publication and reconciliation callers use the same pure policy.

Unknown rows MUST expose a bounded sanitized exact finding ID even without a
native link. Example partial card content:

```markdown
## Bugbot: review incomplete
Run `/copilot recheck` after correcting the reported provider failure.
- [ ] unknown — Dashboard state — ui/src/model.ts:73:operations-empty
```

The existing pending, action-required, failure, complete and locale contracts
remain; no new status surface or notification is added. A true final-provider
omission still produces unknown and the original bounded diagnostic. Failed
marker or thread writes retain their completed effects and canonical finding ID
in the typed mutation diagnostic; one fresh provider read and normal recheck
converges without duplicate publication. Human dismissal retains precedence.

State boundary: attempted but unpublished candidates are transient analysis
evidence, not durable native findings. Their unknown rows diagnose that attempt.
A later stochastic scan may supersede them; disappearance is neither explicit
verification nor a fix/dismissal. Operators MUST retain the failed run's IDs and
inspect those concerns. This correction does not add a second finding database
inside the derived status card or promise durable recovery of unpublished bodies.

Architecture/configuration/security: domain policy remains pure; application
analysis, publication and final reconciliation share it; adapters and semantic
ports remain unchanged. Matching uses only trusted parsed existing markers and
locally computed fingerprints. No new permission, setting, marker version,
background retry or migration is required. Upgrade and recheck the current PR;
rollback retains visible history but reintroduces the re-keying risk. Existing
head, ownership, publication-before-resolution and conservative-count rules
remain non-configurable.

Allocate **18 added deterministic lifecycle cases** only here: six domain
matching/ambiguity/immutability cases; six publication-to-projection/retry,
direct-call, failure, omission and human-dismissal replays; one partition
fold-before-limit case; two issue-ID/impossible-anchor publication cases; and
three localized/unsafe unknown-ID rendering cases. The eight quality-corpus
cases and strengthened prompt contracts are owned only by the analysis SDD.
Existing global thresholds remain; `finding.ts` requires 100% coverage and the
changed analysis/publication/reconciliation path requires 95% lines/statements
and 90% branches/functions. Deterministic fakes use no live model or waits.

Acceptance/traceability: `finding.test.ts` proves unique durable-key matching and
ambiguity refusal; `finding_identity_replay.test.ts` proves changed model
ID/title/location yields one original linked record, zero orphan unknown, no
new native review, equal replay digest, safe failure diagnostics and dismissal
retention. Analyzer/publication tests prove comment-budget and issue/anchor
behavior; presentation tests prove bounded actionable IDs in English/Spanish.
Publication, failure and quality documentation describe recovery and evidence
limits. Definition of Done: these cases, coverage budgets, full suite,
architecture, specification/catalog, documentation, generated bundle/package
gates and current-head PR CI/review pass. Synthetic fixtures do not establish a
specific historical consumer API cause or live model-quality improvement.

PR #658 review corrections: preserving a matched key MUST NOT let an incompatible
model report reuse that key and overwrite its evidence in downstream maps. Reserve
all durable and input IDs before allocation. Incompatible reports that collide
with a durable or already-emitted ID receive a short locally computed fingerprint
ID with a deterministic unused suffix; matched records retain their durable key.
Reapplying normalization and a fresh provider recheck MUST preserve both reports
and reuse both native threads. Reserve generated IDs against later input IDs too.

Unknown IDs MUST render as literal code text, with a delimiter longer than any
embedded backtick run. Links, images and HTML in an ID cannot create navigation
or markup. GitHub's GFM renderer verified the malicious link/image/backtick/HTML
fixture as one inert code span. Add **six distinct cases** to this SDD's budget:
four domain collision/order/replay/reservation cases, one publication-to-projection
two-thread replay and one Markdown-injection case. Existing coverage thresholds
and all publication, identity and recovery rules remain required.


Optional Check Run failures use the shared [#728 diagnostic contract](./optional-check-run-diagnostics.md).
This does not alter review findings, protected-path approval, check identity or
completion authority. A failed optional projection never masks an earlier
required error or turns required success into failure.

## Proposed verification contract for #950

The proposed #950 verification gate covers retained identities before fixed, obsolete or reopened transitions. Candidate dispositions and durable finding states are separate. Inconclusive evidence, omission, failed integrity and human dismissal preserve native thread authority. The existing read-after-write projection owns observed and unknown effects during recovery.

The analysis SDD owns candidate anchors and successive typed evidence reads.
An explicit historical transition uses the retained finding ID and frozen
candidate version. Evidence recovered after the freeze may support a verdict
while preserving the anchor and durable ID. For an ordinary current-head
finding, an exact RIGHT location selects the head even when the same numeric
line has a LEFT location. A deleted-only finding can use the pinned base;
a historical resolution with both sides stays inconclusive. A candidate
missing decisive evidence remains inconclusive and preserves its native
thread, even when other confirmed candidates publish. Token telemetry has no effect on this
decision or the approval receipt. Invalid receipt provenance fails the
whole pre-publication batch with zero finding, resolution or approval writes.
The prior verified projection remains readable.

CI evidence must identify the repository that owns the workflow and the
repository that owns the reviewed head. An unknown or foreign head
repository cannot provide a CI receipt. File evidence uses lossless UTF-8
paths and the actual number of blob lines. An empty blob has no citable
line. The evidence broker returns a named gap when a path cannot be decoded.

Refer to the out-of-range citation repair control as
`ev950-shadow-C22/citation-range` and to the unbound-source/provider-stop
control as `ev950-shadow-C22/source-admission`. These aliases disambiguate
the reused ID in the immutable published analysis SDD without renumbering
historical results. The ordered-closure table contains twelve controls.

[Bugbot repository evidence verification](./bugbot-analysis-publication-and-autofix.md#bugbot-repository-evidence-verification)

The finding projection and approval receipt have different lifecycles. An
older verified finding card may remain visible after an inconclusive or failed
attempt. The approval reader consumes the latest authoritative native
attempt bound to the effective policy generation and exact PR comparison.
[The #950 receipt contract](./bugbot-analysis-publication-and-autofix.md#950-approval-and-pilot-qualification-revision)
defines the complete shape and rollout transitions.

### Native receipt and policy selection for #950

The canonical review producer writes a bounded `copilot-bugbot-verification:v1`
machine marker in the trusted native `Copilot / Review` check. The observer
selects the configured publishing workflow's latest native run and attempt
for the PR and exact reviewed head or verified synthetic merge. It matches
the check's app, suite and run source before parsing its payload. A run with
ambiguous PR association at that head can block approval. Evidence from a
different PR or an untrusted producer cannot authorize approval.

| Receipt field | Binding |
|---|---|
| `version` | Closed schema version 1 |
| `repositoryId`, `pullNumber`, `headSha`, `baseSha` | Current provider repository, PR and exact comparison |
| `mode`, `generation`, `policyDigest` | Canonical digest of the effective trusted policy, including its rollout generation, verifier/evidence profile and operational controls |
| `runId`, `attempt` | Latest authoritative native run ID and attempt number |
| `coverage`, `verification`, `publication`, `outcome` | Separate coverage, complete or inconclusive dispositions, provider verification, and terminal review status |
| `findingStates` | Seven canonical non-negative counts. Verified overflow contributes to actionable state even without an inline comment. |

Only complete coverage and verification with observed, verified publication
and the existing approval gates can authorize. Pending, failed or inconclusive
authoritative runs can publish diagnostics and leave the previous finding
presentation available. The consumer never falls back to that earlier receipt.
The observer's independently loaded trusted policy decides whether to require
the native receipt. A repository that has never enabled the new gate may use
the existing legacy projection in disabled or shadow mode. Changing enforcement
or rolling back advances the policy generation and requires a fresh
authoritative receipt. The shadow execution is a separate non-authoritative
stream with no approval writes and cannot become the selected producer.

The real approval repository consumes this contract when supplied with the
trusted policy binding. Its controlled-provider tests cover existing legacy
readers, an unchanged SHA after enforcement, later incomplete and failed
attempts, and rollback. Production policy composition and receipt emission
remain gated by pilot qualification.

### Finding lifecycle diagnostics

The [#950 finding lifecycle](./bugbot-analysis-publication-and-autofix.md#finding-lifecycle-and-experimental-profiles)
reports the ordinary publication decision alongside the validated shadow
outcome for each prepared identity. Candidate traces, receipt aliases and
experimental model profiles carry no authority to reopen, resolve or approve
a historical finding. An inconclusive, canceled or failed observation leaves
durable state to the ordinary reconciliation contract.

## Live review progress for #950

- Status — Proposed for implementation in #950
- Date — 2026-11-13
- Owner — Bugbot maintainers
- Review gates — publication authority, GitHub UX, privacy and lifecycle races
- Open product decisions — none

The local complete review plan for [PR #951](https://github.com/vypdev/copilot/pull/951)
at `53b96fee7ad545f409d9b6ce2fcb8fc32eb2019f` needed two frames and 105
partitions. At the subsequent head `53b21735be184ce562af83bdfaf86780299f1b2c`,
the [first native attempt](https://github.com/vypdev/copilot/actions/runs/43467621545/job/132030854670)
lost runner connectivity. On the
[second attempt](https://github.com/vypdev/copilot/actions/runs/43467621545/job/132063831481),
the PR showed the job as running without a validated-partition count. The
amendment adds progress to the existing presentation. The published #950
owner and its evidence and approval gates remain authoritative.

### Behavior and ownership

| Requirement | Contract |
|---|---|
| BRP-01 | Upsert a **Review in progress** block above **Last verified review** on the one trusted Bugbot PR status comment. Label both with their own SHA. Link the current check or native run and keep the last verified finding summary readable throughout. On the first review, say that no verified result exists yet. |
| BRP-02 | Project host-observed stages from the existing review workflow. Show source preparation, diff analysis, evidence verification when applicable, reconciliation/publication, and the terminal result. Show verified counts only for a frozen plan or candidate inventory. For ordinary and framed paths, count validated assignments once, keep retries separate and show a frame ordinal when applicable. Verification counts represent validated dispositions, including inconclusive ones. While verification is running, show only aggregate counts. Use the [partition observation contract](./bugbot-source-bound-framed-review.md#live-progress-observations-for-950) for the precise counting rules. |
| BRP-03 | Publish on admission, observable phase change, material advancement at most once per five minutes, and terminal transition. Phase and terminal transitions bypass the five-minute coalescing window. Coalesce concurrent updates and suppress identical writes. Reuse the same comment and check identity. A delayed update never creates a second card or notification. Use trusted time, show the last observed timestamp and elapsed time as of that observation, and omit estimated completion. |
| BRP-04 | Bind an observation to the canonical repository, PR, base, head, effective review policy, native run and attempt, and monotonic sequence. The application rechecks current ownership immediately before publishing. Serialize live and terminal comment updates with the canonical card owner, including independent review-state events. Those events refresh their verified state without replacing the active review block. If ownership or order cannot be established, skip the live write and expose the native run. A superseded attempt cannot clear or overwrite a newer one. |
| BRP-05 | An observed failure shows cause, retained state and the next action when known. If runner loss or cancellation prevents a final write, the card still shows the last observation with its timestamp and the native run as the authority for current status. A subsequent authorized refresh reconciles that observation against native terminal facts. Lack of a recent update alone never proves failure, cancellation, or a stalled reviewer. A failed optional progress write preserves the underlying review outcome and uses the existing diagnostic and retry policy. |
| BRP-06 | Limit publication to existing authorized review runs. Dry-run and write-blocked shadow pilots record the same safe observations in logs and the Job Summary with zero provider write attempts. In ordinary publication with shadow enabled, retain the ordinary publishing decision and keep candidate-level shadow data in the pilot record. Live progress has no authority to publish findings, change threads, update approval or mint a verification receipt. The trusted terminal review and approval consumer retain their existing policy and freshness checks. |

```text
Admit current review → freeze assignments → validate assignments → verify candidates
→ reconcile current head → publish terminal result
                  ↘ application projects observed progress to the existing card and check
```

In the ordinary path the application reports its analysis phase until it can
count validated work. The framed path supplies the exact inventory and frame
progress. The verifier and detector have read-only ports. The application
owns transitions and ordering. Pure policy determines the projection and
coalescing. The existing presentation and semantic write adapters render and
publish it. Provider responses supply observed write effects. The live check
uses the same attempt-owned native review projection when available. Its
in-progress state remains distinct from any terminal receipt. Terminal check
updates and approval must never read a conclusion from the comment. Reuse
the existing ownership marker with an explicitly validated additive field or
compatible separate section. Older cards without that section still render
their last verified result. Keep the storage limited to the current
observation and existing verified projection. Resume-from-checkpoint is a
separate design.

The GitHub comment update replaces the full body. A read followed by a
write does not provide a compare-and-set guarantee. The adapter must use a
single serialized publication boundary shared by all card writers, with
ownership verified under that boundary. It must not share the long-running
analysis lock or cancel independent review-state work. Where that boundary
is unavailable, keep the active projection in the native check and Job
Summary until the card can be updated safely.

[GitHub comment update contract](https://docs.github.com/en/rest/issues/comments#update-an-issue-comment)

### Shared publisher handoff

The native Review check can carry one `copilot-bugbot-progress:v1`
observation alongside the human-readable view. The exact external ID
binds the comparison, policy, native run and attempt. The closed decoder
accepts only stage, validated counts, trusted time, sequence and bounded
failure codes. Authenticate the check's repository and application identity
before decoding. Missing or invalid structured data keeps the human-readable
Check view available. Normal completion retains the last accepted progress
snapshot in the Check details beside the terminal summary. Interrupted-check
recovery can retain a previously valid observation after GitHub confirms the
terminal run state.

Use a short trusted workflow job per PR to serialize publication. A wake-up
identifies a repository, PR and native source attempt. The job fetches the
latest observation after entering the queue and checks the live comparison,
policy and attempt again immediately before editing the existing card.
Manual rechecks and terminal publishers must use this same lane. A terminal
publisher supplies a bounded verified projection through an authenticated
same-attempt handoff and observes its publication before proceeding where
the existing contract requires it. The job must load only data from upstream
attempts and execute code from a trusted workflow revision. The long review
continues in its analysis job.

The source repository uses `copilot_bugbot_status_card.yml` on the default
branch. Each short, self-hosted job is queued by repository ID and PR number.
Its bot-authenticated handoff identifies the producer and the exact
comparison. The job loads the latest native observation under its own read
credential, identifies one trusted canonical comment and rechecks the
producer attempt, check, conversation and comparison before mutation. The
terminal producer waits for acknowledgment from that job before issuing the
existing receipt. An older or conflicting observation cannot overwrite the
active block. Completion records the attempt on the comment so an already
queued observation cannot restore a completed progress block. Native run and
check listings are reconciled across up to ten pages of 100 unique records
per listing. An incomplete or inconsistent listing keeps the existing card.

For a terminal handoff, the writer MUST distinguish an invalid or superseded
source from a temporary provider listing gap. After confirming the exact
source run, repository, PR base/head, policy and attempt, it MAY repeat read-only
native inventory checks at most eight times, two seconds apart. It MUST
recheck the PR source before each repeat, use the exact run endpoint for that
run's current state, and stop immediately for a newer attempt or changed
source. It MUST NOT repeat a dispatch or comment mutation to repair a missing
read. If the inventory remains incomplete, the writer fails with a specific
source-observation diagnostic. The source or deferred ACK fails the Review
Check; the prior verified card remains. Once the review is observed, a
rejected card write MUST name whether the source, review, complete comment
inventory, canonical-card
uniqueness, projection, size, or final currentness guard failed. These reasons
contain no review body, model response, credential, or private case. The bound
read window is a fixed correctness guard, not a configurable model deadline.
An exhausted native run or Check observation uses
`workflow.status-card-observation-unavailable` and directs a recheck of the same
PR head after the linked native observations are available. A changed source
uses `workflow.status-card-source-unverified` and directs a new-head recovery.
The eight-read budget is shared by the initial observation, snapshot read, and
final currentness check of one writer invocation; it never resets between them.
An older visible run for the same PR, head, and base is a temporary listing gap
while the exact current run is absent; only a run ordered after the exact run
can end the read window as superseding it.
An identical rendered card still requires the final currentness guard before
the writer acknowledges `unchanged`. If that guard fails, the writer rereads
the PR source for diagnosis: a changed comparison is source-unverified, while
a review or canonical-card-only change is a publication failure. Neither case
acknowledges the terminal handoff as successful.

For #1067, add at least six deterministic cases beyond the BRP-01–06 budget:
one stale run-list state with an exact live run, one temporary missing run,
one persistent missing run, one newer attempt, one PR head change during the
read window, one older visible run before the exact run appears, one persistent
older-only listing, one shared-budget exhaustion across writer phases, and one
ambiguous canonical-card rejection. Add three race and diagnosis cases for an
unchanged card with a changed source, a card-only change, and a final source
change, plus English and Spanish recovery copy for an observation gap. Use an
injected wait and no live provider
calls. Acceptance also requires a same-head native
terminal publication from the trusted default writer before treating the
incident as fixed; a successful rerun of an unchanged writer is insufficient.

Explicit cancellation from the Action reaches the active verifier and stops
new verification sessions. If it arrives before publication, the current
batch cannot replace the last verified result. Cancellation adds no session
deadline. A verification failure that blocks publication completes the
already-open native Review check as failed without issuing approval evidence.

Deterministic controls preserve the previous verified bytes, reuse the
first-review comment without granting approval, reject replaced attempts and
keep active progress when a recheck refreshes the verified section. A
superseding push, delayed same-head task and interrupted runner are replayed
with recording or fail-on-call provider ports. Hosted acceptance requires the
trusted workflow to exist on the GitHub default branch.

[GitHub Actions concurrency queue](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
[GitHub workflow dispatch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)

### GitHub content examples

```markdown
## Bugbot · review in progress

Head 53b21735 · Diff analysis · Frame 1 of 2
48 of 105 partitions validated · Last update 19:09 UTC · 1 h 12 min elapsed
Next · Validate the remaining partitions. No action required.
[Review check](…) · [Workflow run](…)

### Last verified review · 4b052fb5
Two open findings. [View the previous review](…)
```

| State | Primary content and next action |
|---|---|
| Preparing | “Preparing the review for 53b21735. Reading the comparison. No action required.” Show a run link and omit unknown totals. |
| Awaiting evidence | “Verifying findings for 53b21735. Two of five have a validated outcome. No action required.” Put stage times and retry counts in the check or Job Summary. |
| Interrupted | “Review interrupted for 53b21735. The runner lost contact. Inspect the run and retry this head. The previous verified review is still available.” If the cause is unavailable, link the native state and show the last observed time. |
| Incomplete terminal result | “Review incomplete for 53b21735. One finding needs evidence. Open the Review check for the missing condition.” Preserve the existing rules for independently confirmed findings and approval. |
| Complete | “Review complete for 53b21735. All 105 partitions validated.” Replace the active block with the existing terminal summary and link the findings and native check. |

When the PR has a verified linked issue and Commit assessment, the existing
card also links **Implementation progress and pending work** under the
[Commit presentation contract](./batched-progress-scope.md#actionable-remaining-work-for-950).
Render its assessed SHA alongside the link. The PR card remains readable
during analysis and carries no second copy of the checklist.

Values above are illustrative. Use the effective PR locale, reviewed English
and Spanish strings and existing fallback. Use short stacked lines, textual
state labels, descriptive links and collapsed technical details. Verify mobile
and desktop in light and dark themes. Use host-bound IDs, counts and links
with the existing sanitization. Keep raw prompts, code excerpts, model text,
credentials and unverified findings out of the live block. There is no new
configuration, permission, finding limit or evaluation deadline.

### Acceptance and test evidence

The attempt-owned `Copilot / Review` check delivers active progress, and
the existing PR card links it through **Current review checks**. The terminal
card can also link the complete Commit assessment. This requires a native
same-repository closing reference, one deliverable issue card from the
trusted author with a scoped full SHA, and an exact PR destination in the
structured card footer. The link shows the assessed SHA and labels older
assessments. Linkage failures and ambiguous issue cards omit the link.

On a failed, timed-out or canceled native PR analysis, the existing
trusted-default-branch observer can close the orphaned live check. It
requires a completed analysis event, the exact repository, PR, comparison,
run and attempt, and a unique in-progress GitHub Actions check with the
matching external ID. It preserves the last dated observation and native
run link. Recovery does not write during dry-run, touch the card or its
findings, or issue a review receipt. Provider errors preserve the native run
as the authority. [Runner interruption on #951](https://github.com/vypdev/copilot/actions/runs/43515411649/job/132196027792)

When the trusted workflow is absent, the live block remains in the check and
Job Summary and the existing terminal comment route applies. When the
shared writer is installed, a failed acknowledgment cannot fall through to
an unqueued comment write, including for legacy callers outside the shared
workflow. Before using the legacy route, verify absence in a readable
directory of the default tree. A file-level not-found response alone cannot
prove that the credential can inspect the workflow. A verified empty comment
connection permits a first card. An absent connection, a missing page, or an
unreadable entry leaves the conversation incomplete and prevents card writes.
Adopt an authenticated legacy card only when its first-line marker binds it to
this PR and a full verified SHA. Preserve its body while showing progress
and upgrade the same comment on the next validated terminal result. The
legacy marker alone does not authorize a terminal handoff.
The check remains available if the publisher cannot safely identify the
current attempt or write the comment. The
long-running analysis group and the review-state route stay independent.
[GitHub REST conditional request support](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests)
[GitHub Actions job concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)

Minimum **16 distinct deterministic cases**. Use fake clocks, pinned Git
inputs and recording or fail-on-call ports. Keep repository-wide and
changed-module coverage gates and exercise every new pure-policy branch.

| Requirement | Cases | Acceptance evidence |
|---|---:|---|
| BRP-01 | 3 | An existing status comment keeps its verified SHA and finding summary through admission. The first review shows pending without an invented previous result. A trusted legacy card keeps its ID and prior body during progress and upgrades in place on validated completion. |
| BRP-02 | 3 | Ordinary analysis reports unknown totals until planned. A two-frame replay validates 105 parts and counts a successful retry once. Mixed dispositions including overflow are counted without exposing their content. |
| BRP-03 | 2 | Fake-clock replay coalesces repeated advancement, observes the five-minute interval and flushes transitions. Retries update the same trusted comment and check without duplicate notifications. |
| BRP-04 | 3 | Superseding push, same-SHA retry and overlapping review-state update each preserve the correct owner. Wrong-head, out-of-order and old-attempt updates never win. |
| BRP-05 | 3 | Runner loss with no terminal callback preserves a dated observation and links native state. Optional write failure leaves the primary result and existing terminal authority intact. The packaged action retains the prior card and emits no write when the provider cannot verify the conversation. |
| BRP-06 | 2 | Write-blocked replay has zero mutation attempts. In publish mode, pending, failed and forged observations cannot change findings or authorize approval, including during rollback. |

Implementation starts with the observation and ordering policy, then integrates
both review routes and the canonical publisher. Add the normal and interrupted
states to `docs/bugbot/detection.mdx` and operational metrics and stale-observation
guidance to `docs/bugbot/quality-observability.mdx`. Validate dependency and
workflow contracts, specification and documentation contracts, focused and
full tests, coverage, generated bundles and Graphify. Before closing #950,
exercise the actual entrypoint with a representative large two-frame fixture
and verify its rendered PR and check views, including one controlled runner
interruption. Link that evidence and the final SHA checks in #951. The
monitoring change does not qualify a verification profile or activate production.

### Installed verification provenance and final closure amendment

The installed source/CI profile MUST use pinned Git evidence, accredited
dependency sources and matching CI metadata. It MUST NOT discover and execute
a Python interpreter from PATH. A tracked Python pin does not establish its
linked SQLite release. If that release remains material and unaccredited,
the verifier returns inconclusive with the precise version gap. Existing
diagnostic local probes retain their evaluator provenance. Registered isolated
probes remain a separate opt-in profile and qualification.

The installed verifier response MUST include the boolean `orderRequired`
for each premise. The verifier sets it when its premise depends on execution
order, independently of the wording used. A true value with no order proof
reopens the same session for both operations and their ordering mechanism.
The application also catches explicit temporal wording in the premise or
reason. The typed field and exact excerpt checks establish structural closure.
Whether the code proves the premise remains the verifier's judgment and an
independent evaluator check. Legacy frozen schemas and ledgers retain their
original contract.

The producer MUST store the terminal verification receipt and the actual
custom Review Check Run ID in one immutable native Actions artifact. Its
name is `copilot-bugbot-verification-v1-<runId>-<attempt>` and its sole data
member is `copilot-bugbot-verification.json`. The closed version-1 object
contains `version`, `runId`, `attempt`, `checkRunId` and the exact
`receipt` marker. The producer validates the current native run and attempt
and publishes the artifact only after that check write succeeds. Artifact
publication failure cannot grant approval.

The approval consumer MUST select the newest trusted workflow attempt before
looking for its unique unexpired artifact. It verifies the artifact's native
run, repository, head repository and revision, its bounded JSON member, the
attempt, the exact custom Check Run ID and the identical receipt in the
delivered check summary. It then applies the existing policy digest,
generation, PR, base, head, publication, verification and finding-state checks.
The custom check's suite need not equal the job check's suite. A bare custom
check or an artifact from another attempt, workflow, repository or revision
cannot replace this attribution. A later failed, partial or inconclusive
attempt prevents reuse of an earlier clean result, including on rollback.
Repositories that have never required this gate retain legacy behavior.

GitHub artifact publication requires the Actions runtime and its artifact
service. An unsupported or unavailable artifact service leaves the receipt
unavailable to approval. This adds no user-selected model, effort or execution
configuration. The immutable artifact contains the closed receipt, with no
candidate text, code, prompts or provider output.

The native interrupted-check reader MUST collect all admitted pages before
matching one exact interrupted attempt. Missing, duplicate or inconsistent
pages preserve the prior presentation. The packaged publication canary MUST
record a rejected GraphQL mutation as an attempted write even when the
provider refuses it. These controls do not grant terminal review authority.

The minimum addition is **23 distinct deterministic controls**, with existing
coverage and native gates retained.

| Area | Minimum | Acceptance and executable evidence |
|---|---:|---|
| Installed evidence capability | 1 | An unregistered SQLite runtime request reaches a valid inconclusive result through the installed adapter. |
| Temporal closure | 3 | A structured sequence and the common then/follows formulations reopen the same installed session for missing order roles. |
| Artifact producer | 5 | Success and upload failure clean staging; wrong run, attempt and receipt shape never upload. |
| Check/artifact orchestration | 3 | Created and reused checks supply their actual IDs; a failed upload cannot authorize approval. |
| Approval consumer | 9 | A legitimate custom check with a distinct suite passes; missing, duplicate, expired, other-run, other-check, other-attempt, altered and invalid ZIP artifacts all withhold approval. |
| Interrupted native pagination | 1 | The exact interrupted check on the second page closes once. |
| Packaged mutation audit | 1 | A rejected GraphQL mutation is recorded as an attempted write. |

Trace these controls respectively to
`shadow_verification_adapter.test.ts`,
`github_bugbot_verification_artifact.test.ts`,
`copilot_evidence_repository.test.ts`,
`pull_request_approval_repository.test.ts`,
`github_bugbot_interrupted_check.test.ts` and
`status-card-publication/packaged-canary.cjs`.
The user-facing explanation belongs to Bugbot quality observability and the
guarded-approval diagnostics. Validate the catalog, generated documentation
and bundles together. Production activation remains disabled pending EV-07
and explicit maintainer approval.

The actual review at `ca75978d6` produced custom check `135035394993`
under suite `120108962450`; workflow `44370006763` used suite
`120109016424` and job check `135033903549`. Those independently read
native identities motivated artifact attribution instead of assuming equality.
[Native review check](https://github.com/vypdev/copilot/runs/135035394993)
[Native workflow](https://github.com/vypdev/copilot/actions/runs/44370006763)
[Actions artifact contract](https://github.com/actions/toolkit/tree/main/packages/artifact)
[Native artifact metadata](https://docs.github.com/en/rest/actions/artifacts#get-an-artifact)


### Batched review publication contract after the `86e2430ec` failure

The native attempt completed 26/26 analysis partitions, then its ten-comment review write failed with HTTP 422 (`publish-comments`). No child review was created. The retained safe diagnostic does not identify the provider's exact validation field. A separate deterministic reproduction MUST isolate the incompatible request shape before another complete review. GitHub's [batch review contract](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request) accepts line/range comments, whereas `subject_type: file` belongs to the [single-comment endpoint](https://docs.github.com/en/rest/pulls/comments#create-a-review-comment-for-a-pull-request).

The installed canonical-diff route MUST place only exact, positive line/range anchors in the existing single batched review. Internal legacy contexts that have only first-line metadata retain their compatibility behavior; the installed loader always supplies the canonical diff locations. When the canonical diff cannot establish one, the host MUST retain the complete finding and its marker in that review's body, preserving the reported path and line as explanatory metadata. It MUST NOT synthesize a line, attach the finding to another file or submit a file-level draft through this endpoint. The finding still counts, consumes its ordinary selected slot and remains discoverable through authenticated review-level markers. Exact LEFT deletions and RIGHT additions retain their line and suggestion policies. Existing comments and human dismissals retain their identities and transition rules. No extra endpoint, write or permission is introduced.

The narrow comment draft and adapter MUST prohibit the unsupported file-level request shape. A malformed/missing line fails locally before the review mutation; provider errors still retain completed effects and remain separate from successful publication. Mixed anchored/unanchored findings produce one review, exact line comments and complete body findings. The primary UI still shows one historical review and the canonical aggregate card. Documentation must describe review-body fallback rather than unsupported file-level batch comments.

An exact replay of complete submitted review-body content on the same head MUST be idempotent even after the host refreshes its review identity and status block. The application-owned historical-content projection excludes only those managed presentation fields; report content and native commit identity remain material. The existing query capability reads submitted review bodies as well as inline comments. A body from another head cannot suppress publication, and already-observed inline comments cannot cause a new complete body finding to be dropped.

Additional minimum budget: **eleven deterministic cases** across application and adapter controls: an impossible reported line preserves the full body and no suggestion; an unlocated finding does not move to another file; a strict provider reproduces the old 422 and accepts a mixed review after correction; missing, nonpositive and noninteger draft lines fail before mutation; five adapter controls cover exact body reuse, managed-status refresh, another-head rejection, unsubmitted-review rejection and preservation of new body content after inline completion. Existing review-marker discovery, recheck idempotency, exact LEFT/RIGHT anchors, failure conservation and coverage controls remain mandatory. Validate the focal publication tests, source/SDK boundaries, documentation, specifications, generated bundles and the actual final-head review. The reproduction establishes the local request-shape defect; it does not reconstruct the unrecorded text of the historical 422.


### Live comparison, cancellation and evaluator closure — 2026-11-19

Every receipt-bearing review MUST compare both the cached PR comparison base
and the separately accredited live target-ref SHA before and after publication.
A live-ref advance invalidates the result even when GitHub retains the same
`base.sha`; an absent or unverifiable live ref fails closed. The initial
preparation observation MAY acquire its not-yet-pinned live ref from the trusted
identity reader. Later stages and explicitly pinned observations MUST retain
their exact comparison and reject a changed ref. Neither preparation nor a
progress card certifies a completed review.

Native signal handlers MUST surround only an actual Bugbot invocation, with
cleanup after success, failure or cancellation. Other Action routes retain
normal process-signal behavior. An infrastructure adapter supplies a linked
abort signal through the application cancellation port; the application and
domain do not import process APIs. Detector partitions, retries, generated
literal follow-ups and verifier sessions MUST receive that signal. Cancellation
stops new model dispatch and retries, preserves the last verified projection and
does not authorize publication. It adds no investigation deadline, token limit
or turn limit.

An official dependency release requires consistent manifest, importer and
resolved-version evidence. A resolved release outside an accredited declared
range MUST NOT be presented as effective merely because the lockfile repeats
the manifest specifier. Unsupported selectors or an unproved effective override
leave the version unaccredited; the verifier can identify that concrete missing
premise. Existing package integrity, source hashes, revision and receipt checks
remain mandatory.

The full-review scheduler and each measured slot MUST record the exact selected
plan SHA-256, including thresholds and cohort. The scorer MUST reject missing,
foreign or inconsistent plan provenance before applying a score or writing a
public ledger. A stricter future scorer does not rewrite an executed campaign.
The active status publication control MUST delegate to the production policy,
including terminal-attempt retention and equal-sequence digest conflicts; retain
the superseded prototype only in the immutable archive.

Add a minimum **30 deterministic controls**: five live-base freshness paths,
ten cancellation/route/dispatch/cleanup paths, three initial-progress identity
paths, six dependency-range paths, four scoring-plan paths and two publication
ordering paths. Use actual application/runner entrypoints with controlled
providers, real pinned Git fixtures, zero model calls and fail-on-write ports.
Map them to the freshness diagnostics, Action and analysis/query tests, native
cancellation adapter, installed official reader, EV-07 scorer and the production
publication control. Preserve global and changed-module coverage gates; record
actual execution separately from this minimum inventory.

### Qualification provenance and exact review revision — 2026-11-19

A native execution may belong to the PR head or to the synthetic merge whose exact base/head parentage has already been verified. Its artifact metadata MUST match that native execution. The attributed custom Review check and its closed receipt MUST instead match the reviewed PR head. A merge execution does not authorize substituting a merge-SHA or foreign-head check. Add two consumer regressions through `PullRequestApprovalRepository`: an authenticated merge-run artifact with a head check is eligible; the same receipt on a merge check is withheld. Existing latest-attempt, rollback, policy-generation, artifact identity and base freshness checks remain mandatory. The actual `86e2430ec` run and job check both used its PR head; these regressions establish the distinct supported synthetic-merge path rather than inventing a historical merge execution.

Current qualification admission MUST enforce the declared CLI version before measured work and include the shipping TypeScript configuration in the implementation pin. The full-review gate MUST bind the complete independent-corpus ledger, predictions and rederived score to the preregistered plan, implementation, CLI, detector profile, corpus and runner hash. Every case has one completed row with its exact index/ID, predictions and invocation flags. A copied passing score, altered predictions, duplicate cases, another implementation/runtime or mismatched runner cannot admit full review. Missing usage and provider-reported identity remain optional telemetry, never acceptance gates. A regression investigation authorized for the base requires its actual fixed SHA; the diagnostic adapter MUST report an absent base before opening a session rather than treating head as base.

Minimum addition: **13 deterministic controls**: nine bound-corpus paths (authentic synthetic success and eight identity/data/score failures), one exact CLI gate, one separate shipping compiler-configuration case, and two actual approval-consumer merge paths. Add the absent-base/no-session case separately. Synthetic success is evaluator test data, never measured qualification. The frozen campaigns retain their original plans, ledgers, hashes and decision; reproduce them from their preregistration commits. The current stricter runner requires a new explicit preregistration before future measurements, and the failed campaign is not repeated until its qualification prerequisites change.

Qualification admission MUST also verify every registered driver in the closed
eight-file evaluator inventory: configuration, implementation guard, source
loader, corpus runner, review runner, scheduler, launcher and scorer. Validate
each SHA-256 against the selected preregistration before corpus or full-review
dispatch; missing or changed drivers block, even when the corpus ledger and
score otherwise agree. The full-review detector MUST validate the actual
prepared private CLI runtime against that plan before dispatch and remove its
temporary runtime on rejection. A shell `--version` observation alone does not
authenticate a different prepared executable. Diagnostic lab paths MUST resolve
from the caller's directory before entering a private checkout, including the
source repository and official-source directory.

Minimum follow-up: **seven deterministic controls**: changed review driver,
missing loader, changed launcher; actual prepared runtime accepted, foreign or
absent; and the real shadow entrypoint using a relative lab, zero candidates,
zero verifier sessions, blocked model execution and zero GitHub writes. These
controls do not revise the recorded negative EV-07 result or authorize activation.

For current traceability, the immutable owner reused `ev950-shadow-C22` for two distinct titles. References MUST disambiguate them as `ev950-shadow-C22/source-admission` (the line-3172 repository/safety-stop case) and `ev950-shadow-C22/citation-range` (the line-3668 same-session range repair). These aliases do not rewrite historical test results. The owner's retained 36-case baseline is additive to the subsequent 13-case inventory, yielding a minimum of 49 for those two inventories, before later amendments. Executed acceptance still requires the mapped behaviors, not a count alone. The current deterministic shadow suite includes the distinct source, range and continuation controls. Research sessions remain explicitly cancelable and have no time, turn or token acceptance ceiling; absence of an invented timeout is not a defect. Interrupted native-check recovery intentionally preserves the conversation and changes only its exact check, as specified above.

### Ordinary authority, credentials and committed evaluation plans — 2026-11-19

The receipt's mode identifies the effective policy, not the origin of its
finding counts. Under `shadow` or `disabled`, a fresh authoritative receipt
MAY attest only the observed ordinary Bugbot projection, including during
rollback. Shadow refutations, inconclusives, failures and simulations MUST NOT
replace those counts or supply an authoritative publication. A diagnostic
`publication: simulated` is ineligible. Under `enforced`, dispositions filter
the ordinary candidates before observed publication. Existing policy, latest
attempt and rollout-generation gates remain mandatory in all modes.

For example, an ordinary open finding remains actionable under shadow even
when the diagnostic verifier refutes it. An older clean marker cannot replace
that current ordinary finding. A genuinely clean ordinary review can satisfy
the existing approval policy after a fresh same-head rollback receipt; this
does not make the shadow verifier an approval authority.

The status dispatcher MUST read private PR identity with its ordinary
publication credential, which already owns PR access. The separate native
evidence credential remains limited to its existing Actions, checks and content
reads. Do not expand that token's workflow permissions to repair this read.
Forward a Cursor verifier credential when that provider is selected in either
`shadow` or `enforced`, retaining disabled-mode exclusion and ordinary-role
inheritance. This routing neither enables enforcement nor changes runner
placement, including installation-template runner defaults.

Git citation locations MUST render as literal data, including Markdown
metacharacters and embedded backticks. Formatting does not change their
validated path, range, candidate or revision.

Before qualification dispatch or scoring, the selected plan MUST match an
immutable committed regular blob. Record its commit, relative path, blob ID
and SHA-256 in the corpus, scheduler and each slot, and compare that complete
provenance at admission and scoring. Untracked, modified or staged-only plans
fail before model work. A newly committed profile may vary while retaining
the complete 174-case corpus, all fourteen paired subjects and three
repetitions, every positive control and the existing score/latency criteria.
No selected plan can weaken the independently pinned published minimum policy.
Latency remains a qualification measurement, never an investigation deadline.
Historical campaigns retain their original bytes and replay from their
preregistration commits; these stronger checks require a new campaign pin.

Add a minimum **29 deterministic controls**: seventeen committed-plan, gate and
scorer paths; six credential-routing paths; three Markdown citation paths;
and three ordinary/shadow approval-consumer paths. Use real Git fixture
objects, the actual qualification entrypoints, the current publication
projection and the real approval consumer, with zero model calls and no
requests to evaluated PRs. An authentic synthetic passing corpus is test data,
not a measured qualification. Preserve the existing source guards and coverage
budgets, and validate generated workflows and provider bindings together.

### Cancellation and proof ownership at publication — 2026-11-19

The native review of `069a10b1a` is evidence for this additive contract.
Cancellation during an awaited publication may leave an already issued request
completed. The application MUST stop starting subsequent finding, resolution
and presentation operations and MUST NOT emit a completed verification receipt.
The result identifies interrupted publication separately from cancellation
before publication; it retains the prior verified result and does not claim to
undo completed requests. Guard the semantic mutation ports at the review scope,
including nested comment and status-card ports. Progress diagnostics remain
available. This introduces no research deadline, token ceiling or turn limit.

Base evidence MUST retain its purpose: a LEFT diff anchor uses the framed
comparison's merge-base tree when available; a historical/regression comparison
uses the fixed live target revision acquired for this attempt, with the legacy
comparison revision only as a compatibility fallback. Freshness checks continue
to bind both recorded comparison and live target. Do not silently substitute a
target-tip tree for the LEFT side of a three-dot diff.

Qualification dispatch MUST compare the actual prepared executable bytes with
the selected committed runtime digest before a model invocation. A direct
launcher additionally needs its own preregistered digest. A matching version
string alone is insufficient. Record the admitted runtime proof separately
from model identity and optional usage telemetry; corpus admission and slot
records retain that proof. Historical campaign bytes remain immutable and
replay through their historical source. These checks qualify no new profile.

Only the authenticated publisher's submitted review or inline comment can
suppress a duplicate publication. Bind that publisher from the existing trusted
operation identity. Human, different-bot, missing-author and unknown-publisher
records cannot stand in for a completed publisher operation. Preserve exact
head and managed-header normalization checks. The aggregate status comment is
wholly generated; arbitrary appended text is not a separately owned region.
Historical review content and the structured last verified result retain their
existing preservation contracts.

Recognized local archive staging failures in the official installer MUST map
to bounded `write-failed` diagnostics without raw paths, stderr or error bodies.
Network and unknown failures retain their distinct existing classification.
The packaged status canary resolves its output directory before creating event
paths, so relative and absolute inputs exercise the same executable.

Minimum **24 deterministic cases**: five cancellation boundary/continuation
cases, three base-purpose cases, five runtime/launcher digest cases, four
publisher-ownership cases, four installer classification cases, two packaged
path forms and one generated-card ownership case. Reuse actual workflow,
adapter, Git and packaged entrypoints; no model calls or evaluated-PR writes.
Update the operator documentation and catalog evidence, run specification,
architecture and focused checks, and report final-head CI separately.


### Trusted-default installation evidence — #977, 2026-11-19

A review-only writer installation artifact MUST bind the authenticated destination
repository/default/ref SHA and proven before-state, exact producer Action manifest
and bundle, source workflow and proposed workflow SHA-256. A local `./` action
loads the destination checkout; installing its YAML onto an older default does
not install newer writer code. The proposed source pin must select the exact
reviewed executable revision while preserving existing default-ref admission,
self-hosted runner policy, repository/PR serialization, operation correlation,
private-read credentials, native authorization and last verified state.

Reuse the supported setup review/receipt/drift route coordinated with #814.
Preparing this artifact does not authorize installation, remote lifecycle, a
default merge or a native canary. The eventual installation requires specific
maintainer approval, its exact prepared-commit/manifest receipt, a fresh unchanged
destination, maintainer merge and actual native result on an explicitly authorized
test PR. Record absent, exact bytes, incompatible, stale and inaccessible states
without equating synthetic byte equality with enabled native readiness. No new
consumer default, credential scope or production enforcement is introduced.

Minimum nine deterministic artifact cases cover authenticated absence, exact
bytes, foreign workflow/repository, moved default, renamed default, inaccessible
and contradictory listings, and the proposed YAML's pin/admission/runner/queue/
credentials. Supplement with 14 actual packaged fake-provider scenarios including
denied private reads, duplicate/replaced wakeups, stale source and preservation.
These are local controls; installation and native canary acceptance remain open.
Preserve all unsuccessful attempts and run specification/documentation validators.

### Independent qualification bootstrap — #970, 2026-11-19

Before Node loads any qualification driver, the operator MUST extract the
bootstrap blob with trusted operating-system Git from an independently reviewed
revision, check its independently reviewed SHA-256, and start trusted Node with
no preload or loader/search overrides. The bootstrap MUST authenticate the exact
reviewed committed plan by explicit revision/path/SHA-256, compare every closed
inventory driver with its immutable committed blob and reject changed physical
bytes/symlink parents before loading the verifier. A working-tree verifier cannot
establish its own integrity after executing. Direct working-tree entrypoints do
not constitute qualification admission.

The bootstrap materializes that immutable Git revision in a private source tree,
loads the already checked verifier there, verifies the original source and
installed dependency/runtime identity, copies dependencies, rechecks the private
source and installation, and runs only that admitted entrypoint. Node, OS Git,
reviewed bootstrap/plan digests and the verified package installation are the
operator trust anchors. A receipt or run/artifact identity is not independent
accreditation of a compromised bootstrap or host.

Normal-flow MUST authenticate its manifest as that exact reviewed committed
regular blob before reading runtime selection for any executable probe or model
turn. The external digest cannot be supplied solely by that manifest. Record the
stable bootstrap SHA-256 and plan commit/path/digest with the source, driver and
runtime proof, and compare them between corpus and paired reviews. Exclude
private ephemeral directory names from equality. Preserve dry-run publication,
disabled production, explicit cancellation and immutable historical attempts.
No score/latency gate or research policy changes; no consumer setting is added.

```mermaid
flowchart LR
  A[Operator reviewed Git blob and SHA-256] --> B[External trusted Node bootstrap]
  B --> C[Authenticate committed plan and all driver blobs]
  C --> D[Materialize private immutable source]
  D --> E[Verified helper checks source and installed runtime]
  E --> F[Run admitted corpus or paired review]
```

Minimum **12 additional deterministic controls**: one isolated successful launch
and cleanup; two changed-driver causal counter-controls; one unauthenticated CLI
manifest counter-control; four committed-manifest integrity failures; one combined
Git-redirection/PATH-shim case; and one installed-dependency rejection; plus one materialized-checkout transformation
rejection before helper loading and one positive committed-manifest path control.
Recheck private plan/driver bytes after materialization, before loading any helper.
Retain the
existing actual relative-lab normal-flow control with a committed fixture manifest
and immutable launch. Use real Git and blocked model/write ports. All 174 corpus
cases and the 42 paired slots remain unstarted until merged prerequisites and a
new committed preregistration meet their existing independent acceptance gates.
Update operator testing documentation and catalogue evidence together, validate
specifications/docs and refresh the graph. Local controls do not qualify a profile.


Qualification Git identity also applies after admission to the actual evidence
adapter. The trusted bootstrap MUST route bare Git calls in its admitted child
to the same verified OS executable. Use a private directory containing only that
Git link before the original PATH, preserving ordinary Node/Codex selection; do
not introduce a consumer setting or modify production source for this lab routing.
Add one causal case using the actual shipped adapter: an inherited shim executes
under the former child environment, while the admitted child reads the real Git
identity without executing the shim. This adds one case to the twelve-control
bootstrap minimum (thirteen total), with no models or evaluated-PR writes.


Before invoking the ordinary planner, qualification MUST resolve its selected
executable and optional launcher using the same production resolution/validation
helpers and verify their registered digests. The planner performs its own version
probe before returning a prepared plan, so post-preparation checking alone is too
late. Preserve the unchanged ordinary planner and its final invocation/version/
profile proof. Add two actual-planner controls: an admitted runtime prepares, and
a mismatched executable that the old version probe ran is rejected before probe
execution. Use the real resolution/validation/version ports and only a controlled
workspace; no model calls, research ceilings or production settings are added.

### Bootstrap admission stays outside the checkout — #970, 2026-11-20

This amendment removes checkout-receipt authority from the preceding bootstrap
contract. A self-consistent `.qualification-admission.json` MUST NOT establish
that the independently reviewed bootstrap executed. No qualification driver may
read that file to obtain execution authority or attach bootstrap provenance.
Direct corpus, normal-flow, launcher, scheduler and review-slot CLIs MUST refuse
before importing any checkout helper, including when such a receipt is present.
The operator's reviewed Git blob and independently selected digests remain the
trust anchors; this change adds no independent host or human-review attestation.

The external bootstrap authenticates and materializes the reviewed closure as
above, then installs immutable process-local context and calls the admitted
module in that same process. There MUST be no internal worker CLI or IPC message
that initializes context from caller-selected proof fields. Each nested scheduler
or review process MUST enter the complete public bootstrap validation and private
materialization with the same independently selected plan/bootstrap pins. Its
private source/dependencies and fixed driver inventory are checked before import.
The closure permits launcher-to-scheduler and scheduler-to-review-slot spawning;
a review slot MUST receive and verify the exact parent independent corpus gate.
Neither an IPC parent nor a serialized checkout object authorizes admission.

The ordinary public modes remain corpus/full-review/normal-flow. The same launch
also admits full-review-runner with one campaign argument and review with campaign,
checkout, subject ID, repetition and output arguments. Unknown modes/argument
shapes fail before materialization. These paths require all explicit reviewed
plan/bootstrap identities and the complete source/runtime proof, including for a
direct invocation; they are no admission shortcut. Reviewed digest selection and
the trusted operator/host remain external prerequisites, without a new claim of
independent human-review or host attestation.

```mermaid
flowchart LR
  A[Reviewed external bootstrap and explicit pins] --> B[Verify plan and immutable closure]
  B --> C[Private source and dependency proof]
  C --> D[Repeat private-byte and runtime checks]
  D --> E[Install process-local context and call driver]
  E -->|nested process with same explicit pins| A
```

Text equivalent: independently checked external code admits the closure, copies
and verifies the private bytes, then imports a driver in that same process. Each
nested process repeats the complete launch. The removed internal worker endpoint
rejects both a direct call and an arbitrary IPC-connected parent before imports.

Normal CLI selection, verifier profiles, cohort/order/retry policies, explicit
signals and existing scoring/latency gates are preserved. Parent cancellation
continues to reach the worker; its interrupted exit and cleanup remain observable.
No consumer option, production setting or research timeout/turn/read/token cap is
introduced. Existing frozen evidence requires its original historical drivers;
future measurements require the new exact driver identities and preregistration.

Additional numeric budget: **seven deterministic security/lifecycle cases**, making
**20 bootstrap cases and 194 combined shadow controls**. Two cases reproduce the
old real verifier accepting a fabricated receipt and a direct runner importing a
checkout helper, then verify rejection. One rejects the removed worker entry without IPC. One executes the frozen f583
bootstrap with an arbitrary IPC parent, proves its former admission, then verifies
current rejection. Two exercise the complete nested launch, including exact corpus
campaign propagation and private verifier mutation rejected before import. One sends SIGTERM after synthetic-worker readiness and
checks its interrupted exit and output. Its bounded fixture cleanup applies only
to that owned model-free test, never an investigation. Existing source/runtime,
normal-flow and independent-corpus controls remain required; no model calls or
evaluated-PR writes are needed for these controls.

Acceptance requires all seven controls, the actual relative-lab zero-candidate
journey and complete combined controls to pass. Preserve the old bypass, failed
fixture attempts and successful outputs byte-exactly. Update operator guidance,
catalog evidence and Graphify; run specification/docs validation and the complete
required build/Jest/lint hook. Report native review/checks for the newly published
SHA separately. Neither a local pass nor an earlier SHA's review qualifies a profile.


### Pinned executable version health probe — #970, 2026-11-20

The admitted executable's `--version` health probe MUST fail closed after the
same fixed 15,000 ms operational timeout as the ordinary production version reader.
It MUST use SIGKILL for that probe process so handling SIGTERM cannot keep the
synchronous caller blocked. Executable/optional-launcher digest admission remains
before execution; successful version text must still match the reviewed runtime.
Timeout leaves qualification unstarted and propagates a preflight error rather
than a clean model verdict. No retry is implied; preserve its attempt/output.

This rule applies only to executable metadata before a model is called. It MUST
NOT impose a time, turn, token or read limit on investigation, trim a verdict,
change cohort/order/retry policies, or replace explicit operation cancellation.
Production source and existing ordinary-planner behavior remain unchanged. The
fixed health rule is not a new consumer option or plan-controlled override.

Additional numeric budget: **two real-process runtime cases**, making 17 focused
runtime cases and 196 combined controls for this #970 revision. That historical
total excludes the eight #972 cancellation controls specified below. A byte-admitted direct CLI and an optional
launcher both enter --version and stall; the launcher also handles SIGTERM without
exiting. Each MUST yield ETIMEDOUT, leave no live fixture CLI and dispatch no model.
Owned test-process cleanup is 30 seconds and never constrains an investigation.
Run these assertions against the previous code first and retain the causal
failures, then the corrected results. Existing fast success, changed-byte refusal,
20 bootstrap cases and explicit cancellation remain required. Update operator
guidance/catalog, run specification/docs validation and Graphify, and pass the
complete mandatory hook plus actual final-head native checks/review.

### Authenticated normal-flow cancellation — #972 integration, 2026-11-20

The normal-flow qualification runner MUST retain #970's complete external
bootstrap, committed plan, physical source/dependency and executable admission
before application imports. Its existing cancellation signal MUST also reach
the ordinary review operation, detector and verifier. An interrupted operation
MUST remain `interrupted`, never ordinary successful completion or a completed
verification receipt. Canceling an experimental verifier arm MUST prevent its
inherited comparison from starting. No investigation deadline or new public
configuration is introduced.

The terminal ledger and external bootstrap exit agree: `completed` exits 0,
`interrupted` exits 130 and `failed` exits 1. A provider error without an explicit
cancellation remains a failure; it cannot be converted into cancellation or a
successful process merely by moving execution into the bootstrap.

```text
Reviewed external bootstrap -> committed fixture plan and complete admission
  -> actual runner -> ordinary operation -> completed / interrupted / failed
```

The deterministic test supervisor MAY commit a disposable synthetic source and
plan with an explicitly pinned controlled-provider wrapper appended to the
unchanged actual runner. The public bootstrap MUST authenticate that complete
fixture driver before importing it. This test construction grants no new
production admission endpoint, callback, environment bypass or authority from a
checkout receipt. Relative-lab controls use the same committed fixture contract,
including when current package/driver changes are not yet in the delivery HEAD.
These are synthetic controls, not a corpus measurement, qualification result or
independent host attestation.

Minimum **eight distinct normal-flow controls**: five explicit interruption
boundaries (before detection, during detection, between preparation and
verification, during verification and after provider interruption), one
uninterrupted completion, one non-cancellation provider failure with process
exit 1, and one canceled experimental arm that never starts its inherited arm.
These eight additions increase the combined suite from 196 to **204 controls**
on this amendment's reviewed base; totals in earlier dated amendments describe
their own revisions, and other independently integrated controls remain additive.
The first seven MUST exercise the public bootstrap and actual ordinary
operation with fail-on-write SCM and a CLI that permits only its version probe.
Retain committed fixture identities, pending requests, terminal results, process
exits and empty write inventories. Preserve the prior seven-case logs, the
combined uncommitted-plan failures and the causal failed-review/exit-0 control.
Update testing guidance, the #972 evidence README and catalog paths together;
run focused/full shadow, specifications, documentation, graph and ordinary
repository verification before integrating the final exact delivery head.

## Accepted status-writer dispatch acknowledgment (#976)

This bounded correction is submitted for review with #976. It does not prove
installation on the trusted default branch; #977 owns that separate, explicitly
authorized operation. The existing worker still authenticates the producer,
comparison, policy and current native evidence before serialized publication.

An accepted dispatch can omit `workflow_run_id`. The caller MUST correlate that
operation without blindly repeating its POST or adopting a merely recent run.
The infrastructure acknowledgment adapter derives `operation` as SHA-256 of the
exact encoded version-1 handoff, including producer run/attempt, kind, comparison,
policy and any verified body. The source-only workflow accepts this internal
string input and includes it in its native run title. Progress wakes prefix
the digest with their native observation sequence. The later #1057 correction
limits this to the first progress dispatch per producer attempt; subsequent
observations remain visible in the native Check. The worker recomputes the
digest from its actual handoff before any provider read; a missing or forged
correlation is skipped and the Action publishing step fails. It grants no publication
authority and is not an independent attestation of executable producer code.
No public Action option, consumer template or model-investigation bound changes.

```mermaid
flowchart LR
  H[Validated handoff] --> P[One dispatch POST]
  P --> D{Run ID returned?}
  D -->|yes| V[Validate exact worker and publishing step]
  D -->|no| L[Read complete correlated run listings]
  L -->|one exact match| V
  L -->|none, foreign, ambiguous or unavailable| K[Keep verified card and Check fallback]
  V -->|successful publication| R[Existing receipt may proceed]
```

In words, the direct ID remains the ordinary path. Missing-ID recovery reads the
workflow identity and the authenticated producer's creation time/attempt, then
searches that workflow on the same repository/default ref. A match requires the
full operation title, repository, workflow ID/path, event, branch, first worker
attempt and a creation time no earlier than the origin. Enumerate up to ten pages
of 100 unique runs and require a consistent complete count before adopting one
match. A truncated, repeated, inconsistent or ambiguous listing is unresolved.
Progress wakes use a 30-second lookup window; terminal publication shares one
seven-minute deadline across inventory visibility, queued run identity and writer
completion. Both poll inventory every 500 ms. A 401/403 or invalid identity fails closed. These fixed bounds
apply only to short acknowledgment reads. They impose no verifier research
cutoff, token budget, turn count or read quota.

The adapter remembers a submitted operation within its producing attempt and
shares an in-flight acknowledgment between duplicate callers. A lost POST
response or a subsequent lookup failure never permits another POST for that
operation in that adapter. Retrying acknowledgment repeats reads. This is not a
durable exactly-once protocol across arbitrary process restarts. A native rerun
has a different producer attempt and therefore a different handoff identity;
ordinary worker source/attempt fences continue to apply.

Even a directly returned ID MUST match the expected native title, repository,
workflow path/ref/event and first worker attempt before its one successful
publishing job/step can acknowledge completion. A queued accepted run may expose
a provisional title; the adapter waits within its existing seven-minute writer
window for the exact correlation title and never treats that provisional value
as publication. Failure leaves the last verified
comment and existing Check/Job Summary authoritative, performs no unqueued card
fallback and issues no completed publication receipt. Operator guidance is:
“Publication acknowledgment unavailable. Inspect the native writer run and retry
acknowledgment; the previous verified review remains available.” This adds no
locale-specific status-card text; diagnostics remain technical detail.

Rollout requires reviewing the matching adapter and source workflow together and
then installing that exact workflow on trusted default under #977. An old writer
that lacks operation correlation cannot satisfy this recovery contract. A
prepared PR, develop merge or fake-provider control does not demonstrate an
installed writer. Keep production verification disabled throughout.

The test budget is **13 new dispatch declarations / 18 controlled-provider
rows**, plus one worker declaration covering missing/forged correlation (two rows), plus the seven existing dispatch controls and existing publication/policy
integration suites. Distribution: unique accepted 204, absent match, ambiguity,
four foreign-identity dimensions, missing permission, transient workflow/origin/run-list read failures,
read-only retry after acceptance, foreign direct ID, later-page match, incomplete
listing, lost-response/concurrent retry, replaced origin attempt and distinct/replayed
progress sequences. Assert POST
counts, selected run, absent acknowledgment on failures, and the existing
preserved-card/no-receipt behavior through the actual publication workflow.
All endpoints are fake; no real secrets or GitHub writes occur.

Acceptance requires that matrix, targeted publication integration, workflow,
typecheck, build/bundle, architecture, coverage, documentation and specification
checks at the delivered SHA. Register the adapter in the existing capability
catalog, regenerate its view, and update failure/retry guidance. Keep historical
pilot artifacts and all qualification gates unchanged. Primary API behavior is
specified by [GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event),
[workflow runs](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)
and [native run names](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#run-name).

### Hotfix #1043: queued terminal writer after default-branch installation

- Status: implementation delta to the retained review-state contract.
- Date: 2026-12-12. Owners: Copilot maintainers.
- Scope: accepted terminal dispatch acknowledgment on the installed trusted writer; no change to model analysis, finding policy, authority or publication bytes.
- Review gates: trust boundary, deterministic races, generated bundle, full CI, native same-head status recovery.
- Open decisions blocking readiness: none.

The public PR #1042 review completed analysis but returned `provider.unavailable` three times, while the terminal writer dispatch accepted during the PR run later started after that run had closed and rejected its own authority. Progress dispatches succeeded. The sender's publication phase lasted about four seconds although its terminal writer window is seven minutes. The exact unresolved subcase may be delayed run-list visibility or a provisional queued run title; both are tested and the same exact-operation fence remains required. Earlier failed runs remain failed and the most recent verified card, if any, remains the only verified review.

```text
PR review -> one terminal dispatch -> accepted run becomes visible -> exact worker writes card -> sender accepts exact completed job
                  | delayed/queued          | foreign/ambiguous/stale                  | failure/timeout
                  v                         v                                           v
            wait within bounds         no adoption/no write                     Check remains failed
```

Text equivalent: the sender issues one dispatch, waits for the accepted run to appear, then waits for its exact correlated workflow/job/step before marking the review complete. A delayed or queued writer stays pending. Wrong identity, ambiguous inventory, stale comparison, denied permission, worker failure or expired bound leaves the Check failed and the previous verified card unchanged. The operator inspects the linked native writer and rechecks the same PR head after the fault is corrected. Cancellation or a newer head still stops publication under the existing guards; no automatic replay is introduced.

The infrastructure acknowledgment adapter owns inventory polling, run metadata and the one-POST rule. The dispatcher owns the finite wait for the exact worker job. The pure status-card policy, application reconciliation use case, semantic ports, trusted default workflow and presentation stay unchanged. No producer callback, untrusted PR text, model output or workflow variable may assert that a provisional title is valid. The worker must still revalidate origin run/attempt, repository, branch, PR head/base, policy, canonical card and current native evidence immediately before its only write. The sender must still require the exact correlated title and successful `Publish canonical comment` step. Existing architecture/import and workflow contract validators remain applicable.

No new configuration, secret, permission, persistent schema or migration exists. The 30-second progress lookup and shared seven-minute terminal publication window are fixed safety bounds, not project knobs or model-investigation limits. A native rerun is a new attempt; the adapter never repeats a POST for an accepted operation within one attempt. Rollback restores the previous sender and leaves the historical failures intact. Rollout requires publishing the reviewed hotfix on trusted `master`, then a native same-head recheck on an ordinary PR. A local fake-provider test or a hotfix PR by itself does not demonstrate installation.

The existing PR card, Check and Job Summary are the UI. Representative states: pending — “Review in progress · Waiting for the trusted status writer; no action required”; blocked — “Review failed · Publication acknowledgment unavailable; inspect the native writer run and recheck this head”; complete — “Review complete · Current head verified”. The pending view retains the previous verified review, and a failure never displays a new verified result. These are semantic examples, not new strings or a new comment. Existing English/Spanish localization, text links, headings, narrow-screen readability, sanitization and one-card notification budget remain in force.

| Area | New distinct cases | Acceptance |
| --- | ---: | --- |
| Adapter replay and eventual visibility | 1 | The run appears after more than 30 seconds of complete listings; one dispatch and one exact completed writer acknowledge it. |
| Queued direct-ID metadata | 1 | A provisional queued title becomes the exact title before completion; no early receipt and one dispatch. |
| Existing security, failure and integration matrix | 0 new | Wrong/ambiguous/incomplete runs, foreign completed title, permissions, replaced attempts, failed job step and status-card worker guards remain failing controls. |
| **Total** | **2** | Fake clock and provider; no live service, private case or real wait. |

Acceptance requires both new cases and the existing status-card dispatch/worker/policy matrix, typecheck, lint, build/bundle, documentation/specification validators, full hook and final-head CI. The native hotfix and subsequent #1042 recheck must show a completed trusted writer and current-head Review Check before #1042 can merge. Codecov must cover changed executable branches. Update `docs/bugbot/failure-scenarios.mdx` and the existing capability catalog evidence; regenerate `specs/CATALOG.md`. This delta does not qualify A→B, change #975, or erase the three failed #1042 attempts.

| Requirement | Owner | Evidence | Operator documentation |
| --- | --- | --- | --- |
| One dispatch survives delayed inventory | acknowledgment adapter | `github_bugbot_status_card_dispatch.test.ts` delayed-listing control | `docs/bugbot/failure-scenarios.mdx` |
| Provisional queued title is never a receipt | dispatcher and exact worker fence | queued-title and foreign-title controls plus writer workflow tests | same page |
| Historical failures and trust are retained | existing review policy and native workflow | final-head CI, writer run, same-head recheck and unchanged prior runs | #1043 and #1042 |

Implementation order: reproduce both races with fake clocks, change only acknowledgment and direct-ID polling, retain foreign/ambiguous rejection controls, update SDD/catalog/docs and generated bundle, run all gates, then use the official hotfix workflow and native same-head recovery. Done means exact reviewed bytes are installed on trusted default, the terminal writer acknowledges without a second POST, the status card is current for the rechecked head, and all prior failures remain inspectable.

### Bugfix #1061: explicit recheck after a managed branch sync

- Status: implementation delta to the retained review-state contract.
- Date: 2026-12-12. Owners: Copilot maintainers.
- Scope: admission of the current status-card refresh after a bot-authored branch sync. No model, approval, runner, permission, or configuration change.
- Open decisions blocking readiness: none.

PR #1055 supplied the counterexample: its managed sync correctly skipped the ordinary `pull_request` workflow. The subsequent authenticated `/copilot recheck` completed analysis, but the writer rejected the terminal handoff because it treated that skipped PR workflow as disqualifying. The source Review Check failed and the earlier failed run remains evidence. The expected operator flow is:

```text
managed sync -> native PR workflow skipped -> /copilot recheck on current head
                                            -> trusted issue-comment source run
                                            -> exact writer admission -> current status card
```

Text equivalent: a maintainer synchronizes the managed branch, then requests a recheck on the same head. The default-branch writer verifies its authenticated issue-comment source run and attempt, repository, current PR head/base, policy, verified card head, and canonical comment. If the newest native PR workflow for this comparison is completed and skipped, that explicit recheck may refresh the card. A push or other event cannot use the skipped-workflow exception; a newer active PR run, stale comparison, wrong source identity, or incomplete native inventory still blocks publication. The sender still requires the exact successful writer job before completing its Review Check. No failed run is reclassified as successful.

The PR card, Review Check, and Actions runs are the UI: while rejected, the Check reports a publication failure and the last verified card remains; after a valid recheck, the current-head card and Check become authoritative. No new text, navigation, localization, or persistent state is introduced. The change is confined to the GitHub adapter admission rule; the domain publication policy, application port, and single-writer boundary remain unchanged. Trusted default must receive the reviewed code before a live recheck can prove the repair; a PR branch alone does not install it.

The new test budget is two distinct cases: one current issue-comment recheck with a skipped native PR run must update the card, and one non-recheck source with the same skipped run must be rejected. Existing workflow tests continue to cover exact run/attempt, head/base/policy, complete pagination, active review, and partial conversation evidence. Acceptance requires these tests, typecheck, lint, build/bundle, specification and documentation validators, full local hook, final-head CI, and a live same-head recheck after trusted-default installation. Update the operator failure guide and catalog evidence in the same change; rollback restores the old admission rule and leaves the failed source/writer runs visible.

## Proposed change: Pin current-head Bugbot findings on replacement lines with both diff sides

- Status: Draft
- Catalog capability: bugbot-review-state-reconciliation

### 1. Executive summary

This delta changes candidate pinning for ordinary findings on the current pull request head. When an exact changed-line location has both LEFT and RIGHT sides at the same line number, pin the RIGHT location as one immutable candidate and pass it to the verification port. Keep LEFT for an exact deleted-only location. Missing or stale location identity remains inconclusive, and historical resolutions retain their separate base-comparison semantics. The retained contract is in `specs/bugbot-review-state-reconciliation.md`.

### 2. Problem, current behavior, and evidence

Issue #1018 reports that the frozen #975 paired campaign’s five positive replacement-line controls were each invalidated across three repetitions before verification: the ordinary detector found the exact changed line, but pinning treated its same-number LEFT and RIGHT locations as ambiguous. The reported result was inconclusive and the verification port was not called. The requested correction is limited to pinning: choose the exact RIGHT current-head location for an ordinary replacement finding while preserving fail-closed behavior for absent or stale locations and the distinct historical-resolution comparison. The issue reports zero evaluated-PR write attempts and that production verification remains disabled. Its campaign measurements and source revision are issue-provided claims; this selected tree does not independently establish them. The owner currently records the opposite same-line ambiguity behavior in `specs/bugbot-review-state-reconciliation.md`.

### 3. Actors, surfaces, and terminology

The affected actors are maintainers and operators reviewing Bugbot findings on pull requests, and the application path that pins a candidate before verification. A location consists of the changed file, line, and diff side (`LEFT` or `RIGHT`). For ordinary current-head findings, RIGHT identifies the current-head line; LEFT identifies the prior-side line. A candidate is the frozen location supplied to verification. Historical resolution means a finding resolved against prior content and continues to use its base-comparison semantics. The existing observation entrypoint is declared in `src/application/usecases/steps/commit/bugbot/observe_bugbot_shadow_verification.ts`; the verification port contract is declared in `src/application/ports/bugbot_shadow_verification_ports.ts`.

### 4. Goals, non-goals, and fixed invariants

**Goals**

- For an ordinary current-head finding on an in-place replacement, select the exact RIGHT location when LEFT and RIGHT locations share line number N; freeze that candidate and pass it to verification.
- For an ordinary finding on a deleted-only changed line, retain the exact LEFT location.
- Return inconclusive when no exact changed location is available or source/head identity is stale.
- Preserve historical resolutions’ separate base-comparison semantics.

**Non-goals and fixed invariants**

This delta addresses only candidate location selection. It does not change source integrity, citation validation, write-blocking, production-verification status, or qualification thresholds. The reported independent baseline and latency failures remain outside this issue’s scope. The candidate stays immutable through investigation; a location-selection failure must not be presented as a verified result.

| Requirement | Behavior |
| --- | --- |
| SDD-I1018-U1-R1 | For an ordinary finding on the current head where an in-place replacement has exact LEFT and RIGHT locations with the same line number, pin the exact RIGHT location as one immutable candidate and pass it to the verification port. |
| SDD-I1018-U1-R2 | For an ordinary finding on a deleted-only changed line with an exact LEFT location, pin the LEFT location. |
| SDD-I1018-U1-R3 | Return an inconclusive result when an ordinary finding has no exact changed location or its source/head identity is stale. |
| SDD-I1018-U1-R4 | Preserve historical resolutions’ separate base-comparison semantics. |

### 5. Current versus proposed product journey

The retained owner describes the current review and reconciliation journey. This delta changes only how an ordinary finding is pinned for shadow verification on a pull request’s current head.

| Stage | Current behavior described by this delta | Proposed behavior | User/operator effect |
|---|---|---|---|
| Ordinary finding on a current-head replacement | Exact LEFT and RIGHT diff locations at the finding’s line are treated as ambiguous; no candidate reaches verification. | Pin the exact RIGHT location as one immutable candidate and pass it to the verification port. | The finding can be investigated against the current head instead of becoming inconclusive solely because both diff sides share a line number. |
| Ordinary finding on a deleted-only line | An exact LEFT location identifies the changed line. | Pin the LEFT location. | The investigation retains the deleted-side anchor. |
| Missing or stale location identity | No exact changed location, or a mismatch between the pull request head and the pinned source identity, prevents a candidate from being pinned. | Return inconclusive without calling the verification port. | The system fails closed and does not present an ungrounded verification result. |
| Historical resolution | Uses separate base-comparison semantics. | Preserve those semantics; the RIGHT preference applies only to ordinary current-head findings. | Historical comparisons are not silently reinterpreted as current-head checks. |

These outcomes refine the existing immutable candidate flow in `specs/bugbot-review-state-reconciliation.md`. The observable cases are defined by `inventory1-C01: Given an ordinary current-head finding for a replacement with exact LEFT and RIGHT locations at line N, the verification port receives one immutable RIGHT candidate.`, `inventory1-C02: Given an ordinary finding for a deleted-only changed line with an exact LEFT location, the pinned candidate retains the LEFT side.`, `inventory1-C03: Given an ordinary finding with no exact changed location or a stale source/head identity, verification returns inconclusive.`, and `inventory1-C04: Given a historical resolution, pinning retains its separate base-comparison semantics.`

### 6. Functional behavior and state model

For ordinary findings on a pull request, candidate pinning MUST first establish a canonical source head, a matching current pull-request head, a nonempty file and hypothesis, and a positive safe-integer line. It MUST then inspect the exact diff locations for that file and line. If that changed line has an exact RIGHT location, pin RIGHT even when an exact LEFT location also exists at the same numeric line. If it has an exact LEFT location and no RIGHT location, pin LEFT. Do not manufacture an anchor from a nearby line or from a location on another file.

The candidate passed to the verification port remains a single immutable value containing the finding identity and hypothesis, repository and pull-request identity where applicable, canonical head SHA, and exact path, line, end line, and side. An end line is retained only when it is a safe integer at or after the start line and has a matching location on the selected side; otherwise pin the start line alone. A missing exact changed location or a stale source/head identity yields an inconclusive observation and the verification port is not called. Preserve the existing historical-resolution path, including its base-comparison eligibility and LEFT-side comparison behavior.

The current implementation of `pinCandidate` in `src/application/usecases/steps/commit/bugbot/observe_bugbot_shadow_verification.ts` rejects a line when its matching locations contain both sides, then builds an immutable anchor and candidate. `BugbotShadowCandidate` and `BugbotShadowVerificationPort` are declared in `src/application/ports/bugbot_shadow_verification_ports.ts`. The delta replaces the ordinary-finding ambiguity rule with deterministic RIGHT preference while retaining fail-closed identity and location checks. Verification outcomes and downstream publication remain governed by the retained owner; this change does not convert an inconclusive verification into a confirmed finding or relax source integrity, citation validation, write-blocking, or qualification thresholds.

### 7. User-facing configuration

No new user-facing configuration is introduced. Side selection is a correctness rule: it MUST NOT be configurable. The existing shadow-verification settings, dry-run behavior, historical comparison controls, and fixed safety limits remain as defined in the immutable owner. Invalid or incomplete ordinary current-head locations continue to fail closed as inconclusive; callers cannot override the selected side or supply an arbitrary source/head identity.

### 8. Clean Architecture design

Keep the change within the existing application candidate-pinning boundary. `observeBugbotShadowVerification` in `src/application/usecases/steps/commit/bugbot/observe_bugbot_shadow_verification.ts` coordinates candidate creation and calls the semantic `BugbotShadowVerificationPort`; the port contract and immutable candidate value are declared in `src/application/ports/bugbot_shadow_verification_ports.ts`. Diff-side selection remains provider-neutral policy over the already-loaded review context. Do not move lifecycle or publication policy into the provider adapter, widen the port to provider DTOs, or change verifier responsibilities.

The pinning policy must remain deterministic and mutation-free. Its acceptance evidence must cover both-side same-line replacement selection and LEFT-only deletion selection, plus missing-location and stale-head fail-closed behavior and historical-resolution semantics. Existing baseline coverage includes base-purpose cases in `src/application/usecases/steps/commit/bugbot/__tests__/observe_bugbot_base.test.ts` and ordinary missing-anchor and side-bound end-line behavior in `src/application/usecases/steps/commit/__tests__/bugbot_review_lifecycle.e2e.test.ts`; these do not by themselves establish the new replacement-line behavior. The concrete project validation invocation and its full specification/catalog verification scope are not established here; require the applicable checks and recorded outcomes without treating a declaration or structural check as executed acceptance.

### 9. UI/UX and content contract

This delta changes candidate selection for ordinary current-head findings; it does not change the existing Bugbot review-state surfaces or their rendering contract in `specs/bugbot-review-state-reconciliation.md`.

When a finding has exact changed locations on both LEFT and RIGHT at the same line number, pin the exact RIGHT location as the single immutable candidate. A deleted-only exact LEFT location remains LEFT. No exact changed location or stale source/head identity remains inconclusive. The selected candidate is frozen before verification and is passed unchanged to the verification port; later evidence cannot retarget it. Historical resolutions continue to use their separate base-comparison semantics.

Operator-facing results must distinguish a candidate that was pinned and sent for verification from one that remained inconclusive. They must not imply that a finding was resolved merely because pinning succeeded. Keep the existing information hierarchy, accessibility, localization, and sanitized technical-detail rules.

### 10. Failure, recovery, and cleanup

| Condition | Impact and retained facts | Recovery |
|---|---|---|
| Exact same-line LEFT and RIGHT replacement locations | Pin the RIGHT location once and pass that immutable candidate to the verification port. | Verification proceeds against the frozen candidate; it cannot be changed during investigation. |
| Exact LEFT location on a deleted-only changed line | The candidate retains the LEFT side. | Continue verification using that candidate. |
| No exact changed location, or stale source/head identity | Return inconclusive; do not call verification with a guessed or stale candidate. | Preserve the inconclusive outcome for a later valid observation; no automatic retargeting. |
| Historical resolution | Current-head replacement selection does not redefine historical base-comparison evidence. | Apply the existing historical semantics. |

A failure or inconclusive result must not claim verification occurred when the port was not called. Preserve the existing cleanup and recovery behavior for already durable Bugbot state; candidate pinning itself introduces no provider mutation.

### 11. Security, permissions, and privacy

Candidate selection must use validated exact diff locations and the established source/head identity checks. Prefer RIGHT only for an ordinary current-head finding with exact same-number LEFT and RIGHT locations. Keep LEFT for an exact deleted-only location. Missing, malformed, or stale location evidence fails closed as inconclusive; do not synthesize a location, weaken source integrity, or allow candidate content to direct provider operations.

The frozen candidate is immutable through investigation. Preserve existing permission boundaries, write-blocking, citation validation, secret redaction, and untrusted-input handling in `specs/bugbot-review-state-reconciliation.md`. This delta grants no additional write authority.

### 12. Observability and operational UX

The verification result must make the disposition observable: a pinned candidate was passed to the verification port, or the observation was inconclusive and verification did not proceed. Retain the source/head identity and selected side needed to audit that disposition, subject to existing privacy and redaction rules. Do not report a positive verification outcome from pinning alone.

Keep existing correlation, bounded diagnostics, and operational reporting behavior. The five positive subjects and three repetitions described in issue #1018 are campaign context, not a new operational threshold or proof of acceptance.

### 13. Compatibility, migration, rollout, and rollback

This is a bounded change to ordinary current-head candidate pinning. Existing historical resolutions retain their separate base-comparison semantics, and existing open PR state continues through the owning reconciliation contract in `specs/bugbot-review-state-reconciliation.md`.

The issue reports that the frozen #975 campaign did not qualify and that independent baseline and latency failures remain outside this delta. Do not interpret this pinning change as qualification of that campaign or as authorization to run a replacement campaign. Before a corrected 42-slot campaign, require a fresh preregistration and a new 174-case PASS, while retaining the official 174/42 qualification thresholds and all existing integrity and write-blocking constraints. No data migration or compatibility mode is specified by this delta.

### 14. Testing strategy and numeric budget

Add a minimum of **four distinct contract cases** for this delta; these are the four approved controls in the new inventory. They cover current-head replacement anchoring, deleted-only anchoring, fail-closed location and identity handling, and historical resolution semantics. Keep these cases separate from the existing owner budget and do not count them as evidence that the full qualification campaign passed.

The controls use deterministic findings, comparison sides, source/head identities, and an instrumented verification port. For a current-head replacement with exact LEFT and RIGHT locations at the same line number, assert that exactly one immutable RIGHT candidate reaches the port. For a deleted-only changed line with an exact LEFT location, assert that the pinned candidate retains LEFT. For a missing exact changed location or stale source/head identity, assert an inconclusive outcome and no verification call. For historical resolution, assert the existing separate base-comparison semantics. The retained owner contract is `specs/bugbot-review-state-reconciliation.md`; its historic verification rule must not be generalized to ordinary current-head findings.

In this SDK repository, run the focused Jest controls in
`src/application/usecases/steps/commit/bugbot/__tests__/observe_bugbot_base.test.ts`,
the related shadow suite, `pnpm run typecheck`, `pnpm run lint`,
`pnpm run generate:specifications`, and `pnpm run validate:specifications`.
The repository-wide coverage floors and changed-module gates remain in force.
Record executed outcomes; neither a command declaration nor the previous failed
campaign establishes acceptance of this change.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| current-head replacement | 1 | Observable scenarios in the case inventory. |
| deleted-only line | 1 | Observable scenarios in the case inventory. |
| fail-closed locations | 1 | Observable scenarios in the case inventory. |
| historical resolution | 1 | Observable scenarios in the case inventory. |
| Total | 4 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory1-C01 | current-head replacement | SDD-I1018-U1-R1 | Given an ordinary current-head finding for a replacement with exact LEFT and RIGHT locations at line N, the verification port receives one immutable RIGHT candidate. |
| inventory1-C02 | deleted-only line | SDD-I1018-U1-R2 | Given an ordinary finding for a deleted-only changed line with an exact LEFT location, the pinned candidate retains the LEFT side. |
| inventory1-C03 | fail-closed locations | SDD-I1018-U1-R3 | Given an ordinary finding with no exact changed location or a stale source/head identity, verification returns inconclusive. |
| inventory1-C04 | historical resolution | SDD-I1018-U1-R4 | Given a historical resolution, pinning retains its separate base-comparison semantics. |

### 15. Documentation and discoverability

Update the relevant Bugbot operator guidance alongside the contract so maintainers can distinguish an exact current-head replacement anchor from a deleted-only base anchor and understand why missing or stale identity evidence remains inconclusive. Explain that the selected candidate is frozen through investigation and that this change does not alter source-integrity checks, citation validation, write-blocking, or the official 174/42 qualification thresholds. The existing user-facing Bugbot documentation includes `docs/bugbot/verification-commands.mdx`, `docs/bugbot/failure-scenarios.mdx`, and `docs/bugbot/how-it-works.mdx`; determine the appropriate page during implementation and keep its description aligned with the retained owner and catalog evidence. No operator-page update is declared in this bounded delta’s supplied path inventory.

| Path | Change |
| --- | --- |
| specs/bugbot-review-state-reconciliation.md | update |

[specs/bugbot-review-state-reconciliation.md](bugbot-review-state-reconciliation.md)

### 16. Acceptance scenarios

1. Given an ordinary finding for the current head and an in-place replacement whose exact LEFT and RIGHT locations share line N, pin one immutable RIGHT candidate and pass it to the verification port (`inventory1-C01`).
2. Given an ordinary finding on a deleted-only changed line with an exact LEFT location, pin the LEFT candidate (`inventory1-C02`).
3. Given an ordinary finding with no exact changed location, or with stale source/head identity, return inconclusive without starting verification (`inventory1-C03`).
4. Given a historical resolution, preserve its separate base-comparison semantics while pinning (`inventory1-C04`).

These controls qualify only the candidate-pinning behavior. They do not establish campaign qualification, authorize production verification, or change the stated requirement for a fresh preregistration and a new 174-case PASS before a corrected 42-slot campaign.

### 17. Requirements traceability

The four approved requirements map one-to-one to the four concrete controls: current-head replacement selection to `inventory1-C01`; deleted-only LEFT selection to `inventory1-C02`; inconclusive handling for missing exact locations or stale identity to `inventory1-C03`; and historical base-comparison preservation to `inventory1-C04`. Each control asserts the observable behavior named by its mapped requirement; no requirement is supported solely by a broad journey or a documentation check.

Retain the existing owner and its cases as references; do not redefine or rename them. Keep publication constraints in the existing invariant and validation evidence. Before publication, run `pnpm run generate:specifications` after catalog metadata changes and `pnpm run validate:specifications` after the SDD/catalog change. Verify internal and cross-document consistency and reciprocal catalog ownership, paths, and evidence against the generated view. The catalog is evidence of registered ownership, not proof that every repository file is listed.

| Requirement | Cases |
|---|---|
| SDD-I1018-U1-R1 | inventory1-C01 |
| SDD-I1018-U1-R2 | inventory1-C02 |
| SDD-I1018-U1-R3 | inventory1-C03 |
| SDD-I1018-U1-R4 | inventory1-C04 |

### 18. Implementation sequence

1. Update the retained candidate-pinning rule so an ordinary current-head finding with exact LEFT and RIGHT diff locations at the same line pins one immutable RIGHT anchor and passes that candidate to the verification port.
2. Preserve exact LEFT anchoring for deleted-only changed lines, fail closed with an inconclusive result when the changed location is not exact or source/head identity is stale, and retain historical resolutions’ separate base-comparison semantics.
3. Add focused controls for the replacement, deletion, fail-closed and historical behaviors. The instrumented verification port must show that a replacement produces exactly one RIGHT candidate; exercise immutable candidate retention and stale-identity rejection without weakening source integrity, citation validation, write-blocking or qualification thresholds.
4. Review the effective SDD, its reciprocal catalog ownership/evidence, and operator-facing guidance together. Resolve any mismatch before publication; do not infer acceptance from inventory counts alone.

### 19. Definition of Done

The delta is complete when all of the following observable outcomes hold:

- Ordinary current-head findings on same-number LEFT/RIGHT replacement lines pin one immutable RIGHT candidate and deliver it to the verification port.
- Deleted-only changed lines retain their exact LEFT anchor. Missing or inexact changed locations and stale source/head identity return inconclusive without verification. Historical resolutions retain their separate base-comparison semantics.
- Focused acceptance evidence covers each behavior above, including the port input and candidate immutability. Existing source-integrity, citation-validation and write-blocking protections remain intact; official 174/42 qualification thresholds are unchanged. A passing count or structural inventory check alone is not semantic acceptance.
- The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths and evidence agree with the generated view.
- Operator documentation and catalog evidence reflect the accepted contract, with reviewable evidence for their consistency with this owner. The supplied target names only the existing owning SDD; any additional changed-file declaration must be supported by the applicable inventory and source evidence.
- No corrected 42-slot campaign is treated as qualified without fresh preregistration and a new 174-case PASS. The reported #975 failures also included independent baseline and latency failures; this delta addresses only the demonstrated pinning defect.

### 20. References and decisions

This is a bounded update to the immutable retained owner, `specs/bugbot-review-state-reconciliation.md`; its existing contract and case inventory remain in force except for the ordinary current-head replacement-line pinning rule described here. The concrete implementation context in the selected source includes `src/application/usecases/steps/commit/bugbot/observe_bugbot_shadow_verification.ts` (`pinCandidate`) and the invocation path in that file (`observeBugbotShadowVerification`). The existing base-purpose controls are in `src/application/usecases/steps/commit/bugbot/__tests__/observe_bugbot_base.test.ts`. These citations describe the selected tree, not proof that the proposed delta has been implemented or accepted.

Decision: when an ordinary current-head finding has exact same-number locations on both diff sides, choose RIGHT as the current-head anchor. Keep LEFT for an exact deleted-only location. Missing/inexact locations and stale source/head identity remain inconclusive, and historical resolutions retain their distinct base-comparison semantics. The frozen candidate remains immutable through investigation.

This SDK repository declares and executes its own maintenance commands: `pnpm run generate:specifications` after catalog edits and `pnpm run validate:specifications` after specification edits. Focused Jest controls and related shadow, type, lint, and coverage checks supply implementation evidence. Record their outcomes for the final source revision; command declarations alone do not prove acceptance. Issue context: https://github.com/vypdev/copilot/issues/1018.

## Status-writer queue correction (#1057)

On [PR #1055](https://github.com/vypdev/copilot/pull/1055) and
[PR #1056](https://github.com/vypdev/copilot/pull/1056), the analysis and
finding reconciliation completed, but multiple accepted progress jobs waited
in the shared status-writer queue ahead of the terminal job. The terminal
producer reached its existing seven-minute acknowledgment bound and reported
`provider.unavailable`. After the stale writer queue was cleared, one bounded
rerun of each unchanged source revision completed. This is a publication queue
defect, not evidence that the model failed; retain the failed and successful
native runs as separate observations.

The first #1057 implementation limited outstanding progress writers to one,
but [PR #1058](https://github.com/vypdev/copilot/pull/1058) still had a second
progress writer queued ahead of its terminal writer after the first completed.
That source review reached the same acknowledgment bound. Preserve this failed
native attempt and the earlier local pass; it rules out “one outstanding” as
a sufficient fix under the observed runner load.

A second #1058 attempt dispatched only one progress writer, which completed
before the terminal dispatch. Nevertheless, the terminal writer remained queued
on the occupied Linux `codex` pool until after the producer's seven-minute
window had elapsed. When it finally started, it correctly rejected the stale
producer with “No current Bugbot status card publication was authorized.” This
failed attempt shows that coalescing cannot guarantee runner capacity. Preserve
the failed producer and writer runs; neither is a successful review receipt.

The infrastructure dispatcher MUST dispatch at most one progress writer for
the entire producer attempt, even after that writer completes. It loads the
latest native observation when it runs; later progress remains available in
the native Check and Job Summary rather than queuing another card edit. A lost
dispatch response also cannot cause a second progress POST. Terminal publication remains
independent and MUST still obtain its exact successful writer job and publish
step within the existing finite acknowledgment window. This change adds no
runner privilege, provider investigation limit, public configuration variable,
or new approval authority.

```mermaid
flowchart LR
  O[New progress observation] --> Q{Progress already dispatched this attempt?}
  Q -->|yes| S[Keep native Check current]
  Q -->|no| W[Dispatch one progress writer]
  T[Terminal result] --> A[Dispatch terminal writer and await exact acknowledgment]
```

In words, all later progress observations coalesce into the native Check;
the terminal result always follows its separate authenticated handoff. A
maintainer sees the latest native Check while the card is pending. On a
successful terminal write, the card shows the verified result and the Review
check may pass. If the bounded acknowledgment still fails, the previous
verified card remains and the Review check fails; it must not become an
approval input. Operators inspect the linked status-writer run and retry the
same head after the queue or writer fault is resolved. No migration of
historical cards or private review evidence is needed.

If the exact admitted terminal run remains `queued`, `waiting`, `pending`, or
`requested` when the bound expires, the application MUST report a distinct
queued-writer diagnostic. A missing, foreign, ambiguous, failed, or running
writer retains the generic publication failure; neither state may complete the
Review Check. The adapter owns the GitHub status mapping, while the application
owns the semantic failure and the English/Spanish message. No provider DTO or
credential crosses that port. The queued view reads, for example:

> **Review incomplete:** The trusted Bugbot status card writer is still queued.
> Inspect the writer run and retry this PR head after runner capacity returns.

The diagnostic changes the operator's next action, not the publication or
approval decision. A later successful writer cannot retroactively turn the
failed source attempt into a valid Review receipt.

The native Review Check MUST preserve a semantic error code from the
presentation layer. A queued terminal writer uses
`workflow.status-card-writer-queued`; a source comparison rejected before
dispatch uses `workflow.status-card-source-unverified`; another failed
status-card publication uses `workflow.status-card-publication-failed`; and a failed historical
review-summary update uses `workflow.review-presentation-failed`. Missing
verified presentation evidence uses `validation.evidence-unavailable`, while
a finding mutation retains its own sanitized provider code. No completed
analysis is described as a failed model invocation merely because a later
presentation write failed. The existing Check remains failed and the last
verified card remains authoritative in every case. The published error
contains the operation and next action without private finding content or
provider response text.

Test budget: **six new deterministic controls**: four dispatcher controls covering queued
progress with independent terminal success, no later POST even after writer
completion or unavailable lookup, lost dispatch response, and concurrent
progress wakes; one adapter control for an exact terminal run still queued at
the bound; and one application control for the localized fail-closed diagnostic. Add
**four semantic contract assertions** for queued writer, other card failure,
review-summary failure, and sanitized end-to-end finding failure. Retain the
existing 27 dispatch controls and publication integration checks. Acceptance
requires one progress POST per attempt regardless of writer state, no
duplicate POST after an uncertain acceptance, and exact
terminal job/step acknowledgment. Run focused Jest, type/lint/build and the
repository verification hook at the delivered SHA; validate this SDD and its
catalog view. Update `docs/bugbot/failure-scenarios.mdx` with queue diagnosis
and recovery, then observe at least one native PR review before calling the
operational defect resolved. The fixed code cannot guarantee a terminal writer
starts when unrelated runner capacity remains unavailable beyond seven minutes;
that state still fails closed. The separate runner-capacity fault remains open
for operational recovery and an explicitly reviewed placement decision; no
writer trust boundary or runner privilege changes in this correction.

### Bug #1064: pin the live target for ordinary published PR reviews

A PR can retain a stored `baseSha` after `develop` advances. The observed
ordinary #1058 run completed the analysis, published progress, then failed
`workflow.status-card-publication-failed` before any terminal writer was
dispatched. With verification authority disabled, the ordinary context loader
did not request `baseRefSha`; the trusted terminal adapter independently read
the live target and rejected the fallback to the older stored `baseSha`.
Treat that as a missing source comparison, not as a model failure.

```mermaid
flowchart LR
  P[PR stored base and head] --> L[Read live target before analysis]
  L --> A[Analyze the pinned PR revision]
  A --> T[Terminal adapter rereads PR and live target]
  T -->|same identities| W[Dispatch trusted writer and await exact receipt]
  T -->|changed or incomplete| F[Fail Review; retain verified card]
```

For every ordinary published PR review with a valid stored base, the application
MUST pin the live target before invoking the detector. It carries the stored
PR base and live target SHA separately to the terminal adapter. A dry-run or
branch-only review does not acquire a new live-target read. The adapter MUST
continue to reject stale head, changed target, foreign repository, and missing
identity; no fallback to an unpinned base may grant publication or approval.
The public Check reports `workflow.status-card-source-unverified` when the
pre-dispatch comparison fails and `workflow.status-card-publication-failed`
for another unacknowledged card. Both give an operator action without private
finding text. The issue and PR UI link the native source and writer runs; an
absent terminal run is evidence of a pre-dispatch failure, not a clean review.

Test budget: **four new deterministic controls**: two integration controls
prove that an ordinary published PR with different stored and live base SHAs
reads the live target before the detector, while isolated dry-run does not;
an adapter control rejects missing, stale, or changed source identity before
dispatch; and a presentation control preserves the distinct public error
without provider details. Retain the existing stale-head and writer-identity
negative controls. Update this SDD, the catalog, and
`docs/bugbot/failure-scenarios.mdx`; run focused Jest, typecheck, build,
specification validation, and the complete repository hook. Acceptance also
requires a native PR review with different stored and live target SHAs to
publish the terminal card and pass on its final head before #1064 can close.

## Bug #1065: release the review runner before terminal acknowledgment

- Status — Implemented on the issue branch; final-head CI and native proof pending.
- Date — 2026-12-13.
- Owner — Bugbot maintainers.
- Scope — review publication for native PR and authenticated comment rechecks.
- Gates — publication authority, Checks/approval, runner placement, workflow generation, tests, documentation, and native replay.
- Open decisions — none in the branch design; trusted-default installation and native proof remain acceptance gates.

### Observed problem and intended result

The first native [PR #1062](https://github.com/vypdev/copilot/pull/1062)
Review at `100a689b7db9f761b69dc962dc1396c3eff5feb4` analyzed the PR but
failed `workflow.status-card-writer-queued`. Its source job ran from 00:11:44
to 00:22:56 UTC; the progress writer, dispatched at 00:13:35, started at
00:22:55, and the terminal writer, dispatched at 00:15:46, started at
00:23:24. The terminal writer then rejected its already ended source. All
times and outcomes are public in runs 49043922267, 49044460569, and
49044664135. The same head passed on attempt 2 when runner capacity was
available; the failed attempt remains failed. The existing seven-minute bound
does not guarantee progress while the source job holds the final available
runner. `queue: max` serializes card writes in FIFO order and cannot combine
with `cancel-in-progress: true` under GitHub's documented concurrency rules.

The maintainer must see **Review pending publication** after analysis, then
either a confirmed current-head result or an actionable publication failure.
No pending state may supply guarded approval or A→B authority. Optional
progress keeps the last verified card readable and cannot change the terminal
decision. The publisher stays on self-hosted runners and keeps its default
branch trust boundary, exact run/attempt/correlation, and writer job/step fence.
Model prompts, private case content, raw responses, and credentials never enter
the handoff between jobs or public diagnostics.

```mermaid
sequenceDiagram
  participant R as Self-hosted Review
  participant W as Trusted self-hosted writer
  participant A as Scoped Check acknowledger
  participant C as Review Check
  R->>W: Dispatch exact terminal handoff
  R->>C: Leave same-attempt Check pending
  R-->>A: Finish analysis job; release runner
  W->>W: Authenticate source and write current card
  A->>W: Observe exact run, job and step
  A->>C: Conclude original Check from verified outcome
```

Text equivalent: analysis dispatches one terminal operation and releases its
runner; the trusted writer publishes the current card; a separate observer
checks the exact completed writer before concluding the same Review Check.
The acknowledger has no PAT, model credentials, or comment-writing capability.
Its GitHub-hosted placement is limited to this read-and-Check operation; it
does not move the writer or the analysis. If the writer cannot run by the
observer's finite bound, the Check fails and the last verified card remains.

### State and user-facing contract

| State | Visible PR result | Next action |
|---|---|---|
| Analysis running | Review in progress; prior verified card labelled historical | None |
| Terminal queued | Review pending publication; link exact writer run; no approval | None while within bound |
| Writer confirmed | Current-head card and Review conclusion from exact receipt | Observer may evaluate guarded approval |
| Writer rejected, missing, or expired | Review failed; prior card retained; no approval | Inspect linked runs, then retry same head after fixing the cause |
| New head, canceled or superseded | Old attempt cannot conclude new-head Check | Review current head |

Representative compact card/Check text: **Pending:** “Analysis complete; the
trusted status writer is publishing this head. No action required yet.”
**Failed:** “Review incomplete: publication was not confirmed. Inspect the
linked writer run and recheck this head. The last verified result remains.”
**Complete:** “Current head reviewed; trusted status publication confirmed.”
The pending and failed states do not display a clean-result claim. Existing
English and Spanish catalogs, semantic error codes, one-card notification
budget, sanitized Markdown, descriptive links, narrow-screen readability, and
textual fallbacks remain required. No extra issue or PR comment is created.

The normal source workflow and the authenticated recheck route MUST use the
same semantic pending/confirmed/failure protocol. The analysis job MUST end
after a single accepted terminal dispatch without concluding a success Check.
The workflow MUST remain active through its dependent observer job so the
trusted writer can authenticate the source workflow while its analysis job has
released the runner. The writer MUST retain the existing current PR, source and
handoff guards; a completed foreign source or stale comparison remains rejected.
The acknowledger MUST require the pending same-attempt Review Check and confirm the exact writer workflow,
repository, branch, run, attempt, correlation title, job, and successful
publication step before concluding the original Check. Approval and the A→B
verification artifact MUST remain unavailable until that confirmation.
The PR acknowledger MUST execute a reviewed immutable full-SHA action, with
no PR checkout or local Action execution under its Checks write token. The
workflow recognizer and validator MUST reject mutable or PR-local action
references for that job. Source workflow validation MUST establish that the
pin is already an ancestor of the locally fetched protected `master` tracking
ref of the official `vypdev/copilot` remote, regardless of that remote's local
name, using a full-history checkout independent of the PR manifest. An
unavailable or foreign remote, missing history, and a PR-only commit MUST fail with an
actionable pin diagnostic before the acknowledger can be accepted. Exact
permission and environment mappings MUST ignore YAML key order while
rejecting extra fields and both dot and indexed secret-context access. The
comment runtime MUST capture the source PR head
and base in a separate authenticated step before analysis and pass them through
every native continuation. A valid final handoff head MUST take precedence in
the acknowledgment job. After authenticating the selected PR comparison and
before attempting the first live Check write, the selected head MUST be
recorded as a source-step recovery output. GitHub may accept Check creation
and lose its response; the earlier captured head
is the fallback only when no selected head output or handoff exists. This
preserves the original Check identity after a missing handoff even if a
comment review selected a later PR revision.
For comment-triggered analysis, the live Review Check MUST instead bind to the
head and base actually selected for review. The progress adapter MUST verify
that selection against the current authenticated PR identity before its first
Check write and retain the selected comparison for later observations in the
same attempt. A later push, different base, or closed PR MUST stop progress
publication; the earlier workflow capture cannot override the selected head.
Both IDs MUST accept the supported 40- and 64-character Git object formats.
The bot-authored same-repository PR route MUST also attach live progress and
the exact deferred terminal handoff to its Review Check, while suppressing any
approval receipt or generic result/configuration publication. Its Review Check
title, summary, and Job Summary MUST use the effective PR locale and the same
catalog resolution policy as other PR evidence, including explicit fallback
when a translation is unavailable.

A failed-job-only rerun of the acknowledger MUST distinguish its current
workflow attempt from the successful producer's attempt in the immutable
handoff. It MUST verify the current native run, the original Check identity,
and the original producer-bound receipt before settling that Check or uploading
its artifact. A receipt-bearing acknowledgment-only rerun cannot qualify the
original receipt for the newer native attempt required by guarded approval;
it MUST fail and settle the original Check with a specific full-Review rerun
action and `workflow.status-card-verification-receipt-stale`, without uploading
an unreadable artifact or claiming success. A
receipt-free acknowledgment retry may settle the original Check after all
writer guards pass. The retry MUST NOT dispatch a new writer. If the handoff is
missing after a PR head change, recovery MUST use the source event head or the
producer's recorded head and select at most one live Check from the original
run and an attempt no later than the current workflow attempt; the current PR
head cannot substitute for that source identity. Matching MUST accept both
supported 40- and 64-character Git object IDs for the base and head. Ambiguous
Checks fail closed.

The pending handoff is an immutable operation identity and a bounded public
evidence projection, not a second publisher or a source of independent review
authority. A repeated observer may read the same operation but MUST NOT
dispatch another writer, write a second card, or turn a failed/superseded
attempt into success. An absent, invalid, ambiguous, failed, or timed-out
writer MUST conclude the original Review Check as failure with a semantic
diagnostic. If source analysis fails before dispatch, its existing failure
path remains authoritative and no observer can manufacture success. A later
writer completion after failure cannot retroactively qualify that attempt.

The native [PR #1066](https://github.com/vypdev/copilot/pull/1066) run
`49105640156` exposed a second transition: its analysis job succeeded, its
dependent acknowledgment began, and the trusted writer read a non-active
workflow-run projection and rejected the terminal card. The failed run and
Review Check remain failed. For a terminal native handoff with an otherwise
valid run identity, the writer MAY treat a completed-success or pre-active
run projection as active only when the complete current job inventory contains
exactly the successful producer and an in-progress dependent acknowledgment,
both bound to the same head and attempt. It MUST still verify the latest native
run, current PR comparison, exact live Review Check, progress marker, and
canonical card before the sole write. Missing or queued job evidence uses the
same bounded read-only observation window; a failed source, ended
acknowledgment, wrong SHA or attempt, duplicate job, or foreign workflow MUST
fail closed. Comment rechecks do not gain this native-only exception. No
configuration, permission, runner placement, model behavior, or private-data
flow changes. The public failure keeps the prior verified card and directs
the operator to the producer and acknowledgment jobs of the linked run.

Eight additional adapter controls cover completed-success and queued run
projections with an active exact acknowledgment, a completed failed source,
acknowledgment visibility delay, ended or contradictory acknowledgment,
foreign job identity, and incomplete job inventory. The same-head native Review must publish a
current terminal card and complete its Check before this race correction is
accepted; local fakes alone are insufficient. Documentation and catalog
evidence must include this transition, and the full repository gates remain
required.

### Architecture, configuration, migration, and security

The domain owns a pure transition policy for pending, exact success, failure,
supersession, and retry. The application owns the terminal handoff and a
semantic acknowledgment port; neither depends on GitHub DTOs or runners.
GitHub adapters dispatch and inspect workflow runs and Checks; composition
wires a source job and a separate observer. The presentation policy renders
status and localized action without raw provider errors. Workflow contract
tests enforce the dependency direction and prevent a Check or receipt from
completing before the writer. No new project variable, secret, persistent
database, or model setting is introduced. The finite writer and observer
bounds are safety limits, not review-model latency budgets or project knobs.

Generated workflows and their setup templates MUST be updated together. An
installation with only one side of the protocol MUST fail closed, leave the
last verified card and Check non-successful, and direct the operator to install
the matching reviewed workflow/runtime pair. Rollback restores the prior
synchronous path; in-flight pending attempts require explicit reconciliation
and cannot be silently promoted. A native same-head PR Review and an
authenticated post-sync recheck are required after installation on trusted
`master`; local fakes and a source PR alone are insufficient. Production A→B
remains `disabled` until its independent qualification and rollout gates pass.

### Test budget and acceptance

At least **42 new distinct deterministic cases**: four pure transitions;
six queue/replay/cancellation/head races; six identity and exact-job negative
controls; four Check/receipt/approval controls; four workflow/setup/partial
installation controls; three localized pending/failure/complete presentation
controls; two end-to-end route controls for PR and recheck; six retry,
source-head recovery, and producer-bound artifact controls; and four additional
route and workflow controls covering authenticated comment
head/base continuity, final-handoff head precedence and 64-character IDs,
bot-authored live Review progress, and a bot-authored deferred Check without
an approval receipt or generic result publication; plus three comment-head race
controls for an advanced PR, an authenticated comparison mismatch, and
selected-head recovery output only after a live Check write. Keep the
existing global coverage thresholds and require changed-module branch
coverage, the full repository hook, typecheck, lint, build/bundle, workflow,
documentation and specification validation, final-head CI, Codecov, and
native trust-chain evidence. Use fake clocks and API adapters for race tests;
do not make real provider calls or use private fixtures in public tests.
Within this budget, require separate regression cases for a protected-master
acknowledger pin, an untrusted pin, reordered acknowledgment environment
fields, indexed job-level secrets, and localized bot-authored Review evidence.
An unavailable optional translation runtime MUST retain the review and use the
documented bundled fallback; it cannot turn a completed analysis into a generic
failure.

Acceptance includes: (1) with only one available self-hosted runner, the
analysis job releases it and the exact trusted writer can start; (2) no
success Check or approval exists while the writer is queued; (3) the exact
writer can conclude the original Check and make an eligible PR approvable;
(4) source/writer mismatch, missing job/step, timeout, cancellation, stale
head/base, and duplicate/out-of-order operations fail closed; (5) a failed
writer preserves the last verified card and a later attempt is distinct; and
(6) both native PR and issue-comment recheck work after trusted installation;
and (7) an acknowledgment-only rerun and a head change during missing-handoff
recovery settle only the original Check and retain the original receipt.
Also require (8) comment recheck progress to use the head and base selected by
analysis after an authenticated PR read, recording the selected head after a
live Check write for missing-handoff recovery, retaining the earlier capture
as a fallback, and accepting 64-character IDs, and (9) bot-authored
same-repository PR analysis to stage its own Review Check without an approval
receipt or unrelated lifecycle publication.
Map these requirements to the domain transition tests, application use-case
tests, adapter identity tests, workflow contract tests, presentation fixtures,
and the native runs. Update `docs/bugbot/failure-scenarios.mdx` and the
setup/operations guidance, catalog evidence, and generated catalog view.

Primary external references: [GitHub concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency),
[job outputs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/pass-job-outputs), and
[workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).

## Hotfix #1079: prove native acknowledgment continuity in the trusted writer

- Status — Installed on `master` at `eb83f307a89afb24ba7f33d244d54c7fb457c91f`;
  the #1066 same-head rerun confirmed a successful trusted writer and dependent
  acknowledgment. The #1066 final-head review and independent CI remain gates.
- Date — 2026-12-13.
- Owner — Bugbot maintainers.
- Scope — trusted-default status-card observation during native PR handoff.
- Configuration — none; the existing eight-read, two-second bound remains a
  fixed safety limit, not a model execution budget.
- Open decisions — none in the adapter contract.

On [PR #1066](https://github.com/vypdev/copilot/pull/1066), the analysis job
succeeded and the dependent acknowledgment started, but trusted writer run
`49112579179` rejected the terminal handoff as inactive and the Review Check
failed. The same transition failed previously in run `49107304870`. Both
failures remain historical evidence. The writer executes the reviewed Action
from `master`, so a correction only in the PR branch cannot affect it. A
successful analysis is not a successful publication or approval.

```mermaid
sequenceDiagram
  participant P as Native producer
  participant A as Dependent acknowledgment
  participant W as Trusted writer on master
  participant C as Current Review Check
  P->>A: Complete analysis and release runner
  W->>W: Read exact run and complete job inventory
  W->>A: Confirm same-head, same-attempt active job
  W->>C: Confirm live marker and publish current card
  A->>C: Settle Review from exact writer receipt
```

Text equivalent: the native producer finishes; the writer confirms the exact
successful producer and active dependent acknowledgment jobs; it rechecks the
current PR comparison, latest run, live Review Check, marker, and canonical
card before one publication; the acknowledgment then settles Review from the
writer receipt. The writer MAY bridge a transient completed-success or
pre-active run projection only with that complete, matching job evidence. It
MUST reject failed producers, ended or contradictory acknowledgments, missing
or duplicate jobs, wrong head or attempt, foreign workflows, changed PRs,
superseding runs, and absent live Checks. Missing or queued job evidence gets
only the existing bounded read-only observation window. Comment rechecks do
not acquire this native-only exception. No second writer or comment is created.
The current `master` native PR workflow has only the producer job. That legacy
flow still requires an in-progress source run; a completed one-job run cannot
claim an active acknowledgment. The writer waits at most the existing bounded
window for a dependent job, then reports its absence with the specific
source-unverified diagnostic and performs no write. This is a staged
trusted-default prerequisite for the two-job workflow under review in #1066,
not a claim that the old workflow already has an acknowledgment job.

The operator sees **Review pending publication** during the transition,
**Review incomplete** with the existing source or observation error after a
failed guard, or the current-head card and completed Review after an exact
receipt. The failed state keeps the last verified card and links the native
producer, acknowledgment, and writer jobs for inspection before retrying the
same SHA. English and Spanish presentation, sanitization, accessible text,
notification budget, and existing Check semantics remain. The only adapter
change maps GitHub run/job projections into a proven active native observation;
application reconciliation, domain publication policy, semantic ports,
workflow placement, permissions, model configuration, and durable schemas do
not change. Existing workflow and dependency contract checks enforce that
boundary. Rollback restores the prior conservative writer; in-flight attempts
remain failed and require a new current-head Review.

Numeric test budget: **ten new deterministic adapter cases** — two active
acknowledgment projections (completed-success and queued run), one failed
source, one acknowledgment visibility delay, two ended or contradictory
acknowledgments, one wrong head/attempt, one incomplete inventory, one
temporarily single-job inventory that recovers, and one legacy single-job
inventory that exhausts the bound with a specific no-write failure. Each
retains the exact Review Check and no-write negative controls. Run focused
tests, typecheck, lint, build/bundle, specification validation, the complete
repository hook, CI, and Codecov on the final hotfix SHA. A native PR run must
show successful producer, trusted writer, current-head card, and terminal
Review before promotion. The #1066 rerun `49110509998` attempt 2 confirmed
the trusted writer `49126346847` and the dependent acknowledgment succeeded;
the previous failed attempts remain recorded. Local fakes alone do not prove
the race resolved.
Traceability: the bounded job proof lives in
`github_bugbot_status_card_workflow.ts`, its ten controls in the matching
adapter test, operator recovery in `docs/bugbot/failure-scenarios.mdx`, and
the reviewed bundle in `build/github_action/index.js`. Production A→B remains
`disabled`; no private case, model response, credential, or corpus metric enters
the hotfix or public Check.

## #1066 review-comment and validator follow-up

The deferred handoff MUST cover both supported PR comment events:
`issue_comment` and `pull_request_review_comment`. The dependent, token-only
acknowledger MUST validate the exact source event and matching workflow path,
then settle only the live Check for the same PR and head. A missing handoff
MUST fail a matching live Check on either route. The source runner MUST be
released before writer observation. The workflow validator MUST exempt the
acknowledgment job only in the two workflows with an exact acknowledger
contract; an extra job with that ID in another queue workflow MUST be rejected
as an unmanifested Copilot invocation and receive ordinary input and permission
validation.

Numeric test budget: five focused controls: review-comment source identity,
review-comment deferred workflow wiring, review-comment missing-handoff
reconciliation, unmanifested commit-job rejection, and ordinary input and
permission rejection for that job. Run workflow validation, focused tests,
typecheck, lint, specification and documentation validation, and the complete
repository hook. The final SHA still requires independent CI, coverage and a
terminal Bugbot Review. No configuration or model policy changes are involved.

The subsequent Review found two more source issues. Missing-handoff recovery
MUST prefer the head selected by the live Check over a stale review-comment
webhook head; an old event snapshot cannot leave the selected Check pending.
For bot-authored PRs, `bugbot-fail-on-unresolved: true` MUST fail the Action as
well as the Review Check when actionable findings remain. The failed Check
is published before the Action reports failure, and no approval receipt or
deferred success handoff is emitted. The route throws the semantic failure to
the existing Action error boundary, keeping one locale-aware failure exit.
Two bot-route controls (ordinary and
pending-writer shapes) and one selected-head recovery control extend the
numeric budget. The coverage follow-up adds three negative controls: a failed
Review Check write must attempt retirement, a failed retirement must retain
the semantic Action failure, and a missing head must fail without claiming a
Review Check. The existing 95% statement coverage budget remains unchanged.
The separate protected-code provenance finding was addressed
by [#1085](https://github.com/vypdev/copilot/issues/1085) and
[#1086](https://github.com/vypdev/copilot/pull/1086): the token-only
acknowledger MUST invoke an immutable revision already installed on protected
`master`. #1066 pins `ade819ebd780e49226faa7b1b63aa145ab89b104` and
requires final-SHA CI, coverage, a terminal native Review, and a successful
exact writer acknowledgment before merge. The workflow validator binds the
pin to the reviewed JSON contract; merge ancestry of that SHA was verified
against `origin/master` before this update. Historical neutral and failed
attempts remain unchanged.

## #1066 final Review and coverage follow-up

The final-head Review on `3cf98b2a53bee6109585267e5b497f508a4037c7`
confirmed that the trusted writer and dependent acknowledgment completed, but
left four actionable findings. Its neutral Check and the CI coverage failure
remain historical evidence. The CI run passed all 987 Jest suites and 21,612
tests; the existing `github_action_completion.ts` statement budget failed at
94.31% against 95%. Three targeted failure-path controls raised local
coverage to 95.93% without changing that budget. The later source corrections
below require another final-head coverage run.

For a failed bot-authored review, the Action MUST settle any live Review Check
as failed before reporting the semantic failure. If a valid terminal Check can
be projected, publish its failure conclusion; otherwise retire the exact live
progress Check. Neither route may emit a success handoff or approval receipt.
The Action entry owns the one public error boundary.

For both PR comment events, the trusted writer MAY bridge a temporarily
completed or queued source-run projection only when GitHub shows that caller's
exact successful producer and active dependent acknowledgment jobs on the
same run, attempt and head. The observed caller job prefixes are
`copilot-issues` and `copilot-pull-requests`; a foreign, failed or ended job
MUST fail closed. Native PR analysis keeps its separate exact job names.
The queue-coordination policy compares the four required acknowledgment
permissions by key and value, independent of YAML mapping order, while
rejecting extras or changed grants. The generated comment runtime starts the
hosted, token-only acknowledgment for PR comments only; ordinary issue
comments skip that job. The self-hosted trusted writer is unchanged.

Numeric test budget: at least seven additional controls: failed analysis with
and without terminal Check evidence, both comment caller transitions, foreign
comment job rejection, reordered-but-exact permissions plus extra-grant
rejection, and ordinary-issue acknowledgment exclusion. Execute focused
tests, architecture boundary tests, workflow/specification/documentation
validation, typecheck, the complete hook, full coverage budgets, and native
CI, Codecov and Bugbot Review at the final SHA. The operator path is the PR
Review Check, linked producer and writer runs, and the specific failure
diagnostic. No new configuration is introduced; `BUGBOT_VERIFICATION_MODE`
stays `disabled` until its independent qualification gates pass.

## #1066 comment queue and acknowledgment follow-up

The native Review of `8cb154906ed01b2f0352b4cc45806a5ea08b12e2`
confirmed that the trusted writer and dependent acknowledgment succeeded and
that the prior four findings were fixed. CI Check, build, static validation and
coverage passed. Review remained neutral with three new actionable findings:
later PR comment callbacks could occupy a self-hosted runner while waiting for
the previous callback's writer, the installed workflow validator compared
permissions by YAML mapping order, and passive inline comments started an
acknowledgment job. This neutral verdict remains historical evidence.

Both PR comment callers MUST use the same repository-and-PR-scoped workflow
concurrency group with `cancel-in-progress: false` and `queue: max`. The queue
holds later callbacks before runner acquisition until the previous caller's
dependent acknowledgment ends. Ordinary issue comments fall back to their
unique run ID and do not serialize unrelated issues. GitHub's 100-pending-run
bound is retained; overflow is a canceled workflow, never a successful review.
The self-hosted trusted writer uses a separate workflow and remains free to
run. The source job emits `bugbot-review-started` after authenticating the
selected comparison and immediately before attempting the first live Review
Check write. GitHub may accept creation and lose its response. The dependent comment
acknowledger requires that output in addition to the existing PR event and
source-job gates. Passive comments skip it; a failed write with no live Check
leads to a no-op recovery, while a created Check with a lost response is found
and settled. The installed PR acknowledgment validator
MUST accept any mapping order of the four exact permissions and reject extra,
missing or changed grants.

Numeric test budget: at least five focused controls covering both generated
caller families, shared FIFO queue and ordinary-issue fallback, the live
Review Check marker, passive-comment acknowledgment exclusion, and reordered
versus extra permissions. Regenerate installed and setup callers from their
canonical source; run workflow, specification and documentation validators,
typecheck, lint, complete hook and coverage budgets, then require CI, Codecov
and Bugbot Review at the final SHA. No model selection, verification mode,
private-case evidence, or approval authority changes in this follow-up.

The final-SHA Review of `869bbf7a8ce1e5943fefc53c736effeb995daf12`
confirmed the producer, writer, and acknowledgment but remained neutral with
two actionable findings. For a comment-origin run, the producer and
acknowledgment job SHAs MUST match the authenticated workflow run's `head_sha`,
which can differ from the analyzed PR head. GitHub documents the different
[`issue_comment` and `pull_request_review_comment` event SHAs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
The PR comparison remains bound by
the current PR identity and the exact Review Check. An absent, malformed, or
contradictory run/job SHA MUST fail closed. For an eligible comment review, the
recovery output MUST precede the Check creation request so an accepted write
with a lost response cannot strand a live Check when the source job ends.
This changes neither the approval authority nor the `disabled` A→B mode.
The operator sees the existing pending Check, then a completed Review or an
explicit missing-handoff failure with the source run link; no new comment or
configuration input is introduced. Numeric follow-up budget: at least five
distinct controls for both comment event SHA identities, a contradictory job
SHA, pre-write recovery output under a lost response, and passive comment
exclusion; retain existing same-head, writer, and acknowledgment controls.
Run the specification, documentation, type, lint, complete hook, coverage, CI
and final-SHA Review gates. The two neutral findings remain historical evidence.

The next Review, on `7b9d410feb3dcc2c05cff97b7a808a51379c7f7e`,
confirmed the writer and acknowledgment and fixed both findings above, but
remained neutral with three new findings. The workflow validator MUST accept
the exact `deferred-v1` setting either on the producer step or inherited from
its job, while rejecting conflicting values. The installed and setup
templates presently use the step scope; their successful workflow validation
does not erase the neutral finding. A bot-authored analysis with no deferred
handoff MUST keep a successful result if optional Check publication is
unconfirmed, append a sanitized diagnostic to its Job Summary, and attempt to
retire an exact live progress Check. A required analysis failure remains a
failure. A bot-authored dry-run MUST perform no Check write even when analysis
fails; the original failure remains visible. The operator sees the existing
Review Check outcome or the optional-publication diagnostic, never a generic
success claim for an unconfirmed Check. No approval receipt, credential,
workflow permission, model setting, or production verification mode changes.
Numeric follow-up budget: at least four distinct controls for inherited
acknowledgment settings, conflicting settings, optional Check failure with
retained successful analysis and Job Summary, and failed dry-run without Check
writes. Retain all earlier security and recovery controls, run the full hook
and coverage budgets, and require final-SHA CI, Codecov, and Review with no
open actionable findings before merge. The three neutral findings remain
historical evidence.

## Bugfix #1098: review-comment recheck after a skipped PR workflow

> Security supersession (2026-12-16): #1164 disables status-card publication from this review-comment source because its executable runs from the PR merge revision. The observations and six-case budget below remain historical; the current contract is specified in the #1164 section.

Observed failure: the closed #1096 promotion retained a neutral Bugbot Review
finding. A current `pull_request_review_comment` recheck can finish after a
managed branch sync skips the ordinary PR workflow, while the trusted status
card writer waits for a live PR Review and rejects that recheck. The earlier
issue-comment exception from #1061 does not cover this source. The failed
Review and writer attempts remain historical evidence.

The operator journey is: managed sync -> skipped native PR run -> addressed
review comment -> current Review Check -> trusted writer -> one updated PR
status card and exact writer receipt -> completed Review. In text, the writer
must first authenticate the source workflow, run, attempt, successful producer
and active acknowledgment jobs, then re-read the current PR head/base and
Review Check before publishing. The PR conversation recheck follows the same
journey. The PR card and Review Check remain the primary visible surfaces; a
pending writer stays pending, an invalid source names its failed guard, and a
completed refresh updates the existing card instead of posting another one.
No new workflow, comment type, configuration or locale text is introduced.

| Source after skipped PR run | Result | Operator action |
|---|---|---|
| Current issue or review comment with exact source and current comparison | Refresh the existing card and bind the exact Check receipt | Inspect the completed Review |
| Source and comparison match, but the exact live Review Check is absent | Keep the prior card; retry bounded native observation, then name the missing Check | Inspect the source Check and retry on the same head |
| Wrong workflow event, foreign job, stale head/base, or incomplete inventory | Reject the handoff; preserve prior card and failed Check | Correct the named source or recheck the current revision |
| Push or unrelated event | Reject the skipped-run exception | Use a supported recheck or a new ordinary PR run |

The exception MUST admit only the two named comment workflows, and only for
`state-refresh` when the newest matching PR run is completed and skipped.
Source event/path, repository, run/attempt, producer and acknowledgment job
SHA, current PR comparison, complete native inventory, and the exact Review
Check remain separate mandatory evidence. GitHub documents that
[`pull_request_review_comment` runs on a PR merge ref](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows),
so the source run and its jobs use that authenticated SHA while the Check and
card stay bound to the reviewed PR head. A refreshed card by itself MUST NOT
create an approval receipt; the guarded approval observer retains its separate
executable and Check provenance gates. This is a fixed safety boundary, not a
configurable setting. The infrastructure observation adapter owns the native
run and job mapping; the existing application publication policy owns card
currentness and idempotent upsert. No dependency direction or durable schema
changes. Rollback restores the previous admission rule but leaves failed runs,
Checks and historical card content intact.

Live review of #1100 exposed a second path: a complete native PR-run inventory
can have no matching run, and the writer previously returned a completed
`state-refresh` before checking whether the comment source had an exact Review
Check. In that case the writer MUST retain the prior card, wait within the
existing native observation budget, and report that the source Check is absent.
This applies equally to issue-comment and review-comment rechecks. A completed
comment-source run and an unrelated Check do not attest the refresh.

The risk-derived addition is **six distinct cases**: a completed
review-comment source with exact jobs and Check receipt after a skipped PR run;
a path/event mismatch; a head change before publication; and an unrelated
Check that must leave the prior card untouched after bounded observation; plus
issue-comment and review-comment sources with no matching PR run and no exact
Check, each leaving the prior card untouched. The
existing issue-comment, foreign push, partial inventory, stale run, and idempotent card
cases remain in force. Focused tests MUST prove the former rejection before
the fix and all six passing afterward. Run typecheck, lint, build and bundle
validation, specification and documentation validators, the full local hook,
coverage budgets, and CI/Codecov/Bugbot Review on the final SHA. Update the
operator failure guide and catalog evidence with this contract. Acceptance is
one current card with an exact writer receipt for the valid case and zero
card or receipt writes for the five invalid cases; no approval follows from a
card refresh alone.

## Bugfix #1125: protected ACK validation in fork checkouts

Observed failure: the closed #1124 release candidate passed CI and coverage,
but its Bugbot Review remained neutral. The workflow validator required the
official repository to be named `origin`. A contributor with a fork at `origin`
and the fetched official repository at `upstream` could not run
`pnpm run validate:workflows` despite using the same protected ACK pin. The
candidate remains unmerged; its successful and neutral checks remain visible.

The operator journey is: configure the official Git remote under any local
name -> fetch its `master` with complete history -> validate the immutable ACK
pin -> inspect either a successful workflow check or a specific recovery
message. In a fork checkout the common names are `origin` for the fork and
`upstream` for the official repository. A missing, foreign, or unfetched
official remote leaves validation blocked and instructs the contributor to
add the official remote and fetch `master` with full history. No network fetch
occurs in the validator; the contributor controls when the checkout changes.

The validator MUST enumerate local remote names, match the exact official
`vypdev/copilot` GitHub URL, and require the full 40-character pinned ACK
commit to be an ancestor of that remote's locally fetched `master` tracking
ref. It MUST reject mutable action refs, foreign remote URLs, absent tracking
refs, and commits present only on a candidate branch. This is a fixed trust
rule, not a configurable remote name or relaxed ancestry check. The tooling
adapter owns Git inspection; the existing workflow contract owns the decision.
No product schema, credential, PR approval rule, or A→B mode changes.

Risk-derived addition: **six distinct controls** covering an official
`upstream` with fork `origin`, an official `origin`, a foreign remote, a
missing/unfetched official tracking ref, a PR-only commit, and a mutable tag
or branch reference. Retain the existing protected-pin and workflow mutation
tests. Acceptance requires these controls, `pnpm run validate:workflows`,
typecheck, lint, build and bundle validation, specification and documentation
validators, full local hook and coverage budgets, and final-SHA CI, Codecov,
and successful Bugbot Review before the release replacement is promoted.
Update the contributor and operator recovery text with the remote-neutral
contract. Rollback restores the earlier fork limitation without altering
historical PR checks or protected production state.

## Hotfix #1085: protected-code acknowledgment

The dependent acknowledgment route is installed as immutable Action code on
protected `master` before any PR workflow invokes it. The PR workflow may use
only that reviewed full SHA, with `GITHUB_TOKEN` scoped to read actions and
pull requests and write Checks. It MUST NOT checkout or execute PR code in
the acknowledgment job. The trusted status-card writer keeps its existing
self-hosted runner and credential boundary. This hotfix installs the Action
route; #1066 will pin its workflow to the resulting protected `master` SHA.

```text
PR analysis -> one terminal writer dispatch -> release analysis runner
protected master writer -> publish canonical card
protected master acknowledger -> verify exact writer and Review Check -> settle Check
```

For the maintainer, the PR shows **Bugbot status publication pending** until
the exact writer and acknowledgment complete. A queued, missing, foreign, or
failed writer produces a named failed Review Check and retains the last
verified card. A missing handoff settles only a matching live Check as failed.
An acknowledgment-only retry of an A→B receipt from an earlier native attempt
fails with `workflow.status-card-verification-receipt-stale` and directs a
complete review rerun on the same head. Superseded heads cannot be approved.
The acknowledgment consumes no model credential and has no new operator
configuration. The public diagnostic names the next action without exposing
model responses, private cases, or credentials.

Clean Architecture boundaries: the two pure policies validate the bounded
handoff and classify writer transitions; the GitHub adapter reads native runs,
jobs, Checks, and current PR identity, then settles one exact Check. The Action
entry only selects the route. No lower layer imports GitHub DTOs. The
acknowledger performs no status-card comment write and never redispatches a
writer. Its read loop has a finite 90-minute safety window.

Numeric test budget: at least 14 deterministic controls, including complete
handoff routing, four source-event/missing-handoff cases, two invalid-runtime
cases, exact writer success, queued/failed/foreign writer, stale head,
receipt-attempt mismatch, and no duplicate dispatch. Run focused Jest,
typecheck, lint, workflow/specification/doc validators, bundle build, and the
complete repository hook. CI, coverage, and Bugbot Review must pass on the
final hotfix SHA before normal merge. Acceptance also requires #1066 to pin
the installed SHA and show a successful native two-job review and trusted
writer; this hotfix alone does not activate double verification.

## Release #1145: staged PR acknowledgment during 3.15.0 promotion

Observed behavior: the installed PR workflow invokes the previously published
`v3` Action, which does not produce the new deferred writer handoff. Its
dependent ACK job therefore reports `workflow.status-card-writer-queued` after
the source job exits. The failed Review is retained as historical evidence.
The first final-SHA Review of #1146 found the installed workflow defect fixed,
but exposed the same premature handoff in the setup template. That neutral
Review and its single open finding remain historical evidence.

During this promotion both the installed PR workflow and setup template MUST
use one analysis job and MUST NOT request `deferred-v1` or expose handoff outputs. The Action remains
the published `v3`; the trusted status-card publisher stays on its own
self-hosted runner. The workflow validator MUST enforce this exact staged
shape in both files. The dormant deferred contract and its security mutation
tests remain available for the later activation, including the protected
full-SHA ACK, credential-free dependency and separate hosted observer.
After publication, a separate
reviewed change may install the deferred topology only after observing that
the new `v3` produces the handoff. The final PR Review and writer outcome,
not an empty handoff or a green analysis step, establish success.

The operator sees a named pending or failed Review Check and follows the
linked writer run; the staged workflow never claims an ACK occurred. There is
no new configuration, model choice, credential, PR approval grant, or change
to the disabled A→B mode. Rollback restores the prior workflow code but may
reintroduce the known queued-writer failure; it cannot erase earlier Checks.
The sixth neutral #1146 Review on `8557daf36` also found [#1153](https://github.com/vypdev/copilot/issues/1153): a workflow-level `COPILOT_BUGBOT_STATUS_CARD_ACK` is inherited by the staged producer even when its job and step declare no ACK. The validator MUST reject that setting at workflow, job and producer-step levels in both installed and setup files. The two workflow-level mutation cases failed before correction and passed after it; the expanded six-case location matrix adds four job/workflow variants to the prior step controls. Keep the dormant deferred two-job validator unchanged until separately reviewed activation. No runner, credential or rollout change follows from this correction.

Risk-derived regression budget: at least ten distinct controls for the
installed and setup single-job shapes, rejection of a premature deferred
setting in each, isolated protected ACK provenance, and rejection of an
untrusted ACK token or Action in the dormant two-job contract. Update the operator troubleshooting and feature overview,
run workflow/specification/doc validators and the full local hook, then require
final-SHA CI, coverage and Review without open findings before promotion.

### Completed one-job terminal publication — #1163 (2026-12-16)

The [#1146 Review](https://github.com/vypdev/copilot/pull/1146) on `ada6ad2b` remained neutral with one valid finding: the staged native PR workflow has one job, but the protected writer's completed-run observer still required a dependent acknowledgment. A writer that starts after the source run completes could therefore exhaust its visibility window without publishing the exact terminal card or Review Check receipt. Preserve this negative Review, the unrelated failed static packaged fixture and first-attempt coverage timeouts separately. [#1163](https://github.com/vypdev/copilot/issues/1163) tracks this writer correction.

```mermaid
flowchart LR
  H[Exact terminal handoff] --> R[Authenticate installed run and current PR]
  R --> J{Source event and jobs}
  J -->|staged PR: one completed successful job| C[Read exact Review Check]
  J -->|comment: successful producer plus active ACK| C
  J -->|missing, foreign, failed or ambiguous| B[No card or receipt; named failure]
  C --> F[Recheck current PR and canonical card]
  F --> W[Publish terminal card and exact Check receipt]
```

Only the staged native PR path MAY bridge a completed successful source run with exactly one completed successful `Copilot - Pull Request` job matching the authenticated run attempt and reviewed head. Its repository, PR, base, run, attempt, current Review Check and final currentness gates remain mandatory. Comment workflows still require their separately named producer and active acknowledgment jobs; a foreign or incomplete job inventory cannot publish. The two-job PR activation MUST make the one-job compatibility branch unreachable for newly installed workflows and retain the dependent ACK checks. Legacy one-job observations MAY use that branch only while their immutable base, head and trusted default workflow bytes still match; after the trusted default changes to the two-job workflow, a stale one-job run cannot authorize a new terminal write. No model invocation, evaluated-PR write, runner move, new permission, Variable or A→B activation is introduced.

Incremental budget: **at least seven distinct controls**: completed one-job PR success, wrong job name, wrong head, wrong attempt, failed producer, missing comment acknowledgment and retained active two-job transition. Keep the existing foreign run, failed run, duplicate/incomplete jobs, Review Check, receipt and currentness controls. Acceptance: the completed one-job positive case fails under the old writer and passes after correction; each invalid identity and missing comment ACK produces no card or receipt; the original two-job controls continue to pass. The operator sees a named source or observation failure if evidence is unavailable and may recheck the same head only after the actual source and writer state is known. Update the Approval SDD, capability catalog and operator guide; run focused tests, full hook, specification/documentation/workflow validators, final-SHA CI, Codecov and Bugbot Review before promotion.

### Trusted status-card producer provenance — #1164 (2026-12-16)

The [#1146 Review](https://github.com/vypdev/copilot/pull/1146) on `892b4799` remained neutral with a distinct valid security finding. A `pull_request_review_comment` run checks out the PR merge revision and invokes the local Action with Check-write access. The protected writer previously treated its exact-looking run and Review Check as sufficient for a status-card refresh after a bot-authored native PR run was skipped. Those identities prove which run wrote the Check, not that its executable was trusted. The guarded Approval observer already refuses this source, but the canonical card could still be changed. Local red tests then demonstrated the analogous writer gap for PR review-state and branch-push workflows that invoke `./`, and for a native PR workflow changed only at head. [#1164](https://github.com/vypdev/copilot/issues/1164) tracks this one trust-boundary correction. The earlier #1098 review-comment admission is superseded prospectively; its historical observations and tests are not reclassified.

```mermaid
flowchart LR
  H[Status-card handoff] --> R[Authenticate source run and current PR]
  R --> E{Source event}
  E -->|native PR| N[Read workflow at immutable base and head]
  N -->|identical bytes and published Action| C[Verify exact Review Check and current card]
  N -->|changed, local or unavailable| B[No card or receipt; named failure]
  E -->|issue comment| I[Require default branch and canonical run SHA]
  I -->|valid| C
  I -->|foreign or missing| B
  E -->|review comment, review-state or push| B
  C --> W[Publish card and exact receipt when all guards pass]
```

The protected writer MUST reject progress and terminal handoffs from `pull_request_review_comment`, `pull_request_review` and branch `push` before trusting a Review Check or writing a canonical comment or receipt. Those workflows execute PR-controlled local code. A native `pull_request` run MUST have the same valid workflow bytes at the current base and PR head and exactly one `copilot` producer step using the published `vypdev/copilot@v3` Action or an exact reviewed commit, reusing the guarded Approval executable predicate. Missing content or API evidence fails closed; changed or local executable bytes cannot publish. An `issue_comment` recheck MUST run on the repository default branch with a canonical nonempty workflow SHA; it retains its producer, active acknowledgment, exact Check, PR comparison and currentness gates. The native PR path retains its exact one-job staging gate after executable verification. A PR that changes its review workflow requires trusted-default promotion before its own status-card publication can satisfy this rule.

Representative writer result: `workflow.status-card-source-unverified` with “The source workflow cannot attest a trusted status card producer executable.” The prior canonical card remains visible and no receipt is emitted. For a blocked inline review comment the operator uses `/copilot recheck` in the PR conversation on the same head, or waits for a trusted native PR run. No workflow permission, runner, Variable, A→B mode or historical oracle changes.

Incremental budget: **at least twelve distinct controls**: completed review-comment source with an exact-looking Check after a skipped native PR run, active review-comment terminal refresh, review-comment progress, wrong review-comment path/event identity, review-state source, branch-push source, changed native workflow bytes, a local native Action, foreign issue-comment branch, missing issue-comment workflow SHA, trusted native PR terminal publication, and trusted issue-comment recheck after a skipped PR run. The first, fifth through ninth cases MUST fail under the old writer and pass after correction; each untrusted source MUST make zero card and receipt writes; both trusted positive paths MUST continue to pass. Retain the old #1098 evidence as historical context, update the operator failure guide, Approval guide and catalog, and run focused tests, full coverage, normal hook, specification/documentation/workflow validators, and final-SHA CI, Codecov and Bugbot Review before promotion.

### Authoritative native Review workflow — #1175 (2026-12-16)

The published 3.16.0 reconciliation [#1174](https://github.com/vypdev/copilot/pull/1174) received a neutral Review with an open high-severity finding: equal workflow bytes at a PR-selected base and head do not make that base trusted. This is separate from #1170's version mismatch. Preserve #1174's finding and its canceled static CI attempt as negative evidence; this change does not revise either result.

```mermaid
flowchart LR
  P[Native PR handoff] --> T{Target is default or configured development branch?}
  T -->|no| B[Keep prior card; fail Review source check]
  T -->|yes| A[Read workflow from trusted default, PR base and PR head]
  A --> E{All bytes identical and published Action step valid?}
  E -->|no or unavailable| B
  E -->|yes| C[Verify exact run, Check, PR and card currentness]
  C --> W[Publish card and receipt]
```

Text equivalent: a native PR handoff first verifies its live target branch, then compares both candidate workflow files with the authoritative workflow on the repository default branch. Only an exact match and the existing run, Check and currentness gates permit publication. An unreadable authority or a retargeted PR fails closed; the prior card remains historical and Approval receives no qualifying receipt.

The writer MUST admit a native PR target only when its provider-owned base ref equals the repository default branch or the existing trusted `DEVELOPMENT_BRANCH` setting passed by the default-branch writer workflow. It MUST pin that target name during all source rereads, in addition to the existing base/head SHA and live target-tip checks. Its pure executable predicate MUST require identical bounded workflow bytes at PR base, PR head and the authenticated default-branch source, then verify the single published `copilot` Action step. Other steps cannot be supplied by a PR-controlled base because the whole file must match the default source. The existing default-branch `issue_comment` recheck retains its distinct authentication path and can recover a native review blocked while development's workflow lags default. There is no new organization variable, permission, runner, model setting, signed policy, artifact schema, or historical-oracle change.

The pure policy belongs in `approval_review_executable_provenance`; the GitHub writer adapter owns three bounded content reads and live PR identity, and the Approval adapter applies the same authority rule. Neither adapter may infer trust from a branch name alone. The protected writer remains the sole card/receipt mutator. A denied or malformed authority read yields an observation diagnostic; a valid but different or untrusted workflow yields `workflow.status-card-source-unverified`. A queued progress handoff may be superseded, but a terminal attempt must leave an explicit Check result. The public card and Check show current status, the retained last verified result, and a link to the writer run; they never claim clean evidence from a rejected source. The operator checks the branch/workflow alignment and requests `/copilot recheck` on the same head after fixing the source. Normal successful cards and the existing blocked wording remain readable on mobile and in both supported locales; no new text-only status is introduced.

| Additional risk area | Minimum distinct cases | Observable result |
|---|---:|---|
| Pure executable policy | 2 | Equal candidate files with extra steps fail against default; exact default bytes pass |
| Writer admission and currentness | 4 | Untrusted target, changed authority, denied authority and retargeted PR produce no card or receipt |
| Guarded Approval adapter | 3 | Equal malicious candidate, unconfigured target and denied authority withhold approval with bounded diagnostics |
| Workflow and integration | 1 | Trusted writer receives existing development setting; current default and development targets remain supported |
| **Total** | **10** | Distinct cases augment, rather than replace, the #1164 budget |

Acceptance: the adversarial equal-base/head case MUST fail before the correction and produce zero writer mutations after it; a valid default or configured development target with exact authoritative workflow MUST still publish; missing authority and target drift MUST fail closed; an admitted comment recheck MUST remain usable. Run focused tests, workflow/specification/documentation validators, typecheck, full local hook, and final-SHA CI, Codecov and Bugbot Review. Promote only after the reviewed code reaches trusted default; a branch-only test cannot prove installed behavior. Rollback restores the prior trust gap and must not be used to reinterpret #1174's finding.

The first #1176 Review exposed another staged-workflow gap: the setup validator checked only the first matching Copilot step, allowing a later callback to carry deferred acknowledgment while the one-job rollout was still active. The staged validator MUST require exactly one Copilot Action callback, require that sole callback to use the published Action with ID `copilot`, and reject any additional local or published callback before the deferred contract is activated. Four additional adversarial controls cover later published/local callbacks in both installed and setup workflows; preserve the failed Review and first failed build attempt as negative evidence. This validation does not replace the writer's authenticated source check.

### Exact comment recheck receipt after a failed native Review — #1177 (2026-12-16)

On [#1176](https://github.com/vypdev/copilot/pull/1176), a successful same-head issue-comment recheck produced a current green Review Check, but guarded Approval could not find its protected-writer receipt. The writer had uploaded a receipt named for the prior failed native Check while using the comment run as its source. Preserve that mismatched artifact, failed Approval observer and earlier native failure as negative evidence. A green Review Check by itself is insufficient for Approval.

```mermaid
flowchart LR
  C[Comment source run and attempt] --> E{Exact source Review Check visible?}
  E -->|yes| R[Bind source Check ID to writer receipt]
  E -->|no, failed native run| W[Retry bounded observation; then fail closed]
  E -->|no, card-only refresh| N[Refresh card without receipt]
  R --> A[Approval may verify exact writer and Check identities]
```

Text equivalent: the protected writer authenticates the comment source, current PR and jobs; it reads the Review Check for that exact source run and attempt. A failed native PR Check on the same head cannot stand in for it. If the native attempt failed and the comment Check is not yet visible, the writer waits within its existing observation budget and leaves the prior card and receipt unchanged on exhaustion. A card-only refresh after a successful or active native run may remain visible, but emits no Approval receipt without an exact comment Check. When the comment Check appears later in the bounded window, the writer publishes only its ID. No new variable, runner, model call, artifact schema, permission, threshold or historical-oracle change is needed.

The GitHub writer adapter owns this source-to-Check binding; the existing Approval observer continues to demand a matching protected-writer receipt. The operator sees `workflow.status-card-observation-unavailable` for a missing source Check, or `review-artifacts (artifact-unavailable)` if an older installed writer emitted the wrong receipt. Inspect the source run, both Check IDs and the writer artifact name; after a reviewed fix reaches trusted default, perform one same-head recheck. Do not copy, rename or forge a receipt. Keep the prior card and all failed runs inspectable.

| Additional case | Expected result |
|---|---|
| Failed native Check, no exact comment Check | Bounded wait, then no card or receipt write |
| Failed native Check, delayed exact comment Check | Receipt binds the delayed source Check ID only |
| Active native Check, no exact comment Check | Card-only refresh may proceed without a receipt |
| Successful native run, no exact comment Check | Card-only refresh retains no borrowed receipt |

Acceptance: the first three adversarial cases fail before the fix and all four pass afterward; the successful-native card-only case and existing exact-source positives continue to pass. Run focused tests, typecheck, workflow/specification/documentation validators, the full local hook, and final-SHA CI, Codecov and Bugbot Review. Promotion to trusted default is required before a live recheck can prove Approval recovers; a branch-only test cannot qualify the installed writer.

### Staged PR Action-step inventory — #1182 (2026-12-16)

The unpublished 3.16.1 promotion [#1181](https://github.com/vypdev/copilot/pull/1181) received a neutral Review with an inline finding at the staged validator. Its four previously added callback cases passed, but `isCopilotAction` ignored an additional local composite Action path. A read-only local mutation of each installed and setup PR workflow was accepted with `uses: ./.github/actions/extra`. Preserve #1181's neutral Review and failed coverage attempt as negative evidence; do not promote that source SHA.

```mermaid
flowchart LR
  Y[Staged PR workflow] --> U[Enumerate every uses step]
  U --> E{Exactly checkout v5, then one published Copilot callback?}
  E -->|yes| P[Validate the remaining one-job contract]
  E -->|no or unknown| B[Reject workflow before release]
```

Text equivalent: the staged workflow validator inventories every executable Action step, regardless of whether a Copilot-specific path classifier recognizes it. Only the reviewed checkout and the sole published Copilot callback with ID `copilot` are permitted in that order. Additional local wrappers or external Actions fail validation even without an acknowledgment setting. This constraint applies to the shipped installed and setup PR workflows while the published Action remains in the one-job stage; activating the separately reviewed two-job contract requires a later explicit change. The protected writer's authoritative default workflow comparison, source run/Check binding and self-hosted credential boundary remain separate mandatory gates.

The visible failure remains the existing `single-job published-v3 Bugbot review` workflow-contract diagnostic. For an unpublished release candidate, retain the old PR, Check and run evidence; close that PR unmerged and use the documented complete replacement protocol on the same managed release branch. No new setting, permission, runner placement, model call, threshold, receipt format or historical oracle is introduced.

Incremental budget: **eight distinct cases**: unchanged installed and setup workflows (two), extra local Action with ACK (two), extra local Action without ACK (two), and extra external Action with ACK (two). The original four adversarial cases fail before the fix; all eight pass after it. Acceptance requires a zero-extra-Action staged inventory, passing existing workflow-contract tests and validators, full local hook, and final-SHA CI, Codecov and Bugbot Review on the corrected candidate before promotion. Update the operator failure guide and capability catalog without changing the existing #1175 or #1177 evidence.


On [#1194](https://github.com/vypdev/copilot/pull/1194), the native analysis completed with a finished, no-findings progress marker, but its protected publication failed. A later trusted `/copilot recheck` produced its own exact Review Check and completed analysis. The writer nevertheless projected the earlier failed native Check as an interrupted review and rejected the terminal card as invalid. Preserve both failed acknowledgments and the prior card; neither is evidence of a qualifying Approval receipt. [#1195](https://github.com/vypdev/copilot/issues/1195) corrects the writer's selection of the comment source Check.

```mermaid
flowchart LR
  C[Trusted comment recheck] --> S{Exact source Review Check visible?}
  S -->|no| B[Keep prior card; bounded observation failure]
  S -->|yes| N{Newer native review supersedes recheck?}
  N -->|yes| B
  N -->|no| P[Project completed recheck and bind its Check ID]
  P --> W[Publish current card and exact receipt after existing gates]
```

Text equivalent: the protected writer first authenticates the comment run, its producer and acknowledgment jobs, current PR head and base, and the exact live Review Check for that run and attempt. A newer native run MUST supersede an older comment recheck regardless of whether that native run is active, successful or failed. When the latest same-head native attempt is completed with failure, cancellation or timeout, a present exact comment Check MUST supply the recheck's completed projection and receipt identity. The earlier native Check's finished analysis marker does not describe the comment recheck. An absent, forged or stale comment Check MUST NOT publish a card or receipt. The existing final PR and canonical-card currentness checks still run before writing.

The infrastructure GitHub adapter owns run and Check identity reads; the existing presentation projection and Approval observer retain their contracts. The operator sees `workflow.status-card-observation-unavailable` if the exact Check is absent, `workflow.status-card-source-unverified` if superseded, or the current card and Check-linked receipt after a valid recheck. The old failed run remains visible. No new configuration, model invocation, workflow permission, runner move, artifact schema, A→B activation or retrospective oracle change is introduced. Recovery requires the reviewed writer on trusted default, then one same-head PR-conversation recheck; a branch-only test cannot establish installed behavior.

Incremental budget: **six distinct controls**: completed failed native run with a finished clean marker and valid exact comment Check (card plus exact receipt); missing comment Check (zero writes); forged comment Check identity (zero writes); and newer failed, successful and active native runs (zero writes in each case). The positive case and newer successful and active negatives MUST fail before the correction and pass afterward. Existing delayed-Check, card-only refresh and source/job/currentness tests MUST continue to pass. Update the operator guide and catalog, run focused tests, typecheck, lint, specification and documentation validators, then require final-SHA CI, Codecov and Bugbot Review before promotion. Live acceptance additionally requires the trusted-default writer to publish a receipt for the exact recheck Check without reclassifying the prior failed attempts.

## Bugfix #1142: activate deferred native PR acknowledgment (2026-12-17)

- Status: implementation delta to the retained review-state contract.
- Owners: Copilot maintainers. Scope: installed and setup `pull_request` workflows and their structural validator.
- Review gates: trust boundary, workflow contracts, deterministic tests, documentation, final-SHA CI/coverage/Review, trusted-default publication and live same-head canary.
- Open decisions: none. This change does not enable A→B verification or alter finding policy.

Since 3.16.1, the published Action has produced the deferred handoff. On
[#1192](https://github.com/vypdev/copilot/pull/1192), the ordinary PR workflow
still used the staged one-job path: its terminal writer waited in the source
job, remained queued beyond that job's acknowledgment window, then failed
source verification after the source ended. The failed Review and Approval
remain negative evidence. A separate coverage job on the same canary also
failed; this workflow correction does not reclassify that failure.

```mermaid
flowchart LR
  P[Native PR source job] --> H[Exact handoff and reviewed head]
  H --> A[Credential-free dependent acknowledgment]
  P --> W[Protected self-hosted writer]
  W --> A
  A --> R[Exact current Review Check and guarded Approval evidence]
```

Text equivalent: the native PR producer dispatches one terminal writer and
releases its self-hosted runner. A dependent hosted job reads the handoff and
waits up to its fixed bound for the exact trusted writer run, job and publish
step. Only after matching the source attempt, current PR and live Review Check
may it complete that Check. A missing, failed, foreign or stale writer keeps
the Review failed; an older card and failed runs remain inspectable.

Both installed and setup workflows MUST expose the exact handoff and head from
the sole published Copilot Action and MUST run the dependent ACK job for every
non-skipped source. Its only executable step MUST use the protected full-SHA
`vypdev/copilot` Action with `GITHUB_TOKEN`, no PR checkout, PAT or model
credential. The validator MUST reject any workflow-level `env`: GitHub would
inherit it into the ACK job, even when that job's own `env` is empty. Secret
bindings remain scoped to the source Action step; the ACK receives only its
four explicitly reviewed step environment fields. The source retains its
current runner, analysis concurrency and PAT scope; the protected writer retains its
self-hosted runner. No new public variable, persistent schema or permission is
introduced. The ACK's four scoped token permissions and 120-minute job bound
are fixed. The workflow
validator MUST enforce the two-job shape and continue to reject extra source
Action wrappers. The publisher independently verifies the installed workflow
bytes and source identity, so an unmerged PR carrying this workflow cannot
authorize its own terminal card. Publish the exact reviewed workflow to
`master` before interpreting a live PR canary as proof.

The operator sees a pending Review Check while the writer is queued. A failed
ACK names the source or writer run to inspect, retains the last verified card,
and blocks guarded Approval. A successful ACK permits Approval to assess the
exact Check and receipt; it never grants an approval by itself. Existing
English/Spanish Check and card content, semantic links, sanitization and
one-card notification budget remain in force. Rollback restores the staged
workflow but may restore the known queue timeout; it cannot erase failures.

| Additional area | Minimum distinct cases | Acceptance |
| --- | ---: | --- |
| Installed and setup positive structure | 2 | Both use the exact two-job handoff and reviewed Action. |
| Missing handoff or ACK | 4 | Each file rejects both omissions. |
| Workflow-level override and extra callback | 4 | Each file rejects both authority changes. |
| Inherited workflow environment | 4 | Each file rejects both a benign value and a secret binding before the ACK can inherit them. |
| Credential and pin mutation | 2 | PAT and untrusted Action are rejected. |
| **Total** | **16** | Distinct structural cases, plus existing dispatcher and ACK runtime suites. |

Acceptance requires these cases, existing exact-run/attempt, missing-handoff,
queued/failed writer, stale-head and no-duplicate-dispatch tests; typecheck,
lint, workflow, documentation and specification validators, full local hook,
final-SHA CI, coverage and Bugbot Review. After trusted-default installation,
a live ordinary PR MUST show a source job that releases its runner, a successful
separate ACK, an exact terminal writer receipt and a current-head Review Check.
A clean Check then MAY allow the guarded Approval observer to post native
`APPROVED` under its independent branch and CI rules. Prior #1192 failures
remain historical evidence. Update this SDD, catalog and operator guide in the
same change; no private case or model response is published.

## Optional progress writer outcomes (#1069)

The optional progress writer failed generically in #1066, and the same pattern
recurred during #1244. In both, a later terminal writer and Review succeeded.
The old message does not establish which guard rejected either progress wake;
those failed runs remain negative evidence. A successful terminal write does
not retroactively make a failed progress run successful.

The product contract separates a **proven obsolete progress wake** from an
unverified handoff or unavailable observation. This is diagnostic work, not a
change to the number of dispatched progress jobs, the self-hosted lane, or
terminal authority. The installed default-branch writer still owns all card
mutations. The application policy recognizes an older sequence or an exact
terminal marker on the same authenticated attempt; the GitHub adapter checks
the live PR comparison, native run order, and completion of the exact source
review. The Action presents a GitHub
notice for a proven obsolete wake. All other rejection paths retain a semantic
failure and no card or receipt write.

```mermaid
flowchart LR
  W[Optional progress handoff] --> I{Identity and source verified?}
  I -->|no| F[Fail with named source guard]
  I -->|yes| O{Superseded comparison, run, sequence, or terminal card?}
  O -->|yes| N[Visible obsolete notice; no write]
  O -->|no| E{Complete native and comment evidence?}
  E -->|no| D[Fail with named observation guard]
  E -->|yes| P[Publish current progress under PR lock]
  P --> T[Independent terminal writer and exact ACK]
```

The obsolete branch also covers an exact source review that completed
successfully before its optional progress writer began. In words, only a fully
identified old optional wake exits successfully without
writing. Missing or conflicting evidence stops with a specific cause. The
writer MUST verify the handoff run, attempt, repository, workflow event, and
source head before treating a changed or closed PR as obsolete. A missing run
is an observation failure; a mismatched run is a source-verification failure.
Neither can become a successful no-op. The
terminal writer and its dependent acknowledgment independently decide whether
the current Review Check and any approval receipt can complete. A progress
notice never supplies that receipt or bypasses a failed terminal writer.

| Operator view | Meaning and next action |
| --- | --- |
| `The optional Bugbot progress wake is obsolete; no card or receipt was written.` | A newer authorized state owns the card. Inspect the terminal writer and current Review Check; do not retry the old wake. |
| `workflow.status-card-source-unverified` with a named mismatch | A handoff, actor, workflow, ref, policy, run, attempt, or PR comparison failed. Verify the exact linked source and current PR identity. |
| `workflow.status-card-observation-unavailable` with a named inventory | GitHub did not supply complete native run, Check, or comment evidence. Inspect those observations and recheck the current SHA when available. |
| `workflow.status-card-publication-failed` with a named projection/card guard | The verified card could not be safely updated. Reconcile the named card or projection defect before rechecking. |

The Action's failure retains the localized semantic code and next action and
adds `Status card guard: <fixed reason>` only for a typed error constructed by
the trusted writer adapter. An unrelated error message is never interpolated
into that public failure. The UI includes the optional writer job's notice or error, the current status
card, terminal writer job, and `Copilot / Review` Check. A queued or canceled
progress job does not block the terminal lane by changing Review authority. A
changed PR head requires the new source run; a complete terminal publication
requires its existing exact receipt and ACK. No new public setting or migration
is needed. The safety checks and default behavior are intentionally not
configurable. Existing private evidence and earlier failures remain intact.

The incremental test budget is **nine distinct controls**: changed head,
newer run, completed successful source, older progress sequence,
same-attempt terminal card, wrong
run/attempt, wrong workflow/ref/policy or actor, incomplete run/Check/comment
inventory, and unchanged terminal receipt authority. Tests MUST assert zero
card and receipt writes on obsolete or rejected inputs and exact error codes
for failures. Existing publication, Action, deferred ACK, and Approval suites
remain required. Verify typecheck, lint, specification and documentation
validators, full hook, final-SHA CI, coverage and Bugbot Review. After the
protected Action is released, a native optional wake proven obsolete MUST show
the notice and a successful job while an unauthorized handoff MUST fail closed;
the same-head terminal writer and Review receipt must still work. If a native
trial does not produce a stale wake, retain the local proof and mark that live
condition unobserved rather than claiming it passed.

## Terminal writer revalidation budget — #1259 (2026-12-19)

**Status:** implementation candidate; the live same-head rerun is still pending. On
[PR #1256](https://github.com/vypdev/copilot/pull/1256), native analysis and CI
passed, but [terminal writer run 50490659696](https://github.com/vypdev/copilot/actions/runs/50490659696)
failed at 13:03 UTC with `workflow.status-card-observation-unavailable` and the
aggregate message “The native review observation budget was exhausted before
the final status card write.” The dependent ACK failed and the current Review
Check became failure; none of those results is reclassified. The base and head
remained fixed. Later API visibility of the run does not prove which predicate
was unavailable inside the writer's earlier window.

The writer currently invokes `readReview()` before admission, again for its
snapshot, and again immediately before the canonical comment mutation. Its
eight-attempt counter lives outside `readReview()` and is therefore shared
across all three guards. The generic fallback is reachable when a successful
earlier guard consumes the last attempt and a later guard starts with zero.
A deterministic regression reproduces that exact failure with three guards
that each require four observations. This is a local control-flow defect;
whether a provider delay contributed to the incident remains unknown.

```mermaid
flowchart LR
  S[Initial exact run and Check] --> A[Admitted snapshot read]
  A --> F[Pre-write identity revalidation]
  F -->|all confirmed| P[Publish one canonical card and receipt]
  S -->|bounded absence| B[Named observation failure; no write]
  A -->|bounded absence| B
  F -->|bounded absence| B
```

Text equivalent: every required guard gets its own bounded read-only
observation window. Each guard confirms the same PR, base/head, source run and
attempt, trusted executable, live Review Check and progress marker. A guard
that cannot confirm its facts fails with its last safe, specific reason; it
does not reuse a prior success or publish a card. The terminal ACK still
requires the exact writer run, job and publication step before it can complete
Review. A successful card and Check are the only completed state. A pending
writer remains visibly pending. On failure, the operator sees the named
observation code, the retained old card and failed Check, then inspects the
linked native run and requests a complete current-head Review retry when the
observations are available. An ACK-only rerun with a verification receipt is
not recovery for an attempt-bound artifact.

The GitHub writer adapter owns these read windows and provider error mapping;
the existing publication use case owns snapshot equality and the pre-write
guard. The pure source/check identity rules, semantic port and presentation
catalog remain authoritative. No new configuration, threshold, model call,
runner privilege, workflow permission, artifact schema, persistent state or
private-case publication is introduced. Eight attempts per guard are fixed;
the three guards may use at most 24 native observations in one terminal writer
job. Stale, foreign, malformed, incomplete or changed observations still fail
closed. Existing one-card idempotency, locale fallback, sanitization and
mobile-readable Check and Job Summary wording remain in force.

The incremental budget is **four distinct controls**: (1) the new
three-guard/four-observation replay must publish once with an exact receipt;
(2) an exact native run persistently absent for all eight observations must
retain its specific reason and write nothing; (3) a superseding or mismatched
run must stop immediately without borrowing a previous guard's success; and
(4) a failed writer must keep the dependent ACK and Review non-successful.
The first is a strengthened regression; the latter three are retained
negative tests. Provider fakes use deterministic responses and no real wait.
The existing full hook, changed-module coverage, workflow contracts, typecheck,
lint, specification and documentation validators, final-SHA CI, Codecov and
Bugbot Review remain required. After a reviewed release reaches trusted
`master`, a live current-head run must show terminal writer, ACK and Review
success under the same exact identities; a local test alone does not close
this incident. Update [the operator failure guide](../docs/bugbot/failure-scenarios.mdx)
and the capability catalog alongside this SDD. The earlier failed run and
the #975 negative qualification remain historical evidence.

## Proposed change: Terminal Bugbot writer publishes a complete failed Review with actionable findings

- Status: Draft
- Catalog capability: bugbot-review-state-reconciliation

### 1. Executive summary

This update to `specs/bugbot-review-state-reconciliation.md` defines how the terminal writer handles a failed native producer whose Review completed with actionable findings. The writer may publish that failed outcome only after independently verifying the exact producer, its causally linked failed Review Check, and the active ACK for the same repository, pull request, base, head, run, and attempt. The Review Check remains failed; publication never implies approval or merge eligibility.

### 2. Problem, current behavior, and evidence

Issue #1262 reports that the protected terminal writer rejected PR #1256’s complete actionable Review. The reported native `Copilot / Review` Check failed with the title “Copilot found actionable findings”; the producer job also failed under `BUGBOT_FAIL_ON_UNRESOLVED=true`, while the dependent ACK succeeded. The protected writer then failed at `Publish canonical comment` with `workflow.status-card-source-unverified` and did not publish the terminal result. The issue identifies this as distinct from the earlier observation-budget failure and from a successful producer whose ACK was not visible.

The intended result is an accurate terminal status card and receipt that retain the failed Review Check and run results. Admission requires independent evidence tying the failed producer to a complete Review with actionable findings, its failed Check, and the active ACK. A technical or runtime failure, incomplete or untrusted evidence, unrelated source, or ambiguous identity remains blocked. Preserve the canonical card’s last verified history; report a specific unresolved state and recovery action when verification cannot be completed. The issue provides public run and Check identifiers as reproduction evidence; they do not establish implementation behavior in the selected source revision.

### 3. Actors, surfaces, and terminology

The affected surface is the protected terminal writer for pull requests and its handoff from the native Review producer and dependent ACK. “Complete actionable Review” means the Review reached completion and reports actionable findings; it does not mean the Check succeeded. “Exact producer” means independently verified repository, pull request, base, head, workflow executable identity, run, and attempt. “Active ACK” means the matching dependent acknowledgment is verified as active for that same source attempt. The terminal card and receipt communicate the verified outcome; neither changes the Review Check conclusion or grants guarded approval or merge.

### 4. Goals, non-goals, and fixed invariants

**Goals.** Admit and publish a complete actionable Review despite the expected failed producer outcome only when the exact native producer, its causally documented failed `Copilot / Review` Check, and the active ACK are independently verified. Retain the Check as failed, preserve the card’s last verified history, and publish an accurate terminal card and receipt. Keep later recovery by a trusted clean Review on the current head subject to the existing CI, coverage, Review, and guarded-approval conditions. When admission is uncertain, fail closed with a specific unresolved state and recovery action.

**Non-goals.** This change does not convert a failed Review into success, infer approval or merge eligibility, admit provider or runtime failures as finding results, or change the protected default-branch executable identity, self-hosted placement, existing permissions, variables, A→B mode, or finding threshold.

**Fixed invariants.** Verify source identity and evidence independently across repository, pull request, base, head, workflow executable, run, attempt, Check, and ACK. Provider failure before a completed Review, absent or incomplete evidence, foreign producers, wrong workflow bytes or target branch, stale base or head, wrong attempt, and missing, contradictory, foreign, or ended ACK remain inadmissible. Duplicate or out-of-order handoffs and uncertain provider readback must not overwrite the latest verified card or publish a stale receipt. No failed source is generalized into success; approval and merge remain blocked until the existing guarded conditions pass. Preserve the observed failed writer run and failed Review Check as negative evidence.

| Requirement | Behavior |
| --- | --- |
| SDD-I1262-U2-R1 | Admit only a complete Review with actionable findings when the exact native producer, its failed Check documented as resulting from that Review, and the active ACK are independently verified; retain the Check in failure and block approval and merge. Technical failures, partial evidence, unrelated sources, or ambiguous identity remain inadmissible. |

### 5. Current versus proposed product journey

For this delta, the protected terminal writer may publish the complete actionable-finding outcome of a native Review even when the producer job exits with failure because `BUGBOT_FAIL_ON_UNRESOLVED=true`. The failed `Copilot / Review` Check remains failed and is retained in the terminal status card and receipt. The writer admits that outcome only after independently verifying the exact repository, PR, base, head, native producer workflow executable, run and attempt, completed failed Review Check with documented actionable findings, and active dependent ACK for that same attempt. The canonical card history remains intact; an admitted publication adds an accurate failed terminal result. A failed Review never authorizes approval or merge. Later clean Review on the current head follows the existing recovery path. See the immutable retained owner’s terminal writer contract and related issue #1262.

The reported failure on PR #1256, including writer run `50504451510`, Check `155823403571` and ACK job `155834807998`, is incident evidence, not proof that the writer admitted or published the result. Preserve those observed failures as negative evidence. The target user-visible behavior is an accurate terminal card and receipt only after exact source evidence is verified.

### 6. Functional behavior and state model

Extend the retained admission state model with one narrowly defined eligible source outcome: a complete Review with actionable findings whose native producer failed as the documented consequence of that Review. Treat the Review Check’s failed conclusion as authoritative historical state; do not convert the producer or Check to success. Independently validate the exact source identity and causal relationship, the failed Check’s finding outcome, and the active ACK. Admit and publish only when all are consistent for the same repository, PR, base, head, run and attempt.

Provider or runtime failure before a complete Review, missing or partial Review evidence, a foreign producer, wrong workflow bytes, changed or unreadable base/head, wrong run, attempt or Check, ambiguous identity, or missing, contradictory, foreign, queued inconsistently, or finished ACK is inadmissible. These paths preserve the last verified card, publish no new terminal card or receipt, and expose a specific safe failure state and recovery action. Duplicate or out-of-order handoffs cannot replace newer verified history or publish a stale receipt. A later exact-head clean Review recovers through the existing lifecycle; approval remains blocked until all existing Review, CI, coverage and guarded approval conditions pass. Retain all other source reconciliation behavior and cases in the immutable owner.

### 7. User-facing configuration

No new user-facing setting, threshold, permission, or migration is introduced. Keep the protected default-branch executable identity, self-hosted placement, existing permissions and variables, A→B mode, and finding threshold unchanged. `BUGBOT_FAIL_ON_UNRESOLVED=true` continues to make an actionable Review fail; that failure is represented accurately in the terminal card and receipt only when the exact evidence and active ACK satisfy the admission rules. Otherwise show a specific safe failure and recovery action. Do not expose private model output, corpus metrics, or raw logs.

### 8. Clean Architecture design

Keep the existing separation between source verification, terminal publication, and dependent ACK. The protected writer’s trusted adapter independently observes and validates the native producer identity, exact workflow executable, PR comparison, run and attempt, completed Review Check and its actionable-finding outcome, plus the active dependent ACK. The publication path receives only a fully verified source projection and preserves canonical card history while recording the failed Review outcome and exact receipt. The ACK remains bound to the exact writer run, job and publication step. Neither producer failure alone nor an ACK alone supplies Review evidence.

On incomplete, conflicting, stale, untrusted or unavailable observations, fail closed with the existing semantic guard and safe operator guidance; do not write a card or receipt. Retain existing idempotency, ordering, readback and current-head protections. No new runner privilege, workflow permission, persistent state, artifact schema, model call, or compatibility layer is part of this delta. The target file is the existing owner `specs/bugbot-review-state-reconciliation.md`; retain its contract and cases while adding the complete actionable failed-Review outcome and its controls.

### 9. UI/UX and content contract

La tarjeta de estado y el recibo terminal deben describir el resultado verificado como un Review fallido con hallazgos accionables. La interfaz debe conservar visible el Check `Copilot / Review` en estado `failure`; no debe presentar el resultado como limpio, satisfactorio ni aprobado. Si el publicador no puede verificar de forma independiente la identidad y el estado requeridos, debe mostrar un estado de publicación no resuelto con una explicación segura y una acción concreta para volver a verificar o corregir la evidencia. No debe inferir aprobación ni permitir el merge a partir de este resultado fallido.

### 10. Failure, recovery, and cleanup

El fallo deliberado del productor tras completar un Review con hallazgos accionables no invalida por sí solo el Review: el publicador puede admitirlo únicamente cuando la evidencia completa confirma el productor nativo exacto, el Check fallido causado por ese resultado y el ACK activo para el mismo repositorio, PR, base, head, ejecución e intento. Debe conservar el Check fallido y publicar una sola tarjeta terminal precisa y su recibo. Fallos técnicos o del proveedor, Review ausente o incompleto, identidad o evidencia contradictoria, ACK ausente o terminado, bytes de workflow no confiables, y transferencias duplicadas o fuera de orden deben bloquear la publicación; no deben sobrescribir el último historial verificado ni emitir un recibo obsoleto. Ante incertidumbre de lectura posterior, indicar el estado sin resolver y la acción de recuperación segura. Un Review limpio y confiable posterior para el head actual reemplaza normalmente la tarjeta fallida, sujeto a las condiciones existentes de CI, cobertura y Review.

### 11. Security, permissions, and privacy

La admisión debe basarse en verificaciones independientes y coincidentes del repositorio, PR, base, head, workflow ejecutable confiable, ejecución e intento, Check de Review fallido y ACK dependiente activo. La evidencia de un productor ajeno, de otra identidad o intento, de bytes de workflow modificados o ilegibles, de una rama objetivo incorrecta o de un ACK extranjero, contradictorio o terminado no concede autoridad de publicación. Mantener sin cambios la identidad del ejecutable protegido en la rama predeterminada, la ubicación self-hosted, los permisos existentes, las variables, el modo A→B y el umbral de hallazgos. No exponer salidas privadas del modelo, casos privados, métricas del corpus ni registros sin depurar.

### 12. Observability and operational UX

La tarjeta y el recibo deben reflejar el resultado terminal verificado, con estado fallido para el Review y sin ocultar el Check fallido ni los resultados de ejecución observados. Cuando la admisión o la lectura posterior no pueda verificarse, comunicar un estado no resuelto específico y una acción de recuperación segura, sin afirmar éxito ni reemplazar el último estado verificado. La aceptación observable exige conservar el fallo registrado y permitir distinguir un Review completo con hallazgos de un fallo técnico o evidencia incompleta.

### 13. Compatibility, migration, rollout, and rollback

Este delta actualiza el contrato propietario existente en `specs/bugbot-review-state-reconciliation.md`; conserva sus requisitos, casos y comportamiento previo. No cambia el ejecutable protegido instalado ni las condiciones de aprobación o merge. La corrección se puede especificar y revisar sobre la base seleccionada; verificar posteriormente el publicador protegido instalado en la rama predeterminada es validación de despliegue, no requisito previo para redactar o validar este contrato.

### 14. Testing strategy and numeric budget

This update adds a minimum of nine distinct controls for terminal admission of a failed producer after a complete actionable Review. The budget covers: admission with an exact native producer, causally documented failed Review Check, and active ACK; missing completed Review evidence; provider or runtime failure without a finding outcome; mismatched repository, PR, base, head, run, attempt, or Check producer; changed or unreadable trusted workflow bytes, wrong target branch, or untrusted executable; missing, contradictory, foreign, or finished ACK; duplicate or out-of-order handoffs and uncertain readback; recovery through a later trusted clean Review on the current head while approval remains guarded by all existing conditions; and a completed Review that mixes actionable and unknown finding states. Each control asserts retained Check and run results and checks that inadmissible evidence cannot publish a terminal card or receipt. Use public synthetic fixtures with deterministic observations; do not use private cases or model output. This is an incremental minimum alongside the retained owner’s existing suites, not a claim that those suites were rerun or that the total contract is covered by this budget.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Review-state reconciliation | 9 | Exact source admission, fail-closed boundaries, later recovery, and ambiguous finding-state rejection. |
| Total | 9 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory2-C01 | Review-state reconciliation | SDD-I1262-U2-R1 | Given a complete Review with actionable findings, independently verify the exact native producer, its causally documented failed Check, and the active ACK; admit the Review, retain the Check in failure, and block approval and merge. |
| inventory2-C02 | Review-state reconciliation | SDD-I1262-U2-R1 | A failed producer without a completed exact Review Check cannot publish a terminal card or receipt. |
| inventory2-C03 | Review-state reconciliation | SDD-I1262-U2-R1 | A provider or runtime failure without a completed finding outcome remains blocked even when producer and ACK identities match. |
| inventory2-C04 | Review-state reconciliation | SDD-I1262-U2-R1 | A foreign repository, PR, base, head, run, attempt, or Check producer cannot attest the failed Review. |
| inventory2-C05 | Review-state reconciliation | SDD-I1262-U2-R1 | Changed or unreadable workflow bytes, a wrong target branch, or an untrusted executable deny publication. |
| inventory2-C06 | Review-state reconciliation | SDD-I1262-U2-R1 | A missing, contradictory, foreign, or already finished ACK does not bridge the failed producer. |
| inventory2-C07 | Review-state reconciliation | SDD-I1262-U2-R1 | Duplicate or out-of-order handoffs and uncertain readback preserve the latest verified card and receipt. |
| inventory2-C08 | Review-state reconciliation | SDD-I1262-U2-R1 | A later trusted clean current-head Review recovers normally while approval stays subject to all existing guards. |
| inventory2-C09 | Review-state reconciliation | SDD-I1262-U2-R1 | A completed failed Review containing both actionable and unknown finding states cannot carry the completed-actionable marker; the terminal writer remains fail-closed. |

### 15. Documentation and discoverability

Update the operator guidance in `docs/bugbot/failure-scenarios.mdx` with the distinction between a complete actionable Review that intentionally leaves its Check failed and a producer or provider failure before a complete Review. Explain the visible terminal card and receipt, retained failed Check, fail-closed conditions, ambiguous finding-state rejection, and recovery action. Keep the issue, terminal card, receipt, and Check linked by exact source identities, and do not imply that a failed Review authorizes approval or merge. The owning specification remains `specs/bugbot-review-state-reconciliation.md`. Documentation and structural review do not establish executed tests, publication, or deployed writer behavior.

| Path | Change |
| --- | --- |
| specs/bugbot-review-state-reconciliation.md | update |
| docs/bugbot/failure-scenarios.mdx | update |

[specs/bugbot-review-state-reconciliation.md](bugbot-review-state-reconciliation.md)

### 16. Acceptance scenarios

1. Given a complete actionable Review, independently verified exact native producer, failed Review Check documented as resulting from that Review, and active ACK for the same repository, PR, base, head, run, and attempt, when the protected terminal writer reconciles the result, then it publishes an accurate failed terminal card and receipt while retaining the failed Check and blocking approval and merge.
2. Given a producer failure without a completed exact Review Check, when the writer evaluates admission, then it publishes neither a finding result nor a receipt and retains the failure evidence.
3. Given a provider or runtime failure without a documented actionable finding outcome, even when the producer failed and an ACK is active, then admission is denied and the outcome is not presented as a completed Review.
4. Given a mismatched repository, PR, base, head, run, attempt, Check producer, target branch, trusted workflow bytes, or executable identity, when evidence is reconciled, then the writer fails closed with a specific safe diagnostic and no unauthorized publication.
5. Given an ACK that is missing, queued with a contradictory conclusion, foreign, or already finished, when the writer evaluates the failed producer, then the ACK does not bridge the failure and the prior verified card remains intact.
6. Given duplicate or out-of-order handoffs or uncertain provider readback, when the writer processes them, then it does not overwrite the latest card or publish a stale receipt; the unresolved state and recovery action are visible.
7. Given a later trusted clean Review on the current head, when its exact evidence is reconciled, then it replaces the failed card under existing rules; guarded approval remains blocked until all existing CI, coverage, and Review conditions pass.
8. Given an operator reading the terminal status after an actionable finding, then the failed Review state, retained Check, next action, and approval/merge restriction are understandable without relying on color or private evidence.

### 17. Requirements traceability

SDD-I1262-U2-R1 is exercised by the complete actionable Review admission scenario: verify the exact native producer, its causally documented failed Check, and active ACK independently; publish the failed result while retaining the Check and blocking approval and merge. The same requirement is exercised negatively by incomplete Review evidence, non-finding provider/runtime failure, identity or executable mismatch, and missing or contradictory ACK scenarios. Duplicate/out-of-order handoffs and uncertain readback exercise its fail-closed boundary and preservation of verified state. The clean current-head recovery scenario exercises the requirement’s boundary: a later clean Review may recover normally, while existing approval and merge guards remain in force. The retained owning contract and cases in `specs/bugbot-review-state-reconciliation.md` remain authoritative; the bounded inventory defines nine incremental cases and their shared requirement trace. Publication review must separately establish that the specification satisfies the required format, internal and cross-document consistency is checked, and reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisite for those validation outcomes are unverified in the selected source review; no command declaration or specification of this delta is evidence that checks ran or passed.

| Requirement | Cases |
|---|---|
| SDD-I1262-U2-R1 | inventory2-C01, inventory2-C02, inventory2-C03, inventory2-C04, inventory2-C05, inventory2-C06, inventory2-C07, inventory2-C08, inventory2-C09 |

### 18. Implementation sequence

Retain the existing contract and cases in `specs/bugbot-review-state-reconciliation.md`; this update adds the #1262 failed-producer reconciliation delta. Define and verify an admission path that accepts a complete actionable Review only when the exact native producer, its failed `Copilot / Review` Check documented as resulting from that Review, and the active ACK are independently verified for the same repository, PR, base, head, run, and attempt. Preserve the failed Check and producer result. Publish an accurate terminal status card and receipt, while blocking approval and merge. Technical or provider failure, partial or ambiguous evidence, foreign identity, stale revision, wrong workflow executable, or missing or ended ACK remains fail-closed. Preserve the last verified card history, prevent duplicate or out-of-order handoffs from publishing stale state, and allow a later trusted clean Review on the current head to recover under the existing guarded approval conditions. Keep the existing protected writer identity, placement, permissions, variables, A→B mode, and finding threshold unchanged. Exercise the specified public synthetic fixture and focused writer/workflow behaviors; retain the observed failed writer run and failed Review Check as negative evidence. Update the operator failure guide and capability catalog with the implementation. Repository command invocations and the concrete prerequisites for the requested hook, tests, final-SHA CI, coverage, and Review are unverified in this drafting context; specify their validation outcomes without treating a declaration or command name as execution or acceptance.

### 19. Definition of Done

The delta is complete when the format is valid; internal and cross-document consistency is checked; and reciprocal catalog ownership, paths, and evidence agree with the generated view. The focused acceptance demonstrates admission and publication for a complete actionable Review with independently verified exact producer, causally documented failed Check, and active ACK, while retaining the failed Check and blocking approval and merge. Negative coverage demonstrates fail-closed behavior for incomplete or technical failures, mismatched repository/PR/base/head/run/attempt/Check, changed or unreadable trusted workflow identity, untrusted executable or target branch, and absent, contradictory, foreign, or finished ACK. Duplicate or out-of-order handoffs must not overwrite the latest card or publish a stale receipt; readback uncertainty must expose a specific unresolved state. A later exact-head clean Review must replace the failed card normally, with guarded approval still subject to all existing CI, coverage, and Review conditions. Preserve existing source and protected writer identities, terminal card history, and fail-closed readback. The concrete repository verification invocations and prerequisites remain unverified; command declaration alone does not establish a passing check or acceptance.

### 20. References and decisions

Issue #1262 reports the protected terminal writer rejecting a complete actionable Review after the native `Copilot / Review` Check and producer failed, while the dependent ACK succeeded. Its expected behavior is accurate failed Review publication without treating failure as approval or merge authorization. The issue identifies #1259/#1260 as observation-budget work and #1079 as the distinct successful-producer/ACK-visibility case. The immutable retained owner is `specs/bugbot-review-state-reconciliation.md`; the selected base is `8c9307d03191d3074caa6b05207a18d405d2e42a`. The issue reports the #1260 correction on `develop`, not yet installed on protected `master`; live verification on that protected deployment is subsequent deployment evidence, not a prerequisite for this specification delta.

### #1262 implementation note — failed actionable Review admission

The native producer now emits a bounded, machine-readable completed-finding marker only when its own final Review evidence is complete, the unresolved finding policy intentionally makes the Review fail, and no technical failure is present. The marker binds repository, PR, base, head, source run and attempt, and finding count. The protected writer reads the exact completed failed Check from GitHub Actions, validates its producer identity and marker, then requires the exact native workflow executable, failed producer job, active dependent ACK, current PR and latest source attempt before publishing a failed terminal card and receipt. It never changes the Review conclusion or relaxes approval. A malformed, duplicated or foreign marker, non-finding failure, untrusted workflow, stale attempt or missing/ended ACK remains blocked. The marker is generated from verified result state, not from model-provided text; user-provided summary text containing the marker prefix is escaped.

The incremental executable budget now has nine distinct behaviors: complete actionable admission; missing completed Check; technical failure; foreign identity or attempt; untrusted workflow or target; absent or ended ACK; duplicate or obsolete handoff; later clean same-head recovery; and rejection of a completed Review containing any unknown finding state. A failed Review with both actionable and unknown states must not carry the completed-actionable marker, so the protected writer cannot mistake uncertainty for a verified finding-only failure. Focused policy, observation and writer tests cover those boundaries, followed by full hook, exact-head CI, coverage and Review. A public synthetic PR with one finding is the live acceptance fixture; the original failed run and Check remain negative evidence. The operator guide at `docs/bugbot/failure-scenarios.mdx` explains the red Review and the terminal card without exposing model responses.

### Protected workflow migration remains source-bound — #1301 (2026-12-26)

**Observed problem and decision.** PR #1284 at `11c4894d715c56ef54e25d9252c4f76108ef3804` changed the native PR workflow. Its analysis completed, while the trusted writer rejected its terminal handoff as `workflow.status-card-source-unverified`; the dependent acknowledgment and guarded gate failed. The protected writer requires byte equality among the PR base, PR head and authoritative default workflow before accepting a native `pull_request` producer. That rejection is the correct trust boundary, but its generic diagnostic obscured the migration action. The prior failed checks remain failed evidence. The change here classifies the exact mismatch and documents a staged rollout; it does not authorize the candidate executable or assert that #1284 is ready to merge.

```mermaid
flowchart LR
    Candidate[PR changes protected workflow] --> Denied[Native handoff rejected]
    Denied --> Trusted[Trusted default source reviews exact head]
    Trusted --> Decision[Maintainer reviews workflow and checks]
    Decision --> Promotion[Normal merge and release promotion]
    Promotion --> Canary[Verify installed source and fresh guarded canary]
```

Text equivalent: a workflow-changing PR first has a blocked native handoff. Before a guarded required rule is installed, an authorized trusted-default comment Review may inspect the exact head independently. A maintainer then evaluates that Review, CI, coverage and the workflow diff, and separately decides whether the documented red native check can be accepted under existing branch rules. Normal promotion installs the reviewed revision on the default branch. The guarded rule is configured only after source alignment and a fresh canary; no prior failure is converted to success. If a guarded rule is already active, its comment command reruns that required workflow and is not an ordinary Review substitute. That migration remains blocked until another independently trusted producer is available.

| State | Visible result | Allowed action | Safety boundary |
|---|---|---|---|
| Candidate pending | Review is running; no migration decision | Inspect exact SHA and source | No early approval or merge |
| Native source changed | `workflow.status-card-source-unverified`; prior card retained | Inspect workflow diff and trusted-default migration path | Candidate does not attest itself |
| Trusted review complete | A separate same-head Review Check and source run are visible | Maintainer examines CI, coverage, Review and diff | Red native Check remains red; no automatic approval |
| Promotion partial | `develop` has candidate, default branch does not | Promote by reviewed release workflow | Guarded rule remains unqualified |
| Installed and canary clean | Default and target source agree; new protected attempt completes | Enable guarded rule only after its live acceptance | Fresh gate, not a borrowed receipt |
| Source or identity uncertain | Named blocker with linked attempt | Repair the source/read, rerun on current head | No card, receipt, Approval or gate from uncertainty |

**Contract and architecture.** A pure classifier in `approval_review_executable_provenance` distinguishes trusted identical bytes, a candidate head change, target/default drift and a missing published Action. The protected writer adapter maps those results to specific safe operator reasons while preserving the existing `workflow.status-card-source-unverified` failure code and no-write outcome. The Approval adapter continues to consume only the trusted boolean; it must not treat a migration classification as approval evidence. The independent `issue_comment` source is admitted only through the existing default-branch run, exact repository/PR/head/base, Check, writer and ACK guards. The application use case, presentation and GitHub adapters retain their existing dependency direction and idempotent card update. No new durable state, port, secret, token permission, runner location, model, variable, retry budget or bypass flag is introduced. CI typecheck, workflow contract validation and the existing architecture checks must continue to enforce those boundaries.

**Operator-facing example (public synthetic text).**

```text
Copilot / Review — source unverified
This PR changes the protected Review workflow. Its native run cannot attest itself.
Next: inspect the exact workflow diff and use the trusted-default migration procedure.
The previous verified card remains; this attempt produced no Approval receipt or guarded gate success.
```

The Check and Job Summary must show the status and one next action before technical detail, with links to the PR, exact run and [recovery guide](../docs/bugbot/failure-scenarios.mdx). The message must not render PR or model text as trusted Markdown, leak raw logs or private case content, or rely on color alone. Existing locale selection and fallback apply; no new translation key is required. A repeated handoff updates no card and creates no duplicate success. A changed head or base invalidates the prior trusted review and requires a fresh attempt. Cancellation and source API failure remain blocked with their existing specific diagnostics.

**Configuration and rollout.** Existing `PR_APPROVAL_POLICY` and `BUGBOT_VERIFICATION_MODE` values, defaults and precedence are unchanged. The source equality and no-write rules are fixed and cannot be configured away. Recommended migration: keep guarded enforcement unactivated while reviewing a protected workflow revision, obtain independent same-head trusted-default Review, require public CI/coverage and maintainer scrutiny, use only a separately authorized normal merge if current branch rules permit the still-red native check, promote the revision to default, verify matching source bytes and pinned rule, then run a fresh guarded canary. Alternative when a guarded rule is already active: leave the migration blocked and prepare a separately trusted source; a comment recheck of the same required workflow is not evidence that the candidate is safe. Rollback restores a previously reviewed workflow through the same trust process and requires a fresh current-head canary. No historical #975 oracle or failed Review is reclassified.

**Incremental test budget: seven distinct cases**, additive to the retained reconciliation and guarded-approval budgets. Public synthetic fixtures and deterministic provider fakes are required; no private case or live wait is part of unit verification.

| Case | Layer | Required observation |
|---|---|---|
| M01 | Pure policy | Identical base/head/default with one published Action remains trusted. |
| M02 | Pure policy | Changed head is classified as migration and remains untrusted, including altered Action and harmless-looking comments. |
| M03 | Pure policy | Equal PR-controlled base/head differing from default is target drift, not authority. |
| M04 | Pure policy | Identical bytes with no single published Action remain untrusted. |
| M05 | GitHub writer | Changed head reports the migration reason and writes no card or receipt; target drift reports a different action. |
| M06 | GitHub writer | A separate exact-head default-branch comment recheck can publish its own authenticated Check/receipt after a failed native attempt, without borrowing the native Check or reading candidate workflow bytes for authority. |
| M07 | GitHub writer | Equal base, head and default workflows without a published Copilot Action report the specific untrusted-producer reason and write no card or receipt. |

Changed coverable lines must be covered under the repository thresholds; pure classification branches require full exercised outcomes. Run focused tests, full hook and coverage, specification/catalog and documentation validators, graph update, then exact-head CI, public diff coverage and Bugbot Review. The **live acceptance** additionally requires a public workflow-changing migration candidate reviewed by the trusted default source, recorded maintainer decision under the effective branch rule, installed source equality and a fresh guarded C14–C17 canary. A red native Review or gate is retained and cannot qualify that canary. #1301 stays open until that sequence is observed; local tests alone only qualify the code and guidance.

**Traceability and documentation.** M01–M04 exercise the fixed source classifier; M05 and M07 exercise distinct writer diagnostics and the no-write rule; M06 exercises the independent recheck boundary and exact receipt. `docs/bugbot/failure-scenarios.mdx` owns the operator decision tree; `docs/pull-requests/guarded-approval.mdx` must state the activation and canary prerequisite after #1284 lands. `specs/catalog.json` and generated `specs/CATALOG.md` must register the updated owner and evidence. The implementation sequence is classifier and failing controls, writer presentation, operator guidance and SDD/catalog, full validation, exact-head remote checks, trusted installation and live canary. Definition of Done requires all seven controls, complete diff coverage, green exact-head CI and Review for the correction PR, consistent docs/catalog, an inspected independent migration review, and a fresh protected canary. Until the last two live observations exist, the rollout is pending even if this code merges.

### Completed review with actionable findings has its own terminal diagnosis — #1319 (2026-12-28)

**Status and evidence.** Implementation candidate; exact-head remote acceptance and installation remain pending. PR #1318 at `383879ede5b66d0b637511c3f62680e0ad680175` produced an inline finding before each of its native and authorized recheck runs ended with `workflow.failed`. The finding timestamps demonstrate an actionable review outcome; they do not prove a provider failure. PR #1321 at `65d83af369ee069eebfc8f706bdf24b3f8920f63` then exposed a distinct classification defect: valid actionable counts can accompany a `partial` review outcome, and that outcome must not be described as completed. Both red runs and their inline threads remain historical evidence. Maintainers need terminal explanations that identify the verified outcome without exposing finding text.

```mermaid
flowchart LR
    R[Bugbot review attempt] --> F{Verified finding state and outcome}
    F -->|Actionable, completed outcome and blocking| B[Completed findings diagnostic and red Review]
    F -->|Actionable, incomplete or unverified outcome and blocking| I[Incomplete review diagnostic and blocked Review]
    F -->|Contradictory no-findings outcome| U
    F -->|Unknown or malformed| U[Provider contract diagnostic and red Review]
    R -->|Execution error| E[Existing execution diagnostic and red Review]
    B --> C[Correct findings, then recheck current revision]
    I --> D[Inspect coverage and outcome, then recheck current revision]
```

Text equivalent: finding counts and outcome telemetry are projected independently. Blocking actionable findings with a verified completed outcome report `workflow.actionable-findings`; partial, failed, superseded or absent outcome evidence reports `workflow.review-incomplete` unless a prior execution error has a narrower code. A contradictory `no-findings` outcome with actionable counts, unknown state, or malformed projection keeps `provider.contract-invalid`, makes Review fail and cannot emit a verification receipt. A real execution error keeps its existing code. All paths remain blocked until their own cause is addressed; no old red Check becomes green.

**Product and configuration contract.** No setting, threshold, model choice, permission or retry loop changes. The existing `failOnUnresolved` choice still decides whether actionable findings make the Action fail; dry-run remains exempt. When the choice is enabled, `workflow.actionable-findings` MUST be nonretryable with identical completed evidence and MUST say the review completed, the findings need correction or resolution, and a new current-revision recheck follows that correction. `workflow.review-incomplete` MUST be nonretryable with identical partial or unverified evidence, avoid claiming completion, and direct inspection of review coverage and outcome before recheck. An actual execution error MUST retain its prior semantic code; unknown finding states and contradictory `no-findings` telemetry MUST remain contract-invalid. The latter contradiction MUST force a failed Review and suppress any verification receipt even when `failOnUnresolved` is false. The published finding threads, Review Check, Job Summary and Action annotation are the operator surfaces. The code and localized copy must not include finding bodies, model responses, PR content, credentials, or raw provider errors.

**Architecture and UX.** The pure error metadata owns the closed codes, nonretryable classification and English fallback; the locale catalog owns Spanish copy; Action completion combines verified finding-state and outcome projections after result publication. The shared contradiction predicate is also consumed by native Check projection so a `no-findings` label cannot produce a positive receipt over actionable counts. Provider adapters and the Approval observer do not infer completion from an error string. The presentation order is impact, cause, action, retained state. Completed example: “Review completed with unresolved actionable findings. Correct or resolve the linked findings, then recheck this revision.” Incomplete example: “A complete review could not be established while actionable findings remain. Inspect coverage and outcome, then recheck this revision.” Any already published Review Check and findings remain available; no approval is implied. A true execution failure keeps its different code and recovery. No extra PR comment is needed; the Action failure annotation carries the specific code while the existing Check and Job Summary retain the review result when their normal publication paths run.

**Recovery, rollout and safety.** The diagnostics are additive to the public error taxonomy and work through the existing `failOnUnresolved` input. They apply only to new runs after the reviewed Action is installed on the trusted default source; historical checks are not rewritten. A duplicate or same-head retry before correcting findings or missing coverage remains blocked. After correction, the normal exact-head Review and Approval gates still decide eligibility. Rollback restores the prior generic code but cannot erase or turn a failed Review green. This change adds no write, runner privilege or provider call.

| Area | Minimum distinct cases | Evidence |
|---|---:|---|
| Pure error contract | 2 | Both new codes are typed, nonretryable and supply safe action/retained state. |
| Localization and presentation | 2 | English and Spanish distinguish completed, incomplete and execution-failed outcomes without private text. |
| Completed finding states | 2 | Open/reopened and verification-required states fail with the specific code when policy enables blocking. |
| Incomplete or unverified outcome | 3 | Partial, another noncompleted outcome and absent telemetry do not claim a completed review. |
| Contradictory outcome | 1 | `no-findings` telemetry with actionable counts is contract-invalid. |
| Native Check and receipt | 2 | The same contradiction fails Review and withholds a verification receipt even when findings policy is nonblocking. |
| Failure separation | 1 | An actual execution error retains `workflow.failed` instead of becoming a finding outcome. |
| Bot-authored and exact Review boundary | 1 | Finding-only failure remains blocked in the bot-authored route; no approval authority is created. |
| **Additional minimum** | **14** | Existing complete-state, unknown-state, dry-run, Review Check, and approval tests remain required. |

**Acceptance and traceability.** Given a completed review with blocking actionable findings, the Action failure annotation MUST identify `workflow.actionable-findings`; given partial, failed, superseded or absent outcome evidence with actionable findings and no narrower error, it MUST identify `workflow.review-incomplete` without claiming completion. The normal summary route MUST retain the finding outcome and a published Review MUST remain blocked. A bot-authored path without publishable head evidence MUST remain blocked without claiming that a Check was published. Given an actual execution failure, the Action MUST preserve its own code. Given unknown finding state or contradictory `no-findings` outcome, no completed-actionable claim is permitted; the contradiction MUST fail Review and withhold a verification receipt even under nonblocking findings policy. Given a nonblocking policy or dry-run, neither new workflow code MUST appear. `src/actions/github_action_completion.ts`, `src/application/policies/bugbot_result_finding_state_projection_policy.ts`, `src/application/policies/copilot_evidence_policy.ts`, `src/data/model/application_error.ts` and `src/application/policies/application_error_message_catalog.ts` implement these distinctions; their focused tests and `docs/security-operations/operations/error-reference.mdx` plus `docs/bugbot/failure-scenarios.mdx` make them reviewable. The implementation order is failing semantic tests, code/catalog mapping, localized documentation and catalog evidence, full hook/coverage, then exact-head remote CI/Review. Definition of Done requires fourteen distinct cases, unchanged fail-closed gates, complete coverage and documentation/spec validation, a clean final SHA, and a new installed run demonstrating the specific diagnoses; local tests alone do not claim that final observation.

### Approval observer after an accepted comment recheck — #1317

The Review producer continues to own the exact current-head Review Check and terminal acknowledgment. The bounded post-recheck wakeup and all native Approval decisions are owned by [Guarded pull-request approval](guarded-pull-request-approval.md#proposed-change-approval-check-remains-neutral-after-accepted-pr-recheck); this Review contract adds no alternate approval policy or enforced-mode authority.

### Issue-comment actionable Review terminal handoff — #1331 (2026-12-28)

**Status:** Proposed correction. **Owner:** Bugbot maintainers. **Scope:** Publish a
blocked terminal status card for a trusted `issue_comment` recheck that completed
with actionable findings, while retaining the failed Review and all approval
guards. **Decision:** admit only a causally attested finding outcome, never an
arbitrary failed producer. **Open decisions blocking readiness:** none.

**Observed evidence.** The exact-head `/copilot recheck` for [PR #1330](https://github.com/vypdev/copilot/pull/1330)
ran as [52289402515](https://github.com/vypdev/copilot/actions/runs/52289402515).
Its `Copilot / Review` Check on `354c8a92894498cc6c3d6c7c62631368b24f8bf4`
completed with failure and an external identity naming that same run and
attempt. The producer failed and its dependent ACK succeeded. The protected
[writer run 52291271948](https://github.com/vypdev/copilot/actions/runs/52291271948)
failed with `workflow.status-card-source-unverified`. The Review failure remains
valid. The code currently attests a completed actionable Check only for the
native PR workflow and requires a successful producer when bridging a completed
issue-comment run. That boundary is consistent with the observed rejection;
the deterministic synthetic replay first failed at the completed-run admission
guard with `The source workflow run is no longer active for this status card
handoff.` [#1262](https://github.com/vypdev/copilot/issues/1262) covers the
distinct native PR producer path. No private finding text or model response is
part of this evidence.

```mermaid
flowchart LR
  A[Trusted default-branch recheck] --> B[Exact failed Review Check]
  B --> C[Failed producer plus active ACK]
  C --> D[Protected writer verifies all identities]
  D --> E[Blocked terminal card and receipt]
  D --> F[Unverified source keeps prior card]
```

Text equivalent: a trusted comment recheck yields a Review Check. The protected
writer verifies the current PR comparison, exact run and attempt, actionable
Check marker, failed producer and live ACK. Complete matching evidence may
publish one blocked card and receipt. Missing or contradictory evidence keeps
the prior card and no new receipt.

| State | What the maintainer sees | Next action | Retained evidence |
|---|---|---|---|
| Pending | Review or writer in progress; no clean result claimed. | Wait for terminal result. | Existing card and Check. |
| Verified actionable | Failed Review and a card saying findings require action. | Correct findings and recheck the same head. | Failed Check, failed run, card and receipt. |
| Incomplete or foreign source | Source-verification failure; no new card or receipt. | Inspect exact run, Check and ACK identities. | Prior card, failed Review and diagnostic. |
| Superseded or canceled | Old handoff cannot replace newer state. | Inspect current PR head and latest run. | Latest verified card and all historical failures. |
| Later clean Review | Clean card only after its own exact current-head evidence. | Apply the existing guarded approval policy. | Earlier failed card remains in history. |

Representative compact PR card for the verified actionable state:

```text
Bugbot Review: blocked — actionable findings require work.
Completed: Review finished for this PR revision; its Check remains failed.
Next: correct the findings and run /copilot recheck on the current head.
Automatic approval: unavailable for this failed Review.
Evidence: Review Check and protected writer run links.
```

The pending and source-unverified views MUST say no terminal card was verified;
the later clean view MUST name only its own successful attempt. The canonical
comment is updated at most once per admitted terminal handoff. Existing English
and Spanish content and plain text links remain readable on mobile and without
color. Private finding details stay in the review surface, never in the card.

**Architecture and fixed configuration.** The pure Check marker reader owns
the completed-actionable predicate. The protected GitHub adapter owns bounded
reads of run, job, Check and current PR identities and their ordering. The
application publication path receives only an admitted source projection; the
ACK independently verifies the exact writer run and publication step. The
entrypoint owns event adaptation, never a second approval rule. The
`issue_comment` run MUST be from the authenticated default branch; its job SHA
matches that workflow revision, while the Review Check and PR identity match
the reviewed head and base. A failed producer is admissible only with the
exact completed failed Check, valid actionable marker, and active matching ACK.
The native PR path keeps its existing separate #1262 rule. A technical failure,
foreign Check, wrong run/attempt, mismatched base/head, incomplete pagination,
untrusted executable, stale PR or finished ACK MUST remain fail closed. No
permission, runner, model, `BUGBOT_VERIFICATION_MODE`, approval threshold,
variable or durable orchestration state changes. The internal status-card
terminal marker may carry authenticated run creation order in schema 2;
existing schema 1 cards remain readable without migration. These provenance rules are not
configurable. Existing in-flight handoffs are not reinterpreted; replay must
create a new trusted attempt. Rollback retains the prior card and failed Check.

**Test budget: at least 20 distinct controls after the #1344 Review**, comprising the
original #1330 minimum of 16, three additional same-head ordering controls from
#1333, and one separate actionable-finding control added after #1344 exposed a
gap in the earlier clean-only fixture.
Use synthetic public fixtures and deterministic clocks/ports rather than live
model or provider calls:

| Area | Minimum | Behavior |
|---|---:|---|
| Pure Check identity and marker | 3 | Exact failed issue-comment Check, forged marker, wrong run/attempt. |
| Writer source and job admission | 6 | Matched failed producer plus live ACK; wrong job SHA, wrong conclusion, missing ACK, finished ACK, incomplete inventory. |
| Currentness and idempotency | 3 | Stale head/base, newer run, duplicate terminal handoff. |
| Presentation and receipt | 2 | Blocked card and failed Check retained; EN/ES action and private-text exclusion. |
| Integration and recovery | 2 | Bot-authored native PR job skipped with trusted recheck; later clean Review replaces blocked card without approving the failed attempt. |
| Same-head terminal ordering (#1333) | 3 | Older native progress, older completed native attempt, and a newer same-head run. |
| Actionable comment terminal (#1344) | 1 | An ordered failed comment finding remains visible after an older native wake. |
| **Total after #1344** | **20** | The #1330 subtotal remains 16 and the original #1333 controls remain distinct; previous #1262 cases remain in force. |

New pure branches require complete branch coverage. Changed adapter and
presentation paths retain repository coverage gates; workflow tests parse
structure and job identities rather than matching prose. The full hook,
specification validator, build, typecheck, CI, coverage and exact-head Review
must pass. Human acceptance inspects a synthetic blocked card on a narrow
screen and confirms the failed Check and withheld Approval, then a later clean
attempt. A green local test is not proof of installed publication.

**Documentation and traceability.** Update
`docs/bugbot/failure-scenarios.mdx` with the two verified terminal paths
(native PR and issue-comment), precise failure recovery and current-head
recheck. Keep setup and configuration docs unchanged because no setting or
permission changes. Update `specs/catalog.json`, generate `specs/CATALOG.md`,
and retain this SDD as the architecture owner.

| Requirement | Owner | Test/evidence | Documentation |
|---|---|---|---|
| Admit only exact actionable issue-comment failure | Check marker policy and protected writer adapter | Marker, run/job/Check and integration controls | Failure scenarios |
| Preserve fail-closed provenance and ordering | Writer adapter and publication use case | Foreign, missing, stale and duplicate controls | Failure scenarios |
| Keep Review failed and Approval unavailable | Status card projection and existing Approval gate | Blocked card, receipt and later clean controls | Failure scenarios |

**Acceptance and sequence.** First add a failing synthetic reproduction for
the source run, failed Check, failed producer and active ACK; then extend the
pure admission predicate and protected adapter without changing Approval.
Add negative identity, race and retry tests before the positive card/receipt
case. Update docs and catalog together, then run all repository gates. A
current-head installed recheck with actionable findings must publish exactly
one blocked card while Review stays failed and Approval withheld; a technical
failure or forged source must publish none, and a later clean recheck must
recover under existing guarded rules. The failed #1330 writer run remains
historical negative evidence. Primary provider contracts are GitHub's
[Check runs API](https://docs.github.com/en/rest/checks/runs) and
[workflow jobs API](https://docs.github.com/en/rest/actions/workflow-jobs).

**Same-head terminal/progress ordering follow-up (#1333).** An authenticated
issue-comment finding may finish after a native PR review started. The
comment's terminal card records its source run creation time, run ID and
attempt in an internal marker. A delayed progress or terminal wake from an older native
run on the same head MUST leave that terminal card unchanged and publish no
receipt for the obsolete terminal attempt; a run created
later MUST still be able to publish live progress. Missing or malformed order
on the older wake fails closed to the existing terminal card; missing order
on the completed comment source blocks terminal publication. A changed head
continues to use the normal source-currentness rule. The writer derives order
only from GitHub's authenticated run endpoint; PR or comment text cannot set
it. Schema 1 markers remain accepted for previously published cards. The three
original ordering controls cover older native progress, an older completed
attempt and a newer same-head run. The #1344 follow-up adds the separate
actionable comment finding fixture with an ordered terminal marker. Approval and
Review conclusions remain bound to their own exact Check and receipt.

### Completed comment recheck order after native failure — #1355 (2026-12-30)

An exact-head comment recheck can complete after a native PR run failed, was
skipped, or is no longer present in the complete run inventory. The protected
writer MUST bind its completed card and receipt to the recheck's authenticated
source run and exact Review Check. It MUST carry that run's creation time, ID
and attempt through the publication projection and replace an earlier ordered
terminal marker with the new terminal order. A completed native observation
cannot supply the recheck's terminal order or Check identity.

```mermaid
flowchart LR
    R[Authenticated comment run] --> C[Exact current Review Check]
    C --> O[Validate source creation time and order]
    O --> P[Compare current PR and prior terminal]
    P --> U[Update one canonical card and receipt]
    O --> F[Withhold on invalid order]
    P --> S[Skip older attempt]
```

The operator sees the current status card, such as “No active findings on this
commit,” alongside the exact recheck Review Check in the PR. An older ordered
card does not silently keep its prior terminal identity after a later valid
recheck. Missing or malformed source creation time yields
`workflow.status-card-source-unverified` with zero card or receipt writes;
an older authenticated attempt is obsolete. Existing head/base currentness,
workflow provenance, Check admission and guarded Approval rules remain in
force. This changes neither model selection nor verification mode, Secret,
runner, permission, threshold or production rollout.

**Incremental test budget: at least six deterministic cases.** Cover a later
recheck after failed native publication, no matching native run, skipped native
run, an older comment attempt, and invalid creation time with and without a
native run. Use only synthetic public fixtures and assert the resulting
marker, card and receipt together. Update
`docs/bugbot/failure-scenarios.mdx` and the catalog.
Acceptance requires the two prior-terminal reproductions to fail before the
adapter fix and pass afterward; all six controls, specification and
documentation validation, generated catalog, full local hook, CI, coverage
and exact-head Review must pass. This does not revise the unpublished #1342
negative Review or claim an installed end-to-end canary.

### Source-bound optional recheck progress after native failure — #1340 (2026-12-30)

The public #1284 recheck [run 52598331943](https://github.com/vypdev/copilot/actions/runs/52598331943)
started its own Review Check at 19:38 UTC after the earlier native PR run
52590136073 failed at 19:32 UTC. The older Check retained a valid
`finished/completed` progress observation. The optional writer
[run 52598435038](https://github.com/vypdev/copilot/actions/runs/52598435038)
reported `projection-invalid`, while the recheck's terminal card and Review
later succeeded. A deterministic reconstruction reproduces that exact error:
the progress reader selected the earlier native Check instead of the active
issue-comment Check. These are structural facts and synthetic fixtures; no
finding text or model response is part of the evidence.

The protected writer MUST use the Check of the authenticated source run and
attempt for optional issue-comment progress and terminal state refresh. A
comment recheck with no exact current Review Check cannot publish a terminal
card or receipt, even when an older native PR run completed successfully. An
earlier native PR Check, even on the same head, cannot supply its stage,
sequence or card source. If the
source recheck has finished, its Check has reached a clean terminal stage, or
a newer native review supersedes it, the optional wake MUST end as `obsolete`
without a card write or Review receipt. A missing, foreign, incomplete or
invalid exact recheck Check MUST leave the card unchanged and report
`workflow.status-card-observation-unavailable`, naming the exact missing
recheck evidence. A failed stage from the exact active recheck MAY show an
interrupted progress card; only the terminal writer can issue a receipt.
The release 3.20.1 increment tests missing exact comment Checks against
completed successful and still active native PR runs, with no card or receipt,
plus the existing matching-Check publication control (three controls).

```mermaid
flowchart LR
    R[Trusted recheck run] --> C[Exact recheck Review Check]
    C --> P[Protected progress projection]
    P --> U[Update one canonical card]
    C --> O[Terminal or superseded: obsolete no-op]
    C --> F[Missing or foreign: typed observation failure]
    N[Older failed native Check] -. cannot supply recheck progress .-> P
```

Text equivalent: the default-branch recheck run and its exact Check authorize
an optional progress card. An older native Check never substitutes for them.
Terminal or superseded progress does nothing; invalid evidence reports a typed
failure and preserves the prior card.

| State | PR/card and operator effect | Recovery |
|---|---|---|
| Active exact recheck Check | “Review in progress” on the one card, with the prior verified result still visible; no action required yet. | Wait for terminal Review. |
| Exact interrupted observation | Card names the observed failure without claiming approval or a terminal receipt. | Inspect the linked run and recheck after correcting the cause. |
| Completed or superseded wake | Existing verified or newer card remains; optional writer reports `obsolete`. | None for the old wake. |
| Exact Check missing or foreign | Prior card remains; writer names unavailable recheck evidence. | Inspect the source run and Check; retry only after evidence exists. |
| Terminal recheck succeeds | Current-head card and Review use the independent terminal handoff. | Existing guarded approval policy applies. |

The Check reader is an infrastructure adapter for authenticated GitHub run,
application, external ID, attempt and complete Check inventory. The writer
selects that source before invoking the existing pure status-card policy and
serialized currentness guard. The policy still owns card ordering, bounded
size, stale-source rejection and rendering. The source run must execute on the
trusted default branch. The PR conversation and Check summaries are untrusted
inputs; no text from them can choose a different source. The terminal Review
receipt and Approval remain independently source-bound. No setting, model,
verification mode, runner, permission, threshold or durable schema changes;
existing in-flight wakes may finish under the installed version, and rollback
retains prior cards and failed runs. No migration or setup change is needed.

**Incremental test budget: at least 11 deterministic cases.** Four Check-reader
controls cover exact comment identity, clean terminal no-op, interrupted
failure and foreign/incomplete provenance. Seven workflow controls cover the
historical failed-native/active-recheck reproduction, absence of any native
run, foreign recheck Check, completed source, completion during writer
admission, terminal Check and newer native run. Each case uses synthetic
markers, clocks and provider fakes; no live provider call, wait or private
response is required. Existing terminal receipt, idempotency, duplicate-card,
head/base and Approval tests remain in force. Changed branches and repository
coverage gates, typecheck, lint, build, specification and documentation
validation, full hook, CI, Codecov and exact-head Review must pass. Human
acceptance on a current-head canary after installation checks that a pending
recheck has at most one readable card and that the terminal Review is
unaffected by optional progress failure. A local green test does not qualify
installed guarded autoapproval.

Update `docs/bugbot/failure-scenarios.mdx` with the exact source Check and
obsolete/no-op recovery, then update catalog evidence and generate its view.
Existing setup/configuration guidance stays unchanged because there is no new
operator input. English/Spanish card wording, descriptive run links, narrow
screen readability, plain-text status, sanitized diagnostics and zero extra
comments follow the existing presentation contract.

| Requirement | Owner | Acceptance evidence | Documentation |
|---|---|---|---|
| Source-bound optional progress | Check observation adapter and writer | Historical synthetic reproduction and exact/foreign Check cases | Failure scenarios |
| Obsolete wakes preserve newer state | Writer and pure publication policy | Completed, raced, terminal and newer-run cases; no write/receipt assertions | Failure scenarios |
| Terminal Review and Approval remain independent | Existing terminal writer and gate | Existing receipt/Approval controls plus exact-head CI/Review | Failure scenarios and guarded approval |

Implementation order: reproduce the old error; bind the recheck's exact Check;
add rejection and race controls; update SDD, docs and catalog; run complete
local and remote gates; inspect a live canary after a trusted default-branch
installation. Done means each table row is observable, every safety invariant
remains enforced, the single card is current or explicitly unchanged, failures
retain their history, and no new blocker to terminal Review or guarded Approval
is introduced.

### Test-evidence correction for a later clean recheck — #1370 (2026-12-30)

The status-card writer observes a later issue-comment recheck while its exact
Review Check and dependent ACK are still active; it rejects publication after
the ACK has ended. The ACK later establishes the terminal Check result. A test
MUST use a distinct authenticated recheck run, attempt, Check external ID and
creation order after the failed native attempt; reusing the failed run with a
substituted active Check cannot demonstrate this recovery. The test MUST model
both provider states with the production boundaries that consume them: the
writer publishes during active acknowledgment, and the Approval repository
later reads the completed Review Check, trusted producer, writer receipt and
dependent ACK bound to that recheck identity. The observer MUST also reject a
pending or failed newer Review despite the clean card. The first failed
findings card remains historical, the later clean current-head card is
published from the recheck, and replaying the older failed handoff cannot
overwrite it or publish another receipt.

Incremental budget: one corrected synthetic two-source writer fixture with a
stale replay negative control, plus three Approval repository observations
for completed-success, pending and completed-failed newer Reviews. Assert both
source-bound receipts, exact later creation order, one canonical card per
transition and zero writes for the obsolete replay. The Approval observer
asserts the newer Check's status and conclusion, exact producer and ACK
binding, and the corresponding approval decision. A synthetic terminal Check
whose status and conclusion are merely assigned but never consumed is not
acceptance evidence. A rejected local attempt to publish after the ACK
completed confirms the existing admission boundary; it is not counted as a
pass. This changes test evidence only; it does not change writer policy,
Review conclusions, model settings or rollout qualification.

### Declared guarded gate in native status-card inventory — #1380 (2026-12-30)

The failed Review of the closed 3.20.0 candidate #1379 includes a source
handoff finding: GitHub may list the native PR workflow's guarded merge gate
alongside its analysis producer and dependent status-card acknowledgment.
Requiring exactly two jobs rejects that legitimate three-job inventory. The
writer MUST admit only the declared optional gate with the same run attempt
and workflow head, independently of job-list order. It MUST still require one
completed producer with the expected outcome, one active acknowledgment and
the exact current Review Check. A listed gate without the acknowledgment
keeps the existing bounded observation and specific missing-ACK diagnostic;
it never authorizes publication by itself. Unknown or duplicate jobs and a
gate from another head or attempt remain source-verification failures.

```mermaid
flowchart LR
  I[Native run job inventory] --> V{Declared names and exact identities?}
  V -->|No| F[Keep prior card; source unverified]
  V -->|Yes, ACK not visible| W[Bounded observation; name missing ACK]
  V -->|Yes, producer and active ACK| C[Verify current Review Check]
  C --> P[Publish bounded card and receipt]
```

The Job Summary still distinguishes a temporarily missing acknowledgment
from an invalid source. The operator inspects the exact producer, ACK and
optional gate in the linked native run before one current-head recheck. This
change adds no Variable, permission, runner, model setting, schema or new
approval authority. A passing status card is not a passing guarded gate.

**Incremental test budget: eight cases.** Two valid three-job orderings,
one failed actionable Review with the gate listed, one gate-visible/missing-ACK observation,
and four rejections for a foreign
job, wrong head, wrong attempt and duplicate gate. Existing one-job staged PR,
two-job PR, issue-comment and actionable-finding controls remain in force.
Acceptance requires the failing controls before the fix, focused green tests,
typecheck, full hook, specification and documentation validators, exact-head
CI, complete coverage and Review. A later live protected run must show the
three-job inventory accepted before this fix counts toward guarded rollout.
The five findings and failed Review on #1379 remain historical evidence.

### Specific failed-writer diagnosis in the Review Check — #1408 (2026-12-31)

**Status:** Proposed correction. **Owner:** Bugbot maintainers. **Scope:** Give a
maintainer a safe, specific reason in the original `Copilot / Review` Check when
the protected status-card writer rejects a native PR source. **Open decisions:**
none. The failed [3.20.0 candidate #1405](https://github.com/vypdev/copilot/pull/1405)
and [#1409](https://github.com/vypdev/copilot/pull/1409) show the historical gap
in those failed candidates: the self-hosted writer recorded a specific
workflow-source predicate, while their dependent ACK settled the Review Check
with only “writer run failed.” The correction specified below gives later
attempts a read-only, time-qualified diagnosis; it does not change those
historical results. The
writer remains the authority for publication. The ACK's read-only diagnosis
is an observation at acknowledgment time, not proof of the writer's earlier
internal decision.

```mermaid
flowchart LR
  W[Exact writer run fails] --> C[Recheck current PR comparison]
  C -->|Moved| S[Neutral superseded Review]
  C -->|Current native PR| F[Read base, head and default workflow bytes]
  C -->|Current comment route| L[Link exact writer run]
  F -->|Observed mismatch| D[Name observed predicate and link writer]
  F -->|Unavailable or trusted| L
  D --> X[Failed Review; prior card and receipt retained]
  L --> X
```

Text equivalent: a failed exact writer leads to one currentness check. A moved
PR is superseded. For a current native PR, the ACK reads the base, head and
trusted-default workflow files at the same refs used by the writer and reuses
the existing executable classifier. An observed mismatch names the predicate;
an unavailable, invalid or matching read links the exact writer run without
inventing a cause. A comment-source failure follows the latter path. Every
failure keeps the Review failed. A failure before card publication leaves the
prior card and receipt unchanged. If artifact upload fails after the writer
updates the card, the updated card can remain visible without a matching
receipt; neither the card nor the failed writer authorizes Approval or merge.

| State | Review Check summary | Maintainer action | Retained evidence |
|---|---|---|---|
| Writer queued | Existing pending Check and bounded wait. | Wait for terminal ACK. | Progress Check and source run. |
| Target/default mismatch | “At acknowledgment, the target branch Review workflow differs from the trusted default workflow. Inspect the exact writer run: [run].” | Reconcile protected workflow versions, then request current-head Review. | Failed native Review and prior card. |
| Candidate workflow change | “At acknowledgment, this PR changes the protected Review workflow; its native run cannot attest itself. Inspect the exact writer run: [run].” | Use the documented trusted-default migration procedure. | Failed native Review and prior card. |
| Published Action mismatch | The Check names the missing unique published Action step and links the writer. | Repair the trusted workflow through the reviewed release path. | Failed Review and prior card. |
| Unobservable or unrelated writer failure | The Check says the exact writer failed and links its run; it does not claim a workflow mismatch. | Inspect that run's safe source-verification and publication result, including receipt upload. | Failed Review; the prior card survives a pre-publication failure, while a post-publication receipt failure may leave an updated card without a matching receipt. |
| PR moved before diagnosis | Existing neutral superseded Review. | Review the new comparison. | Historical failed writer and Check. |
| Writer succeeds | Existing terminal Review and card. | Apply the guarded approval policy independently. | Exact successful writer/ACK receipt. |

This changes only the failed-writer diagnostic. The acknowledgment job MUST
first revalidate the exact current PR head and base ref. It MUST NOT turn a
writer failure, a matching workflow read, or an API read failure into Review
success, an Approval receipt, or a retry. The ACK does not write a card; a
writer that fails after its card write can leave a card without a receipt. The
native source classifier keeps its precedence: target versus default, then candidate versus
default, then the unique published Action step. Its mismatch messages describe
what the ACK observed **at acknowledgment**, and a direct writer-run link
supplies the authoritative execution context. GitHub file responses are
untrusted until the existing bounded base64 parser accepts them. The ACK uses
its current `GITHUB_TOKEN` read capability; the writer retains PAT only on the
self-hosted lane. No new variable, model, environment, runner, permission,
schema, durable state, timing limit or configurable safety bypass is added.
Existing in-flight runs retain their old Check text; deployment and rollback
change future ACK messages only. The ACK never rewrites the card or historical
failures.

The infrastructure ACK owns the read-only provider calls and Check summary;
the existing executable classifier owns the pure provenance decision. The
writer still owns publication admission and the application status-card
policy still owns card currentness. The ACK must not import PR content as
executable code. Existing typecheck, lint, workflow contract and architecture
checks enforce the unchanged dependency and permission boundaries.

**Incremental test budget: at least seven deterministic cases.** Three
distinct native mismatches cover target/default, candidate/default and
published Action; two fallback cases cover unavailable and malformed file
responses; one race moves the PR comparison after writer failure; one
comment-source case proves that no native workflow inference is made. The
existing successful-writer case additionally asserts zero diagnostic file
reads. Each case asserts the exact Check conclusion, safe summary and zero
new card/receipt writes with synthetic GitHub responses. Changed branches and
repository coverage gates, typecheck, full hook, specification/documentation
validation, CI, Codecov and exact-head Review remain required. After a
reviewed installation, a live failed native canary must show a specific
observable predicate in its Check; a clean recheck must still require the
trusted writer and ACK. Until that observation, local tests prove the code
path but do not qualify guarded autoapproval.

Update `docs/bugbot/failure-scenarios.mdx` with the exact-Check recovery path.
The summary remains text-first, readable on narrow screens, and uses no
untrusted model response, raw host log, token or private metric. It creates
no extra PR comment or notification; the original Check remains the one
primary surface.

| Requirement | Owner | Acceptance evidence | Documentation |
|---|---|---|---|
| Name only observed workflow mismatches | ACK adapter and existing classifier | Three native mismatch cases; live failed canary | Failure scenarios |
| Preserve fail-closed result under missing evidence and races | ACK currentness and fallback | Invalid/unavailable, moved-PR and comment cases | Failure scenarios |
| Preserve independent publication and approval authority | Protected writer and guarded policy | Existing terminal writer/ACK and Approval tests; exact-head CI/Review | Guarded approval and failure scenarios |

Implementation order: reproduce the generic failed Check; add read-only
classification and negative controls; update this SDD, catalog and operator
documentation; run the full local and remote gates; inspect a live installed
canary. Done means each table row is observable, the Review never becomes green
from an ACK-only inference, the protected writer retains publication authority,
all seven cases and coverage gates pass, and the same-SHA Review is valid.

### Settling the producer after a completed Review Check — #1415 (2027-01-01)

The failed promotion candidate [#1415](https://github.com/vypdev/copilot/pull/1415)
identified an eventual-consistency gap: the exact Review Check can be
completed while GitHub still lists its producer job as queued, running, or
completed without a conclusion. The writer previously treated that temporary
job projection as a final source mismatch even when the producer, ACK and
optional gate identities matched. The failed Review and gate of #1415 remain
negative evidence; this correction applies only to later attempts.

The protected writer MUST keep its existing complete job inventory, exact
run/attempt/head/job names, authenticated actionable marker, current PR and
Review Check guards. If only the exact producer status or conclusion has not
settled, it MUST repeat read-only observation within the existing eight-read
window while rechecking source currentness. It MAY publish a terminal card
and receipt only after the producer has the expected completed conclusion and
the required ACK is active. A complete one-job inventory with a foreign producer
name, head, or attempt, or a non-null conclusion contrary to the Review Check,
MUST fail immediately. An empty or incomplete inventory and an exact producer
whose dependent ACK has not appeared remain bounded retryable observations.
The same rule applies to the two-job handoff,
the declared gate-before-ACK projection and the historical completed one-job
PR handoff. A producer with a conflicting non-null conclusion, foreign
identity, or a terminal ACK remains blocked immediately. Exhaustion reports
the specific unsettled-producer observation without a card or receipt.

```mermaid
flowchart LR
  C[Completed exact Review Check] --> J[Read exact producer and ACK inventory]
  J -->|Producer unsettled| W[Bounded read-only retry and source reread]
  W --> J
  J -->|Expected producer and active ACK| P[Publish guarded card and receipt]
  J -->|Contradiction or exhausted wait| B[Failed observation; prior evidence retained]
```

Text equivalent: a completed Check alone cannot authorize publication. The
writer waits for the exact producer outcome, preserves currentness, and either
publishes after the active ACK is verified or fails with the prior card and
receipt retained. The provider adapter owns transient job classification;
application and domain approval decisions do not change. There is no new
setting, timeout, model call, runner, permission, retry of the producer, or
approval mutation. Existing in-flight writers keep their installed behavior;
rollback preserves all checks and receipts already written.

**Incremental test budget: six distinct writer cases.** Cover an unsettled
failed producer with queued ACK, a gate-before-ACK projection, a never-settling
producer that exhausts the fixed window without writes, a contradictory
non-null producer conclusion that fails immediately, a terminal ACK that fails
immediately even while the exact producer is unsettled, and the historical
one-job producer projection. Retain the existing exact-identity, failed
actionable marker, ACK and currentness controls. Update the operator failure
guide and catalog evidence. Acceptance requires focused tests, the complete
repository hook, specification/documentation validators, exact-head CI and
public diff coverage, then a Review without open actionable findings. This
does not qualify guarded autoapproval or Luna → Sol verification.

## 2027-01-02 amendment: issue-comment Approval refresh job in terminal writer (#1420, #1435)

The twelfth 3.20.1 candidate Review found an exact native issue-comment
handoff that the protected status-card writer could reject because the
installed caller declares a third job, `Refresh Approval after current-head
recheck`. That job observes the completed Review and wakes the Approval
observer; it is not the Review producer or the writer acknowledgment. The
writer MUST accept at most one job with that exact name in the issue-comment
source inventory, provided every listed job belongs to the source run's head
and attempt. It MUST still require exactly one completed producer with the
expected Review conclusion and one active acknowledgment before publishing
the terminal card and receipt. The optional refresh conclusion cannot
authorize Review or block publication of an already valid Review. A temporary
producer-plus-refresh inventory without the acknowledgment remains a bounded
read-only wait. Unknown, duplicate, wrong-head and wrong-attempt jobs fail
closed. Native PR workflows retain their separately named optional guarded
gate; no arbitrary third job becomes trusted.

```mermaid
flowchart LR
  R[Exact comment Review and source run] --> J[Read producer, ACK and optional refresh]
  J -->|ACK not visible| W[Bounded reread]
  W --> J
  J -->|Exact producer and active ACK| P[Publish card and receipt]
  J -->|Unknown, duplicate or foreign job| B[Reject and retain prior card]
```

Text equivalent: the Approval refresh job may coexist with a valid comment
Review but does not replace either evidence-bearing job. The publisher waits
for a temporarily missing ACK, publishes only after exact producer and ACK
proof, and rejects any job outside the bounded inventory. There is no new
permission, runner, model call, threshold or Approval decision.

**Incremental test budget: seven distinct cases.** Cover a successful
three-job comment Review, an actionable failed Review with a skipped refresh,
producer-plus-refresh before the ACK, an unknown job, a duplicate refresh,
a foreign refresh head and a foreign refresh attempt. Retain the existing
two-job comment and optional native PR gate controls. Acceptance requires
focused tests, the complete hook, validated SDD/catalog and documentation,
generated bundles, exact-head CI and coverage, and a new Review without open
actionable findings. The twelfth failed Review remains negative evidence;
this correction does not qualify guarded autoapproval or Luna → Sol.

## 2027-01-02 amendment: resolve Review-body-only findings (#1420, #1440)

An unanchored finding can be published with its durable marker only in the
bot-owned Review body. The final state projection already counts that marker,
but the next analysis previously loaded prior IDs only from issue and inline
comments. A fixed Review-body-only finding could therefore remain open forever.
The failed Reviews on #1420 remain historical evidence; a later source fix
does not retrospectively make them pass.

```mermaid
flowchart LR
  R[Trusted Review body marker] --> C[Complete paginated context read]
  C --> P[Bounded previous-findings prompt]
  P -->|Exact fixed or obsolete ID| V[Fresh trusted Review and marker check]
  V --> U[Update that Review marker in place]
  P -->|Still active or omitted| O[Keep marker open]
  V -->|Mismatch or provider failure| B[Block with specific mutation failure]
```

Text equivalent: review summaries are an additional authenticated provider
surface for existing finding IDs. Their text enters the same 100-finding and
48,000-character prompt budget. A model omission cannot close one. A validated
`resolved_findings` entry may update only the exact existing trusted Review
body after a fresh read confirms one matching unresolved marker. The original
review narrative and unrelated markers stay intact. There is no native thread
to resolve for this surface. An active summary-only finding keeps its original
destination instead of creating a duplicate inline comment. Missing review
pages, a foreign author, ambiguous markers, or a failed update cannot produce
a clean Review. The prior review's original conclusion is never rewritten.

**Incremental test budget: six distinct cases.** Prove trusted summary-only
context ingestion, exclusion of a foreign author, explicit fixed resolution
with original text retained, active/omitted finding preservation without an
extra comment, rejection of a fresh author or marker mismatch, and fail-closed
provider read/update failure. Retain all existing inline-thread and issue
marker controls. Acceptance requires the complete hook, validated SDD and
catalog, generated bundles, exact-head CI and coverage, then a Review that
explicitly resolves the retained #1438 marker before release merge.
