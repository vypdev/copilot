# Configurable release orchestration traceability

This matrix accompanies
[`configurable-release-orchestration.md`](./configurable-release-orchestration.md).
Paths are repository-relative. Automated checks are deterministic and do not
call live providers. AC-40 and the human portion of AC-46 remain evidence gates
for the implementation pull request because source code cannot establish visual
readability in GitHub's desktop/mobile and light/dark renderers.

Implementation landed in `df972490`. The 2026-09-10 documentation follow-up
reconciles the public lifecycle, setup, npm OIDC, configuration, recovery, and
single-action contracts and adds executable parity checks.
The specification remains in live-validation state until AC-40 and the human
portion of AC-46 have reviewed screenshots and the ten-second comprehension
result from a real end-to-end operation.

A 2026-09-11 architecture audit identified a separate concurrency conformance
gap: the current state test simulates a changed phase but does not admit two
simultaneous invocations, and not every mutation workflow shares one
operation-scoped concurrency group.
[`deployment-concurrency-and-state-fencing.md`](./deployment-concurrency-and-state-fencing.md)
owns the exact P0-B implementation contract, while
[`architecture-quality-and-scalability-hardening.md`](./architecture-quality-and-scalability-hardening.md)
owns cross-priority sequencing. Rows below distinguish replay evidence already
present from the pending exclusive-admission proof.

The 2026-09-12 P0-B implementation replaces all three mutation admissions with
the exact repository-ID/launcher-issue group, removes the release/hotfix polling
gate, introduces sole version-1 monotonic state and explicit save outcomes, and
adds deterministic simultaneous-writer evidence. Publication now requires exact
tag and GitHub Release receipts, and local composition has no deployment or
publication command adapters. Controlled live queue evidence remains a human
gate and is not inferred from deterministic tests.

## Test-budget ledger

The feature floor is allocated without double-counting cases:

| Area | Required | Assigned evidence |
|---|---:|---|
| Domain/configuration/planning | 18 | First 18 distinct rows in `deployment_configuration.test.ts`; additional planning cases are surplus. |
| State/idempotent orchestration | 18 | First 18 cases in `deployment_orchestration_use_case.test.ts`; domain transition cases are surplus. |
| GitHub/repository adapters | 12 | First 12 cases in `github_deployment_adapters.test.ts`; state, release, and tag adapter cases are surplus. |
| Workflow/setup contracts | 8 | Validation-first DAG, shared issue mutex, continuation resolver, operation identity, OIDC, PAT, npm receipt, and failure-projection cases in `validate_workflow_contract.test.ts`. |
| UI/localization/sanitization | 10 | First 10 cases in `deployment_presentation_policy.test.ts`; lifecycle and Job Summary cases are surplus. |
| Integration/replay/security | 6 | Stale-state simulation, forged marker, cross-repository event, duplicate event, cancellation recovery, and cleanup replay cases in `deployment_orchestration_use_case.test.ts`; simultaneous exclusive admission remains a P0-B delta. |
| **Total assigned** | **72** | The implementation adds substantially more cases than the non-overlapping floor. |

Repository-wide coverage thresholds remain in `jest.config.js`; architecture,
workflow, documentation, type, lint, package, build, and Graphify checks are
separate gates.

The 2026-10-16 ready-PR correction has a separate 29-case ledger in SDD section
18: 24 adapter cases in `github_deployment_adapters.test.ts`, four orchestration
cases in `deployment_orchestration_use_case.test.ts`, and one bound-port contract
in `push_single_action_capability_port_binding.test.ts`. It covers authoritative
GraphQL readiness, pending advisory checks, both managed phases, fail-closed
reads/head changes, and the expected-SHA merge mutation. AC-6 maps to this
additional evidence. Live unattended completion requires both automatic merge
receipts and a completed launcher; deterministic fixtures do not establish it.

## Acceptance criteria

