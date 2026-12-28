# Semantic Errors and Capability Contexts

- Status: Implemented — P0-A and P2-A through P2-G complete
- Date: 2026-09-11
- Last updated: 2026-12-27
- Catalog capability ID: `execution-lifecycle`
- Last verified: 2026-12-27 on the #1315 candidate (focused local tests and type/lint; live workflow evidence pending)
- Owners: Copilot maintainers
- Scope: make application failures typed and safe, stop growth of the shared
  `Execution` aggregate, and replace every leaf use-case input with a narrow immutable
  capability context
- Related issues/PRs: none recorded
- Required review gates: product UX, architecture, testing, documentation,
  security/operations, public API cutover
- Open decisions blocking readiness: none

## 1. Executive summary

Copilot MUST translate every failure into one closed semantic error contract
before it reaches an application result, log, GitHub surface, or CLI view. Raw
provider values remain private and ephemeral. In parallel, CI MUST freeze the
current set of production imports of the mutable `Execution` aggregate; leaf use
cases then move one capability at a time to immutable request contexts.

This is a greenfield cutover: there are no external consumers or persisted
installations to preserve. The implementation changes the public API directly
to the semantic result and request-based Bugbot entrypoint. It removes
`review(execution)`, the `Execution`/`Ai` exports, arbitrary error inputs, and all
compatibility adapters in the same change. No deprecated overload, dual result
type, legacy reader, or transitional branch is permitted.

```text
untrusted failure -> boundary mapper -> ApplicationError -> Result/presenter
trusted event -> Execution boundary -> capability projection -> leaf use case
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

`ResultInput.errors` currently accepts `unknown[]`, normalizes arbitrary values
into `Error`, and can therefore publish provider text or secrets. `ApplicationError`
has only a coarse kind and publicly exposes its cause. Separately, 127 production
application files import `Execution`, so a change to one shared mutable aggregate
can affect unrelated capabilities.

### 2.2 Current behavior

1. Many catches pass the caught `unknown` directly to `Result.errors`.
2. `Result` stringifies non-`Error` values, including arbitrary objects.
3. `ApplicationError.cause` is public and enumerable through ordinary object
   inspection even though its comment calls it diagnostic.
4. Routes, workflows, and leaf steps commonly accept `ParamUseCase<Execution, ...>`.
5. `BugbotReviewService.review` exposes `Execution` in the package API.

### 2.3 Evidence

- Code: `src/application/errors/application_error.ts`,
  `src/data/model/result.ts`, `src/data/model/execution.ts`, and `src/api.ts`.
- Architecture: `docs/dependency-rules.md` and
  `docs/development/architecture.mdx`.
- Reproducible inventory: an AST rule and checked-in JSON baseline will replace
  the current text-search count before the first implementation slice merges.
- Unknown rationale: repository evidence does not establish why arbitrary
  errors or full aggregate inputs were originally made public.

### 2.4 Retrospective classification

Not applicable. This is a prospective hardening specification; the catalogued
execution-lifecycle SDD remains the as-built baseline.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| Contributor | understand a failure and recover safely | GitHub event | comment, check, Job Summary |
| CLI operator | know impact and next action without a stack trace | local command | terminal, exit code |
| API consumer | handle stable typed failures through the sole supported API | package API | TypeScript types and results |
| Maintainer | change one capability without aggregate-wide fallout | code change | CI architecture report |

An `ApplicationError` is a sanitized semantic failure. A `cause` is the original
untrusted value and is never product data. A `capability context` is a deeply
readonly plain record projected once from trusted entrypoint state. A `leaf use
case` performs one capability step and is not an entrypoint, route coordinator,
or public API adapter.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Make a raw error impossible to construct into an internal `Result`.
2. Give every failure a stable code, retry rule, impact, action, retained state,
   and correlation ID.
3. Replace the public API atomically with the sole typed request/result contract.
4. Reduce production `Execution` imports to the final boundary allowlist.
5. Remove credentials, mutable collections, provider DTOs, and service objects
   from capability contexts.

### 4.2 Non-goals

1. This work does not replace errors with HTTP status codes or provider types.
2. It does not create a generic context/service locator.
3. It does not remove `Execution` from its data model or approved internal
   entrypoint boundaries.
4. It does not preserve mutation of returned `Result.errors` as a supported API.

### 4.3 Fixed product and safety invariants

1. Raw messages, causes, response bodies, stack traces, argv, prompts, paths,
   and secrets MUST NOT reach results, logs, persisted state, or presentation.
2. Error code meanings and retryability are not user-configurable.
3. A wrapper MUST preserve the originating correlation ID.
4. A capability context MUST contain facts, never live repositories, clients,
   tokens, mutable `Execution` subobjects, or getters with side effects.
5. The aggregate-import baseline may shrink and MUST NOT grow.
6. No legacy API, compatibility adapter, deprecated overload, dual reader, or
   migration-only code is implemented because no consumer or persisted state exists.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User/operator effect |
|---|---|---|---|
| Catch | arbitrary `unknown` continues | boundary selects a closed code | deterministic behavior |
| Result | arbitrary values become `Error` | only semantic errors compile | no diagnostic leak |
| UI/log | message-centric | impact, category, action, retained state, ID | useful recovery |
| Use case | receives full aggregate | receives one immutable context | smaller change radius |
| Public API | `review(Execution)` and broad exports | request-only entrypoint and semantic result | one smaller contract |

```mermaid
flowchart LR
    E[Entrypoint creates correlation ID] --> X[Internal Execution boundary]
    X --> C[Capability projector]
    C --> U[Leaf use case]
    U --> P[Semantic port]
    A[Provider adapter] --> M[Error mapper]
    M --> U
    U --> R[Typed result]
    R --> V[Sanitized view]
```

Text equivalent: the entrypoint creates one correlation ID and may construct the
internal aggregate; a projector copies only required facts into a narrow
context; adapters map provider failures; the result and view expose only the
semantic contract.

## 6. Functional behavior and state model

### 6.1 Closed error taxonomy

The closed `ApplicationErrorCode` union is defined by
`src/data/model/application_error.ts`. This table records the baseline semantic
codes and the completed/incomplete actionable-finding distinction added by #1319; later catalogued
capabilities may add other codes without changing this baseline contract.

| Code | Kind | Retryable default | Meaning |
|---|---|---:|---|
| `configuration.invalid` | configuration | no | configured value or combination is invalid |
| `configuration.unsupported` | configuration | no | installed/runtime capability is unsupported |
| `authorization.denied` | authorization | no | actor or token lacks required authority |
| `authorization.credential-invalid` | authorization | no | credential is missing, rejected, or expired |
| `provider.not-found` | provider | no | required provider resource is absent or hidden from the credential; HTTP 404 alone cannot distinguish the two |
| `provider.conflict` | provider | yes | provider rejected a conflicting current state |
| `provider.rate-limited` | provider | yes | quota or secondary limit delayed the operation |
| `provider.unavailable` | provider | yes | provider or transport is temporarily unavailable |
| `provider.contract-invalid` | provider | no | response violates the adapter contract |
| `agent.policy-rejected` | agent | no | execution plan violates fixed policy |
| `agent.failed` | agent | yes | an admitted agent process failed |
| `locale.output-invalid` | agent | yes | generated product content violates its target-locale contract |
| `locale.translation-failed` | agent | yes | an addressed request could not be safely adapted to the target locale |
| `validation.invalid-input` | validation | no | trusted entrypoint input is malformed |
| `workflow.invalid-event` | workflow | no | event cannot target the requested workflow |
| `workflow.stale` | workflow | no | newer durable state superseded this event |
| `workflow.cancelled` | workflow | no | user or platform canceled before completion |
| `workflow.failed` | workflow | yes | orchestration failed without a narrower code |
| `workflow.actionable-findings` | workflow | no | a completed Bugbot review is blocked by unresolved actionable findings; correct them before a new review |
| `workflow.review-incomplete` | workflow | no | actionable findings exist, but a complete Bugbot outcome was not established; inspect coverage and outcome before a new review |
| `timeout` | workflow | yes | a bounded operation exceeded its deadline |
| `unexpected` | unknown | no | no reviewed semantic mapping exists |

`kind` is derived from `code`; callers cannot provide an inconsistent pair.
Retryability uses the table default and MAY be narrowed from yes to no by a
specific product decision, but never broadened from no to yes at presentation.

### 6.2 `ApplicationError` contract

The class extends `Error` for standard JavaScript error semantics and has these public,
readonly fields: `code`, derived `kind`, `retryable`, `impact`, `action`,
`retainedState`, `correlationId`, and an optional closed `recovery` descriptor.
Its inherited `message` is the safe public message. `toJSON()` returns exactly
those allowlisted fields plus `name`, `message`, and the optional descriptor.
The descriptor ID selects reviewed code-specific recovery templates, and its
variables are an exact, bounded allowlist of validated branch names, positive
issue numbers, closed semantic diagnostics and admitted command names. Application callers cannot override presentation prose directly.

The raw cause is stored in an ECMAScript `#cause` private field with no public
getter and is never serialized. It exists only for an in-memory debugger before
the boundary object becomes unreachable. Production structured logging accepts
an `ApplicationErrorPublicRecord`, not an `Error` or `unknown`.

