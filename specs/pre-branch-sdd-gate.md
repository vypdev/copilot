# Pre-branch SDD Gate

- Status: Implemented — automated verification complete; live provider UX review pending
- Date: 2026-09-17
- Catalog capability ID: `issue-start-and-sdd-readiness`
- Last verified: 2026-11-04 (ownership intent and authorized unpublished proposal context, #856; bounded structural repair feedback, #833; literal accepted catalog titles, #820; missing trusted-catalog prerequisite, #808; complete no-follow specification discovery, #804; navigable accepted catalog filenames, #782; truthful proposed SDK bootstrap, #777; safe portable catalog publication, #771; nested catalog links, #768; actionable blocked preparation and safe diagnostics, #714)
- Owners: Copilot maintainers
- Scope: clarify, update, validate, and publish the owning SDD before eligible branch-based work
- Related issues/PRs: none; local design work; companion SDD `issue-start-and-branch-readiness.md`
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none in the SDD-only policy; live provider review remains pending

Live dogfooding on 2026-10-10 (#454) exposed a runner checkout hook that required `node` from the service PATH and prevented the already validated SDD commit. SDD publication now uses an empty hooks directory for that single Git invocation; contributor hook configuration is retained. The Action's own SDD and catalog validation remains mandatory before staging and publication. Subsequent review found that a generated update had replaced the owning capability's previous contract with the new feature's scope. Automated updates now preserve the existing owner verbatim and append a proposed change. Publication retries reuse their validated owner without spending another clarification round. These protections bring the minimum budget to 72.


The managed drafting and publication resource limits, optional maintainer
selection, and companion recovery in [issue #763](./sdd-bounded-drafting-and-companion-recovery.md)
supersede the historical document-size limits recorded below. The gate retains
the existing authorization, ownership, readiness, and first-publication checks.

## 1. Executive summary

The [immutable source-context companion](pre-branch-sdd-source-context.md) binds
analysis, drafting and its existing repair to this gate's loaded snapshot SHA.
It preserves the canonical checkout, lifecycle and freshness guards while
providing an independently verified SDK-owned read-only source view.

The [draft minimum diagnostic companion](sdd-draft-response-minimum.md) specifies
safe response-stage/minimum/attempt facts for undersized Markdown, preserving
the existing minimum, shared repair ceiling and publication fences.

The [repository-reference companion](sdd-reference-classification.md) distinguishes
protocol notation from file citations, defines constructive future directories
and adds private-safe reference occurrence diagnostics. Explicit file declarations
and relative Markdown destinations retain strict immutable-inventory checks.


A repository can enable a pre-branch SDD gate for feature issues and other
branch-bearing issues explicitly marked as behavior changes. After an authorized
`in-progress` start, the Action finds the owning SDD, analyzes the issue, and
asks blocking questions in the issue before an agent drafts any document. Once
the answers are recorded, the agent updates or creates the SDD in a temporary
workspace. The Action validates it, creates or reuses the exact linked branch,
publishes the SDD and required generated catalog metadata as the first
branch-specific commit, verifies the remote result, and then adds `branched`.

This first version supports **SDDs only**. The Action does not select, request,
generate, validate, catalog, or gate Product Requirements Documents (PRDs) or
Architecture Decision Records (ADRs). Their possible future value does not
justify adding two more document lifecycles to issue comments and branch
readiness now.

```text
in-progress -> find owning SDD -> ask blocking questions in the issue
            -> draft and validate SDD off-branch
            -> Action-linked branch -> first SDD/catalog commit/push
            -> verify remote commit -> branched -> implementation later
```

Text equivalent: a permitted start leads to SDD ownership and clarification.
Only after the blocking answers are recorded does the agent draft the SDD. The
Action validates it before branch creation and announces readiness after the
first SDD commit is confirmed remotely.

## 2. Problem, former behavior, and evidence

### 2.1 Problem

Before this change, the issue-to-branch flow had no SDD readiness gate. The repository
already requires an SDD as a shared, testable contract for capability changes,
but agents can begin branch work while scope, acceptance, or architecture
questions remain unresolved. Supporting PRDs and ADRs in this first gate would
also require distinct selection, answer, review, status, schema, and recovery
rules in the Action, increasing the issue workflow without a demonstrated need.

### 2.2 Former behavior before this change

1. `specs/README.md` and `specs/_template.md` define the SDD standard.
2. `specs/catalog.json` identifies capability ownership and SDD paths;
   `specs/CATALOG.md` is generated. The validator checks catalog registration
   and paths.
3. The issue route can recommend a plan or answer help on opening or editing an
   issue. `/copilot clarify` is a separate read-only interaction.
4. Ordinary issue comments without `/copilot` or an exact bot mention are
   currently inert; there is no active clarification-session exception.
5. The branch preparation route currently creates a linked branch before SDD
   generation. The issue workflow checks out the workflow source, so the new
   gate must explicitly pin its semantic base and validate that source.
6. The installed workflows exclude bot-authored events; a bot-applied `SDD` or
   `branched` label cannot be the only continuation signal.

### 2.3 Evidence

- Specification standard and validator: `specs/README.md`,
  `specs/_template.md`, `specs/catalog.json`, and
  `scripts/validate-specification-catalog.cjs`.
- Current issue/comment/branch paths: `src/application/usecases/issue_workflow.ts`,
  `src/application/usecases/issue_use_case.ts`,
  `src/application/usecases/steps/issue/prepare_branches_use_case.ts`,
  `.github/workflows/copilot_issue.yml`, and
  `.github/workflows/copilot_issue_comment.yml`.
- Current user guidance: `docs/issues/comment-commands.mdx`,
  `docs/issues/branch-management.mdx`, and
  `docs/development/specifications.mdx`.
- Provider event and token behavior:
  https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
  and https://docs.github.com/en/actions/concepts/security/github_token.
- Unknowns: there is no production evidence for an SDD gate or for PRD/ADR
  demand in this Action. The user chose local design work before dogfooding.

### 2.4 Retrospective classification (as-built baselines only)

Not applicable. This was a prospective change. Section 2.2 records the prior
behavior; the current gate contract is defined here and in the companion SDD.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| Issue author | Describe behavior and answer questions | Issue Form/comments | Issue question/status cards |
| Maintainer | Start and resolve material choices | `in-progress`/comments | Issue, SDD plan, Action run |
| Contributor | Implement a settled contract | Linked branch | SDD commit, branch, later PR |
| Operator | Recover interrupted publication | Rerun/reconcile | Retained branch/commit, status |
| Copilot Action | Enforce the gate and publish facts | Issue/comment events | Labels, comments, Job Summary, branch |

An **SDD** is the repository's integrated product and engineering contract.
The `SDD` label indicates that this issue requires an SDD update; it is not a
claim that drafting is finished. A **question card** is one correlated issue
comment with numbered blocking questions. The **owning SDD** is the catalogued
contract for the affected capability, or a new/companion SDD justified by a
new bounded capability. **SDD readiness** means the required update passed
validation and is confirmed in the exact remote linked branch. Branch
existence alone does not prove it.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. When the gate applies, no SDD draft MUST be generated before every blocking
   product, scope, security, and architecture question has an authorized
   answer or an explicitly accepted resolution.
2. The Action MUST identify one owning SDD path from the catalog, or justify
   and register one new/companion SDD for a new bounded capability.
3. The required SDD change MUST pass structure, catalog, link, and content
   checks before branch creation.
4. The first branch-specific commit MUST contain only the required SDD change
   and generated catalog artifacts; `branched` MUST wait for remote verification.
5. One issue MUST have a bounded, inspectable clarification and publication
   history across edits, retries, cancellation, and partial writes.

### 4.2 Non-goals

- No PRD or ADR selection, generation, templates, catalog extensions, status
  labels, or issue-question branches are part of this version. A separate
  future proposal can define them after the SDD workflow is proven useful.
- The gate does not write implementation code, open a PR as a readiness
  prerequisite, merge, release, or deploy.
- Help issues remain branchless and never enter the SDD gate.

### 4.3 Fixed product/safety invariants

1. An enabled SDD gate requires issue-managed branches at setup and runtime.
2. Only an authorized human can start work or resolve material questions.
   Bot-authored text does not count as a human answer.
3. The drafting agent has no repository write credential. A narrow Action-owned
   writer receives only validated SDD/catalog paths and the exact linked ref.
4. A published first commit is never force-pushed away. A retry checks remote
   facts and reuses the same operation, branch, and commit when present.
5. Requirements and decisions remain traceable to issue comments and SDD
   sections; no answer is invented to pass the gate.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User/operator effect |
|---|---|---|---|
| Start | Branch launcher/type shortcut | `in-progress` then SDD eligibility | One deliberate entry |
| Discovery | Optional plan/clarify | Find owning SDD and gaps | Avoid duplicate contracts |
| Questions | One-off read-only reply | Correlated blocking questions | Clear next actor |
| Draft | Contributor may write after branch | Agent drafts off-branch after answers | No premature branch |
| Publication | General branch work | SDD/catalog first commit | Reviewable contract first |
| Ready | Branch label may launch work | Verified `branched` output | Trustworthy handoff |

```mermaid
flowchart LR
    A[Authorized in-progress] --> B{SDD gate applies?}
    B -->|No| C[Normal branch preparation]
    B -->|Yes| D[Find owning SDD]
    D --> E{Blocking questions?}
    E -->|Yes| F[Ask and record answers]
    E -->|No| G[Draft SDD off-branch]
    F --> G
    G --> H{Validation passes?}
    H -->|No| I[Repair or report block]
    I --> G
    H -->|Yes| J[Create or reuse linked branch]
    J --> K[First SDD/catalog commit and push]
    K --> L[Verify remote result; add branched]
```

Text equivalent: an authorized start either proceeds directly to normal branch
preparation or finds the SDD owner. Blocking questions are answered in the
issue, then the agent drafts and validates the SDD off-branch. The Action
creates the linked branch, publishes its first SDD/catalog commit, verifies it,
and applies `branched`.

## 6. Functional behavior and state model

### 6.1 Eligibility and SDD ownership

- `pre-branch-sdd=true` applies to a branch-bearing feature issue and to any
  other branch-bearing issue whose authorized maintainer applied the fixed
  `contract-change` label. Help never qualifies. The agent can recommend that
  label but cannot apply it as a decision about scope.
- The Action queries the catalog for the affected capability. It updates its
  owning SDD; a genuinely new capability may receive one new SDD, while a
  bounded cross-capability concern may receive a companion. It rejects
  ambiguous ownership before branch creation.
- Even when an existing SDD largely covers the issue, the gate requires a
  meaningful SDD change, such as issue-specific acceptance and traceability.
  It does not create an empty first commit to satisfy the gate.
- The Action adds `SDD` once the gate is required. This derived label survives
  retries and remains until the issue completes or the requirement is
  deliberately reclassified by an authorized maintainer.

#### 6.1.1 Ownership intent and unpublished proposals — #856

This correction preserves the existing gate and semantic ownership
validator. Two reported failures require separate treatment: an explicit update
of a registered companion publication, and a later genuinely new package request.
Both native runs expose `companion-path-registered`, but their rejected payloads
and complete prompts are unavailable. Do not infer an exact rejected owner/path,
a common internal cause or a regression against the current development SDK.

Independent current-SDK execution demonstrates a narrower delivery defect:
answers reach resumed analysis, while the valid preceding proposal is supplied
only when a linked branch already exists. Four new regression cases fail against
that implementation; the original 127 cases in that suite pass. Independent
original-pin controls on both immutable consumer catalogs accept the intended
`update` and `new` tuples and reject registered-path `companion` controls. The
semantic guard is correct and MUST remain unchanged. One rejected contrast is
explicitly authored; it is not represented as a hidden native response.

| Request and catalog facts | Analysis action | Required behavior |
|---|---|---|
| Registered path owned by the selected capability, including a companion document | `update` | Preserve the owner/path and existing publication |
| Existing capability, new unregistered publication path | `companion` | Justify a new document without duplicating ownership |
| Unregistered capability and unregistered publication path | `new` | Provide complete proposed metadata; preserve other owners |
| Conflicting or ambiguous intent/ownership | Valid provisional proposal plus blocking questions | Ask a focused ownership question before drafting/readiness |

**OI-R1:** a document's role as a companion does not mean the requested operation
is companion creation. Honor explicit existing-update and independent-new-package
intent against the selected immutable catalog. Never relabel an invalid response
automatically or weaken `companion-path-registered` to make it pass.

**OI-R2:** after all current questions are answered by authorized actors, deliver
the preceding unpublished proposal and its round alongside cumulative authorized
answers when issue/profile identity and selected source still match. Include the
actual proposed action, capability and path. Label it as unpublished context,
never as a linked branch, existing publication or new execution authority.

**OI-R3:** an unpublished proposal remains negotiable: preserve resolved intent,
but allow an authorized clarification to require another valid route. Ask a
focused question when that change is ambiguous. Once a linked publication owns
the work, the existing same-owner/same-path update lock remains authoritative.

**OI-R4:** stale body/title/profile/base, foreign cards, wrong issue identity,
unauthorized answers and incomplete current answers cannot authorize reuse.
Preserve the existing reset/wait/failure paths, round/answer bounds and source
freshness checks. Do not resurrect an omitted or stale proposal as a default.


**OI-R5:** an existing configured issue working branch is a source/routing fact,
not proof that an SDD publication owns the proposal. When a current question card
has no SDD-linked branch, retain its unpublished proposal even if a working branch
was configured later. A generic working branch MUST NOT be promoted into the
waiting card's SDD-linked branch while questions remain. Preserve ancestry,
linkage, source freshness and authorized-answer checks. Once a validated draft is
ready, retain the existing working branch in its draft record for exact routing
and freshness; do not prepare another branch or accidentally verify the moving
development branch instead. Existing card-linked publication reservations and
verified published-owner constraints keep their prior semantics; no legacy
provenance is guessed and no existing publication is reassigned.

```text
issue + immutable catalog -> initial ownership proposal -> numbered questions
  -> authorized answers + matching unpublished proposal -> renewed analysis
  -> more questions OR validated draft -> existing Action publication fence
linked owning publication -> same-owner/same-path update only
```

Text equivalent: retain valid unpublished planning context across authorized
clarification without claiming publication; published ownership stays locked.
Existing pending, waiting, blocked, retry and published cards remain the user
surface. Example question: “This publication is already registered under the
existing capability. Confirm an update there or identify the new publication.”
Use the effective issue locale and retain existing descriptive source/run links.
A rejected model tuple still produces the current safe ownership diagnostic and
same-issue recovery; it never becomes a draft or branch-ready result.

### 6.2 Happy path

1. An admitted eligible issue receives `in-progress` from an authorized actor.
   The Action snapshots kind, issue revision, profile, semantic base SHA,
   catalog ownership, and existing SDD evidence.
2. An agent analyzes missing product and technical facts. One numbered question
   card asks all known blocking questions, gives suggested answers where
   useful, and names each human decision owner. No SDD draft exists yet.
3. Authorized human comments answer the numbered questions. If there are no
   blockers, the Action proceeds without asking for a redundant confirmation.
4. The agent drafts the owning/new SDD in a temporary workspace pinned to the
   semantic base, using `specs/_template.md` and `specs/README.md`; a new SDD
   updates catalog metadata and regenerated catalog output.
5. The Action validates structure, content, catalog registration, links,
   numeric test budget, and the allowlisted path diff. It rereads issue,
   answers, profile, and base SHA. Material drift restarts analysis before any
   branch mutation.
6. The existing managed-branch capability creates or reuses the exact linked
   ref. The writer stages only the SDD and required generated catalog files,
   creates the first branch-specific commit, and pushes without force.
7. The Action verifies the remote SHA and changed-path list, updates the issue
   status with SDD/commit/branch links, and adds `branched`. Implementation may
   then begin in that branch; any PR follows the normal later lifecycle.

### 6.3 Alternatives, changes, and cancellation

- With `pre-branch-sdd=false`, the Action skips this gate and follows the
  companion branch-readiness contract. Non-feature issues without
  `contract-change` also skip the gate.
- A relevant authorized human comment can answer active numbered questions
  without a `/copilot` command. Unrelated or bot-authored comments remain inert.
  The Action continues within the current run when no answer is needed; it
  never relies on its own `SDD` label event to continue.
- Material issue or answer edits before the first push invalidate the draft
  digest and trigger bounded re-analysis. Unrelated comments do not. After
  publication, a material change enters revision-pending: the Action removes
  `branched`, retains the first commit, validates an SDD revision on the same
  branch, and restores `branched` after remote verification.
- Removing `in-progress` before branch creation cancels generation but retains
  questions and answers. After branch or commit creation, cancellation stops
  new work and reports retained artifacts; it never deletes or rewrites them.
- An existing linked branch with unrelated commits cannot claim an SDD/catalog
  first commit. The Action blocks, identifies the retained branch, and requires
  a deliberate maintainer resolution instead of rewriting history.

### 6.4 State machine

| State | Entered when | Visible meaning | Next | Owner/recovery |
|---|---|---|---|---|
| not-required | Gate disabled/ineligible | Normal branch path | branch preparation | Action |
| analyzing | Eligible start accepted | SDD owner and gaps being assessed | awaiting-answer, drafting, blocked | Agent |
| awaiting-answer | Numbered blocker posted | Named person must answer | analyzing, canceled | Issue author/maintainer |
| drafting | Answers complete | SDD generated off-branch | validating, blocked | Agent |
| validating | Draft exists | Structure and freshness checks | publishing, drafting, blocked | Action |
| publishing | Valid draft and exact linked ref | First commit in progress | published, partial | Action |
| partial | Branch/commit exists; later step failed | Retained state and retry | publishing, blocked | Operator |
| published | Remote SDD commit verified | Branch can become ready | revision-pending, implemented | Contributor |
| revision-pending | Material post-publication change | Branch retained; `branched` absent | published, blocked | Maintainer/agent |
| blocked | Invalid source/config/permission | No unsafe progress | prior safe state | Named actor |
| canceled | Start removed before branch | No generation | analyzing on new start | Maintainer |

## 7. User-facing configuration

| Input | Type | Recommended default | Allowed values/range | Scope/persistence |
|---|---|---|---|---|
| `pre-branch-sdd` | boolean | `false` until the team opts in | `true`, `false` | Repository setup and Action input; snapshot at accepted start |
| `issue-managed-branches` | boolean | `true` for branch-bearing work | `true`, `false` | Companion SDD; must be true when SDD gate enabled |
| `contract-change` | fixed label | Absent unless maintainer confirms behavior impact | present/absent | Live issue classification at start |
| `SDD` | fixed label | Added when required | derived present/absent | Issue presentation, not an input |

Recommended opt-in:

```yaml
issue-managed-branches: true
pre-branch-sdd: true
```

Meaningful alternative for repositories that are not ready for the gate:

```yaml
issue-managed-branches: true
pre-branch-sdd: false
```

Setup and runtime MUST reject `pre-branch-sdd=true` with managed branches
disabled. An absent setting resolves to `false`; unknown or malformed values
fail validation. The fixed feature/`contract-change` eligibility rule has no
configurable scope or per-document mode. In-flight operations snapshot the
validated setting and base; later setup changes apply only to new starts.
Answer completeness, path allowlist, exact ref, first-commit contents,
validation, and no-force-push rules are not configurable. No legacy
documentation-gate setting exists to migrate.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain/pure policy | Eligibility, owner choice rules, answer completeness, freshness, states | GitHub/agent SDKs |
| Application use cases | Analyze, ask/consume answers, draft, validate, publish, reconcile | Provider DTOs/process code |
| Semantic ports | Catalog query, issue comments, scratch workspace, validator, linked branch, commit/push | Octokit or Git CLI shapes |
| Adapters | GitHub comments/branch, agent draft, Git workspace, validator invocation | Product eligibility policy |
| Composition | Credentials, model, port wiring, scoped writer | Human decisions |
| Entrypoints | Issue/comment events and admitted operation | Duplicate SDD policy |
| Presentation | Question/status view models and renderers | Repository mutation |

```mermaid
flowchart LR
    E[Issue/comment entrypoint] --> A[SDD gate use case]
    A --> P[Pure eligibility and freshness policy]
    A --> Q[Question/answer port]
    A --> W[Isolated SDD draft port]
    A --> V[Validation port]
    A --> B[Existing linked branch port]
    A --> C[Narrow SDD commit port]
    A --> U[Issue presentation]
    G[GitHub/Git/agent adapters] --> Q
    G --> W
    G --> V
    G --> B
    G --> C
```

Text equivalent: an admitted event invokes the gate use case. Pure policies
decide eligibility, answer completeness, ownership, and freshness. The use
case coordinates comments, isolated drafting, validation, linked branch, and
commit ports. Adapters implement external operations; presentation reports
the outcome independently of mutation.

### 8.2 Contracts, state, and trust boundaries

- `SddGateSnapshot`: repository/issue ID, admitted kind, actor, issue/answer
  digest, effective profile, catalog owner, semantic base ref/SHA, question IDs,
  operation ID, and completed publication effects.
- `SddPlan`: one owner action (`update | companion | new`), reason, planned
  repository path, blocking question IDs, and source links. No arbitrary
  executable command or branch name appears in the plan.
- `SddGateOutcome`: `skipped | needs-input | draft-invalid | ready-to-publish |
  partial | published | stale | blocked`, exact SDD path, branch/ref/SHA,
  retained effects, and recovery action.
- One durable state record owns the operation. Labels are projections,
  comments are human evidence, the remote SDD commit is document evidence,
  and the exact linked branch is branch authority.
- Repository/issue concurrency serializes publication. Replays compare the
  operation ID, source digest, exact ref, and remote SHA. Bot-generated events
  are never the sole continuation mechanism.
- A comment is accepted as an answer only during active questioning, from the
  issue author or authorized maintainer, after the current card, and mapped to
  a numbered question. Outside that state, ordinary comments stay inert.
- Provider failures map to `unavailable`, `stale`, `invalid`, `unauthorized`, or
  `partial`, without raw exception text in public comments.

### 8.3 Executable architecture constraints

- Pure gate policies cannot import agent, provider, process, or UI code;
  dependency checks enforce this.
- The draft step has no write credential. The commit port accepts a typed
  allowlist of SDD/catalog paths and an exact Action-owned linked ref.
- Catalog validation retains its existing SDD schema. No PRD/ADR file type,
  metadata field, or status parser is introduced for this feature.
- The first-commit path-diff guard rejects source, workflow, secrets,
  executable scripts, or any unselected file.
- Contract tests parse issue forms, setup profile, Action input, question IDs,
  status markers, catalog output, and staged paths structurally.

### 8.1 Ownership-context correction boundaries — #856

One pure application policy renders the fixed route definitions and distinguishes
unpublished clarification context from the existing linked-owner constraint. The
use case selects context only after its current source/identity/answer checks;
the model still proposes and the existing pure domain parser decides semantic
validity. Treat proposal reasons, questions, issue text and answers as untrusted
data. Add no repository-specific route, parser coercion, model retry, source
executor, semantic port or publication authority.

No public configuration, schema fields, durable state or migration is added.
Reuse the existing recorded plan/round and cumulative answer provenance. Keep
all current body/catalog/answer/prompt/response limits, three-round/eight-question
ceilings, source snapshot preparation and no-partial-publication controls.
A bounded catalog prefix cannot establish absence: use the admitted immutable
source for missing facts or ask; never invent ownership from a truncated view.

## 9. UI/UX and content contract

### 9.1 Information hierarchy

The issue presents one current status and one primary human action. It says
what is complete, whether a branch exists, what happens next, and where to
inspect the questions, SDD, Action run, and commit. A single status card is
updated in place; a single question card changes only when the blocking set
changes. A run with no blocking question does not request confirmation merely
to advance.

### 9.2 Representative issue views

Illustrative issue `#501` and URLs below are examples, not existing resources.

Pending analysis:

```markdown
<!-- copilot-sdd-gate:v1 issue=501 -->
## SDD before the branch
> **Current status:** Checking the issue and existing SDDs.
> **Completed:** Work was started; no branch has been created.
> **Next:** Copilot will find the owning SDD and any blocking questions.
> **Action required:** None yet.
[Issue #501](https://github.com/vypdev/copilot/issues/501)
```

Action required:

```markdown
## SDD before the branch
> **Current status:** Waiting for two answers.
> **Completed:** The owning SDD was found; no branch exists yet.
> **Next:** Copilot will draft the SDD after the answers are recorded.
> **Action required:** Issue author, reply with `Q1` and `Q2`.
1. **Q1 — Product:** Which issue kinds may work without a managed branch? Suggested: help only.
2. **Q2 — Architecture:** Who owns the branch-ready fact? Suggested: the Action, verified from the linked ref.
[Owning SDD](https://github.com/vypdev/copilot/tree/develop/specs)
```

Blocked before mutation:

```markdown
## SDD before the branch
> **Current status:** SDD validation blocked publication.
> **Completed:** Answers were recorded; a draft exists only in the temporary workspace.
> **Impact:** No branch or commit was created.
> **Action required:** Maintainer, resolve the duplicate SDD owner reported in the Action run.
[Action run](https://github.com/vypdev/copilot/actions)
```

Partial after branch creation:

```markdown
## SDD before the branch
> **Current status:** The SDD push needs recovery.
> **Completed:** Linked branch `feature/501-work-start` exists; SDD validation passed.
> **Impact:** The SDD commit is not confirmed remotely; implementation remains paused and `branched` is absent.
> **Action required:** Retry publication on the same branch after inspecting its remote head.
[Linked branch](https://github.com/vypdev/copilot/tree/feature/501-work-start) · [Action run](https://github.com/vypdev/copilot/actions)
```

Complete readiness:

```markdown
## SDD before the branch
> **Current status:** SDD published; branch ready for implementation.
> **Completed:** The SDD update is the first branch commit and passed validation.
> **Next:** Continue work on the linked branch; open a PR through the normal workflow.
> **Action required:** No clarification remains.
[SDD commit](https://github.com/vypdev/copilot/commits/feature/501-work-start) · [Linked branch](https://github.com/vypdev/copilot/tree/feature/501-work-start)
```

### 9.3 Issue, comment, and PR behavior

- Durable hidden markers identify one status and one question card per issue.
  A retry updates/reuses them; unchanged replays are silent. At most one new
  clarification notification appears per changed blocking-question set.
- `SDD` remains a requirement indicator. Waiting labels identify whether the
  author or maintainer must act. `branched` is applied only after remote
  verification under the companion SDD.
- The issue links the SDD path and exact first commit. When a contributor later
  opens a PR through the existing flow, its description can link that commit;
  PR creation is not part of this gate or a readiness dependency.
- The Action never asks for a PRD/ADR choice in this workflow.

### 9.4 Accessibility and localization

Use the effective issue locale and the existing complete English fallback.
Question IDs, statuses, and links carry meaning without emoji or color. Cards
use semantic headings, short paragraphs, ordered questions, and narrow/mobile
friendly lists. Sanitize untrusted Markdown, mentions, commands, HTML markers,
URLs, and model output. Every diagram has the adjacent text equivalent;
screen-reader order follows status, completed facts, next action, impact,
links, and technical detail.

## 10. Failure, recovery, and cleanup

| Failure/partial state | User impact | Retained facts | Retry | Action | Cleanup |
|---|---|---|---|---|---|
| Missing/contradictory answers | Draft waits | Questions and prior answers | On relevant human comment | Answer named IDs | No branch |
| Agent invalid output | No publish | Operation/draft diagnostics | Bounded regeneration | Inspect repeated failure | Delete scratch only |
| Catalog/template validation fails | No branch | Draft and validation codes | After repair | Fix ownership/content | Delete scratch only |
| Base or issue changed during draft | Draft stale | Answers and source digest | Re-analyze | Review new question if needed | Discard stale draft |
| Branch created; SDD commit fails | Implementation blocked | Exact branch/base | Same-ref retry | Inspect remote head | Preserve branch |
| Commit pushed; label/status fails | SDD exists remotely | SHA, branch, path | Reconcile | Rerun presentation | Preserve commit |
| Branch already has unrelated commits | Cannot claim first SDD commit | Exact remote head | After human resolution | Inspect branch | No force/delete |
| Cancellation after branch | No further work | Branch and commit | Explicit resume | Decide next step | No force/delete |

Every public error says impact, cause, next action, and retained state in that
order. A pushed SDD commit is not represented as failed because a later label
or status update failed. A retry reads the exact remote SHA before writing.

## 11. Security, permissions, and privacy

1. Start and material answers require the existing actor authorization policy;
   issue creation or an arbitrary comment is not permission to write files.
2. Issue text and comments are untrusted. They cannot override instructions,
   select arbitrary paths, invoke shell commands, choose credentials, or mark
   an unanswered question resolved.
3. The drafting agent receives no repository write token. The writer receives
   only an allowlisted manifest, exact linked branch, expected SHA, and
   short-lived credential. Never expose credentials or private issue content
   in SDDs, logs, or comments.
4. Validate paths against symlinks, traversal, case collisions, generated
   outputs, and sensitive-file exclusions before staging. No force push or
   unrelated branch cleanup is permitted.
5. Cross-repository, stale, forged marker, bot-authored answer, and webhook
   replay attempts fail closed with bounded public detail.
6. On Windows, creation of a new SDD in the detached worktree MUST use an
   atomic no-replace operation after writing a private sibling temporary file.
   A competing file that appears after the initial absence check MUST remain
   unchanged; the writer fails, removes its temporary file, and publishes no
   branch commit. Existing SDD and generated catalog replacements retain their
   separate regular-file checks. This closes the race found by [Bugbot on PR
   #403](https://github.com/vypdev/copilot/pull/403).

A failed first publication persists the exact linked branch and original base in the bot-owned awaiting-answer record without claiming a published commit. Replay may reuse an empty retained branch only when its head belongs to the parent history; implementation commits before the first SDD block recovery. Advancing develop does not rebase, recreate, or force-push that branch. A pushed first SDD is recovered only through the existing author, subject, catalog, path, parent and remote ancestry verification. Action-owned hidden configuration is excluded from human issue freshness. Published records still require the exact verified first commit.

An unchanged awaiting-publication record with no pending questions reuses its
validated owner and answers, drafts again, and repeats validation and freshness
checks. It does not reenter analysis or increment the clarification round.
Automated `update` drafts are proposed appendices, not replacements: trusted
composition retains the complete original Markdown, shifts only prose heading
levels in the appendix, and preserves fenced examples. An appendix has a fixed
18,000-character limit; the combined document retains the 70,000-character
limit. Overflow fails before publication without truncation. Contributors review
and integrate proposals explicitly; new distinct concerns may use a catalogued
companion before branch creation. Existing requirements and test budgets cannot
be silently erased by model output.

## 12. Observability and operational UX

The issue status reports gate stage, SDD path/owner, answer owners, branch
existence, first commit SHA, and any retained partial state. The Job Summary
records operation ID, source/profile/base digests, validated paths, exact
branch/SHA, and semantic error code. Metrics count time waiting for answers,
agent validation failures, retries, and first-commit success without storing
private answer text. Rate-limit errors remain pending/retryable rather than a
false negative decision. One status and one active question card bound timeline
noise.

## 13. Compatibility, migration, rollout, and rollback

This is a new opt-in gate. An absent `pre-branch-sdd` setting means `false`.
There is no legacy SDD-gate schema to preserve. The companion SDD removes old
branch launcher settings in the same future release, as requested by the
user. Setup generates the new input, label, form, and guidance artifacts;
doctor detects drift. Existing branches are not retrofitted with a fictional
first SDD commit. Enabling the gate affects only starts accepted afterward.

Rollout begins with synthetic fixtures and local workflow tests, then a
controlled issue UX check during implementation acceptance. This local SDD
task performs no dogfooding. Rollback disables new starts without erasing
previous SDD commits or branches; partial operations keep explicit recovery
instructions. PRD/ADR support would require a separate future design and is
not a hidden compatibility path in this version.

## 14. Testing strategy and numeric budget

Draft prompts carry the selected validated catalog entry at the immutable base,
including existing specification, code, test and documentation locations, and a
bounded canonical HTTPS issue URL without credentials, query or fragment. Missing
authority is explicit; placeholder repository links and self-owned new companions
are not supported evidence. Authorized retained answers resolve their decisions
across rounds. These inputs remain data and grant no model or workspace authority.

The following **259 distinct cases** are a floor derived from eligibility,
clarification, source freshness, publication races, partial writes, and SDD
ownership/validation.

| Area | Minimum cases | Behaviors and risks |
|---|---:|---|
| Pure selection/configuration/catalog planning | 10 | Boolean mode, feature/label eligibility, owner |
| State, answers, idempotency, cancellation, races | 12 | Q IDs, replay, edits, parallel runs |
| Application use cases | 11 | Analyze through publish and revise; immutable owner evidence and canonical/foreign/credential-bearing issue URL cases |
| Provider/agent/Git adapters | 8 | Comment, scratch workspace, exact ref, errors |
| Workflow/setup/SDD schema | 8 | Forms, profile, template, catalog |
| UX/localization/accessibility/sanitization | 6 | Five states, links, notification budget |
| Integration/security/recovery | 8 | First commit, partial effects, abuse |
| Pending-branch recovery | 6 | Retained base, intervening commits, managed metadata, pending card, replay, post-push recovery |
| Automation hook isolation | 1 | Validated SDD publication ignores failing checkout hooks; configuration preserved |
| Owner preservation and publication replay | 5 | Original contract and fenced examples, appendix bound, combined bound, real Git publication of narrower output, retry after the third clarification round |
| Canonical owner line endings | 1 | CRLF scratch checkout preserves the exact committed owner prefix and verified publication |
| Native branch-to-PR linkage transition | 7 | Exact live same-repository head; closed, fork, wrong branch, stale SHA, deleted ref and invalid SHA rejected |
| Bounded draft generation and recovery | 12 | Three action-specific schema boundaries, one safe regeneration, one exhausted size repair, three malformed outputs, one provider failure, two validation/freshness integration routes and one closed localized recovery presentation |
| Answer history and state encoding | 14 | Four cumulative/current-authorization/base-reset routes, one legacy/new provenance roundtrip with visible round, six invalid-provenance cases, count/encoded-size bounds and comment-terminator isolation |
| Draft format and final clarification recovery | 11 | Two typed content repair reasons, exhausted format, unexpected writer failure, both mixed size/format orders, final round completion, fourth question rejection, full writer/freshness revalidation, missing prepared value and localized closed recovery |
| Native schema length rejection recovery | 9 | Actual findings adapter rejection/repair, exhausted schema repair, foreign path/bound and forged diagnostic rejection, short response rejection, mixed writer/schema failures and typed validator metadata |
| Canonical numeric table budgets | 20 | Three valid table/owner routes, twelve invalid or misplaced table cases, unsafe integer rejection, positive/zero prose compatibility, immutable owner failure identity, actual findings acceptance and real scratch-worktree owner preservation |
| Compact generation targets | 2 | Update and companion target size, unchanged hard schema bounds, original resolved requirements and shared two-attempt ceiling |
| Blocked preparation and safe diagnostics (#714) | 25 | Fourteen cause/recovery, publication/idempotency, privacy/ownership and retention cases, seven publication-freshness cases and four existing-question recovery/race cases; locale and diagnostic boundary matrices are additional |
| Ownership intent and proposal delivery (#856) | 28 | Six route/continuation delivery, eight freshness/authority, four published/clarified transition, four original-catalog guard and six prompt/safety/compatibility cases |
| Ownership qualification assessment (#856 review) | 29 | Unrelated date/path questions, absent/malformed/blank assessments, exact trial/response/case/question binding, negative verdict and explicit conflict assessment |
| Qualification response failure handling (#856 review) | 11 | Actual probe assessor: absent/null/primitive/malformed responses, explicit tuple object/string controls, pending and explicitly assessed ownership questions |
| Generic working branch versus SDD publication (#856 review) | 15 | Three late/initial/third-round/reroute route families plus stale source, published-owner precedence and validated-draft source/routing |
| **Total** | **259** | No case counted twice |

The #856 correction reserves **83 new distinct deterministic cases**: 28 original route/
continuation cases, 29 qualification-assessment cases, 11 actual probe
response-handling cases and 15 working-branch/publication cases. The older rows sum to
176; this amendment reconciles the previously stale prose/total and adds 83
without counting existing assertions or model repetitions as new cases.
The floor is a requirement, not a claim that every historical case was rerun by
the optional qualification probe.


The subsequent working-branch review expands a separate prospectively frozen
cohort to fifteen SDK scenarios: the unchanged original twelve plus three
continuations where a generic issue branch becomes configured after the first
question card. Declare three complete baseline and three complete fixed trials
before changing production. Require 15/15 correct, focused ownership questions
for ambiguity/conflict, and zero invalid plans in every trial and cohort. The
original descriptor, all earlier trials and floors remain immutable. The owned
fictional Git fixture receives a same-commit local branch alias only; its file
tree and selected immutable SHA remain unchanged. Capture actual SDK requests,
retain every prediction, and use explicit agent assessments for the two question
scenarios in each trial. Additional request-equivalence captures cover branches
present from initial clarification without claiming a historical provider replay.

The completed supplement retains baseline scores 14/15 in each trial, first
working-fix scores 14/15,15/15,15/15 and global-example revision scores 15/15,15/15,
13/15. Those cohorts fail the unchanged per-trial floor. Contextual explanations
of the actual recorded update/companion/new operation then pass 15/15 in all three
trials, zero invalid plans. All ownership-question verdicts use explicit agent
assessments. Initial-branch and late-branch captures have equal serialized
application requests after correction; full provider stdin is not claimed equal.
All 15 non-prompt fields and issue/answer/catalog/standard prompt tails remain
unchanged across guidance revisions. The new semantics describe prior data only,
never execution authority; current authorized changes retain precedence.

The fifteen new deterministic cases reproduce 13 failures before the correction
and preserve two successful publication/routing controls. All 170 cases in that
route/source suite pass after correction. One older replay test is reconciled to
check actual source/link/idempotence without falsely treating a generic branch as
SDD publication; explicit first-publication failure/recovery tests retain their
previous semantics. Complete evidence and the exact campaign-specific audit
coordinator are registered under `quality/sdd/evidence/issue-856-working-branch*`.
The full stable-catalog run passes 902 suites/17,704 tests with 35 pre-existing
skips and 267 extension tests. All 31 changed coverable runtime lines are hit
without partials locally; new-head review, technical checks and official Codecov
remain required before merge. A prior catalog-equivalence failure came from
updating evidence metadata during the run; the complete rerun held all 19 inputs
byte-stable and passed without changing the validator or test.

Before production changes, freeze twelve authored classification scenarios and
exactly three baseline trials plus three trials for each distinct candidate.
Capture actual use-case analysis requests and execute them through the real
findings port in a matching immutable, owned Git fixture. Keep reference verdicts
outside input. Codex/gpt-6-luna/medium stays fixed. Require every resolved tuple
to match, every ambiguous/conflicting request to ask ownership clarification,
and zero schema/semantic-invalid plans in each trial and the complete cohort.
Retain all outputs/aborts; do not replace failures, tune references or lower
floors after measuring. Product questions unrelated to resolved ownership may
remain; classification success is not draft/publication or whole consumer
acceptance. No hidden historical prompt replay or population guarantee follows.


Initial #856 qualification on 2026-11-04 at `19396c58`: all 28 route cases and the
127 existing cases in that suite pass; the full run passes 900 suites/17,649
tests with 35 pre-existing skips. The 267 extension tests retain 100% coverage.
All 14 modified coverable runtime lines are covered without partials locally;
remote Codecov and current-head native review/CI remain required for merge.

| Measured runtime | Correct per twelve-case trial | Invalid plans per trial | Cohort acceptance |
|---|---|---|---|
| Unchanged baseline | 6, 6, 7 | 4, 3, 2 | Failed |
| First context/guidance candidate | 12, 11, 12 | 0, 1, 0 | Failed; retained |
| Revised action/owner/path consistency guidance | 12, 12, 12 | 0, 0, 0 | Passed all 36 |

The first candidate's rejected route used `update` for a new, unregistered
publication despite its reason requesting a companion. A general pre-response
consistency check addresses that contradiction without coercing parser output.
The revised cohort was declared before that runtime change; fixtures, reference
verdicts, model/effort and acceptance floors stayed fixed. Complete compact
observations, source identities, limits and hashes for every raw prediction are
in `quality/sdd/evidence/issue-856.json`; optional reproduction is documented in
`quality/sdd/README.md`. This does not prove the unknown historical payload or
consumer publication now succeeds. The original selected consumer catalogs and
four original-parser controls are separate from the fictional model fixture.


PR #885 review found that the original question scorer checked broad words rather
than the declared focused-ownership criterion. Those legacy scores remain
immutable historical observations and are not sufficient acceptance evidence.
The correction requires an explicit semantic assessment bound to the exact trial,
case, whole response digest, question ID/text and expected decision. Missing or
invalid assessment blocks acceptance; conflict cases additionally require an
explicit conflict assessment. A date or unrelated path cannot pass automatically.
This assessment is offline agent evidence, not human review or native approval;
the Action question schema and public runtime contract do not change.

All eighteen actual ownership questions were read against the unchanged criterion,
including the conflicting registered/requested owner and path. All nine retained
trials were re-scored without new model queries or changed raw responses; counts
in the table remain unchanged. An acceptable question never rescues an invalid
plan. Exact questions, assessor rationales and original file identities are in
`quality/sdd/evidence/issue-856-ownership-assessments.json`. The new scorer's 29
regressions pass with 100% lines/statements/branches/functions; post-finding full qualification passes 901 suites/17,678 tests with 35
pre-existing skips plus 267 extension tests. All 27 modified coverable lines
are covered without partials locally. New-head remote controls and official
Codecov remain required before merge.


A subsequent low-severity review identified an absent provider response reaching
question access and response hashing after parsing had failed. The actual probe
assessor now records invalid plans before attempting either operation. Its module
can be imported for regression tests without executing a campaign. Eleven tests
exercise undefined, null, primitive, malformed and array responses plus valid
object/string tuples and the explicit semantic assessment path. A replay of all
nine retained trials preserves every earlier metric and raw file without new
model calls. No missing response occurred in those historical trials; this is
separate failure-handling evidence. Full validation of this correction passes 902 suites/17,689 tests with 35
pre-existing skips and 267 extension tests. All 27 modified coverable runtime
lines remain covered without partials locally. New-head native controls and
official Codecov remain required.

The Windows adapter fixture MUST inject a destination creation immediately
before the no-replace operation, assert that the operation fails with the
competing bytes intact, and verify scratch cleanup. The normal new-SDD publish
fixture MUST still pass on Windows. This fixture uses a local bare Git remote
and no repository credentials.

Global Jest thresholds and existing specialized budgets remain mandatory.
New pure eligibility/freshness policy SHOULD reach at least 95% branch
coverage; changed issue/context paths SHOULD meet 95% lines/statements and
90% branches/functions in a dedicated gate. Use deterministic fake IDs,
clocks, events, agents, branch heads, and scratch workspaces; no sleeps or live
services in automated tests. Table-driven cases cover every issue kind,
answer role, and first-commit path. Parse YAML, catalog, question markers,
and staged-path manifests structurally. UI goldens require semantic assertions
besides snapshots. Human evidence later checks issue readability on desktop
and mobile, light/dark, screen-reader order, and controlled partial recovery.

## 15. Documentation and discoverability

| Audience | Artifact/page | Required content | Validation/navigation |
|---|---|---|---|
| Issue author | `docs/issues/index.mdx`, new SDD-gate guide | When questions arrive and how to answer | Route/link tests |
| Setup owner | `docs/issues/configuration.mdx`, setup guide | Boolean opt-in, branch prerequisite, examples | Setup/doctor fixtures |
| Contributor | `docs/development/specifications.mdx` | SDD owner and first commit | Catalog/link tests |
| Operator | `docs/issues/workflow-setup.mdx`, recovery guide | Partial branch/commit replay | Decision tree/golden output |
| Repository agent | Generated profile/guide | Exact Action branch, SDD gate, permitted writes | Generator contract |

Documentation navigation presents the normal path first, then configuration,
failures, recovery, and architecture. Examples match generated fixtures. A new
SDD must be registered in the existing catalog and pass existing link checks;
this feature introduces no PRD/ADR documentation or catalog schema.

## 16. Acceptance scenarios

1. With `pre-branch-sdd=false`, an authorized start reaches branch readiness
   without an SDD gate.
2. With the gate enabled, a feature selects its existing owning SDD or creates
   a justified new one; a routine chore without `contract-change` skips it.
3. A bugfix marked `contract-change` requires an SDD. Help never does.
4. The Action adds `SDD` when the gate is required and does not request a PRD
   or ADR decision, file, label, or catalog entry.
5. An unanswered blocking question creates no SDD draft or branch. A relevant
   authorized human comment answers a numbered question and resumes work;
   unrelated or bot-authored comments have no effect.
6. A fully answered issue generates a meaningful owner-linked SDD change. A
   duplicate owner, missing file, unsafe path, or missing numeric test budget
   blocks before branch creation.
7. A material issue edit or base SHA change before publication invalidates the
   draft; unchanged webhook replay is silent.
8. The Action-created branch's first new commit changes only the selected SDD
   and generated catalog artifacts and is verified remotely before `branched`.
9. Branch creation followed by commit failure retains the exact branch and
   reports same-ref retry; push success followed by label/status failure
   retains the SHA and reconciles without another commit.
10. A material post-publication change retains the first commit, removes
    `branched`, and restores it only after the revised SDD is verified on the
    same branch. An unrelated edit leaves readiness intact.
11. A malicious issue/comment cannot redirect repository, branch, path,
    credential, shell, or answer status.
12. Pending, awaiting-answer, blocked, partial, and published content is
    localized, accessible, sanitized, linked, and bounded on replay.
13. Setup rejects an enabled SDD gate without issue-managed branches and
    rejects invalid values; installed forms, profile, guide, and Action input
    agree on the same boolean setting.
14. Implementation updates current-behavior SDDs, tests, user docs,
    catalog evidence, and generated outputs together.

## 17. Requirements traceability

| Requirement | Policy/use case/adapter/presentation | Test/evidence | Documentation |
|---|---|---|---|
| 4.1.1 answers before draft | Answer-completeness policy/issue continuation | Q/replay tests | SDD-gate guide |
| 4.1.2 owner selection | Catalog query/selection policy | Ownership/duplicate tests | Specifications guide |
| 4.1.3 validation | Validator and freshness policy | Schema/catalog/stale tests | Contributor guide |
| 4.1.4 first commit/readiness | Narrow writer/readiness policy | Path-diff/remote integration | Branch management |
| 4.1.5 bounded conversation | Durable state/presenter | Marker/noise tests | Issue UX guide |
| 4.3.1 branch prerequisite | Setup/runtime validation | Config matrix | Setup guide |
| 4.3.2 human answers | Actor/answer policy | Forgery/security tests | Clarification guide |
| 4.3.3 write isolation | Draft/writer ports | Token/path/boundary tests | Security guide |
| 4.3.4 no rewrite | Git adapter/remote SHA guard | Race/retry tests | Recovery guide |
| 4.3.5 traceability | Catalog/status presenter | Link/schema tests | Specs catalog |

## 18. Implementation sequence

1. Add the boolean SDD setting, fixed eligibility rule, and setup/profile/form
   contract tests before agent generation.
2. Add pure owner selection, answer completeness, freshness, and state policies
   with deterministic tests.
3. Add the active issue-comment continuation and durable question/answer
   record, preserving inert ordinary comments outside the gate.
4. Bind a read-only agent scratch workspace, validation, exact Action-owned
   branch capability, allowlisted writer, and remote SHA guard.
5. Add bounded status/question presentation, locale catalog, generated guide,
   and partial-write recovery.
6. Update current-behavior SDD owners, catalog evidence, tests, user/setup and
   operator docs, and generated catalog together.
7. Run automated gates. Controlled live UX evidence and dogfooding require
   a later GitHub issue and are outside this local implementation task.

## 19. Definition of Done

- [ ] One SDD owner and every blocking question are discoverable before draft.
- [ ] No answer is invented by the agent; comments and SDD decisions are linked.
- [ ] The 60-case floor and repository/changed-module coverage gates pass.
- [ ] SDD template, catalog, paths, links, validation, and generated output
      agree without new PRD/ADR schemas or Action paths.
- [ ] The agent has no writer token; the first branch commit changes only the
      allowed SDD/catalog files on the exact linked ref.
- [ ] Stale/duplicate/parallel events and partial branch/commit/label outcomes
      recover without force push, duplicate commits, or timeline spam.
- [ ] Five primary GitHub states, localization, accessibility, and
      sanitization match examples and human UX review.
- [ ] Setup, issue, operator, contributor, and agent guidance is complete.
- [ ] Current-behavior SDDs and catalog evidence are revised when code is
      implemented; `generate:specifications`, `validate:specifications`,
      documentation, workflow, architecture, and package gates pass.
- [ ] No readiness-blocking product or architecture decision remains open.

## 20. References and decisions

- Local contracts: `specs/README.md`, `specs/_template.md`,
  `specs/managed-issue-and-branch-lifecycle.md`,
  `specs/configurable-issue-workflows-and-admission.md`,
  `specs/comment-automation-and-authorization.md`, and
  `specs/repository-agent-collaboration-contract.md`.
- Companion SDD: `issue-start-and-branch-readiness.md`.
- Primary provider sources:
  https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
  and https://docs.github.com/en/actions/concepts/security/github_token.
- Product decision: this first Action workflow gates only the owning SDD for
  features and explicitly marked behavior changes when the repository opts in.
- Deferred: PRD/ADR support requires its own later product and technical
  design, based on experience with the SDD gate. It has no configuration or
  compatibility placeholder in this version.
- Rejected: drafting before blocking clarification, arbitrary document paths,
  branch creation before validated SDD content, and label-only readiness.

## Proposed status readiness extension

The read-only status extension from [issue #454](https://github.com/vypdev/copilot/issues/454) is specified in [`pre-branch-sdd-status-readiness.md`](./pre-branch-sdd-status-readiness.md). Its authoritative current extension minimum is 198 distinct cases, including the original 30 rendering/localization cases as a subset. This is separate from the owning gate's current 149-case budget above. The managed implementation reads the latest owned gate record, verifies immutable catalog ownership and remote publication, and fences current issue/card/branch evidence. PR #465 was promoted on 2026-10-12; live command acceptance then identified a runtime profile projection defect. The companion records its correction and the remaining live acceptance gates; promotion alone does not certify them.

### 1. Executive summary

Append the proposed change below to the existing owning SDD, `specs/pre-branch-sdd-gate.md`, without modifying or restating its existing contract. This addition defines a read-only `/copilot status` view that reports pre-branch SDD readiness from the latest valid Action-bot-owned `copilot:sdd-gate:v1` record for the issue. It preserves all existing status fields and lifecycle behavior. Missing evidence is unavailable; inconsistent evidence is invalid or unverified; neither can appear ready. The command performs no writes and creates no branches, commits, labels, SDDs, or timeline cards. Help issues remain branchless.

The readiness view distinguishes first publication pending from revision pending. A revision-pending view retains the immutable first verified commit as historical evidence, identifies the latest revision as pending, and blocks implementation readiness until the current contract is verified. When verified, `revisionSha` is shown as the latest current evidence while `commitSha` remains visible as the first verified commit.

```text
/copilot status -> preserve existing snapshot -> validate durable SDD gate evidence
                 -> classify readiness -> append localized, read-only SDD section
```

### 4. Goals

1. Report whether an SDD is required, the safe owning SDD path, current clarification question IDs, and verified commit evidence when available.
2. Distinguish not required, awaiting answers, first publication pending, specification ready, revision pending, unavailable, and invalid or unverified evidence.
3. Preserve the existing status snapshot, field order, lifecycle, labels, branch details, and finding counts.
4. Use the existing strict gate evidence and classification rules, with no schema migration, flag, or new eligibility rule.
5. Keep the command read-only and the output localized through complete existing English and Spanish catalogs.

### 8. Clean Architecture

The existing gate remains the authority for eligibility, durable evidence, publication, and revision lifecycle. The status extension is a read-only projection of that authority.

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain/status policy | Evidence classification and readiness view model | GitHub SDK, rendering, writes |
| Application use case | Read snapshot and validated gate record through typed ports; combine status | Provider DTOs or mutation orchestration |
| Semantic read ports | Issue identity, status snapshot, latest bot-owned gate record, commit/path proof | GitHub-specific shapes or product policy |
| Adapters | Existing strict parser and read-only provider/Git lookups | Readiness decisions or writes |
| Presentation | Append compact readiness section; localized labels and safe links | Evidence validation or mutations |

The classifier MUST validate the latest valid Action-bot-owned `copilot:sdd-gate:v1` record for this issue. Preserve the record version and fields: `issueNumber`, `phase`, `issueDigest`, `plan.path`, `plan.capabilityId`, `plan.questions`, `answers`, `branchName`, `baseSha`, `commitSha`, `revisionBaseSha`, and `revisionSha`. Reuse existing checks for issue identity and digest, bot ownership, allowed phase and plan values, authorized answers, safe specs Markdown paths, full Git object IDs, exact linked branch, and commit ancestry/path proof. Missing, foreign, stale, malformed, or inconsistent evidence cannot establish readiness.

Eligibility is derived from existing issue classification and pre-branch gate policy: features and explicit contract-change work require the gate; supported exempt/help issue kinds show that a specification is not required. Help remains branchless. No status rendering path may mutate GitHub or repository state.

### 14. Testing strategy and numeric budget

The companion's section 14 is the single authoritative distribution for the
current **195 distinct status-extension cases**. The initial 30-case proposal
(28 baseline and two revision cases) is a historical subset, not an alternative
acceptance threshold. The owning gate retains its separate current 149-case
budget. Neither suite recounts the other's existing cases.

Retain repository-wide thresholds and existing gate coverage requirements.
Pure classification targets at least 95% branch coverage; changed status paths
retain 95% lines/statements and 90% branches/functions. Deterministic provider
and Git fixtures avoid live services and real waits. Semantic presentation
assertions and separate desktop/mobile/screen-reader evidence remain required.

### 15. Documentation plan

| Audience | Artifact/page | Required content | Validation/navigation |
|---|---|---|---|
| Issue user | Existing `/copilot status` command guide | Readiness states, question IDs, next action, read-only behavior | Command documentation and link checks |
| Maintainer/operator | Existing status and SDD gate guidance | First publication versus revision pending; historical and latest SHA meanings; invalid/unavailable evidence | Contract fixtures and recovery wording |
| Contributor | Existing specification and status implementation guidance | Typed read ports, strict parser reuse, classifier and renderer boundaries | Architecture and catalog validation |

Update the command documentation with the appended readiness section and its states. Keep examples synchronized with localization fixtures. Do not introduce configuration or a new locale setting. The existing complete catalogs and repository/issues locale resolution apply, with complete English fallback when custom locale support is absent.

### 16. Acceptance scenarios

1. Given a supported exempt/help issue, when `/copilot status` runs, then it reports “Specification not required,” preserves existing status fields, and creates no branch or timeline card.
2. Given a required issue in clarification, when status runs, then it reports “Awaiting specification answers” and only the unanswered current question IDs, up to the existing maximum of eight.
3. Given a required issue before its first verified SDD SHA, when status runs, then it reports first publication pending and does not imply readiness.
4. Given a verified current SDD contract, when status runs, then it reports specification ready and the verified owning path and commit evidence.
5. Given a valid first publication whose issue digest has changed and no verified latest revision, when status runs, then it retains `commitSha` explicitly as the historical first verified SDD commit, reports specification revision pending, blocks implementation readiness, and gives the next action to answer current questions or retry publication.
6. Given malformed or incomplete latest-revision evidence, when status runs, then it never falls back to a ready first publication; it reports invalid or unverified (or unavailable for a read failure), retains every existing status field, and exposes no unsupported commit claim.
7. Given missing evidence or a provider read failure, when status runs, then readiness is unavailable and no SDD is represented as ready.
8. Given foreign, stale, wrong-issue, unsafe-path, unauthorized-answer, invalid-hash, wrong-branch, or failed ancestry/path evidence, when status runs, then it reports invalid or unverified and does not expose the record as authoritative.
9. Given a verified revision, when status runs, then it shows `revisionSha` as the latest current evidence and continues to identify `commitSha` as the immutable historical first verified commit.
10. Given any readiness state, when status runs, then repository, target identity, event, branch, lifecycle, waiting-for, PR description policy, issue labels, PR labels, and finding-state counts remain in their existing order and unchanged; only the compact readiness section is appended.
11. Given English or Spanish locale resolution, when any readiness state renders, then every message is available in the complete catalog, including “Specification revision pending” / “Revisión de la especificación pendiente” and “First verified SDD commit” / “Primer commit del SDD verificado”; unsupported custom locale uses complete English fallback.
12. Given repeated status requests or any evidence state, when the command completes, then it performs no writes, creates no duplicate timeline cards, and does not alter lifecycle, labels, branches, commits, or SDD content.
When GitHub opens a PR for an issue-linked branch, it removes the direct branch connection and retains the native issue-to-PR connection. Readiness MUST preserve this evidence only for an open PR associated with the exact issue, from the same repository, whose exact head name and full commit SHA match the current remote ref. The bounded query reads at most 100 direct linked branches and 100 native associated PRs; no repository-wide search, branch-name inference, PR-body parsing or configurable expansion is permitted. A closed PR, fork, stale head or missing remote ref never proves readiness. Live evidence: issue #453 and PR #460 on 2026-10-10. Primary source: [GitHub branch-to-issue behavior](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-a-branch-for-an-issue).

Automated SDD extension reads the existing owner from the selected immutable Git commit after checking the scratch file boundary. Checkout line-ending conversion cannot change the retained contract or introduce mixed line endings. A real Git fixture with core.autocrlf=true exercises validation, publication, and first-commit verification.


### Live draft size recovery (2026-10-11)

The canonical template's numeric budget table is valid without an additional
prose sentence. A table in section 14 MUST have the `Area` and `Minimum cases`
or `Minimum distinct cases` headers (tests are equivalent), a Markdown separator,
at least one positive safe integer allocation and exactly one positive `Total`
equal to the sum. Standard emphasis/code formatting is permitted in cells.
The equivalent `Área` / `Casos mínimos` or `Pruebas mínimas` headers are supported.
Placeholders, fractional/negative/zero counts, unsafe integer sums, duplicate or
missing totals, unrelated sections/tables and fenced examples cannot prove a
budget. This bounded scan uses the existing 70,000-character document limit,
has linear time/space and introduces no configuration or public command.

Flow: candidate -> positive numeric prose or validated section-14 table ->
unchanged owner/catalog/workspace/freshness checks -> publication. An invalid
immutable owner has a distinct failure identity: regenerating its appendix
cannot repair the owner. Only candidate format failures consume the one repair.
Repair prompts and exhausted-error diagnostics disclose the closed reason
`required-heading` or `test-budget`, never the rejected Markdown or raw diagnostic.

Acceptance: the existing catalogued comment automation SDD with its table-only
budget validates; a matching allocation/total passes the real scratch-worktree
writer without changing retained owner bytes; a mismatching total publishes
nothing; two failed candidates retain the same answer history and do not create
a third attempt. Documentation explains this table contract and the owner boundary.

The answered doctor issue #461 failed because the update writer allowed 18,000
characters while the agent schema allowed 70,000. Application response schemas MUST share the
immutable domain limits: 1,800 minimum, 18,000 update maximum, 70,000
companion/new maximum. An oversized structured response may be regenerated once
for the same owner and answered plan, without echoing its untrusted contents.
It must retain requirements, architecture, numeric tests, documentation and
acceptance; no truncation, automatic owner change or skipped clarification.

The regenerated document passes every existing workspace, catalog, owner,
combined-size and freshness validation before any branch/publication. Provider
failures and malformed output are not size retries. A second oversized response
blocks with a closed localized recovery explaining proportional/companion
preparation and retained answers/SDDs. No new configuration flag.

Flow: analysis and required answers -> bounded draft -> optional single size
regeneration -> unchanged validation/freshness -> publication, or blocked.
Acceptance: the application schema for an update has maxLength 18000; two oversized
responses publish no draft; a base change after regeneration remains blocked.

The live #463 retry rejected an oversized response in local schema validation
before the draft helper received a value. The schema validator MUST expose a
typed maximum-length rejection with the local field path and maximum, never
provider content. Only `$.markdown` with this request's exact action-specific
maximum may enter the existing single regeneration. String-matched diagnostics,
foreign fields/bounds, minimum-length violations, malformed JSON and provider
failures never authorize a retry. Local maximum-length rejection, accepted oversized
output and writer format failure share the same two-attempt ceiling. Nine
additional cases include the real adapter/parser/helper path.

Both attempts receive the literal canonical heading prefixes from the same
constant used by writer validation, preserving capitalization and Markdown
syntax. The prompt accepts the canonical justified numeric test-budget table
or a positive integer sentence describing distinct tests or cases. The first attempt
targets 6,000 characters for an update and 10,000 for a new or companion SDD.
These are preferred generation sizes, not acceptance limits. These instructions do not relax
validation, change ownership or truncate a resolved requirement. This addresses
the repeated required-format rejection in the final clarification of #464.

### Provider output-token limits during drafting (2026-10-17)

Issue [#538](https://github.com/vypdev/copilot/issues/538) failed before SDD or
branch publication. A controlled reproduction in
[#541](https://github.com/vypdev/copilot/issues/541) using the public issue,
immutable catalog/template/standard, configured model and official CLI 0.163.0
reproduced `Incomplete response returned, reason: max_output_tokens`. This is
a provider generation-capacity failure, not proof of a Copilot request timeout,
missing authorization or an unsupported native schema.

Drafting MUST prefer a compact complete document: the target is the smaller of
10,000 characters and one third of the action-specific hard maximum. The full
application/local schema MUST retain the 1,800 minimum and 18,000/70,000 maxima.
The Codex native artifact MUST preserve the strict closed JSON shape while
omitting string `minLength` and `maxLength`; the original acceptance schema is
not mutated. This projection is owned by the provider policy, never by the SDD
use case or user configuration. Both
the first draft and the existing single size/format repair retain the same
owner, answers, resolved requirements, required headings, numeric test budget,
documentation and acceptance. No content is truncated or published on failure.
Provider failures remain terminal and do not gain an automatic retry.

The compact target alone reproduced the same failure. With native string bounds
omitted, the controlled 0.163.0 request produced a complete response which passed
the real scratch-worktree SDD/catalog writer. This establishes the compatibility
correction for this request; it does not assert every bounded native schema fails.

Flow: answered plan -> compact target -> closed native shape -> full local schema ->
unchanged writer/freshness proof -> Action-owned publication. A failed provider
process leaves answers and existing SDDs intact; its fixed terminal diagnostic
is documented in the agent execution contract. There is no new setting, state
marker, timeline card, model selection or credential requirement. The two
compact-target tests belong to this SDD; sixteen provider projection/diagnostic cases are counted
once in the agent execution hardening SDD.


### Clarification history and safe durable state (2026-10-11)

A later clarification round may reuse Q1–Q8. Previously, collecting the new
answers replaced the prior resolved decisions. The gate MUST retain the ordered
answer history for the same issue digest and base, with optional legacy-compatible
round and exact question text provenance. Historical answers are context only:
each current question independently needs a fresh authorized answer after the
prior-answer cutoff. Reused IDs cannot satisfy a new question or overwrite an
earlier decision. Legacy records retain their known text/source without invented
question provenance. Changed issue/base restarts clarification without implicitly
adopting historical decisions.

The fixed history bounds are 24 answers and 64,000 encoded characters; exceeded
bounds stop before draft/publication without truncating decisions. State encoding
escapes angle brackets so an answer cannot terminate its hidden HTML record.
The visible question card names the clarification round in English/Spanish.

Acceptance: after Q1 in rounds one and two, analysis and drafting receive both
distinct decisions with their question/round; the old Q1 alone leaves round two
waiting; an unauthorized current answer cannot progress; state roundtrips
malicious comment terminators without exposing them as markup. These fourteen
new cases belong only to this gate budget.

### Canonical draft format and the final clarification round (2026-10-11)

A generated draft missing required canonical headings or a numeric test budget
MUST be rejected by the existing writer validation. A typed domain content
failure permits one concise regeneration, sharing the same two-attempt ceiling
with size repair. Feedback contains closed failure categories, normalized host structural
coordinates and the original requirements; it never echoes rejected Markdown
or raw diagnostics. Every
regenerated candidate passes full owner, catalog, workspace and freshness
validation. Provider, malformed-output, authority and unrelated writer failures
do not trigger a content regeneration. A second invalid format publishes nothing
and gives the closed localized template/acceptance recovery.

The three-round bound counts question sets. After all questions of round three
are answered, a question-free analysis can prepare the draft in round three.
A proposed fourth question set still blocks before drafting or publication;
pending publication retries continue to preserve their existing round.

### Read-only readiness queries

The status reader specified in [pre-branch SDD status readiness](./pre-branch-sdd-status-readiness.md) uses the same admitted-kind/start policy
and issue digest, but receives physically read-only ports. It selects the
highest owned card before validation and never falls back after corruption.
Readiness requires immutable catalog ownership, verified first/revision
publication and a same-repository native link matching the live ref SHA. A
positive stale or foreign native link cannot be replaced by PR fallback.
Repeated title/body/card/label/head reads fence the result before publication.
The companion owns the additional query, presentation and native-ref test
budget; existing gate tests remain counted here only once.


### Portable consumer evidence (2026-10-19, #595)

The former catalog validator and runtime doctor duplicated Copilot-specific
`src/`, TypeScript test-suffix and root-documentation assumptions. The consumer
audit in [#595](https://github.com/vypdev/copilot/issues/595) reproduced existing
Kotlin, Svelte, Python and nested README evidence being rejected before any
language tooling ran. This amendment supersedes those evidence-root restrictions.

The version-1 catalog MUST accept author-declared entrypoint, code, test and
documentation roles for normalized repository-relative regular files regardless
of their roots or extensions. Semantic accuracy remains a review responsibility;
path validation is not a compiler, test runner or framework certification.
Specs MUST retain the `specs/*.md` boundary (including supported nested paths
and reserved standard-file exclusions). Workflow evidence MUST retain YAML under
`.github/workflows/` or `setup/workflows/`. Required arrays, existing-file checks,
duplicate metadata/evidence and unique SDD ownership remain enforced. No new
language whitelist, layout configuration or executable consumer validator exists.

All evidence MUST reject absolute/drive/stream paths, traversal, empty or dot
segments, backslashes, controls, Git metadata and symlinks in any path component.
The filesystem adapter checks real containment and regular files before reading
as-built content; the read-only GitHub doctor uses the immutable regular-file
inventory. Missing/unsupported prerequisites block; incomplete reads remain
unverified. Local doctor MUST inspect the same bundled validator when the gate
is enabled and MUST distinguish metadata validity from framework execution.
The default remains disabled. Existing version-1 catalogs migrate without fields
or replacement paths; symlink evidence requires ordinary contained files.

```mermaid
flowchart LR
    A[Consumer catalog roles] --> P[Shared pure path policy]
    P --> L[Local doctor and validator]
    P --> D[Immutable GitHub doctor]
    L --> W[Detached draft validation]
    W --> S[Unchanged SDD-only publication guard]
```

Text equivalent: consumer evidence uses a shared pure language-neutral policy;
local filesystem and GitHub immutable-tree adapters verify existence differently.
Draft and branch-sync validation use the bundled validator; the writer retains
its exact SDD/catalog allowlist, first-commit, ownership, freshness and numeric
budget checks. Analysis/draft prompts preserve consumer conventions and cannot
invent wrappers or claim runtime support. The generated contributor profile has
no language/layout policy and needs no schema change.

Local doctor UI adds one check before remote credential work, in the existing
complete English/Spanish catalogs. Representative states: **Pending:** prerequisite
inspection is running; **Action required / Blocked:** repair
`specs/catalog.json`, `specs/README.md` and `specs/_template.md` using ordinary
contained files before enabling the gate; **Partial:** other checks completed,
SDD prerequisites could not be inspected and remain unverified; **Complete:**
catalog paths/prerequisites passed, language/framework execution remains
unverified. No new issue card or notification is emitted. Existing error/privacy,
retry, localization and accessibility contracts apply; raw filesystem/provider
exceptions are not surfaced. Retry after repairing the same catalog; publication
and historical commits are retained.

The amendment has a separate minimum **91 distinct cases**, without recounting
the gate's existing budget:

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Portable filesystem evidence | 10 | Kotlin, JS/TS monorepo, Python, spec/test suffixes, Java, .NET, Go, Rust, unknown extension |
| Path and filesystem security | 21 | Twelve unsafe spellings, five missing/directory/duplicate/boundary cases, three external link routes and linked catalog/as-built read protection |
| Immutable doctor portability | 26 | Same conventions pass with verified inventory and block missing tests; eight malformed prerequisite structures; explicit absence of each prerequisite; five stray normative-token cases and cross-section fragments |
| Local prerequisite adapter | 21 | Shared doctor/reconcile success; missing, malformed, unsupported, absent evidence and template errors; eight malformed prerequisite structures and unavailable read failure; five stray normative-token cases and cross-section fragments |
| Local doctor presentation | 8 | Pass, blocked, unavailable, missing capability, thrown adapter, disabled opt-in, Spanish recovery and presenter labels |
| Detached publication, sync and bounded prompts | 5 | Real update/companion first commits, invalid evidence blocks publication, sync regenerates; oversized owner evidence is withheld without changing ownership |
| **Total** | **91** | Metadata fixtures do not execute consumer toolchains |

Existing global thresholds remain mandatory. Fixtures use temporary files and
local bare remotes without network, compilers, credentials or sleeps. The
portable tests exercise the standalone validator, real scratch writer, local
prerequisites, remote doctor and sync entrypoint. Existing security, ownership,
SDD-format and publication regressions remain required. Desktop/narrow-terminal
copy review checks that “passed” is scoped to metadata; no new visual interaction
or screen-reader navigation is introduced.

Acceptance/traceability: each supported convention validates through
`portable_specification_catalog.test.ts` and `github_runtime_doctor_policy.test.ts`;
unsafe and escaped files fail in the former; `setup_sdd_prerequisites.test.ts`
and `doctor_use_case.test.ts` prove local opt-in and unverified diagnostics;
`pre_branch_sdd_workspace_adapter.test.ts` proves portable update/companion
publication changes only selected SDD/catalog files and missing evidence creates
no branch; `branch_sync_sdd_catalog.test.ts` proves sync parity. Existing Copilot
catalog tests MUST still pass. Implementation is complete only with current
catalog evidence, generated bundles, full quality/package gates and the support
matrix/migration/recovery guidance in `docs/issues/pre-branch-sdds.mdx` and
`docs/development/specifications.mdx`. Full consumer framework workflows remain
explicitly untested; onboarding or metadata success cannot upgrade that claim.


PR #596 finding [4316596064](https://github.com/vypdev/copilot/pull/596#discussion_r4316596064)
showed that an H1 alone did not prove prerequisite structure. Both local and
immutable-tree doctor MUST use the same pure document policy: a titled standard
with all eight canonical numbered sections, nonempty section content and MUST
guidance; a titled template with all twenty numbered sections, nonempty content
and the exact heading prefixes exported by `SDD_REQUIRED_HEADINGS`. Fenced
examples and HTML comments cannot satisfy these checks. This validates structure,
not semantic completeness or framework execution. Existing adapted standards
must retain the canonical section structure before enabling/retrying the gate.
Sixteen additional cases (eight per adapter surface) cover title-only files,
missing canonical headings/standard sections, fenced documents, empty template
sections and commented-out structure; these are included once in the 91-case
amendment budget above. The draft validator still enforces its independent
Markdown and numeric budget contract. No new setting or publication permission
is introduced.


The Codecov report on the first #596 head identified two untested safety paths:
an oversized immutable owner-evidence prompt and a non-syntax prerequisite read
failure. Regressions MUST verify that the former withholds evidence without
inventing paths or changing ownership, and the latter returns unavailable.
Missing catalog, standard and template are exercised independently so the
explicit presence guard has no unreachable fallback branch. The unused fixture
default is removed; coverage exclusions and repository thresholds are unchanged.
These four cases are included in the 91-case amendment budget above.


PR #596 finding [4316738667](https://github.com/vypdev/copilot/pull/596#discussion_r4316738667)
showed that a token search did not establish the declared normative guidance.
The shared policy MUST recognize the canonical rule “A MUST requires an acceptance
scenario.” inside numbered-section prose (inline emphasis/code formatting is
allowed). Titles, section headings, introductory text, incidental mentions and
fenced examples cannot satisfy this structural rule. This is the canonical
acceptance-link requirement, not a semantic certification of every paragraph.
Ten regression cases exercise those five invalid routes through both doctors;
they are included in the amendment's 91-case floor. Canonical standards need no
migration; adapted standards retain that rule in a numbered section.

The canonical normative rule MUST occur inside one numbered section; concatenating
fragments across section boundaries cannot establish it. Two additional adapter
cases cover this boundary, included in the 91-case amendment floor.


### Safe rejected ownership and bounded recovery (2026-10-21, #636)

Observed defect: semantic ownership validation could reject a successful model
response before any issue card, leaving only generic workflow failure. The gate
MUST preserve validation and classify update-owner mismatch, unknown companion
owner, registered companion path, registered new owner and registered new path
with closed typed reasons. When both companion constraints fail, unknown owner
has deterministic precedence. Generated owner/path values and response text MUST
NOT enter this diagnostic. The immutable snapshot and catalog remain authoritative.

The recovery policy is **one analysis per invocation, zero automatic repairs**.
A maintainer clarifies the catalog ID/path in the same issue and reruns the
original workflow, which performs fresh analysis and unchanged freshness checks.
This amendment selects the maintainer-recovery option; invalid proposals never
become invented clarification plans or stored validated owners. Existing answers,
SDDs and published branches/commits are retained. A provider outage or malformed
shape remains its existing failure, not an ownership retry.

```text
Analysis -> semantic rejection -> owned diagnostic -> maintainer clarification
-> normal rerun -> fresh valid analysis -> unchanged draft/publication checks
```

Text equivalent: a rejected decision blocks; a human clarifies the same issue;
a fresh invocation may progress only after normal semantic and publication checks.

UI: **SDD work status: analysis blocked** explains that no new draft/publication
was prepared, gives the specific closed cause, then asks the maintainer to clarify
and rerun. English/Spanish copy uses the issue locale. An owned, issue-bound
`copilot:sdd-analysis-status:v1` diagnostic is reused and unchanged retries emit
no mutation. It has no readiness marker, no questions, proposed values, commands,
external URLs or new configuration. A later validated owner updates it to
“Publication and branch readiness remain subject to their checks.” Existing
pending/question, partial-publication and completed cards retain their contracts.
A foreign marker is never overwritten. Failed comment publication remains blocked.

Domain owns typed semantic failures; the application presentation policy owns
closed localized content; the use case uses its existing bound comment port.
No SDK, filesystem, process or provider DTO crosses into either pure module.
Typecheck, architecture tests and fault-injected use-case tests enforce the
boundary. No credential or permission expansion, migration or new state schema.
Upgrade the Action, clarify the same issue and rerun; rollback loses this
additional diagnosis but cannot authorize invalid ownership.

The additional budget is **22 distinct cases**: five typed domain classifications;
ten use-case reason/locale boundaries; seven retry, recovery, identity, provider,
malformed-analysis and comment-failure cases. Existing valid update/companion/new tests remain required.
Acceptance checks that invalid analysis makes no draft validation or publication
call, does not add `branched`, leaks no proposed identifiers or response, and is
not parsed as readiness. Documentation: ownership analysis recovery in the
pre-branch SDD guide. Definition of Done also requires existing global quality,
package and catalog gates, preserved safety checks and review of both locale
messages; tests do not claim a live consumer recovery.

### Generated draft consistency (2026-10-21, #653)

The [case-reference classification companion](./sdd-case-reference-classification.md)
refines shorthand detection for #845: ordinary technical operands retain their
original wording, while typed case fields, explicit references and case-ID list
continuations still require full identities. Its existing parser projection
preserves inline labels and table roles without treating destination URIs as
case declarations. Canonical tables, budgets, reciprocal links, qualified
references, conservative legacy owner reservations and publication gates below
remain independent and unchanged.


Issue [#653](https://github.com/vypdev/copilot/issues/653) documented a published
companion that reused a baseline case ID for the opposite authentication
behavior, had offsetting area-allocation errors and one-sided requirement links,
and cited a nonexistent documentation update path. Arithmetic and catalog
validity alone did not establish a coherent generated contract. This amendment
requires internal publication consistency; Draft/Proposed publication MUST
remain separate from product, security, operator and runtime acceptance.

Generated candidates MUST use these visible English-header tables in their
canonical numbered sections; localized surrounding prose remains supported:

| Section | Columns | Contract |
|---|---|---|
| 4 | Requirement / Behavior | Unique stable IDs for the draft's requirements |
| 14 | Area / Minimum distinct cases / Behaviors/risks covered | Positive integer allocations and one final Total |
| 14 | Case ID / Area / Requirements / Scenario | One distinct full case ID, exact area, comma-separated requirement IDs and observable scenario per row |
| 15 | Path / Change | Immutable existing files for update/reference; explicitly absent proposed files for create |
| 17 | Requirement / Cases | Comma-separated full case IDs; exact reciprocal links for every requirement |

Missing, duplicate, malformed, empty, hidden or fenced inventories block. Every
area's allocation MUST equal its distinct inventory count, and the total MUST
match both. Cases and requirements MUST name only defined IDs and agree in both
directions. Uncovered goals and generic documentation checks cannot establish
acceptance. These structural checks cannot certify the completeness or meaning
of every natural-language requirement; human review remains mandatory.

Every catalogued SDD for the selected owner MUST be read at the immutable base.
Its full case IDs are reserved, including namespaces inferred from legacy
shorthand rows/ranges. A new case MUST NOT redefine a reserved ID, even when its
scenario seems similar. Baseline references use full IDs and do not count as
new cases. New cases use a separate namespace, such as identity-development-C01.
Unavailable owners, more than 30,000 serialized reserved-ID characters, or a
legacy range spanning over 1,000 increments block without truncation or repair
of the immutable owner. These fixed bounds have no public setting. Retained
owners keep their existing prose budgets and bytes; only new candidates need
the tables. No catalog or durable-status schema migration is introduced.

The workspace MUST resolve cited paths against the immutable Git tree, not
uncommitted files or the post-write scratch tree. Repository-relative code
spans, ordinary file citations and relative Markdown destinations are checked;
external URLs and local anchors do not claim repository existence. Existing
files can use any language/layout. Future files MUST be explicitly declared
create, absent from the base and outside symlink/submodule or regular-file
parents. Update/reference declarations require regular files. The selected new
SDD is itself proposed. This flow writes only the selected SDD/catalog files.

```text
answered plan -> read all immutable owners -> reserve baseline case identities
 -> draft visible inventories -> check cases, areas, mappings and paths
 -> one shared repair, or specific non-ready recovery
 -> unchanged freshness/link/first-commit proof -> draft publication
 -> independent human and runtime acceptance
```

Text equivalent: owner evidence precedes drafting; deterministic validation
accepts a candidate or spends the existing single repair. Repeated contradiction
stops before publication. The existing branch/commit proof still follows.

Architecture: the pure src/domain/sdd_draft_consistency.ts policy owns inventory,
identity, budget, mapping and path decisions without filesystem, process,
provider or presentation imports. Application code reads every owner through
the existing port and supplies reserved IDs to both bounded drafting attempts.
The workspace adapter supplies immutable regular-file/directory/blocked-path
sets, validates before composing the retained owner or writing, and always
removes scratch worktrees. Recovery extracts and revalidates the proposed
appendix and verifies recomposed bytes, preserving the existing first commit.
This avoids treating retained owner cases as new definitions during replay.
Existing architecture, type, catalog and publication tests enforce the boundary.

UX retains the existing localized error surface and notification budget.
Pending: validation runs with answers retained. Action required/blocked: after
the shared repair, a closed category identifies case identities, allocations,
requirement mappings or paths. Representative content: "SDD publication stopped
after one automatic repair: per-area allocations disagree with the distinct
case inventory. Review the safe validation diagnostics in the issue status card; reconcile each area and the total with
the enumerated cases. Retry the same issue workflow." Retained state says
answers and published SDDs remain and no draft was published. Partial push
success keeps the exact branch/commit for ordinary replay. Complete means the
consistent draft was published; runtime acceptance remains open. English and
Spanish messages use the existing impact/action/retained-state order, textual
headings, mobile/screen-reader behavior and closed sanitized content. Rejected
Markdown, case IDs, paths and raw diagnostic text MUST NOT enter repair instructions
or public messages. The #714 amendment extends the existing analysis-status
identity with safe typed facts; it adds no label, credential or setting.

The amendment has a minimum **126 distinct cases**, separate from earlier floors:

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Pure consistency policy | 95 | Owner collisions and aliases, hidden/malformed inventories, invalid/valid fence and comment boundaries, offsetting budgets, reciprocal mappings, immutable/proposed paths and relative URL components, mutually incompatible proposed paths, portable layouts and bounded ranges |
| Application and bounded draft workflow | 9 | All-owner reads, missing/oversized context, blocked publication, four closed repairs and corrected-draft revalidation |
| Publication replay boundaries | 5 | Minimum/maximum candidate lengths, normalized outer whitespace, retained prefix and exact recomposition |
| Real Git workspace | 13 | Each reported contradiction and falsely closed code block blocks publication; valid relative-link queries resolve immutable/proposed evidence; ignores uncommitted evidence, preserves the owner and removes scratch worktrees |
| Localized recovery | 4 | All four closed variants render English/Spanish retained state without runtime acceptance claims |
| **Total** | **126** | Existing cases are not recounted |

Repository coverage thresholds remain mandatory; new pure policy targets at
least 95% lines, with negative/boundary branch fixtures. Tests use deterministic
text/agents and local bare remotes without providers or sleeps. Existing
update/companion publication and post-push recovery fixtures remain required.
Human content review checks the specific recovery action and the separation of
publication/runtime status; no new interactive layout requires visual testing.

Acceptance/traceability: sdd_draft_consistency.test.ts proves that a case changed
to an owner ID, offsetting allocations, a one-sided link or a missing document
fails its specific category. Workspace tests repeat the four failures against
Git objects and prove no branch or scratch workspace remains. Gate tests prove
every owner reaches reservation and exhausted validation never publishes.
Draft workflow tests prove closed feedback, specific recovery and the shared
two-attempt ceiling. Presentation tests prove both locales. Corrected tables
and intentional new paths pass; existing owner bytes and verified replay remain
preserved. Fixtures establish consistency, not live provider or runtime quality.

Delivery sequence/Definition of Done: implement pure policy and tests; bind
immutable inventory and owner context; preserve verified replay; add localized
closed recovery; update docs/issues/pre-branch-sdds.mdx, catalog evidence and
CATALOG; pass specification, documentation, architecture, type, lint, test,
build and package gates. All new evidence files MUST exist. No runtime
prerequisite, framework or acceptance check may be weakened. In-flight drafts
use the contract at their next validation. Rollback selects the previous Action
version without rewriting historical commits or branches.

PR #654 review finding 4339327223 closes an inventory exemption: section 15 MUST
include the selected SDD itself, with create when absent from the immutable base
and update when it already exists. Reference, omission or a self-link cannot
substitute for this row. No SDD path is implicitly pre-approved. Ten additional
pure cases cover these declarations and malformed table/fence boundaries; five
workspace cases cover omitted update/companion rows, unsafe owner evidence and
recovery rejection for a replaced owner or changed revalidation bytes. They are
included once in the amendment floor above. The existing closed path
recovery, shared retry ceiling and localized publication/acceptance distinction
remain unchanged.

PR #654 review finding 4340243954 requires a matching code fence to close only
when it has at most three leading spaces and only spaces or tabs after its
marker, following [CommonMark fenced-code rules](https://spec.commonmark.org/0.31.2/#fenced-code-blocks).
An info string remains valid on an opening fence. Text after a possible closing
marker, a shorter/different marker or four leading spaces cannot expose the
enclosed contract. Comment syntax inside a fence is literal and MUST NOT be
removed before deciding whether that original line closes the fence. Fence
markers inside HTML comments cannot alter the surrounding visible contract.
Sixteen pure regressions cover invalid backtick/tilde closers, owner reservations,
valid longer closers with trailing whitespace and comment/fence precedence; two real
Git regressions reject update/companion publication while preserving the owner
and cleaning scratch worktrees. These eighteen cases raise the amendment floor
from 93 to 111. No new setting, retry, diagnostic category or public status is
introduced; docs/issues/pre-branch-sdds.mdx explains the visible-table boundary.

PR #654 review finding 4340463276 requires relative Markdown destinations to
resolve their repository pathname independently of URL queries and fragments.
The validator separates literal `?`/`#` delimiters before percent decoding the
pathname, preserving encoded path characters for the existing safety/existence
checks. Query-only or fragment-only destinations keep the current SDD; queries
cannot make a missing, invalidly encoded or unsafe pathname valid. Seven pure
and two real Git update/companion cases cover existing/proposed paths, combined
query/fragment destinations and negative evidence. These nine cases raise the
floor from 111 to 120; docs/issues/pre-branch-sdds.mdx documents the URL behavior.

Release PR #660 finding 4342237483 requires all proposed files to be compatible
with one another as well as the immutable tree. A proposed regular file MUST
NOT also be an ancestor of another proposed file, independent of table order
or nesting depth. Six additional pure cases reject both orders at direct and
deeper depths and accept siblings and distinct pathname prefixes. They raise
the pure floor to 95 and the amendment total to 126. Existing closed path
diagnostics, one-repair budget, immutable evidence and no-publication behavior
remain unchanged; the pre-branch SDD guide documents this boundary.

### Deterministic draft table assembly (2026-10-25, #695)

Observed defect: [#694](https://github.com/vypdev/copilot/issues/694) repeatedly
stopped before its first branch publication because independently generated
budgets and reciprocal requirement links disagreed with the case inventory.
[Run 40168044978](https://github.com/vypdev/copilot/actions/runs/40168044978)
exhausted the shared repair with `case-budget`. Strict consistency checks remain
intentional; this correction changes drafting, not publication readiness or the
resolved acceptance scope. No rejected draft was published.

The provider MUST write each requirement and observable case once, including
the case's exact area and requirement edges. Raw Markdown uses
`{{SDD_CASE_BUDGET}}` on a standalone visible line in section 14 and
`{{SDD_REQUIREMENT_CASES}}` in section 17. Trusted pure code derives exact area
counts, one Total and reciprocal links from those unchanged definitions. Each
slot MUST occur exactly once in the raw response and in its correct visible
section. Missing, duplicate, hidden, fenced, inline and misplaced slots fail
closed. Responses containing neither slot retain their bytes and all checks.

Assembly MUST NOT invent or drop cases, change scenarios, relabel areas, alter
edges, overwrite contradictory supplied tables or normalize repository paths.
Duplicate/invalid IDs, undefined/duplicate edges, uncovered requirements and a
reserved Total area block. The unchanged validator independently checks supplied
tables, immutable owner collisions and paths afterward. All resolved minima and
area allocations remain drafting requirements; they cannot be reduced to meet
the advisory size target. Human review still assesses natural-language scope
and risk coverage; structural consistency cannot certify completeness.

```text
Resolved issue/answers -> explicit requirements and case inventory
 -> pure derived tables -> assembled-size check -> unchanged workspace checks
 -> freshness and remote branch/commit proof -> proposed draft publication
```

Text equivalent: trusted assembly projects definitions before writer validation;
branch creation and runtime acceptance remain separate. The application passes
only assembled Markdown to the existing writer port. The domain policy imports
no provider, filesystem or Git capability. Both raw and assembled candidates
MUST obey the existing 18,000/70,000-character limits. Assembly errors use closed
format categories and share the existing two-attempt size/format ceiling.
Rejected Markdown, IDs, paths and diagnostics never enter repair prompts or
public messages. No input, permission, durable schema, label or card is added.

Pending, blocked, partial-push recovery and completed UI retain existing localized
content and noise limits. Slots disappear before successful publication.
Completed means a consistent proposed draft exists, with implementation/runtime
acceptance still open. Exhaustion publishes nothing and retains the answered
plan and prior commits. In-flight drafts use assembly on their next generation;
historical SDDs and owner bytes stay intact. Rollback selects the prior Action
build. No navigation or configuration migration is needed.

The additional floor is **40 distinct cases**, separate from earlier budgets:

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Pure assembly and validator boundaries | 36 | Legacy bytes, exact counts/edges, 96-case seven-area reproduction, multi-edge counting, CRLF/formatting, invalid slot visibility/placement, malformed definitions, supplied contradictions and owner/path rejection |
| Application and real findings adapter | 4 | Native response reaches strict validation after assembly, closed malformed-slot repair, assembled-size rejection and exhausted repair without writer acceptance |
| Total | 40 | Existing cases are not recounted |

New pure assembly targets at least 95% line and branch coverage, using
deterministic fixtures without providers or sleeps. The 96-case fixture tests
assembly arithmetic; it is not 96 executed extension acceptance tests. Existing
all-owner, real Git worktree, replay, localization and publication suites remain
required. Documentation updates `docs/issues/pre-branch-sdds.mdx`; catalog
evidence registers `src/domain/__tests__/sdd_derived_tables.test.ts` and the
review date. Existing architecture constraints enforce the dependency boundary.

Acceptance/traceability: the 96-case fixture MUST yield F12/N14/A12/I16/V14/S16/
E12 and Total96 with exact reciprocal edges and unchanged scenarios. Invalid
definitions, owner IDs, paths and supplied tables MUST remain rejected. The
real findings adapter MUST send assembled Markdown through both existing
validators. An oversized result or repeated malformed slot MUST stop after two
attempts without writer acceptance. DoD includes these 40 cases, the unchanged
broader publication suites, type/lint/architecture, specification/documentation
validation, rebuilt bundles and package checks. The live #694 workflow is a
separate post-promotion acceptance check.


### Blocked preparation and safe validation evidence — #714 (2026-10-26)

**Evidence and scope.** In #702, runs 40220870653, 40220870768 and 40220870888
rejected inconsistent requirement/case tables after the bounded repair. The
conversation had only its welcome; the run said no semantic publication intent
existed and instructed the maintainer to inspect an unpublished draft. This
amendment fixes publication and safe diagnosis. It does not infer that a
rejected candidate proves a validator defect, relax consistency checks, repair
an immutable owner, add draft retries or authorize a branch prematurely.

**Intentional contract.** The gate MUST publish/update one trusted-bot-owned
analysis-status card when draft/content or operational preparation is blocked.
Existing closed ownership-analysis failures retain their separately reviewed
#636 recovery copy and unchanged-replay behavior, using the same upsert seam. This is a feature-owned
publication through its existing bound comment upsert capability. Its marker
remains `copilot:sdd-analysis-status:v1` for that exact issue; it is not an SDD
readiness record. Generic resume publication continues to admit only explicit
semantic intents. The issue coordinator MUST omit the optional welcome while
the SDD gate is waiting or blocked, and MUST withhold recommendation, branch
preparation and deployment until their existing conditions pass.

```mermaid
flowchart LR
  A[Existing authorized issue flow] --> B[Immutable owner and answers]
  B --> C[Draft and strict validation]
  C -->|eligible failure| D[One shared repair]
  D -->|rejected| E[Closed numeric diagnostic]
  E --> F[One owned blocked card]
  F -->|same issue retry| B
  C -->|valid| G[Existing branch and publication proof]
  D -->|valid| G
  G --> H[Clear prior blocked view]
```

Text equivalent: existing admission precedes immutable-owner/answer collection.
The candidate passes strict checks or consumes the one existing repair. A
terminal rejection produces bounded typed evidence and updates its owned card.
A retry uses the same issue and retained evidence. Only validated drafts reach
ordinary Action-owned branch/publication proof; recovery of the separate status
card cannot establish readiness or undo a verified commit.

**State and UX.** A preparation-blocked card MUST say no new specification or
branch was published by that preparation attempt, identify the safe cause and
one next action, preserve answers/published specifications, and provide the
current run link when trustworthy runtime coordinates exist. Technical details
include the error code, correlation, closed reason/phase, attempt count and
available section/data-row/count observations. A missing run link or specific
table fact is explicitly unavailable. Unknown/provider failures use reviewed
operational copy; raw errors do not become a supposed ownership diagnosis.

Representative view (illustrative):

> **Specification preparation is blocked**
>
> No new specification or branch was published by this preparation attempt.
>
> **Impact:** Requirements and case mappings are incomplete or inconsistent.
>
> **Action:** Review the safe validation diagnostics below. Clarify requirements
> or decisions in this issue if needed, then retry this same issue workflow.
>
> **Retained state:** Existing answers and published specifications are retained.
>
> **Validation diagnostics:** requirement-mapping, validation, two draft attempts;
> reverse links in section 17, data row 1, expected count 2, observed count 1.
> The actual card links its workflow run and shows its correlation reference.

A partial publication MUST use different copy: an exact linked branch or commit
may already exist, publication is unconfirmed, and recovery inspects/reuses that
same branch. A verified publication remains `published` even if refreshing a
prior diagnostic card fails; that UI failure is returned separately for ordinary
reconciliation. A successful replay of verified publication clears the prior
blocked view without regenerating the SDD. Waiting for answers replaces the old
failure view with the question-card next action, including early replay with
existing incomplete questions after a transient answer-permission failure. This
recovery preserves the question record and answer comments, neither drafts nor
publishes, and performs no duplicate update on an unchanged replay. Recovery
checks source freshness after localization and never recreates a status card
removed while that copy was resolving. A stale issue/title/base MUST
not publish outdated candidate diagnostics or overwrite the current recovery
record. A publication already classified `workflow.stale` MUST perform no
recovery-card mutation. Other publication failures MUST recheck the exact source
and issue before retaining a pending record and again after localized diagnostic
copy resolves. For revisions, the exact returned commit may advance the source
branch; unrelated head movement remains stale. This does not replace publication
verification or grant readiness. Existing branch/commit ownership remains in force.

**Architecture and privacy decision.** A new provider artifact is intentionally
unnecessary: the reviewed evidence is a structured projection, not the candidate
itself. Domain diagnostics contain only a closed reason, phase and at most
**eight** facts. Facts contain a closed check ID, section from 0/4/14/15/17
(0 means unspecified), an optional positive row ordinal (or required-heading
list position when the check explicitly says so), and optional integer
expected/observed counts in **0..100,000**. Row ordinals are in 1..100,000.
Unknown/extra properties, arbitrary text, invalid numbers or oversized lists
MUST fail closed. The domain error copies/freezes these facts; the application
maps them to existing semantic recovery IDs and constructs error prose from
closed reasons. Raw candidate Markdown, requirement/case IDs, areas, paths,
scenarios, source and validator messages are not diagnostic variables.

Actual table failures supply observations such as missing/duplicate sections,
wrong table/column counts, absent cells, invalid identities, reserved baseline
collisions, undefined requirement references, reciprocal-link cardinalities,
budget disagreement and unverified paths. Only proven facts may be included. The first rejection is not an exhaustive
audit, and counts identify the failing constraint. Equal-cardinality mapping
errors report membership differences; malformed identities report invalid
entries. Unknown citation locations remain unspecified rather than guessed.
Missing detail stays unavailable. This evidence explains the check and its
location/count without copying potentially secret table cells or content.

The application use case coordinates failure/recovered publication through
existing repository-bound comment ports. The renderer and locale catalogs own
prose/Markdown; domain code imports no I/O, provider or presentation capability.
Infrastructure supplies optional run coordinates from the current runtime plus
the bound repository, never from a draft or an error message. HTTPS origin,
repository components and positive run ID are validated before forming a URL;
credentials, path/query/fragment injection and invalid coordinates are withheld.
A language port resolves reviewed copy only and receives no candidate content.
Existing dependency, cycle, type, exact reviewed publication-mutation inventory
and composition suites enforce these cuts. The gate retains two create and two
update call sites; ownership/preparation diagnostics share the same upsert.

**Locale, bounds, access and retention.** EN/ES, compatible base catalogs,
validated arbitrary BCP 47 localization and whole-artifact English fallback are
supported. Required SDD/error slices MUST resolve to the same language; a mismatch
falls back for the complete card. The rendered diagnostic card is bounded to
**16,000 characters**. Oversized localized copy falls back to reviewed English
with an explicit technical note, preserving every validated fact rather than
truncating evidence or requirements.

The card inherits issue/repository visibility and existing trusted Action
comment-write authority. A human-authored marker is never updated as owned.
No actions-write scope, artifact upload/download token, signed URL, private
candidate store or elevated permission is added. The current card is replaced
on retry/recovery; GitHub may retain safe prior comment revisions. Diagnostic
facts have no separately expiring artifact. Workflow links follow normal Action
log retention; an expired run is recovered by retrying the same issue for fresh
bounded evidence. Raw runtime debug retention remains outside this diagnostic
feature and is not newly enabled or exposed. There is no configuration, storage
schema migration, new public command or automatic background regeneration.
Rollback restores the former visibility gap without changing retained answers,
owner documents or publication proof.

**Acceptance, documentation and risk budget.** The twenty-five minimum distinct
cases in section 14 are new. Fourteen cover: five cause/recovery behavior groups (identities,
budgets, reciprocal mappings, repository paths and size/format); three primary
outcome/replay/owned-marker cases; three evidence privacy/bound/access cases;
three same-issue retry, retained-answer/owner and no-premature-branch cases.
Seven publication-freshness regressions additionally preserve current cards for
stale body/title/base, issue changes during a failed push, changes during
localization, the exact returned revision commit and a foreign revision advance.
Four existing-question cases cover failed permission lookup then one/two
incomplete questions, deletion during localization and stale recovery during
localization. Additional boundary cases cover normalized destination length,
malformed second-attempt output, each required heading, omitted runtime
coordinates, empty budget allocations, out-of-bound sums and orphan requirements.
Coverage acceptance includes branch-partial modified lines; executing a line
with an untested branch does not satisfy the 100% diff requirement.
Additional cases cover stale sources, unavailable diagnostics, UI publication
failure, partial commit recovery and verified-publication preservation. The
locale matrix is additional: en-US/es-ES, en-AU/es-MX, representative dynamic
fr-FR/de-DE/ar-SA/ja-JP, cache reuse, invalid-slice fallback and oversized-copy
fallback. These protocol fixtures do not claim human linguistic review for every
locale or a live consumer recovery.

Traceability: bounded facts and actual check observations ->
`src/domain/__tests__/sdd_validation_diagnostic.test.ts` and existing consistency
fixtures; copy/localization/links/card bounds ->
`src/application/policies/__tests__/sdd_preparation_status_policy.test.ts`;
answers/retry/partial/ownership/source preservation ->
`pre_branch_sdd_gate_use_case.test.ts`; welcome priority ->
`issue_use_case.test.ts`; runtime facts -> composition tests. User recovery and
retention belong to `docs/issues/pre-branch-sdds.mdx`; contributor guidance and
error-reference links describe diagnosis without changing acceptance. Completion
requires full root/extension tests and coverage budgets, preserved pure-policy
checks, type/lint, docs/spec/catalog validation, regenerated bundles and
Graphify, complete remote review without open findings, and Codecov covering
every modified coverable line against the exact current base. Protected-path
human approval remains an independent gate.

### Catalog publication-profile compatibility — #716 (2026-10-27)

**Problem and selected boundary.** Consumer issue
[vypdev/symphonia#32](https://github.com/vypdev/symphonia/issues/32) exposed a
repository-native version-1 catalog whose selected schema uses `specification`,
requirements, evidence, blockers and repository-owned readiness. The old loader
cast those records to SDK capabilities. Ownership then called `includes` on
undefined path arrays before any useful question or diagnostic appeared.
Version equality alone is insufficient to establish publication compatibility.

The installed automated publication profile is **`sdk-v1`**: `specs[]` plus the
six existing SDK metadata fields and evidence arrays, with unchanged SDK
statuses (`as-built-baseline`, `implemented`, `proposed`, `deprecated`). A
repository-selected schema or primary-`specification` dialect requires a reviewed
compatible publication adapter. This amendment provides an explicit unsupported
result for those profiles; it does not certify their native validator or add a
native publication adapter. Preserving a consumer's readiness/blocker model has
priority over manufacturing SDK defaults or migrating its catalog to pass a gate.
The existing prohibition on executing consumer validators in production remains.

**Requirements and state.** `sdd-catalog-compatibility-R01` validates the profile
and required metadata before model/ownership operations. Null/invalid JSON,
empty/oversized inventories, invalid metadata, unsafe/duplicate owner paths and
mixed `specs`/`specification` profiles produce a closed typed compatibility
failure. SDK arrays use the same pure path boundaries as the bundled validator.
Full file/inventory, SDD consistency and publication validation remain separate
mandatory checks; profile recognition does not prove readiness.

`sdd-catalog-compatibility-R02` returns a copied, frozen SDK capability view for
analysis. SDK publication rereads the original catalog at its immutable base and
preserves its decoded root and entry extension metadata when replacing only the
selected `specs` array or appending a proposed SDK entry. Existing statuses,
requirements, design/implementation evidence and blockers remain unchanged.
Unsupported native catalogs remain byte-for-byte unchanged because publication
never begins. New SDK capabilities still require `proposed`; profile recognition
cannot promote them to implementation acceptance.

`sdd-catalog-compatibility-R03` carries only a closed reason and optional verified
source commit, frozen on the typed error. Reasons are `invalid-json`,
`invalid-document`, `unsupported-profile`, `ambiguous-profile`,
`invalid-metadata`, `owner-paths-invalid`. No candidate/catalog text, schema URL,
requirement ID, path list, validator dump or provider exception becomes a
localized recovery operand.

`sdd-catalog-compatibility-R04` publishes one actionable owned compatibility
card before model analysis or branch publication when source freshness is
verified. The adapter exposes a read-only source-revision query independent of
catalog loading: a rejected profile must not prevent checking its own source.
The issue body/title and exact source SHA are fenced after localization. An
unavailable revision, moved source or legacy adapter that can only reload the
rejected catalog fails closed without overwriting a newer status. A typed error
without provenance cannot establish diagnostic freshness. Retained linked
branches use their own source reference, not a guessed development head.

`sdd-catalog-compatibility-R05` keeps issue answers, historical publication and
native schema/readiness untouched. Retrying the same issue after a compatible
snapshot/adapter becomes available repeats the normal gate; no automatic
regeneration, schema migration, branch workaround or approval is introduced.

```mermaid
flowchart TD
    A[Immutable catalog] --> P{Installed profile and metadata}
    P -->|SDK v1| V[Frozen owner view]
    V --> M[Normal model and SDD validation]
    M --> W[Original catalog metadata plus allowed SDD changes]
    W --> B[Unchanged Action publication proof]
    P -->|Unsupported or invalid| E[Closed compatibility failure plus source SHA]
    E --> F{Issue and raw source still current}
    F -->|Yes| C[One owned compatibility card]
    F -->|No or unavailable| S[Blocked; current status retained]
```

Text equivalent: immutable profile validation precedes model work. Supported
SDK views proceed through all existing checks and retain original catalog
metadata. Compatibility failures publish a closed recovery card only after
independent issue/source freshness proof; obsolete or unavailable sources retain
the current status. Neither diagnostic path creates a branch.

**Architecture and fixed bounds.** Pure profile/owner facts belong in
`src/domain/sdd_catalog_compatibility.ts`; application ports keep their existing
SDK type import path and add an optional read-only source-revision capability.
The Git adapter binds that revision to its actual immutable read. Application
orchestration maps failures to `configuration.unsupported` and the closed,
operand-free recovery IDs `sdd-catalog-unsupported-profile` and
`sdd-catalog-format-invalid`. The existing feature-owned status upsert is reused;
no publication mutation seam, GitHub permission or credential binding is added.
The renderer validates the reason and rejects simultaneous catalog/table facts.

The profile reader has fixed limits of **2,097,152 source characters**, **1,000
capabilities** and **20 nested object/array levels** for extension metadata.
There are no configuration knobs, schema downloads or executable validator
hooks. The existing 16,000-character card bound, complete localization fallback,
source/runtime-only workflow link, SDD bounds and repair budget remain unchanged.
These limits concern compatibility metadata and do not expand model context.

**Representative GitHub UI and recovery.**

> ## Specification preparation is blocked
>
> No new specification or branch was published by this preparation attempt.
>
> **Impact:** SDD preparation stopped before model analysis because the repository
> selected a catalog profile unsupported by the installed publication adapter.
>
> **Action:** Review catalog profile support. Preserve the native schema,
> readiness, requirements, evidence and blockers; obtain a reviewed compatible
> adapter and retry this same issue.
>
> **Retained state:** Catalog, answers and published SDDs remain unchanged.
>
> **Technical details:** `configuration.unsupported`; correlation reference;
> catalog compatibility `unsupported-profile`; the originating workflow link.

The card retains the existing primary-message priority over optional welcome.
English/Spanish are reviewed static copy; aliases, validated dynamic catalogs
and whole-card English fallback use the existing locale resolution. Technical
reason IDs remain stable and untranslated. Failed publication keeps the blocked
outcome and original semantic error; unavailable source evidence never becomes
an inferred success.

**Test budget and executable acceptance.** Minimum **22 distinct new cases**,
with locale/boundary matrices additional and no reuse of older SDD cases:

| Area | Minimum distinct cases | Behaviors and risks |
|---|---:|---|
| Supported SDK ownership/profile views | 4 | Four statuses/ownership routes, copied frozen path arrays |
| Invalid, unsupported and ambiguous profiles | 6 | Actual native data, JSON/root shape, metadata, mixed dialects, unsafe and duplicate owners |
| Metadata round trips | 2 | Real companion/new scratch writes preserve decoded root and entry fields; proposed status retained |
| Source provenance and freshness | 4 | Moved base/body, missing source and incompatible legacy revision reader |
| Retry and publication guards | 3 | Native rejection creates no branch; corrected same-issue retry; retained branch source |
| Card/privacy/localization | 3 | Closed diagnostic, forged facts, bounded/Spanish/fallback recovery |
| **Total** | **22** | Ordinary tests remain deterministic and credential-free |

The native fixture is copied from consumer commit
`dac42ef2f29afc755a232f0ee5d4700d14921692`; provenance records both blob identities
and SHA-256. Its actual pinned structural validator function accepted ten entries
with zero errors during fixture preparation. The retained native schema is data;
this upstream check does not claim complete consumer repository validation, live
OAuth acceptance or native publication support.

Acceptance traceability: R01/R02 -> `sdd_catalog_compatibility.test.ts` and real
`pre_branch_sdd_workspace_adapter.test.ts` scratch writes; R03 -> constructor,
renderer and forged-fact cases; R04 -> raw revision and gate race regressions;
R05 -> same-issue and retained-answer/branch tests. All modified coverable lines,
including branch-partial lines, require **100% Codecov diff coverage** against
the actual base; ordinary suite, architecture, package, docs/spec/catalog,
Graphify and platform gates remain required.

**Documentation, migration and limits.** The issue guide documents supported
profiles, fixed bounds, preservation and recovery; contributor guidance explains
fixture provenance and the separation between metadata and native readiness.
The error reference links catalog recovery to that guide. Catalog evidence and
localized communication contracts are updated together. Existing SDK catalogs
need no version/configuration migration; extension metadata remains intact.
Repository-selected schemas are explicitly unsupported by this installed writer
and remain blocked pending a reviewed compatible adapter. The disabled-by-default
opt-in, no-deployment policy, remote branch ownership and human approval gates
are unchanged. Rollback restores the prior visibility/compatibility defect;
retained data and historical publication are never rewritten by this fix.


### Nested catalog specification links — #768 (2026-10-29)

**Observed defect and intentional contract.** The portable validator accepts
nested regular SDDs, but the catalog renderer previously kept only their
basename. For example, `specs/group/example.md` incorrectly linked to
`./example.md`. Both the primary-SDD table and companion evidence links were
affected; equal filenames in separate groups could silently select the wrong
contract. See [#768](https://github.com/vypdev/copilot/issues/768).

The generated `specs/CATALOG.md` MUST preserve the full path after `specs/` in
all primary and companion specification links. Root-level links MUST remain
compatible, and other evidence MUST retain its repository-relative `../` target.
Registered metadata, source files, titles, companion counts and ownership MUST
remain unchanged. This corrects the existing supported layout contract; it adds
no new layout policy or status/readiness semantics.

| Registered path (example) | Catalog-relative target |
|---|---|
| `specs/example.md` | `./example.md` |
| `specs/group/example.md` | `./group/example.md` |
| `specs/other/example.md` | `./other/example.md` |
| `docs/guide.mdx` | `../docs/guide.mdx` |

Text equivalent: remove the leading `specs/` from specification targets and
retain the remaining directory path; other evidence remains relative to the
repository root. Equal basenames in different directories stay distinct.

**Architecture, configuration and safety.** The existing pure `renderCatalog`
and `renderPathLinks` functions own this presentation mapping. Validation,
filesystem containment, unique ownership, publication allowlists, immutable
revisions, state, adapters and permissions keep their existing responsibilities.
No configuration or schema field changes. Existing invalid catalogs continue to
fail through the same validation/recovery path; this renderer does not admit new
files or read paths. Existing architecture and specification contracts remain
executable gates.

**UX, recovery and compatibility.** The generated Markdown table and evidence
map keep their labels, ordering and companion counts. Their links now open the
intended nested SDD; for example `[Example](./group/example.md)`. No new pending,
blocked, partial, failure or complete operation state, notification, localization
string or interaction is introduced; existing gate/CLI states apply unchanged.
Regenerating the catalog repairs existing flattened links without moving source
files or changing metadata. Rollback reverts rendering without a data migration;
previously generated nested links would again require repair. Automated target
resolution covers this static-link correction; no new manual UI flow is claimed.

Allocate **seven additional distinct cases** in
`portable_specification_catalog.test.ts`: root primary, nested primary, nested
primary plus companion, equal basenames in separate directories, deeply nested
primary, root primary with an equal-name nested companion, and unchanged
non-specification evidence links. The six specification fixtures MUST pass the
real catalog validator, assert exact table/evidence targets, and resolve every
rendered relative target to an existing regular file in a temporary repository.
Five nested cases fail before the fix; root and non-spec controls stay green.
All existing unsafe-path and symlink cases remain required. Fixtures use regular
files and execute no consumer toolchain. Existing global/module coverage limits
remain mandatory.

**Traceability and DoD.** The seven renderer cases cover the mapping and
compatibility requirements; the existing repository-catalog and branch-sync
suites cover generated-output and integration compatibility. Documentation in
`docs/development/specifications.mdx` explains nested links and regeneration;
`docs/issues/pre-branch-sdds.mdx` retains layout/support and recovery guidance.
Catalog metadata/evidence and its generated view are updated with this change.
Acceptance requires all seven cases, unchanged path/security tests, branch-sync
checks, specification generation/validation, typecheck/lint, documentation and
workflow contracts, generated bundles and package smoke, required CI coverage,
platform checks and exact-head review without unresolved findings before merge.
No unresolved design decision or new operator permission blocks this fix.


### Safe portable catalog publication — #771 (2026-10-29)

**Observed defect and evidence.** The [reported generator defect](https://github.com/vypdev/copilot/issues/771)
is reproduced with the actual exported portable validator at base
`a0ddd1ef8a4edaafe77fb690b5d9d1d37bca09e2`: a valid synthetic catalog with
`specs/CATALOG.md` linked to an owned sibling sentinel returns no validation
errors, prints a generation success receipt, and overwrites that sibling.
The reproduction creates and removes one temporary parent; no real consumer,
account data or user file is read or modified. This is a destination-publication
fault, separate from nested link rendering and catalog profile admission.

**Intentional requirements.** Catalog generation MUST accept a missing output or
an existing regular file in real repository directories. It MUST reject an
observed symlink, dangling link, directory or other nonregular output before
publication. Every destination-directory component MUST be a real directory.
A check followed by an ordinary pathname write is insufficient: parent or leaf
replacement MUST NOT redirect writes through a link to an external target.
Concurrent creation of a new output MUST win over this generator's create attempt.
A late link substitution at atomic replacement may itself be replaced, but its
target MUST remain untouched and the resulting catalog MUST be this operation's
regular file. Existing hard-link aliases MUST retain their prior bytes.

Read-only validation MUST likewise reject a linked index and verify the opened
file identity before consuming its data. Normal catalog validation, status,
readiness, evidence containment, unique ownership and nested-link rendering
remain unchanged. No new input, service, permission or migration is introduced.

```mermaid
flowchart LR
  A[Validate catalog] --> B[Pin real root and specs directory]
  B --> C[Inspect output and create exclusive temporary file]
  C --> D[Write and verify route and file identities]
  D --> E{Output existed?}
  E -->|yes| F[Atomic directory entry replacement]
  E -->|no| G[Atomic no-replace creation]
  F --> H[Verify result and clean owned temporary file]
  G --> H
  H --> I[Restore working directory and emit PASS]
```

Text equivalent: keep the operating-system directory fixed, prepare the output
privately, verify identities, publish one complete regular file without following
a destination link, clean only owned temporary data, then report success.

**Architecture and bounds.** The bundled infrastructure module
`specification_catalog_publication.cjs` owns fixed-name catalog I/O. The existing
validator retains parsing, policy validation and rendering. The publication
helper uses Node built-ins and the existing native directory-pinning pattern
from `setup_verification_action.ts`; Node has no portable `openat`. Its critical
section is synchronous, invokes no repository code, uses only single-component
relative operations after directory entry, and restores the original cwd by identity when still addressable or already
pinned. An unavailable/replaced caller directory fails without a success receipt.
Directory descriptors bind metadata while entering; the OS cwd then retains the
directory through POSIX renames or prevents its rename on Windows. Route/inode
checks detect observed relocation and replacement. Unsupported identity or I/O
operations fail closed. No process-wide cwd change may span an await.

The sibling temporary name uses a fresh UUID, exclusive creation and initial
mode 0600. Publication keeps its descriptor open through cleanup to prevent inode
reuse, honors the caller's umask for new files and existing ordinary permission
bits for replacement, and never removes a foreign entry at the temporary name.
If the first descriptor stat fails after exclusive creation, cleanup MUST make
one bounded identity-recovery attempt while that descriptor remains held. A
recovered identity permits only matching owned-entry removal; generation still
fails. Two failed stats, or failed cleanup inspection/unlink, MUST emit a cleanup
diagnostic naming the host-generated UUID entry before descriptor close and cwd
restoration. Preserve unverifiable/foreign entries and require ownership inspection
before manual cleanup. A secondary close/restore failure cannot suppress an
already emitted cleanup notice. No automatic delete is authorized by a filename
alone, and no retained entry is reused on the next invocation.

Existing outputs use atomic rename; missing outputs use atomic no-replace hard
link creation. Parent pinning prevents either operation from following a swapped
parent. Read-only opening checks type, identity and metadata before data access.
No arbitrary destination path or callback is a public option. The isolated
portable-copy fixture includes validator, path policy and publication module;
normal CLI/Action bundles include the same dependency closure.

**UX, failures and recovery.** A successful generator keeps its current single
`specification catalog generation: PASS` receipt after publication and cleanup.
A stale ordinary index still reports the existing regeneration instruction.
Unsafe or changed output access returns nonzero, prints a fixed actionable
English CLI diagnostic and emits no success receipt. An incomplete cleanup also
prints its host-generated UUID basename and an ownership-inspection next step; no
repository content, arbitrary pathname or raw filesystem exception is exposed. Inspect
links/collisions, concurrent changes, capacity and permissions before rerunning.
The same current generation command retries from fresh metadata. The operation
adds no background job, notification, provider write or stored review state.

Pre-publication write/open/rename failures preserve the old catalog; external
link targets are never changed. A route change or another writer after atomic
publication can invalidate the success claim even though the originally pinned
directory received the complete output. In that case inspect both locations and
regenerate; no rollback of another writer's file is attempted. Cleanup removes
only an entry still matching this operation's held descriptor. Foreign temporary
replacements are preserved. This guarantees atomic file visibility, not an OS
sandbox or a full power-loss transaction. Rollback reverts the module and main
integration together; source metadata needs no conversion. Vendored installations
must adopt the complete matching source dependency set or updated bundles.

Allocate **40 additional distinct native cases**, exclusively in
`specification_catalog_publication.test.ts`:

| Area | Cases | Executable acceptance |
|---|---:|---|
| Supported creation, regeneration, portable copy and hard-link alias | 4 | exact output, ordinary modes, successful read validation, preserved external alias |
| Existing unsafe destination or parent | 5 | internal/external/dangling links, directory collision, linked specs parent; nonzero, no success, retained targets |
| Publication races | 11 | early leaf swaps (2), directory entry race (1), open/metadata parent replacements (2), pre-open parent swap (1), new output winner (1), pre-publication regular edit (1), final leaf substitution (1), substituted temporary link (1), post-publication winner (1) |
| I/O failure and ownership-aware cleanup | 5 | metadata/write/open/rename failure and foreign temporary replacement preserve other data |
| Read-only link and identity races | 5 | observed link, pre-open replacement, post-open link, post-stat edit and post-read edit; no unverified success |
| Caller directory restoration | 2 | keep its pinned inode after rename; reject a replacement at its original path |
| Invalid catalog | 1 | no output or temporary publication |
| Independent directory metadata mismatches | 2 | real owned directory/link metadata exercises fail-closed guards even where the OS prevents renames |
| Post-creation identity and cleanup failures | 5 | bounded stat recovery; persistent stat failure with/without foreign replacement; cleanup stat/unlink failure is explicitly disclosed |
| **Total** | **40** | no double counting with prior amendments |

The original 19-case candidate has 14 failures before the fix; later cases cover
additional native boundary and packaging risks. Three post-creation stat cases
also fail against initial PR head `2252127de6040a7a2c5f0a12cbf93733ca115a65`,
proving the review-reported cleanup gap before its correction. Fault injection changes actual
filesystem entries at the boundary; it does not execute consumer strings. CLI
fixtures run Node against the actual exported main in fresh temporary repositories.
Windows directory-rename denial is a successful OS prevention of that attack,
not skipped verification; unsupported file-symlink capability follows the suite's
existing explicit platform capability convention. All source and outside sentinels
are test-owned. These cases do not claim a real consumer setup/deployment run.

**Traceability and DoD.** The new suite maps to the table above; existing portable,
repository-catalog, pre-branch and branch-sync suites retain compatibility checks.
Explicitly collect the new CJS helper in mandatory Jest coverage and enforce
95% lines/statements and 90% branches/functions for that module. Keep every
existing global/module budget unchanged. Also measure native V8 coverage of CLI
subprocesses, retaining source/hash/result receipts and disclosing unexecuted
platform-only or defensive branches. Update development documentation, catalog code/test evidence and generated
catalog. Acceptance requires focused/native tests, architecture, typecheck/lint,
all documentation/workflow/specification contracts, generated bundles/package
smoke, exact-head CI and every platform check, plus complete review with no
unresolved findings before merge. No new operator authorization is required.

### Truthful proposed SDK capability bootstrap — #777 (2026-10-29)

**Problem and observed evidence.** The SDK version-1 catalog already recognizes
`proposed`, but its filesystem validator, immutable profile reader and new-entry
parser require implementation paths even before implementation exists. The
authorized, read-only reproduction of the snapshot cited in
[issue #777](https://github.com/vypdev/copilot/issues/777) contains eleven proposed
capabilities and produces exactly 33 errors: empty entrypoints/code/tests for
each entry. Its specification and documentation files exist. Draft validation
and planned acceptance inventories are not executed application evidence.

**Contract and readiness.** `proposed-sdk-R01`: every SDK path field MUST remain
an explicitly present array. Only `entrypoints`, `code` and `tests` MAY be empty
for `status: proposed`; workflows retain their existing optional cardinality.
Specifications and documentation remain nonempty. Implemented, as-built and
deprecated entries retain their complete evidence requirements. All supplied
paths still require the existing role boundary, normalized contained regular
file, no-symlink, uniqueness and ownership checks. An empty array is absence of
implementation evidence; a missing/null field or a nonexistent supplied path
is invalid, including in a proposed entry.

`proposed-sdk-R02`: the filesystem validator, immutable reader, doctor and new-entry
parser MUST use the same pure cardinality policy. Analysis guidance MUST allow
truthful empty implementation arrays and prohibit fabricated source, wrapper
tests or documents substituted for implementation. Existing extension metadata,
requirements, blockers, status, dates and readiness MUST be preserved by SDK
round trips. No native-profile adapter or schema migration is added.

`proposed-sdk-R03`: structural acceptance MUST NOT set an SDD to Ready for
implementation, promote a capability to implemented, erase blockers or imply
that planned tests executed. Existing clarification, SDD consistency, case/budget
traceability, immutable evidence, allowed-diff, publication and branch checks
remain mandatory. The normal eligible feature flow reviews its own contract
before implementation; catalog acceptance alone establishes none of that work.

**Supported initialization and transition.** `proposed-sdk-R04`: a maintainer
uses the enabled documentation Issue Form for the initial standard, template,
prospective SDDs, documentation and version-1 proposed catalog. They start it
with in-progress and use the exact Action-owned branch. Its existing exemption
from the feature gate allows prerequisite documentation to be reviewed without
disabling the gate or creating fake source. Merge those reviewed prerequisites
through the normal PR lifecycle, then start the feature issue and its ordinary
clarification/publication flow. A source-vendored SDK uses the matching reviewed
validator, publication helper and path policy in their original layout; its
existing Node generation/validation entrypoint requires no application package.
An older installed validator must be upgraded through the reviewed SDK/Action
installation route, never patched or bypassed in a consumer to manufacture green.

```mermaid
flowchart LR
    E[Empty product repository] --> D[Action-owned documentation branch]
    D --> P[Draft SDDs and proposed catalog with absent implementation arrays]
    P --> V[Structural validation and reviewed prerequisite PR]
    V --> G[Ordinary feature clarification and verified SDD publication]
    G --> I[Implement and execute meaningful tests]
    I --> R[Review real evidence paths and implemented status]
```

Text equivalent: bootstrap the reviewed documents through the existing
documentation workflow, validate truthful proposed metadata, then follow the
normal feature gate. Add real implementation evidence as it exists and promote
status only with the corresponding review. A failed or interrupted preparation
retains its documents and blockers and retries the same normal workflow.

**Visible content and recovery.** `proposed-sdk-R05`: an empty proposed
implementation field renders **Not yet implemented (proposed capability).**
in the generated evidence map. Empty workflows retain their current
not-applicable message; existing populated evidence links are unchanged. For
example, a proposed payments SDD with entrypoints/code/tests empty shows its
specification/documentation paths, the explicit absence message and its recorded
date. That date records the reviewed metadata/document snapshot, not test
execution. Invalid/missing fields keep their actionable field diagnostic; users
restore the required array or supply real contained files, regenerate and retry.
Unsupported native profiles retain their existing compatibility recovery and
byte-preservation behavior. No new comment, notification, locale field, config
flag, permission, workflow or runtime is introduced.

**Numeric budget, coverage and executable acceptance.** Before implementation,
reserve at least **34 distinct additional cases**; existing cases do not count
again:

| Area | Minimum | Observable behavior |
|---|---:|---|
| Pure cardinality and immutable SDK views | 12 | Three proposed omissions and strict status/field alternatives; arrays remain required |
| Real filesystem and transition | 8 | All-proposed/mixed repositories; missing/unsafe/linked paths, ownership, required docs/specs and real evidence transition |
| SDD planning and publication | 6 | New proposed entry, rejected promotion, update/companion/new scratch writes and metadata retention |
| Generator/validator entrypoint | 4 | Generate, read-only validation, stale output and invalid evidence without false success |
| Generated UX and documentation | 4 | Explicit not-implemented state, retained workflow semantics, populated links and executable bootstrap guidance |
| Recovery registry | 1 | Required closed-variant matrix covers the new EN/ES retained-state contract |
| **Total** | **35** | Deterministic, owned fixtures; no consumer mutations or claimed live application acceptance |

Collect the previously unmeasured CJS path policy and catalog validator in the
mandatory root coverage run. Enforce 100% statements/branches/functions/lines
for the pure path policy and immutable compatibility reader, and 95% statements/
lines plus 90% branches/functions for the catalog validator, doctor policy and changed gate use
case. Retain every prior global/module budget. CLI/root-shape/error cases that
close the old coverage gap must test meaningful observable outcomes.

`proposed-sdk-R06`: the original immutable consumer snapshot MUST fail before
the correction with its 33 absent-evidence errors, then validate unchanged with
zero errors under the corrected SDK. It remains proposed with the same decoded
readiness/blockers/metadata; this proves catalog compatibility, not consumer
implementation or live gate readiness. Owned scratch repositories cover actual
SDD allowlisted writes and real Node generator/validator invocation. Update this
owner, the canonical standard's bootstrap guidance, both specification guides,
catalog evidence and generated index together. Map R01/R02 to policy/reader/CJS
fixtures, R03/R04 to gate and scratch publication fixtures, R05 to generator/guide
contracts and R06 to the immutable reproduction receipt. Complete focused and
full coverage, extension/package/build/web/types/lint, documentation/workflow/
specification contracts, Graphify, normal commit hooks and fresh exact-head CI,
all platforms, Codecov diff audit and complete review without active findings
before the authorized develop merge. No release or consumer update is implied.

**Executed focused evidence.** The change adds 59 distinct cases: 32 catalog/
immutable-view/filesystem/transition cases, 14 entrypoint/rendered-guide cases,
seven doctor cases, three gate cases and three real Git scratch-publication
cases. The initial focused run has seven genuine failures and 25 passing cases;
the corrected core and workflow groups pass 455 tests with one existing platform
skip. The shared path policy and immutable reader have 100% all metrics. The
previously unmeasured CJS validator has 100% lines/functions, 97.70% statements
and 94.73% branches in the focused run; the full run and strict new budgets remain
mandatory.

The nineteen fetched reference files from the issue's immutable consumer
snapshot match their GitHub Git blob SHA and remain byte-identical (SHA-256
447871dcfa8d8c32f016ed717f1baccfd569ab0a4fce2e347ad00a5921340e9c).
The unchanged validator initially reports exactly 33 missing implementation-array
errors; the corrected validator reports zero. All eleven capabilities remain
proposed and all retained readiness facts still say Draft/absent implementation/
changes disallowed. No consumer application command, implementation acceptance,
feature gate or remote mutation is claimed by that structural reproduction.

The complete local run passes 794 suites and 14,793 tests with the same 35
existing platform skips. Coverage is 97.31% statements, 95.05% branches, 97.96%
functions and 98.09% lines; every previous and new module budget passes. Doctor,
the shared path policy and compatibility reader each reach 100% all metrics.
The gate retains 98.14% statements/98.68% lines/97.56% functions/95.42% branches;
the CJS validator retains its focused 100% lines/functions and 97.70% statements/
94.73% branches. Fresh remote gates remain required before merge.

## Navigable accepted catalog paths — #782 (2026-10-30)

The shared renderer accepts a repository file such as `specs/foo).md` but emits
an unescaped Markdown destination that ends before that filename does. The same
defect affects the primary table link, companion SDDs and every evidence role.
The complete product/SDD scope and the existing path policy remain authoritative;
rejecting valid names or dropping entries is not a repair.

catalog-link-R01: percent-encode each validated repository-path segment for its
Markdown destination, including parentheses, spaces, Unicode, literal percent
signs and fragment-like characters. Preserve slash separators, the full nested
specification path after `specs/`, and the existing `./` versus `../` catalog
base. Use the same UTF-8 representation as Node filesystem paths, including
replacement of unpaired UTF-16 surrogates. Encode literal percent signs exactly
once so URI-looking names still
identify their real files. Primary and evidence links share this mapping.

catalog-link-R02: display path labels literally, including accepted backticks,
using unambiguous CommonMark code-span delimiters. Preserve ordinary labels,
ordering, companion counts, metadata, ownership and readiness. No new state,
notification, configuration, path allowance, consumer command or permission is
introduced. This is pure rendering; containment, traversal, symlink and regular
file checks remain mandatory and unchanged.

| Registered example | Catalog destination |
|---|---|
| `specs/nested/foo).md` | `./nested/foo%29.md` |
| `specs/(owner).md` | `./%28owner%29.md` |
| `docs/guide #1.md` | `../docs/guide%20%231.md` |
| `docs/literal%20.md` | `../docs/literal%2520.md` |

Text equivalent: render a URI for the complete original file path, with every
path separator retained and delimiter characters encoded within each segment.
Parsing the resulting Markdown and decoding its destination once must resolve
to that same contained regular file. Displayed path text remains the original
value. Regenerate an existing catalog with the normal SDK commands to repair
its links; no source-file move or metadata migration is required.

Reserve **17 distinct additional cases before implementation**: twelve
temporary-repository navigation variants covering unmatched/balanced parentheses,
nested paths, spaces, Unicode, hashes, literal percent sequences, brackets,
backtick runs, apostrophes and exclamation marks; two code-span boundary cases;
one accepted evidence-name case with an unpaired UTF-16 surrogate, and two public
generation/validation entrypoints, including a matching standalone
three-file SDK with no consumer package. Use the real pinned CommonMark reference
parser as a development-only dependency. Inspect its AST links and literal code
labels, then resolve destinations against actual files; regex extraction or raw
string equality alone cannot establish navigation. Preserve all existing unsafe
path, alias, publication, proposed-entry and branch-sync regressions.

The renderer's new executable lines require 100% exact-base diff coverage; the
existing validator 95/90 and all project/module budgets remain unchanged.
Update this owner, catalog evidence, developer/support documentation and generated
artifacts together. Run specification generation/validation, focused parser and
entrypoint tests, full coverage/acceptance, package/build/web/type/lint and native
platform gates, then complete exact-head review without active findings before
the authorized develop merge. This validates catalog navigation, not consumer
application execution or readiness.

The syntax reference is [CommonMark links](https://spec.commonmark.org/0.31.2/#links)
and the AST oracle is the [CommonMark JavaScript reference implementation](https://github.com/commonmark/commonmark.js).

Local verification for #782: the unchanged renderer first failed 12 of the 17
new navigation cases; the repaired renderer passes all 17 and all 154 focused
compatibility cases. Full serial coverage passes 799 suites and 14,948 tests
with 35 pre-existing skips, all existing budgets, and 98.10% lines/97.33%
statements/97.97% functions/95.10% branches. The shared validator reaches 100%
lines/functions, 97.81% statements and 94.96% branches. Extension verification
passes 267 tests with 100% all metrics. The setup ledger remains 336/350 passed
with its 14 explicitly open existing cases. Exact-head remote platform checks,
diff coverage and a complete review without active findings remain merge gates.

## Complete specification discovery without following links — #804 (2026-10-30)

**Observed defect and scope.** At develop `adf86815783f72a6d85a18ce5d27db680ff37e4b`,
the standalone validator rejects an ordinary unregistered Markdown SDD but
silently omits unregistered file and directory symlinks from its discovery walk.
An owned disposable reproduction also gets a successful standalone validation.
Registered symlinks are already rejected. This correction concerns catalog
completeness; the former discovery does not follow links or execute their targets.

discovery-R01: every symbolic-link entry encountered below the ordinary `specs/`
directory MUST produce an explicit unsupported-path diagnostic without following
the link, reading its target, or recursing into it. Internal, external, dangling
and cyclic links follow the same rule. All names and extensions are included:
determining whether an unknown target is a directory must not require following
it. Root `README.md`, `_template.md` and `CATALOG.md` exclusions continue to apply
to ordinary files; ordinary non-Markdown files remain excluded. Registered and
unregistered nested ordinary SDDs retain their existing ownership rules.

discovery-R02: `validateCatalog` MUST retain its error-array contract, collect
discovery diagnostics and reject incomplete discovery. The exported
`discoverSpecificationFiles` helper retains its sorted-array result for supported
trees and MUST throw an explicit diagnostic for unsupported discovery instead of
returning an apparently complete partial list. A private filesystem scan owns
file enumeration and diagnostics; no domain/provider dependency, public option,
new package or fourth standalone SDK file is introduced.

discovery-R03: actual generation and validation entrypoints MUST return a failing
exit status, omit `PASS`, and leave the existing generated catalog and link
targets unchanged when discovery is unsupported. Generation validates before its
existing atomic publication boundary. The same behavior applies to the matching
three-file standalone SDK without an application package. No automatic deletion,
conversion, consumer toolchain invocation or remote mutation is permitted.

```text
catalog command -> inspect ordinary specs tree -> unsupported link: reject
                                          -> supported files: ownership checks
                                          -> render and safely publish/compare
```

Text equivalent: both commands inspect the same ordinary tree. A link blocks
before publication or successful validation; supported files continue through
the existing catalog and publication checks.

**User flow and recovery.** The CLI remains synchronous with no new progress
notification. Pending means the command is inspecting the tree. A blocked command
shows a relative path and one recovery action, for example:

```text
specs/alias.md is an unsupported symbolic link. Replace it with ordinary repository files before retrying specification catalog validation.
```

The maintainer replaces the link through normal reviewed repository work,
registers any resulting SDD, regenerates the catalog and retries the same command.
The existing catalog remains available after failure; there is no new partial
publication state. Success retains the existing `generation: PASS` or
`validation: PASS` content and capability count. Existing read-only doctor and
gate consumers receive the same validator failure without gaining bypass or
publication authority. CLI diagnostics retain their existing English text
contract; the relative path and plain text carry meaning without color, HTML or
a diagram. No issue comment, check schema or localization key is added.

**Compatibility, security and operations.** No catalog schema, readiness state,
configuration, default, permission or branch policy changes. Previously ignored
links now block the next validation, including an in-flight draft; historical
commits are not rewritten. Never resolve targets to decide whether to ignore a
link. Existing containment, regular-file, ownership, supported-profile and atomic
publication checks remain mandatory. Race hardening beyond the existing
filesystem checks is outside this bounded correction. Rollback restores the
prior reviewed SDK, including its known omission; it cannot certify the links.

**Numeric budget before implementation.** Reserve **20 distinct additional cases**:

| Area | Cases | Observable requirement |
|---|---:|---|
| Real file links | 6 | Internal/external/dangling at root and nested paths; R01 |
| Real directory links | 4 | Internal/external/cyclic/dangling without recursion; R01 |
| Reserved root names as links | 3 | Ordinary-file exclusions cannot hide links; R01 |
| Supported-tree controls | 2 | Ordinary exclusions and nested registration; R01/R02 |
| Actual CLI entrypoints | 2 | Generate/check reject file/directory links without publication; R03 |
| Exported discovery helper | 1 | Supported sorted result and explicit incomplete-discovery failure; R02 |
| Isolated three-file SDK | 2 | Real generate/check failure without an application package; R03 |
| **Total** | **20** | No case counted twice |

Use owned temporary files and targets only. Follow the established Windows
file-symlink privilege probe; directory junctions remain executable platform
controls. Preserve honest platform skips rather than substituting a mock for
filesystem evidence. New executable lines/branches require full focused and
exact-base patch coverage; the existing validator 95/90 and all repository/module
budgets remain enforced. Real generation/validation failures must preserve
sentinels and existing output, and must never read the target directory.

Update this owner, catalog evidence/index, `docs/development/specifications.mdx`
and `docs/issues/pre-branch-sdds.mdx` together. Complete focused regression and
coverage, specification/docs/workflow/type/lint/package/build checks, Graphify,
normal commit hooks and exact-head CI, all three native platforms, Codecov audit
and complete review without active findings before the authorized develop merge.
The upstream API reference is [Node.js Dirent symbolic-link classification](https://nodejs.org/docs/latest-v24.x/api/fs.html#direntissymboliclink).

Local execution for #804: all 20 new cases ran against the unchanged validator;
18 reproduced the omission and two supported-tree controls passed. After the
correction, all 174 catalog regressions pass. The validator reaches 100% lines/
functions, 97.91% statements and 95.10% branches, with zero uncovered statements
or branches intersecting added source lines. Four related doctor, branch-sync
and workspace suites pass 115 tests with one existing platform skip. Fresh
full-hook and remote gates remain required; these owned fixtures do not claim
consumer application execution or adoption.

### Missing catalog in the trusted revision — #808 (2026-10-30)

The existing Git adapter reads the pinned catalog before its typed profile
validation. An absent catalog therefore becomes generic workflow.failed and
transient retry guidance. An owned Git reproduction confirms that absence at
an existing commit and a missing Git object both currently produce Error 128;
localized stderr cannot safely distinguish them. Read-only consumer evidence
independently confirms the configured catalog is absent at its trusted commit;
its unmerged documentation proposal and mutable failure card are separate facts.

trusted-catalog-R01: the adapter MUST confirm catalog absence through a successful
immutable Git tree lookup rooted at the validated commit, before loading it.
A failed object/read/provider operation MUST retain its original failure class.
Working-tree/candidate copies cannot replace this source. Existing catalog
profile/malformed-data handling and missing template/standard failures retain
separate semantics. Only the fixed specs/catalog.json path enters the new
missing-catalog diagnostic; no repository text or raw Git output is copied.

trusted-catalog-R02: use a frozen typed missing-catalog fact carrying a validated
immutable SHA. Map it to configuration.unsupported and the operand-free recovery
sdd-catalog-missing-trusted-source. Before publishing one owned status card,
recheck issue body/title and the actual source reference, including an existing
linked branch. Missing freshness, a moved source or failed publication stays
blocked and preserves newer status and the original error. No model analysis,
branch/specification publication, catalog initialization or readiness bypass is
permitted by this diagnostic.

```text
immutable commit -> bounded catalog tree lookup -> missing catalog fact + SHA
 -> independent issue/source freshness -> owned blocked card -> reviewed
 prerequisite merged/synchronized -> new trusted revision -> normal gate
```

Text equivalent: prove absence at the pinned source, publish only fresh closed
facts, and retry through the normal gate after the prerequisite reaches the
trusted source. The domain owns the typed fact; the Git adapter owns object
lookup; the use case maps semantics and freshness; static EN/ES catalogs and the
existing renderer/upsert own presentation. Existing type/architecture, catalog,
localization and workflow checks enforce those boundaries. No new port, setting,
permission, credential, storage schema, repair budget or external provider integration is added.
The existing read-only source-revision port supplies the freshness check.
The existing 16,000-character card limit and whole-card locale fallback remain.

Representative card:

> ## Specification preparation is blocked
>
> **Impact:** specs/catalog.json is missing from the trusted source; model
> analysis has not started.
>
> **Action:** Review and merge the prerequisite through the enabled documentation
> workflow. Update the displayed trusted source through the normal managed-branch
> workflow and retry this same issue after the source changes.
>
> **Retained state:** Answers, any linked branch and published specifications are
> retained; this attempt published no specification or branch.
>
> **Technical details:** configuration.unsupported; correlation reference;
> trusted revision aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; originating run.

Pending/complete analysis, cancellation and successful recovery use the existing
surfaces. An unchanged missing source remains blocked; provider failure retains
its existing recovery. A moved issue/source withholds an obsolete card. A later
reviewed valid source resumes the same issue and keeps historical answers/state.
Normal package adoption delivers the diagnostic; rollback reverts the typed
mapping and copy together without changing repository/catalog state. Source SHA
is technical evidence, not an approval or branch-creation authority.

Reserve **35 distinct additional cases before implementation**:

| Area | Minimum | Behaviors |
|---|---:|---|
| Domain fact | 6 | Immutable source, canonical SHA, invalid/missing/non-string provenance without coercion |
| Git adapter | 10 | Confirmed absence, candidate copy, valid regular catalog, malformed catalog, missing support files, unknown/tree/blob objects and non-file catalog |
| Application/recovery | 9 | Fail before model/publication, replay, source/issue races, retained branch, Spanish/foreign marker, unavailable freshness, genuine provider failure, reviewed-source recovery, publication failure |
| Presentation/security | 9 | EN/ES cause and SHA, invalid provenance, mutually exclusive diagnostic kinds, withheld untrusted recovery operands |
| **Total** | **34** | No double counting with existing SDD cases |

Keep unchanged global/module floors, 100% new pure-fact coverage, and fully hit
added statements/branches. Acceptance requires RED absent-catalog diagnostics,
all cases, full hooks, types/lint, build/package smoke, documentation,
specification/catalog generation and validation, Graphify, exact-head CI/Codecov,
three native final-cleanup footers and complete review without active findings
before merge. Update docs/issues/pre-branch-sdds.mdx, error-reference recovery,
this owner and the catalog evidence/index together. No material decision remains
open. The immutable lookup follows the official
[git-ls-tree contract](https://git-scm.com/docs/git-ls-tree).

The budget includes four additional provenance cases before implementation:
terminal line breaks, exact-length non-hex text and non-string renderer input.
A hexadecimal revision must have exactly 40 characters, including at end of input.

Before extending the existing closed-recovery registry matrix, reserve one
additional case (35 total). Its completeness assertion intentionally rejects a
new recovery ID without matching English/Spanish retained-state coverage.

Executed local evidence: the 35 reserved cases pass within seven suites containing
395 passing tests and one pre-existing platform-only skip. The new domain fact
and both message catalogs/status renderer have 100% statements, branches,
functions and lines. The focused changed-module group passes 94.57% lines and
92.01% branches; these are focused observations, not the full-repository coverage
certificate. No added runtime statement or branch is uncovered. The independent
owned Git probe now emits the typed missing-catalog fact with its actual commit,
while an unknown Git object remains Error 128. Actual EN/ES renderer previews
include that source SHA and no raw Git command. No consumer code or live issue
was executed or published by these probes. Keep full hooks and fresh remote
merge gates separate and mandatory.

## Accepted catalog titles as literal text — #820 (2026-10-31)

**Observed defect.** An owned reproduction against validator SHA256
`d79519d7257cb1ba7fdbbe273de0951a2beea58f388301285b6cbcaf72de771f`
passes catalog validation for a title containing a newline, a heading and a
link. Parsing the generated catalog finds the additional heading and external
destinations. The primary-SDD link label and the evidence heading are distinct
affected contexts. This establishes document-fidelity impact, without evidence
of execution or a privileged operation. The original reproduction uses only
ordinary owned temporary files; no consumer is modified or executed.

catalog-title-R01: render accepted capability titles as literal inline text in
both primary/companion table link labels and evidence headings. Collapse CR/LF
runs to a single display space and encode ASCII punctuation as numeric character
references. Markdown delimiters, entity-looking strings, links, images, HTML,
reference definitions and trailing heading markers remain title text; they MUST
NOT introduce document structure or destinations. Ordinary and multilingual
titles remain readable under normal renderer whitespace rules. Preserve the
original title string and complete source catalog JSON.

catalog-title-R02: preserve capability IDs, metadata, ordering, companion counts,
primary/companion/evidence destinations and all ownership/readiness/status rules.
Do not restrict accepted title forms, change the SDK schema, broaden path
allowances or modify consumer sources as a workaround. Existing path containment,
no-follow discovery/publication, regular-file and fixed size bounds remain
mandatory. Presentation expansion must use the existing bounded publication
path and never bypass its errors or truncate silently.

```text
author title in catalog.json -> ordinary validation -> literal title rendering
 -> bounded atomic CATALOG.md publication -> inspect table/evidence map
```

Text equivalent: validation continues to accept the existing title data; only
the generated presentation treats punctuation and line breaks as display data.
The authored catalog and navigation targets remain unchanged.

| Accepted title content | Generated presentation |
|---|---|
| `Café 東京 العربية` | Same readable multilingual text |
| A newline followed by a heading marker | One inline title with a display space |
| Markdown link/image or HTML syntax | Visible literal title text; no added link/image/HTML |
| Backticks, pipes, emphasis, entity references or closing hashes | Literal characters in both contexts |

The existing pure renderer in the shared CJS validator owns the formatter; the
application/SDK entrypoints and publication adapter retain their responsibilities.
No new dependency, fourth standalone SDK file, provider call, permission, setting,
state, localization catalog or notification is introduced. Normal invalid-input,
blocked publication, partial-I/O and retry/recovery behavior remains unchanged.
Regenerate with the matching reviewed SDK to repair an index; rollback restores
the previous formatting defect without a metadata migration or provider change.

Reserve **20 distinct cases before implementation**:

| Area | Cases | Observable acceptance |
|---|---:|---|
| Parsed title presentation | 18 | Ordinary, multilingual, heading/link injection, nested links, images, HTML image/comment, code, emphasis/strike, pipe, entity-looking text, autolink/bare URL, CRLF/thematic break, CR/quote, LF/list, backslash/closing hashes and reference definition |
| Instrumented public generation/validation | 1 | Accepted adversarial source generates and validates, retaining source JSON and intended destinations |
| Matching standalone three-file SDK | 1 | Same behavior and companion navigation with no consumer package/dependencies |
| **Total** | **20** | No double counting; external renderer observations are separate evidence |

The real CommonMark AST MUST retain only the expected headings/destinations,
literal primary-link text and no title-induced HTML/images. Assert the unchanged
catalog object/file, not only a raw output snapshot. Run the new cases against
the unchanged validator first and retain the actual RED results. Preserve all
existing path, alias, size, symlink/discovery, proposed-entry, publisher and
branch-sync regressions. New formatter statements/functions and all added
runtime lines require 100% coverage; retain the existing validator 95/90 and
all project/module budgets without exclusions or relaxed thresholds.

An early owned encoding experiment passed 18 CommonMark cases and independent
GitHub Markdown API rendering: 18 tables, literal evidence headings, no injected
external destinations and no images. That experiment did not apply the source
fix. Corroborate the corrected actual renderer separately before claiming it
implemented. API rendering is read-only evidence, not browser execution or a
consumer adoption claim. The syntax basis is
[CommonMark character references](https://spec.commonmark.org/0.31.2/#entity-and-numeric-character-references),
whose decoded characters do not supply Markdown structure delimiters.

Update this owner, catalog test evidence/index, developer guidance and generated
bundles together. Acceptance R01 maps to the 18 AST cases and actual renderer
evidence; R02 maps to unchanged-source/navigation assertions, both entrypoints
and the retained path/publication suites. Require full normal hooks, focused
coverage, specification/docs/workflow/type/lint/build/package checks, Graphify,
exact-head CI/Codecov, all three native cleanup footers and complete review
without active findings before the normal authorized merge.

Local execution for #820: the unchanged admitted validator fails 16 of the 20
new cases; four already satisfy the CommonMark assertions. The correction passes all 20 new cases and
174 existing compatibility cases in eight suites. The shared validator reaches
100% lines/functions, 97.93% statements and 95.10% branches; local counters fully
hit the new formatter, statements and added branches. The existing publisher
budgets and canonical repository thresholds are retained. An initial compatibility
failure identified the generated index pending regeneration; final generation
and validation pass. The corrected actual renderer's 18-case Markdown is
byte-identical to the owned input already rendered independently by GitHub,
so the original API observation is reused by exact input equality rather than
claimed as a new API/browser execution. Full normal hooks and fresh remote gates
remain required before merge.

Four additional existing branch-sync suites pass all 83 compatibility cases.
Together with the eight renderer/SDK suites, this is 277 directed cases;
only the 20 title cases are new. No repository coverage configuration or
threshold was changed.

## Bounded structural repair feedback — #833 (2026-11-02)

**Status: implementation candidate; local validation passes, remote gates pending.** The existing
single format regeneration receives only a category. Live #853 attempts
41424962386, 41427304366 and 41430714761 exhausted it with one uncovered
requirement; 41428776516 failed derived-slot assembly. Rejected candidates are
unavailable: these observations do not identify their actual rows or prove a
particular model error. A complete supplied forty-case planning fixture passes
the unchanged parser; this is input-consistency evidence, not generated-output
or runtime acceptance.

sdd-feedback-R01: the existing sole size/format replacement MUST receive only
freshly normalized host validation facts: closed reason, host-owned phase,
closed check, numbered section, data-row ordinal and bounded numeric counts.
The original owner, issue decisions, immutable evidence, query/schema and limits
remain. Diagnostic facts describe a rejected candidate; they MUST NOT become
new requirements or authorize acceptance. Rejected Markdown, case/requirement
IDs, paths, raw messages and provider output remain excluded. Normalize again
at the repair boundary; malformed facts or reason disagreement fail closed.

sdd-feedback-R02: undefined requirement links MUST identify the first rejected
case row in section14. Uncovered goals MUST retain the existing section17
aggregate count and additionally identify the first uncovered section4 goal row
with expected1/observed0; do not invent an edge or expose its ID. Raw derived
slots MUST distinguish global occurrence count from visible standalone placement
in the required section using two closed checks. The same validator applies
before and after repair. Report a proven first failure, never an exhaustive
review. Every accepted candidate still passes the independent writer, native
freshness, exact linked-branch and verified-commit fences.

```text
candidate -> host structural rejection -> normalized ordinal/count feedback
 -> one complete same-owner replacement -> full assembly/writer validation
 -> unchanged publication fences, or retained answers and blocked status
```

Text equivalent: a valid first candidate bypasses repair. An eligible structural
failure supplies safe feedback to the existing one replacement; a repeated
failure publishes nothing. Provider/cancellation/workspace/catalog failures keep
existing identity and do not allocate a format replacement. Size and format
still share at most two total drafts. No new setting, permission, state schema,
model, timeout, prompt limit, retry budget or external API is introduced.
Domain code owns coordinates and normalization; application code owns the
bounded request; existing locale catalogs/renderers own technical presentation.
Existing architecture/import/raw-error guards remain mandatory. Only the closed
normalized metadata is new repair input; the earlier raw-diagnostic prohibition
continues to apply. Old complete drafts without slots retain their bytes.

Representative technical detail: “requirement-mapping; assembly; section14;
data row2; expected0; observed1.” For an uncovered goal, the aggregate remains
“section17; expected0; observed1” and the additional location is “section4;
data row2; expected1; observed0.” The current blocked card, impact/action/retained
state, run/correlation, EN/ES and locale fallback remain; new slot copy explains
count or visibility without disclosing candidate content. Existing pending,
partial publication, recovery/replay and complete states are unchanged.

Reserve **21 additional distinct cases before implementation**:

| Area | Minimum | Observable cases |
|---|---:|---|
| Pure coordinates | 8 | sdd-feedback-C01 and sdd-feedback-C02 undefined row in assembly/writer; sdd-feedback-C03 and sdd-feedback-C04 uncovered goal in both; sdd-feedback-C05 absent slot; sdd-feedback-C06 hidden duplicate; sdd-feedback-C07 wrong section; sdd-feedback-C08 fenced slot |
| Repair and security | 9 | sdd-feedback-C09 closed writer feedback/exact request; sdd-feedback-C10 native adapter and assembly feedback; sdd-feedback-C11 repeated failure; sdd-feedback-C12 extra outer data; sdd-feedback-C13 extra fact data; sdd-feedback-C14 reason mismatch; sdd-feedback-C15 mixed size/format ceiling; sdd-feedback-C16 provider identity; sdd-feedback-C17 cancellation identity |
| Publication compatibility | 4 | sdd-feedback-C18 and sdd-feedback-C19 validated assembly/writer repairs publish only through existing fences; sdd-feedback-C20 and sdd-feedback-C21 repeated assembly/writer failures never publish or add readiness |
| **Total** | **21** | Parameter rows count once per distinct behavior; no runtime proof is claimed yet. |

The repair/security cases map to sdd-feedback-R01; pure-coordinate and
publication-compatibility cases map to sdd-feedback-R02. Existing consistency, diagnostic,
locale, real-Git, replay, freshness and publication suites remain required.
Update this owner, catalog evidence/index, pre-branch SDD operator guide and error
reference together. The existing validators, full hooks, coverage budgets,
Graphify, build/package and documentation checks remain. Merge requires all
exact-head applicable technical checks, complete review without active findings,
correct live-base Codecov100% modified coverable lines with zero misses/partials,
and a specific final-SHA human protected-path decision if required. No release,
tag, deployment or browser permission change. Rollback removes additional repair
feedback/coordinates together; retained answers and published commits need no
migration. Live successful drafting is separate evidence, never inferred from
these deterministic tests. No material design decision remains open.

Local #833 execution: all 21 added cases pass; the unchanged source failed18
of them before the correction, while three compatibility controls already passed.
Full coverage passes844 suites/16,320 tests plus267 baseline extension tests
(all four extension metrics100%). Existing coverage budgets and the setup
ledger pass with14 previously open human acceptances. Every private consistency
helper call supplies explicit facts; the helper requires that fact rather than
an obsolete generic default. Current local LCOV includes branch-only mapped
lines and reports22/22 modified coverable lines fully hit against9d391572,
with zero misses/partials. All four changed runtime modules reach100% of
statements, branches, functions and lines. Official exact-head Codecov and
complete remote gates remain required. Live provider recovery remains separate.

## Issue #1215 — safe preparation failure classification (2026-12-17)

The #1214 companion SDD attempt exposed a `workflow.failed` card before any
draft or branch existed. A prior attempt had reported a specific, bounded
requirement-mapping failure. The later generic card did not establish whether
analysis, inventory, drafting, or validation failed. This correction restores
the existing blocked-preparation contract without changing branch admission,
the one-repair budget, or the selected immutable source.

The gate assigns a closed preparation phase before source loading, analysis,
inventory admission, drafting, validation, and final freshness checks. Its
presentation policy accepts only those fixed phase names. A typed agent schema
or unexpected response-length rejection becomes `provider.contract-invalid`;
the card includes the phase but never the schema path, rejected response, prompt,
or provider message. A format rejection already carrying a bounded validator
diagnostic becomes `validation.invalid-input` and shows that diagnostic. A
pre-draft rejection does not claim that automatic repair occurred. An unknown
failure retains `workflow.failed` and its correlation reference, but also shows
the last known phase so the operator can investigate the right step.

Representative blocked view: `Error code: provider.contract-invalid; Phase:
draft; Specific table facts are unavailable`. The next action is to inspect
the provider integration and linked run. The card states that this preparation
attempt published no branch or SDD. An invalid issue inventory instead shows
its closed requirement/case/path check and section or count coordinates.
Neither result grants readiness or causes an automatic retry.

| Area | Minimum distinct cases | Acceptance |
|---|---:|---|
| Admitted inventory | 1 | Malformed requirement row reports a safe validation diagnostic before drafting and no false repair claim. |
| Agent response contract | 4 | Schema and length failures in analysis and draft report provider contract failure and the correct closed phase without response text. |
| Unknown source failure | 1 | An untyped source read retains `workflow.failed` but includes the source phase and no raw error. |
| Total | 6 | Distinct executable paths; repeated runs add no cases. |

Update `docs/issues/pre-branch-sdds.mdx` with the operator interpretation.
The gate, presentation policy, and their focused suites own this fix; run
typecheck, specification validation, generated-catalog validation, build,
lint, the complete repository hook, and exact-head PR CI and coverage. The
local checks prove classification and absence of disclosure, not the cause of
the historical provider run or successful publication for #1214. Rollback
removes the classification and phase projection together; it must not alter
retained answers, SDDs, branches, or the #975 verification baseline.

## Issue #1223 — retained-branch SDD revision without a circular merge (2026-12-18)

An admitted issue can have a verified first SDD commit on its Action-linked
branch while its parent branch still lacks that commit. In #1214, revision
analysis asked the maintainer to merge the first SDD into the selected base
before branch readiness. Repeating that question consumed all three
clarification rounds. The published branch and negative run history remain
intact; no successful revision or live pilot is claimed here.

**Required behavior:** after verifying the first commit and loading the linked
branch snapshot, the Action MUST identify that branch and exact source SHA as
the revision source. It MUST treat the original parent as historical context,
not as a publication prerequisite for this issue's already verified first SDD.
It MAY ask about a distinct external prerequisite PR or an unresolved product
decision. A sole question explicitly asking to merge this issue's verified
first SDD into the selected base before branch readiness MUST be discarded;
the recognizer MUST match the complete, single-clause question. Ambiguous or
mixed questions remain blocking for human review. The same owner,
path, source freshness, publication verification, and three-round guards remain.

```text
First SDD verified on linked branch -> issue changes -> analyze that branch SHA
    -> valid revision draft or genuine blocker -> validate -> publish on same branch
```

Text equivalent: the Action reads and verifies the retained branch, analyzes
the changed issue against that snapshot, then either drafts a revision or shows
a genuine unresolved question. Its status says which branch is retained and
never directs a maintainer to merge an unfinished PR solely to revise its SDD.

Example blocked content for a genuine prerequisite:

> **Revision waiting:** The first SDD remains verified on the linked branch.
> **Action required:** Confirm whether the separate prerequisite PR for the
> dependent capability has merged. No revision was published in this run.

The pure ownership policy renders trusted branch/source facts and applies the
narrow question rule after ordinary question classification. The gate use case
applies that same rule to a matching retained awaiting-answer card after
first-publication verification and before collecting new answers. It MUST retain
the original card until a new analysis or validated publication state exists;
a failed analysis cannot leave a questionless retry card. The gate owns
source loading, analysis, and later
freshness/publication checks; adapters cannot decide that a merge is necessary.
No new setting, schema, permission, runner location, or migration is introduced.
An older pending card can be retried on the same linked branch after upgrade.
Issue content and model questions remain untrusted; no source code, raw model
response, or private case content is added to the public status.

| Area | Minimum distinct cases | Acceptance |
|---|---:|---|
| Pure policy and UX context | 2 | Prompt names exact linked source and verified first commit; only a sole explicit same-issue merge question is removed. |
| External-prerequisite safety | 1 | A merge question for another issue stays blocking even when it mentions a first SDD. |
| Use-case revision replay | 1 | A verified first commit and changed issue reach a revision draft despite the observed circular question, without changing owner or branch. |
| Retained-card replay | 2 | A verified, previously stored circular question resumes without a new answer; a stored compound question still waits for its independent decision. |
| Failed reanalysis replay | 1 | A provider failure retains the original question card, and a later retry performs analysis rather than skipping it. |
| **Total** | **7** | Seven distinct cases; existing gate and repository coverage requirements remain. |

The seven cases use deterministic snapshots and a fake agent. Requirement
traceability: source identity and status copy -> ownership prompt test and
`docs/issues/pre-branch-sdds.mdx`; narrow classification -> policy tests;
verified revision flow -> gate use-case test. Run typecheck, lint, build,
specification/catalog validation, the complete hook, and exact-head PR CI,
coverage, and review. A real #1214 retry is required to prove live recovery;
the tests alone do not claim it. Rollback removes the prompt and narrow filter
together while retaining every SDD commit, answer, and failed run.

## Proposed change: Guarded approval may remain mergeable after a neutral Review Check

- Status: Draft
- Catalog capability: issue-start-and-sdd-readiness

### 1. Executive summary

This update to `specs/pre-branch-sdd-gate.md` adds a bounded contract for issue #1140: a newer Review on the same head must not let an earlier guarded bot approval become mergeable through a neutral, skipped, or incomplete required Review Check. The retained owner remains the source of existing requirements and cases; this delta preserves its current contract and adds the issue’s supplied requirements and acceptance cases.

### 2. Problem, current behavior, and evidence

Issue #1140 describes a conditional risk: after a successful Review and native bot `APPROVE`, a later same-head Review Check may conclude `neutral` or be skipped. The issue states that GitHub may treat a required neutral or skipped check as satisfied, while the earlier native approval remains visible because the runtime bot cannot dismiss it without elevated privileges. The issue distinguishes this risk from evidence of a live occurrence. Its cited protected-branch documentation is [GitHub’s documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches); this draft does not claim that a controlled live sequence has verified the behavior for the project’s configuration.

The delta requires evidence from a controlled GitHub merge-gate sequence, including observation after a same-head neutral result and before an approval observer runs. A unit test or neutral check alone cannot establish that the gate blocks merge. The selected source facts and executable verification invocations for the project are unverified here; the SDD must state the required validation outcomes without treating a declaration or command as execution or acceptance.

### 3. Actors, surfaces, and terminology

The affected surface is a pull request in the existing per-project `guarded` approval policy. The merge gate is the actual GitHub prerequisite that prevents merge; the Review Check is evidence associated with a Review attempt and the current head. A trusted, complete Review is one whose producer and executable identity are authorized by the retained contract. `APPROVED` and `REQUEST_CHANGES` refer to native review states; the observer is the component that may post the latter as additional mitigation. Preserve the existing source identity, current-head binding, branch rules, and native review history. A green Verification check while verification mode is disabled or shadowed is not evidence that the required Review ran.

### 4. Goals, non-goals, and fixed invariants

Goals: in `guarded` mode, a new same-head Review starts with the required merge gate pending; neutral, skipped, or incomplete Review evidence ends in failure. A skipped job must yield a verifiable failure through a trusted path that always runs, and configuration or doctor must reject a rule that does not require the gate. Only a later trusted, complete Review can return the gate to success. The earlier native `APPROVED` remains in history, and observer `REQUEST_CHANGES` remains additional mitigation without dismissal authority or reliance on observer latency. Preserve current `off` and `recommend` semantics.

If the implementation cannot guarantee this ordering at GitHub’s merge gate, keep R1 blocked and make no safety claim based on a neutral check or unit test. Preserve existing project protections and approval policy. This delta does not introduce automatic merge, elevated dismissal authority, or changes to model selection, A-to-B mode, or global finding thresholds.

| Requirement | Behavior |
| --- | --- |
| SDD-I1140-U2-R1 | In `guarded` mode, a new Review of the same head must start with GitHub’s required merge gate pending; if that Review is neutral, skipped, or incomplete, the gate must finish in failure. A skipped job must cause a verifiable failure through a trusted path that always runs, and configuration/doctor must reject a rule that does not require the gate. |
| SDD-I1140-U2-R2 | Only a later trusted, complete Review may return the gate to success. |
| SDD-I1140-U2-R3 | The prior native `APPROVED` review remains in history; the observer’s `REQUEST_CHANGES` remains an additional mitigation without dismissal permissions and without relying on its latency to block merge. |
| SDD-I1140-U2-R4 | `off` and `recommend` modes retain their current semantics. |
| SDD-I1140-U2-R5 | If the implementation cannot guarantee this ordering in GitHub’s gate, the SDD keeps R1 blocked and does not declare safety based on a neutral check or a unit test. |

### 5. Current versus proposed product journey

In `guarded` mode, a new Review on the same head immediately makes the required merge gate pending. Neutral, skipped, or incomplete outcomes leave it failed, so an earlier native `APPROVED` review cannot make the pull request mergeable while the observer is still asleep. A skipped job must produce a verifiable failure through a trusted path that always runs. Only a later trusted, complete Review may restore gate success. This is the issue-specific delta to the retained contract in `specs/pre-branch-sdd-gate.md`; it does not change `off` or `recommend` behavior.

### 6. Functional behavior and state model

Bind each gate decision to the exact pull request and current base and head, trusted Review producer and executable identity, and effective guarded policy. Starting a newer same-head Review invalidates the earlier success for gate purposes and sets the gate pending. Neutral, skipped, incomplete, foreign, malformed, or other-pull-request evidence must not release the gate. Ensure the always-running trusted path records verifiable failure when a required job is skipped; configuration and doctor checks reject rules that do not require this gate. Duplicate or out-of-order events, changed base or head, and changed policy must not resurrect stale success or overwrite a newer blocked state. A later trusted, complete same-head Review can return the gate to success after recovery and all existing CI and coverage prerequisites pass; approval remains read-first and must not create duplicate native reviews. Preserve the earlier native `APPROVED` review in history. The observer may add `REQUEST_CHANGES` as compensation, but merge blocking must not depend on observer latency or dismissal authority. A provider or rule readback failure after approval remains explicitly unresolved and must not claim compensation without confirmed native readback. Do not equate green Verification in disabled or shadow mode with a B run. If GitHub gate ordering cannot be guaranteed, retain R1 as blocked and do not claim safety from neutral-check behavior or unit tests.

### 7. User-facing configuration

Use the existing per-project guarded policy. Configuration and doctor must verify that the required merge rule requires the gate and reject a rule that does not. Keep `off` and `recommend` semantics, defaults, model selection, A→B mode, and global finding thresholds unchanged. Do not introduce automatic merge or weaken existing protections. For pending, blocked, compensated, and restored states, the PR Check and approval assessment should give the specific cause, identify the retained earlier review, state one recovery action, and link to current Review or observer evidence. A transient provider read failure must be shown as unresolved, never as a clean decision. English and Spanish examples should demonstrate these states without raw model content.

### 8. Clean Architecture design

Keep the policy decision separate from GitHub event handling and presentation: a pure policy layer evaluates trusted evidence and effective policy; the use case serializes races and stale events; the GitHub adapter and workflow establish and read back the actual required gate, including the always-running failure path for skipped work; and the PR Check/card presents the resulting state and safe evidence link. Preserve current review source identity, current-head binding, native history, and branch protections. Verify ordering against GitHub with a controlled pull request: required Review Check and approval minimum of at least one, successful Review, bot `APPROVED`, then a same-head neutral result, checking mergeability before any observer wake; repeat for a skipped job or attempt. Also cover pending with an earlier success, later trusted recovery, duplicate and out-of-order events, changed base/head or policy, untrusted identities, and provider/rule/readback failures. If the required ordering cannot be demonstrated, record the gate behavior as unresolved and leave R1 blocked. A unit test or neutral result alone is insufficient evidence of merge safety.

### 9. UI/UX and content contract

For this update, retain the immutable owner’s existing UI and content contract. The PR Check and approval assessment must explain pending, blocked, compensated, and restored states in English and Spanish. Each state identifies the specific cause, notes any retained earlier native review, gives one recovery action, and links to current Review or observer evidence. Pending evidence must not be presented as a clean Review. A transient provider read failure must be described as unresolved, not as a clean decision. Keep links safe and omit raw model content. See issue #1140.

### 10. Failure, recovery, and cleanup

Retain the existing owner’s recovery contract and add the observable guarded-gate behavior for this delta. A new Review attempt on the same head starts the required merge gate pending. Neutral, skipped, or incomplete outcomes must end in failure; a skipped job must produce verifiable failure through a trusted path that always runs. Only a later trusted, complete Review may restore gate success. Recovery must use a read-first approval decision and avoid duplicate native reviews. Out-of-order or duplicate observer events, changed base or head, and changed effective policy must not resurrect older success or overwrite a newer blocked state. On provider, rule, or readback failure, report a specific unresolved assessment, preserve review history, and do not claim compensation without confirmed native readback. The observer’s REQUEST_CHANGES remains additional mitigation; its latency must not determine merge blocking.

### 11. Security, permissions, and privacy

Preserve the immutable owner’s source identity, current-head binding, existing branch rules, and native review history. A foreign, forged, malformed, or other-PR Check identity cannot release the gate or authorize approval. Do not grant administrative review dismissal authority or weaken protections. A green Copilot / Verification Check while BUGBOT_VERIFICATION_MODE=disabled is not evidence that model B ran. Retain the current per-project guarded policy; off and recommend keep their existing semantics. Do not change defaults, model selection, A→B mode, or global Bugbot finding thresholds as part of this delta.

### 12. Observability and operational UX

The gate’s externally observable state must be tied to the current Review attempt and head. In guarded mode it is pending from the start of a new same-head Review; neutral, skipped, or incomplete outcomes produce failure, and only a later trusted complete Review can produce success. Configuration and doctor must reject a branch rule that does not require this gate. A passing unit test or neutral Check alone does not demonstrate GitHub merge safety. If the ordering cannot be guaranteed in GitHub’s actual gate, leave R1 blocked and keep issue #1140 open; do not claim safety. Preserve the prior native APPROVED review, while treating observer REQUEST_CHANGES only as additional mitigation.

### 13. Compatibility, migration, rollout, and rollback

This update applies to the existing per-project guarded policy and preserves current off and recommend behavior. It introduces no automatic merge and does not change model selection, A→B mode, global finding thresholds, or branch protections. Validate the required merge ordering with a controlled GitHub PR using a required Review Check and an approval minimum of at least one: successful Review, bot APPROVED, then same-head neutral; inspect mergeability immediately after neutral and before observer wake. Repeat with a skipped Review job or attempt. Include pending Review, later trusted success, stale or duplicate events, changed base/head or policy, foreign Check identities, and provider or readback failure in the behavior checks described by this delta. Keep issue #1140 open unless the actual GitHub gate sequence demonstrates the required guarantee.

### 14. Testing strategy and numeric budget

Validation uses at least 12 distinct new or strengthened cases across pure policy, use case races, GitHub adapter/workflow contracts, UX, and the controlled live sequence. The five retained cases in this update cover the guarded gate, trusted recovery, preserved review history and mitigation, mode compatibility, and the blocked safety claim. They do not satisfy the numeric budget by themselves. Verify in a controlled GitHub PR with a required Review Check and an approval minimum of at least one: successful Review, native bot `APPROVED`, then a same-head neutral result; inspect mergeability immediately after neutral and before observer activity. Repeat with a skipped Review job or attempt. Include pending Review, later trusted recovery, duplicate and out-of-order events, changed base/head or policy, foreign or malformed Check identities, and provider or rule readback failures. A unit test or neutral Check alone does not establish GitHub gate ordering. If the ordering cannot be demonstrated, keep the merge-gate requirement blocked and do not claim safety. Do not alter `develop` or `master` protections to manufacture a passing result. Preserve exact PR/base/head, trusted producer and executable identity, native review history, existing branch rules, and the absence of administrative dismissal authority. A green Verification Check while `BUGBOT_VERIFICATION_MODE=disabled` does not prove model B ran.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| guarded gate | 1 | Observable scenarios in the case inventory. |
| guarded recovery | 1 | Observable scenarios in the case inventory. |
| review history and mitigation | 1 | Observable scenarios in the case inventory. |
| mode compatibility | 1 | Observable scenarios in the case inventory. |
| blocked safety claim | 1 | Observable scenarios in the case inventory. |
| Total | 5 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory2-C01 | guarded gate | SDD-I1140-U2-R1 | Start a new Review on the same head and observe the required merge gate pending; a neutral, skipped, or incomplete Review ends in failure. A skipped job produces a verifiable failure through an always-running trusted path, and configuration/doctor rejects a rule that does not require the gate. |
| inventory2-C02 | guarded recovery | SDD-I1140-U2-R2 | After the gate fails, only a later trusted and complete Review returns it to success. |
| inventory2-C03 | review history and mitigation | SDD-I1140-U2-R3 | Confirm the prior native APPROVED review remains in history; the observer’s REQUEST_CHANGES is additional, has no dismissal permission, and merge blocking does not depend on observer latency. |
| inventory2-C04 | mode compatibility | SDD-I1140-U2-R4 | Confirm off and recommend retain their current semantics. |
| inventory2-C05 | blocked safety claim | SDD-I1140-U2-R5 | When GitHub gate ordering cannot be guaranteed, the SDD leaves R1 blocked and does not claim safety from a neutral check or unit test. |

### 15. Documentation and discoverability

Update the immutable owner `specs/pre-branch-sdd-gate.md` with the issue-specific guarded-mode behavior and evidence limits. Keep the existing owner contract and cases. State that the required GitHub gate starts pending for a new same-head Review and ends in failure for neutral, skipped, or incomplete outcomes; a trusted, complete later Review alone may restore success. A skipped job must yield a verifiable failure through a trusted always-running path, and configuration/doctor must reject a rule that does not require the gate. Retain the prior native `APPROVED` review and the observer’s `REQUEST_CHANGES` as additional mitigation without dismissal permissions or latency-dependent merge blocking. Preserve `off` and `recommend` semantics. If GitHub ordering is not guaranteed, leave the safety claim blocked; a neutral result or unit test is insufficient evidence.

| Path | Change |
| --- | --- |
| specs/pre-branch-sdd-gate.md | update |

[specs/pre-branch-sdd-gate.md](pre-branch-sdd-gate.md)

### 16. Acceptance scenarios

The retained acceptance cases exercise these distinct outcomes: after a new same-head Review begins, the required gate is pending and neutral, skipped, or incomplete completion fails it; skipped work produces a trusted, verifiable failure and configuration/doctor rejects a non-required gate; after failure, only a later trusted, complete Review restores success; the earlier native `APPROVED` remains in history while observer `REQUEST_CHANGES` provides additional mitigation without dismissal rights or latency-dependent blocking; `off` and `recommend` retain current semantics; and when GitHub gate ordering cannot be guaranteed, the SDD keeps the safety claim blocked without relying on a neutral Check or unit test. Preserve these case identities in the host inventory: `inventory2-C01`, `inventory2-C02`, `inventory2-C03`, `inventory2-C04`, and `inventory2-C05`.

### 17. Requirements traceability

Map each guarded-gate behavior to the case that observes it: pending then failure for neutral, skipped, or incomplete same-head Reviews, skipped-job failure through an always-running trusted path, and configuration/doctor rejection belong to `inventory2-C01`; recovery only through a later trusted, complete Review belongs to `inventory2-C02`; preserved native review history and the observer’s limited additional mitigation belong to `inventory2-C03`; unchanged `off` and `recommend` behavior belongs to `inventory2-C04`; and the blocked claim when gate ordering is unproven belongs to `inventory2-C05`. Keep these requirement-to-case mappings aligned with the host inventory and existing owner references. Structural counts and reciprocal mappings do not establish semantic completeness or executed acceptance.

| Requirement | Cases |
|---|---|
| SDD-I1140-U2-R1 | inventory2-C01 |
| SDD-I1140-U2-R2 | inventory2-C02 |
| SDD-I1140-U2-R3 | inventory2-C03 |
| SDD-I1140-U2-R4 | inventory2-C04 |
| SDD-I1140-U2-R5 | inventory2-C05 |

### 18. Implementation sequence

1. Confirm the selected behavior against a controlled GitHub PR with a required Review Check and an approval minimum of at least one: complete success, guarded native `APPROVE`, then a same-head neutral result. Inspect mergeability immediately after the neutral result and before the approval observer runs. Repeat with a skipped attempt. Preserve the issue’s conditional-risk status unless these sequences establish the behavior.
2. Define and implement the guarded merge gate so it is pending from the start of a new same-head Review and fails for neutral, skipped, or incomplete outcomes. Ensure a skipped job produces a verifiable failure through a trusted path that always runs, and ensure configuration/doctor rejects a branch rule that does not require the gate. If GitHub ordering cannot be guaranteed, keep R1 blocked and do not claim safety from a neutral check or unit test.
3. Permit the gate to return to success only after a later trusted, complete Review. Retain the prior native `APPROVED` review. Keep observer `REQUEST_CHANGES` as an additional mitigation, with no dismissal permissions and no reliance on observer latency for merge blocking.
4. Exercise recovery, compatibility, and failure behavior: a later trusted success recovers the gate; `off` and `recommend` retain their current semantics; and failures that prevent a safe decision remain visibly unresolved rather than appearing clean. Keep the existing owner’s review-source identity, current-head binding, native history, and other retained contract constraints intact.

This delta updates the immutable owner at `specs/pre-branch-sdd-gate.md`; it does not replace its existing contract or cases. The issue’s controlled GitHub sequence is the evidence for gate ordering. A unit test alone cannot establish that GitHub blocks merge before the observer runs.

### 19. Definition of Done

The delta is done when all of the following observable outcomes hold:

- In guarded mode, a new same-head Review leaves the required merge gate pending, and neutral, skipped, or incomplete outcomes end in failure. A skipped job yields a verifiable failure through a trusted always-running path, and configuration/doctor rejects a rule that does not require the gate.
- Only a later trusted, complete Review returns the gate to success. The prior native `APPROVED` remains in history; observer `REQUEST_CHANGES` is additional mitigation, has no dismissal permission, and merge blocking does not depend on observer latency.
- `off` and `recommend` retain their current semantics. If the ordering guarantee cannot be established at GitHub’s gate, R1 remains blocked and no safety claim is based on a neutral check or unit test.
- The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view.

These are required behavioral and publication outcomes. A declared command or test is not evidence that it ran or passed; record the controlled GitHub result and validation outcomes as evidence.

### 20. References and decisions

Issue #1140: https://github.com/vypdev/copilot/issues/1140. The issue describes a conditional risk: a later neutral or skipped required Review Check may satisfy GitHub’s merge rule while an earlier native bot approval remains visible. It does not establish that this sequence has occurred in a live guarded approval.

The retained owner is `specs/pre-branch-sdd-gate.md` at immutable source revision `dac46b4d083065121984c6d4b107939bbd6a7584`. Preserve its existing contract and cases; this update specifies the guarded neutral/skipped merge-gate delta.

Decision: maintain the gate requirement as blocked if GitHub’s ordering cannot be demonstrated. A neutral check or unit test does not establish merge safety. The concrete project validation invocation and prerequisite remain unverified.