| AC | Implementation | Automated evidence | User/operator documentation | Status |
|---:|---|---|---|---|
| 1 | `prepare_release_branch.ts`, schema-v3 origin fields | linked-branch, plan, orchestration tests | `/issues/deployment-orchestration` | Automated |
| 2 | Immutable `sourceSha`; promotion verifies the exact prepared head | plan and orchestration stale-head tests | `/issues/deployment-orchestration` | Automated |
| 3 | Release preparation jobs commit version/build output before promotion | workflow contract and release repository tests | `/issues/type/release` | Automated |
| 4 | Prepare/publish workflow modes and guarded publication actions | workflow and continuation-guard tests | `/issues/deployment-orchestration` | Automated |
| 5 | `createOrVerifyTagAtSha(productionSha)` | tag repository and orchestration tests | `/development/release-process` | Automated |
| 6 | Event-driven PR completion with no check polling | workflow and use-case tests | `/issues/deployment-orchestration` | Automated |
| 7 | Deterministic sync branch created from target SHA | plan, adapter, and use-case strict-target tests | `/issues/deployment-orchestration` | Automated |
| 8 | `selectBackmergeMode` and server-side sync merge | plan and orchestration tests | `/issues/deployment-orchestration` | Automated |
| 9 | Direct mode for compatible targets | plan tests | `/issues/deployment-orchestration` | Automated |
| 10 | Managed merged-PR wake-up and publication dispatch | orchestration and workflow tests | `/issues/deployment-orchestration` | Automated |
| 11 | Closed-unmerged promotion blocks before publication | orchestration tests | recovery decision tree | Automated |
| 12 | Closed-unmerged reconciliation blocks; cleanup is deferred | orchestration replay tests | recovery decision tree | Automated |
| 13 | Phase-aware duplicate event no-ops | replay is automated; deterministic simultaneous admission and shared workflow serialization are pending under P0-B | recovery decision tree | **Hardening pending** |
| 14 | Retryable publication block and immutable tag reuse | continuation-guard, tag, and workflow tests | recovery decision tree | Automated |
| 15 | Registry detection skips an exact visible version and verifies its `gitHead` against production | parsed workflow contract tests | `/development/release-process` | Automated |
| 16 | Conflicting immutable tag throws and is never moved | tag repository tests | recovery decision tree | Automated |
| 17 | GitHub Release create-or-reuse on `422` | release repository tests | `/issues/deployment-orchestration` | Automated |
| 18 | Pure label projection is idempotent | lifecycle policy and orchestration tests | `/issues/deployment-orchestration` | Automated |
| 19 | Operation snapshots branch roles and strategies | plan/state tests | configuration reference | Automated |
| 20 | `reconciliationSource` selects frozen source head | plan tests | configuration reference | Automated |
| 21 | `reconciliationSource` selects accepted production SHA | plan tests | configuration reference | Automated |
| 22 | Hotfix target-selection policy: prefer/development/both | plan and orchestration tests | hotfix lifecycle | Automated |
| 23 | Multiple active releases block `prefer-release` | plan and orchestration tests | hotfix lifecycle | Automated |
| 24 | Manual strategy creates no target and keeps issue open | configuration, plan, and orchestration tests | configuration reference | Automated |
| 25 | Cleanup/issue-completion enums and retryable cleanup | configuration, lifecycle, and replay tests | configuration reference | Automated |
| 26 | Dedicated PAT-backed completion workflow bypasses generic bot gate only for marked PRs | workflow contract tests | repository setup | Automated |
| 27 | Operation/version guard, marker, repository, branches, and SHA verification | guard, marker, adapter, and use-case security tests | trust/recovery sections | Automated |
| 28 | Boundary and setup validation for enums/invalid combinations | configuration and setup-policy tests | configuration reference | Automated |
| 29 | `environment: npm`; job-local `id-token: write`; no npm token | workflow contract tests | npm trusted publishing section | Automated |
| 30 | Provider-neutral app/domain; Octokit DTOs remain infrastructure-only | architecture boundary tests | `/development/architecture` | Automated |
| 31 | Stable operation-scoped dashboard find/update and duplicate detection | presentation repository, renderer, and replay tests | What maintainers see | Automated |
| 32 | Guided/compact/quiet policies retain actionable states | presentation tests | What maintainers see | Automated |
| 33 | Fixed-label Mermaid plus textual fallback; untrusted values excluded | presentation tests | What maintainers see | Automated |
| 34 | Typed `en-US`/`es-ES` catalog and safe fallback | presentation tests | What maintainers see | Automated |
| 35 | Deterministic ordered promotion/reconciliation PR renderers | presentation tests | release/hotfix lifecycle | Automated |
| 36 | Blocked fact table and already-public reconciliation notice | presentation tests | recovery decision tree | Automated |
| 37 | Descriptive issue, PR, compare, commit, branch, tag, release, npm, major-tag, and run links | presentation link tests | What maintainers see | Automated |
| 38 | Publication verification replaces `deploy` with `deployed`; lifecycle continues as reviewing | lifecycle and orchestration tests | What maintainers see | Automated |
| 39 | One dashboard; stable milestone markers; maximum four named milestones in policy | presentation repository and orchestration tests | What maintainers see | Automated |
| 40 | GitHub desktop/mobile, light/dark, Mermaid/fallback review | Renderer tests provide deterministic fixtures; real GitHub screenshots belong in the implementation PR | UX acceptance section of SDD | **Manual PR gate** |
| 41 | Persisted messages and rendered values sanitize mentions, commands, HTML/markers, headings, and Mermaid inputs | domain and presentation security tests | trust section | Automated |
| 42 | Dedicated Job Summary distinguishes external wait from workflow failure | presentation and Action completion tests | What maintainers see | Automated |
| 43 | Route/anchors registered; Action inputs and every single-action value verified; workflow catalog/examples parsed; embedded issue templates synchronized; high-risk defaults and prerequisites asserted | documentation and workflow validators | all linked pages | Automated |
| 44 | Narrow context, provider-neutral ports, mutation-free presentation, acyclic graph | provider/cycle boundaries are automated; deployment handler context closure is pending under P0-B/P2 | `/development/architecture` | **Hardening pending** |
| 45 | Non-overlapping 72-case ledger plus repository coverage gate | this ledger and Jest coverage | `/development/testing` | Automated |
| 46 | Ten-second comprehension: kind, phase, publication, transition, and action | semantic renderer assertions; final comprehension judgment belongs in PR review | What maintainers see | **Automated semantics + manual PR gate** |