Correlation IDs are lowercase UUIDs created with `crypto.randomUUID()` at the
first CLI/GitHub/API boundary. A valid inbound ID is never trusted from event
text. Nested operations reuse the request ID; independently dispatched workflows
create a new request ID and may record the parent ID as a separate safe UUID.

### 6.3 Provider mapping and application refinement

| Provider fact | Adapter code | Application refinement |
|---|---|---|
| 400/422 or invalid response shape | `provider.contract-invalid` | `validation.invalid-input` only when the caller's trusted input is proven invalid |
| 401 | `authorization.credential-invalid` | none |
| 403 | `authorization.denied` | rate-limit headers map to `provider.rate-limited` |
| 404 | `provider.not-found` | none |
| 409/412 | `provider.conflict` | `workflow.stale` when durable/provider facts prove supersession |
| 408/429 | `provider.rate-limited` | none |
| transport or 5xx | `provider.unavailable` | none |
| owned deadline/abort timeout | `timeout` | explicit user cancellation maps to `workflow.cancelled` |
| agent nonzero exit after admission | `agent.failed` | policy rejection remains `agent.policy-rejected` |
| unclassified thrown value | `unexpected` | fail closed; add a mapping before retry behavior changes |

### 6.4 Result and public API cutover

1. `Result.errors` changes directly to `readonly ApplicationError[]`; its
   constructor accepts no `unknown`, plain `Error`, or mutable error array.
2. Add `BugbotReviewRequest` and make `review(request)` the only Bugbot public
   entrypoint.
3. Remove `review(Execution)`, `Execution`, and `Ai` from `src/api.ts` in the
   same change. Do not leave aliases, deprecated declarations, overloads, or a
   second result representation.
4. TypeScript negative compile fixtures MUST prove that every removed shape is
   unavailable. Positive fixtures cover only the final public surface.

### 6.5 Context projection and final allowlist

Projection copies and validates primitives, readonly arrays, and plain records.
It never returns references to mutable aggregate subobjects. Development/test
builders deep-freeze projections. Production builders construct fresh records;
mutation tests prove that later changes to `Execution` cannot alter a context.

P2-F reduced the production consumer allowlist to these 13 files and P2-G
retained it after assigning every entry a machine-checked role and rationale.
The aggregate definition itself is intentionally excluded from the consumer
count. The list may shrink, but cannot add an entry without a revised SDD:

```text
src/actions/common_action.ts
src/actions/execution_builder.ts
src/actions/github_action_completion.ts
src/actions/github_action_execution.ts
src/actions/main_run_dispatcher.ts
src/actions/main_run_lifecycle.ts
src/application/ports/main_run_route_ports.ts
src/application/usecases/commit_use_case.ts
src/application/usecases/issue_comment_use_case.ts
src/application/usecases/issue_use_case.ts
src/application/usecases/pull_request_review_comment_use_case.ts
src/application/usecases/pull_request_use_case.ts
src/application/usecases/single_action_use_case.ts
```

`setup_execution_use_case.ts` and `setup_execution_workflow.ts` use a
`SetupExecutionContext`; every workflow below a listed route uses its own
context. The AST check resolves imports and type aliases, and a compiled
negative fixture proves that `Pick<Execution>`, re-exports, renamed imports, or
type-only indirection do not bypass it.

#### 6.5.1 P2-A setup-context cutover

The first P2 slice removes `Execution` from the complete setup capability, not
only from its top-level class. `common_action.ts` projects a fresh,
`SetupExecutionContext` plain record and applies the returned
`SetupExecutionResult`; setup use cases, issue-number policy, branch-version
resolution, and release/hotfix description readers receive only their named
immutable inputs.

Repository coordinates and the token are passed once to the setup composition
root. Composition binds them into semantic ports whose methods accept only the
operation facts (`issueNumber`); credentials never enter a capability context.
The setup result is discriminated so an unresolved issue or unresolved release
version cannot accidentally apply fields belonging to the completed path.

P2-A is a direct cutover. It removes the aggregate-shaped signatures and generic
issue/PR/single-action dispatch from version readers in the same change. No
alias, overload, adapter for the removed shape, optional legacy field, or
dual-write path is permitted.

Implementation evidence: the setup capability, issue resolution, branch-version
resolver, and three description readers have zero `Execution` imports; the
credential-bound composition test and 11-case P2-A ledger pass; per-file
coverage meets the fixed threshold; and the exact aggregate inventory is 130.

#### 6.5.2 P2-B Bugbot analysis-context cutover

The second P2 slice projects two nested immutable contracts. The
`BugbotContextSelectionContext` contains only repository identity, target,
trigger, ignore patterns, and organization rules for canonical context
selection. The detection boundary extends those facts into a
`BugbotReviewOperationContext` with locale, selected-agent, severity, comment
limit, and bounded review configuration. Selection-only workflows MUST use the
narrower contract and cannot request analysis-only configuration. Neither
contract contains the SCM token, an `Ai` instance, mutable event objects,
provider clients, or callbacks. Nested configuration and arrays are copied and
frozen so a later mutation of `Execution` cannot change an in-flight operation.

`bugbot_context_request.ts`, `build_bugbot_prompt.ts`,
`query_bugbot_findings.ts`, `analyze_bugbot_revision_use_case.ts`, and
`bugbot_review_telemetry.ts` consume that context or a still narrower value and
have zero `Execution` imports. `queryBugbotFindings` receives the selected
readonly agent configuration, not the whole review context. Context loading and
SCM mutations remain in the explicit orchestration boundary until P2-C binds
credentials into semantic ports; P2-B does not introduce an interim token field
or a second aggregate-shaped signature.

P2-B is a direct cutover. All callers project the new context explicitly; no
overload, `Pick<Execution>`, alias, delegating shim, optional legacy field, or
fallback reader is permitted. Its checked-in aggregate ceiling is exactly 125.
Six dedicated projection cases cover exact PR facts, the narrow selection
boundary, credential exclusion, copy/freeze behavior, branch defaults,
workflow/check head identity, and an incomplete PR source. Strengthened
context-request, prompt, telemetry, autofix, dismiss, and intent suites remain
parity evidence without inflating the six-case P2-B budget.

