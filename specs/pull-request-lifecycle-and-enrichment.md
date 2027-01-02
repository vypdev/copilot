# Pull Request Lifecycle and Enrichment

- Status: Implemented
- Date: 2026-09-15
- Last verified: 2026-10-12; live PR #468 exposed deterministic commands being presented as model activity during dogfooding
- Owners: Copilot maintainers
- Scope: PR-to-issue/project linkage, assignments, metadata, size/progress, description ownership, review integration, and merge closure
- Related issues/PRs: managed issue lifecycle and Bugbot SDDs; live UX evidence from [PR #378](https://github.com/vypdev/copilot/pull/378), [PR #379](https://github.com/vypdev/copilot/pull/379), [PR #393](https://github.com/vypdev/copilot/pull/393), and [PR #394](https://github.com/vypdev/copilot/pull/394)
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none

## 1. Executive summary

On an opened PR, Copilot enriches the PR even when no issue is linked. When the
branch identifies a separate issue, Copilot also links and synchronizes that
issue; it never falls back to treating the PR number as the issue number.
Generated descriptions prioritize reviewer decisions: a short outcome,
material changes, verified validation evidence when available, and conditional review notes.
Synchronize events refresh enabled generated content and review; metadata-only
edits are ignored so Copilot's own body update cannot retrigger the pipeline. A
merged PR closes only a distinct linked issue. Human-authored body content is
preserved only in `append`, `preserve`, or `disabled` mode—the existing default
is explicit prose ownership with `replace`. Verified closing references to the
managed issue are retained separately from prose ownership.

```text
opened/reopened -> resolve optional distinct issue -> enrich PR -> concise description -> review
synchronize -> concise description policy -> review
ready_for_review -> full read-only review, without repeating enrichment
edited metadata -> no Copilot PR workflow
merged -> verify staged declaration -> defer rollout or close distinct linked issue
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

PR metadata becomes inconsistent when issue linkage, project status, reviewers,
labels, descriptions, and closure are maintained independently. AI-generated
descriptions can also overwrite human content unless ownership is explicit.

### 2.2 Current behavior

1. The route resolves PR state and optional branch-linked issue context. A
   missing or self-equal issue number is represented as unlinked.
2. On open/reopen, the route snapshots separate immutable step requests; the
   sequential workflow updates title, assigns assignee and reviewers, links
   projects/issue, syncs size/progress labels, and checks priority size through
   repository- and credential-bound ports. Project linking uses the ProjectV2
   item ID returned by GitHub's add mutation as the authority for the immediate
   status update; it does not sleep and re-list the board.
3. `replace` or `append` automatically generates a sanitized, bounded
   description from the merge-base diff and optional distinct issue context.
4. `replace` owns prose while retaining verified issue-closing intent; `append` upserts a marker-bounded Copilot section;
   `preserve` updates only on authorized `/copilot description`; `disabled` never updates.
5. Open/reopen/synchronize and draft-to-ready events run read-only review when
   configured/authorized. Draft-to-ready activates only the reviewer and does
   not regenerate descriptions, assignments, links, or project status.
6. Metadata-only edited events do not start the supplied workflow. Merged PRs
   close only a distinct linked issue.
7. Runs expose event/action identity and review-state events use a distinct job
   name. A separate merge-group workflow avoids a skipped duplicate while its
   job intentionally shares the normal PR required-check name so branch
   protection resolves the same context in both event paths.
   Result publication, lifecycle labels, Job Summary, and optional Check Run
   expose state.

### 2.3 Evidence and contract classification

- Observed behavior: PR workflow/steps, description domain/workflow, PR
  repositories/composition, workflow, tests, documentation, and PR #378.
- Intentional contract: event-specific sequencing, semantic linkage, explicit
  body ownership modes, marker idempotency, creator/member guard, and merge closure.
- Known debt and limitations: ordinary PR issue inference depends on branch
  naming; assignment candidate quality depends on accessible membership;
  generated-description quality is probabilistic; live responsive UX evidence
  remains required for every shipped workflow change.
- Unknown rationale: `replace` is the current default, but historic selection evidence is unavailable.
- Proposed improvements: changing the recommended default requires an explicit
  product decision and live UX study. There is no installed-user state to
  migrate before adoption, so no compatibility layer is permitted.
- Live iteration: PR #379's first run displayed a skipped merge-group job beside
  the active PR job under the same check name. Merge-group compatibility moved
  to a dedicated workflow so subsequent normal PR runs expose only the relevant
  analysis/review-state job while merge groups retain the required context.
- Live iteration: PR #393 proved that a successful ProjectV2 add mutation can
  remain absent from an immediate board listing. Re-querying after a fixed
  delay incorrectly failed the workflow even though the PR was already linked.
  The mutation-returned item ID now drives the status mutation directly.
- Live iteration: PR #394 showed that removal vocabulary could still make the
  description agent invent a `Review notes` migration recap even though the
  repository explicitly documents zero installed users, external consumers,
  and persisted production state. That evidence now requires the optional
  section to remain absent unless a concrete reviewer action or unresolved
  material risk exists.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Surface |
|---|---|---|---|
| PR author | present change | open/synchronize/edit | PR body/labels |
| Reviewer | review/merge | PR review | requests/checks/threads |
| Issue author | see delivery | linked PR merge | issue lifecycle |
| Copilot | enrich consistently | PR workflow | PR/project/comments/summary |

“Managed section” is content between stable Copilot markers. “Replace” owns
generated prose while retaining validated issue-closing intent. “Enrichment” is metadata mutation that does not merge code.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Opened PRs MUST converge to one linked/enriched state on replay.
2. Description ownership MUST be explicit and preserve content per mode.
3. Merge-driven issue closure MUST use resolved linkage, not title guessing alone.
4. Unlinked PRs MUST retain PR-native enrichment without provider calls against
   a synthetic issue number.
5. Generated descriptions MUST optimize for reviewer decisions, not execution
   inventories or template completeness.
6. Generated descriptions MUST NOT invent consumers, compatibility duties,
   upgrade steps, or migration work from removal/deprecation wording alone.
7. Explicit greenfield evidence (no installed users, external consumers, or
   persisted production state) MUST suppress migration/compatibility review
   notes for removed contracts. Strict parsing, fail-closed behavior, and
   rejected old shapes belong in material changes only when useful; they are
   not reviewer actions by themselves.

### 4.2 Non-goals

1. This SDD does not define Bugbot finding truth or managed release PRs.
2. PR enrichment does not auto-merge normal contributor PRs.
3. It does not rewrite arbitrary project schemas.

### 4.3 Fixed product/safety invariants

1. Fork-origin pull requests MUST not receive privileged write/agent execution through unsafe workflows.
2. Agent-generated Markdown MUST be sanitized before body update.
3. Append mode MUST replace only the managed section.
4. Missing branches/context MUST skip safely rather than guess.
5. A PR number MUST NOT be used as that PR's linked issue number.
6. Copilot-authored body edits MUST NOT trigger another supplied PR workflow.

## 5. Current versus proposed product journey

| Stage | Manual/ambiguous risk | As-built contract | Effect |
|---|---|---|---|
| Linkage | PR number could become issue fallback | distinct branch issue or explicit unlinked state | no self-link/close |
| Metadata | independent labels/projects | ordered synchronization | consistency |
| Body | exhaustive template dump | concise evidence-based body in four ownership modes | faster review |
| Review | ambiguous run/check names and body-edit churn | event-specific run identity, distinct review-state check, merge-compatible required check | legible current evidence |
| Closure | manual issue close | merged linked PR | aligned lifecycle |

P2-E preserves the normal enrichment journey while hardening its authority and
failure behavior: event URLs can no longer select linkage targets, temporary
link mutations are compensated on every edge, and partial cleanup is explicit.

## 6. Functional behavior and state model

### 6.1 Happy path

1. Same-repository PR opens; its managed branch may contain a distinct issue identity.
2. Copilot enriches PR-native people, projects, description, and review; it adds
   issue linkage and issue-derived title/priority/size/progress synchronization
   only when a distinct issue exists.
3. Review result updates current status/lifecycle.
4. Synchronize reruns only refreshable content and review.
5. Ordinary merge closes the linked issue and exposes completion. A qualifying
   preparatory merge keeps the exact original issue open for operational acceptance.
   The [staged rollout contract](./managed-issue-and-branch-lifecycle-issue-735.md)
   defines the declaration, evidence, and recovery rules.

### 6.2 Alternative paths

- No linked issue preserves the PR title and still permits
  assignee/reviewer/project/review enrichment and a description inferred from PR
  metadata/diff, without an issue-provider call, issue-derived label
  synchronization, or false `Closes` line.
- A distinct linked issue with an empty description remains valid optional
  context; description generation continues from PR metadata and diff.
- A branch number equal to the PR number is unlinked rather than self-linked.
- `preserve` accepts only explicit authorized description refresh.
- `disabled` skips both automatic and explicit body generation.
- Non-member creators are skipped for AI description when `ai-members-only=true`.
- Missing optional review composition does not prevent deterministic enrichment.
- A newly linked project item is moved by the item ID returned from the same
  mutation. A replay first resolves an existing item ID and updates that item;
  neither path depends on list propagation or a timer.
- PR-to-issue linkage reads the current body for the exact bound PR, temporarily
  adds an owned closing reference and default base, waits through the injected
  observation boundary, then restores the exact original body and base.
- An interrupted owned marker is recovered before another link attempt. Foreign
  markers are body text, and event-provided URLs are never network targets.

### 6.3 State model

| State | Meaning | Next | Recovery |
|---|---|---|---|
| opened | enrichment pending | enriched/partial/failed | retry event |
| enriched | deterministic metadata applied | reviewing/synchronized | none |
| reviewing | analysis current/in flight | changes-requested/ready/unknown | fresh review |
| synchronized | new head processed | reviewing/ready | none |
| partial | some enrichment succeeded | enriched | retry idempotently |
| merged | accepted change | issue closed | reopen issue only for new work |
| closed-unmerged | no delivery | terminal/reopen | contributor |

Duplicate open/synchronize events MUST upsert project/labels/managed body rather
than duplicate content. A stale review is governed by the Bugbot freshness contract.

## 7. User-facing configuration

| Input | Default | Allowed/bounds | Persistence |
|---|---|---|---|
| `ai-pull-request-description-mode` | `replace` | replace/append/preserve/disabled | per run |
| `desired-assignees-count` | `1` | 0–10 | repository/workflow |
| `desired-reviewers-count` | `1` | 0–15 | repository/workflow |
| project IDs/PR columns | empty/In Progress | accessible IDs/names | repository/workflow |
| PR locale | `en-US` | supported locale | per run |
| size/priority/progress labels and thresholds | documented defaults | bounded numeric/label inputs | repository/workflow |
| `ai-members-only` | `false` | boolean | per run |

Recommended configuration uses a concise PR template, one reviewer, `replace`,
and same-repository workflow guards. Teams preserving human prose use `append`.
Marker syntax, sanitization, safe branch resolution, fork boundary, and merged
issue-closure semantics are not configurable. The 12,000-character hard body
limit, normal 4,000-character target, no-self-link rule, and omission of
metadata-only edited triggers are fixed product/safety boundaries.

## 8. Clean Architecture design

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain | description modes/markers/merge policy | GitHub/agent |
| Application | event-specific PR orchestration | provider DTOs |
| Ports | PR details/body/link/project/reviewer/issue close | Octokit types |
| Adapters | GitHub REST/GraphQL operations | event policy |
| Composition | ordered concrete steps | duplicated business rules |
| Presentation | validate structured agent fields; sanitize and render the fixed body hierarchy | provider mutations |

```mermaid
flowchart LR
  E[PR code or lifecycle event] --> R[Optional distinct issue resolver]
  R --> U[PR workflow]
  U --> D[Concise description/event policies]
  U --> P[PR-native ports]
  R -->|distinct issue only| I[Issue linkage/sync/closure ports]
  A[GitHub and agent adapters] --> P
  A --> I
  U --> V[PR body/status presentation]
```

Architecture tests MUST keep use cases provider-neutral; workflow validators
MUST enforce same-repository/fork safety and direct event contracts.

P2-E makes this boundary executable: issue/PR leaves import no `Execution`
aggregate, application requests contain facts rather than credentials, and
composition exposes operation-only bound ports. Automatic and explicit PR
description generation share one discriminated request instead of dual methods.
The description read port supplies the GitHub merge-base diff and current body as untrusted evidence before the agent query. Complete evidence is limited to 100 changed files and 120,000 serialized characters. Missing nonempty text patches, empty diffs, partial provider coverage, or exceeded budgets retain the existing body without an agent call or write. Credentials remain confined to the read adapter. Optional agent workspace reads do not gate generation. These bounds are fixed rather than configuration inputs.

The agent returns bounded semantic fields, not arbitrary body Markdown. A pure
application presentation policy validates cardinality, sentence count,
duplicates, optional notes, trusted linkage, unsafe Markdown controls, and the
hard body budget before rendering and before any provider write.
The project-link port returns one required ProjectV2 item ID. The adapter obtains
it from either the existing-item query or the add mutation; an add response
without an item ID is a provider failure, never an ambiguous no-op. The command
port accepts that item ID directly, preventing an eventual-consistency read from
becoming part of application orchestration.

## 9. UI/UX and content contract

The default generated body is English and uses this information hierarchy:

```markdown
This change keeps unlinked pull requests usable and removes workflow noise caused
by Copilot updating its own description.

## What changed

- Continue PR-native enrichment when no distinct issue can be inferred.
- Prevent self-linking, self-closing references, and self-triggered body-edit runs.
- Make every event recognizable while preserving the normal PR required-check
  context for merge-group admission.

## Validation

- `pnpm run test:coverage`
- `pnpm run validate:workflows`

## Review notes

Metadata-only PR edits no longer normalize titles automatically; human edits are preserved.
```

The opening outcome and `What changed` are required. `Validation` appears only
when at least one command, check, or manual scenario has supporting evidence;
the whole section is omitted instead of displaying a “not run” placeholder.
`Review notes` and a
distinct `Closes #…` reference appear only when supported. The normal target is
4,000 characters and the schema rejects more than 12,000. Empty template
sections, emoji, separators, generic checklists, file/use-case inventories,
repeated copy, and unverified test/no-impact claims are forbidden.
Removal or a symbol being named deprecated is not evidence of an active consumer
or transition obligation. Compatibility, migration, upgrade, and rollout notes
appear only when the issue, diff, repository documentation, or verification
evidence identifies a concrete affected consumer or required transition.
When repository evidence explicitly establishes a greenfield system with no
installed users, external consumers, or persisted production state, the
renderer request must omit migration notes for removed contracts. A review-note
section remains valid only for an evidence-backed reviewer action or unresolved
material risk.

| Trigger | Visible behavior | Must not appear |
|---|---|---|
| open/reopen | enrichment plus concise body and review | self-link, generic recap comment |
| synchronize | refresh owned body and exact-head review | duplicate card or stale review |
| metadata edit | no supplied Copilot PR run | body-edit cascade or title rewrite |
| review submitted/edited/dismissed | review-state job with distinct identity | full analysis masquerading under same check name |
| merge queue | separate event-specific run plus lightweight required check | skipped duplicate on normal PRs or a renamed check that cannot satisfy branch protection |
| merged with distinct issue | close that issue | closure of the PR's own number |

The PR body follows configured ownership; append uses one stable section.
Result/status surfaces link the issue only when distinct, and expose project,
current commit/review, and next action where useful. English fallback,
descriptive links, logical headings, and text equivalents are required.
Untrusted body/title/template/agent output and mentions are sanitized.

Operational copy belongs in the Job Summary or the stable review Check/card,
not in a new conversation recap. The English default examples below show the
minimum useful state; configured repository locale changes the surrounding copy
without changing stable machine-readable event, state, finding, or error codes.

| State | When it appears | Representative message |
|---|---|---|
| pending | PR analysis has started and no decision exists yet | `Review in progress for 8f3c2d1. No action is required yet.` |
| action required | current actionable findings need an author response | `2 findings need attention. Fix or discuss them in the review threads, then push an update.` |
| blocked | required context or provider capability prevents safe progress | `PR description was not updated: the configured agent returned invalid structured content. The existing body was retained.` |
| partial | bounded coverage or cleanup retained named state | `Review covered 100 of 137 changed files. Results are incomplete; inspect the Job Summary before merging.` |
| complete | current head has a trustworthy clean result | `Review complete for 8f3c2d1. No actionable findings remain; maintainer review is next.` |

Each message states the affected object or head, the material outcome, and one
next action only when a person must act. It omits completed-step inventories,
generic `Feature Actions`/`Automatic Actions` headings, decorative media, and
success comments that merely repeat native GitHub metadata.

## 10. Failure, recovery, and cleanup

| Failure | Impact | Retained facts | Retry | Action | Cleanup |
|---|---|---|---|---|---|
| linkage absent | issue-specific automation unavailable | PR-native enrichment remains | optional | link/rename only if issue tracking is required | none |
| linkage propagation fails, compensation succeeds | link may be incomplete | exact original body/base restored | yes | rerun | none |
| linkage compensation is partial | PR may retain default base and/or temporary reference | result names each retained mutation | recovery-first rerun/manual | restore named state, rerun | never claim full restoration |
| metadata provider fail | partial enrichment | successful fields | yes | rerun | idempotent upsert |
| project linked, status update fails | Project membership is retained; configured status is not confirmed | authoritative ProjectV2 item ID and link | yes | rerun project enrichment | never remove the valid item implicitly |
| description failure | body retained per mode | metadata/review may exist | yes | fix agent/context | no blank overwrite |
| stale review/head | no stale findings | new head | automatic/retry | wait | discard stale result |
| merge closure fail | code merged, issue open | merge fact | yes | rerun/close issue | never undo merge |

## 11. Security, permissions, and privacy

Workflow event guards prevent privileged execution on foreign fork heads. Actor
and creator membership gates apply where configured. PR/issue/template content
and agent output are untrusted and bounded. The token and repository identity
stay bound in provider adapters;
agent processes do not receive it. Body markers cannot authorize commands or
escape their owned section. Project/member queries use least required access.

## 12. Observability and operational UX

Ordered results identify each enrichment step and failure. PR/issue/project
links, lifecycle/activity/waiting labels, Job Summary, and optional Check Run
provide user/operator evidence. A synchronize run correlates the current head.
Optional capability absence is a visible skip; provider failure is not hidden as
successful enrichment. Replays should not increase comment/body-section count.
The Actions run name includes event and action. Review-state observation has a
distinct check name, while normal PR analysis and merge-queue admission share
the exact required-check context deliberately in separate workflows; their run
names provide the human-visible distinction without a skipped duplicate.

## 13. Greenfield cutover, rollout, and rollback

Existing unmarked bodies are preserved in append/preserve/disabled and replaced
only in replace. Existing marked append sections are updated in place. Mode
changes are prospective: moving away from replace cannot recover overwritten
historic prose. Existing large templates remain valid inputs, but generated
output omits empty boilerplate. This repository has no installed users,
external consumers, or persisted production setup state. No compatibility
parser, retired configuration alias, or migration-only path is retained. A
future adopter that independently adds title normalization on
`pull_request: edited` must isolate that policy in a separate workflow to
prevent body-edit recursion.
Rollback restores body through GitHub history/manual edit and may restore the
edited trigger; issue closure is reversible by reopening, while merged code is
not altered.

## 14. Testing strategy and numeric budget

| Area | Minimum cases | Risks |
|---|---:|---|
| Event/description/label policy | 64 | action matrix, optional/self linkage, modes, markers, bounds; 21 deterministic-command, sync-option, reviewer-only, description activation and unsupported-route activity cases |
| Orchestration/idempotency | 26 | order, unlinked route, replay, partial, merge closure |
| Provider/agent adapters | 14 | link/project/reviewer/body/errors |
| Workflow/config contracts | 17 | event exclusion, identity, forks, permissions, inputs |
| PR UX/localization/sanitization | 17 | concise body/status/links/template/output, evidence-backed optional notes |
| Integration/security/greenfield cutover | 14 | PR→issue close, mode changes, stale head; two complete help/status dispatch cases without activity mutations |
| Complete diff evidence | 12 | supplied evidence, partial/unavailable coverage, missing patch, byte budget, file budget |
| **Total** | **164** | no double counting |

Seven draft-to-ready regression cases cover authorized and unauthorized review,
semantic failure, reviewer-only activation, activity availability, reviewing
lifecycle, and a missing-event rejection for both workflow copies. Existing
canonical draft checks, fork guards, bot-event admission, and stale-head guards
remain authoritative. The live acceptance is: convert PR #460 to draft, mark it
ready without pushing, and observe `pull_request:ready_for_review` plus a review
for its current head. No new input, permission, or publication authority is added.

Global thresholds remain; description/marker policy SHOULD reach 100% branch
coverage. The P2-E context/orchestration path enforces 95% lines/statements and
90% branches/functions. Tests use fake provider/agent results and semantic Markdown assertions.
Manual evidence covers open/sync/merge on desktop/mobile, light/dark, screen
reader, all four body modes, fork-visible messaging, and an observed automatic
body mutation that produces no follow-up PR workflow.

## 15. Documentation and discoverability

| Audience | Artifact | Required content |
|---|---|---|
| Author | PR capabilities/AI description | lifecycle and body modes |
| Setup owner | PR configuration/workflow setup | events, inputs, permissions |
| Operator | Bugbot/failure docs | stale/partial/retry |
| Contributor | this SDD/architecture | sequence and boundaries |

## 16. Acceptance scenarios

1. An opened linked PR receives each deterministic enrichment exactly once.
2. Synchronize refreshes enabled description/review without duplicating markers.
3. Replace owns prose and retains validated closing references; append only its section; preserve needs explicit
   command; disabled performs no description update.
4. A PR without a distinct linked issue still runs PR-native enrichment and
   never queries, links, labels, closes, or references its own PR number as an issue.
5. A disallowed actor/fork cannot invoke privileged writes or agent execution.
6. Partial description/provider failure retains completed facts and existing body.
7. A stale head publishes no stale review evidence.
8. Merging a linked PR closes its issue; closure failure never misstates merge.
9. Untrusted template/body/output cannot inject commands, secrets, or markers.
10. A forged event URL is ignored; exact bound repository identity and a
    positive safe PR number determine every linkage read/write.
11. Linkage compensation reports whether the temporary base, description
    reference, both, or neither remain, and replay never layers another marker.
12. A generated body is rendered from a strict structured response, starts with
    a one-to-three sentence outcome, has two to six
    material-change bullets, includes validation only when evidence exists,
    stays within 12,000 characters, and omits empty/generic sections and
    “not run” placeholders.
13. Copilot's own PR body update creates zero follow-up PR workflow runs.
14. Actions distinguish PR analysis, review-state observation, and merge-queue
    admission without requiring log inspection; review state uses a distinct
    check and a separate merge-queue workflow preserves the normal PR
    required-check context without adding a skipped duplicate.
15. A successful ProjectV2 add response is moved to the configured status by its
    returned item ID without a timer or board-list read; replay reuses the
    existing item and creates no duplicate.
16. Removing unused or deprecated configuration without evidence of consumers
    produces no invented compatibility, upgrade, or migration note.
17. Repository evidence that there are no installed users, external consumers,
    or persisted production state keeps `reviewNotesHeading` and `reviewNotes`
    null for removed state/configuration contracts, even when the diff uses
    `legacy`, `deprecated`, migration, strict-reader, or fail-closed wording.

18. A complete GitHub diff permits description generation even when agent shell commands fail; partial/missing/oversized evidence performs zero body writes and retains the existing body.

## 17. Requirements traceability

| Requirement | Owner | Evidence | Documentation |
|---|---|---|---|
| event sequence | PR workflow | PR use-case tests | capabilities |
| optional distinct linkage | execution issue policy and PR workflows | unlinked/self-link setup, link, sync, and close tests | capabilities |
| body ownership | description domain/workflow | description tests | AI description |
| concise content | description prompt/schema/template | prompt/schema semantic tests and live PR body | AI description |
| enrichment ports | PR/project/reviewer adapters | repository tests | configuration |
| authoritative project item | project link workflow and ProjectV2 adapters | direct-ID, replay, incomplete-response, and no-list-read tests | capabilities |
| review integration | Bugbot contracts | Bugbot E2E | Bugbot docs |
| run/check identity and no edit churn | workflow template/validator | distributed workflow contract tests and live PR runs | features/Bugbot docs |
| fork safety | workflow guards | workflow tests | workflow setup/security |
| safe/recoverable linkage | exact-target adapter and compensation workflow | URL, identifier, marker, replay, and restoration-edge tests | capabilities/troubleshooting |
| immutable authority boundary | PR contexts and lifecycle port binding | projection, mutation-isolation, binding, and zero-leaf AST tests | architecture/dependency rules |

## 18. Maintenance sequence

1. Update event/body policies and exhaustive tests.
2. Update PR workflow/use cases and replay/partial tests.
3. Update adapters/composition/workflows and contract tests.
4. Update PR presentation, docs, catalog, and greenfield cutover guidance.
5. Run all gates and capture human PR UX evidence.

## 19. Definition of Done

- [ ] The 164-case budget, coverage, architecture, and workflow gates pass.
- [ ] Event order, replay, partial state, stale head, and merge closure are proven.
- [ ] All body modes preserve their documented ownership without compatibility-only paths.
- [ ] UI states, accessibility, localization, sanitization, and noise pass.
- [ ] An unlinked PR and Copilot-authored description edit pass live UX verification without self-linkage or a follow-up PR workflow.
- [ ] PR docs, Bugbot links, and catalog are current.
- [ ] Human four-mode and fork UX evidence is captured.

## 20. References and decisions

- Primary sources: catalogued PR code, workflow, tests, and docs.
- Related SDDs: issue lifecycle; Bugbot analysis/reconciliation; comment
  automation; issue and pull-request context hardening.
- Decision: body ownership is explicit and marker-bounded outside replace mode.
- Rejected: hidden fallback modes and unsafe fork execution.
- Follow-up: changing the recommended description default needs product evidence.

Hyphenated words retain their boundaries during automatic issue and PR title formatting. For example, `issue-to-pr` becomes the readable `issue to pr`; both map to the same managed branch slug. Formatting and replay MUST preserve that slug. Two title-policy cases cover the issue and PR renderers, including idempotent formatting and branch-name equivalence. Live evidence: issue #453 and PR #460 on 2026-10-10.


Live PR #460 evidence on 2026-10-11 exposed a long-running description request
restoring issue-derived `state:planned` over a fresh PR review. Agent activity
uses semantic PR identity for ordinary PR conversation comments and reads the
current target labels immediately before both start and cleanup writes. Status
and description results without a lifecycle decision preserve existing waiting
labels. Five additional cases cover these two queries, semantic activity
identity/current labels, and the two supplied comment workflow contracts.

Both installed and setup comment workflows grant only `contents: read` and
`checks: write`, passing `${{ github.token }}` as `COPILOT_EVIDENCE_TOKEN` only
on the Action step. Ordinary conversation and native thread reviews therefore
publish the same current-head `Copilot / Review` Check as PR events. No new
configuration input or agent credential is introduced. Acceptance: after a
clean recheck, run description and status; `state:ready` and
`state:awaiting-maintainer` remain, and the Check SHA equals the canonical head.
Activity updates preserve business labels read from GitHub, including labels
changed while runtime preparation was pending. Documentation covers these
query semantics and all four review-producing workflow token contracts.


The ordinary PR-comment payload has no head SHA, and a native thread payload
may still name the commit before autofix. Check publication takes the real
SHA-1/SHA-256 object ID from exactly one valid owned Bugbot telemetry result
for these two comment transports. That result classifies the Check as
`Copilot / Review`. Missing, malformed, duplicate, null-SHA and dry-run
telemetry cannot publish it; status/description metadata cannot overwrite it.
PR events retain their event-head correlation. Twelve pure-policy cases and
two completion/token-binding cases cover this contract, owned by this SDD.
Live discovery: recheck 38104992977 verified PR #460/head 7be27aa but produced
no Check because completion only read the webhook head.

### Dogfooding correction: optional description context limits (2026-10-11)

PR #465 retained all patches, but its raw GitHub patch inventory alone exceeded
120,000 characters. The automatic description guard rejected it before a model
call and misleadingly reported a provider contract error, while the human body
remained intact. Fixed evidence limits and complete-patch requirements remain
unchanged.

```text
read complete diff -> empty: skip and retain body
                   -> within limits: existing generation path
                   -> beyond limits + automatic: skip and retain body
                   -> beyond limits + explicit: workflow evidence rejection
read incomplete/missing patch -> automatic: skip and retain body
                              -> explicit: workflow evidence rejection, retain body
```

A skipped automatic optional operation has no application error and is not
reported as completed generation. An explicit over-budget request reports the
existing localized workflow-stale category and directs the maintainer to reduce
scope. Incomplete required evidence still fails closed. No partial patches are
sent to a model, no evidence limits increase, and no body is overwritten.
Three new cases cover explicit character/file budget refusal and empty automatic
diffs; the existing automatic boundary cases now verify absence of provider
errors and writes. Live acceptance awaits default-runtime publication and a new
PR lifecycle execution; offline checks cannot establish live completion.


### Dogfooding correction: optional incomplete descriptions (2026-10-11)

On PR #467 head `4122bd6c8cf65542aea8ebce0e09ec8bb8b2641a`, native run `38173442245` completed review with zero new findings and resolved the last open finding, but the overall job failed with `workflow.stale`. The description adapter retained 32 changed files and GitHub omitted the text patch for `build/cli/index.js` (2,687 changed lines). This is unavailable description evidence, not proof that the PR head moved or that review failed.

Automatic generation now skips incomplete inventories and missing changed-text patches without creating an application error. It retains the human body and performs no model call or body write. Explicit authorized generation still rejects partial, unavailable and missing-patch evidence with the existing safe error. No partial evidence is described as complete, and the fixed file/character limits remain unchanged. Three new explicit-request contracts retain that distinction; three existing automatic cases first reproduced the failure, then passed with omission semantics. The extension budget is 141 distinct cases. Focused verification passed 38 cases; full local verification passed 565 suites and 7,468 tests with 35 configured skips (7,503 total), with unchanged coverage budgets, typecheck and lint. Live lifecycle verification remains required after runtime publication.

### Dogfooding correction: truthful agent activity (2026-10-12)

Live `/copilot status` on PR #468, source comment `6114748178` and run
`38181729210`, added and removed `state:ai-processing` without executing a
model. The query correctly withheld stale Bugbot evidence, but its temporary
label falsely suggested analysis. Activity policy now uses the canonical
command parser before considering configured agents.

```text
comment -> invalid command or help/status/dismiss/remember: no model activity
        -> sync --dry-run/--no-agent/invalid options: no model activity
        -> ordinary sync or analysis/review: track available agent activity
```

Text equivalent: deterministic commands and deterministic sync paths do not
start or finish an agent activity mutation. Agent-capable comments retain the
existing label lifecycle, including when only the reviewer is configured.
This changes no command authorization, file mutation, verification, publication
or model-selection rule; no new configuration or permission is introduced.

Twenty-three distinct new cases are owned by this SDD: ten command/transport pairs,
one missing required argument, three deterministic sync options, ordinary
conflict-fixer sync, fresh findings, reviewer-only configuration, three
description-mode/configuration states, an unsupported runtime route, and two
full help/status dispatch contracts. Seventeen of the first nineteen cases
failed against the prior implementation. The first focused run passed 61
cases; final focused validation passes all 65 cases, including four additional
activation/boundary cases. The activity policy reaches 100% lines, statements,
branches and functions with an explicit 100% focused coverage threshold. The current minimum is 141 + 23 = 164, distributed in section 14. Full
repository validation of the unchanged runtime passed 566 suites, 7,521 tests
and 35 configured skips, with all official budgets and the 308/350 setup ledger
(42 explicitly open). Live post-publication evidence remains required.

Abrupt process or runner termination can prevent the existing `finally`
cleanup. A retained activity label alone cannot prove a running agent. Inspect
the correlated Actions job before recovering that label; a read-only status
command does not perform implicit recovery writes. This observed limitation
does not authorize clearing another active run's label or weakening a sync
guard. Native History interruption `38179714921` retained its prior remote
head without a success receipt or push.

## 21. Live Project item visibility recovery (2026-10-13)

Live PR [#485](https://github.com/vypdev/copilot/pull/485) was added to the
Project and its Status initialized from the returned item, but subsequent
priority and concurrent commit-size reads could not see that same PR in the
board listing. Runs 38402185354 and 38402175824 failed on attempt 1 and succeeded
on exact replay. Membership was retained; these failures did not invalidate the
completed code review or imply a different PR base.

The adapter MUST preserve the existing bounded board lookup. Only complete
absence triggers an independent read of the exact content node's Project
memberships, at most two pages of 100 items. Identity, content type, Project and
item ID MUST match before a recovered ID is accepted. Exhausted pagination,
malformed evidence and permission errors MUST remain failures rather than
successful absence. A complete empty membership permits the existing missing
item outcome. No retry timer, new permission, persistent cache or public input
is added; these read bounds are fixed.

```text
board lookup -> exact content memberships (only if absent) -> verified item ID
field list -> direct verified item/field (only if absent) -> unchanged or update
```

A field update whose known item is absent from the board listing MUST read that
exact item once, verify its Project and native type, and read the named field.
An explicit null means unset; missing/malformed field evidence blocks writes.
An equal option remains a quiet no-op on replay. Retained project membership and
other completed mutations are never undone to repair visibility.

The existing semantic error/result UI remains: completed linkage stays visible;
a persistent unavailable item reports failed enrichment and asks the operator to
inspect/retry the run. Recovery adds no conversation comment or model call, and
works identically with either locale. Recommended setup/Projects permissions
remain unchanged. Rollback restores previous lookup behavior; no data migration
or cleanup is required.

An additional **22 adapter/security cases**, separate from the existing 164
budget, cover Issue/PR recovery, second-page membership, truthful absence,
malformed/foreign identity, exhausted reads, permission denial, direct field
recovery, matching-value replay and six no-write evidence failures. Thirteen
cases reproduced the old missing-item behavior; nine were negative controls.
Global and changed-module gates remain in force. The tests map each MUST above
to `project_board_visibility_recovery.test.ts`; user/operator documentation is
`docs/issues/assignees-and-projects.mdx`. Live acceptance requires opening the
managed correction PR, confirming Project/priority/size and current checks,
then replaying without duplicate membership or reset Status. Unknown provider
propagation timing is not asserted as a guaranteed consistency SLA.

Primary schema references: [Issue projectItems](https://docs.github.com/en/graphql/reference/issues),
[PullRequest projectItems](https://docs.github.com/en/graphql/reference/pulls),
and [ProjectV2Item](https://docs.github.com/en/graphql/reference/projects).


## 22. Authenticated exact issue linkage (2026-10-20, #610)

Observed defect: the HTML linkage query ignored the configured token and returned
404 for private PRs. The intentional contract now uses authenticated GitHub
GraphQL `closingIssuesReferences`, including manually linked issues, for the
exact repository and PR. Only the intended issue in that same repository permits
the already-linked no-op. No HTML request, public-repository workaround, or extra
permission is allowed. The semantic link port carries the intended issue number;
the credential-bound adapter owns provider DTOs and error mapping.

```text
bound PR + intended issue -> authenticated references -> exact match: no-op
                                                   -> proven absence: existing link/restore flow
                                                   -> incomplete/error: retain or compensate state
```

Text equivalent: inspect authenticated references first; preserve the existing
link-and-compensate sequence only after proven absence. Missing PRs, denied or
invalid credentials, rate limiting, and transport errors remain distinct.
Unsupported clients and malformed/exhausted reference evidence are nonretryable.
The fixed limit is two pages of 100 references, with validated cursor progression;
no configuration, persistence migration, extra comment, or model call is added.
The base/body compensation and owned-marker recovery rules remain mandatory.

Representative failed-state content uses the shared semantic error view:
“Unable to inspect issue linkage for pull request #12.” A missing resource shows
`provider.not-found`, “Verify the target resource and credential access before retrying”, and
`Retryable: No`. Temporary transport failure keeps `provider.unavailable` and
retry guidance. Completed project/review work remains completed. Normal successful
linkage adds no new publication. Existing locale, text-only, and noise rules apply.

The regression budget is **at least 27 adapter cases** across authenticated
public/private access (2), exact/absent/paginated references (3), HTTP and GraphQL
error mapping (11), malformed/foreign/exhausted evidence (8), rate limiting (1),
unsupported capability (1), and input identity (1). Existing use-case restoration
and capability-binding suites remain required, including failure before edits
and interrupted compensation. Deterministic mocks verify no HTML call, credential
binding, and a maximum of two reads. Repository coverage and architecture gates
remain unchanged. Documentation: `docs/pull-requests/configuration.mdx`.

Acceptance: authenticated private PR inspection succeeds; a foreign link cannot
skip the intended link; missing/incomplete evidence never proves absence; errors
before edits retain the body/base; owned pending edits are compensated on failure.
Validate with the lifecycle repository, linkage use-case and binding suites,
typecheck, lint, specification and documentation checks. The existing adapter and
composition architecture checks enforce dependency direction. Rollback restores
prior lookup behavior without data cleanup; private linkage would regress.
Live acceptance uses the managed correction PR, then the published patch in a
private consumer. Local verification does not claim consumer deployment.

Primary schema: [GitHub PullRequest closingIssuesReferences](https://docs.github.com/en/graphql/reference/pulls).

## 23. Interrupted linkage and durable original-parent recovery — #785 (2026-10-30)

The [report](https://github.com/vypdev/copilot/issues/785) concerns worker
termination while the PR temporarily targets the default branch. A later
`synchronize` invocation can replace the body, discard the restoration marker,
and persist that temporary base as `parentBranch`. A JavaScript `finally` cannot
compensate a killed worker. The temporary retarget/observation mechanism remains
supported; its original parent and recovery authority must survive invocations.
This correction uses the upstream report and repository source; no private
consumer read, mutation, branch rewrite, tag or deployment is required.

link-recovery-R01: capture the validated original base before temporary writes.
Read existing V1 pending records and emit a bounded V2 record for new operations,
binding PR/issue, original base, native head repository/ref and an opaque unique
operation ID. The ID distinguishes concurrent operations; it grants no permission.
Keep this host-owned state outside generated prose. Every description mode and
configuration writer must preserve pending state or fail closed before writing;
the transient default base must never become settled parent authority.

link-recovery-R02: run narrowly scoped pending restoration before PR enrichment,
description/review and subsequent configuration persistence on eligible workflow
invocations. A newer head on the same native PR repository/ref may recover
metadata, while stale invocations must not start a new linkage, generate prose,
review or persist stale configuration. Preserve ordinary no-link/self-link and
already-linked behavior. Ready-for-review permits only this pending repair before
its normal review; it still does not repeat ordinary enrichment.

link-recovery-R03: use fresh authenticated PR identity, state, head/ref/repository,
base and exact operation ownership before each write and verify its result.
Interrupted body-record recovery requires a native same-repository head; a fork-authored body cannot establish its own retarget authority. Fresh fork linkage can compensate its locally owned operation, but interrupted foreign-head records remain blocked for maintainer inspection.
Closed/foreign/missing or changing identities, conflicting bases, ambiguous or
malformed records and replacement operations retain state with actionable
failure. Preserve other actors' body changes; cleanup removes only the owned
temporary reference/record, never blindly restores an old whole-body snapshot.
Remove recovery state only after the original base is verified. Failed or
unverified restoration keeps the original parent recoverable. Provider APIs do
not make separate metadata writes transactional; bounded before/after fences and
owned-operation compensation must report uncertainty rather than claim success.

link-recovery-R04: resolve parent configuration from validated pending/original
authority before a mutable PR-base fallback. An admitted ordinary issue's stored
parent is considered only when its exact managed working branch matches this PR
head; promotion/release/hotfix routing does not acquire this inference. This also
blocks adoption of an already-poisoned PR parent when an older runtime removed
the marker. A conflicting managed-parent state
without sufficient recovery evidence blocks body/configuration adoption instead
of guessing a new parent. After the existing actor authorization, explicit description command coordinators
run the same narrowly scoped pending repair before generation. The generator
itself retains its description-only port and receives no base-write capability.
Failed repair withholds generation and retains pending metadata; disabled modes
and read-only commands do not invoke this preparation. A stale PR workflow must not overwrite newer persisted configuration.

```text
pending native snapshot -> validate operation/identity -> restore original base
 -> verify base -> remove only owned temporary state -> verify cleanup
 -> fresh event: ordinary route; stale event: stop ordinary writes
uncertain/conflicting state -> retain record + original-parent authority -> rerun
```

Architecture: a pure bounded pending-state policy owns decoding, validation and
metadata preservation. Application workflows own compensation, event sequencing
and parent projection. Existing credential-bound adapters expose complete native
identity; no provider DTO or token enters the pure policy. Description/configuration
writers retain host metadata independently of model output. Native head ownership
checks remain authoritative; a body marker or event URL cannot authorize another
PR, repository or branch operation. Only PR metadata is repaired; managed Git
refs stay Action-owned.

Bounds: one owned pending operation, a maximum 4 KiB encoded record and the
existing provider body boundary. Reject duplicate/unknown/oversized records.
Use at most twelve PR-detail reads across linkage/recovery in one route, without
polling. Setup may read the distinct admitted ordinary issue configuration once
through its existing port to bind original-parent evidence to the managed head.
Keep at most two relation lookups per route, each capped at the existing two pages of 100 references, and at most one
20-second observation wait for a fresh proven-absent linkage. Recovery must not
repeat that wait merely to restore an already-established relationship. Add no
public option, model call, provider permission or external state backend.

UX: a verified repair uses existing result steps and normal workflow continuation.
A blocked repair retains pending evidence and uses the existing semantic error,
recovery guidance and Job Summary; it must distinguish verified restoration from
retained/unknown base or body. Rerun the normal PR workflow after a transient
failure. It must not require contributors to discover and manually retarget a
recoverable PR. Unknown/conflicting ownership requires inspection rather than
unverified automatic edits. No extra success comment or notification is added.

Compatibility/rollback: V1 pending state remains readable. New V2 records are
written only after native identity checks. Before rolling back to an older
runtime, finish or explicitly reconcile pending V2 operations with the newer
runtime; do not discard their recovery state. No public configuration/schema
migration, consumer override or deployment is part of this change.

Reserve **93 distinct new cases before implementation**, including the thirty-three review/acceptance extensions recorded below:

| Area | Cases | Acceptance |
|---|---:|---|
| Pure record/preservation policy | 30 | V1/V2 round trips, encoded bases, identity/nonce, malformed/unknown/duplicate/bounded records and exact owned-state removal |
| Setup/original-parent projection | 13 | absent/poisoned PR config, admitted parent, valid pending authority, conflicts, unchanged ordinary/unlinked/issue routes |
| Link/recovery/compensation | 19 | interrupted writes, verified/unverified restore, new head, foreign owner/ref, lookup failure, changed body/lease and one real worker-kill recovery |
| Description/configuration writers | 17 | replace/append/preserve/disabled or explicit commands, fresh metadata, model-time head drift and retained state on failure |
| Routing/bindings/completion | 14 | newer synchronize first, original-event retry, review-only preparation, stale persistence fence and native identity binding |
| **Total** | **93** | no double counting with existing compensation or #610 cases |

The owned process-kill case has a **15-second** budget reserved here; it uses
only a disposable fake-provider state file and a child Node process, never a
consumer or GitHub mutation. Other existing timeouts stay unchanged. Pure policy
requires 100% all metrics; changed adapters/orchestration retain at least 95%
lines/statements and 90% branches/functions, plus 100% measured added runtime
lines at the exact develop base. Keep every global/module coverage and quality
floor. Verify targeted local coverage, required commit-hook full tests/build/lint,
global CI/platform coverage and budgets, architecture, types, specs/catalog/docs,
package/web smoke and exact-head complete review without active findings before
merge. All mandatory verification gates remain required.

Update this owner, catalog evidence, PR configuration/description/capability and
recovery documentation together. Acceptance must reproduce a killed worker,
process a newer synchronize before the original retry, and verify final native
base, body, persisted parent and guarded writes together. Rendering-only tests
or a rejected delay promise that still runs `finally` do not establish recovery
from worker termination.

Review follow-up: an HTTP 200 GraphQL `UNAUTHORIZED` error is a nonretryable
`authorization.denied`, consistent with `FORBIDDEN` and the existing deployment
GraphQL error policy. A dedicated regression first reproduces the incorrect
retryable outage and then verifies terminal, sanitized credential guidance.

Local correction evidence for #785: the two regressions failed on the original
implementation (2 failed, 63 passed). The reserved 93 new test cases and existing
boundary suites now pass together: 644 tests across 25 suites. The concurrent
missing-marker negative case first failed while its verified positive control
passed. The five review
extensions first failed on the initial correction (5 failed, 100 passed). The child-process
case confirms that SIGKILL leaves native default-base/pending state, then a newer
synchronize restores the original base, removes only owned bytes, persists the
original parent and blocks the original-head retry. Focused coverage is 100% all
metrics for the pure pending-state policy and linkage/description workflows;
other changed measured modules meet the reserved 95/90 floors. This local receipt
is not consumer-deployment evidence. Exact-head CI/global/platform coverage,
review and merge receipts remain required.

Review/acceptance extension reserved before the follow-up implementation: three
additional linkage cases cover an unindexed pending record before retarget, an
unindexed record still unobservable after its bounded wait, and an obsolete
invocation that may restore the base but must retain unconfirmed linkage state.
A recovered reference may be removed only after both native original-base
restoration and the intended GraphQL relationship are verified. Proven existing
relationships do not wait again. Fresh recovery may finish the existing owned
operation within the same one-wait/read bounds; stale recovery does not restart
its temporary retarget/observation. Lookup failures retain pending evidence.
Two additional conversation cases cover original-parent binding to the remotely
resolved head (absent from comment webhooks), and description rejection when the
fresh native base differs from that canonical parent even after an older runtime
lost the marker. These extend the original sixty cases rather than weakening
coverage, timeouts or any existing assertion.

A verified pending repair on an opened invocation replaces its later ordinary
linkage step; it must not start a second observation window. Relation reads
remain bounded to two lookups per route (two pages of 100 references each).

Second review extension, reserved before its code change: two complementary
concurrent-cleanup cases verify that a missing marker plus restored base cannot
report linkage success when the relationship remains unobserved, and that an
independently completed cleanup with a verified relationship remains successful.
An absent record is not proof of completed linkage. Lost ownership retains the
current body and reports actionable stale state rather than recreating authority
or overwriting concurrent text.

Writer-boundary acceptance extension reserved before its implementation: two
complementary role cases distinguish a normal issue quoting a pending marker
(such as this report) from a PR with ambiguous pending metadata. The shared
configuration writer must not interpret issue prose as PR linkage state. Carry
an ephemeral issue/PR target kind from the existing execution classification,
keep it outside stored configuration, and apply the PR guard to the freshly read
body through an invocation-local renderer. Unknown legacy contexts remain
conservative; explicit issue contexts preserve quoted text. No body can choose
its own target kind, and no new input, scope or shared mutable handler state is
introduced.

The direct credential-bound deployment state writer also identifies its already
known issue target when invoking the shared renderer. Its existing monotonic
successor/preserved-prose case first reproduces the quoted-marker regression,
then verifies the same fence and body preservation with the explicit role.

Four additional issue-adapter failure cases are reserved before adding them:
null, array and primitive stored configuration, plus an incomplete configuration
marker during a first save. They verify that explicit issue classification does
not bypass stored-state validation and that failed rendering performs no write.
These cover the existing error boundaries of the adapter touched by the role
correction, retaining its 95/90 module floors instead of excluding it.

Explicit-command recovery extension, reserved before implementation: five cases
cover both ordinary and native review-comment transports recovering a temporary
target before generation, blocked repair stopping generation/persistence, disabled
description policy without preparation, and automatic-description passthrough
without duplicate preparation. Existing command-routing regressions additionally
verify the injected preparation is invoked only through the already-authorized
description adapter. The coordinator reuses the credential-bound recovery use
case with recoveryOnly=true; it cannot start a new linkage and exposes no user
retarget argument. Frozen recovery context binds the remotely resolved managed
head when the comment payload omits it. Generator ports, provider scopes, native
identity/lease fences and the existing one-wait/read budgets remain unchanged.

A sixth explicit-command case is reserved for an ordinary linked PR comment with
no stored parent and no pending marker. Recovery-only inspection must be a no-op
there, allowing generation from fresh native details; it must not require a
webhook base omitted by the comment transport. A known canonical-parent conflict
still blocks, and no fresh linkage is started by command preparation.

One composition boundary case is additionally reserved to verify that workflow
and local single-action surfaces retain their existing publication-capability
separation while comment recovery is wired. It constructs capabilities against
mocks only and invokes no publication/tag/release operation. This retains the
changed composition module's branch/function floors without excluding it.

The six explicit-command cases reproduce the previous direct-call behavior with
four failures and two passing controls before preparation is enabled. Both real
comment routers then verify preparation ordering and that denied actors invoke
neither preparation nor generation. A defaulted optional dependency preserves
existing constructor arity/introspection for older compositions.

### Native base authority and stored ref validation (review extension)

A persisted PR configuration parent alone cannot override the native event base.
Setup projects a separate invocation-local original-parent fact only after matching
the distinct admitted issue configuration to the resolved managed head. Recovery
and description requests use pending ownership, then that verified fact, then the
native event base. Conversation events without a native base leave it unspecified
so the existing fresh native detail read supplies it. This fact is never persisted
as public configuration. Invalid slash components (empty, dot-prefixed or ending
in `.lock`) are rejected in V1/V2 stored bases and native head refs before mutations.
Reserve six pure invalid-component cases, four setup/projection cases and one
boundary propagation/reset case; existing identity/read/time/coverage limits remain.

Two additional compatibility cases exercise each authorized comment transport
with the optional legacy recovery dependency absent. They verify description
delivery and the existing actor authorization guard, and cover the two partial
added-line branches reported by exact-head Codecov before final acceptance.


## Verified closing intent across description replacement — #803 (2026-10-30)

Observed read-only GeckoCV PR46 history at `cfebacec8cacd0342f4af39eda3ab806c8db2957`
contains an original standalone `Closes #45.` and two bot replacements without
closing text; the same-repository native relationship still contains issue45.
The original adapter derives linkage from current body text, so the replacement
makes its `linkedIssue` fact false. This establishes the integration mismatch;
it does not identify an unobserved internal model stage or prove a later native
approval. The restored text and independently authorized human merge are distinct
observations. Private history/source remains outside this repository.

An owned reproducer executes the actual description workflow and approval adapter
with in-memory providers. At source75dd, original closing intent yields linkedIssue
true; two structured responses with `closesLinkedIssue=false` remove that intent
and both resulting approval reads yield false. These are controlled repository
executions, not consumer or live-provider executions.

### Decision, flow, and visible result

Use one bounded, Markdown-aware explicit closing-reference policy for preservation
and approval evidence. A supported reference occupies a top-level single-line
paragraph and names exactly the validated branch issue, either locally or with
this repository's qualified name. Support the nine documented closing keywords,
ASCII case variants, optional colon and terminal period. Inspect raw paragraph
source, retaining Markdown structure so quoted/indented/fenced code, comments,
inline examples, escaped/entity spellings, contextual mentions, wrong repository
and wrong number do not become closing authority. `Refs` is nonclosing. The
owned temporary linkage reference is excluded before interpretation; malformed
pending state remains fail-closed under the existing recovery contract.

[GitHub's closing-reference contract](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)
also distinguishes native default-branch interpretation. Keep the existing
Action-owned linkage/base-restoration and merged-issue lifecycle unchanged.
Preservation does not claim a new native relationship or closure from text alone.

```text
provider-bound PR identity + current body + exact branch issue
  -> remove only owned pending-link bytes -> explicit closing-reference policy
  -> preserve intent in the part being replaced -> strict structured renderer
  -> re-read identical head/base/body -> publish -> same-policy approval evidence
```

For replace, retain a validated closing reference even when the new structured
response omits it. For append/authorized preserve, retain it when the overwritten
managed section contains it and no surviving outside reference already does.
Render one canonical `Closes #45` within the existing 12,000-character output
budget. Existing prose ownership and machine-configuration retention stay in
force. Newly inferred closing intent still uses the strict `closesLinkedIssue`
field and existing distinct-issue rules; preservation cannot turn staged `Refs`
or arbitrary mentions into a closing reference.

Example: original `Closes #45.` + valid generated summary with a false closing
flag publishes the concise summary, material bullets, verified validation and
`Closes #45`. Replaying keeps the same body and true linkage. A staged `Refs #45`
with a false flag produces no new closing text and no closing approval evidence.
The current strict payload validator still rejects missing/invalid fields even
when an original closing reference exists. Drift or budget failure retains the
current body through existing failure/recovery surfaces; no new prompt is needed.

### Architecture, configuration, and bounded verification

The pure domain policy owns Markdown/source coordinates, reference identity and
replacement-region selection. Reuse installed commonmark0.31.2 and classify it
as a bundled runtime dependency without changing its resolved version. The
application workflow binds that policy to validated same-repository head/branch
identity and preserves stale head/base/body barriers. Presentation retains strict
schema validation and the hard body cap. The approval adapter consumes the same
reference policy while retaining branch roles, repository identity, protected
paths, reviews, producer attestation and coverage gates. No native approval,
extra provider/agent query, permission, public setting, base mutation or automatic
closing decision is added. Source interpretation is bounded by the existing
65,536-character body limit; output stays at12,000. Existing invalid combinations
and English/localized rendering behavior remain authoritative.

The initial **56-case** budget was reserved before implementation. Before writing
the tests, extend it to **62** to include invalid numeric identities, preservation
alongside an owned pending reference a Unicode-confusable keyword control and a separate malformed-payload
control that preservation must not mask, plus a nullable-provider-body control
identified by the pre-push added-branch audit:

| Area | Cases | Required behavior |
|---|---:|---|
| Pure reference/ownership policy | 40 | closing grammar; raw Markdown context; wrong identities; pending ownership; replaced/surviving sections; body bounds |
| Strict presentation | 5 | preserved false flag; single canonical close; invalid missing issue/shape; unchanged output cap |
| Description workflow | 8 | replace/retry and managed modes; nonclosing intent; branch/repository/self guards; unchanged invalid-response/race barriers |
| Actual workflow plus approval adapter | 9 | published body and computed linkage after replay; retained/missing owned native relationship; contextual/wrong/self identity controls |
| **Total** | **62** | independent cases, no double counting |

Require100% of added executable lines fully hit, no partial/missing coverage,
100% branch coverage of the new pure policy and all applicable existing budgets.
Preserve all pre-existing tests and guards. The mandatory full hook, fresh CI,
three-platform acceptance with final deferred cleanup, complete exact-head review
with zero active findings and normal merge protection remain required.

Update AI-description and guarded-approval user documentation, this owner SDD and
catalog evidence together. Acceptance is executable: an omitted generated close
cannot erase validated existing intent across retries; published body and actual
adapter linkage agree; code/comment/Refs/wrong-identity controls never authorize
closure; native relationship mocks remain unchanged; machine configuration,
protected paths, strict schemas, body budgets and stale publication rejection
remain intact. Live consumer mutations or a fabricated successful native approval
are not required evidence. No migration or deployment is part of this bug fix.

## Managed deployment description ownership — #1281 (2026-12-20)

A managed promotion or reconciliation PR carries a `copilot-deployment` marker
that the release workflow needs when the PR merges. The automatic description
step previously treated that PR like an ordinary PR. In `replace` mode it could
remove the marker and leave a published release waiting for reconciliation.

```mermaid
flowchart LR
  R[Read authoritative PR body] --> M{Deployment marker?}
  M -->|absent| G[Normal description policy]
  M -->|valid, automatic| S[Skip; retain reviewed body]
  M -->|valid, command| E[Explain protected body; retain it]
  M -->|malformed or repeated| F[Fail closed; retain body]
```

The provider body, not the event copy, controls this decision after PR identity
checks. A single valid marker blocks both AI description generation and body
mutation. Automatic refresh reports an ordinary skip; an authorized description
command returns a specific `workflow.stale` result. A malformed or repeated
marker returns `workflow.stale` for either trigger so the operator can repair
the identity. Example Job Summary: “A managed deployment PR keeps its reviewed
description and operation marker. Existing body retained.” The existing
base/head/body race check still protects ordinary PRs. This adds no setting,
permission, runner, credential or migration.

The ownership refinement in #1407 below replaces the syntactic-validity-only
branch of this 2026-12-20 baseline. A marker alone no longer establishes a
managed deployment PR.

The **18-case** incremental budget covers eleven pure marker classifications
(one valid, four malformed/duplicate, one absent, and three distinct deployment
marker types that remain outside this PR guard, including coexistence with a
valid managed PR marker, plus null and undefined PR bodies) and seven workflow
cases (two automatic modes, three
explicit modes, two duplicate-marker triggers).
All must avoid a diff, model call and body write for protected bodies. Existing
ordinary `replace`/`append` behavior remains tested. Require the full hook,
build, documentation/specification validators, exact-head CI and coverage, and
Bugbot Review with no active findings. Update the release operator guide and
catalog evidence with the implementation.

Review on `d82d986b8` found that a word boundary also matched the hyphen in
other deployment marker names. The three publication, dashboard and milestone
controls failed before the separator correction and pass afterward. A real
managed PR marker still protects its body when one of those other markers is
also present. The failed Review and the independent provider-unavailable step
remain recorded; the new SHA requires full exact-head checks and Review.

Codecov on `281c31a8c` reported one partial branch on the changed marker-count
line. Its nullish-body path had no hits. The two missing-body controls exercise
that path while preserving the existing absent-marker behavior. Targeted
coverage now records hits on both sides of that branch; the next exact-head
Codecov report must confirm complete patch coverage before merge.

## Incomplete managed PR marker at end of body — #1365 (2026-12-30)

A PR body ending with `<!-- copilot-deployment` has started a managed release
marker, even though its attributes and closing delimiter are missing. Classify
it as **invalid** and return `workflow.stale` for both automatic and authorized
description requests. Retain the authoritative PR body without fetching a diff,
calling a model or writing an update. A complete marker still protects its
identity; two marker openers are invalid; publication, dashboard and milestone
markers remain distinct from the managed PR marker. The existing error code
directs the maintainer to repair the malformed identity before retrying.

```mermaid
flowchart LR
  B[Read current PR body] --> O{Managed PR opener?}
  O -->|No| N[Ordinary description path]
  O -->|Complete once| P[Retain managed body]
  O -->|Incomplete or repeated| E[workflow.stale; retain body]
```

This adds four deterministic controls to the prior 18-case budget: two domain
classifications for an incomplete final opener alone and after a valid marker,
plus one workflow control per automatic and authorized trigger. Require full
hook, specification and documentation validation, exact-head CI and coverage,
and Bugbot Review with no open findings. No new setting, permission, runner or
credential is required.

## Pending-link admission for long PR prose — #1336 (2026-12-28)

A marker-free PR description over 65,536 characters is ordinary prose. It must
not be diagnosed as an oversized pending-link record or block Review setup with
`configuration.invalid`. The pure domain parser checks for the exact pending
prefix before applying the pending-record body bound. A body with that prefix
still fails closed when oversized, malformed or ambiguous; attaching a new
record retains the same combined-body limit. The closing-reference policy keeps
its independent 65,536-character source bound, so oversized prose cannot gain
closing authority through this parser change. No setting, permission, model call,
provider write or migration is introduced.

```text
Read live PR body -> no pending prefix -> ordinary Review setup
                  -> pending prefix -> bounded parse -> recover or block
```

The operator sees a normal Review check for marker-free prose. A genuine
invalid or oversized record retains the existing `configuration.invalid`
diagnostic and asks the maintainer to inspect the link and branch state. The
historical failed run on #1284 remains failed. The incremental **six-control**
budget is: two pure marker-free controls (read and parent), two pure oversized
marker controls (valid and malformed), and two Review setup controls (marker
absent and genuinely oversized). The existing oversized closing-reference
control remains required. Existing
malformed/ambiguous/injected controls and public diagnostic tests remain
required. Verify the full hook, exact-head CI and coverage, and Review before
merge. Update the PR configuration guide and catalog evidence with this change.

## Native deployment marker ownership before description suppression — #1407 (2026-12-31)

The failed exact-head Review of release candidate #1405 found that a copied,
well-formed `copilot-deployment` marker could suppress the normal AI description
of an ordinary PR. Syntax is a claim in a PR author's body. A genuine promotion
or reconciliation PR still needs its reviewed body and marker retained.

```mermaid
flowchart LR
  L[Read PR before issue-link recovery] --> G{Deployment marker?}
  G -->|Present with pending link| BLOCK[workflow.stale; retain base and body]
  G -->|Present without pending link| V[Verify native launcher and PR ownership]
  V -->|Owned| P[Skip link writes; read PR for description]
  V -->|Unverified| X
  G -->|Absent| LNK[Normal PR issue-link recovery]
  LNK --> P
  P --> M{Marker?}
  M -->|Absent| DESC[Normal bounded description flow]
  M -->|Malformed or repeated| X[workflow.stale; retain body]
  M -->|Well formed| I[Read native launcher issue and current operation]
  I -->|Exact operation and PR number| A[Verify native PR author, configured branch and prepared SHA]
  A -->|Automation principal and exact source| R[Retain managed body]
  A -->|Missing or mismatched| X
  I -->|Mismatch or unavailable| X
```

Text equivalent: read the current PR before a PR-to-issue link recovery or
temporary base/body write. A deployment marker with no pending link skips that
writer only after native launcher and PR ownership are verified, then proceeds
to the description ownership check. An unverified marker stops with a specific
recovery reason and retains the native base and body. A deployment marker
coexisting with pending link state stops with a specific recovery reason and
retains the native base and body. Ordinary bodies continue normally;
invalid markers stop; valid-looking markers require an exact native issue,
current deployment operation, recorded PR number and independently verified
native PR source before the body is protected. The launcher body is editable:
a schema-valid operation that names a PR is still only a claim. The current
native PR author MUST match the authenticated automation token user from
execution admission; its head MUST be in the bound repository, and its head/base
branches MUST match the current operation's source/production pair or the
unique reconciliation target's effective sync/source branch and target pair.
For promotion, the native head SHA MUST equal the frozen operation source SHA,
and the native head ref MUST equal the Action-configured release/hotfix branch
tree plus the validated operation version. Missing branch configuration,
prepared SHA, author or token-user evidence fails closed. Neither event creator
nor PR/issue body may replace the
native author. This check also applies when a forged launcher snapshot records
the exact ordinary PR number.
For reconciliation, the native head SHA MUST equal the unique target's recorded
`syncSha` when a separate sync branch exists, or its recorded `sourceSha`
otherwise. A matching branch name with a moved or missing head SHA does not
protect the body, even when the editable launcher snapshot names that PR.
The bound read MUST verify the issue number, repository URL, native issue rather
than PR subject, open state and configuration kind. It validates the native label
inventory as provider data, but release/hotfix label names are optional and
MUST NOT be used as operation authority: installed issue forms and consumer
workflows may have different labels. The
current schema-3 configuration MUST contain a valid version-1 operation. Its
kind MUST match the launcher kind and its operation ID MUST match the marker;
a promotion marker MUST name its recorded
promotion PR, and a reconciliation marker MUST match exactly one recorded
reconciliation PR. A superseded or other PR number does not inherit ownership.

| Observation | Automatic description | Authorized `/copilot description` | Body and next action |
| --- | --- | --- | --- |
| No deployment marker | Normal configured mode | Normal configured mode | Existing identity, diff and race checks apply. |
| Exact native ownership | Skip with managed-PR reason | `workflow.stale` with protected-body reason | Reviewed body and marker stay intact; no action. |
| Copied, stale, malformed or repeated marker | `workflow.stale` with specific mismatch/shape reason | Same | Body retained; inspect launcher state and correct or remove marker, then retry. |
| Matching launcher snapshot but foreign PR author, fork head, wrong recorded branch or prepared SHA | `workflow.stale` with native-source reason | Same | Body retained; inspect PR source and launcher state; no managed skip. |
| Native issue read unavailable | Provider read error with recovery text | Same | Body retained; restore GitHub access and retry. |

Example Job Summary for a copied marker: “Deployment marker does not match the
launcher operation's recorded PR. Existing body retained; correct or remove the
marker, then retry.” For unavailable native evidence: “Current native deployment
issue operation could not be verified. Existing PR body retained; retry the
description task after checking GitHub access.” The success/skip message for a
genuine managed PR remains the #1281 message. These are sanitized operator
messages; neither the issue body nor provider response is copied into them.
The native-source failure says “Deployment PR author, recorded source branch,
or recorded head SHA does not match the authenticated automation and launcher
operation. Existing body retained; inspect the PR source and launcher state.”
The task has no irreversible partial-success state: all marker decisions occur
before diff fetch, model call and description body write. The preceding
PR-to-issue link use case MUST also inspect the native body before its first
temporary base or body write. It skips new linkage only for a deployment marker
whose current native launcher operation and PR author, branch and SHA prove
ownership; copied, malformed or unavailable marker evidence fails closed;
with a coexisting pending-link marker it stops for operator inspection rather
than altering the base or attempting cleanup. An absent marker keeps the
existing linkage and recovery behavior. This applies to opened/synchronized
PR events and authorized description commands, which prepare link recovery
before invoking the description use case. The bound launcher query is shared
with the description workflow; no new setting is needed. If a normal description later sees
head, base or body drift, the existing stale-write guard retains the latest body.
The release 3.20.1 correction has a four-control incremental budget: owned
promotion skip, copied marker without launcher ownership, matching launcher
record with an ordinary PR author, and projection of the authenticated bot
login plus the recorded operation branch and version suffix. Existing malformed/coexisting marker and
pending-link recovery controls continue to run.

The domain owns the pure exact-operation/PR and native-source decisions. The application use case
orders PR identity, marker classification, semantic operation read and the
description path. A narrow, credential-bound query port exposes the validated
state outcome, not provider DTOs. The PR details adapter supplies the immutable
native author in its existing read; the context carries the authenticated token
user already established by execution admission. The repository adapter reads
one native issue snapshot, validates its repository/subject/label inventory and parses the durable state;
composition supplies the port to PR and command entrypoints. Dependency checks
MUST keep provider types out of domain/application code. This adds no setting,
permission, runner, credential, state migration or configurable safety bypass.
The ordinary `replace`, `append`, `preserve` and `disabled` defaults are unchanged;
the fixed identity check applies whenever an enabled mode encounters a marker.
Existing in-flight PRs are read under this rule on their next description task;
the release continuation and close-event ownership checks are unchanged.

The incremental **65-case** minimum is 17 pure ownership/source decisions,
18 native adapter cases (release/hotfix, absent/unrelated, non-text body,
malformed/future state, closed, two current operations without type labels, contradictory kind,
wrong subject/repository/redirect, denied read, omitted native PR author), and eight
application cases (two copied-marker triggers, three invalid-state kinds, one
unavailable read, one forged matching snapshot and one authenticated-principal
context projection), plus six link-boundary cases: valid and malformed markers
before initial linkage, a recovery-only no-op, coexisting deployment and
pending-link markers, and two prepared-description command paths that prove
no earlier body/base write. Eleven additional regressions cover two effective
sync-branch decisions, two native SHA decisions, two configured-prefix rejections,
one configured hotfix acceptance, one sync-branch application acceptance,
one SHA mismatch, one bot-authored ordinary branch with a forged snapshot,
and one branch-configuration projection. Five further regressions reject moved
source and sync reconciliation heads and a missing native head in the pure
policy, then assert the application stops before diff, model and write for both
source and sync head changes. The eight original added pure cases
cover genuine promotion/reconciliation source and foreign or missing native
author, missing token identity, fork head, wrong head and wrong base; they are
included in the 17 pure ownership/source decisions rather than added again.
Retain the five genuine managed PR, four malformed/duplicate
marker and ordinary `replace`/`append` regression cases as preexisting evidence
outside the incremental minimum. The six incremental groups sum to 65;
each case is a distinct `it`/parameterized behavior, with no row counted twice.
Require full changed-line coverage and complete branches of the new pure policy, deterministic
provider fakes, zero diff/model/write assertions on blocked paths, and no live
deployment. Validate architecture, SDD/catalog and docs; run the full hook,
exact-head CI, complete Codecov patch coverage and Bugbot Review with no open
findings before merge. A maintainer checks the Job Summary wording and linked
recovery action; CLI and GitHub use the same result text.

Acceptance: a real promotion and reconciliation PR retain their marker; a
copied or superseded marker never reports a managed skip; missing, malformed,
future or unavailable launcher state retains the PR body with a specific
recoverable reason; malformed/repeated PR markers remain blocked; ordinary PRs
without deployment markers do not incur the new native read; an editable,
schema-valid launcher snapshot naming an ordinary PR cannot suppress its
description without independent native PR provenance; a valid durable
operation remains readable when a consumer's issue labels omit the type.
The link-recovery step must leave a deployment-marked PR's body and base
untouched before description ownership is checked; combined deployment and
pending-link markers block with a specific retained-state reason.
Update `docs/pull-requests/ai-description.mdx`,
`docs/issues/deployment-orchestration.mdx`
and revalidate the `pull-request-lifecycle` catalog evidence in the same change;
its existing paths already include the link use case and both test files. The normal
versioned rollout and rollback apply; no retrospective oracle or threshold is
changed.

## 2027-01-02 amendment: in-flight deployment branch-tree changes (#1420)

An Action-managed promotion PR may remain open while the repository's
release/hotfix tree setting changes. Its authenticated launcher operation
already records the exact source branch, version, prepared head SHA, target
branch and PR number. Native ownership MUST compare those immutable operation
facts with the bot-authored same-repository PR; a later mutable tree setting
MUST NOT revoke ownership of that existing PR or allow its protected body to
be rewritten. The recorded source branch must still have a nonempty prefix
and the operation's exact version suffix. A foreign author, wrong branch,
wrong version, fork, PR number or head SHA still fails closed.

The operator sees a managed-PR skip for the unchanged native PR after a tree
rotation; a mismatched native PR retains the existing body with a specific
recorded-source recovery. The incremental test budget is five controls:
three rotated/missing current-tree settings across release and hotfix, one
recorded-version mismatch, and one description-path no-model/no-write case.
Retain the existing negative author, branch, SHA and marker controls. No
Variable, permission, runner or release state migration changes. Acceptance
requires focused tests, the full hook, specification/documentation validation,
final-SHA CI, coverage and Review; rollout remains gated by the release canary.