## Implementation surfaces

- Domain: `src/domain/deployment_configuration.ts`,
  `src/domain/deployment_operation.ts`, and `src/domain/managed_pull_request.ts`.
- Application: deployment planning, continuation guard, lifecycle, presentation,
  orchestration use case, and semantic ports under `src/application/`.
- Adapters: `src/data/repository/deployment/`, release/tag repositories, and
  `src/infrastructure/github/octokit_deployment_adapter.ts`.
- Entrypoints: `action.yml`, execution builders, single-action routing, active
  workflows, and setup workflow templates.
- UX: the issue control center, managed PR bodies, bounded milestone comments,
  and the deployment-specific Job Summary.

## Post-publication recovery (#520)

| Requirement | Implementation | Evidence | Documentation |
|---|---|---|---|
| Reuse recorded pending PR; verify frozen identity; resume merged cleanup | `reconciliation_handler.ts` | orchestration replay/identity/sync tests | Recovery by visible phase |
| Recheck operation/version and current publication receipts before effects | `confirm_publication_handler.ts` | stale continuation and receipt tests | Recovery by visible phase |
| Preserve readiness-based merge policy and safe PR-specific setup failure | orchestration runtime | safe diagnostic and existing adapter tests | Release process |
| Serialized resume excludes every publication job | active/setup release and hotfix workflows | workflow structure, VM proof, input validation tests | Recovery command |
| Existing 3.5.2 completes without republish/manual PR merge | durable operation and PR audit | live recovery run and completed issue recorded in implementation PR | Release process |

## Initial merge setup recovery (#525)