#### 6.5.3 Completed P2 clean-cut slices

The program completed these bounded capability cuts. Their merge gates required
every named production consumer in scope to have one final context contract and
the aggregate baseline to decrease in the same change.

| Slice | Direct-cut scope | Required exit evidence | Minimum cases |
|---|---|---|---:|
| P2-C | Bugbot context I/O, freshness, publication, resolution, autofix, and learned-rule mutation | credentials bound in SCM/Git ports; zero Bugbot leaf imports; race/replay/publication parity | 10 |
| P2-D | shared comment analysis: Think, permissions, translation, title, result publication, configuration, and project linking | complete; route-projected contexts, bound provider ports, issue/PR/comment parity, ceiling 75 | 8 |
| P2-E | issue and pull-request workflow steps plus description handlers | complete; separate immutable issue/PR requests, credential-bound provider commands, route-owned branch patches, compensated exact-target linkage, zero leaf imports, ceiling 47 | 8 |
| P2-F | push and single-action capabilities, including progress, release/tag, inactivity, branch sync, and remaining commit steps | complete; capability-specific frozen contexts, repository/token-bound semantic ports, explicit route outcomes, deployment credential removal, dispatch parity, ceiling 13 | 20 |
| P2-G | final route/public boundary audit | complete; exact role/rationale-backed 13-consumer allowlist, alias/re-export/utility-type negative fixture, credential-free lifecycle synchronization context, bound label/head ports, explicit patch, derived-error taint guard, declarative coverage gates, and clean Graphify/RepoWise audit | 45 |

P2-C through P2-F MUST delete the superseded signature in the same slice. They
MUST NOT preserve it with overloads, union parameters, compatibility factories,
dual readers/writers, feature flags, or deprecated exports. P2-G may reduce the
13-consumer boundary list further, but it may not add an entry.

#### 6.5.4 P2-C Bugbot bound-I/O and mutation cut

P2-C removes `Execution`, `Ai`, repository credentials, and unbound provider
method signatures from every Bugbot leaf. Route coordinators project five
deeply readonly fact contracts: review, fix-intent, autofix, commit, and
dismissal. Learned-rule storage receives only the approved rule. These
contracts MAY share existing immutable selection facts, but MUST NOT contain a
token, provider client, repository, callback, or getter.

Infrastructure composition receives `{ owner, repository, token }` once and
returns repository-bound semantic ports. Bound context, publication,
resolution, final-snapshot, and presentation methods accept only operation
identities and validated content. A separate bound Git mutation port owns the
credential used by fetch/push and authenticated-author lookup; Bugbot use cases
cannot pass or inspect that credential. Reviewer/fixer processes continue to
receive no SCM credential.

`BugbotReviewService` accepts an already bound `BugbotScmGateway` and projects a
`BugbotReviewOperationContext` directly from `BugbotReviewRequest`. The gateway
is the single source of repository identity. The public request contains no
repository duplicate or `credential`, and the service no longer constructs an
internal `Execution`. This is the sole public shape: no overload, unbound
gateway, credential fallback, aggregate builder, or deprecated alias remains.
At construction, the service MUST validate, copy, and freeze the gateway's
owner/name pair rather than retain the caller-owned object. A later gateway
mutation MUST NOT change review facts or desynchronize them from the SCM
capabilities that were bound for the original repository.

The final reconciliation snapshot keeps its two remote-head guards, concurrent
surface reads, conservative projection, bounded presentation writes, and
partial-failure semantics. Only ownership moves: the application receives
token-free ports and immutable facts. P2-C is complete only when production
Bugbot leaf imports of `Execution` are zero, the checked-in aggregate ceiling
shrinks in the same commit, and the public declarations expose only the bound
gateway/request contract.

Implementation evidence: composition binds each SCM and Git credential once;
the public request is credential-free and constructs the immutable review
context directly; the complete Bugbot review, intent, autofix, commit,
dismissal, reconciliation, and lifecycle suites pass; the AST boundary suite
finds zero production Bugbot leaf imports; and the exact aggregate inventory is
104.

#### 6.5.5 P2-D shared comment-analysis and publication cut

P2-D projects one immutable `CommentAutomationContext` at the issue-comment or
PR-review-comment route. It contains the actor, trusted bot login, addressed
comment, members-only fact, translated-comment request, Think request and
selected specialist, status snapshot, and the already narrow Bugbot operation
facts. The projection copies nested agent configuration and status data; no
token, provider client, mutable `Ai` instance, or configuration getter survives
the boundary. `/copilot review` derives a new frozen review context with bounded
command overrides instead of mutating shared AI configuration.

The reusable permissions, translation, Think, title, result-publication,
configuration-persistence, and project-linking workflows each receive their own
readonly fact record. Issue and pull-request routes project the same semantic
contracts. Repository coordinates and credentials are captured once by
`shared_capability_port_binding.ts`; the resulting organization, description,
notification, comment-update, title, and project-content ports expose only
operation facts. Configuration description handlers now consume an explicit
`ExecutionConfigurationQuery` plus `ConfigurationPersistenceContext`; generic
route inference was deleted with its obsolete number policy.

Result publication snapshots steps, reminders, semantic error presentations,
and image lists before I/O. A publication failure is returned as a new semantic
`Result` for the completion boundary to append; the frozen publication context
is never mutated. Configuration persistence similarly resolves its target,
deep-copies nested persisted values, and freezes the payload before handing it
to storage.

This is a direct greenfield cut. The removed aggregate signatures, generic
target inference, raw-token calls, and configuration mutation path have no
overload, union fallback, deprecated export, or compatibility adapter. The
eight-case projection ledger in
`src/application/usecases/steps/common/__tests__/shared_capability_context_projection.test.ts`
covers permission isolation, issue/PR translation parity, Think selection,
whole-comment projection, issue/PR title parity, project-link parity,
publication snapshots, and configuration target/deep-freeze behavior. Route,
workflow, publication, and manager suites provide additional parity evidence.
The exact checked-in aggregate inventory is 75, down from 104, and the production
dependency graph remains acyclic.

#### 6.5.6 P2-E issue and pull-request workflow cut

P2-E projects separate deeply readonly requests for issue and pull-request
steps at the two approved route coordinators. Composition captures repository
identity and credentials once in bound lifecycle ports. The 26 production leaf
imports and two step-interface imports are removed without aliases, overloads,
or compatibility calls, reducing the exact inventory from 75 to 47.

Branch preparation returns a frozen `BranchPreparationOutcome`; only the issue
route applies its defined configuration patch after successful step completion.
PR description generation has one `{ context, trigger }` request for automatic
and authorized-command behavior. PR-to-issue linkage derives the exact target
from bound repository identity and the validated PR number, never an event URL;
its owned pending marker, authoritative body read, ordered compensation, and
partial-state result make interruption and restoration failure safely
recoverable. The complete contract and evidence live in
`issue-and-pull-request-context-hardening.md`.

#### 6.5.7 P2-F push and single-action capability cut

P2-F projects one deeply readonly context per push or single-action capability
and removes 34 production `Execution` consumers, reducing the exact inventory
from 47 to 13. Release/tag publication, setup, progress, recommendations,
inactivity, issue comments, branch observation/synchronization, commit
notification and sizing, activity markers, and deployment now receive only
their operation facts. `push_single_action_contexts.ts` owns the projections;
the old setup request shim and aggregate commit-prefix mutation path are deleted.

