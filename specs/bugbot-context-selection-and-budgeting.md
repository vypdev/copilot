# Bugbot Context Selection and Budgeting

- Status: Implemented
- Date: 2026-09-11
- Last updated: 2026-11-05
- Catalog capability ID: `bugbot-analysis-and-autofix`
- Last verified: 2026-10-11 on `master`
- Owners: Copilot and Bugbot maintainers
- Scope: resolve exactly one canonical pull request, bound every provider read
  and prompt section, and make incomplete context visible and safe
- Related issues/PRs: [#899](https://github.com/vypdev/copilot/issues/899)
- Required review gates: product UX, architecture, testing, documentation,
  security/operations, provider-contract review
- Open decisions blocking readiness: none

## 1. Executive summary

Bugbot MUST resolve zero or one canonical pull request before it loads detailed
review context. It never lists every open PR and fans out comments/thread/diff
requests. A trusted event candidate is verified against GitHub; otherwise a
server-side exact head query returns at most two records so uniqueness or
ambiguity is known with constant work.

All context sources have page, item, character, and concurrency limits. The
canonical PR diff uses lossless bounded partitions rather than omitting content
that exceeds one prompt. Non-diff/provider limits remain successful but
`partial` coverage facts. A provider failure is
`unavailable` and aborts review before the model or publication. Partial coverage
may produce findings about included evidence but can never produce a whole-PR
clean result or resolve an omitted prior finding.

```text
trigger -> canonical PR decision -> bounded reads (max concurrency 2)
        -> lossless diff plan + complete/partial other context
        -> attested partition analysis -> atomic bounded publication
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Before this change, the loader asked for all open PR numbers for a branch, fanned comments and
thread-state reads out across all of them, and then loads diff context from the
first array element. Repository size can multiply requests, while array order
silently decides which PR receives diff, publication, and reconciliation logic.

### 2.2 Replaced behavior

1. `getOpenPullRequestNumbersByHeadBranch` returns an unbounded number array.
2. Two independent `Promise.all` operations request comments and threads for
   every returned PR.
3. `openPrNumbers[0]` supplies head/diff context.
4. Human conversation is limited to 50 items, 24,000 characters, and 2,000 per
   item; previous findings use 100 items/48,000 characters; diff uses 64,000 and
   12,000 per patch; rules use 100,000 and 30,000 per rule.
5. Conversation packing walks old-to-new through the last 50 and stops at the
   first overflow, which can omit newer items.
6. Before the partitioned-analysis extension, diff packing truncated patches at
   12,000 characters and omitted file sections beyond one 64,000-character prompt.

### 2.3 Evidence

- Code: `load_bugbot_context_use_case.ts`, `bugbot_diff_partition_policy.ts`,
  `bugbot_review_context.ts`, `bugbot_finding_context.ts`,
  `bugbot_review_rules.ts`, and Bugbot read ports.
- Product contract: `bugbot-analysis-publication-and-autofix.md` and the Bugbot
  documentation set.
- Provider contract: GitHub's pull-request list API supports `head=owner:branch`,
  `state=open`, pagination, and complete PR identity fields.
- Unknowns: production PR/comment distributions are not stored in the repository;
  deterministic 10,000-candidate and page-limit fixtures define the bound.

### 2.4 Retrospective classification

Not applicable. This prospective SDD refines the catalogued as-built Bugbot SDD.

Dogfooding PR #460 exposed a draft-state omission on 2026-10-11: the explicit
comment review in run `38091732743` executed while the live PR was a draft and
`bugbot-review-drafts=false`. Comment events omit that flag. The verified
provider identity now carries a required boolean draft state; admission uses
that current fact before detailed context or agent execution.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| PR author/reviewer | receive findings for the intended PR | push, PR, `/copilot review` | review comments, check, summary |
| Issue participant | receive issue-only analysis when supported | issue/commit event | issue comments/check |
| Maintainer | predict provider cost and diagnose missing context | workflow run | Job Summary/telemetry |
| Bugbot | never infer clean/resolved from omitted evidence | analysis pipeline | review projection |

A `canonical PR` is a provider-verified open PR in the target repository whose
event number always matches and whose head owner, ref, and SHA match every value
the trigger can authoritatively supply. GitHub `issue_comment` identifies a PR
by its PR marker and number but supplies no head fields; in that case the verified
provider head becomes the reviewed revision and the pre-/post-publication
freshness checks guard it. `Coverage` is `complete` or
`partial`; `unavailable` is a failure, not partial success. A `logical read` is
one semantic port operation even if its bounded adapter uses more than one HTTP
page.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Make provider work constant with respect to unrelated/open PR count.
2. Use the same canonical PR for diff, discussion, publication, freshness, and resolution.
3. Bound pages, retained items, characters, and simultaneous requests.
4. Preserve useful partial analysis without overstating cleanliness or resolution.
5. Expose deterministic coverage counts and selection reason without content telemetry.
6. Assign every non-ignored provider diff fragment to an attested bounded review
   partition and aggregate before publication.

### 4.2 Non-goals

1. This work does not review multiple PRs in one invocation.
2. It does not configure context/page/concurrency safety limits.
3. It does not treat a provider error as empty context.
4. It does not change severity, comment limit, autofix authorization, or rule precedence.

### 4.3 Fixed product and safety invariants

1. Position zero, newest PR, highest number, or first provider result is never a
   selection policy.
2. A PR-specific trigger without a verified canonical PR performs no model call,
   publication, resolution, or autofix.
3. Omitted findings are never eligible for `resolved_findings`; each eligible
   resolution must carry an exact retained id plus `fixed` or `obsolete`.
4. Partial diff/context cannot yield a whole-review `clean` state.
5. At most two independent provider detail requests are in flight.
6. Query values and retained content remain sanitized and bounded.
7. Prompt-size overflow creates another diff partition; it never silently omits
   or truncates a provider patch.
8. A partition plan is capped at 64 reviewer calls, runs at concurrency two, and
   publishes nothing unless every response attests the same canonical SHA.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User/operator effect |
|---|---|---|---|
| Select | list numbers, use first | verify event or unique exact head | deterministic target |
| Load | fan out per PR | detail for one PR | bounded requests |
| Pack | local section limits, ambiguous recency | newest-first selection, chronological rendering | relevant discussion retained |
| Failure | empty/degraded can be confused | provider failure aborts | no false clean |
| Diff prompt overflow | truncated/omitted patches | lossless attested partitions | complete ordinary-PR diff review |

```mermaid
flowchart LR
    T[Validated review target] --> E{Event PR?}
    E -->|yes| V[Fetch and verify exact PR]
    E -->|no| Q[Exact open head query, limit 2]
    V --> C[Canonical PR]
    Q -->|one| C
    Q -->|zero| N[No PR]
    Q -->|two| A[Ambiguous]
    C --> L[Bounded detail loader]
    L --> M[Coverage manifest]
    M --> R[Analysis and publication policy]
```

Text equivalent: the target either verifies its event PR or performs one exact
head query; only a unique result becomes canonical; one bounded loader produces
context plus coverage facts that constrain analysis and publication.

## 6. Functional behavior and state model

### 6.1 Review target contract

The route projects a `BugbotReviewTarget` containing repository owner/name,
numeric ID when the event supplies it, trigger kind, optional positive issue
number, normalized head owner and ref, expected full head SHA, and a discriminated
PR selection policy. `event` selection carries the authoritative PR number when
valid and never permits head fallback; `exact-head` selection carries an explicit
required/optional decision. It contains no token; context ports are auth-bound
in composition.

PR-required triggers are pull-request events, PR review comments, explicit review
commands on a PR, and autofix. Issue/commit analysis MAY be issue-only only when
the owning workflow does not request PR publication or resolution.

An issue-only comment does not scan open PRs to infer a write branch. Autofix or
another file-changing comment command requires the intended PR review-comment
event or another execution with an explicit authoritative branch. This is the
sole initial contract; there is no first-matching-PR fallback.

### 6.2 Canonical selection policy

1. An event-PR target always selects `event` mode. If its positive number is
   missing, abort before any event or exact-head provider lookup. Otherwise call
   `getPullRequest(number)` once. Accept only
   an open PR whose base repository owner/name and, when available, numeric ID
   equal the target, and whose number equals the event selection. Head repository
   owner/ref and current SHA MUST equal the target when those authoritative fields
   are present. An `issue_comment` PR target has no head constraint because the
   event omits it; the provider-verified identity supplies the head SHA used by
   analysis and both freshness checks.
   Closed, cross-repository, fork-owner mismatch, or stale SHA is `stale/invalid`,
   not a fallback to branch search.
2. Only `exact-head` mode may call `findOpenPullRequestsByExactHead` with encoded
   `head=<owner>:<ref>`, `state=open`, and `per_page=2`. The port returns full
   candidate records, not numbers.
3. Zero candidates yields `none`; one candidate is canonical only after the same
   repository/head/SHA checks; two results yields `ambiguous` and no pagination.
4. A PR-required target with `none`, `ambiguous`, or `stale` aborts safely. An
   issue-only target with `none` continues without PR detail.
5. The canonical identity includes the provider's boolean `draft`. Missing or
   malformed state fails identity verification. When draft reviews are disabled,
   a canonical draft yields a successful `skipped: draft` result after selection
   and before comments, threads, diff, rules, model calls, or finding mutation.
   Comment events and delayed event snapshots cannot bypass or override that
   live state. Enabling the existing setting admits the draft normally.

No retry changes the selection criteria. A transient selection read uses the
standard bounded provider retry and otherwise becomes unavailable.

### 6.3 Provider and page budget

| Source | Logical reads | HTTP-page cap | Retained cap |
|---|---:|---:|---:|
| event PR or exact head selection | 1 | 1 | at most 2 candidates |
| issue comments | 1 | 2 x 100 | newest 200 provider records |
| canonical PR review comments | 1 | 2 x 100 | newest 200 provider records |
| review thread states | 1 | 2 x 100 nodes | newest 200 thread records |
| canonical PR diff snapshot | 1 | 2 revision/count reads and up to 30 x 100 files | 3,000 GitHub file records before prompt packing |

With a canonical PR and issue, the initial context load performs up to five
logical reads and 39 raw provider requests before bounded transient retries.
The source-bound framed profile adds its own verified read when selected.
Without a PR it performs only the applicable issue read plus selection. Rules
are local/versioned file reads and are not provider requests. The fixed request
concurrency is two; pagination within one logical read is sequential.

When an endpoint exposes a last-page link, adapters MAY fetch the last two pages
to retain newest comments without walking all earlier pages. Otherwise they stop
after two pages and mark earlier records omitted. Deduplication uses provider ID
before any item/character budget.

### 6.4 Prompt and item budget

| Context section | Item cap | Section cap | Per-item cap | Selection order |
|---|---:|---:|---:|---|
| unresolved previous findings | 100 | 48,000 chars including wrappers/note | existing finding body cap | newest unresolved first, render chronological |
| human conversation | 50 | 24,000 chars including omission note | 4,000 UTF-16 units per payload fragment | newest first for packing, render chronological |
| diff | 3,000 provider file records pre-plan; max 64 ordinary partitions | 64,000 chars per partition | 12,000 UTF-16 code units per fragment | provider file order; ignored files removed first; lossless line/hard splitting without separating surrogate pairs |
| review rules | deduplicated | 100,000 chars | 30,000 chars | organization then repository specificity |

Every record gains a normalized `createdAt` and stable provider ID. Combined
conversation sorting is ascending `(createdAt, sourceKind, providerId)`; packing
walks that sequence from newest to oldest until both item and character budgets
are reached, then reverses selected entries for chronological rendering. A selected logical comment is normalized and sanitized before lossless Unicode-safe
fragmentation. Each payload fragment is bounded to 4,000 UTF-16 units; the rendered
24,000-character section cap includes metadata, wrappers, separators and omission
notice. Complete fragments count as one retained comment with no truncation.
Actual section/provider exhaustion retains honest partial coverage; genuinely
oversized sources may retain an explicitly truncated preview. Source attribution
is also bounded and framed as untrusted data. See
[`bugbot-lossless-conversation-context.md`](./bugbot-lossless-conversation-context.md).

The coverage manifest records per source: fetched pages/items, retained items,
omitted items when known, truncated items/chars, limit reached, and status. Diff
prompt packing reports zero omitted/truncated items after a complete plan; only
provider enumeration can leave diff coverage partial. The model-visible plan
adds exact partition/head attestations, while telemetry exposes content-free
partition, fragment, assigned-file, concurrency, and character totals.

### 6.5 Complete, partial, and unavailable behavior

| Condition | Coverage | Model call | Publication/resolution |
|---|---|---:|---|
| all applicable reads complete, no cap hit | complete | yes | ordinary policy |
| comment/history/rule or provider diff cap hit | partial | yes when a safe plan exists | new findings for included evidence; no whole-PR clean; resolve only included IDs with current evidence |
| diff exceeds 64 partitions | failed | no | no publication/resolution; split PR |
| one partition/attestation fails after at most three identical local attempts | failed | queued work stops; active calls drain | no publication/resolution; retry current head |
| issue comments fail when issue exists | unavailable | no | none |
| PR comments or threads fail | unavailable | no | none |
| diff/identity read fails or PR changes SHA | stale/unavailable | no | none |
| canonical draft and draft reviews disabled | skipped | no | existing findings retained; no detail reads |
| rule loading fails validation/read | unavailable | no | none |
| issue-only target has no PR | complete/partial issue coverage | yes if workflow supports it | issue-only, no PR publication/resolution |

If the head SHA changes after context load, the existing freshness guard rejects
all output. A partial run updates at most one durable summary to say partial and
does not close/resolve any finding absent from `eligibleResolutionIds`.

### 6.6 State machine

| State | Entered when | User-visible meaning | Allowed next states | Recovery/owner |
|---|---|---|---|---|
| selecting | target validated | finding intended PR | canonical/none/ambiguous/stale/unavailable | selection policy |
| canonical | one exact PR verified | loading PR context | complete/partial/unavailable | loader |
| complete | all applicable sources complete | full bounded review | analyzed/stale | analyzer |
| partial | a fixed cap omitted data | limited review | analyzed/stale | analyzer/publisher |
| unavailable | required source failed | no review published | selecting on retry | provider/operator |
| stale | identity/SHA changed | obsolete review discarded | selecting on new event | route |

## 7. User-facing configuration

Existing Bugbot settings remain unchanged. Selection order, exact query, five
logical reads, page/item/character limits, 64-partition ceiling, reviewer and
provider concurrency two, coverage semantics, atomic aggregation,
and resolution restrictions are safety/quality boundaries and are not
configurable. Ignore patterns and organization/repository rules continue to be
snapshotted for the run after validation; they cannot increase hard budgets.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Layer/boundary | Owns | Must not own/import |
|---|---|---|
| Domain/pure policy | candidate validation/selection, coverage, deterministic packing | GitHub DTOs, `Execution` |
| Application | target/context requests, bounded scheduling, resolution eligibility | Octokit, tokens |
| Adapters | exact encoded query, bounded pagination, DTO mapping/error mapping | finding/publication policy |
| Infrastructure | auth-bound port composition and concurrency limiter | selection criteria |
| Entrypoints | validated event/command target projection | direct context fan-out |
| Presentation | partial/unavailable/clean/finding views | hidden omitted content |

The PR context port exposes `getPullRequest`,
`findOpenPullRequestsByExactHead(limit: 2)`, bounded comments, bounded threads,
and a diff snapshot including canonical identity. It never exposes “all open PR
numbers.” Issue/comment ports return typed page metadata.

The companion partition policy owns lossless fragment splitting, stable plan
identity, the 64-partition ceiling, exact response attestation, sole resolution
ownership, and a 2,000-candidate aggregate cap. The analyzer schedules through
the existing semantic findings port and the existing publisher receives only
one globally normalized result.

### 8.2 Executable architecture constraints

1. No `Promise.all` or unbounded map over provider candidates is permitted in
   Bugbot context code; a tested limiter owns concurrency.
2. The old all-open-PR port method and `openPrNumbers` context field are removed.
3. Architecture tests prohibit `Execution`, raw token parameters, Octokit DTOs,
   and provider pagination from the domain/loader contracts.
4. Request-budget tests instrument raw calls and fail above the table caps.
5. Publication/resolution requires the same canonical identity and coverage
   manifest generated by the loader.
6. A coverage ratchet enforces 100% branch coverage on the new pure selection,
   packing, limiter, and eligibility policies and 95/90 changed-path thresholds.

## 9. UI/UX and content contract

Normal complete runs keep current finding/check UX. Partial and blocked states
are explicit:

```markdown
### Bugbot review: partial coverage

**Status:** Findings below are based on the retained portion of PR #412 at `9ad6…`.
**Impact:** This run cannot declare the whole pull request clean.
**Coverage:** 3,000 files inspected. GitHub omitted 37 file records at its endpoint limit. The discussion budget omitted 18 older items.
**Action:** Do not treat this review as complete. Review the sources under
**Incomplete coverage** and manually inspect omitted items; rerun only after
reducing the relevant scope or restoring provider access.

[Open pull request](...) · [Open workflow run](...)
```

Ambiguous: **No review was run because two open pull requests have the exact
head `acme:feature/355`. Close the obsolete PR or invoke review from the intended
PR.** Unavailable: **No finding state changed because GitHub review threads could
not be loaded. Retry later.** Complete clean may say clean only when coverage is
complete and freshness passes.

One summary update is allowed per run plus configured finding comments. Selection
errors do not create per-candidate comments. Existing locale/fallback,
sanitization, descriptive links, and narrow Markdown requirements remain.

## 10. Failure, recovery, and cleanup

| Failure/partial state | User impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| no PR for required trigger | no review | target facts | no guessing | invoke from/open intended PR | none |
| ambiguous exact head | no review | bounded candidate count | no | close/select PR | none |
| stale head/event | obsolete run stops | prior finding state | next event | rerun at current head | discard output |
| required read unavailable | no model/publication | prior durable state | bounded adapter retry | retry later | none |
| non-diff/provider fixed limit reached | partial findings possible | coverage manifest | no expansion | inspect/split/recheck | no omitted resolution |
| partition plan/execution fails | no new review mutation | canonical SHA and content-free counts | bounded queue only | split/retry | discard all partition output |
| model/publish failure | current result fails | context identity/coverage | owning policy | retry if fresh | existing idempotent publication |

## 11. Security, permissions, and privacy

1. Event PR number, branch, SHA, comments, patches, and rules are untrusted until
   provider validation/sanitization.
2. Head query values are passed as encoded structured parameters, never string
   interpolation into URLs or shell commands.
3. Auth is bound in adapters; context and domain records contain no token.
4. Omitted content is represented only by counts; logs/telemetry contain no body,
   patch, rule, author, or secret.
5. Fork/head-owner mismatch and cross-repository PRs fail closed.

## 12. Observability and operational UX

Emit repository numeric ID, trigger kind, selection reason, candidate bucket
`0|1|2+`, canonical PR number/SHA when public, logical/raw request counts,
maximum observed concurrency, coverage state, and per-source retained/omitted/
truncated counts, plus planned/completed partitions, fragments, assigned files,
reviewer concurrency, and aggregate character totals. Do not emit
branch/comment/rule/patch content. Rate-limit failure remains distinct from
provider page limits and partition execution failures.

## 13. Compatibility, migration, rollout, and rollback

1. Compatibility and persisted-data migration are not applicable because there
   are no installed users or real finding records to preserve.
2. Replace the old all-open-PR port, `openPrNumbers`, loader, context shape, and
   presentation contract atomically. Do not add the exact-query method beside
   the old method or ship dual fields/readers.
3. Only `canonicalPullRequest` and explicit coverage/resolution eligibility are
   accepted after merge. Removed context/marker shapes are invalid and are not
   translated.
4. Partial status is part of the sole initial user contract, not additive or
   gated behavior. Code, docs, tests, and UI launch together.
5. Before first real use, rollback is a complete revert. Afterwards, fix forward;
   no rollback may reintroduce per-PR fan-out or implicit first-element selection.

## 14. Testing strategy and numeric budget

This SDD owns **25 distinct context-selection cases**, including six draft-state
regressions (four use-case cases and two adapter cases, with parameter rows
counted once). The partitioned
analysis extension adds the separate 67-case budget in
`bugbot-exhaustive-partitioned-analysis.md`; neither budget double-counts cases.

| Area | Minimum cases | Required risks |
|---|---:|---|
| Selection/pure packing | 4 | event, none, unique, ambiguity/stale; newest packing |
| State/freshness/eligibility | 3 | partial clean prohibition, omitted resolution, SHA change |
| Application loader | 8 | PR, issue-only, unavailable abort; omitted comment draft, enabled setting, stale event, exact-head draft |
| Provider adapters | 6 | exact encoding, two-result cap, page caps, rate/error mapping; draft mapping and malformed-state rejection |
| UX/sanitization | 2 | partial and ambiguous/unavailable content |
| Integration/security | 2 | 10,000 unrelated candidates and max concurrency/call ledger |
| **Total** | **25** | no double counting |

One additional application-loader case verifies that an ordinary comment passes
the provider-verified PR head to the credential-free rule query port and exposes
that learned source in review context. The twelve Git-object adapter cases are
owned by the Bugbot analysis/autofix SDD and are not counted here.

For a canonical pull-request review, repository, path-specific, and learned rules
are read from the same provider-verified head SHA as the diff. This includes
reviews requested from ordinary PR comments whose workflow checkout is the
default branch. Rule reads use local Git objects without changing the checkout,
index, refs, or files; they do not fall back to rules from another revision.
The checkout must contain that commit. The supplied workflows fetch complete
history; for custom or local runners, fetch the verified commit before retrying.
Git rule reads have fixed limits of 64 paths and 12,000 argument characters per
batch, 2 MiB output and 30 seconds per command. Missing objects, invalid identities,
oversized sources, and command failures stop the review before publication.
Only regular file blobs are read, so committed file or directory symlinks are
never followed. Issue-only contexts without a canonical PR retain workspace rule
reads. These source limits are not configurable and do not change the prompt
limits of 30,000 characters per rule and 100,000 combined characters.

Selection, packing, coverage, and resolution-eligibility policies require 100%
enumerated branch coverage. Changed loader/adapters require 95% lines/statements
and 90% branches/functions; repository thresholds remain 90/90/88/82. Tests use
synthetic pages, counters, deferred promises, and fixed clocks; no live GitHub or
sleep. Manual evidence reviews one complete, one partial, and one ambiguous Job
Summary/check on narrow and desktop layouts.

## 15. Documentation and discoverability

Update `docs/bugbot/how-it-works.mdx`, `detection.mdx`,
`failure-scenarios.mdx`, `quality-observability.mdx`, and `permissions.mdx`.
Document canonical identity, exact query, fixed budgets, partial-clean limitation,
omitted-finding resolution rule, and recovery commands. Update the as-built SDD
and catalog evidence in the implementation slice.

## 16. Acceptance scenarios

1. Ten thousand unrelated open PRs cause no per-candidate detail read and do not
   change the fixed call count.
2. A verified event PR wins only when event number, repository, state, and every
   authoritative owner/ref/SHA field present in the trigger match. A PR
   `issue_comment` with absent head fields reviews that exact numbered PR at the
   provider-verified head and retains both freshness checks.
3. A missing or mismatched event identity aborts without an exact-head lookup.
4. Exact head zero/one/two results yield none/canonical/ambiguous deterministically.
5. Only the canonical PR is used for comments, threads, diff, publication,
   freshness, and resolution.
6. No more than two provider detail requests run concurrently and raw page caps hold.
7. Newest discussion is retained and rendered chronologically within all caps.
8. A required source failure causes no model call or finding-state mutation.
9. Fixed truncation marks partial, prevents whole-PR clean, limits resolution
   to included prior IDs with current evidence, names each incomplete source,
   and tells the reviewer what must change before a rerun can improve coverage.
10. A head SHA change discards generated output before publication.
11. Issue-only supported flow never invokes a PR port.
12. A 44-file prompt-overflow fixture creates multiple bounded partitions with
    every reviewable file assigned and zero prompt-budget omission/truncation.
13. Any failed, stale, duplicated, or non-owner partition response produces no
    finding/resolution mutation; a complete plan aggregates once.
14. A comment review on a live draft with draft reviews disabled performs one
    canonical selection and no detail read, model call, or finding mutation.
    The same PR is admitted when enabled or marked ready; a delayed event's old
    draft value cannot prevent review of the current ready PR.

## 17. Requirements traceability

| Requirement | Owner | Evidence | Documentation |
|---|---|---|---|
| canonical PR | selection policy/exact query adapter | identity/ambiguity/stale tests | detection |
| bounded reads | loader/limiter/adapters | call/page/concurrency ledger | how it works |
| deterministic prompt | packing/coverage policies | boundary/ordering tests | observability |
| exhaustive diff | partition planner/analyzer/aggregate | lossless/attestation/concurrency/44-file tests | how it works/failure scenarios |
| safe partial behavior | analyzer/publication/resolution policy | partial clean/omission tests | failure scenarios |
| no secrets/content telemetry | auth-bound ports/telemetry mapper | architecture/redaction tests | permissions |

## 18. Implementation sequence

1. Add canonical candidate, target, coverage, and request-ledger types/tests.
2. Implement direct verification and exact-head query with bounded pagination.
3. Replace per-PR fan-out with the two-slot loader and one canonical identity.
4. Correct newest-first packing and propagate coverage/resolution eligibility.
5. Update presentation, telemetry, docs, SDD/catalog evidence, then delete the
   obsolete all-open-PR port and fields.
6. Replace single-prompt diff packing with the catalogued exhaustive partition
   plan, attested analyzer, and atomic aggregate.

## 19. Definition of Done

- [x] Canonical selection has no implicit ordering or fallback.
- [x] Provider work and maximum concurrency meet every fixed budget.
- [x] Required read failures abort before model/publication/resolution.
- [x] Partial coverage cannot declare clean or resolve omitted findings.
- [x] The same identity is used end to end and freshness is rechecked.
- [x] At least 25 distinct cases and changed-module/repository thresholds pass.
- [x] Active behavior, docs, UX, telemetry, SDD, catalog, and ports agree.
- [x] No open decision, unbounded pagination/fan-out, legacy context/marker,
      compatibility method, dual field, or translator remains.
- [x] Ordinary prompt overflow produces lossless bounded partitions; execution
      and aggregation fail atomically on incomplete or stale evidence.

## 20. References and decisions

- Parent: `architecture-quality-and-scalability-hardening.md`.
- Baseline: `bugbot-analysis-publication-and-autofix.md`.
- [GitHub REST pull requests](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests).
- Decision: provider failure is unavailable and aborts; deterministic cap reach
  is partial and may analyze only retained evidence.
- Decision: exact head queries return at most two records because uniqueness,
  not enumeration, is the required fact.
- Decision: diff prompt budgets create at most 64 lossless partitions; a larger
  plan fails before the model rather than publishing a partial packing result.
- Companion: `bugbot-exhaustive-partitioned-analysis.md` owns partition and
  aggregation details, UX, and its 67-case budget.
- Implementation evidence: `src/domain/bugbot/context.ts`,
  `src/application/usecases/steps/commit/bugbot/load_bugbot_context_use_case.ts`,
  `src/infrastructure/composition/bugbot_scm_port_factory.ts`, provider
  bounded-read repositories, Bugbot context tests, and the documentation named
  in section 15.

## Large-diff source-bound extension — #839

[Source-bound framed review](./bugbot-source-bound-framed-review.md) defines the
separate closed profile beyond the ordinary envelope. Its complete immutable
source inventory, two sequential frames, live target-ref fences and exact
coverage receipts supersede the ordinary over-cap remediation for eligible
workloads. Ordinary planning, conversation/history limits, resolution ownership,
public configuration and approval controls retain their existing contracts.


## Complete discussion admission (#843, 2026-11-03)

The [complete-conversation companion](./bugbot-complete-conversation-review.md)
extends eligible canonical reviews with an existing read-only immutable-source
capability. When legacy discussion packing would lose context, every bounded
discussion page accompanies every source-bound partition, through the final
outer envelope. The same closed native request/traffic limits, receipt binding,
sole resolution owner, freshness and global reconciliation remain required.
This explicitly extends legacy section capacity through that protocol; it does
not relabel missing provider evidence as complete, enlarge public settings or
grant comment authors instruction/approval authority. Other context callers
retain their existing truthful partial behavior.

### GitHub changed-file enumeration for Bugbot (#899, 2026-11-05)

The GitHub adapter bounds its read to the reported changed-file count or
GitHub's 3,000-file limit, whichever is smaller. The bound is fixed. The
application supplies the selected head SHA through the review-context port.
The adapter checks the head before listing files, then checks the head, base
and count again before returning the snapshot. A failed page, observed
revision change or repeated path rejects the read. The existing publication
freshness check still runs before publication.

```text
Verify selected head and count → read bounded pages → verify revision and count
  → exact count: complete diff coverage
  → fewer files: partial diff coverage with the omitted count
  → read or identity failure: stop and recheck the current revision
```

At the ceiling, a 3,090-file PR reports
`diff: partial; retained=3,000, omitted=90, provider page limit reached`.
A short result below the ceiling reports the omission count without the limit
label. The existing complete-review and approval requirements apply to both
results. Binary paths without a patch remain assigned for local inspection.
A user can split a PR above the endpoint limit to obtain complete review.

| Acceptance evidence | Minimum cases | Expected result |
|---|---:|---|
| Repository boundaries and pagination | 7 | Complete at 0, 1, 1,000, 1,090 and 3,000. Exact omissions after premature exhaustion and at GitHub's ceiling. The 1,090 fixture preserves binary and renamed paths on page 11. |
| Repository failures and races | 14 | Later-page failure, stale selected head, four changes during pagination, five malformed metadata cases, three invalid inventories. No snapshot escapes these reads. |
| Context and composition | 2 | The selected SHA reaches the adapter, and the planner assigns all 1,090 paths at that SHA. |
| **Total** | **23** | Deterministic provider fixtures plus the existing approval, coverage and repository checks. |

See the [GitHub files endpoint](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files)
and [Bugbot coverage documentation](../docs/bugbot/detection.mdx).

## Exact-head provider-read diagnosis (#1273, 2026-12-28)

The commit workflow's canonical PR lookup used to reduce a failed GitHub
`pulls.list` call to `provider.unavailable` without its safe HTTP status or
query name. In #1256, a 503 attempt failed and a later same-head attempt
succeeded. The later success does not reclassify the failed attempt. This
amendment changes failure presentation only; canonical selection, request
bounds, model input, mutation policy and approval gates are unchanged.

```text
GitHub exact-head read → closed cause and semantic code → failed Action result
                     → operator corrects cause → same-head retry
```

Text equivalent: the data adapter reduces a failed exact-head read to a safe
operation, HTTP or allowlisted transport reason and permission; the existing
application error carries retryability and a correlation ID to the localized
Action diagnostic. The operator fixes the named cause and retries the same
head. No failed read is treated as an empty PR list or a clean review.

| State | Operator-visible example | Action |
|---|---|---|
| Pending read | Commit job is resolving the canonical PR | Wait for the run |
| Failed, transient | `pulls.list`, `http-503`, `provider.unavailable`, retryable | Wait for GitHub recovery; rerun the same head |
| Failed, authorization | `pulls.list`, `http-403`, `authorization.denied`, nonretryable | Correct Pull requests read access first |
| Failed, unknown | `pulls.list`, `no-http-status`, correlation reference | Investigate the reference before retrying |
| Complete | Exact head resolved and ordinary Bugbot review continued | Inspect the Review and Approval checks |

The closed diagnostic MUST admit only `pulls.list`, `pull-requests-read`, a
three-digit HTTP status in the existing read range, one of the allowlisted
transport causes, or `no-http-status`. The data adapter MUST use the existing
GitHub read classification so 401, 403, 404, rate limit and 5xx keep distinct
semantic codes and retryability. A malformed successful response MUST be a
nonretryable provider-contract failure, not a transport outage. It MUST NOT
serialize the provider body,
credential, PR content, model output or arbitrary headers. A standard
application correlation ID is the public reference. No new setting, timeout,
provider request, automatic retry or write is introduced. Existing runs are
not migrated; the next attempt uses the revised presentation. Rollback keeps
failed reads failed and preserves prior attempts.

The domain owns the closed fact shape; the repository adapter reduces the
untrusted GitHub exception; application presentation renders English and
Spanish impact, cause, action and retained state. The workflow entrypoint
keeps its existing terminal failure path. The provider adapter cannot decide
whether to publish a finding or approve a PR. The specification catalog
validator checks registered paths, ownership and schema; typecheck and the
targeted adapter, domain and application tests check these layer contracts.
No general dependency-direction validator is claimed for this amendment.

The additional budget is **13 distinct deterministic cases**, distributed as
follows. Existing canonical-selection tests remain in force.

| Area | Minimum cases | Required evidence |
|---|---:|---|
| HTTP adapter classification | 4 | 503, 403, 401 and rate limit have distinct code/retryability |
| Transport and unknown reads | 2 | Allowlisted timeout and unknown cause stay failed |
| Response contract | 2 | Non-array response and malformed PR identity are nonretryable |
| Closed domain and security | 2 | Forged operation, permission, reason or extra facts rejected; provider prose absent from serialization |
| Presentation | 2 | English and Spanish show cause, action, retained state and correlation |
| Workflow boundary | 1 | No empty-list fallback, model or write on failed lookup |
| **Total** | **13** | Targeted fixtures plus full repository verification |

Acceptance requires the 503 and authorization fixtures to produce distinct operator
actions, the failed attempt to remain failed, full repository hooks,
specification validation and the current-head checks. Update the operator
error reference and Bugbot failure guide with the same recovery instructions.

## 2027-01-02 amendment: Review-body finding context (#1440)

For a canonical PR, context loading also reads all paginated Review summaries
from the verified PR. This source is reported separately as
`pull-request-reviews` in coverage. Only markers in bodies authored by the
authenticated Bugbot identity enter the existing-finding map. The retained
previous-finding budget remains 100 IDs and 48,000 characters; omitted IDs
are never eligible for resolution. The new read shares the existing limit of
two concurrent independent detail operations. A failed Review-summary read
fails context loading, rather than treating an absent source as clean.

The additional budget is **three cases**: a trusted summary-only marker is
retained, an untrusted marker is excluded, and a failed provider read does not
start analysis. The review-state SDD owns marker mutation and no-duplicate
controls. Acceptance retains full source coverage and the exact-head guard.