| Requirement | Implementation | Evidence | Documentation |
|---|---|---|---|
| One reinspection on known readiness rejection, then fresh policy | `deployment_merge_effects.ts` | service race, queue, explicit-mode and bounded-retry tests | Deployment orchestration |
| Frozen PR identity before alternate effects | merge effects service | ten identity variants, closed/merged/read-failure cases | Deployment orchestration |
| Safe attempted action and error classification | `github_deployment_merge_error.ts`, runtime | provider mapping/sanitization and coordinator permission case | Release process |
| Pin native enablement and validate effect acknowledgement | managed PR adapter and bound port | adapter and composition contracts | Release process |
| Resume 3.5.3 without repeating publication | existing serialized resume workflow | live completed state, #524 Action merge, unchanged npm/tag receipts recorded in PR | Recovery by visible phase |

The minimum 60-case ledger in section 11 is covered by 39 provider mapping rows,
30 merge-effects service cases, two coordinator integration cases, and native
acknowledgement/REST receipt/binding contracts. Cases count once. Live recovery
is distinct from a future fresh unattended-release acceptance test.

## Unpublished candidate replacement ledger — #732

The companion SDD allocates 112 distinct risk cases: 24 domain/schema, 28
application/state/replay, 16 native provider, 20 workflows/setup/inputs, 12
presentation/security/locales and 12 compatibility/integration. Parameter rows
are distinct only when they exercise independent guards; they are not added a
second time through integration totals. Sources are the dedicated
`deployment_candidate_replacement.test.ts`, `.integration.test.ts`,
`github_candidate_replacement_repository.test.ts`,
`native_candidate_preparation.test.ts`, `deployment_replacement_workflows.test.ts`,
`deployment_candidate_preflight_workflow.test.ts`, action entry/declared-input/
bootstrap tests, composition binding tests and existing state-fence/schema tests.
Actual local/global and exact-head remote results belong in the implementation
PR; a source-level ledger does not establish live consumer readiness.

Review hardening additionally assigns actual-script/YAML cases to trusted runtime
selection and disabled-by-default consumer replacement. Native adapter cases
exercise source/base drift after inventory without duplicating whole inspections.
Current-head PR evidence supersedes earlier local baseline counts; no unsafe ACL
or verification exception is introduced to make platform CI green.

## Native launcher completion boundary (#792)

| Requirement | Implementation / evidence |
|---|---|
| Prevent linked-branch promotion auto-close before handler | `github_deployment_issue_completion.ts`; stateful `deployment_issue_completion.integration.test.ts` uses actual linked-branch and managed-PR adapters |
| Exact owned native unlink and verified absence | 200-reference bounded adapter tests, exact PR/issue/repository/head/operation checks; existing expected-head native merge/queue pins |
| Pending state cannot produce generic completion | `deployment_issue_completion.ts`, native issue facts adapter, issue completion policy, generic close/metadata/card tests |
| Complete functional plan before close callback | reconciliation handler persists completed after cleanup and before issue closure; strict finalization ordering test |
| Retry issue projection without repeating irreversible effects | trusted publication handler, completion failure/replay cases, en-US/es-ES and actual Action Job Summary tests |

These are deterministic regression and source/API-schema evidence, not a claim
of a live consumer release, package upload, tag, automatic promotion or visual
GitHub acceptance. Preserve the existing live-evidence gates above.

## Published sync conflict and merged-head recovery (#1279)

| Requirement | Implementation | Evidence | Documentation |
|---|---|---|---|
| Classify sync merge conflict and provider unavailability without response text | Git deployment adapter | HTTP 409/503 adapter tests | Deployment recovery guide |
| Keep publication receipt and specific retryable blocked cause | reconciliation handler and durable state boundary | application conflict/replay test | Deployment recovery guide |
| Accept a merged sync PR with a descendant final head only after identity and ancestry proof | reconciliation handler and Git reachability port | merged-descendant and three negative ancestry cases; existing identity/reachability tests | Deployment recovery guide |
| Apply final-head proof when a merged direct PR is first discovered during planning | reconciliation handler | discovered-descendant positive and missing-source negative; retained open-head, event and resume controls | Deployment recovery guide |
| Keep a provider read failure during ancestry verification retryable and private-safe | reconciliation handler and durable state boundary | unavailable-provider ancestry application case | Deployment recovery guide |
| Apply the same reviewed-head proof on merged PR events before cleanup | reconciliation handler and event continuation | two event-path cases in `deployment_orchestration_use_case.test.ts` | Deployment recovery guide |
| Keep final target ancestry read failures retryable on event and resume paths | reconciliation handler and target reachability port | four action/source combinations in `deployment_orchestration_use_case.test.ts` | Deployment recovery guide |
| Resume the already published 3.19.0 operation without publication jobs | existing `resume` workflow and issue mutex | reviewed-ref live recovery, unchanged tag/package/Release, completed durable issue | Deployment recovery guide |