`push_single_action_capability_port_binding.ts` captures repository coordinates
and the GitHub credential once. Application-facing methods cannot accept a new
repository or token. Deployment receives an isolated invocation-state copy and
the same bound-authority treatment, so its phase machine can persist fenced
revisions without retaining the route aggregate or credential. Recommendation
and activity changes return explicit readonly outcomes for the owning route to
apply. The full contract and evidence live in
`push-and-single-action-context-hardening.md`.

#### 6.5.8 P2-G final boundary closure

P2-G retains the exact 13 consumers because each is now machine-classified as
aggregate construction, entrypoint ownership, a top-level route contract, or a
route coordinator. `execution_import_baseline.json` records a closed role and
substantive rationale for every entry. The TypeScript symbol scanner is exercised
by a negative fixture containing a renamed import, re-export, local type alias,
and `Pick<Alias, ...>`; inventory, ordering, uniqueness, role, rationale, and
maximum drift all fail the architecture suite.

Lifecycle synchronization is the final structural alias removed below that
boundary. `common_action.ts` projects a frozen discriminated issue/PR snapshot;
composition binds labels and current-head reads to one immutable repository
identity; the use case returns frozen results and an optional label patch. Only
the entrypoint applies that patch after a successful provider write. The narrow
evidence policy no longer imports `ExecutionInputs`, and a verified PR
conversation comment takes PR-target precedence over its `issue_comment` event
name. Local caught-value taint now follows declarations and assignments, and
adjacent setup/resource summaries no longer expose provider messages. The full
contract and 45-case floor are in
[`execution-boundary-closure-audit.md`](./execution-boundary-closure-audit.md).

### 6.6 State machine

| State | Entered when | User-visible meaning | Allowed next states | Recovery/owner |
|---|---|---|---|---|
| raw | provider/process fails | never visible | mapped | owning adapter |
| mapped | code and safe fields exist | actionable failure | refined/presented | application |
| refined | product impact is known | precise failure | presented | use case |
| presented | result/view emitted | stable action and ID | terminal | presenter |
| unmapped | mapper has no rule | generic safe failure | mapped after code change | maintainer |

Duplicate wrapping of a mapped error preserves its identity and ID. A stale
context is discarded and reprojected at a route boundary; a leaf never refreshes
the aggregate itself.

## 7. User-facing configuration

There is no new user configuration. Error mappings, correlation format,
redaction, context boundaries, deep-copy behavior, the import allowlist, and API
cutover timing are fixed correctness contracts. Existing product settings
remain facts copied into the relevant context after ordinary validation.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Layer/boundary | Owns | Must not own/import |
|---|---|---|
| Domain/pure policy | code metadata, retry defaults, redaction-safe record | provider SDKs, `Execution` |
| Application | error refinement, results, capability contexts/use cases | raw DTOs, process errors in results |
| Adapters/data | provider/status/process mapping | product presentation |
| Infrastructure/composition | correlation creation, auth-bound port wiring | business error decisions |
| Entrypoints/routes | event validation, internal aggregate ownership, projection | leaf behavior |
| Presentation | public error view and exit/check mapping | raw cause, mutation |

### 8.2 Contracts and trust boundaries

- Pure decisions: code metadata, retry narrowing, safe serialization, projection validation.
- Application contracts: semantic `Result`, named capability requests, semantic ports.
- Credentials are bound into adapters by composition and absent from contexts.
- Untrusted values: caught errors, provider payloads, event text, external IDs and URLs.
- Trusted values: validated semantic records and freshly projected capability facts.

### 8.3 Executable architecture constraints

1. ESLint/AST rejects `Result` construction with anything except
   `ApplicationError` expressions or typed arrays.
2. AST rejects caught identifiers passed to results, interpolation, or logging.
3. Import rule rejects `Execution` outside the exact allowlist and rejects
   aliases that structurally expose it to leaf use cases.
4. Dependency/cycle checks continue to enforce domain -> application -> adapter
   direction.
5. API Extractor/TypeScript fixtures assert the sole intended public surface and
   negatively assert every removed broad export/overload.

## 9. UI/UX and content contract

Every failure view follows `impact -> stable error code -> action -> retained
state -> retryability -> correlation ID`. GitHub annotations, Job Summaries,
Action completion, and terminal output use the same semantic view model and do
not interpolate producer exception prose. Exit code is `0` for success/no-op,
`1` for failed/blocked, and `130` only for an explicit local user cancellation.

```markdown
### Deployment could not continue

**Impact:** No repository or release mutation was attempted.
**Error code:** `workflow.stale`
**Action:** Re-run the operation from the launcher issue.
**Retained state:** The existing deployment state and published artifacts were preserved.
**Retryable:** No
**Reference:** `6f173f89-96a3-4fc8-b90e-4f8f48e0e319`
```

Pending views do not show an error. Partial views name successful irreversible
facts before the failure. Completed views contain no correlation ID unless it
is already part of the standard operator evidence. Repository-aware boundaries
resolve the complete code-specific descriptor set in the repository locale:
English and Spanish are bundled, arbitrary valid BCP-47 locales use the bounded
dynamic resolver, and any incomplete or invalid result falls back atomically to
English. Failures before repository configuration is available use English;
the early GitHub Action boundary MAY use a validated bundled locale input.
Labels and recovery prose are localized, while error codes and UUIDs are not.
When a partial operation needs more detail than its broad error code can convey,
it selects one closed recovery descriptor with validated variables. The entire
descriptor is translated with the surrounding catalog, so a retained branch or
issue number is preserved without mixing English prose into another locale.
An explicitly addressed issue or pull-request request that fails is projected
once through the shared reply identity and uses this same semantic view; a
background failure remains Job-Summary/Check-only. Translation failures use the
complete English fallback reply because the requested locale could not be
established safely.

## 10. Failure, recovery, and cleanup

| Failure/partial state | User impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| known retryable provider failure | current step stops | prior durable facts | bounded by owning use case | retry after stated condition | discard raw cause |
| known non-retryable failure | no unsafe retry | prior durable facts | no | correct input/permission | none |
| unmapped failure | safe generic failure | only correlation ID | no | add reviewed mapping | discard raw cause |
| stale context | leaf invocation stops | authoritative aggregate | route may reproject once | retry event if still relevant | discard projection |
| removed API/input used | build or validation fails | none | no | use the final request/result contract | none |

## 11. Security, permissions, and privacy

1. `#cause` is never a logging or telemetry escape hatch.
2. Environment variables and tokens are absent from projection records.
3. Public messages use fixed templates plus validated bounded identifiers; raw
   external Markdown is never interpolated.
4. Correlation IDs are random, non-secret, untrusted-input independent, and not
   authorization tokens.
5. Read/write authority is expressed by the injected semantic port, not by a
   boolean field that a context consumer can weaken.

## 12. Observability and operational UX

Structured records contain only `code`, `kind`, `retryable`, `correlationId`, an
optional closed recovery descriptor with bounded validated variables,
capability, operation phase, and bounded safe counts. Metrics aggregate by code
and capability, never by message. The architecture report records current,
added, and removed aggregate imports; any positive delta fails CI. No raw error
sampling is permitted in production.

## 13. Compatibility, migration, rollout, and rollback

- Compatibility and data migration are not applicable: the product has no
  external consumers, installed users, or persisted executions.
- The merge is an atomic clean cut. Code, types, package exports, tests, docs,
  workflows, and generated artifacts expose only the final contract.
