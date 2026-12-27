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

The read-only status extension from [issue #454](https://github.com/vypdev/copilot/issues/454) is specified in [`pre-branch-sdd-status-readiness.md`](./pre-branch-sdd-status-readiness.md). Its authoritative current extension minimum is 194 distinct cases, including the original 30 rendering/localization cases as a subset. This is separate from the owning gate's current 298-case budget in section 14. The managed implementation reads the latest owned gate record, verifies immutable catalog ownership and remote publication, and fences current issue/card/branch evidence. PR #465 was promoted on 2026-10-12; live command acceptance then identified a runtime profile projection defect. The companion records its correction and the remaining live acceptance gates; promotion alone does not certify them.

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
current **194 distinct status-extension cases**. The initial 30-case proposal
(28 baseline and two revision cases) is a historical subset, not an alternative
acceptance threshold. The owning gate retains its separate current 298-case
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

## Proposed change: Contract change SDD gate selects an unrelated catalog owner and ignores case budget

- Status: Draft
- Catalog capability: issue-start-and-sdd-readiness

### 1. Executive summary

Update `specs/pre-branch-sdd-gate.md` to prevent SDD publication when ownership is misrouted or the planned distinct-case budget is unmet. Keep the existing owning contract and cases; this delta addresses routing and specification quality, separate from the guarded merge-gate implementation in #1140.

### 2. Problem, current behavior, and evidence

Issue #1253 reports that the Action assigned to #1140 the `issue-start-and-sdd-readiness` capability and `specs/pre-branch-sdd-gate.md`, although the requested behavior was guarded pull-request approval. The catalog already associates that behavior with `guarded-pull-request-approval` and `specs/guarded-pull-request-approval.md`. The published draft contained unrelated approval requirements and five cases despite an explicit minimum of twelve, while validation reported success. The issue identifies run 50471338276 and first published commit `6d5bb777bba2cd9776ba7c069714b96fa6f6f28c` as historical evidence. The reported failure is not proof that the generator is fixed by the corrected #1140 SDD. This update is limited to the gate contract; the selected source's installed validation invocation and the cited run contents are unverified here.

### 3. Actors, surfaces, and terminology

The gate consumes an issue's current requirements and authorized clarifications, catalog ownership evidence, a proposed capability and document owner, and a generated distinct-case inventory. Publication means making the generated SDD change available on the branch. A distinct case is a separately defined inventory case; repeated executions and inherited cases do not count as new cases. For the reported example, the requested behavior is guarded pull-request approval, whose cited owner is `guarded-pull-request-approval` and `specs/guarded-pull-request-approval.md`; an issue's request for an SDD alone does not make the pre-branch gate its owner.

### 4. Goals, non-goals, and fixed invariants

The delta adds two publication constraints to the retained owner in `specs/pre-branch-sdd-gate.md`:

- Establish one owner from catalog evidence and the requested behavior before drafting. If ownership is ambiguous, block before publication, report bounded candidate capability IDs and paths, and request a human selection. A proposed new capability with weak catalog evidence also needs an explicit authorized `SDD owner: <new ID>` declaration; its ID and path must be unregistered. Do not select on weak similarity or merely because a path appears in some catalog. If authorized issue text explicitly names an owner that conflicts with the plan, block with a specific diagnostic. The latest explicit authorized owner clarification supersedes an earlier issue declaration; an ID and exact registered path for the same capability identify one owner. Do not present an incorrectly published SDD as valid.
- If current issue requirements or authorized clarification specify a numeric minimum of distinct cases, preserve it as a typed plan value and block publication when the generated inventory falls short. Repeated executions and inherited cases do not increase the count. Every draft requires a positive numeric per-area budget justified by risk under `specs/README.md`, with no universal threshold. Treat historical or ambiguous figures as questions, not silent constraints.

These are publication invariants for the existing gate, not new product goals. Preserve the existing owning contract and cases.

| Requirement | Behavior |
| --- | --- |
| SDD-I1253-U4-R1 | If current issue requirements or an authorized clarification set an explicit numeric minimum for distinct new or strengthened cases, preserve it as a typed plan value and reject publication when the generated inventory contains fewer distinct new case IDs; do not count repeated executions or inherited cases. A strengthened assertion needs its own new ID and trace to the retained case because the published owner cannot be redefined; semantic review still checks the claim. Negated, recommended or explicitly nonbinding counts cannot silently become binding. Two IDs describing the same executable precondition and outcome do not add two cases. Keep ordered action steps distinct while recognizing a paraphrased state and outcome as one scenario., inventory4-C247, inventory4-C248, inventory4-C249, inventory4-C253, inventory4-C257, inventory4-C258, inventory4-C260, inventory4-C261, inventory4-C262, inventory4-C263, inventory4-C264, inventory4-C265, inventory4-C271 |
| SDD-I1253-U4-R2 | Require a positive numeric per-area case budget justified by concrete risk under specs/README.md for every draft, including drafts with an explicit issue minimum; no universal threshold applies. Treat a historical or ambiguous figure as a question rather than a silent constraint. For retained clarification history, the newest applicable budget round has authority; canonical wording resolves duplicates only within that round, and conflicting same-round decisions remain unresolved. A nonnumeric answer to the current budget question cannot silently revoke an earlier floor., inventory4-C254, inventory4-C255, inventory4-C259, inventory4-C266, inventory4-C267, inventory4-C268, inventory4-C269, inventory4-C270 |
| SDD-I1253-U4-R3 | Resolve the primary requested product behavior to a unique catalog capability and owning SDD. If more than one credible owner remains, block before drafting or publication and ask a maintainer to choose among named candidates. Explicit SDD owner questions include verb-first forms and catalog-capability questions referring to this change with “this” or “it”; operational task ownership and incidental references to the SDD process do not select the SDD owner., inventory4-C256 |
| SDD-I1253-U4-R4 | If an authorized current requirement explicitly names a capability or SDD owner, a different model plan must fail with a specific conflict diagnostic. Catalog tuple validity alone is insufficient. The latest authorized owner comment takes precedence over question order; conflicting owner choices in the same comment require clarification. Preserve the selected owner across answer, draft, validation and publication stages., inventory4-C256 |
| SDD-I1253-U4-R5 | Owner and budget failures identify the conflicting candidates, paths, expected and observed case counts, and one recovery action without exposing model responses. Preserve the incorrect #1140 first draft and run as negative historical evidence., inventory4-C247, inventory4-C248, inventory4-C249, inventory4-C253, inventory4-C254, inventory4-C255, inventory4-C256, inventory4-C257, inventory4-C258, inventory4-C259, inventory4-C260, inventory4-C261, inventory4-C262, inventory4-C263, inventory4-C264, inventory4-C265, inventory4-C266, inventory4-C267, inventory4-C268, inventory4-C269, inventory4-C270, inventory4-C271 |

### 5. Current versus proposed product journey

This update adds two checks to the existing issue-start and SDD readiness journey in `specs/pre-branch-sdd-gate.md`. Before publication, the gate must establish that the selected capability and SDD own the requested behavior, using catalog evidence and the issue’s main requested behavior. For a #1140-like request, the approval behavior belongs to `guarded-pull-request-approval` and its SDD; asking for an SDD does not make the pre-branch gate its owner. If evidence does not establish one owner, stop and show candidate capability IDs and paths for human selection. If authorized issue text explicitly names an owner that conflicts with the plan, stop with a specific diagnostic. A weak similarity or mere catalog membership is insufficient. Do not recast an already published wrong-owner draft as valid.

The gate also carries the issue’s case budget into the plan and checks the generated distinct-case inventory before publication. An explicit minimum is binding; inherited cases and repeated executions do not count as new cases. Every draft requires a positive numeric per-area budget justified by risk under `specs/README.md`, including drafts with an explicit issue minimum. Treat historical or ambiguous figures as questions rather than silent constraints.

A requirement phrased in the past perfect remains historical until reaffirmed as current. A count scoped to each area or another subdivision is not a global floor: because the current inventory check counts only total distinct cases, it must ask for clarification rather than silently accepting the scoped requirement. A bare numeric answer cannot change the scope; an authorized answer must explicitly replace the earlier minimum with a global floor.

Project both issue text and authorized answers through the same visible-prose boundary before reading a case minimum or explicit replacement. Relative requests for “more” cases require an absolute-floor clarification. A bare answer may end in a sentence period, but must otherwise use ungrouped digits because comma or period grouping is locale-sensitive. Grouped counts in issue prose follow the effective issue locale; mismatched or unsupported grouping asks for clarification. Malformed punctuation does not complete an atomic numeric question; the gate and evidence query share that grammar. A named previous case floor or prior need for cases remains unresolved until a current minimum is affirmed, while completed past test counts remain observations. Tentative sufficiency such as “should be enough” or “would be sufficient” asks for a binding floor before enforcement. A first-person Spanish minimum written as a number word also asks for digits before a hard floor is enforced. A copular mandatory case floor written as a number word likewise requires digit clarification. Markdown code examples cannot lower the issue floor. A numeric-only response to an HTTP-status question cannot close a separate response-artifact request introduced with “with”, “without”, “accompanied by”, “alongside”, “while also specifying” or an additional instruction after the question mark; the trusted canonical budget card's formatting instruction remains part of its single numeric answer. A status or port question scoped per category needs a mapping unless it explicitly requests one shared value. Historical numeric-only replies require a direct count question; causal or explanatory questions remain open. An invalid request body named as a condition remains one status decision.

### 6. Functional behavior and state model

Carry an explicit minimum as typed plan data; otherwise validate the positive numeric budget and its per-area risk or behavior justification in the assembled publication artifact. Each area justification must cite a concrete operative scenario either by its complete normalized phrase or by at least three specific terms shared with that area's inventory, including at least two from one scenario. One identifier and one topic word, two shared words, a generic claim, or an unrelated requirement statement are insufficient. This lexical check is bounded evidence, not a semantic proof; review remains responsible for confirming the risk relationship. At the publication boundary, reject duplicate normalized executable scenarios under different IDs, then compare an explicit minimum with the number of distinct newly generated cases in section 14. Reject publication when the inventory is below that minimum; repeated runs, case-shaped examples outside the operative table and inherited cases must not increase the count. An unclear or historical figure must trigger a question in the same clarification round as other blocking questions and remain unresolved until clarified. Only an answer to the current budget question may amend its value; a conflicting answer must explicitly supersede the current issue minimum.

Owner resolution must use both catalog evidence and the behavior requested in the issue. If there is no unique supported owner, or the authorized issue text names a different owner from the plan, reject publication with a diagnostic that identifies candidate IDs and paths or the owner conflict. Do not pass validation solely because a selected path appears somewhere in a catalog. The requested regression outcome is that a #1140-like fixture selects the approval owner or blocks before branch publication, and that an explicit minimum of twelve cannot pass with an inventory of five. These are publication outcomes, not claims that a particular command exists or has run.

### 7. User-facing configuration

When owner resolution is ambiguous, present the candidate capability IDs and SDD paths and ask the user to select the owner before publication. When authorized issue text conflicts with the planned owner, explain the conflict specifically. When a case minimum is historical or ambiguous, ask for clarification rather than silently treating it as binding. Show the planned numeric budget and whether it is an explicit minimum or a risk-justified budget, so a reviewer can understand the publication decision.

### 8. Clean Architecture design

Extend the existing gate plan and pre-publication validation in `specs/pre-branch-sdd-gate.md` to retain owner evidence and a typed case-budget value. Owner validation must establish alignment between the requested primary behavior, catalog ownership, and selected SDD; unresolved or conflicting ownership blocks publication and yields actionable candidate evidence. Budget validation counts distinct new inventory cases against any explicit minimum and requires a positive risk-justified per-area budget in every draft. Keep the existing contract and cases as the owner’s retained content; this delta does not redefine them.

Put catalog/issue affinity and numeric-minimum parsing in pure domain policy; the gate use case applies them before drafting and again before publication. Keep the GitHub issue/comment reader and immutable catalog snapshot behind existing ports; the workspace adapter owns source-tree and publication I/O. Presentation renders only typed candidate IDs, paths and counts from trusted catalog and validated issue text, never raw model output. A retained human selection is bound to the issue digest and current source revision. The catalog's path-to-capability tuple remains a separate structural guard. The repository standard’s risk guidance is in `specs/README.md`. Run `pnpm run validate:specifications` and `pnpm run validate:documentation`, focused domain/use-case tests, the complete hook and final-SHA CI/coverage/Review. The corrected #1140 SDD alone does not demonstrate that the generator is fixed.

### 9. UI/UX and content contract

When the selected behavior has multiple plausible catalog owners, show the candidate capability IDs and full SDD paths in an accessible diagnostic. State why the evidence does not establish one owner, and request a human selection. If authorized issue text explicitly names an owner that conflicts with the plan, identify that mismatch and block publication. A weak wording match or the fact that a path appears in some catalog entry is insufficient. The behavior requested in #1140 belongs to `guarded-pull-request-approval` and `specs/guarded-pull-request-approval.md`; an SDD request alone does not make `issue-start-and-sdd-readiness` its owner. Retain the immutable owner contract and existing cases in `specs/pre-branch-sdd-gate.md`, adding only this delta.

Representative issue card: “SDD owner unresolved. Requested guarded approval; proposed `issue-start-and-sdd-readiness` → `specs/pre-branch-sdd-gate.md`; candidate `guarded-pull-request-approval` → `specs/guarded-pull-request-approval.md`. Choose the owner before drafting.” Budget card: “SDD case budget unmet: 5 distinct new case IDs; 12 required by the current issue. Add seven distinct scenarios or clarify the requirement. No branch was published.” Spanish equivalents must name the same owner IDs, paths and numbers and provide one actionable reply. The card remains readable without color or emoji and links to the issue and owning SDD, not to private model text.

### 10. Failure, recovery, and cleanup

Resolve owner ambiguity and validate the case budget before any branch publication. On ambiguity, stop and provide the candidate IDs and paths with the required human correction; do not generate or publish a specification under a guessed owner. On an explicit numeric minimum, preserve it as a typed plan value and reject publication if the generated inventory has fewer distinct new cases. Repeated executions and inherited cases do not increase that count. If the inventory is below budget or the minimum is missing or ambiguous, report the observed count or unresolved value and the correction needed. Do not repair or recast an already published incorrect SDD as though it had been valid. The #1140 draft and run remain historical evidence.

### 11. Security, permissions, and privacy

Use only issue requirements and authorized clarifications as budget inputs. Keep the decision tied to catalog ownership evidence and the requested behavior; do not expose private model responses or credentials. A historical or ambiguous case count must trigger a question rather than silently becoming a constraint. For example, #1140's stated minimum of twelve is an explicit requirement, while its five-case draft does not satisfy it.

### 12. Observability and operational UX

Diagnostics must identify whether publication stopped for unresolved ownership, an explicit owner mismatch, or an unmet case minimum. For owner ambiguity, present candidate capability IDs and up to 32 safe paths per owner, prioritizing an explicitly selected path and directing the maintainer to the catalog when the list is bounded. Ask for human selection, including confirmation of a genuinely new capability. For a budget failure, report the typed minimum and distinct generated-case count, excluding repeated executions and inherited cases. Validation success must not be reported when either gate fails. Keep the historical first draft and run available as evidence; their existence does not establish that the generator is fixed.

### 13. Compatibility, migration, rollout, and rollback

This update applies to the `issue-start-and-sdd-readiness` capability and `specs/pre-branch-sdd-gate.md`. No repository Variable, secret, runner permission or public default changes. Existing version-one gate records without a typed minimum remain readable; a fresh current-issue read establishes the minimum before any new publication. Every draft requires a positive numeric per-area case budget justified by risk under `specs/README.md`, with no universal threshold, including when an explicit minimum is present. If a number is historical or ambiguous, ask for clarification instead of applying it silently. Publication requires the correct unique owner or an explicit human resolution, and a generated inventory meeting the applicable budget. The focused regression must show that the #1140-like catalog ambiguity selects the approval owner or blocks with a specific diagnostic before publication, and that an explicit twelve-case minimum cannot pass with five generated cases. Rollback restores the prior gate behavior but retains the failed #1140 draft and every branch commit as history.

### 14. Testing strategy and numeric budget

Para este cambio se mantienen la estrategia, los casos y las evidencias del contrato propietario en la revisión inmutable `dac46b4d083065121984c6d4b107939bbd6a7584`; el delta añade controles de selección del propietario y presupuesto de casos. Ejecutar los tests focalizados, `pnpm run validate:specifications`, `pnpm run validate:documentation`, el hook completo y los checks de la PR en el SHA final. La validación debe comprobar que un mínimo explícito se conserva como valor numérico tipado y bloquea la publicación si faltan casos distintos; las ejecuciones repetidas y los casos heredados no cuentan como nuevos. Sin mínimo explícito, debe exigir un presupuesto numérico positivo justificado por riesgo según `specs/README.md`, sin umbral universal; las cifras históricas o ambiguas requieren una pregunta y no se imponen en silencio.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| case-budget | 264 | Explicit and absent minima in issue title/body, inherited/repeated cases, historical figures and historical questions, answer provenance including numeric-only clarification through 8,191 when row capacity permits and only for atomic budget questions and denied replacement, exact English/Spanish canonical questions with short numeric answers through revalidation, optional, tentative or explicitly denied minima including adjacent deictic denial and no-need-to-have and negated active-requirement wording, unsupported zero, unresolved old minima, full-scenario or concretely paraphrased risk evidence including concise technical identifiers and rejection of explicit relevance or risk disclaimers, separate mixed scenario-selection decisions and eight-slot failure without fusion, simultaneous ambiguity questions, canonical reuse of an atomic budget question including singular case wording on a full card, refusal of numeric-only mixed answers during collection and revalidation, nonzero validated draft counts, test-case, copular and number-first minimum phrasing and modal/contracted/obligation negation; declarative modal minima, number-first or-more minima, resolved no-minimum answers, no-risk-applies disclaimers, atomic timeout-unit and retry-count questions, denied minimum-setting actions, spelled-out case floors including numbers above twenty and mandatory verb-first wording that require clarification, slash-separated mixed numeric decisions, number-first required floors, versus-separated numeric alternatives, and contracted copular denial of a requirement; semicolon and secondary interrogative rejection, numeric-plus case floors, explicit no-risk-association denials, and inherited-case exclusion at an equal case floor; unlabeled secondary numeric fields, number-first mandatory inclusion, plural or causal risk denials, verb-first explicit floors, Spanish relevance denials, and qualified single-port questions, historical case-count answers that remain nonbinding, unrelated coordinated denials that do not revoke a current case minimum, future conditional minima that do not bind current work, and numeric answers that cannot replace case selection, meaning, slash-separated response classes, declarative prose, or uncovered risk; purpose questions require prose, verb-first spelled-out minima require clarification, impossible minima are rejected against requirement rows, and same-area three-term scenario citations remain valid; auxiliary-led mixed questions, unique/independent minima and no-risks-exist disclaimers; number-first spelled-out required minima, standalone plural no-risks rationales, and explicit replacement of out-of-range issue floors.; tentative inclusion wording cannot impose a case floor. Negated unnecessary counts and extra response artifacts require clarification; subordinate conditions, Spanish port wording, atomic independent-case budgets and modal-first status-code questions retain numeric answers; referential unnecessary denials and spelled zero/Spanish first-person mandatory floors require clarification; Spanish numeric verb-first case requirements bind their counts while denials and questions remain unresolved; atomic English we-need budget questions, current references to future-only floors and numeric case-floor wording retain their distinct decisions. Visible-only Markdown issue prose, necessity and referential denial, tentative sufficiency, and one subject-qualified HTTP-status question are also covered.; explicit-zero replacement, completed case additions and comma-separated case modifiers.; reject disclaimed inventory scenarios even with an unchanged rationale; clarify per-module floors after intervening mandatory wording. Ordered action steps stay distinct; a later budget clarification round cannot be masked by an earlier canonical reply. JSON response artifacts and separate test counts remain independent decisions; current-first replacements, additional cases and denied obligations preserve their explicit meaning; a correction naming only the old floor and a replacement offering two current floors both require clarification.; explicit-floor area grounding, separate independent case/test counts, and fixture cases distinct by input or transition rather than ordinal labels; present floors after future conditions, numeric response-class alternatives, and extra comma directives. |
| ownership | 31 | Unique owner, explicit conflict, ambiguous candidates, bounded owner and path lists with explicit selection, valid companion under a declared owning path, retained blocked status until ownership is assessed, responsibility-worded owner answers, new-capability confirmation, ownership-question wording, incidental SDD wording, illustrative Markdown owner lines, catalog tuple, an existing nested catalog path in a diagnostic candidate, a direct authorized catalog ID or path answer, and blocking of an unknown direct answer; case-sensitive registered SDD paths in direct answers and declarations.; a generic operational-responsibility answer cannot override a declared SDD owner. Explicit “Which SDD should own” questions preserve an authorized catalog owner answer, while test-running responsibility questions cannot change SDD ownership. Fenced catalog examples cannot corroborate an owner. Deictic catalog-owner questions identify the current change without accepting operational task ownership. One comment may supply the owning capability ID and its registered SDD path without becoming a conflict. |
| integration | 1 | #1140-like request blocks or selects the approval owner before branch publication. |
| presentation | 2 | English and Spanish shortfall guidance distinguishes an existing published owner from a new capability; catalog-admitted Markdown-shaped paths remain literal code in owner diagnostics. |
| Total | 298 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory4-C01 | case-budget | SDD-I1253-U4-R1 | Given an explicit minimum of 12 distinct cases and a generated inventory of 5, publication is rejected; repeated executions and inherited cases do not increase the new distinct-case count. |
| inventory4-C02 | case-budget | SDD-I1253-U4-R2 | Given no explicit minimum, the plan requires a positive numeric risk-justified budget; a historical or ambiguous figure triggers a question and is not silently imposed. |
| inventory4-C03 | ownership | SDD-I1253-U4-R3 | A primary guarded-approval request selects the registered approval capability and its owning SDD when the catalog evidence is unambiguous. |
| inventory4-C04 | ownership | SDD-I1253-U4-R4, SDD-I1253-U4-R5 | An authorized explicit approval owner conflicts with a pre-branch owner plan; an explicit path within a multi-document capability also rejects another path under that same capability. The latest explicit authorized clarification supersedes an earlier issue owner, while an ID plus its exact registered path are one owner. Publication blocks a remaining conflict with the requested ID and path and one correction action. |
| inventory4-C05 | ownership | SDD-I1253-U4-R3 | A request actually changing SDD admission retains the pre-branch owner, so the guard does not divert legitimate work. |
| inventory4-C06 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | Two credible capabilities remain: the gate asks for a human selection and creates no SDD commit or managed branch. |
| inventory4-C07 | ownership | SDD-I1253-U4-R3 | An incidental request to document a feature in an SDD does not select the SDD-admission capability over the feature owner. |
| inventory4-C08 | ownership | SDD-I1253-U4-R4 | A catalog-valid but behavior-incompatible tuple is rejected, including a weaker selected title match when another owner has unique strong evidence; after an authorized selection, later drafting cannot silently change the owner. |
| inventory4-C09 | integration | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | Replay a bounded #1140-like issue through analysis and publication: select approval owner or stop with named candidates before any branch write. |
| inventory4-C10 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A validated publication artifact with five new case IDs cannot publish against an authorized minimum of twelve, even if the uncomposed writer text contained twelve; show both counts and keep the first failed attempt. Inherited cases do not fill the gap. |
| inventory4-C11 | case-budget | SDD-I1253-U4-R2 | Historical numbers in issue evidence do not become an active minimum, including when a current minimum follows in the same sentence or on the next line without punctuation; a former requirement stated as “at least” without the word “minimum” asks for clarification, while a historical failure count does not. |
| inventory4-C12 | case-budget | SDD-I1253-U4-R2 | With no explicit minimum, a positive risk-justified numeric budget passes, while zero or an unjustified budget fails. |
| inventory4-C13 | ownership | SDD-I1253-U4-R3 | A generic title uses the primary requested behavior in the issue body; weak or tied evidence blocks instead of accepting an arbitrary catalog owner. |
| inventory4-C14 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | An unknown explicit owner offers bounded catalog alternatives with all registered SDD paths when they fit the display limit; an explicit existing owner may select a new companion path. |
| inventory4-C15 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | A reply to an unrelated numbered question cannot lower an issue minimum; a conflicting budget answer must explicitly supersede it. A negated or unresolved historical minimum asks for clarification. |
| inventory4-C16 | case-budget | SDD-I1253-U4-R2 | Without an issue minimum, a positive area count with generic or unrelated risk text fails; an area rationale grounded in its operative case scenarios passes. |
| inventory4-C17 | case-budget | SDD-I1253-U4-R1 | An issue stating a minimum of twelve distinct test cases, or twelve Spanish casos de prueba, retains the numeric minimum and rejects a shorter new-case inventory. |
| inventory4-C18 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A contracted statement that twelve new cases are not needed asks for clarification and cannot bind twelve as an active minimum. |
| inventory4-C19 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4 | A weakly supported new capability blocks before drafting until an authorized explicit new ID and optional exact path confirm ownership; a conflicting path remains blocked. |
| inventory4-C20 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | A valid owner with 33 registered SDD paths retains the explicitly selected last path in a bounded 32-path diagnostic, points to the catalog, and does not become an unclassified error. |
| inventory4-C21 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A modal denial that twelve cases should not be required, including its Spanish equivalent, asks for clarification instead of binding twelve. |
| inventory4-C22 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An authorized answer saying it does not replace the issue minimum cannot lower twelve to five; an affirmative replacement remains possible. |
| inventory4-C23 | case-budget | SDD-I1253-U4-R1 | An explicit twelve-case minimum in the issue title is retained even when the body does not repeat it. |
| inventory4-C24 | case-budget | SDD-I1253-U4-R2 | With no issue minimum, a rationale sharing only one generic subject word with a case does not justify an area; the current full-scenario rule is further tested by C27. |
| inventory4-C25 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A stated twelve-case minimum described as not mandatory or not obligatory, including the Spanish equivalent, asks for clarification instead of binding twelve. |
| inventory4-C26 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | When at least five owners remain credible, a four-owner diagnostic explicitly says the list is bounded and directs the maintainer to the full catalog in both locales. |
| inventory4-C27 | case-budget | SDD-I1253-U4-R2 | A rationale sharing two concrete words with a scenario but omitting its full behavior phrase fails; a derived budget cites a concrete operative scenario. |
| inventory4-C28 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A conflicting case minimum and an unrelated blocking question appear together as separately numbered questions in the first round; authorized answers to both retain the clarified minimum. |
| inventory4-C29 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | When analysis asks about the ambiguous case minimum more than once, the gate replaces the first with the canonical localized question, removes redundant budget questions, renumbers remaining decisions, and keeps unrelated questions. |
| inventory4-C30 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Eight unrelated questions block before drafting when a separate canonical budget clarification cannot fit; no unrelated decision or question owner is rewritten. |
| inventory4-C31 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Eight long questions also report a specific blocked result before writing an invalid card. |
| inventory4-C32 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | An authorized answer to an explicit how-many-new-cases question becomes the typed minimum. |
| inventory4-C33 | case-budget | SDD-I1253-U4-R1 | An active minimum phrased as “new distinct cases” is counted in either modifier order. |
| inventory4-C34 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “No requirement to have at least N” cannot bind N as a positive minimum and asks for clarification. |
| inventory4-C35 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | An authorized numeric-only reply to the current case-minimum question is retained as a typed minimum; it cannot silently override a different unambiguous issue minimum. |
| inventory4-C36 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicit zero-case minimum asks for clarification instead of falling through to the no-minimum path. |
| inventory4-C37 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicitly old minimum asks whether it remains current and never binds the old number automatically. |
| inventory4-C38 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Not a requirement” denies a stated minimum and prompts clarification rather than enforcement. |
| inventory4-C39 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4 | An authorized answer to which catalog capability should own the behavior reaches owner assessment and resolves an otherwise ambiguous selection. |
| inventory4-C40 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | A question about the previous run's minimum cannot authorize a current case budget even when its answer is numeric; the gate still asks for the current requirement. |
| inventory4-C41 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Previously, the minimum was at least 12 distinct new cases; it is unclear whether that minimum still applies” asks for clarification and cannot silently fall through to no minimum; an affirmative authorized replacement remains valid. |
| inventory4-C42 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “At least 12 distinct test cases should not be mandatory,” including contracted English and Spanish equivalents, asks for clarification and cannot bind twelve. |
| inventory4-C43 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A model question asking both which behavior to preserve and the case minimum keeps the behavior decision and asks the canonical minimum separately; only the canonical answer authorizes that minimum, even when the mixed answer mentions another number. |
| inventory4-C44 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | With all eight slots occupied and a mixed budget question, the gate blocks with a specific clarification action before drafting instead of fusing two decisions into one answer slot. |
| inventory4-C45 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | An authorized numeric-only reply of 174 to a current minimum question is retained; the parser's ordinary three-character bound already accepts it. |
| inventory4-C46 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | An authorized numeric-only reply of 8191 to a current minimum question is retained; the typed range check still governs it. |
| inventory4-C47 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A legacy card containing only a mixed budget-and-other question cannot authorize the budget from that mixed answer; the gate adds a separate canonical clarification. |
| inventory4-C48 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A validated draft with exactly three distinct new case IDs fails an explicit minimum of twelve before publication; the test's mocked validation artifact contains those three IDs. |
| inventory4-C49 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A full eight-question card with one atomic budget question reuses that slot for the canonical clarification and retains all seven other decisions. |
| inventory4-C50 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Optional and nonmandatory English or Spanish case minima ask for clarification; they never become binding from the number alone. |
| inventory4-C51 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric-only answer, including a grouped number, cannot close an unrelated SDD question; numeric-only current-budget answers remain valid. |
| inventory4-C52 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | English “needed” and Spanish “necesitamos” budget questions are recognized as atomic and reused on a full eight-question card without duplicating or fusing decisions. |
| inventory4-C53 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Do not require” and its contracted or Spanish forms cannot bind the numeric minimum they deny. |
| inventory4-C54 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “May be required,” “might be needed,” and a Spanish tentative form ask for clarification instead of imposing a minimum. |
| inventory4-C55 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A concise cited technical scenario such as “TLS 1.3 rejects SHA-1” passes risk-budget grounding; a generic copied phrase still fails. |
| inventory4-C56 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “This replaces nothing; at least 5 distinct new cases” cannot lower an explicit twelve-case issue minimum; an affirmative replacement must identify the minimum it supersedes. |
| inventory4-C57 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “At least 12 distinct new cases are not a hard requirement” asks for clarification instead of binding twelve. |
| inventory4-C58 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric-only reply to a mixed behavior-and-budget question leaves the behavior decision unanswered during collection. |
| inventory4-C59 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Revalidation rejects a retained numeric-only answer to a legacy mixed question before publication. |
| inventory4-C60 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An atomic singular-case-scenario budget question is reused on a full eight-question card without discarding another decision. |
| inventory4-C61 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | The exact English canonical budget question accepts an authorized two-digit numeric answer and carries it into the typed plan. |
| inventory4-C62 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | The exact Spanish canonical budget question accepts the same short authorized numeric answer. |
| inventory4-C63 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Revalidation retains an unchanged short numeric answer to the exact canonical budget question before drafting. |
| inventory4-C64 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | A pending unrelated question cannot replace a prior ownership-blocked status with a claim of validated ownership. |
| inventory4-C65 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | An explicit registered owning SDD path permits an accepted companion path under the same capability. |
| inventory4-C66 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “There is no need to have at least 12 distinct cases” asks for clarification rather than imposing twelve. |
| inventory4-C67 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | An authorized answer to a responsibility-worded capability question reaches owner assessment and resolves the ambiguity. |
| inventory4-C68 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “The minimum is 12 distinct cases” and its Spanish equivalent produce an enforceable typed minimum in the issue plan. |
| inventory4-C69 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A negated active requirement such as “We shouldn't require at least 12 distinct cases” asks for clarification and cannot impose twelve. |
| inventory4-C70 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A risk rationale that quotes an inventory scenario while explicitly disclaiming its relevance cannot justify an area budget in the validator or workspace adapter. |
| inventory4-C71 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Number-first English and Spanish minima produce a typed issue minimum; an unparsed numeric minimum statement asks for clarification instead of disappearing. |
| inventory4-C72 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A rationale copying an exact case scenario but stating “This is not a risk” fails the area budget in the validator and real workspace; an undisclaimed rationale still passes. |
| inventory4-C73 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An adjacent “this is not required” or Spanish “esto no es obligatorio” contradicts a stated case minimum and asks for clarification; an unrelated logging denial does not revoke the minimum. |
| inventory4-C74 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A question asking how many cases are needed and which scenarios apply retains the scenario decision and asks the case minimum separately; numeric-only answers leave scenario selection pending. |
| inventory4-C75 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A separate adjacent “This is not a requirement” asks for clarification, while a denial naming logging leaves the current case minimum binding. |
| inventory4-C76 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A filtered historical minimum between a current minimum and a later demonstrative denial does not make them adjacent; a genuinely adjacent denial still asks for clarification. |
| inventory4-C77 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | The real workspace accepts a grounded “no risk score” case scenario; it does not mistake that domain term for a denial of budget relevance. |
| inventory4-C78 | presentation | SDD-I1253-U4-R5 | English and Spanish shortfall guidance qualifies published-owner immutability for existing owners and does not claim that a new capability already has one. |
| inventory4-C79 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An interrogative numeric minimum, including English and Spanish question forms, asks for an authorized decision instead of binding its number; an authorized answer can establish the minimum. |
| inventory4-C80 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A standalone N/A risk rationale remains disclaimed even when it copies a complete inventory scenario; a concrete undisclaimed rationale passes. |
| inventory4-C81 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An atomic “How many cases should this change cover?” question reuses the bounded budget slot; a separate decision remains separate. |
| inventory4-C82 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric HTTP-status or port reply answers its explicit atomic question in the gate and read-only status query, but cannot set a case minimum or close an unrelated/mixed decision, including a status-and-port question joined by “as well as”. |
| inventory4-C83 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Must include at least 12 distinct cases” and Spanish declarative modal wording bind twelve; actual question syntax still asks for clarification. |
| inventory4-C84 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric-only reply to “What happens at the port?” leaves the behavioral question unanswered; an explicit port-number question may accept one number. |
| inventory4-C85 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric-only reply cannot close two numeric decisions in one question, including two separate clauses without a conjunction. |
| inventory4-C86 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicit “no fewer than” or “no less than” twelve-case requirement, including Spanish “no menos de,” binds a typed minimum and blocks an undersized draft; an optional lower bound asks for clarification. |
| inventory4-C87 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A resolved issue minimum removes an atomic budget-only analysis question before drafting rather than leaving the issue waiting. |
| inventory4-C88 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A resolved issue minimum retains a mixed budget and behavioral question until the other decision is answered. |
| inventory4-C89 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A past count followed by an unrelated required rollback is not an unresolved historical minimum; an actual historical case requirement still asks for clarification. |
| inventory4-C90 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “12 or more distinct cases” binds a current minimum; a historical requirement remains a clarification rather than silently binding. |
| inventory4-C91 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An authorized “no minimum applies” answer removes only an atomic budget question while retaining the accepted provenance. |
| inventory4-C92 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | “No risk applies” cannot justify a positive area budget by quoting a scenario; “no risk score” stays a valid domain term. |
| inventory4-C93 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | English and Spanish timeout-unit questions accept one numeric answer when atomic; a mixed timeout-and-port question does not. |
| inventory4-C94 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Do not set” and “don't impose” a numeric case minimum require clarification; the affirmative action still binds. |
| inventory4-C95 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An active or historical case floor written as “at least twelve” requires clarification; an unrelated prior count does not. |
| inventory4-C96 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A slash-separated status/port question rejects a bare number while an HTTP/2 status-code question remains atomic. |
| inventory4-C97 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Number-first English and Spanish required floors bind; historical or denied variants still require clarification. |
| inventory4-C98 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A timeout question contrasting mobile versus desktop rejects one bare number; the atomic timeout question remains answerable. |
| inventory4-C99 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A contracted copular denial that twelve cases are not a requirement, including past tense and a hard requirement, asks for clarification; an affirmative requirement still binds. |
| inventory4-C100 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “In the past, at least 12 distinct cases were required” asks for clarification; a later explicit current minimum of six binds six, without borrowing twelve. |
| inventory4-C101 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A single “How many times should the API retry?” question accepts an authorized number; a question that also selects an HTTP status stays mixed. |
| inventory4-C102 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A concrete risk rationale paraphrasing the inventory’s credential acceptance and 401 outcomes passes; an unrelated identifier and one topic word do not justify the same allocation. |
| inventory4-C103 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A port number followed by a semicolon and a where/when location decision rejects a numeric-only answer; a single retry-count question remains atomic. |
| inventory4-C104 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicit 12+ case floor in English or Spanish binds twelve new cases and cannot disappear from the typed minimum. |
| inventory4-C105 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A positive area allocation that says no risk is associated with it rejects an otherwise exact inventory quotation. |
| inventory4-C106 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A minimum equal to the inherited owner inventory blocks when all validated draft IDs are inherited rather than new. |
| inventory4-C107 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A bare secondary numeric field such as status code followed by port rejects a numeric-only answer while one explicit field stays atomic. |
| inventory4-C108 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A number-first mandatory inclusion of twelve distinct cases binds twelve; a denied inclusion asks for clarification. |
| inventory4-C109 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Plural contracted and causal risk denials cannot ground an allocated area despite shared scenario terms; an affirmative rationale remains valid. |
| inventory4-C110 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A contracted denial in the next sentence cancels a stated case minimum and asks for clarification; an affirmative continuation preserves it. |
| inventory4-C111 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An unparsed comparative floor such as more than five new cases asks for clarification instead of silently omitting the minimum; historical failure counts remain nonbinding. |
| inventory4-C112 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A rationale calling its cited scenario no longer relevant cannot justify the area budget, while an affirmative cited scenario remains valid. |
| inventory4-C113 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | With no explicit minimum, publication consistency validation rejects a structurally valid but generic risk rationale even when derived-table slots are absent; grounded derived tables pass. An explicit minimum retains its distinct-case count contract. |
| inventory4-C114 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A mixed question about a case minimum and a separate test budget retains both decisions; a purely atomic case-minimum question remains replaceable. |
| inventory4-C115 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “We need 12 distinct cases” binds twelve new cases; a denied or interrogative form asks for clarification instead of silently omitting or imposing the floor. |
| inventory4-C116 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A Spanish statement that its cited inventory scenario is not relevant cannot ground a positive area budget; an affirmative citation remains valid. |
| inventory4-C117 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | One question asking for a TCP port or one question asking for a UDP port accepts an authorized number; a question asking for both ports or another field rejects a numeric-only answer. |
| inventory4-C118 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | Owner lines in fenced or indented Markdown examples are ignored, while a visible declaration after the example remains binding. |
| inventory4-C119 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A single historical case-count question accepts a numeric answer and retains it as context without authorizing the current minimum; mixed or nonnumeric questions still reject number-only replies. |
| inventory4-C120 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An authorized replacement that names both the old and new case minimum applies only the new count; conflicting or unspecified new counts still require clarification. |
| inventory4-C121 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A no-risk-for or sin-riesgo-para disclaimer cannot justify a positive area budget by quoting the exact inventory scenario; a domain term such as no risk score remains valid. |
| inventory4-C122 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An unrelated denial about test-case logging after a comma and conjunction does not revoke a current twelve-case minimum; a demonstrative denial of that minimum still asks for clarification. |
| inventory4-C123 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric reply cannot settle which cases use a given HTTP status; a question asking for the status value of invalid cases remains atomic. |
| inventory4-C124 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An area rationale explicitly marking an otherwise exact cited scenario as not covered cannot justify its positive allocation; affirmative coverage remains valid. |
| inventory4-C125 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An unrelated coordinated denial without a comma does not revoke a current case minimum; a demonstrative denial of that minimum remains ambiguous. |
| inventory4-C126 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A minimum conditional on broader future coverage does not bind the current issue, while a later explicit current minimum does. |
| inventory4-C127 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A question about the meaning of an HTTP status requires prose through collection and evidence query; a single value question remains numeric. |
| inventory4-C128 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A question seeking separate success/error status values rejects one bare number, while HTTP/2 version notation does not create a second field. |
| inventory4-C129 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A declarative case minimum cannot be treated as a replaceable question or closed with a numeric reply; an actual atomic budget question can. |
| inventory4-C130 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A question about the purpose or use of an HTTP status code needs a prose answer in English or Spanish; a question asking for its numeric value remains atomic. |
| inventory4-C131 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A current verb-first requirement with a spelled-out case count asks for numeric clarification instead of silently omitting the floor; a historical count stays nonbinding. |
| inventory4-C132 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicit case floor exceeding the row capacity left after required requirement rows blocks before drafting; a generated draft with additional rows also fails with a bounded case-budget diagnostic. |
| inventory4-C133 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A same-area risk rationale with three specific scenario terms including two from one case is accepted without requiring the complete scenario phrase; an unrelated or disclaimed rationale remains rejected. |
| inventory4-C134 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A question identifying an endpoint or service that mentions an HTTP status or port cannot be closed by a bare number; a question asking for that field's value can. |
| inventory4-C135 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An authorized replacement using “instead of” or “rather than” retains the new case count and excludes only the superseded issue minimum; incomplete or conflicting replacement remains ambiguous. |
| inventory4-C136 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A current case minimum followed by a referential optionality clause asks for clarification instead of binding the count; an unrelated optional feature does not revoke a current minimum. |
| inventory4-C137 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A modal-first numeric requirement such as “Must include 12 distinct new cases” binds that count before drafting; a spelled-out or denied floor still requires clarification. |
| inventory4-C138 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Spelled-out English or Spanish minima above twenty, including compound words, require a numeric clarification instead of silently dropping the floor. |
| inventory4-C139 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | A nested SDD path already admitted by the catalog remains valid in a bounded ownership diagnostic; proposed new paths still obey their separate stricter grammar. |
| inventory4-C140 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A mandatory verb before a spelled-out case count, including a compound count and a new-case modifier, asks for numeric clarification instead of silently omitting the floor. |
| inventory4-C141 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | An authorized answer to an ownership question can give an exact registered catalog ID or existing path directly; the selected plan must agree, including for a nested path. |
| inventory4-C142 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | An unknown direct owner answer cannot silently fall back to a strong title match or confirm a new capability without an explicit declaration. |
| inventory4-C143 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A budget or numeric question with a second decision introduced by an auxiliary or bare “how” remains open even with a single question mark; atomic questions still accept a single answer. |
| inventory4-C144 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | Direct answers and visible owner declarations preserve the exact case of a registered SDD path; a differently cased path cannot select that owner. |
| inventory4-C145 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Unique” and “independent” case wording binds an explicit current minimum; a historical requirement remains a clarification rather than a silent current floor. |
| inventory4-C146 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A risk rationale saying no risks exist for a cited scenario cannot justify a positive area budget merely by quoting that scenario. |
| inventory4-C147 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A number-first spelled-out required case floor in English or Spanish asks for digits instead of disappearing; an unrelated tested count does not bind. |
| inventory4-C148 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A standalone plural “No risks:” rationale cannot justify an area budget merely by quoting an exact inventory scenario. |
| inventory4-C149 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicit issue floor above the supported envelope stays blocked after a number-only lower answer; an explicit replacement can set a supported floor, including through the gate use case. |
| inventory4-C150 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A numeric lower bound phrased as a tentative inclusion stays ambiguous and asks for an authorized decision; a separate mandatory floor and an explicit authorized answer retain their binding meaning. |
| inventory4-C151 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | A reply to a generic operational-responsibility question cannot override the issue's declared SDD owner; a question explicitly about catalog capability or SDD owner/path can carry an authorized owner answer. |
| inventory4-C152 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A recommended case count is not binding; a separate mandatory count remains binding and an unresolved recommendation asks for clarification. |
| inventory4-C153 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | “Which SDD should own this behavior?” authorizes a direct catalog owner answer; an unrelated responsibility question does not. |
| inventory4-C154 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A stated case count described as unnecessary is unresolved rather than binding; a plainly required count remains binding. |
| inventory4-C155 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status-code question with a subordinate “when a request is invalid” condition accepts one number; “and when should it retry” remains a second decision. |
| inventory4-C156 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status-code question that also requests an exact error payload or response headers cannot be closed by one number; an invalid-payload condition alone does not request another artifact. |
| inventory4-C157 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | One Spanish “¿Cuál es el puerto?” question accepts an authorized number; a question that also asks for an error remains open. |
| inventory4-C158 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | One independent- or unique-case budget question is reused and can accept an authorized numeric answer; a mixed scenario-selection question remains open. |
| inventory4-C159 | presentation | SDD-I1253-U4-R5 | A catalog-admitted path containing backticks and link syntax remains literal in both localized owner diagnostics, without changing catalog path admission. |
| inventory4-C160 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An atomic modal-first status-code question accepts one authorized number through collection and evidence query; a coordinated status-and-port question still needs separate answers. |
| inventory4-C161 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An adjacent pronoun or case noun calling a stated minimum unnecessary requires clarification; an unrelated logging denial leaves the explicit minimum intact. |
| inventory4-C162 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Spelled zero or Spanish first-person plural mandatory wording cannot silently erase a case floor; ask for digits and a positive, supported minimum. |
| inventory4-C163 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric case requirement phrased in the past tense stays unresolved until the maintainer reaffirms it; a distinct current clause binds its own floor. |
| inventory4-C164 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | The latest authorized owner answer may select an exact catalog ID or SDD path in affirmative prose; a negated, incidental, unknown, or unresolved answer cannot silently fall back to title ranking or an older answer. |
| inventory4-C165 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | A future-only condition after a numeric floor does not impose that floor on current work; a separate current minimum remains binding. |
| inventory4-C166 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | “Need not meet” negates a case floor and requests clarification instead of binding its number. |
| inventory4-C167 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | An indirect “asks whether” or “unclear whether” statement about a numeric floor requests clarification, while a declarative floor remains binding. |
| inventory4-C168 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An unqualified no-minimum answer does not clear conflicting issue floors; only an explicit replacement closes the canonical question. |
| inventory4-C169 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A completed test count does not establish a new minimum even when reported as a lower bound; a separate current mandatory count still binds, and a past requirement remains unresolved. |
| inventory4-C170 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Spanish numeric verb-first requirements such as “Se requieren 12 casos distintos” reach the typed issue minimum and reject an undersized inventory; denied, interrogative or conflicting counts require clarification. |
| inventory4-C171 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | First-person singular Spanish numeric requirements such as “Necesito 12 casos nuevos” and “Requiero 12 pruebas” bind the issue floor; denied, interrogative, spelled-out or conflicting forms require clarification. |
| inventory4-C172 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An atomic “How many cases do we need?” question accepts an authorized number, while a second case-selection decision remains open. |
| inventory4-C173 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | A current referential reaffirmation of a future-only numeric floor requests clarification; a future-only condition without current reaffirmation remains nonbinding. |
| inventory4-C174 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric “case floor at 12 distinct cases” binds twelve; a denied floor requires clarification. |
| inventory4-C175 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4 | A question about which catalog capability runs tests cannot authorize a change of the requested behavior's SDD owner. |
| inventory4-C176 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Fenced and inline issue examples cannot authorize a case floor; visible prose still binds its explicit minimum. |
| inventory4-C177 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric floor followed by “need not be included” or “needn’t be included” asks for clarification instead of binding. |
| inventory4-C178 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A separate denial that refers to the case floor disputes the preceding numeric minimum; an affirmative reference does not. |
| inventory4-C179 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Tentative sufficiency such as “could be enough” cannot turn a proposed count into a mandatory floor. |
| inventory4-C180 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | Fenced catalog-name examples cannot corroborate a proposed owner; only visible issue behavior or an explicit authorized owner decision can. |
| inventory4-C181 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A single subject-qualified HTTP-status question accepts one numeric answer; a mixed status-and-payload or endpoint-selection question remains open. |
| inventory4-C182 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | An explicit zero minimum remains unresolved after a numeric-only answer; only an affirmative authorized replacement establishes a supported floor. |
| inventory4-C183 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | A completed case addition is historical evidence, while a separate current mandatory clause still binds its own floor. |
| inventory4-C184 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A comma-separated pair of case modifiers cannot hide a mandatory floor; the same wording about completed work is not binding. |
| inventory4-C185 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A current copular obligation (“there must be 12 distinct cases”) binds the floor; denied, unsupported and historical variants require clarification. |
| inventory4-C186 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | “At least a dozen distinct test cases” is an unresolved explicit floor until a maintainer supplies digits; completed history alone does not bind. |
| inventory4-C187 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A single at-least-prefixed case-count question accepts a numeric answer; a mixed question still requires its second decision. |
| inventory4-C188 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An unrelated retry count followed later by test cases does not trigger a case-budget question; an immediate unsupported case modifier still requests clarification. |
| inventory4-C189 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An explicit count directly before a bounded multiword case phrase asks for numeric clarification; unrelated retry counts stop at separators or another quantity noun. |
| inventory4-C190 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Written-number comparative floors (“twelve or more”, “doce o más”) ask for digits; completed history alone does not bind. |
| inventory4-C191 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric case range asks for clarification before drafting; a retry range followed by a case reference does not. |
| inventory4-C192 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A single contextual timeout question with an explicit unit accepts one numeric reply; mixed port or client comparison questions remain open. |
| inventory4-C193 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A question selecting which cases the minimum applies to remains open; a number cannot replace it, while a genuine atomic count question accepts one number. |
| inventory4-C194 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A required numeric case range remains ambiguous even when its upper endpoint matches a mandatory-count pattern; a date containing digits is not a case range. |
| inventory4-C195 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A completed failed-case count, including an at-least count, does not bind a new minimum; a separate mandatory clause binds its own floor. |
| inventory4-C196 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | “Different cases” expresses a distinct-case floor in lower-bound and required forms, and one atomic count question accepts a number while case selection stays open. |
| inventory4-C197 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | “Must have” and “has to include” bind an explicit case floor; a denied must-have form remains unresolved. |
| inventory4-C198 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A case minimum joined to a separate scenario budget remains mixed in English or Spanish; one number cannot replace the second decision. |
| inventory4-C199 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A contracted denial of unrelated logging does not revoke a current case floor, while a denial of that same floor still requires clarification. |
| inventory4-C200 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A written minimum in copular English or Spanish asks for digits before drafting; a completed historical count remains nonbinding. |
| inventory4-C201 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A case minimum offered as an alternative to a separate test or scenario budget cannot accept a bare number as one atomic answer. |
| inventory4-C202 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | In the full gate, a numeric reply to an alternative case/test-budget question leaves the question open and does not set the typed floor. |
| inventory4-C203 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A completed observed count, including an at-least count, does not bind a new minimum; a separate mandatory clause binds its own floor. |
| inventory4-C204 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A bare copular case floor binds its number just like the “is at” form; a direct denial asks for clarification and historical wording does not bind. |
| inventory4-C205 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A bare denial continuing a matched case-floor clause asks for clarification, while a denial of unrelated logging leaves the floor bound. |
| inventory4-C206 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A past-perfect case requirement is historical and unresolved until currently reaffirmed; a completed past-perfect test count is observation, not a new floor. |
| inventory4-C207 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A case minimum scoped to each area requires clarification instead of becoming a global total; a bare numeric answer cannot change scope, while an explicit global replacement binds. |
| inventory4-C208 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A fenced or inline authorized-answer example cannot replace or remove an issue minimum; a visible explicit replacement remains authoritative. |
| inventory4-C209 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status question that also requests a response body cannot be closed with a number alone in either the gate or evidence query; a request-body condition remains atomic. |
| inventory4-C210 | case-budget | SDD-I1253-U4-R2 | A concrete risk scenario may deny unrelated users access to protected reports; the word “unrelated” inside the scenario does not disclaim that risk. |
| inventory4-C211 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Need 12 more distinct cases” is relative to an unspecified baseline and asks for an absolute current floor instead of losing the requirement. |
| inventory4-C212 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Two different case IDs with the same normalized executable scenario cannot meet a distinct-case minimum or pass publication validation. |
| inventory4-C213 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A malformed numeric-only answer such as “12,” remains pending in both the gate and evidence query and cannot set a case minimum. |
| inventory4-C214 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A bare authorized answer ending in a sentence period such as “12.” is interpreted as twelve; malformed numeric literals in issues or answers remain unresolved. |
| inventory4-C215 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A named previous case floor or prior need for numeric or written cases requires clarification unless a separate current floor is stated; a completed past test count remains observational. |
| inventory4-C216 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A bare numeric answer with comma or period grouping remains pending because its meaning varies by locale; ungrouped digits work in the gate and evidence query, including the Spanish canonical budget question. |
| inventory4-C217 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A terminal comma or whitespace after punctuation cannot make a duplicate executable scenario distinct under another case ID. |
| inventory4-C218 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status question accompanied by or alongside a response body or payload remains mixed; a numeric-only answer cannot close the artifact decision. |
| inventory4-C219 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Grouped case counts in issue prose use the effective issue locale: English comma and Spanish period grouping can bind, while mismatched or unsupported grouping asks for clarification before drafting. |
| inventory4-C220 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status question that also specifies a response format remains mixed when introduced with “while also”; a number alone leaves that artifact decision unresolved. |
| inventory4-C221 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A separate instruction after a numeric question or an inline “also specify” request remains unresolved by a number; the canonical budget card's numeric-format instruction still permits digits. |
| inventory4-C222 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | “At least 12 cases should be enough” and “would be sufficient” require clarification before imposing a case floor; a stated mandatory floor still binds. |
| inventory4-C223 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A spelled-out first-person Spanish minimum such as “Requerimos doce casos distintos” requires digit clarification; the numeric form binds the floor. |
| inventory4-C224 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A per-category status or port question needs a mapping; a bare number cannot close it unless the question explicitly requests one shared value. |
| inventory4-C225 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Historical context permits a numeric answer only when the question directly asks for the previous case count; causal questions stay open. |
| inventory4-C226 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A spelled-out copular requirement such as “There must be a dozen cases” requires digit clarification; the numeric form binds the floor. |
| inventory4-C227 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A scenario that expressly says it is not a risk cannot ground its area allocation even when the rationale is unchanged; domain terms such as “no risk score” remain valid. |
| inventory4-C228 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A mandatory floor for every module stays scoped when “are required” or “must be included” separates the case phrase from its per-module qualifier; a whole-project floor stays global. |
| inventory4-C229 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A leading per-module or per-component obligation with “must have” or “needs” does not become a whole-project floor; a project-wide obligation still binds. |
| inventory4-C230 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status-code question that also requests a response Content-Type header or value stays mixed; an invalid request Content-Type remains an atomic status condition. |
| inventory4-C231 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Repeated atomic budget questions, including a canonical plus a replaceable one, collapse to one decision even with no issue floor; conflicting answers on a legacy same-round card require a new decision instead of selecting by question order or silently preferring the canonical answer. |
| inventory4-C232 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A scenario and copied area rationale that say a risk “does not cover” the cited behavior fail the risk-justification gate. |
| inventory4-C233 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A current count followed by an explicit directive not to treat or count that number as a binding minimum remains unresolved; an unrelated logging denial cannot revoke a mandatory case floor. |
| inventory4-C234 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | Verb-first questions asking who should own the SDD carry an owner clarification, while a question about an operational task cannot. |
| inventory4-C235 | ownership | SDD-I1253-U4-R4, SDD-I1253-U4-R5 | The newest authorized owner comment wins even when its question appears earlier in the card; conflicting owner answers in one comment block drafting. |
| inventory4-C236 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Paraphrases with the same executable precondition and outcome count once; a changed outcome or explicit negation remains a separate scenario. |
| inventory4-C237 | case-budget | SDD-I1253-U4-R1 | Reversing the authenticate and authorize actions remains a distinct executable case, while a copular state paraphrase still collides with its equivalent. |
| inventory4-C238 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2 | A newer numeric answer to an atomic budget question binds even when an older canonical question retained a nonnumeric answer; a later nonnumeric answer cannot silently revoke a floor, and conflicting choices in one round still ask for clarification. |
| inventory4-C239 | ownership | SDD-I1253-U4-R3 | A catalog-capability owner question ending in “this” or “it” carries an authorized selection, while a question about an operational job does not. |
| inventory4-C240 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numeric status answer cannot close a separately requested JSON error body; an invalid JSON request body remains an atomic status condition. |
| inventory4-C241 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A current-first five-case minimum explicitly replacing a previous twelve-case minimum binds five; a denied or unclear replacement cannot lower the old floor. |
| inventory4-C242 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | At least twelve additional distinct test cases are required as a current floor; a historical observation does not bind it. |
| inventory4-C243 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A minimum number of cases and a separate number of tests require two answers; one numeric-only reply leaves the mixed question open. |
| inventory4-C244 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “It is not the case that at least twelve cases are required” cannot establish the apparent floor and asks for clarification. |
| inventory4-C245 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “At least twelve cases do not have to be added” cannot establish the apparent floor and asks for clarification. |
| inventory4-C246 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | One authorized comment can answer separate owner questions with one capability ID and its registered SDD path; distinct capabilities or paths still block drafting. |
| inventory4-C247 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A correction naming only an older case minimum does not establish a new operative floor and must ask for clarification. |
| inventory4-C248 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Two alternative current floors before an explicit replacement stay ambiguous, whether the second number repeats a minimum keyword or not. |
| inventory4-C249 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Two asserted current case minima joined by “and” before replacing an older floor require clarification instead of silently choosing either figure. |
| inventory4-C250 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A future-only twelve-case count reaffirmed as required now needs clarification, while a future-only count without reaffirmation stays nonbinding. |
| inventory4-C251 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An explicit three-case floor still rejects an ungrounded area rationale; a concrete citation passes, and a copied scenario called not considered a risk cannot justify the allocation. |
| inventory4-C252 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A status-code question for comma-separated success and failure response classes cannot be closed by one numeric answer; an atomic invalid-request status remains numeric. |
| inventory4-C253 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A bare numeric answer longer than 3,000 characters is rejected by the same reply-size bound as prose; an exact-boundary integer remains accepted for an atomic question. |
| inventory4-C254 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An explicit issue minimum still generates scenario-grounded area rationales before independent publication validation; the budget table remains consistent with its three cases. |
| inventory4-C255 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | The gate rejects a copied scenario in an area rationale when the rationale disclaims its relevance, including a denial phrased with “in” or “present”; the concrete scenario remains required. |
| inventory4-C256 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R4, SDD-I1253-U4-R5 | An authorized answer naming the responsible catalog capability selects its exact ID; a negated claim does not select it. |
| inventory4-C257 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A possible twelve-case suggestion phrased with “could have” does not bind a floor, while a separately required twelve-case floor remains operative. |
| inventory4-C258 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A retained numeric answer from an older card cannot authorize a later card that asks only about another decision; the current card round alone supplies budget authority. |
| inventory4-C259 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | An explicit case minimum still yields a concrete scenario-grounded area rationale in both the domain renderer and incremental assembly; it cannot switch to generic prose. |
| inventory4-C260 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A single question requesting independent case and unique test counts, including Spanish wording, remains two decisions; a numeric-only answer cannot close both. |
| inventory4-C261 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | The 48-row consistency fixture has distinct observable input conditions or publication transitions even after ordinal labels are removed; repeated behavior cannot claim extra cases by numbering alone. |
| inventory4-C262 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A global count beside an independent per-area floor remains unresolved until the scoped obligation is clarified; the global number alone cannot discharge it. |
| inventory4-C263 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A single count phrase that asks for case and test quantities stays mixed even without a second `number of` phrase; `test cases` remains one quantity. |
| inventory4-C264 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Two executable scenarios that differ only by a row, example or variant ordinal count once; meaningful numeric outcomes remain distinct. |
| inventory4-C265 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A present numeric floor after a future-only condition in the same sentence remains unresolved rather than disappearing with the future clause; a purely future floor stays nonbinding. |
| inventory4-C266 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Numeric response-class alternatives such as `2xx/4xx` or `200/404` need separate decisions; the protocol version `HTTP/2` remains a single context. |
| inventory4-C267 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A comma followed by a request to provide, include or attach a recovery action is a second decision; a single numeric answer cannot close it. |
| inventory4-C268 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A request for an HTTP status code including its response body needs separate answers; one bare number cannot close both, while a status-only control remains atomic. |
| inventory4-C269 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Selecting which of these or those cases belong to a minimum requires case identities; a bare number cannot replace the selection. |
| inventory4-C270 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A retained same-round budget answer cannot authorize a different active card question; completed legacy cards with no remaining questions retain their accepted answer. |
| inventory4-C271 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A present numeric floor explicitly required now stays binding before a separate if-later condition; a future-only floor remains excluded. |
| inventory4-C272 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | “Never required” after an apparent case floor remains ambiguous; an affirmative required control remains binding. |
| inventory4-C273 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A referential statement that the minimum is not binding disputes an earlier affirmative floor, while a binding reaffirmation preserves it. |
| inventory4-C274 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A separate per-area count cannot be discharged by one global minimum; an area description without a count does not block the global floor. |
| inventory4-C275 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | Historical observations cannot settle an explicitly denied written minimum without clarification. |
| inventory4-C276 | ownership | SDD-I1253-U4-R3, SDD-I1253-U4-R5 | A catalog-owner question retains authorized owner-answer provenance, while operational task responsibility does not select an SDD. |
| inventory4-C277 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A minimum HTTP status for one test case remains a status decision, while a minimum number of test cases remains a budget decision. |
| inventory4-C278 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A per-area count introduced by “requires at least” or “needs a minimum of” remains separate from a global floor, including when it appears alone. |
| inventory4-C279 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A conditional HTTP-status mapping based on whether a condition holds needs more than one answer; a single-condition status question remains atomic. |
| inventory4-C280 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A retained numeric budget answer from a completed legacy card cannot discharge a newly parsed, different budget question. |
| inventory4-C281 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A current per-area case count remains scoped beside a global floor; an unqualified replacement claim in issue prose still needs clarification. |
| inventory4-C282 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A new case ID repeating a normalized executable scenario in the retained owner's standard inventory cannot count toward a distinct new-case minimum; a malformed standard table blocks with a specific diagnostic, while legacy prose remains for maintainer review. |
| inventory4-C283 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Copying an inventory scenario that explicitly denies posing a risk cannot justify its positive area allocation. |
| inventory4-C284 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A conditional shared HTTP status does not collapse per-category decisions into one numeric answer; an explicit shared-value decision remains atomic. |
| inventory4-C285 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A current or historically required half-dozen case floor asks for numeric clarification; a completed half-dozen observation does not become a current floor. |
| inventory4-C286 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A requirement that each area should include three distinct cases stays scoped and cannot be collapsed into a global floor, with or without a separate global minimum. |
| inventory4-C287 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A retained same-round no-minimum answer conflicting with an explicit issue minimum asks a fresh budget question and cannot publish or silently erase the issue floor. |
| inventory4-C288 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A collective allocation that all areas should include three distinct cases stays scoped, with or without a separate global floor. |
| inventory4-C289 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A trusted plan carrying an accepted minimum asks for a fresh budget decision when a later unrelated clarification would otherwise drop it; an older unaccepted reply alone remains nonbinding. |
| inventory4-C290 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A copied inventory scenario followed by an explicit denial that it is a real risk cannot justify a positive area allocation. |
| inventory4-C291 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A pending publication retry preserves an already accepted case minimum and validates its cases without asking another budget question. |
| inventory4-C292 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Overlapping numeric-floor grammar counts one current replacement once and retains a distinct historical floor without false ambiguity. |
| inventory4-C293 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A bare answer cannot turn a per-area allocation into the one global minimum; an explicit scoped-to-global replacement is required. |
| inventory4-C294 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A minimum expressly called nonbinding in the same clause asks for clarification instead of binding its number. |
| inventory4-C295 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A numbered adjacent denial of the preceding case requirement makes the claimed floor ambiguous. |
| inventory4-C296 | case-budget | SDD-I1253-U4-R1, SDD-I1253-U4-R5 | A contracted negation and its expanded form describe one executable scenario; positive polarity remains distinct. |
| inventory4-C297 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | Comma-separated numeric response classes need separate values, while one class remains an atomic status question. |
| inventory4-C298 | case-budget | SDD-I1253-U4-R2, SDD-I1253-U4-R5 | A concrete copied scenario cannot justify a positive budget when its rationale denies meaningful risk from the change. |

### 15. Documentation and discoverability

Actualizar `specs/pre-branch-sdd-gate.md` dentro de `issue-start-and-sdd-readiness`. Usar `specs/README.md` como referencia para justificar el presupuesto cuando la issue no fija un mínimo. La navegación del documento actualizado se genera desde el inventario de rutas del host; este delta no añade una lista de navegación independiente.

| Path | Change |
| --- | --- |
| specs/pre-branch-sdd-gate.md | update |
| specs/README.md | reference |
| docs/issues/pre-branch-sdds.mdx | update |

[specs/pre-branch-sdd-gate.md](pre-branch-sdd-gate.md) · [specs/README.md](README.md)

### 16. Acceptance scenarios

En una reproducción del enrutamiento de #1140, cuando el comportamiento principal solicitado pertenece a `guarded-pull-request-approval` y su SDD, el gate selecciona ese propietario con evidencia del catálogo y del comportamiento, o se detiene antes de publicar con un diagnóstico que identifica los candidatos y solicita una selección humana. No acepta que un path pertenezca a cualquier catálogo como prueba suficiente ni elige por similitud débil. Si el texto autorizado nombra explícitamente la capacidad o SDD propietaria y el plan difiere, bloquea con un diagnóstico específico. La SDD incorrecta ya publicada no se presenta como válida; el borrador fallido y la ejecución se conservan como evidencia histórica, no como prueba de que el generador esté corregido. Según el caso concreto indicado en la issue, un mínimo explícito de 12 con solo 5 casos distintos rechaza la publicación; las repeticiones y los casos heredados no elevan el recuento. Sin mínimo explícito, se exige un presupuesto positivo justificado por riesgo, y una cifra histórica o ambigua provoca una pregunta en lugar de convertirse en restricción.

El inventario acepta dos flujos con las mismas acciones en orden inverso como casos distintos, aunque sigue rechazando paráfrasis del mismo estado y resultado. En la historia de aclaraciones, una respuesta numérica válida de la ronda más reciente no queda oculta por una respuesta canónica no numérica de una ronda anterior; las respuestas incompatibles de una misma ronda piden aclaración. Una pregunta explícita sobre qué capacidad del catálogo debe poseer “this” o “it” acepta una selección autorizada, mientras que la responsabilidad de un trabajo operativo no cambia el propietario de la SDD.

### 17. Requirements traceability

`SDD-I1253-U4-R1` exige conservar y aplicar el mínimo explícito antes de publicar; `SDD-I1253-U4-R2` cubre el presupuesto positivo justificado cuando no lo hay. `SDD-I1253-U4-R3` exige que el comportamiento principal coincida con un único propietario catalogado y pregunta si hay ambigüedad. `SDD-I1253-U4-R4` bloquea una selección que contradiga una decisión explícita y conserva el propietario en todas las fases. `SDD-I1253-U4-R5` da un diagnóstico específico y preserva el resultado negativo anterior. El inventario y los mapeos siguientes son recíprocos; su validez estructural no demuestra por sí sola el comportamiento ejecutado.

| Requirement | Cases |
|---|---|
| SDD-I1253-U4-R1 | inventory4-C228, inventory4-C226, inventory4-C223, inventory4-C222, inventory4-C211, inventory4-C212, inventory4-C213, inventory4-C214, inventory4-C215, inventory4-C216, inventory4-C217, inventory4-C219, inventory4-C208, inventory4-C207, inventory4-C206, inventory4-C205, inventory4-C204, inventory4-C203, inventory4-C200, inventory4-C197, inventory4-C199, inventory4-C195, inventory4-C196, inventory4-C194, inventory4-C190, inventory4-C191, inventory4-C189, inventory4-C185, inventory4-C186, inventory4-C182, inventory4-C183, inventory4-C184, inventory4-C176, inventory4-C177, inventory4-C178, inventory4-C179, inventory4-C171, inventory4-C174, inventory4-C173, inventory4-C170, inventory4-C169, inventory4-C163, inventory4-C161, inventory4-C162, inventory4-C01, inventory4-C10, inventory4-C15, inventory4-C17, inventory4-C18, inventory4-C21, inventory4-C22, inventory4-C23, inventory4-C25, inventory4-C32, inventory4-C33, inventory4-C34, inventory4-C35, inventory4-C36, inventory4-C37, inventory4-C38, inventory4-C40, inventory4-C41, inventory4-C42, inventory4-C45, inventory4-C46, inventory4-C48, inventory4-C50, inventory4-C53, inventory4-C54, inventory4-C56, inventory4-C57, inventory4-C66, inventory4-C68, inventory4-C69, inventory4-C71, inventory4-C73, inventory4-C75, inventory4-C76, inventory4-C79, inventory4-C83, inventory4-C86, inventory4-C87, inventory4-C89, inventory4-C90, inventory4-C91, inventory4-C94, inventory4-C95, inventory4-C97, inventory4-C99, inventory4-C100, inventory4-C104, inventory4-C106, inventory4-C108, inventory4-C110, inventory4-C111, inventory4-C115, inventory4-C119, inventory4-C120, inventory4-C122, inventory4-C125, inventory4-C126, inventory4-C131, inventory4-C132, inventory4-C135, inventory4-C136, inventory4-C137, inventory4-C138, inventory4-C140, inventory4-C145, inventory4-C147, inventory4-C149, inventory4-C150, inventory4-C152, inventory4-C229, inventory4-C231, inventory4-C233, inventory4-C236, inventory4-C237, inventory4-C238, inventory4-C241, inventory4-C242, inventory4-C244, inventory4-C245, inventory4-C247, inventory4-C248, inventory4-C249, inventory4-C250, inventory4-C260, inventory4-C261, inventory4-C262, inventory4-C263, inventory4-C264, inventory4-C265, inventory4-C271, inventory4-C272, inventory4-C273, inventory4-C274, inventory4-C275, inventory4-C278, inventory4-C281, inventory4-C282, inventory4-C154, inventory4-C165, inventory4-C166, inventory4-C167, inventory4-C168, inventory4-C253, inventory4-C257, inventory4-C258, inventory4-C285, inventory4-C286, inventory4-C287, inventory4-C288, inventory4-C289, inventory4-C291, inventory4-C292, inventory4-C293, inventory4-C294, inventory4-C295, inventory4-C296 |
| SDD-I1253-U4-R2 | inventory4-C227, inventory4-C228, inventory4-C225, inventory4-C226, inventory4-C223, inventory4-C224, inventory4-C221, inventory4-C222, inventory4-C220, inventory4-C210, inventory4-C215, inventory4-C218, inventory4-C219, inventory4-C209, inventory4-C208, inventory4-C207, inventory4-C206, inventory4-C205, inventory4-C204, inventory4-C203, inventory4-C201, inventory4-C202, inventory4-C197, inventory4-C198, inventory4-C195, inventory4-C196, inventory4-C193, inventory4-C194, inventory4-C190, inventory4-C191, inventory4-C192, inventory4-C189, inventory4-C188, inventory4-C185, inventory4-C186, inventory4-C187, inventory4-C183, inventory4-C176, inventory4-C177, inventory4-C178, inventory4-C179, inventory4-C181, inventory4-C171, inventory4-C174, inventory4-C173, inventory4-C172, inventory4-C170, inventory4-C169, inventory4-C163, inventory4-C161, inventory4-C162, inventory4-C02, inventory4-C11, inventory4-C12, inventory4-C15, inventory4-C16, inventory4-C24, inventory4-C27, inventory4-C28, inventory4-C29, inventory4-C30, inventory4-C31, inventory4-C32, inventory4-C35, inventory4-C40, inventory4-C43, inventory4-C44, inventory4-C45, inventory4-C46, inventory4-C47, inventory4-C49, inventory4-C51, inventory4-C52, inventory4-C55, inventory4-C58, inventory4-C59, inventory4-C60, inventory4-C61, inventory4-C62, inventory4-C63, inventory4-C70, inventory4-C72, inventory4-C74, inventory4-C77, inventory4-C80, inventory4-C81, inventory4-C82, inventory4-C84, inventory4-C85, inventory4-C88, inventory4-C92, inventory4-C93, inventory4-C96, inventory4-C98, inventory4-C101, inventory4-C102, inventory4-C103, inventory4-C105, inventory4-C107, inventory4-C109, inventory4-C112, inventory4-C113, inventory4-C114, inventory4-C116, inventory4-C117, inventory4-C121, inventory4-C123, inventory4-C124, inventory4-C127, inventory4-C128, inventory4-C129, inventory4-C130, inventory4-C133, inventory4-C134, inventory4-C143, inventory4-C146, inventory4-C148, inventory4-C152, inventory4-C154, inventory4-C155, inventory4-C156, inventory4-C157, inventory4-C158, inventory4-C230, inventory4-C231, inventory4-C232, inventory4-C238, inventory4-C240, inventory4-C243, inventory4-C251, inventory4-C252, inventory4-C259, inventory4-C266, inventory4-C267, inventory4-C268, inventory4-C269, inventory4-C270, inventory4-C277, inventory4-C279, inventory4-C280, inventory4-C283, inventory4-C284, inventory4-C160, inventory4-C165, inventory4-C166, inventory4-C167, inventory4-C168, inventory4-C254, inventory4-C255, inventory4-C290, inventory4-C292, inventory4-C293, inventory4-C294, inventory4-C295, inventory4-C297, inventory4-C298 |
| SDD-I1253-U4-R3 | inventory4-C180, inventory4-C175, inventory4-C164, inventory4-C03, inventory4-C05, inventory4-C06, inventory4-C07, inventory4-C09, inventory4-C13, inventory4-C14, inventory4-C19, inventory4-C20, inventory4-C26, inventory4-C39, inventory4-C64, inventory4-C65, inventory4-C67, inventory4-C118, inventory4-C139, inventory4-C141, inventory4-C142, inventory4-C144, inventory4-C151, inventory4-C153, inventory4-C234, inventory4-C239, inventory4-C246, inventory4-C276, inventory4-C256 |
| SDD-I1253-U4-R4 | inventory4-C180, inventory4-C175, inventory4-C164, inventory4-C04, inventory4-C08, inventory4-C09, inventory4-C19, inventory4-C39, inventory4-C65, inventory4-C144, inventory4-C151, inventory4-C153, inventory4-C235, inventory4-C246, inventory4-C256 |
| SDD-I1253-U4-R5 | inventory4-C227, inventory4-C228, inventory4-C225, inventory4-C226, inventory4-C223, inventory4-C224, inventory4-C221, inventory4-C222, inventory4-C220, inventory4-C211, inventory4-C212, inventory4-C213, inventory4-C214, inventory4-C215, inventory4-C216, inventory4-C217, inventory4-C218, inventory4-C219, inventory4-C209, inventory4-C208, inventory4-C207, inventory4-C206, inventory4-C205, inventory4-C204, inventory4-C203, inventory4-C200, inventory4-C201, inventory4-C202, inventory4-C197, inventory4-C198, inventory4-C199, inventory4-C195, inventory4-C196, inventory4-C193, inventory4-C194, inventory4-C190, inventory4-C191, inventory4-C192, inventory4-C189, inventory4-C188, inventory4-C185, inventory4-C186, inventory4-C187, inventory4-C182, inventory4-C184, inventory4-C176, inventory4-C177, inventory4-C178, inventory4-C179, inventory4-C180, inventory4-C181, inventory4-C171, inventory4-C174, inventory4-C172, inventory4-C170, inventory4-C169, inventory4-C164, inventory4-C163, inventory4-C161, inventory4-C162, inventory4-C04, inventory4-C06, inventory4-C09, inventory4-C10, inventory4-C14, inventory4-C18, inventory4-C20, inventory4-C21, inventory4-C22, inventory4-C25, inventory4-C26, inventory4-C28, inventory4-C29, inventory4-C30, inventory4-C31, inventory4-C34, inventory4-C36, inventory4-C37, inventory4-C38, inventory4-C41, inventory4-C42, inventory4-C43, inventory4-C44, inventory4-C47, inventory4-C48, inventory4-C49, inventory4-C50, inventory4-C51, inventory4-C52, inventory4-C53, inventory4-C54, inventory4-C55, inventory4-C56, inventory4-C57, inventory4-C58, inventory4-C59, inventory4-C60, inventory4-C61, inventory4-C62, inventory4-C63, inventory4-C64, inventory4-C65, inventory4-C66, inventory4-C67, inventory4-C68, inventory4-C69, inventory4-C70, inventory4-C71, inventory4-C72, inventory4-C73, inventory4-C74, inventory4-C75, inventory4-C76, inventory4-C77, inventory4-C78, inventory4-C79, inventory4-C80, inventory4-C81, inventory4-C82, inventory4-C83, inventory4-C84, inventory4-C85, inventory4-C86, inventory4-C87, inventory4-C88, inventory4-C89, inventory4-C90, inventory4-C91, inventory4-C92, inventory4-C93, inventory4-C94, inventory4-C95, inventory4-C96, inventory4-C97, inventory4-C98, inventory4-C99, inventory4-C100, inventory4-C101, inventory4-C102, inventory4-C103, inventory4-C104, inventory4-C105, inventory4-C106, inventory4-C107, inventory4-C108, inventory4-C109, inventory4-C110, inventory4-C111, inventory4-C112, inventory4-C113, inventory4-C114, inventory4-C115, inventory4-C116, inventory4-C117, inventory4-C118, inventory4-C119, inventory4-C120, inventory4-C121, inventory4-C122, inventory4-C123, inventory4-C124, inventory4-C125, inventory4-C126, inventory4-C127, inventory4-C128, inventory4-C129, inventory4-C130, inventory4-C131, inventory4-C132, inventory4-C133, inventory4-C134, inventory4-C135, inventory4-C136, inventory4-C137, inventory4-C138, inventory4-C139, inventory4-C140, inventory4-C141, inventory4-C142, inventory4-C143, inventory4-C144, inventory4-C145, inventory4-C146, inventory4-C147, inventory4-C148, inventory4-C149, inventory4-C150, inventory4-C151, inventory4-C152, inventory4-C153, inventory4-C154, inventory4-C155, inventory4-C156, inventory4-C157, inventory4-C158, inventory4-C159, inventory4-C229, inventory4-C230, inventory4-C231, inventory4-C232, inventory4-C233, inventory4-C234, inventory4-C235, inventory4-C236, inventory4-C240, inventory4-C241, inventory4-C242, inventory4-C243, inventory4-C244, inventory4-C245, inventory4-C246, inventory4-C247, inventory4-C248, inventory4-C249, inventory4-C250, inventory4-C251, inventory4-C252, inventory4-C259, inventory4-C260, inventory4-C261, inventory4-C262, inventory4-C263, inventory4-C264, inventory4-C265, inventory4-C266, inventory4-C267, inventory4-C268, inventory4-C269, inventory4-C270, inventory4-C271, inventory4-C272, inventory4-C273, inventory4-C274, inventory4-C275, inventory4-C276, inventory4-C277, inventory4-C278, inventory4-C279, inventory4-C280, inventory4-C281, inventory4-C282, inventory4-C283, inventory4-C284, inventory4-C160, inventory4-C168, inventory4-C253, inventory4-C254, inventory4-C255, inventory4-C256, inventory4-C257, inventory4-C258, inventory4-C285, inventory4-C286, inventory4-C287, inventory4-C288, inventory4-C289, inventory4-C290, inventory4-C291, inventory4-C292, inventory4-C293, inventory4-C294, inventory4-C295, inventory4-C296, inventory4-C297, inventory4-C298 |

### 18. Implementation sequence

1. Reproduce the routing failure with a focused fixture matching #1140: the requested behavior is guarded pull-request approval, while the issue is entering the SDD gate. Resolve ownership from the catalog registration and the primary requested behavior. If evidence does not establish one owner, stop before branch publication and report the candidate capability IDs and paths; request a human selection. If authorized issue text explicitly names an owner and the plan selects another, stop with a specific mismatch diagnostic. For #1140, the expected owner is `guarded-pull-request-approval` and its SDD. Do not treat the corrected #1140 SDD as evidence that the generator is fixed, or rewrite the failed first draft as valid.
2. Carry an explicit numeric minimum from current issue requirements or authorized clarification into a typed plan value. Before publication, compare it with the count of distinct newly generated inventory cases and reject an undersized inventory; repeated runs and inherited cases do not add to that count. The #1140 regression fixture uses a minimum of 12 and a generated inventory of five, which must be rejected.
3. For every draft, require a positive numeric per-area budget justified by risk using `specs/README.md`, including when the issue sets an explicit floor. Do not impose a universal floor. Treat a historical or ambiguous number as an unresolved question and obtain authorized clarification rather than silently making it binding.
4. Exercise both budget paths and ownership ambiguity/mismatch in regression fixtures, then check the resulting contract and catalog publication outcomes against the retained owner in `specs/pre-branch-sdd-gate.md`.

### 19. Definition of Done

Definition of Done:

- A focused regression fixture for the #1140 behavior selects the catalogued approval owner, or blocks before branch publication with the candidate capability IDs and paths and a request for human correction when a unique owner cannot be established. An explicit authorized owner that conflicts with the plan produces a specific blocking diagnostic.
- An explicit numeric distinct-case minimum is retained as a typed plan value and enforced against the generated inventory before publication. A fixture with minimum 12 and five distinct new cases fails; repeated executions and inherited cases do not satisfy the minimum.
- Every draft requires a positive numeric per-area budget justified by risk consistent with `specs/README.md`, even with an explicit minimum; no universal threshold is introduced. Historical or ambiguous figures produce a clarification question, not a silent constraint.
- The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths and evidence agree with the generated view.
- These additions preserve the existing owning contract and cases in `specs/pre-branch-sdd-gate.md`. Structural counts or reciprocal tables alone do not establish semantic completeness or executed acceptance.

### 20. References and decisions

This is a bounded delta to the immutable existing owner, `specs/pre-branch-sdd-gate.md`, for capability `issue-start-and-sdd-readiness`; retain its current contract and cases. The standard governing risk-based case budgets is `specs/README.md`.

Issue and reproduction context: https://github.com/vypdev/copilot/issues/1253 and https://github.com/vypdev/copilot/actions/runs/50471338276. The issue reports the first published draft commit as `6d5bb777bba2cd9776ba7c069714b96fa6f6f28c`; retain that failed draft and run as historical evidence, not proof of a valid owner or a fixed generator.

The proposed regression fixture must capture the same catalog ambiguity and explicit twelve-case minimum. Confirmed ownership must be grounded in catalog evidence and the requested behavior; unresolved candidate selection remains a human decision.

### Verify the first SDD commit in a shallow checkout — #1263 (2026-12-19)

The first-commit replay in #1262 was blocked by the safe diagnostic “The
recorded first SDD commit is absent from the linked remote branch.” The exact
remote ref pointed to the recorded commit, whose sole actual parent was the
recorded base and whose only changed path was the owning SDD. A depth-one local
clone reproduced the false negative: Git's revision display omits the parent
at the shallow boundary, and a one-commit `diff-tree` omits its changed paths.
The first failed run and its blocked labels remain part of the record.

The Git adapter MUST continue to verify the exact linked ref and ancestry.
It reads the parent header from the immutable commit object, requires exactly
one parent equal to the recorded base, obtains that base object from the same
remote, and compares the two trees explicitly. Missing objects, a different
parent, a merge commit, an unrelated recorded commit, or any changed path
outside the owning SDD and permitted catalog outputs fail closed. No issue,
catalog, branch, permission, runner, or model configuration changes.

The incremental budget is one real shallow-repository integration case with
three independent assertions: the valid first commit is accepted, a wrong
recorded parent is rejected, and a two-parent commit on the same linked branch
is rejected. Existing adapter cases retain the missing commit, unrelated
commit, path allowlist, and normal publication controls. Run the full adapter
suite, typecheck, specification and documentation validators, full hook, and
exact-head CI, coverage and Review. After installation on the Issue workflow's
trusted branch, retry #1262 and require the Action's `branched` evidence before
implementation. A local pass alone does not establish that live recovery.

### Case-minimum review refinement — #1253 (2026-12-19)

The first #1256 Review failed on the exact head after CI passed. Preserve that
negative result. The update composer demotes the new draft's section 14 below the
retained owner's top-level headings. The case gate MUST count the IDs in the
validated new draft before composition, excluding inherited owner IDs. The
validated workspace port supplies those IDs; the application compares them
with the current issue minimum. The published composite remains the artifact
checked for catalog, path and publication consistency. A new or companion SDD
uses the same validated-draft identity contract.

The issue parser MUST accept an explicit positive minimum up to the fixed row
envelope (8,191 case rows after reserving one requirement row). It MUST ask for
clarification when a stated value is unsupported or when only a historical
minimum is given. A current minimum stated separately from historical context
remains current. Authorized answers changing a current issue minimum MUST
explicitly say they replace it. The blocking question MUST use the issue locale
and give answer examples that the parser accepts, including a replacement with
no minimum. The row envelope is a safety bound, not a recommended case target;
the publication byte bound can reject an otherwise valid numeric target.

| State | Visible issue action | Publication |
| --- | --- | --- |
| Current supported minimum | Validate new draft IDs and show the existing bounded case-budget diagnostic if short | Only after all gates pass |
| Historical, conflicting or unsupported minimum | Ask the localized replacement question on the existing issue card | Blocked |
| Authorized explicit replacement | Reassess the effective minimum with retained answer provenance | Only after all gates pass |

The table describes a single issue-card flow; no extra issue, branch, credential,
runner or model setting is introduced. Existing privacy-safe diagnostics and
the retained owner remain unchanged. A retry retains the first failed Review
and validation attempts as historical evidence.

The incremental test budget is **seven** distinct controls: one real adapter
assertion that update draft IDs survive composition; one use-case update that
meets its minimum despite demoted headings; one use-case check of the Spanish
clarification text; one parser boundary test for four-digit and unsupported
values; one historical-minimum parser test with a separate current minimum;
one plan parser bound test; and one parser test of the card's exact English and
Spanish replacement answers. The complete owner, budget, publication and
workflow suites remain required. Documentation: update
`docs/issues/pre-branch-sdds.mdx` and the catalog evidence together. Acceptance
requires these controls, specification validation, typecheck, the full hook,
and exact-head CI, coverage and Bugbot Review. The prior failed Review does not
qualify a later SHA.

### Second Review refinement — #1253 (2026-12-19)

The next #1256 Review failed on `fc9165fac` despite green CI, coverage and a
successful writer acknowledgment. Preserve the failed Review and its two
findings. For a draft without an explicit issue minimum, deriving an area
rationale by copying its first case scenario creates circular evidence: a
generic scenario can validate itself. The derived rationale MUST instead come
from an independently declared linked requirement behavior. Every scenario in
the area MUST contain specific behavior terms; the budget rationale MUST have
specific terms that overlap the area's scenarios. This lexical guard rejects
obvious filler and does not claim semantic adequacy without reviewer judgment.
The named case IDs and linked requirements remain unchanged by derivation.

A negated four-digit statement such as “do not need at least 1,000 cases” MUST
not become a binding minimum. Negation remains ambiguous and prompts the
localized clarification; it cannot silently erase a separate current minimum.
The parser recognizes common English and Spanish need/required negations.

The incremental budget adds **two** distinct controls to the prior seven: a
derived-budget test proving generic self-justification fails while a concrete
scenario passes, and a grouped-number negation test before and after the
number. Run the domain, use-case and real workspace suites, typecheck,
specification and documentation validators, graph update, full hook, then
exact-head CI, Codecov and Bugbot Review. Failure histories are immutable;
the new SHA alone can qualify for merge.

### Third Review refinement — #1253 (2026-12-19)

Review on `c29647f80` failed after CI, coverage and Codecov upload passed. Its
four new findings remain negative evidence. A current minimum phrased as
“distinct test cases” or “casos de prueba” MUST retain the numeric value. A
contracted negation such as “isn't needed” MUST ask for clarification rather
than bind that value. These are bounded language forms, not a claim that free
prose can always be parsed without ambiguity.

A proposed `new` capability with fewer than two catalog matches MUST block
before drafting unless the authorized issue text or owner answer explicitly
declares its unregistered capability ID. The optional exact proposed path may
be declared with that ID; a conflicting path does not authorize publication.
This confirms the human ownership decision without treating the model's `new`
action as sufficient evidence. When a registered owner has more than 32 SDD
paths, a diagnostic retains the explicitly selected path first, shows at most
32 safe paths and directs the maintainer to the full catalog. The bounded
presentation does not turn a valid catalog into an unclassified error.

The incremental budget adds **six** controls to the prior nine: the minimum
phrase and contracted-negation parser regressions, weak-new-owner and
33-path owner policy regressions, an integrated block before drafting, and
English/Spanish diagnostic presentation. The section-14 inventory now records
20 distinct cases across the full #1253 delta. Run focused and real adapter
tests, typecheck, specification and documentation validators, graph update and
the full hook, then exact-head CI, coverage, Codecov and Bugbot Review. No
earlier failed Review or historical #975 result is reclassified.

### Fourth Review refinement — #1253 (2026-12-20)

Review on `24e94d551` failed despite successful CI, coverage and Codecov
upload. Its four findings remain negative evidence. A denied minimum with a
modal verb, such as a statement that twelve cases should not be required,
MUST ask for clarification instead of binding twelve. A retained answer that
says it does not replace the issue minimum MUST NOT lower that minimum merely
because the word “replace” appears. Assess the current issue title as well as
the body, so an explicit title minimum is enforced. These bounded English and
Spanish forms do not claim to parse arbitrary free prose.

For every draft, one shared subject word is insufficient to
justify an area budget. Require at least two concrete terms from one inventory
scenario, or the exact behavior of a linked requirement as independently
declared in section 4. Every case scenario still needs concrete behavior terms;
the copied requirement text does not excuse a generic inventory. This remains
a lexical guard; human review decides semantic adequacy.

The four new controls extend the #1253 inventory from 20 to **24 distinct
cases**. Their focused domain and integrated use-case tests failed before the
correction and passed after it. Run the broader workspace adapter suites,
typecheck, specification and documentation validators, graph update and full
hook before pushing, then require final-SHA CI, Codecov and Bugbot Review. The
prior failed Reviews and the historical #975 result remain unchanged.

### Fifth Review refinement — #1253 (2026-12-20)

Review on `817d7d0d8` failed with two further actionable findings. Its first
remote coverage attempt also failed in a separate durable journal fixture:
the public diagnostic showed a file-handle synchronization still pending after
the fixture's five-second deadline. A same-SHA coverage retry is retained; no
host-level cause or successful coverage is inferred from that first attempt.
The failed Review and coverage remain visible.

A statement that a numeric minimum is *not mandatory* or *not obligatory*
MUST ask for clarification instead of binding the stated value, including
the bounded Spanish form. Ownership diagnostics show at most four credible
catalog owners; whenever that display limit is reached, the card MUST say
that it is bounded and direct the maintainer to the full catalog, even if
each shown owner has fewer than 32 paths. The four-owner message does not
claim that a fifth owner necessarily exists. No proposed owner is silently
chosen from an incomplete list.

Two distinct regressions extend the #1253 inventory from 24 to **26 cases**:
obligation denial and bounded owner presentation. Both failed before the
change and passed afterward. Repeat the focused and workspace suites,
typecheck, specification and documentation validators, graph update and full
hook; only the new exact head's CI, coverage, Codecov and Review can qualify
for merge. Preserve the separate #1106 journal investigation and every
earlier negative result.

### Sixth Review refinement — #1253 (2026-12-20)

Review on `9c6463aa1` failed with two further actionable findings despite
green Static, Build and full coverage on that SHA. Preserve the failed Review.
The earlier two-word lexical overlap and exact requirement-text alternatives
in the Second and Fourth refinements are superseded for new drafts: they did
not establish that an area rationale cited a concrete inventory scenario.
The current validator accepts either the complete normalized scenario phrase
from an operative case in the same area or at least three specific terms shared
with the area's scenarios, including two from one scenario. Derived budgets use
those same-area scenarios rather than unrelated requirement text. This is a
deterministic citation check;
maintainer and Bugbot review still judge whether the scenario and budget are
semantically adequate.

When a case minimum is ambiguous, ask its localized canonical question in the
same round as unrelated blocking questions, with a unique number. If an
existing model question already asks about that minimum, replace its text
with the canonical question instead of asking twice. The gate continues to
require answers to every question in the round; only an authorized answer to
the budget question can resolve the minimum. The previous condition that
asked only when no other questions existed is superseded.

Three distinct controls extend the #1253 inventory from 26 to **29 cases**:
a two-word unrelated rationale, simultaneous budget/unrelated questions with
a subsequent authorized answer, and canonical reuse of an existing budget
question. The first two failed before correction and passed afterward. The
third closes the exact 95% statement coverage gap seen in the first remote
attempt at `0dd2df9e5`; that failed coverage remains visible. Repeat the
focused and workspace suites, typecheck, specification and documentation
validation, graph update and full hook. Only final-SHA CI, coverage, Codecov
and Bugbot Review can qualify this PR for merge.

The next Review on `e40f4ea78` failed with five actionable findings while CI,
coverage and Codecov passed. Four concern the case-budget contract: a ninth
question could be persisted beyond the record limit; an authorized quantitative
case question could be ignored; one valid modifier order could be missed; and
an explicit denial could become a false minimum. The fifth found that C27–C29
were absent from the reciprocal requirement map. Preserve those failed results.

Five direct controls, C30–C34, extend the inventory to **34 cases**. When all
eight slots are occupied, keep every original question and combine the
canonical clarification with a bounded maintainer question. If no question
can fit the record limit, block before writing a card and direct the maintainer
to clarify the issue. This historical combination rule is superseded by the
Tenth Review refinement below: a full card without an atomic budget question
now blocks, preserving independent decisions. A quantitative requirement question can authorize its
answer as a typed minimum; historical questions remain excluded. New distinct
case wording is recognized in either order. Explicit denial is ambiguous,
never a positive minimum. Repeat the focused and full checks, including final
SHA Review; neither prior failed head becomes qualified retroactively.

### Seventh Review refinement — #1253 (2026-12-20)

Review on `179e7c136` failed with five actionable findings while CI, coverage
and Codecov passed. Preserve that failed Review. An authorized numeric-only
answer to the current case-minimum question must reach the typed minimum; the
ordinary SDD answer parser otherwise rejects answers shorter than three
characters. Keep that exception confined to numeric replies to a case-budget
question, and revalidate the exact accepted answer before publication. A zero
minimum is unsupported and must ask for clarification. An explicitly old
minimum must not bind without current confirmation. “Not a requirement” is a
denial, not a positive minimum. An authorized answer to which capability should
*own* the behavior must reach owner assessment as well as “owner” wording.

Five direct controls, C35–C39, extend the #1253 inventory to **39 distinct
cases**. Focused domain and use-case regressions failed before correction and
passed afterward. Repeat the workspace suites, typecheck, specification and
documentation validation, graph update and full hook. Only the next final
SHA's CI, coverage, Codecov and Bugbot Review can qualify for merge; no prior
failed head is reclassified.

### Eighth Review refinement — #1253 (2026-12-20)

Review on `f72762789` failed with two actionable findings despite successful
CI, coverage and Codecov. Preserve that failed Review. A question asking for
the previous run's minimum is historical even when it also says “minimum” and
“cases”; a numeric answer to that question cannot authorize the current
budget. A clause beginning “Previously, the minimum...” is an unresolved old
requirement, including when a later clause says it is unclear whether it still
applies. Ask for clarification instead of reporting no minimum. The historical
filter must continue to accept an explicit affirmative replacement in a
maintainer's authorized answer, and reject a denied replacement.

Two direct controls, C40–C41, extend the #1253 inventory to **41 distinct
cases**. The regressions failed before correction and passed afterward,
including the retained affirmative replacement control. Repeat focused and
full validation; only a new final SHA with CI, coverage, Codecov and Bugbot
Review passing can qualify for merge.

### Ninth Review refinement — #1253 (2026-12-20)

Review on `edf49e87d` failed with two actionable findings while CI, coverage
and Codecov passed. Preserve that failed Review. Modal denial also covers a
minimum that “should not be mandatory” or “shouldn't be obligatory,” with
Spanish obligation wording. Such text asks for clarification; it cannot bind
the numeric count. A model question that asks about both case budget and a
different blocking decision MUST NOT be replaced wholesale with the canonical
budget question. Keep the original question, use a separate slot for the
canonical budget answer and give only that answer budget authority. When all
eight slots are full, block with a specific action rather than combining the
mixed decisions into one unverifiable answer.

Three direct controls, C42–C44, extend the #1253 inventory to **44 distinct
cases**. The regressions failed before correction and passed afterward;
existing atomic-question reuse remains covered. Repeat the workspace suites,
typecheck, specification/documentation validation, graph update and full hook.
Only a new final SHA with CI, coverage, Codecov and Bugbot Review passing can
qualify for merge.

### Tenth Review refinement — #1253 (2026-12-20)

Review on `32391bc39` failed with five findings even though CI, coverage and
Codecov passed. Preserve that failed Review. Two controls reproduce distinct
decision fusion on a full eight-question card and budget authorization from a
legacy card containing only a mixed question. The gate now blocks a full card
unless it can reuse an atomic budget-only question, and only the canonical or
proven atomic budget question may authorize a minimum. The undersized draft
control now supplies three validated case IDs rather than relying on an empty
mock count. Documentation follows these exact outcomes.

The numeric-width finding does not reproduce: the existing ordinary
three-character answer rule accepts numeric-only 174 and 8,191, and both
values reach the typed minimum in integrated controls. The short-answer
exception exists for one- and two-digit budget replies. Keep that evidence
and do not alter the parser or the supported range solely to satisfy the
finding. The Review remains failed regardless of this refutation.

Five new controls, C45–C49, extend the inventory to **49 distinct cases**;
C30 is revised to the safe full-card behavior. The full-card and legacy-card
regressions failed before correction and passed afterward; the three-case
artifact control failed before its fixture was fixed. Repeat focused and
workspace suites, typecheck, specification/documentation validation, graph
update and full hook. Only final-SHA CI, coverage, Codecov and Bugbot Review
can qualify the PR for merge.

### Eleventh Review refinement — #1253 (2026-12-20)

Review on `68c5a947b` failed with three actionable findings even though Build,
Static, CI and coverage passed. Preserve that failed attempt; the earlier
numeric-width finding remains refuted only for a current budget question.
An optional or nonmandatory minimum must ask for clarification instead of
binding its number. A numeric-only answer is accepted for an explicit current
case-budget question but cannot close another SDD decision. The budget-question
matcher recognizes common English “needed” and Spanish “necesitamos” wording
as atomic, so a full card can reuse the existing budget slot without fusing it
with an unrelated question.

C50–C52 extend this delta to **52 distinct cases**. The domain and integrated
regressions failed before correction and passed afterward; the existing 174
and 8,191 budget-answer cases still pass. Repeat focused and full workspace
tests, typecheck, specification/documentation validation and graph update,
then require exact-final-SHA CI, coverage, Codecov and Bugbot Review before
merge. No earlier failed Review becomes qualifying evidence.

### Twelfth Review refinement — #1253 (2026-12-20)

Review on `5a5892aa9` failed with three findings while CI and coverage passed.
It found that explicit “do not require” phrasing and tentative “may be
required” phrasing could still bind a numeric minimum. Both now ask for
clarification, including contracted and Spanish forms. It also found that
the risk-budget validator excluded concise technical identifiers because it
counted only long words. The revised lexical check admits cited technical
scenarios with protocol, version or error-code terms while retaining the
exact inventory citation and rejecting generic copied scenarios. C53–C55
extend the #1253 delta to **55 distinct cases**; all three controls failed
before correction and pass afterward. The failed Review remains in history.

Repeat focused and complete tests, typecheck, specification/documentation
validation, graph update and full hook. Only exact-final-SHA CI, coverage,
Codecov and Bugbot Review can qualify this change for merge.

### Thirteenth Review refinement — #1253 (2026-12-20)

Review on `783ec7a58` failed with four actionable findings after Build, Static,
full coverage and Codecov upload passed. A denied replacement such as “replaces
nothing” could lower an explicit issue minimum; “not a hard requirement” could
become binding. A numeric-only answer could satisfy a mixed behavior-and-budget
question during collection or later revalidation, and a singular-case budget
question could be missed on a full card. The failed Review remains negative
evidence. The revised parser requires an affirmative reference to the minimum
being replaced and treats nonbinding phrasing as ambiguous. Numeric-only
answers are admitted only for atomic current-budget questions in both answer
paths. Singular case and scenario wording participates in the same atomic
classification. C56–C60 extend the #1253 delta to **60 distinct cases**;
all five direct controls failed before correction and passed afterward.

Repeat focused and complete tests, typecheck, specification/documentation
validation, graph update and full hook. The next SHA requires its own CI,
coverage, Codecov and Bugbot Review before merge.

### Fourteenth Review refinement — #1253 (2026-12-20)

Review on `7abe2d76e` failed with five actionable findings while Build, Static,
full coverage, Codecov upload and aggregate CI passed. The exact English and
Spanish canonical budget questions were not recognized as atomic when their
answer was one or two digits. A pending question could clear an earlier
ownership-blocked status without checking ownership. A declared registered
owner path blocked a valid companion under that capability; “no need to have”
could impose a denied case minimum; responsibility-worded owner questions
could hide authorized owner answers. Keep the failed Review and any failed
writer as negative evidence. Exact canonical questions now join the atomic
budget classifier in collection and revalidation, including across locales.
Ownership recovery is written only after assessment, explicit owner paths
identify companion capability without forcing the companion's new path to
equal the registered path, and the two wording gaps ask or route correctly.
C61–C67 extend the #1253 delta to **67 distinct cases**; all seven controls
failed first and passed after correction.

Repeat focused and complete tests, typecheck, specification/documentation
validation, graph update and full hook. The new SHA requires its own CI,
coverage, Codecov and Bugbot Review before merge.

### Fifteenth Review refinement — #1253 (2026-12-20)

Review on `39f9e3169` failed with two actionable findings while Build, Static,
full coverage, Codecov upload and aggregate CI passed. An explicit copular
minimum such as “The minimum is 12 distinct cases” was missed, and a denied
active requirement such as “We shouldn't require at least 12 distinct new
cases” could become binding. Preserve the failed Review and the earlier
transient GitHub API failures as separate evidence. The minimum assessor now
accepts English and Spanish copular phrasing and treats modal active-verb
negation as ambiguous. C68–C69 extend the #1253 delta to **69 distinct cases**;
both controls failed before correction and passed afterward, with integrated
gate coverage for the resulting plan or clarification.

Repeat focused and complete tests, typecheck, specification/documentation
validation, graph update and full hook. The next SHA requires its own CI,
coverage, Codecov and Bugbot Review before merge.

### Sixteenth Review refinement — #1253 (2026-12-20)

Review on `658ffc7b4` failed with two actionable findings while Build, Static,
full coverage, Codecov upload and aggregate CI passed. An area rationale could
quote a concrete inventory scenario while expressly disclaiming its relevance;
the substring citation alone made that budget appear grounded. A number-first
explicit minimum such as “12 distinct cases are the minimum” was omitted.
Keep the failed Review as negative evidence. The risk validator now rejects
explicit relevance disclaimers, including localized forms. The minimum
assessor recognizes common English and Spanish number-first forms and treats
other numeric case-minimum clauses it cannot parse as ambiguous. C70–C71
extend the #1253 delta to **71 distinct cases**; both direct controls failed
before correction and passed afterward, with workspace and gate integration.

Repeat focused and complete tests, typecheck, specification/documentation
validation, graph update and full hook. The next SHA requires its own CI,
coverage, Codecov and Bugbot Review before merge.

### Verify an earlier SDD commit after a shallow branch advances — #1270 (2026-12-20)

The managed 3.19.0 promotion Review failed on `cc78213a7` even though Build,
Static and coverage passed. The #1263 test proved the recorded SDD commit at
the shallow checkout tip. It did not cover a later linked-branch tip whose
local history omits that recorded commit. `verifyPublication` previously asked
Git for ancestry before loading the missing history, so a valid first SDD
could be reported absent. Preserve the failed Review and closed, unmerged
promotion #1269 as evidence; they do not qualify the candidate.

The adapter MUST obtain enough history from the exact linked remote branch
before testing whether the recorded SDD commit is its ancestor. It MUST still
verify the recorded commit's single parent, the allowed changed paths, and
the exact live ref after the proof. A moved ref, unrelated commit, wrong
parent or extra path fails closed. Fetching history never changes the working
tree or creates a new issue branch. A remote fetch failure is reported as an
operational error rather than proof that the SDD was absent.

The incremental budget is **one** real Git integration case: a depth-one
checkout at an advanced linked tip accepts the earlier recorded SDD commit
and rejects a wrong recorded parent. Run the entire adapter suite and existing
negative controls, typecheck, specification/documentation validators, the
full hook, then exact-head CI, coverage and Review. Only after correction and
review may #1265 use the documented unpublished-candidate replacement path.

### Seventeenth Review refinement — #1253 (2026-12-20)

Review on `419062023` failed with three actionable findings while Build,
Static, full coverage, Codecov upload and aggregate CI passed. An exact
inventory scenario preceded by “This is not a risk” could still justify an
area budget. A case minimum followed by the separate clause “this is not
required” could become binding. A question asking both how many cases are
needed and which scenarios apply could be replaced by a count-only question,
leaving the selection unanswered. Preserve the failed Review and its exact
head as negative evidence.

The risk validator rejects explicit risk disavowal before crediting an exact
scenario citation. The minimum assessor treats an adjacent demonstrative
denial as ambiguous while retaining an unrelated denial about another subject.
Budget question reuse excludes scenario-selection questions and keeps their
answers separate from the canonical numeric minimum. C72–C74 extend the #1253
delta to **74 distinct cases**. Each new focused control failed before the
change and passed afterward; the real workspace rejects the disclaimed budget.

Run the complete hook, package build, specification/documentation validators,
graph update and exact-head CI, coverage, Codecov and Bugbot Review. No earlier
failed Review or local test result qualifies the next SHA.

### Eighteenth Review refinement — #1253 (2026-12-20)

Review on `259a12a7c` failed with four actionable findings while Build, Static,
coverage, Codecov and aggregate CI passed. An adjacent “not a requirement”
sentence could leave a denied minimum binding. Removing a historical clause
could also make a later denial appear adjacent to a different current minimum.
The risk validator misread the domain term “no risk score” as a disclaimer, and
the shortfall action falsely implied that every new capability already had a
published owner. Preserve this failed Review and the earlier negative evidence.

The minimum assessor checks adjacency using original clause positions and
active requirement status. The risk validator distinguishes a standalone
disclaimer from a concrete scenario phrase. Shortfall guidance qualifies the
published-owner rule for existing owners in English and Spanish. C75–C78 add
**four distinct cases**, bringing the #1253 inventory to **78**. All four
focused controls failed before the correction and passed afterward, including
the real workspace case. Full hook, exact-head CI, coverage, Codecov and Review
remain required before merge; no prior result qualifies the next SHA.

### Nineteenth Review refinement — #1253 (2026-12-20)

Review on `0e19e7955` failed with five actionable findings while Build, Static,
coverage, Codecov and aggregate CI passed. An interrogative minimum could become
a binding count, an N/A rationale could borrow a case scenario, a neutral
atomic budget paraphrase could be duplicated on a full card, and a numeric HTTP
status answer could be discarded. The section-14 budget also lagged its 78
listed cases. Preserve that failed Review and the earlier negative evidence.

The gate treats question-form minima as unresolved until authorized, recognizes
a standalone N/A disclaimer, shares one atomic numeric-answer policy between
preparation and read-only status, and keeps non-budget numeric answers outside
case-minimum provenance. C79–C82 add four distinct cases and reconcile the
section-14 inventory to 82 cases: 65 case-budget, 15 ownership, one integration
and one presentation. The focused controls failed before their corrections and
passed afterward. Full hook, exact-head CI, coverage, Codecov and Review remain
required before merge.

### Twentieth Review refinement — #1253 (2026-12-20)

Review on `43dfbe262` failed with three actionable findings even though its
coverage retry passed: a declarative “Must include” clause was misread as a
question, a number could close a behavioral port question, and one number could
close a two-clause numeric question. Preserve that failed Review and the first
failed coverage attempt; the successful retry does not qualify Review.

The assessor now distinguishes modal statements from inverted questions. The
shared numeric-answer policy requires one explicit numeric field and one
question clause, retaining the already validated atomic budget and HTTP-status
cases. C83–C85 add three distinct regressions, bringing the section-14 inventory
to 85 cases: 68 case-budget, 15 ownership, one integration and one presentation.
All three new controls failed before the correction and passed afterward.
Current-head hook, CI, coverage, Codecov and Review remain required before merge.

### Twenty-first Review refinement — #1253 (2026-12-20)

Review on `6a4d069e2` found that a clear lower-bound phrase without “minimum” or “at least” could leave the case budget absent. C86 recognizes English “no fewer than” and “no less than” and Spanish “no menos de” as explicit numeric minima; an optional form remains ambiguous. The integrated gate blocks a draft below the typed minimum. The section-14 inventory now contains 86 cases: 69 case-budget, 15 ownership, one integration and one presentation. The failed Review and both failed exact-head coverage attempts remain evidence; current-head full verification and Review are required.

### Twenty-second Review refinement — #1253 (2026-12-20)

Review on `1724a2ecc` found two remaining boundaries. An analysis budget-only
question could leave a resolved issue minimum waiting, while a separate rollback
requirement in a historical clause could be mistaken for a historical case
requirement. C87–C89 add three distinct regressions: remove only an atomic
budget question after the current minimum is fixed; retain a mixed question
about another decision; and bind historical requirement wording to the case
phrase rather than the whole clause. Two new controls failed before the
correction; all three pass afterward. The section-14 inventory contains 89
cases: 72 case-budget, 15 ownership, one integration and one presentation.
The failed Review remains recorded; current-head hook, CI, coverage, Codecov
and Review are still required.

### Twenty-third Review refinement — #1253 (2026-12-20)

Review on `346643b2f` found four further budget boundaries. C90–C93 add
current number-first “or more” minima, a resolved authorized no-minimum answer,
an explicit “no risk applies” disclaimer, and atomic timeout-unit questions in
English and Spanish. The four focused controls failed before correction and
passed afterward. The section-14 inventory now contains 93 cases: 76
case-budget, 15 ownership, one integration and one presentation. The failed
Review remains evidence; the final SHA still requires full hook, CI, coverage,
Codecov and Bugbot Review.

### Twenty-fourth Review refinement — #1253 (2026-12-20)

Review on `59de15b5e` identified three more boundaries. C94–C96 cover a
denied action that names a numeric minimum, a spelled-out case floor in active
and historical wording, and a slash-separated status/port decision. The three
focused controls failed before the correction and pass afterward. The
section-14 inventory now contains 96 cases: 79 case-budget, 15 ownership, one
integration and one presentation. The failed Review and unrelated coverage
timeout remain recorded; the new SHA still requires full hook, CI, coverage,
Codecov and Bugbot Review.

### Twenty-fifth Review refinement — #1253 (2026-12-20)

Review on `54a6e6644` found two remaining boundaries. C97 binds a
number-first required case floor while separating historical and denied
wording. C98 rejects a short numeric answer to a versus-separated timeout
comparison. Both controls failed before the correction and pass afterward.
The section-14 inventory now contains 98 cases: 81 case-budget, 15 ownership,
one integration and one presentation. The failed Review remains recorded;
the new SHA still requires full hook, CI, coverage, Codecov and Bugbot Review.

### Twenty-sixth Review refinement — #1253 (2026-12-21)

Review on `470e912be` found a contracted copular denial that still bound a
case count. C99 covers present and past denials of a requirement or obligation
and preserves affirmative requirements. The focused control failed before the
correction and passes afterward. The section-14 inventory now contains 99
cases: 82 case-budget, 15 ownership, one integration and one presentation.
The failed Review remains recorded; the new SHA requires full hook, CI,
coverage, Codecov and Bugbot Review.

### Twenty-seventh Review refinement — #1253 (2026-12-21)

Review on `0b0e30eed` failed with four actionable findings while CI and coverage passed. C103–C106 cover secondary interrogatives and semicolon clauses, numeric-plus case floors, explicit no-risk-association denials, and a discriminating inherited-case integration test. The four focused controls pass after correction. The section-14 inventory now contains 106 cases: 89 case-budget, 15 ownership, one integration and one presentation. Preserve the failed Review and prior negative attempts; a new final SHA still requires the full hook, CI, coverage, Codecov and Bugbot Review.

### Twenty-eighth Review refinement — #1253 (2026-12-21)

Review on `c2598b429` failed with three actionable findings: a bare secondary numeric field could accept one numeric answer, a number-first mandatory inclusion could lose its case minimum, and a plural or causal risk denial could justify a positive budget. C107–C109 reproduce each failure before correction and pass afterward. The section-14 inventory now contains 109 cases: 92 case-budget, 15 ownership, one integration and one presentation. The first coverage attempt on this SHA failed under the separate #1106 fixture timeout; its single retry passed, while Review remained failed. Preserve both outcomes. The next SHA requires the full hook, CI, coverage, Codecov and Bugbot Review.

### Twenty-ninth Review refinement — #1253 (2026-12-21)

Review on `024888ab0` failed with six findings after exact-head CI and coverage passed. Five valid boundaries are covered by C110–C114: adjacent contracted denial, unparsed comparative floor, denied scenario relevance, risk validation at publication when no explicit minimum exists, and a mixed budget question. Their focused regressions failed before correction and pass afterward. The sixth claim miscounted the inventory: C09 is the integration row, not an ownership row. At 82 cases the actual table had 65 case-budget, 15 ownership, one integration and one presentation; the 85-case summary had 68, 15, one and one. These historical figures remain unchanged. The current section-14 inventory has 114 cases: 97 case-budget, 15 ownership, one integration and one presentation. The failed Review remains recorded; a new SHA still requires the full hook, CI, coverage, Codecov and Bugbot Review.

Review on `1de07f5ecc` failed with three further findings after CI, coverage, Codecov upload and aggregate CI passed. C115 binds a verb-first explicit current case floor and clarifies denied or interrogative forms; C116 rejects a Spanish relevance denial around an exact risk citation; C117 accepts one qualified TCP or UDP port question as atomic while retaining mixed-question refusal. Their focused regressions failed before correction and pass afterward. Section 14 now has 117 cases: 100 case-budget, 15 ownership, one integration and one presentation. The earlier red Reviews and first coverage timeouts remain historical evidence; the next SHA needs complete remote CI, coverage, Codecov and Bugbot Review.

Review on `3e45ed6a24` failed with two actionable findings after CI and coverage passed. C118 ignores owner declarations inside fenced or indented Markdown code while preserving a visible declaration after an example. C119 accepts a numeric answer to one historical case-count question, retains it as authorized context, and keeps it out of the current minimum. The new focused controls failed before correction and pass afterward. Section 14 now has 119 distinct cases: 101 case-budget, 16 ownership, one integration and one presentation. The failed Review remains recorded; the replacement SHA still requires full hook, exact-head CI, coverage, Codecov and Bugbot Review.

Review on `b4113b5f43` failed with two valid findings after exact-head CI and coverage passed. C120 separates an explicitly superseded minimum from the operative replacement while retaining ambiguity between conflicting or unspecified new counts. C121 rejects an explicit no-risk-for or sin-riesgo-para disclaimer despite an exact scenario citation, without treating a domain term such as no risk score as a denial. Both focused controls failed before correction and pass afterward. Section 14 now has 121 distinct cases: 103 case-budget, 16 ownership, one integration and one presentation. The failed Review remains recorded; the replacement SHA requires full hook, exact-head CI, coverage, Codecov and Bugbot Review.

Review on `f68794e151` failed with three actionable findings after exact-head CI, coverage and Codecov upload passed. C122 separates an unrelated coordinated logging denial from a current case minimum while keeping a demonstrative denial ambiguous. The C48 publication-artifact test now supplies three validated IDs and asserts the observed shortfall of three against twelve; the prior mock had supplied zero. C117 and the user guide now distinguish a single TCP or UDP port question from one asking for both ports. Section 14 contains 122 distinct cases: 104 case-budget, 16 ownership, one integration and one presentation. Preserve the failed Review and prior negative evidence; the replacement SHA requires the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirtieth Review refinement — #1253 (2026-12-21)

Review on `491bcf956` failed with seven actionable findings after exact-head CI and coverage passed. C123–C129 cover case selection, uncovered risk rationale, unpunctuated coordinated denial, future conditional minimum, status meaning, slash-separated response classes, and declarative budget prose. Their focused controls failed before correction and pass afterward. Section 14 now has 129 distinct cases: 111 case-budget, 16 ownership, one integration and one presentation. Preserve the failed Review and prior negative evidence; the replacement SHA requires full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-first Review refinement — #1253 (2026-12-21)

Review on `bb29e32b3d` failed with four actionable findings after exact-head CI and coverage passed. C130–C133 cover purpose questions that need prose, verb-first spelled-out minima that must be clarified, case minima that cannot fit beside requirement rows, and the same-area three-term risk citation fallback. The numeric and word-minimum controls failed before correction and pass afterward; the capacity boundary and fallback are exercised separately. Section 14 now has 133 distinct cases: 115 case-budget, 16 ownership, one integration and one presentation. Preserve the failed Review and previous attempts; a new SHA requires full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-second Review refinement — #1253 (2026-12-21)

Review on `82c1f3ee7c` failed with three new actionable findings after exact-head CI and coverage passed. C135–C137 cover accepted “instead of” and “rather than” replacement wording, a referential optional lower bound in a following clause, and modal-first numeric case requirements. C134 also closes an older still-open entity-question finding: “Which endpoint returns HTTP status code 404?” cannot be answered with only `404`. The focused controls failed before correction and pass afterward. Section 14 now has 137 distinct cases: 119 case-budget, 16 ownership, one integration and one presentation. Preserve the failed Review, the earlier unresolved comment and all previous negative attempts. A replacement SHA requires the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-third Review refinement — #1253 (2026-12-21)

Review on `d103a42e7` failed after exact-head CI and coverage passed. C138 asks for clarification on spelled-out English and Spanish minima above twenty, including compound words, instead of silently omitting the floor. C139 accepts nested SDD paths already validated by the catalog as ownership diagnostic candidates while retaining the stricter grammar for new proposed paths. Both focused controls failed before correction and pass afterward. Section 14 now has 139 distinct cases: 120 case-budget, 17 ownership, one integration and one presentation. Preserve the failed Review and all prior negative attempts; a replacement SHA requires the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-fourth Review refinement — #1253 (2026-12-22)

Review on `27928b70b` failed after exact-head CI, coverage, Codecov upload and aggregate CI passed. C140 catches mandatory verb-first case requirements written with number words and asks for digits before publication. C141 accepts a direct authorized registered catalog ID or path when the ownership question requests it; C142 prevents an unknown direct answer from silently falling back to issue wording or confirming a new capability. The new focused regressions failed before correction and pass afterward. Section 14 now has 142 distinct cases: 121 case-budget, 19 ownership, one integration and one presentation. Preserve the failed Review and all earlier negative attempts; a replacement SHA requires the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-fifth Review refinement — #1253 (2026-12-22)

Review on `8f63e3d5c` failed with four actionable findings after Static, Build, Verification and a same-SHA coverage retry passed. C143 keeps a secondary auxiliary-led or bare-how decision open in otherwise numeric or budget-like questions. C144 preserves exact case in registered SDD paths supplied directly or in an owner declaration. C145 binds explicit minima that say “unique” or “independent” cases, while historical requirements still ask for clarification. C146 rejects a no-risks-exist rationale even when it quotes an inventory scenario. All four regressions failed before correction and pass afterward. A complete local coverage run found one unexecuted fallback line in the owner ranking; that fallback was unreachable because a nonempty ranking always contributes its strongest candidate, so it was removed without changing the owner decision. Section 14 now has 146 distinct cases: 124 case-budget, 20 ownership, one integration and one presentation. Preserve the failed Review, the first red coverage attempt and all earlier negative evidence; a replacement SHA requires the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-sixth Review refinement — #1253 (2026-12-22)

Review on `ae7978980` failed with three actionable findings after exact-head CI and coverage passed. C147 asks for digits when a required case floor starts with a spelled-out English or Spanish number; C148 rejects a standalone plural no-risks disclaimer even when the rationale quotes an exact case scenario. C149 retains an explicit issue minimum above the supported row envelope as an unresolved obligation: a bare lower numeric answer cannot replace it, while a separately explicit replacement can. A gate-use-case control proves the number-only answer remains blocked before drafting. These regressions failed before correction and passed afterward. Section 14 now has 149 distinct cases: 127 case-budget, 20 ownership, one integration and one presentation. Preserve the failed Review and all earlier negative evidence; a replacement SHA requires the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-seventh Review refinement — #1253 (2026-12-22)

Review on `a865577a2` failed with two valid findings after exact-head CI and coverage passed. C150 treats tentative inclusion wording such as “could be included if useful” as an unresolved case floor, while a separate mandatory floor or an authorized explicit answer still binds. C151 accepts ownership answers only when the question explicitly asks for the catalog capability or SDD owner/path; an unrelated operational-responsibility answer cannot override the issue's declared owner. The two use-case regressions and their domain controls failed before correction and passed afterward. Section 14 now has 151 distinct cases: 128 case-budget, 21 ownership, one integration and one presentation. Preserve the `a865577a2` red Review and all earlier negative evidence; the replacement SHA needs the full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-eighth Review refinement — #1253 (2026-12-22)

Review on `e86d667ea2` failed with two valid findings after exact-head CI, coverage and Codecov upload passed. C152 treats a stated recommended count as an unresolved proposal rather than a binding minimum; a separate mandatory clause may bind its own count. C153 recognizes “Which SDD should own this behavior?” as an explicit ownership question and retains its authorized direct catalog answer. The domain and use-case regressions failed before correction and passed afterward. Additional coverage controls exercise candidate rendering, conflicting declarations and a saved clarification whose source body is unavailable; they do not count as new section-14 cases. Section 14 now has **153 distinct cases: 129 case-budget, 22 ownership, one integration and one presentation**. Preserve the `e86d667ea2` red Review and earlier negative evidence; the replacement SHA requires full hook, exact-head CI, coverage, Codecov and Bugbot Review.

### Thirty-ninth Review refinement — #1253 (2026-12-22)

Review on `1d26b7cd18` failed with five open actionable findings after exact-head CI, coverage and Codecov upload passed. Three findings were new in that run; two were retained from earlier Reviews. C154 rejects an unnecessary stated case count as a binding floor. C155 accepts a subordinate condition in an otherwise atomic status-code question while retaining a second timing decision. C156 keeps an additional response payload or headers decision open. C157 accepts an atomic Spanish port question. C158 reuses independent- and unique-case budget questions. These focused regressions failed before correction and passed afterward; gate-level controls also verify answer collection and full-card reuse. The prior C152 and C153 were described in the history but absent from the section-14 inventory and trace; this revision adds those missing rows. Section 14 now has **158 distinct cases: 134 case-budget, 22 ownership, one integration and one presentation**. Preserve the `1d26b7cd18` red Review, its earlier red attempts and every negative result; a replacement SHA requires the full hook and exact-head CI, coverage, Codecov and Bugbot Review.

Review on `566c8caaa9` failed with two new findings after exact-head CI and coverage passed. C159 renders a catalog-admitted path containing backticks and Markdown link syntax inside a code span whose delimiter exceeds every backtick run in the path. Candidate IDs and paths remain bounded and the diagnostic remains localized; the catalog path grammar is unchanged. C160 accepts the single numeric decision “What should the HTTP status code be?” through collection and evidence query while retaining the existing refusal of a coordinated status-and-port decision. These two focused controls passed with the prior 158 inventory cases and extend the section-14 floor to **160 distinct cases: 135 case-budget, 22 ownership, one integration and two presentation**. The previously stale total in the section-14 area table is corrected to match the actual case inventory. No retrospective oracle or threshold changes; the failed Review remains negative evidence. The replacement SHA needs full hook, exact-head CI, coverage, Codecov and Review before merge.

Review on `b3c1343763` failed with two actionable findings after exact-head CI passed and Codecov reported 13 partially covered changed lines. C161 clarifies a case floor followed by a referential statement that the cases are unnecessary, while preserving an unrelated denial. C162 clarifies spelled zero and Spanish first-person plural mandatory wording. Focused controls now exercise the formerly partial parser, numeric and gate branches; the full local coverage command also hit sandbox-denied loopback fixtures, so that run is not a pass. The section-14 inventory now contains **162 distinct cases: 137 case-budget, 22 ownership, one integration and two presentation**. Preserve the failed Review, incomplete Codecov result, local test failures and all prior negative evidence. A replacement SHA requires the complete hook and exact-head CI, coverage, Codecov and Bugbot Review.

Review on `006eb4ef76` failed with two new actionable findings after exact-head CI and coverage passed. C163 treats a past-tense case requirement as historical even without a separate history word and accepts an explicit current reaffirmation. C164 recognizes an affirmative natural-language answer naming an exact catalog ID or registered SDD path, while an unresolved latest answer blocks instead of falling back to title ranking or an older answer. Their focused regressions failed before correction and passed afterward. The section-14 inventory now contains **164 distinct cases: 138 case-budget, 23 ownership, one integration and two presentation**. Preserve the red Review and all prior negative results. The replacement SHA requires a complete hook and exact-head CI, coverage, Codecov and Bugbot Review.

Review on `65613418a8` failed with four actionable case-budget findings. C165 excludes future-only minima even when the condition trails the count. C166 treats “need not meet” as a denial, and C167 treats indirect questions as unresolved. C168 requires an explicit replacement to clear conflicting issue floors; a previous test expectation accepting an unqualified no-minimum reply was corrected to reflect this contract. The first coverage run on this SHA also failed in a separate #1106 durable-lock test after a valid synchronization exceeded the default five-second Jest deadline; preserve that negative CI result. The section-14 inventory has **168 distinct cases: 142 case-budget, 23 ownership, one integration and two presentation**. The replacement SHA requires the complete hook and exact-head CI, coverage, Codecov and Review before merge.

Review on `91283ef5ded` failed with one valid case-budget finding after exact-head CI and coverage passed. C169 distinguishes completed test observations from a new mandatory minimum, while retaining a separate current floor and the unresolved status of past requirements. The focused regression failed before correction and passed afterward. The section-14 inventory now contains **169 distinct cases: 143 case-budget, 23 ownership, one integration and two presentation**. The red Review, the earlier failed #1106 coverage run and all previous negative evidence remain unchanged. A replacement SHA requires the complete hook and exact-head CI, coverage, Codecov and Bugbot Review.

Review on `204aef691897c496936cc94da2096b516daa166f` failed with one valid case-budget finding after exact-head CI and coverage passed. C170 recognizes a numeric requirement placed after Spanish present-tense verbs, including a postposed “distintos” or “nuevos” modifier, and carries the minimum into the typed gate plan. Negated, interrogative and conflicting forms remain unresolved. The focused domain regression failed before correction and passed afterward; the integrated gate regression also passes. The section-14 inventory now contains **170 distinct cases: 144 case-budget, 23 ownership, one integration and two presentation**. Preserve this red Review, the earlier failed #1106 coverage run and all previous negative evidence. The replacement SHA needs the complete hook and exact-head CI, coverage, Codecov and Bugbot Review.

Review on `dcb3ddbda8a0e053da9589433de0ed62ad7a5455` failed with one valid case-budget finding after the coverage retry and aggregate CI passed. C171 recognizes first-person singular Spanish numeric requirements and carries their value into the typed gate minimum; denial, questions and conflicting floors remain unresolved. The focused domain regression failed before correction and passed afterward, and the integrated gate tests pass. The section-14 inventory now contains **171 distinct cases: 145 case-budget, 23 ownership, one integration and two presentation**. The first coverage attempt on this SHA failed at the five-second publisher journal fixture timeout; its same-SHA retry passed. Preserve that failure and the red Review as negative evidence. The replacement SHA needs a full local hook, exact-head CI, complete Codecov patch coverage and Bugbot Review before merge.

Review on `a3298ccd69bf53c8f4815b215d2ad3c2e90be42d` failed with four actionable findings after exact-head CI and coverage passed. C172 recognizes an atomic English case-budget question with “we” without treating a mixed case-selection question as numeric-only. C173 asks for a current number when a future-only floor is later reaffirmed by reference. C174 binds an explicit numeric “case floor” and clarifies its denial. C175 keeps an operational test-running responsibility answer outside SDD ownership authority. The four focused regressions failed before correction and pass afterward; the operational answer also passes an integrated gate test. The section-14 inventory now contains **175 distinct cases: 148 case-budget, 24 ownership, one integration and two presentation**. Preserve this red Review, the earlier failed #1106 coverage attempt and all prior negative evidence. The replacement SHA needs a full local hook, exact-head CI, complete Codecov patch coverage and Bugbot Review before merge.

Review on `bfae93fad67c0a4ac34bdefcbf61cd7f9fe2478a` failed with six actionable findings after exact-head CI and coverage passed. C176 excludes fenced and inline issue examples from case-minimum authority. C177 and C178 clarify necessity denial and a separate referential denial. C179 clarifies tentative sufficiency. C180 excludes fenced catalog examples from ownership ranking while retaining operative declarations. C181 accepts one subject-qualified HTTP-status question without admitting mixed or entity-selection questions. All six focused regressions failed before correction and passed afterward. The section-14 inventory now contains **181 distinct cases: 153 case-budget, 25 ownership, one integration and two presentation**. Preserve this failed Review and all earlier negative attempts. The replacement SHA needs a full local hook and exact-head CI, coverage, Codecov and Bugbot Review before merge.

The public Codecov report on `4e9f438d5` found five missed and two partial changed lines in the redundant custom fence parser for owner declarations. The shared Markdown visibility projection now excludes examples for both issue text and authorized owner answers, allowing that duplicate parser to be removed. C180 also exercises hidden declarations in comments and fenced answers. The focused coverage run executes every remaining statement and branch of the owner declaration path; complete remote coverage is still required. Keep the prior Codecov result as negative evidence and retain the 181-case budget.

Review on `4e9f438d5` also failed with three actionable case-budget findings. C182 retains an explicit unsupported zero until an affirmative authorized replacement; C183 excludes completed case additions from current floors; C184 recognizes a current floor with comma-separated modifiers while leaving completed work nonbinding. All three domain regressions failed before correction and passed afterward. The section-14 inventory now contains **184 distinct cases: 156 case-budget, 25 ownership, one integration and two presentation**. Preserve this failed Review and the incomplete Codecov result for that SHA. The replacement needs a full local hook and exact-head CI, complete Codecov patch coverage and Bugbot Review.

Review on `0c6d10990` later failed with three actionable findings retained as negative evidence. C185 binds a declarative copular numeric floor while blocking denied, unsupported and historical variants; C186 asks for digits when a common written quantity is used; C187 accepts a numeric answer to one at-least-prefixed budget question without admitting a mixed question. All three focal cases failed before correction and passed afterward. The section-14 inventory now contains **187 distinct cases: 159 case-budget, 25 ownership, one integration and two presentation**. Full hook, exact-head CI, complete Codecov patch coverage and Bugbot Review remain required before merge.

The subsequent branch-sync review identified that the initial C185 fallback could treat a retry count as a case floor. C188 reproduced the false clarification before correction and passes after narrowing the fallback to an adjacent case noun phrase. This keeps the original observation as negative evidence and raises the section-14 inventory to **188 distinct cases: 160 case-budget, 25 ownership, one integration and two presentation**.

Review on `4768f919c` failed after exact-head CI and public Codecov covered all 375 changed coverable lines. Its one new finding showed that the C188 noun-phrase bound missed a two-modifier case description. C189 reproduced that false negative before correction and passes after allowing a bounded adjective sequence that stops at connectors and unrelated quantity nouns. The earlier red Review, the branch-sync false-positive observation and all prior negatives remain recorded. The section-14 inventory now contains **189 distinct cases: 161 case-budget, 25 ownership, one integration and two presentation**. The replacement requires a complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `fd97ca0c1` failed with three further actionable findings after exact-head CI and public Codecov covered all 376 changed coverable lines. C190 retains written-number comparative floors as unresolved, C191 requests clarification for numeric case ranges without absorbing retry ranges, and C192 accepts one unit-qualified request-timeout answer without admitting mixed decisions. Each focal case failed before correction and passed afterward. The red Review and all earlier findings remain negative evidence. The section-14 inventory now contains **192 distinct cases: 164 case-budget, 25 ownership, one integration and two presentation**. The replacement requires a complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `da63135e6` failed with two actionable findings after exact-head CI and public Codecov covered all 379 changed coverable lines. C193 keeps a case-selection question open even when it mentions a minimum; C194 retains a required numeric case range as ambiguous instead of binding its upper endpoint, without reading a date as a range. Both focused regressions failed before correction and passed afterward. The red Review and all earlier findings remain negative evidence. The section-14 inventory now contains **194 distinct cases: 166 case-budget, 25 ownership, one integration and two presentation**. The replacement requires a complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `630b97d5a` failed after exact-head CI and public Codecov covered all 381 changed coverable lines. Two findings reproduced: a completed failed-case count could bind a new floor, and “different cases” was missed as an explicit distinct-case minimum. C195 and C196 failed before correction and pass afterward. A third finding claimed that two existing historical-failure assertions fail; both tests pass unchanged on the reviewed SHA, so that assertion did not reproduce. The earlier C185 and C188 expectations for the formerly unsupported word “different” were updated to the newly explicit supported-modifier contract, while unrelated unknown modifiers still require clarification. Preserve the red Review and all earlier negative evidence. The section-14 inventory now contains **196 distinct cases: 168 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `a482e877d` failed with five inline findings after exact-head CI and public Codecov covered all 381 changed coverable lines. Two findings shared the same mandatory “must have” cause; C197 covers that obligation and its denial. C198 keeps a separate scenario-budget decision open. C199 scopes a contracted denial of logging separately from the case floor. All three behavioral controls failed before correction and pass afterward. The existing legacy-answer test was strengthened to use a numeric answer with conflicting minima and assert that missing question identity cannot set the typed floor; it now exercises the contract it names without increasing the distinct-case inventory. Preserve the red Review and all earlier negatives. The section-14 inventory now contains **199 distinct cases: 171 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `5121e63cba` failed with two actionable inline findings after exact-head CI and public Codecov covered all 381 added coverable lines. C200 requests numeric clarification for copular written minima in English and Spanish; C201 rejects an alternative test or scenario budget as a single numeric decision; C202 verifies that the full gate leaves a bare numeric reply to that mixed question open without setting a typed floor. All three focal tests failed before correction and passed afterward. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **202 distinct cases: 174 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `7e04da894` failed with two inline findings after exact-head CI and public Codecov covered all 381 added coverable lines. The claim that a companion path must equal the explicitly declared registered owner SDD conflicts with the accepted C65 contract and the earlier `7abe2d76e` refinement: a companion adds a path under the same capability, while update plans must match a specifically declared path. The C65 control now also rejects a companion under a different capability, and the existing update-path control still passes; the code makes this established split explicit without changing owner routing. The other finding reproduced: an observed completed-case count could become a binding floor. C203 failed before correction and passes after treating observed counts as completed history in English and Spanish while retaining a separate current requirement. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **203 distinct cases: 175 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `15c448e584` failed with one actionable finding after exact-head CI and public Codecov covered all 383 added coverable lines. C204 reproduced that “the case floor is 12 distinct cases” could be dropped while the older “is at” form bound twelve. The new control failed before correction and passes after allowing the bare copular connector; denial and historical wording remain nonbinding. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **204 distinct cases: 176 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `6bc53500c` failed with two actionable inline findings after exact-head CI and public Codecov covered all 383 added coverable lines. The C204 denial assertion was too weak: a direct “case floor is not 12 cases” returned no minimum instead of requesting clarification. C204 now asserts the ambiguous result. C205 covers a bare “but isn't required” continuation after a matched floor while keeping an unrelated logging denial separate. Both focused controls failed before correction and pass afterward. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **205 distinct cases: 177 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

Review on `e34a6d4cb` failed with two actionable inline findings after exact-head CI and public Codecov covered all 383 added coverable lines. C206 keeps a past-perfect required count historical until currently reaffirmed, while a completed past-perfect tested count stays observational. C207 treats per-area minima as unresolved because a global inventory total cannot establish the count for every area. A bare numeric answer cannot alter that scope; an explicit global replacement can. Both focused controls failed before correction and pass afterward. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **207 distinct cases: 179 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

The original #1253 acceptance fixture now uses five generated case identities against the explicit twelve-case issue minimum, matching the failed historical draft rather than a smaller surrogate inventory. The gate must block before branch publication and report the observed count of five. This strengthens an existing regression without increasing the 207-case section-14 inventory.

Review on `d998070eb` failed with two actionable inline findings after exact-head CI and public Codecov covered all 389 added coverable lines. C208 excludes fenced and inline examples from authorized minimum replacements, so an example cannot lower or remove a current issue floor. C209 keeps an HTTP-status question open when it also requests a response body; the gate and evidence query agree, while a request-body condition remains atomic. Both findings reproduced in focused tests before correction and pass afterward. The original #1253 acceptance fixture was also strengthened to use exactly five generated cases against the twelve-case issue minimum; that change does not add a section-14 case. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **209 distinct cases: 181 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.


Review on `cb86ea5e7` failed with five actionable inline findings after exact-head CI and public Codecov covered all 391 changed coverable lines. C210 accepts a concrete protected-access risk whose subject is unrelated users; C211 asks for an absolute floor when the issue says “12 more” cases; C212 rejects duplicate executable scenarios under different IDs; C213 keeps malformed numeric answers pending in the gate and evidence query; C214 accepts a sentence-final period in a bare numeric answer. All five controls failed before correction and pass afterward. Preserve this red Review and all earlier negative evidence. The section-14 inventory now contains **214 distinct cases: 186 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.


Review on `da35d6e3e` failed with two actionable inline findings after exact-head CI passed. The public Codecov report for the exact PR diff covered 404 of 405 added coverable source lines, with one partial branch in numeric-floor parsing; that incomplete result remains negative evidence. C215 clarifies a previous case floor or previous need for cases instead of silently reporting no current minimum, while retaining a separately stated current floor and excluding completed observations. C216 rejects locale-ambiguous grouping in bare authorized numeric answers in both the gate and evidence query; the localized question now requests ungrouped digits. The existing C214 test also exercises the previously partial invalid-literal branch. These controls failed before their respective corrections and pass afterward. The section-14 inventory now contains **216 distinct cases: 188 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Final Review refinement — #1253 (2026-12-23)

Review on `e8b0e7787` failed with three actionable inline findings. Exact-head CI passed, and the public Codecov diff report covered all 406 added coverable source lines with no partial branches; both successful results and the failed Review remain evidence. C217 rejects duplicate executable scenarios that differ only by a terminal comma. C218 keeps status-plus-response-artifact questions open when the artifact is requested “accompanied by” or “alongside” the status. C219 interprets grouped case counts in issue prose using the effective issue locale, and asks for clarification when grouping conflicts with it; bare answers continue to require ungrouped digits. The focused controls failed before correction and passed afterward, including the integrated locale handoff to the gate. The section-14 inventory now contains **219 distinct cases: 191 case-budget, 25 ownership, one integration and two presentation**. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Next Review refinement — #1253 (2026-12-23)

Review on `a261c3563` failed with two inline findings after exact-head CI passed and the public Codecov diff report covered all 412 added coverable source lines. One finding correctly identified that a legacy replay test passed for an incidental reason: its numeric answer to a mixed question did not establish a case minimum, but its `blocked` assertion did not prove the intended unresolved budget. The test now supplies conflicting explicit minima and asserts the replay remains waiting with no typed minimum, no draft validation and no publication. The other finding reproduced a product gap: “while also specifying” a response format let a numeric-only answer close a mixed status-and-artifact question. C220 fails before the parser change and passes afterward. This extends the section-14 inventory to **220 distinct cases: 192 case-budget, 25 ownership, one integration and two presentation**. The failed Review remains negative evidence; the replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Additional Review refinement — #1253 (2026-12-24)

Review on `b39b22f1f` failed with two actionable inline findings after exact-head CI passed and the public Codecov diff report covered all 412 added coverable source lines. C221 keeps a trailing independent response-format instruction or inline “also specify” request open when the maintainer supplies only a status number. The trusted canonical budget card can still accept digits despite its instruction about ungrouped formatting. C222 treats “should be enough” and “would be sufficient” as tentative case-count proposals that require clarification before enforcing a hard minimum. Both focused controls failed before their corrections and passed afterward, including the gate and evidence-query paths. The section-14 inventory now contains **222 distinct cases: 194 case-budget, 25 ownership, one integration and two presentation**. The failed Review remains negative evidence; a replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Further Review refinement — #1253 (2026-12-24)

Review on `224cba27d` failed with two actionable inline findings after exact-head CI passed and the public Codecov diff report covered all 414 added coverable source lines. C223 keeps a spelled-out Spanish first-person case floor unresolved until the maintainer supplies digits. C224 keeps a per-category status or port mapping open when the maintainer replies with one number, while an explicit shared-value question remains numeric. Both focused controls failed before their corrections and passed afterward, including the gate and evidence-query paths. The section-14 inventory now contains **224 distinct cases: 196 case-budget, 25 ownership, one integration and two presentation**. The failed Review remains negative evidence; a replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Further historical-count and spelled-floor refinement — #1253 (2026-12-24)

Review on `d940c9fde` failed with two actionable inline findings after exact-head CI passed and the public Codecov diff report covered all 416 added coverable source lines. C225 restricts historical numeric-only answers to questions that directly request the count; a causal question needs prose and stays pending in both gate and evidence query. C226 keeps a spelled-out copular minimum unresolved until digits are supplied, while the numeric form still binds. Both focused controls failed before their corrections and passed afterward. The section-14 inventory now contains **226 distinct cases: 198 case-budget, 25 ownership, one integration and two presentation**. The failed Review remains negative evidence; a replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Review refinement for scenario grounding and scoped minima — #1253 (2026-12-24)

Review on `579346202f585b88a3317d5b2c7ee98dc82514bd` failed with two actionable findings after exact-head CI passed and the public Codecov diff covered all 417 added coverable source lines. C227 checks a disclaimer in an inventory scenario while the area rationale stays unchanged; the workspace integration control now changes the scenario cell and requires the risk-justification diagnostic. C228 treats a mandatory minimum for every module as scoped even when obligation words intervene, while preserving a whole-project minimum. Three focused regressions failed before correction and pass afterward. The section-14 inventory now contains **228 distinct cases: 200 case-budget, 25 ownership, one integration and two presentation**. Keep the failed Review and earlier negative evidence. The replacement SHA still needs the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

### Review refinement for same-round decisions and mixed response artifacts — #1253 (2026-12-24)

Review on `c709caea19ec49eba44db0b1ed6a1e71c313d755` failed with six actionable findings after exact-head CI and public Codecov diff coverage passed. C229 keeps a leading per-module obligation scoped; C230 keeps a response Content-Type decision open beside an HTTP status; C231 collapses repeated new budget questions and requires clarification for conflicting legacy same-round answers; C232 rejects copied scenarios that deny their own risk coverage. The existing C227 integration control now changes the case row directly and asserts the risk-justification fact. The existing Spanish grouped-floor control now asserts that the typed minimum of 1,000 reaches draft validation. These two strengthened controls do not create new inventory cases. The section-14 inventory contains **232 distinct cases: 204 case-budget, 25 ownership, one integration and two presentation**. Keep this failed Review and all earlier negative evidence; the next SHA still requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

After `78088e48313b808f6beae2f27e2758c862b2eedc` was published, a local contract review found that C231 did not compare a canonical budget answer with a replaceable answer on the same legacy round. Two variants failed first and passed after the same atomic-question predicate was applied to both deduplication and conflict detection. They strengthen C231 without adding inventory identities or changing the numeric test budget. Preserve any terminal checks on `78088e483` as separate evidence; the replacement SHA needs its own complete gates.

On `b5d4da88447f3efb37c3d0f1840d39d71cca92e8`, exact-head CI and coverage passed. Build on `78088e483` had failed because that earlier commit omitted two generated bundles; `b5d4da884` includes them and its Build passed. The public Codecov diff for `b5d4da884` marked the two optional-round fallback expressions as partial. Card decoding requires a round whenever question provenance is present, and fresh answer collection always supplies one, so the fallback could not be exercised by an admissible answer. Remove that impossible branch instead of fabricating an invalid legacy card; the focused attempt to construct one was rejected by the card decoder, as required. Retain the Codecov result as a negative gate and require a new exact-head report before merge.

### Review refinement for owner chronology and scenario identity — #1253 (2026-12-24)

Review on `4c059e08f71af6f7132bb940aabbdea5a4f0264d` failed with four actionable findings after the second exact-head CI attempt and public Codecov diff passed. The first CI attempt failed two bounded Git fixtures and remains recorded in #1298; the same-SHA retry passed without establishing their cause. C233 keeps a nonbinding directive from becoming a required floor. C234 recognizes a verb-first SDD owner question while rejecting operational ownership. C235 orders owner decisions by authorized comment chronology and blocks conflicting choices in the same comment. C236 refuses to count near-equivalent observable scenarios twice while retaining changed outcomes and explicit negation as distinct. The four focused controls failed before the correction and passed afterward; two additional variants strengthen C235 and C236 without new inventory identities. The section-14 inventory now contains **236 distinct cases: 206 case-budget, 27 ownership, one integration and two presentation**. Preserve this failed Review and all earlier negative evidence. A replacement SHA requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

A focused local review after publishing `867d6f778` found that a nonbinding directive about an unrelated logging requirement could incorrectly revoke a mandatory case floor. The added negative control failed first and passed after the directive was scoped to the referenced count. This strengthens C233 without a new inventory case; keep `867d6f778` as a separate SHA whose remote checks are not a substitute for the replacement SHA.

### Review refinement for ordered scenarios and clarification rounds — #1253 (2026-12-24)

Review on `81306b42ead58b640d944b30c848def0dd0ecbcb` failed with three actionable findings after exact-head CI and the public Codecov diff passed. C237 preserves the order of executable actions while retaining equivalent state/outcome paraphrases as duplicates. C238 selects the newest applicable budget clarification round, keeps same-round conflicts unresolved, and asks again when a later nonnumeric reply would silently discard an earlier floor. C239 recognizes a catalog-capability owner question referring to this change with “this” or “it” without treating an operational-job question as an SDD owner decision. The three primary controls failed before correction and passed afterward; the nonnumeric-round variant also failed before its guard and passed afterward. The section-14 inventory now contains **239 distinct cases: 208 case-budget, 28 ownership, one integration and two presentation**. Preserve this failed Review and every earlier negative result. A replacement SHA still requires the complete hook and exact-head CI, Codecov and Bugbot Review before merge.

On `34bcc1fb151551d780355b051275da7b01264446`, exact-head CI and the coverage job passed, but the public Codecov diff report marked three fallback expressions in the newly added budget-round selection as partially covered. The atomic-question filter excludes missing question provenance, so those fallbacks are unreachable for a selected answer. Remove the impossible fallback branches and preserve the partial Codecov result as a negative gate. The replacement SHA requires its own full hook, exact-head CI, Codecov and Bugbot Review before merge.

### Seven Review corrections — #1253 (2026-12-25)

Review on `3e454c0ffe4d07742ec83e9d56cda90afa989e15` failed with seven actionable findings after exact-head CI passed and the public Codecov diff had no missed or partial added coverable lines. C240 preserves a separately requested JSON response body alongside an HTTP status. C241 accepts a current-first explicit replacement of the older floor. C242 binds an explicit minimum for additional distinct test cases. C243 keeps separate case and test counts as two decisions. C244 and C245 clarify negated obligations instead of enforcing their apparent counts. C246 treats a capability ID and its registered path in one authorized comment as one owner while retaining actual conflicts. All seven focused controls failed before correction and passed afterward. The section-14 inventory now contains **246 distinct cases: 214 case-budget, 29 ownership, one integration and two presentation**. Preserve this failed Review and every earlier negative result. The replacement SHA requires a complete hook and exact-head CI, Codecov and Bugbot Review before merge.
### Competing current floors in a replacement — #1253 (2026-12-25)

The public Codecov patch report for `a067466c3619392774570e42c6c8b52af00272b4` shows two partial branches in the case-minimum contract, despite exact-head CI and coverage passing. C247 keeps a correction with only an older floor unresolved. C248 failed first when an answer offered two current floors before replacing an older one: the gate selected the first. The corrected decision asks for clarification; both variants of C248 and C247 pass locally. The section-14 inventory now contains **248 distinct cases: 216 case-budget, 29 ownership, one integration and two presentation**. The Review of `a067466c3` was cancelled when the branch advanced. Preserve that terminal result as historical evidence, without treating it as a result for the replacement SHA. No merge is claimed.

On `522d4a262db67d5fb0e5bbfe1a7983bc005308eb`, exact-head CI and coverage passed, but the public Codecov diff still marked one partial branch in the current-first replacement decision. C249 exercises two asserted current floors joined by “and” before an older-floor replacement; the decision remains ambiguous, and focused coverage now exercises both arms of the affected branch. The section-14 inventory now contains **249 distinct cases: 217 case-budget, 29 ownership, one integration and two presentation**. Preserve this incomplete coverage result; the replacement SHA still needs the complete hook and exact-head CI, complete Codecov patch coverage and Bugbot Review.

Review on `004806ea2997ef0b99f7742dd9793362b8df2124` failed with three actionable contract findings after exact-head CI and complete public Codecov diff coverage passed. C250 retains current reaffirmations of future-only case counts as unresolved; C251 requires grounded area risk rationale even when an explicit floor is present and rejects “not considered a risk”; C252 keeps comma-separated response-class decisions open. The three regressions failed before correction and passed afterward. The section-14 inventory now contains **252 distinct cases: 220 case-budget, 29 ownership, one integration and two presentation**. Preserve this failed Review and all earlier negative evidence; the replacement SHA still requires the complete hook and exact-head CI, Codecov and Bugbot Review.

### Review refinement for bounded answers, grounded generation and explicit owner replies — #1253 (2026-12-26)

Review on `9f013a1a99bbb0d689a92c5bf8e65a546aedfbd3` failed with four actionable findings after exact-head CI and public Codecov diff coverage passed. C253 applies the 3,000-character answer bound to bare numeric replies. C254 grounds generated area rationales even when the issue declares an explicit minimum. C255 rejects additional risk denials embedded beside copied scenarios. C256 recognizes an explicit responsible-capability owner answer while retaining the negation guard. All four regressions failed before correction and passed afterward. The section-14 inventory now contains **256 distinct cases: 223 case-budget, 30 ownership, one integration and two presentation**. Preserve this failed Review and all earlier negative evidence. The replacement SHA requires the complete hook and exact-head CI, complete Codecov patch coverage and Bugbot Review before merge.

### Review refinement for tentative counts and current-card authority — #1253 (2026-12-26)

Review on `f9a1b1ef2b3c30b077ad750501eeb19fe8bbf7e9` failed with two actionable findings after exact-head CI and complete public Codecov diff coverage passed. C257 keeps a possible case count phrased with “could have” from becoming binding. C258 refuses to reuse an older card's numeric budget answer when the current card has no atomic budget question. Both focused regressions failed before correction and passed afterward. The section-14 inventory now contains **258 distinct cases: 225 case-budget, 30 ownership, one integration and two presentation**. Preserve this failed Review and all earlier negative evidence; the next SHA requires the complete hook, exact-head CI, complete Codecov patch coverage and Bugbot Review before merge.

On `b530f5bd389d5baef8f0df7f06fea063b0501863`, exact-head CI passed, but public Codecov reported one partial branch in the current-round budget filter. The card decoder accepts a round and question text only as a pair; collected current answers also contain both, and no card means the answer list is empty. A selected current-round answer therefore cannot lack question text. Remove the unreachable nullish fallback instead of inventing an invalid persisted answer to exercise it. The existing C258 scenario and focused suite still pass. This incomplete Codecov result remains negative evidence; a replacement SHA needs its own complete hook, CI, full diff coverage and Review.

The Review on the same `b530f5bd389d5baef8f0df7f06fea063b0501863` failed with four findings. Two shared one grounding defect: incremental assembly disabled scenario-based area rationale when an explicit minimum was present, while the domain renderer could produce generic rationale for that same input. C259 exercises the same risk at both boundaries. C260 keeps independent case and test counts as separate decisions even when adjectives interrupt the count phrases, in English and Spanish. C261 replaces a 48-row synthetic fixture whose scenarios differed only by ordinal suffix with distinct input conditions and publication transitions; removing all digits still leaves 48 unique scenarios. Five focused variants failed before correction and passed afterward, covering three distinct cases rather than counting both grounding layers twice. The section-14 inventory now contains **261 distinct cases: 228 case-budget, 30 ownership, one integration and two presentation**. The failed Review and incomplete coverage remain separate negative results; a new SHA needs complete local and remote validation.

<!-- 1253-review-followup-c262-c264 -->
The same-head Review on `a2ae0a4da3b31fea1adba72fa20ccba8c0346b88` failed again after the seven older threads were answered and resolved. It added three new findings. C262 records the conservative scope decision: a global count alone cannot prove a separate per-area obligation, so the issue remains unresolved until a maintainer clarifies that obligation; the current behavior already passed this regression. C263 rejects a single numeric answer to separate case and test quantities even when only one `number of` phrase appears. C264 ignores non-executable scenario/example ordinals while retaining meaningful numeric outcomes. Two C263 variants and C264 failed before correction and passed afterward. The first local full-coverage attempt then exposed an existing 1,024-row stress fixture whose scenarios differed only by row number; that run was stopped after the definitive failures. The fixture now uses ten independent validity conditions for 1,024 distinct input states, and both affected stress cases pass again. A sandboxed coverage run then hit loopback `EPERM` in unrelated server suites; an authorized loopback run exposed another 1,024-row incremental fixture and an eight-case credential fixture that also relied on ordinal labels. Both now use observable validity conditions, and their focused suite passes. These failed or interrupted runs remain negative evidence; none is a coverage pass. The corrected tree subsequently passed full local coverage, its budgets and acceptance validators. The section-14 inventory now contains **264 distinct cases: 231 case-budget, 30 ownership, one integration and two presentation**. Preserve this failed Review and the earlier failed CI/Review results. The replacement SHA needs a complete hook, exact-head CI, complete Codecov diff coverage and a fresh Bugbot Review.


<!-- 1253-review-followup-c265-c267 -->
Review on `5fbcac96b264d6909967101e6a3818927acba2bc` failed with three new findings even though exact-head CI and public Codecov diff coverage passed. C265 keeps a present numeric floor after a future condition in the same sentence unresolved instead of discarding the entire clause; the privately reviewed example reproduced the old `none` result and now returns `ambiguous`, without publishing that example. C266 refuses one numeric answer for slash-separated numeric response classes while retaining the existing atomic `HTTP/2` control. C267 refuses one numeric answer when a comma adds a request for a recovery action. All three public synthetic controls failed before their respective corrections and passed afterward. The section-14 inventory now contains **267 distinct cases: 234 case-budget, 30 ownership, one integration and two presentation**. Preserve this failed Review and the earlier failed or interrupted local runs as separate negative evidence. A replacement SHA needs full local coverage and hook, exact-head CI, complete Codecov diff coverage and a fresh Bugbot Review before merge.

<!-- 1253-codecov-followup-c268 -->
On `87fbec7eb06c3900fe8a1a244b86798188d302b4`, the remote coverage suite passed but public Codecov reported one partially covered new line in the numeric-answer policy, so the head did not meet the complete-diff-coverage gate. C268 exercises the previously unhit response-artifact branch with a public synthetic status-and-body question and a status-only control. Focused coverage confirms that branch is now hit. The section-14 inventory now contains **268 distinct cases: 235 case-budget, 30 ownership, one integration and two presentation**. Preserve the incomplete Codecov result as negative evidence. Full local coverage, hook, exact-head CI, complete Codecov diff coverage and fresh Review are required on the replacement SHA.

The first local full-coverage attempt for C268 exited with loopback `EPERM` in unrelated server and package fixtures; it was not a coverage pass. A separate run with local loopback permitted passed Jest, coverage budgets, acceptance validation and the extension tests, and hit the C268 branch. Both outcomes remain recorded independently.

<!-- 1253-review-followup-c269-c271 -->
Review on `87fbec7eb06c3900fe8a1a244b86798188d302b4` failed with three new findings after exact-head CI passed; public Codecov on that head also reported incomplete diff coverage. C269 distinguishes a request to select which of these cases belong to the budget from a request for a number. C270 ties a retained same-round budget reply to the active card question when that card still has questions, while preserving completed legacy cards. C271 retains a numeric floor explicitly required now before a separate if-later condition. Public synthetic controls for each defect failed before correction and passed afterward; the section-14 inventory now contains **271 distinct cases: 238 case-budget, 30 ownership, one integration and two presentation**. The C268 test-only correction is in a validated local commit, still unpublished while this Review was running. Preserve the failed Review, the partial Codecov result, and the earlier sandbox-blocked local run as separate negative evidence. The replacement SHA needs full local coverage and hook, exact-head CI, complete Codecov diff coverage and fresh Review before merge.

<!-- 1253-review-followup-c272-c277 -->
### Review refinement for denied floors, area scope, and question identity — #1253 (2026-12-26)

Review on `2f0cb8c7d589f0a546241d7189bf17fd8f8ff1eb` failed with seven new inline findings after exact-head CI and complete public Codecov diff coverage passed. These remain negative evidence; none is a qualified Review. The defects concern denial wording, a separately stated per-area quantity, a weak denied-word assertion, an HTTP-status question mentioning a test case, and an explicit catalog-owner question. No private finding text is reproduced here.

The pure issue-contract policy MUST retain a numeric floor disputed by “never required”, by a separate statement that the minimum is not considered binding, or by a written-number denial as ambiguous until an authorized clarification. C272, C273 and C275 exercise those three paths, including a historical observation that cannot settle the denial; the earlier C200 assertion is strengthened from “not minimum five” to the exact ambiguous state. A separate per-area count MUST remain unresolved even when a global count is recognized; C274 checks that combination, an isolated area count, and a global count with an unrelated area description. An explicit historical replacement that names a new global floor still resolves the old per-area obligation, as C207 already tests. The one-scalar gate record and its pre-publication block remain unchanged.

Question classification MUST follow the requested decision. C276 recognizes an explicit catalog-owner question while preserving an operational-task negative. C277 treats a minimum HTTP status for a test case as one status decision, not a case-budget question, while keeping a genuine minimum number of test cases in the budget path. This change adds no configuration, provider call, storage field or new publication route. The domain and pure policy decisions remain independent of adapters; the existing gate and evidence-query use cases consume their answers.

The incremental budget is **six distinct controls, C272–C277**, with positive and negative variants rather than six regex assertions. The then-current section-14 inventory contained **277 distinct cases: 243 case-budget, 31 ownership, one integration and two presentation**. All six public synthetic controls failed before their respective corrections and passed afterward; their focal result is not the full gate. The updated user guide explains ambiguous denials, per-area counts, catalog-owner replies and status questions. Acceptance requires a complete local hook and coverage, specification/catalog and documentation validation, exact-head CI, complete Codecov diff coverage, and a fresh terminal Bugbot Review. A new finding or partial coverage remains blocking and must be recorded without rewriting this failed result.

<!-- 1253-review-followup-c278-c279 -->
### Review refinement for scoped obligations and conditional numeric answers — #1253 (2026-12-26)

Review on `5c1f195bf0492025b9d6f1e56126d7db269f367d` failed with four new inline findings after exact-head CI and public Codecov diff coverage passed. Its dependent acknowledgment completed, but the actionable Review remains failed and cannot qualify merge. Two findings identified stale SDD budget references: the six previously added controls were described in the amendment but absent from the section-14 inventory rows and totals, and earlier text still called historical status and gate budgets current. The inventory now lists C272–C279 once, with **279 distinct cases: 245 case-budget, 31 ownership, one integration and two presentation**. The companion status-extension budget is 194; older 149, 151, 195 and 198 figures remain dated history, not current thresholds.

C278 requires a separately stated per-area obligation to remain unresolved when phrased as “requires at least” or “needs a minimum of”; the existing one-number global record cannot satisfy both obligations. An area statement with no quantity remains a negative control. C279 rejects a single bare number for an HTTP-status question that asks for a mapping depending on whether a condition holds, while retaining one numeric answer for a single-condition status question. Both public synthetic controls failed before correction and passed afterward. The pure policies retain the existing ambiguity and question-purpose contracts, without a new provider call, setting, storage field or workflow permission. The operator must clarify per-area obligations or provide the conditional mapping before SDD publication; the prior failed attempt stays visible.

The two new tests and corrected inventory are incremental to the 277-case historical revision. Focused success alone is insufficient: full local coverage and hook, specification/catalog and documentation validators, exact-head CI, complete public Codecov diff coverage and a fresh terminal Bugbot Review are required on the replacement SHA. A later branch synchronization or changed base also needs a current-head Review; none of these corrections reclassifies the failed `5c1f195bf` attempt.

### Punctuated area scopes, owner-order proof and mixed case families — #1253 (2026-12-26)

Review on `afc5f38a5e59e16be5ffb991ac13da7f7d451884` failed with three actionable inline findings. Exact-head CI, Verification and public Codecov diff coverage passed, but that failed Review remains a separate negative result and does not qualify merge. Its findings extend three existing inventory identities without changing their expected outcomes or the numeric budget:

- C278 retains a per-area obligation when an imperative after a comma assigns a minimum to each area. The punctuation cannot turn that count into a global floor. The new English variants failed before the parser correction and passed afterward.
- C235 now forces the analyzed plan to choose the older of two authorized owner answers in its regression. The gate must block that plan because the latest answer names the other owner. This strengthened synthetic test passed with the existing owner-precedence implementation, proving the selection instead of only observing a successful draft.
- C198 treats a bare conjunction or comma-separated list of cases and scenarios as two count families, including Spanish wording and the reverse order. A numeric-only answer cannot close both decisions. The original new variants failed before the policy correction and passed afterward; the comma variant was added before complete validation. A single “scenario cases” phrase remains one case family.

The section-14 inventory remains **279 distinct cases: 245 case-budget, 31 ownership, one integration and two presentation**. The failed Review and the pre-fix local failures remain recorded. A replacement head still requires full coverage, build and hook validation, specification and documentation checks, exact-head CI, complete public Codecov diff coverage and a fresh passing Bugbot Review before merge.

### Scoped floor evidence and numeric response-class lists — #1253 (2026-12-26)

Review on `9702f2650b66f01b41c6aa7504ea2a856c4208c1` failed after exact-head CI and public Codecov reported complete diff coverage. Three new inline findings require follow-up; this failed Review remains visible and does not qualify merge. The findings extend existing C278 and C252 controls without changing the section-14 inventory or the one-number gate record.

- C278 now checks a global minimum and an imperative per-area minimum in the same issue, including equal-valued global and per-area counts. This combined regression passed on the prior implementation; the isolated per-area example alone was insufficient evidence of the interaction. The parser also recognizes “each area has to include” as a scoped count. A count for every area still requires clarification before publication, regardless of a global count.
- C252 now checks numeric HTTP response-class lists separated by commas, including `2xx, 4xx` and `200, 404`. Those variants failed before correction and pass afterward. A conjunction remains a mixed decision, while one status-code question for an individual condition remains atomic. The protocol version `HTTP/2` remains an atomic control.

The section-14 budget remains **279 distinct cases: 245 case-budget, 31 ownership, one integration and two presentation**. Acceptance still requires the complete local hook and coverage, specification and documentation validation, exact-head CI, complete public Codecov diff coverage and a fresh terminal passing Bugbot Review. No earlier failed Review is reclassified by this amendment.

### Future-condition scope, timeout questions and traceability — #1253 (2026-12-26)

Review on `6f96717eacc3620639b394c194ca7cc4de77f1ed` failed with three new inline findings after exact-head CI and complete public Codecov diff coverage passed. An older timeout-question thread was reopened. This fourth failed Review remains negative evidence and cannot qualify merge, even though its earlier three findings were answered and resolved. The new findings and reopened thread are handled as variants of existing C271 and C192 controls and corrections to the SDD traceability rows; the section-14 inventory remains 279 distinct cases.

C271 previously asserted that “At least 6 cases are required now, if broader coverage is added later” was an unconditional minimum. That assertion was wrong: the trailing condition can scope the present-looking floor, so the gate now requires clarification. A separately stated current sentence remains a binding minimum; the corrected assertion failed before the parser correction and passes afterward, while the separate-sentence control guards preserved behavior. C192 distinguishes an atomic minimum timeout-duration question that merely mentions cases from a case-budget question; the timeout variant failed before the policy correction, while an actual minimum-case question with timeout context remains a positive budget control.

The section-17 requirement traceability table repeated C15 in R1 and C16 in R2. The duplicate occurrences were removed without changing the mapped case identities, the section-14 inventory, or the test budget. Acceptance still requires the full local hook and coverage, specification and documentation validation, exact-head CI, complete public Codecov diff coverage and a fresh terminal passing Bugbot Review. Earlier failed Reviews are retained.

### Retained scenario identity and current-card decisions — #1253 (2026-12-26)

Review on `0f12a16c7d6cd880725e1c0466d5ad7d66b9dc44` failed with five new inline findings after exact-head CI and complete public Codecov diff coverage passed. The parent PR workflow also ended in failure because Review failed. This fifth failed Review is negative evidence; none of the earlier failed Reviews is reclassified. The section-14 budget now contains **284 distinct cases: 250 case-budget, 31 ownership, one integration and two presentation**.

C280 preserves completed legacy-card answers while requiring a new answer to a newly parsed budget question with different text. C281 checks a global floor beside a current per-area allocation; the existing parser already blocks this synthetic interaction and an unqualified issue-level “instead of” remains unresolved. C282 rejects a proposed case that repeats a normalized scenario in a retained owner's standard section-14 inventory under a new ID; malformed standard tables block with a specific diagnostic, while legacy owner prose remains subject to maintainer review. C283 rejects a copied scenario or rationale that explicitly denies posing a risk. C284 distinguishes a conditional shared-value exception from an explicit single shared numeric decision for response categories. These controls need complete local validation, exact-head CI, complete public Codecov diff coverage and a new terminal passing Bugbot Review before merge.

On replacement `c0d412f138af033f95c65de3caba7a9a5f06d4d2`, exact-head CI passed but public Codecov reported three partially covered lines in the new retained-inventory reader. Its Bugbot Review was still running when that coverage result was investigated. This incomplete patch coverage remains a separate negative result and prevents merge. C282 now uses the shared SDD table parser instead of a duplicate parser and exercises malformed standard tables as an explicit validation failure. The distinct scenario, compact table and legacy-prose controls remain. Local full coverage passed after this correction; a new SHA still needs its own build, hook, exact-head CI, complete public Codecov diff coverage and terminal passing Review.

That Review on `c0d412f138af033f95c65de3caba7a9a5f06d4d2` subsequently failed with five new inline findings; it is the sixth failed Review and remains negative evidence alongside the incomplete Codecov result. Three code concerns are exercised by C285–C287 against the unchanged policy: a half-dozen floor still requires clarification while a completed observation does not, a `should include` per-area floor remains scoped, and a retained no-minimum reply conflicting with an explicit issue floor leaves publication waiting for a fresh decision. Those focused results are counterevidence to the reported paths, not a substitute for a terminal passing Review. Two SDD inconsistencies were confirmed and corrected: current budget prose still said 279 after the 284-case inventory, and the latest requirement traceability omitted 25 inventory links and included one wrong link. The current section-14 budget is **287 distinct cases: 253 case-budget, 31 ownership, one integration and two presentation**. Its 599 inventory-to-requirement links now match the section-17 table exactly. Acceptance still requires the complete local hook, exact-head CI, complete public Codecov diff coverage and a terminal passing Review on the final SHA.

The seventh Review on `8a8d666150cd3c5708bd9ecb7743535979ca8e30` failed with four new inline findings after exact-head CI and complete public Codecov diff coverage passed. That failure remains negative evidence. C288 keeps a collective per-area allocation out of the one global minimum; C289 prevents a trusted accepted floor from disappearing during a later unrelated clarification and asks for a fresh current-round decision; C290 rejects a copied scenario coupled to an explicit real-risk denial. The three Review-driven regressions failed before correction and passed afterward. C291 additionally preserves that accepted floor on a pending publication retry without asking for it again. The section-14 inventory now contains **291 distinct cases: 257 case-budget, 31 ownership, one integration and two presentation**. Its 607 inventory-to-requirement links are mirrored in section 17. The new SHA requires full local validation, complete public Codecov diff coverage and a terminal passing Review before merge.

The eighth Review on `0482ca19f6be662480f5de3e934152fc88b3ab5e` failed with nine new inline findings after exact-head CI and complete public Codecov diff coverage passed. That result remains negative. C292–C298 address seven reproducible boundaries: overlapping floor grammar, per-area answer scope, two binding denials, contracted scenario polarity, comma-separated numeric response classes and a meaningful-risk disclaimer. Each focused control failed before correction and passed afterward. The reported historical C48 assertion was checked against the existing publication-artifact regression: it supplies three validated IDs, observes three against a minimum of twelve and blocks publication, so that historical result remains intact. A stale current-budget sentence in the status extension was corrected from 287 to 298 without changing its separate 194-case minimum. Section 14 now has **298 distinct cases: 264 case-budget, 31 ownership, one integration and two presentation**. Its 625 inventory-to-requirement links are mirrored in section 17. The new SHA requires full local validation, complete public Codecov diff coverage and terminal passing Review before merge.


### 2026-12-27 Review corrections on the 298-case gate

The Bugbot Review of `df3a9a4d2` failed with six findings. The regression
controls refine existing C213, C242, C277 and C294–C296 without altering the
298 distinct-case acceptance inventory or its 625 requirement links. A floor
qualified as not currently or not yet binding cannot be accepted, and a parsed
floor cannot hide an additive count that has no absolute total. Perfect-tense
negative contractions retain scenario polarity. A minimum port number remains
a port decision when a test case is context. The read-only status query applies
the gate's case-minimum assessment before declaring an authorized budget reply
answered; zero, numbers above 8191 and replies conflicting with an issue floor
remain pending. The separate 194-case status-extension budget is unchanged.

Focused regression tests cover both rejection and valid controls. The stale
status-extension reference to the owning gate's old 287-case budget is updated
to 298. Documentation explains the corrected numeric-answer and readiness
behavior. Full local validation, complete public diff coverage and terminal
passing Review on the final SHA remain required before merge.