The owning SDD requires **18 distinct controls**: twelve adapter and
application cases for conflict, descendant ancestry, cleanup and replay; two
merged-PR event cases; and four target-read cases. The earlier nine-case note
omitted the event and target-read matrix and understated the required budget.
These deterministic controls supplement existing identity and receipt guards.
The original sync failure remains unattributed to an exact provider HTTP status;
the failed workflow and later skipped close event remain separate evidence.

## Issue-side hotfix dispatch contract (#1327)

| Requirement | Implementation | Evidence | Documentation |
|---|---|---|---|
| Release and hotfix IDs are decimal strings at `workflow_dispatch` | `branch_workflow_ports.ts`, `deploy_added_workflow.ts`, `workflow_dispatch_repository.ts` | release/hotfix use-case cases, provider request case, TypeScript typecheck | Hotfix guide |
| Failure categories distinguish denied, absent-or-hidden, contract-invalid, limited, transient and unclassified requests | `workflow_dispatch_failure.ts` and existing semantic error model | HTTP/transport table cases and issue-result case | Error reference |
| A lost response cannot be mistaken for no run or complete publication | issue-side result wording and retained-state recovery | ambiguous failure case; workflow run inspection before an authorized retry | Hotfix guide |
| Provider bodies and credentials remain private | private cause in `ApplicationError`, safe status-only result | nested body/header sanitization case, public JSON assertion | Error reference |
| A 404 may indicate a missing workflow or restricted credential visibility | `provider.not-found` recovery content names both possibilities | HTTP 404 recovery case | Error reference |
| Dispatch and project board effects retain their true order and separate outcomes | request workflow before moving the issue on the project board; separate board failure result | ordered execution, dispatch rejection and board failure cases | Hotfix guide |

The two #1325 issue Action attempts remain failed historical evidence. The
number-valued hotfix input is a static defect; without the missing HTTP status,
it is not established as the sole cause of those attempts. A later successful
manual or corrected dispatch is new evidence, not a rewrite of their results.

## Merged direct reconciliation head proof (#1364)

| Requirement | Implementation | Evidence | Documentation |
|---|---|---|---|
| Prove the final reviewed direct PR head contains the stored release source and is included in its merge commit before completing a target | `ReconciliationHandler` and the existing Git reachability port | two missing-proof cases, one passing descendant case and one durable-resume case | Deployment orchestration recovery guide |
| Preserve publication and a specific retryable provider failure when ancestry cannot be read | existing blocked-state and private-cause boundary | direct ancestry provider-error case and existing sync controls | Deployment orchestration recovery guide |

These deterministic checks close the direct-mode gap without reclassifying the
failed 3.20.0 promotion Review. No live release or merge is claimed by them.

## Discovered merged sync proof and no-content merge recovery (#1420)

| Requirement | Implementation | Evidence | Documentation |
|---|---|---|---|
| Record a discovered merged sync PR only after its reviewed head is contained in the named sync branch | Reconciliation handler and Git reachability port | discovered-merge success, missing-containment and unavailable-branch application cases | Deployment orchestration recovery guide |
| Resolve a no-content sync merge only after exact-head source ancestry and stable ref readback | Git deployment adapter | HTTP 204 stable-ancestry case | Deployment orchestration recovery guide |
| Preserve retryable failure when no-content ancestry is missing or the ref moves | Git deployment adapter and existing semantic error boundary | HTTP 204 missing-ancestry and ref-drift cases | Deployment orchestration recovery guide |

These six deterministic controls supplement the existing merged-head,
publication-once and provider-failure matrix. They do not turn the ninth
candidate's failed Review into a passing result.