- Intermediate implementation commits MAY be staged on the working branch, but
  no merged commit may contain dual results, deprecated exports, overloads,
  adapters, readers, feature flags, or warnings for removed shapes.
- Inputs using a removed API fail at compile time or boundary validation with no
  runtime translation.
- Rollback means reverting the complete unreleased change. It MUST NOT add a
  compatibility layer, restore raw-error publication, or increase the allowlist.

Implementation evidence as of 2026-09-15: route failures return semantic
`Result` values instead of terminating through route-local `setFailed` calls.
The repository-aware CLI, generic and deployment Job Summaries, and final GitHub
Action conclusion compose the same versioned, code-specific error descriptors
into their complete surface catalog. One final boundary renders the failure and
sets the Action conclusion; producer exception messages are omitted. Early CLI
parse/configuration failures remain deterministic English, while the early
GitHub boundary can select a validated bundled English or Spanish descriptor
set and otherwise falls back atomically to English. Closed recovery variants
preserve operation-specific rollback and retained-state context without allowing
callers to inject arbitrary presentation strings.

## 14. Testing strategy and numeric budget

This SDD owns at least **130 distinct cases**: P0-A 22, P2-A through P2-F
63, and P2-G 45.

| Area | Minimum cases | Required risks |
|---|---:|---|
| P0-A semantic-error contract | 22 | taxonomy, mapping, public API, presentation and sanitization |
| P2-A through P2-F context cuts | 63 | immutable projections, bound authority, outcomes, route parity and exact shrinking ratchets |
| P2-G closure | 45 | lifecycle snapshot/outcome, replay, binding, exact justified allowlist, indirect-alias and derived-error proofs, shared coverage-gate boundaries |
| **Total** | **130** | no double counting |

The taxonomy, retry metadata, serializer, and import-classification policies
require 100% enumerated branch coverage. Changed orchestration modules require
95% lines/statements and 90% branches/functions; repository thresholds remain
90% lines/statements, 88% functions, and 82% branches. Tests use provider fakes,
fixed UUID factories, mutation attempts, API compile fixtures, and AST fixtures;
they never log or snapshot a real secret/raw exception.

P2 uses this non-overlapping 108-case ledger. P2-A through P2-G supply their
implemented evidence.

| P2 evidence | Cases | Automated owner |
|---|---:|---|
| deep-copy/freeze, credential exclusion, partial and completed result application | 4 | `src/actions/__tests__/setup_execution_boundary.test.ts` |
| immutable event/single-action issue resolution | 3 | `src/application/usecases/execution/__tests__/execution_issue_number_policy.test.ts` |
| explicit release/hotfix query and empty-payload outcomes | 3 | `src/application/usecases/execution/__tests__/execution_branch_version_resolver.test.ts` |
| credentials bound behind semantic setup ports | 1 | `src/infrastructure/composition/__tests__/execution_setup_composition_root.test.ts` |
| immutable Bugbot selection/review projections, credential exclusion, copy/freeze, trigger identities, incomplete input | 6 | `src/application/usecases/steps/commit/bugbot/__tests__/bugbot_review_operation_context.test.ts` |
| P2-C Bugbot bound-I/O and mutation cut | 10 | reserved for P2-C |
| P2-D shared comment-analysis cut | 8 | `src/application/usecases/steps/common/__tests__/shared_capability_context_projection.test.ts` |
| P2-E issue/pull-request cut | 8 | `src/application/usecases/__tests__/issue_pull_request_context_projection.test.ts`, `src/infrastructure/composition/__tests__/lifecycle_capability_port_binding.test.ts`, and focused issue/PR workflow suites |
| P2-F push/single-action cut | 20 | `src/application/usecases/__tests__/push_single_action_contexts.test.ts`, `src/infrastructure/composition/__tests__/push_single_action_capability_port_binding.test.ts`, and focused route/workflow suites |
| P2-G lifecycle boundary and final audit | 45 | `src/application/usecases/actions/__tests__/lifecycle_synchronization_context.test.ts`, lifecycle policy/use-case/replay suites, binding/root/common-action suites, `execution_import_ratchet.test.ts`, `raw_error_logging_boundaries.test.ts`, and `coverage_budget_validator.test.ts` |
| **Total** | **108** | no double counting |

The ten P2-C cases are non-overlapping: two context projection and credential
exclusion cases; two bound SCM read/publication/resolution cases; two final
snapshot and partial-write/replay cases; two bound Git autofix/commit cases;
one public API direct-context and removed-credential negative case; and one AST
case proving zero Bugbot leaf imports plus absence of token-bearing leaf
contracts. The public API case also mutates the caller-owned gateway identity
after construction and proves the frozen snapshot remains authoritative.
Existing lifecycle, publication, resolution, and autofix suites are
parity evidence and do not inflate this floor.

`scripts/validate-coverage-budgets.cjs` is the sole specialized coverage-gate
executable and reads `scripts/coverage-budgets.json` once per run. It enforces
at least 95% lines/statements and 90% branches/functions
independently for every executable P2-A setup module and in aggregate for the
P2-D comment-analysis, P2-E issue/PR, P2-F push/single-action, and P2-G closure
paths. Exact pure-policy budgets remain 100%. Every owned module must remain in
the report; missing entries, discovered-count drift, and threshold failures stop
the gate. The broader characterization suites remain parity evidence and do not
inflate this case ledger.

Manual evidence: review one narrow terminal failure, one GitHub annotation/Job
Summary, and the generated final API reference/change notice.

## 15. Documentation and discoverability

Update `docs/development/architecture.mdx`, `docs/dependency-rules.md`,
`docs/security-operations/operations/troubleshooting.mdx`, the package API
reference, and the release change notice. Error-code documentation lists user
meaning and action, not provider diagnostics. Capability docs link to the common
failure contract instead of redefining it.

## 16. Acceptance scenarios

1. Given any caught provider value, only a typed, sanitized semantic record can
   enter an internal result.
2. Given JSON serialization, inspection, logging, and presentation, the raw
   cause, stack, token, argv, prompt, and private path are absent.
3. Given nested wrapping, the original code where already semantic and the same
   correlation ID are preserved.
4. Given positive API fixtures, only readonly semantic errors and request-based
   review compile.
5. Given `review(Execution)`, `Execution`/`Ai` imports, raw errors, or a removed
   shape, negative compile fixtures fail exactly as intended.
6. Given a new leaf import or indirect alias of `Execution`, CI fails.
7. Given a projected context, later mutation of `Execution` cannot change its facts.
8. Given a use case with write authority, the authority comes from an injected
   command port and not a token or mutable flag in the context.
9. Given every final allowlist entry, an architecture review classifies it as an
   entrypoint, route coordinator, or aggregate definition.
10. Given a bound gateway whose caller-owned identity is mutated after service
    construction, reviews continue using the validated frozen identity that
    matches the originally bound SCM capabilities.

## 17. Requirements traceability

| Requirement | Owner | Evidence | Documentation |
|---|---|---|---|
| closed safe errors | code metadata, mapper, semantic `Result` | taxonomy/mapping/redaction tests | troubleshooting/error reference |
| correlation and UI | entrypoint factory, presenter | UUID and view tests | operations |
| clean public API | package boundary | positive/negative TypeScript API fixtures | API reference/change notice |
| narrow contexts | `setup_execution_boundary.ts`, `SetupExecutionContext`, and capability use cases | setup boundary, issue-resolution, branch-resolution, composition, characterization, and per-file coverage gates | architecture |
| P2-C bound Bugbot I/O | route context projectors, bound SCM/Git composition, Bugbot workflows | P2-C projection, binding, freshness, publication, replay, API and AST cases | Bugbot architecture, programmatic API, permissions |
| P2-D shared comment analysis | comment route projectors, shared semantic ports, configuration/publication boundaries | eight-case immutable projection ledger, route parity suites, exact 75-file ratchet, cycle test | architecture, dependency rules, comment automation |
| P2-E issue/PR workflows | issue/PR context projectors, bound lifecycle ports, branch outcome, link compensation, unified description request | projection/binding, issue/PR sequencing, every linkage recovery edge, four description modes, exact 47-file ratchet, zero-leaf AST test | P2-E SDD, architecture, branch management, PR capabilities/troubleshooting |
| P2-F push/single-action capabilities | capability projectors, bound publication/setup/branch/deployment ports, route-owned recommendation/activity outcomes | 66 dedicated projection/binding/dispatch cases, strengthened route parity, exact 13-consumer ratchet, credential-contract AST test | P2-F SDD, architecture, dependency rules |
| shrinking allowlist | AST architecture check | fixture plus final inventory | dependency rules |

## 18. Implementation sequence

1. Add code metadata, correlation factory, private-cause implementation, and
   public serializer with failing security tests.
2. Change `Result` directly and replace the 26 known raw-result sites by
   capability; install the no-growth AST baseline immediately.
3. Replace the public Bugbot API and remove broad exports in the same slice.
4. Replace P0-B/P1 capability inputs through P2-A setup and P2-B Bugbot analysis.
5. Complete P2-C Bugbot bound I/O, P2-D shared comment analysis, P2-E issue/PR,
   and P2-F push/single-action as direct capability cuts.
6. Complete P2-G with the justified exact 13-consumer allowlist, lifecycle
   snapshot/outcome cut, indirect-alias and derived-error proofs, and final
   architecture evidence.

## 19. Definition of Done

- [x] Every internal result contains only `ApplicationError` values.
- [x] Every taxonomy value has mapping, retry, presentation, and documentation evidence.
- [x] No raw cause or secret appears in result, JSON, log, state, CLI, or GitHub fixtures.
- [x] The sole final API passes positive fixtures and every removed API fails negative fixtures.
- [x] All leaf use cases use deeply readonly capability contexts without credentials.
- [x] The final exact 13-consumer `Execution` allowlist passes and cannot grow.
- [x] At least 130 distinct cases and all coverage/architecture gates pass.
- [x] Documentation, API reference, change notice, catalog, and generated
      artifacts agree.
- [x] No readiness-blocking decision, TODO, temporary waiver, or unowned
      legacy or compatibility follow-up remains.

## 20. References and decisions

- Parent program: `architecture-quality-and-scalability-hardening.md`.
- P2-G closure: `execution-boundary-closure-audit.md`.
- As-built baseline: `execution-admission-queue-and-publication.md`.
- Decision: make one greenfield public API cutover; reject compatibility layers,
  deprecation windows, dual shapes, and migration code.
- Decision: raw causes are private and disposable, not telemetry.
- Decision: credentials are adapter-bound dependencies, not context facts.
- Decision: the exact final allowlist replaces a percentage or best-effort goal.


### Stage-accurate postflight and read-only completion: #474 (2026-10-13)

Run `38331274938` admitted/completed Codex, then rejected changed workspace paths.
`agent.policy-rejected` described a pre-execution plan refusal and incorrectly
stated that the agent had not started. Post-execution sensitive-path/count
refusal MUST instead use existing `workflow.failed`, retryable false, with the
closed zero-variable recovery `workspace-changes-rejected`. Its English and
Spanish UI identifies workspace verification, asks the operator to inspect and
correct rejected paths, and states that normal commit/push steps were skipped.
It neither publishes private paths nor infers model/tool success from CLI exit.
Pre-execution plan/dirty-workspace refusal retains its established category.

A deterministic read-only comment query MUST NOT rewrite the hidden issue/PR
configuration. Normal issue/PR events and state-changing commands retain normal
persistence; recommendation single actions retain their specific exception.
Only recognized, argument-valid read-only commands use this boundary; transports
remain explicit and ordinary prose/invalid or state-changing commands cannot be
misclassified by substring matches. No persistence option or new user setting
is introduced.

**Eleven new cases** belong only to this owner: eight transport/command persistence
contracts, two EN/ES stage contracts and one bilingual retained-state recovery
contract. Source read/publication cases
belong only to semantic communication, and the real Git cache case only to
autofix. Full coverage and native replay remain pending.


### Closed-event persistence boundary (2026-10-13)

Closed-issue card retirement has no execution configuration to persist. A regular
`issues` event with trusted native issue state `closed` MUST skip hidden
configuration writes, including label callbacks on an already-closed issue.
Open or missing state retains the existing normal-event persistence behavior;
single-action and argument-valid query rules remain unchanged. Four new distinct
pure cases cover native closure, closed label callbacks, open state and missing
state. They belong only to this owner: the #474 extension is now 15 execution
cases, separate from 56 semantic publication and six autofix cases. Terminal
routing/bot-event tests belong to branch synchronization and are not recounted.

### Stored configuration diagnostics and recovery: #635 (2026-10-21)

**Problem and preserved contract.** Run
[39565969565](https://github.com/vypdev/zstandard/actions/runs/39565969565/job/119108205733)
rejected a PR block without a schema version. Rejection is intentional:
only the current durable schema is supported. The defect was that the reader
logged a semantic configuration error but rethrew its raw cause; the final
boundary consequently presented `workflow.failed` and retryable true. An
unlinked PR without any block remains eligible for its ordinary PR route.

**Journey and architecture.** The description adapter maps read failures to
semantic provider/authorization errors. The configuration reader performs strict
parsing/validation and throws `configuration.invalid` with one closed recovery
descriptor: `stored-configuration-schema-missing`,
`stored-configuration-schema-unsupported`, or `stored-configuration-invalid`.
Only a positive safe issue/PR number and expected version, plus a nonnegative
safe numeric actual version for the unsupported case, cross this boundary.
Malformed JSON, values, fields and incomplete delimiters use the invalid
descriptor without copying body/schema text.

```text
Read issue/PR -> validate stored block -> fail with safe configuration facts
             -> localized annotation + Job Summary -> maintainer correction -> rerun
```

The flow reads first, rejects unsupported state before PR/issue route mutations,
and exposes a manual recovery action. The final Action boundary MUST preserve
code, nonretryability and correlation identity. It uses existing presentation and
summary ports even when execution setup never completed. Summary publication
failure MUST NOT replace the original failed annotation or turn the run into
success. Existing architecture/taint checks enforce the application/model/adapter
boundaries; raw causes remain private.

**Configuration and security.** No setting, schema version change, compatibility
reader, automatic migration/reset, workflow, setup step or extra comment is
introduced. Supported state and absent blocks keep their existing behavior.
The failure MUST leave the issue/PR body and configuration untouched. Missing,
old, future and malformed versions MUST remain failed and nonretryable without
correction. A version number alone never establishes valid managed state.
Provider failures retain their own categories and retryability. Closed variable
validation excludes arbitrary text, URLs, credentials and extra fields.

**GitHub content and recovery.** English and Spanish catalogs cover all three
diagnoses. Other early locales use the established atomic fallback without a
new model call. A fixed recovery URL is inserted by presentation after
localization, so translations cannot supply URLs and remain subject to existing
safe-text validation. Representative missing-schema content:

```text
Impact: Automation stopped for issue/PR #144: the stored configuration has no
schema version; version 3 is required.
Error code: configuration.invalid
Action: A maintainer must review the recovery guide before correcting the block.
Retained state: The issue/PR description and stored configuration were not changed by this read.
Retryable: No
Reference: <the same correlation UUID>
```

The complete action links to
[recovery](/security-operations/operations/troubleshooting#unsupported-stored-configuration)
and requires preservation of the original body before removing only a verified
obsolete unmanaged block. If managed branch, release, hotfix or orchestration
state may exist, the operator MUST stop for maintainer review and verified
supported-state restoration. It MUST NOT advise blindly adding a schema version,
deleting managed state, or skipping a failed check. Repeating unchanged invalid
state remains failed without writes. After verified obsolete-marker removal,
the real unlinked setup route MUST configure without inventing an issue link.

Pending/completed states retain their existing presentation. Partial mutation,
new cancellation/race machinery and navigation registration are not applicable
to this early read failure. Rollout changes only diagnostics; rollback reverts
the diagnostic change while preserving strict validation. Existing in-flight
managed state is never automatically rewritten.

**Verification floor: 15 distinct cases**, owned only by this extension:

| Area | Cases | Acceptance/evidence |
|---|---:|---|
| Payload/routing | 6 | absent block, missing version, old version, future version, malformed JSON, valid current state |
| Propagation/provider | 3 | final annotation/summary preserve code/reference/retry; authorization and transient reads retain their own categories |
| Presentation/security | 4 | English, Spanish/fallback, hostile/oversized text excluded, no blind managed-state removal/version edits |
| Recovery/replay | 2 | unchanged replay fails without writes; deliberate obsolete-marker removal recovers an unlinked PR |

`configuration_recovery.test.ts` owns payload and real setup/replay evidence;
`github_action.test.ts` owns annotation/summary/reference/fallback and summary
failure evidence; issue-content adapter and error/presentation suites own
provider mapping and bounded descriptor tests. Additional malformed-value,
marker, forged-variable and mapping cases do not reduce this floor.
Assertions inspect structured semantics and absence of mutation, not only
snapshots. Existing repository and changed-module coverage thresholds, type
checking, architecture/taint guards, documentation and specification validation
remain required. Inspect a narrow annotation/Job Summary and its recovery link
for readability; native replay of the new diagnostic remains a separate live
verification step until the change is deployed.

**Documentation and delivery.** Update configuration persistence, error reference
and troubleshooting (including a stable recovery heading), plus the execution
catalog evidence and generated catalog. The implementation sequence is closed
facts/reader, final boundary and localization, adapter mapping, deterministic
tests, docs/catalog, then validation. Done requires all acceptance rows to pass,
generated evidence to be current and strict rejection to remain intact.

### Literal configuration marker mentions: release review #660 (2026-10-21)

Finding 4342237487 exposed a false configuration error for an ordinary mention
of one delimiter. The description-format adapter MUST distinguish such prose,
inline/indented quotes and closed, unpaired code examples from actual state.
Actual delimiters begin a line with at most three spaces. A complete legacy
record inside a code fence MUST retain strict parsing, not become absent: this
preserves the previous reader's state ownership and existing recovery guidance.
Multiple complete records, incomplete actual delimiters and potential state
behind an unclosed fence MUST fail closed without provider writes or state loss.
JSON backticks, CRLF records and single-line records beginning a line remain
supported. No payload schema, permission, locale, setting or reset is added.

Both reading and persistence MUST use the same description-format policy in
src/manager/description/configuration_markers.ts. A first write appends state
after literal mentions without altering the human prefix; it closes a dangling
code example with no existing record before appending owned metadata. An update
replaces only the verified owned span. Generic non-configuration content blocks
retain their existing adapter. The existing configuration.invalid diagnosis,
nonretryability and maintainer recovery UI apply to ambiguous state. Rollback
selects the prior reader while preserving description history and state.

The additional floor is **21 distinct cases** in configuration_recovery.test.ts:
nine ordinary mention/unpaired fence variants, six legacy/format/selection
boundaries, three actual malformed/duplicate/ambiguous-state guards and three
write/read preservation journeys. Every rejection asserts no provider write;
write cases preserve the original human text and read the resulting supported
state. Changed format policy targets at least 95% lines and 90% branches, with
the existing global quality gates unchanged. These tests establish this format
boundary rather than provider runtime readiness. Update troubleshooting, catalog
evidence and generated catalog, then pass focused/full tests, type/lint,
documentation/specification checks and rebuilt package gates before release.


### Comment-command validation recovery — #701 (2026-10-26)

`validation.invalid-input` MAY carry one of the 13 closed `comment-command-*`
recovery IDs specified in `comment-automation-and-authorization.md`. Its exact
variables are `{ command }`: the command MUST be an allowed member of the fixed
reason/command relation. Global length and name failures use `help`; review
reasons accept only the four review commands; sync reasons accept only
`sync-branch`. Missing/extra variables or forged pairs are rejected by
`ApplicationError` normalization. No new error code or caller-supplied prose
field is introduced. Parser `message` values remain static and do not echo
unknown option names or operands into API serialization.

The application factory accepts bounded domain diagnostics. The shared
presenter selects reviewed cause/action/retained-state copy and adds fixed
command examples, prefix, option syntax and help destination after localization.
Generic callers without a descriptor keep their existing presentation. The
existing protected-data, architecture and locale catalog checks remain required;
#701's pure/domain, presentation and actual command/replay suites establish the
new cases without duplicating their primary numeric budget here. No storage
migration, timeout, retry or authorization change is required.


### Publication context absence — #740 (2026-10-28)

Missing durable context in `create_release` MUST use nonretryable
`configuration.invalid` with closed, empty-variable recovery
`deployment-publication-context-missing`. It does not prove supersession, so it
MUST NOT use the generic `workflow.stale` explanation. Its reviewed EN/ES and
English fallback guidance identifies `single-action-issue`, restoring verified
context, and the same stored operation ID/version through the supported workflow.
The public model and localized view retain persisted state and completed external
effects, and state only that this attempt did not create a release. Known
identity/version/phase mismatches and the accepted-production-SHA fence keep
their prior semantics. No provider detail or input value is interpolated. The
32-case allocation, entrypoint-to-handler acceptance and architecture boundaries
are owned by [CLI and single-action execution](./cli-and-single-action-execution.md#explicit-action-target-restoration--740-2026-10-28),
not counted again here. Configuration and error-reference documentation are
updated with the same change.

## 21. Closed progress-result validation detail — #774

The progress capability adds the closed `progress-result-contract-invalid`
recovery descriptor governed by section 23 of
[`immutable-progress-content-recovery.md`](./immutable-progress-content-recovery.md).
It exposes only validated phase/reason/known-field and verified R/L identities,
with `none` for unavailable identities. It cannot carry producer prose or raw
model output. A returned-result rejection remains distinct from execution or
transport failure; no primary code/retry rule is broadened and a later optional
Check Run error cannot replace it. Existing correlation, cause privacy, typed
Result and whole-catalog localization rules apply unchanged. Successful model
scope/response JSON and SDD-size remediation remain unchanged. That owning
section allocates the 84 additional cases; this reference does not count them a
second time. There is no new mutable aggregate import, permission or configuration.

## 22. Unclassified early PR recheck failure — #1315 (2026-12-27)

The authorized `/copilot recheck` on #1284 at head `77073639` failed in the
installed Issue Comment workflow before a current-head Review Check appeared.
The run reported `workflow.failed` and retryable `yes`; it did not disclose the
failing stage or prove an underlying provider, host, or configuration cause.
The historical run remains failed. This extension repairs the error contract,
not the unknown cause of that run or the Review requirement for #1284.

```text
Issue Comment recheck -> execution setup -> Review route -> terminal result
                              | failure
                              v
                    classified code or unexpected
                    -> safe annotation and summary -> no new Review
```

Text equivalent: a recheck first loads execution state; a setup failure stops
before Review. Its already classified error is preserved. An unclassified
failure is presented as `unexpected` with the setup stage and correlation ID,
and the attempt creates no Review result. The terminal Action boundary also
uses `unexpected` for a raw unclassified rejection instead of manufacturing a
retryable orchestration classification.


An unclassified setup failure MUST use the closed `execution-setup-unclassified`
recovery descriptor with no variables. The localized annotation and Job Summary MUST

render its reviewed impact, action and retained-state copy; the internal
`ApplicationError.message` is not a presentation field. The descriptor MUST
reject extra keys or provider text. A representative English annotation is:

```text
Impact: Execution setup stopped before the requested action could run. The cause was not classified.
Error code: unexpected

Action: Inspect this run and its correlation ID to identify the failed setup operation. Correct the cause before rerunning the affected workflow.

Retryable: No
Reference: <correlation ID>
```

The Job Summary presents the same reviewed meaning in Markdown. Both surfaces
use Spanish copy for a Spanish repository locale and English fallback for an
unsupported locale; neither copies an exception or model response.

Section 23 narrows this unclassified recovery to truly unknown causes and makes
its action text applicable to all installed events.


| State | Visible result | Recovery and retained evidence |
| --- | --- | --- |
| Pending | The installed workflow runs; no new Review is yet established. | Wait for terminal status. |
| Classified setup failure | The existing safe semantic code and action are shown. | Follow that code; the failed run remains evidence. |
| Unclassified setup failure | `unexpected`, setup stage, nonretryable, correlation ID in annotation and Job Summary. | Investigate before retrying; no Review or Approval is implied. |
| Summary publication failure | The original failed annotation remains terminal. | Investigate the summary separately; do not mark the recheck successful. |
| Successful recheck | A current-head Review and its normal terminal evidence determine next steps. | Apply the configured guarded gate and approval policy. |

The entrypoint owns the safe final boundary; `mainRun` owns the setup stage.
Typed application errors pass through without changing code, retryability or
correlation. Raw causes stay in the private in-memory cause field. Neither
layer imports provider diagnostics into product text, writes an approval, or
changes the Review/Approval policy. There is no new setting, permission,
schema, persistence, retry loop, migration or background job; this applies to
all installed Action entry events and preserves in-flight state.

The known predecessor-queue failure retains its safe `workflow.failed` code,
retryability and sequential-execution fence as a typed application error. It
must not be reclassified as `unexpected` by the final Action boundary.

The additional budget is **ten distinct cases**: two setup cases (unknown
failure and typed preservation), one unclassified entry annotation and summary,
one summary-write failure, two localized/fallback entry presentations, and one
known queue-failure preservation case, plus two EN/ES rendered setup-stage
cases and one forbidden-descriptor-variable case. The whole-catalog recovery
fixture must include this new closed ID and remains an additional validation.
The existing global coverage and architecture guards remain mandatory. A
workflow smoke check must confirm the installed `issue_comment` entry still
fails closed before Review when setup fails; no live private input is needed.
Update the operator error reference with a PR recheck recovery example and
retain the original run link. Acceptance requires a reviewer to find the stage
in the rendered annotation and Job Summary, plus the code, retry rule,
correlation and absent Review from the failed run without reading raw logs or
model output. A later successful run must be recorded
separately and cannot erase the failed attempt.


## 23. Known pending-link setup conflict and event-neutral recovery — #1329 (2026-12-28)

The hotfix PR #1328 received a Review finding: `mainRun` wrapped a known
`PendingPullRequestLinkError` from execution setup as `unexpected` with the
unclassified recovery descriptor. The setup workflow can raise this error when
the pending PR link parent disagrees with the admitted managed parent or when
the pending marker is invalid. The same Review observed that the unclassified
recovery action describes a PR recheck even though setup runs for issue events
as well. The original failed Review remains recorded; the reviewed code path,
not an unseen runtime incident, is the evidence for this change.

```text
Installed event -> setup -> known pending-link conflict -> configuration.invalid
                         -> unknown cause -> unexpected
                         -> existing ApplicationError -> preserved
                  -> localized annotation + Job Summary -> operator action
```

Text equivalent: every installed event reaches setup. A closed pending-link
failure maps to a nonretryable configuration error with a specific recovery
action. Unknown causes retain the unclassified path. Already classified errors
keep their code and correlation. A failed setup stops before the requested
action and publishes only safe, localized presentation.

| State | Visible result | Operator action | Retained evidence |
| --- | --- | --- | --- |
| Pending | Workflow running; no action result yet. | Wait for terminal result. | Existing issue/PR state. |
| Known link conflict | `configuration.invalid`, nonretryable, correlation ID. | Verify pending link and admitted managed parent; restore one consistent state, then rerun the affected workflow. | Conflict is not overwritten; no new Review or Approval. |
| Unknown setup failure | `unexpected`, nonretryable, correlation ID. | Inspect the failed run, correct the cause, then rerun the affected workflow. | No new action result, Review or Approval. |
| Existing typed error | Original semantic code and recovery. | Follow that code. | Original correlation and retry decision. |
| Completed action | Normal route result and checks. | Apply existing gate. | Prior failed attempts remain visible. |

Representative English annotation for a pending-link conflict:

```text
Impact: Execution setup stopped because the pending PR link is invalid or conflicts with the admitted issue or branch state.
Error code: configuration.invalid
Action: Inspect the pending PR link and the admitted managed branch and parent. Restore one verified, consistent link before rerunning the affected workflow.
Retryable: No
Reference: <correlation ID>
```

The Job Summary presents the same reviewed meaning. Spanish uses reviewed
Spanish copy; an unsupported locale falls back to English. No action text may
claim that a recheck occurred for an issue event. The current failed run is
always evidence, never success or implicit approval.

The Action entrypoint MUST include the classified pending-link recovery among
its early Job Summary cases. A nonretryable `configuration.invalid` annotation
alone is insufficient: both surfaces MUST show the same localized recovery and
correlation. A failed Summary write MUST retain the original failure.

The domain owns the closed pending-link reasons and immutable marker rules. An
application classifier maps that domain error to `configuration.invalid` and a
variable-free `execution-setup-pending-link-invalid` recovery ID. The Action
entrypoint calls the classifier; the catalog owns EN/ES presentation. Provider
adapters, credentials, raw exception messages and model output cannot enter
the recovery variables. The existing error model validates the empty variable
set. No new port, provider request, setting, permission, schema, persisted
state, retry loop or migration is introduced. Existing runs need no state
conversion and keep their recorded result. The architecture and whole-catalog
tests enforce the dependency and presentation boundaries.

The incremental budget is **twelve distinct cases**: five closed pending-link
reasons at the Action setup boundary, one real admitted-parent conflict in the
setup workflow, and four EN/ES rendered cases covering known and unknown setup
errors, plus two EN/ES Action-entry cases asserting the classified failure in
both the annotation and Job Summary. Existing tests additionally cover typed-error
preservation, unknown-cause privacy, recovery-variable rejection, full catalog
localization and Action-entry publication. The repository-wide coverage,
typecheck, lint, build and specification validators remain required. The
operator error reference MUST explain how to verify conflicting state and
state that issue events do not produce a PR Review. No setup failure may
authorize approval or overwrite a link. Acceptance requires a reviewer to
observe the correct semantic code, retry decision, localized recovery,
correlation, retained state, and absence of a new Review on failure; a later
green run is separate evidence.
