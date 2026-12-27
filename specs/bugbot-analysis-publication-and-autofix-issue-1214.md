# Isolated Bugbot shadow verification pilot

- Status: Draft
- Date: 2026-12-17
- Catalog capability ID: bugbot-analysis-and-autofix
- Last verified: not applicable; this is a prospective change
- Owners: Bugbot maintainers
- Scope: one manually selected, same-repository PR at exact revisions
- Related issue: https://github.com/vypdev/copilot/issues/1214
- Required review gates: product UX, architecture, tests and coverage, workflow permissions, security and operations
- Open decisions blocking readiness: none for drafting; live provider behavior is an acceptance gate

## 1. Executive summary

An authorized maintainer can run a one-PR shadow experiment from trusted default-branch code while the shared Bugbot mode stays disabled. The run first obtains source-bound candidates from detector A, then asks verifier B to assess each complete candidate. The Job Summary distinguishes confirmation, refutation, uncertainty, technical failure, no candidates, staleness and cancellation. The experiment cannot publish findings, checks, reviews, comments, approvals, receipts or artifacts to the evaluated PR.

Operator flow: choose an open same-repository PR and exact head/base -> validate actor, ref and source identity -> run A -> if candidates exist run B with complete evidence -> recheck revisions -> show a bounded summary. This is a wiring pilot. It does not qualify the detector, change the frozen historical #975 result or enable enforced verification.

## 2. Problem, current behavior, and evidence

The documented shadow test needs an isolated route, but the installed PR workflow reads shared variables. The current repository-wide verification mode is disabled. Switching that variable would affect unrelated concurrent PRs, and the trusted enforced producer has no manual one-PR input. This issue supplies the missing operator path without changing those routes.

Verified evidence is the issue reproduction, the normal pull-request workflow, the trusted producer workflow, the existing shadow verification ports and the repository configuration documentation at the selected source. The historical #975 review did not qualify the profile; that negative outcome remains unchanged. The public canary does not measure detection quality. The prospective specification does not reconstruct an as-built baseline, so retrospective classification is not applicable.

External behavior: GitHub requires repository write access for manual workflow dispatch, and the workflow file must exist on the default branch. The runtime independently checks the actor's effective repository permission and the exact trusted ref. Source: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow and https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| Maintainer | Inspect an isolated A/B verdict for one PR | Manual workflow dispatch | Workflow run and bounded Job Summary |
| PR author | Keep normal review unchanged | Existing PR | No pilot-origin PR mutation |
| Reviewer/operator | Decide whether pilot wiring works | Run link and selected PR | Final-SHA CI/Review and summary |

Detector A proposes findings. Verifier B may confirm, refute or remain inconclusive about a source-bound A candidate. A no-candidate result means B was not invoked. A technical or incomplete result cannot be presented as a clean verification. The workflow source SHA, requested PR head SHA, base SHA and base ref are distinct facts.

## 4. Goals, non-goals, and fixed invariants

The five requirements below are the issue's canonical new contract. This companion retains all owner requirements and existing case identities without redefining them.

| Requirement | Behavior |
|---|---|
| SDD-I1214-G01 | MUST: Manual trusted dispatch binds one current same-repository PR and exact head/base; non-default refs, foreign/closed targets, and stale revisions fail before a clean result. |
| SDD-I1214-G02 | MUST: The pilot fixes shadow, dry-run, and telemetry-off internally, uses read-only GitHub permissions, and leaves shared variables and the enforced producer unchanged. |
| SDD-I1214-G03 | MUST: Cancellation or a moved source fails as stale or canceled with no PR mutations; retry is a new bounded manual run. |
| SDD-I1214-G04 | MUST: A/B evidence distinguishes confirmed, refuted, inconclusive, technical failure, and no-A-candidate; zero candidates never claims B was exercised. |
| SDD-I1214-G05 | MUST: Only an escaped, bounded Job Summary identifies mode, PR/SHA, A/B identities, outcome counts, next action, and run link; no model response, source excerpt, PR check, review, comment, approval, artifact, or enforced receipt is produced. |

Goals: make one manual run reproducible, prove A and B identities and evidence, distinguish every material outcome, and show a useful next action in a bounded summary. Non-goals: detection quality qualification, latency optimization, private historical replay, automatic approval, enforced rollout, and PR mutation.

Safety invariants are trusted default-branch workflow source, effective maintainer permission, public same-repository open canary PR selected by `BUGBOT_SHADOW_PILOT_CANARY_PR`, exact head/base binding, Codex/OpenAI A and B, eight-candidate maximum, read-only token, no PAT, no protected environment, internally fixed shadow/dry-run/telemetry-off behavior, no automatic retry and no pilot-origin PR writes. The canary number is an installation gate, not a workflow-dispatch override. Missing evidence cannot imply a clean result.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | Operator effect |
|---|---|---|---|
| Start | Shared mode controls every PR | Authorized manual dispatch selects one PR and exact revisions | No repository-wide mode change |
| Admit | No isolated pilot | Validate actor, trusted ref, PR and source | Invalid inputs stop before model use |
| Investigate | Normal PR review only | A generates source-bound candidates; B studies at most eight complete candidates | Distinct A/B identity and evidence |
| Finish | No isolated result | Recheck PR revisions and render bounded Job Summary | Stale and incomplete are explicit |

~~~mermaid
flowchart LR
    M[Maintainer dispatch] --> I[Admission]
    I --> A[Detector A]
    A --> B[Verifier B if candidates]
    B --> F[Revision recheck]
    F --> S[Job Summary]
~~~

Text equivalent: manual dispatch reaches admission, A analysis, conditional B verification, source recheck and a Job Summary. Any rejected or stale transition stops before a clean outcome.

## 6. Functional behavior and state model

The dispatch supplies one PR number, exact head SHA, base SHA and base ref. Admission checks repository, workflow/ref identity, actor permission, open same-repository PR and exact revisions before provider use. A's effective provider/backend/model/effort and B's effective provider/backend/model/effort are frozen for this run with the trusted workflow source SHA.

Every candidate accepted for B must carry A provenance and complete source-bound evidence. At most eight candidates are evaluated. More candidates produce an overflow/incomplete outcome; partial verification cannot become a clean overall result. Zero A candidates produces no-candidates with B explicitly not invoked. For a candidate, B produces confirmed, refuted or inconclusive with candidate identity, or a technical/evidence failure. A transport or schema failure remains technical. No result is published to the evaluated PR.

| State | Entered when | User-visible meaning | Next action |
|---|---|---|---|
| Pending | Dispatch accepted, no provider work completed | Admission or analysis is running | Wait on this run |
| No candidates | A returned zero attributable candidates | B was not invoked | Consider another public canary or detector configuration |
| Complete | At least one candidate had attributable B verdict and no incomplete remainder | Inspect per-outcome counts | Review the public canary evidence |
| Incomplete | B inconclusive, evidence missing, candidate overflow or mixed partial results | No clean verdict | Resolve evidence or use a new bounded run |
| Technical failure | Model/provider/configuration contract failed | Result does not mean zero findings | Correct named prerequisite, then dispatch again |
| Stale | Head/base/ref changed before or after analysis | Result does not describe current PR | Dispatch with current exact revisions |
| Canceled | Operator or workflow cancellation stopped work | No later PR mutation | Dispatch again only if needed |

Duplicate dispatches are independent, bounded runs. A cancellation stops subsequent provider work where cancellation is observable and never leaves a pilot PR write. A completed run does not mutate prior runs.

## 7. User-facing configuration

| Input | Type | Recommended default | Allowed values/range | Scope/persistence |
|---|---|---|---|---|
| PR number | Positive integer | No implicit PR | Must equal `BUGBOT_SHADOW_PILOT_CANARY_PR` in a public repository | One dispatch snapshot |
| `BUGBOT_SHADOW_PILOT_CANARY_PR` | Repository Variable | Unset (pilot blocked) | Exact public synthetic PR number | Maintainer-owned installation gate |
| Head SHA, base SHA, base ref | Exact Git identifiers | No implicit revision | Live same-repository PR values | Capture and recheck before/after analysis |
| A identity | Provider/backend/model/effort tuple | Effective normal reviewer route | Existing supported reviewer configuration | Frozen per run |
| B identity | Provider/backend/model/effort tuple | Effective verifier route, including documented fallback | Existing supported verifier configuration | Frozen per run |

Recommended example: a maintainer sets the canary PR Variable, selects that PR's exact head/base and uses the configured Codex/OpenAI A/B identities; shared verification remains disabled. Meaningful alternative: a later project configures a different allowed OpenAI model for B under the same Codex credential boundary, still frozen per run and subject to the same evidence and read-only rules. Missing or unsupported tuples, including another provider/backend, fail before model use. No dispatch input can override shadow, dry-run, telemetry-off, permissions, source ref, candidate ceiling or write prohibition. There is no migration of persisted PR state; old runs remain historical.

## 8. Clean Architecture design

| Boundary | Owns | Must not own |
|---|---|---|
| Pure policy/domain | Admission identities, candidate cap, verdict aggregation, stale/complete rules | GitHub SDK or model CLI |
| Application use case | Ordered admission, A evidence, conditional B call, second source check, cancellation | Concrete HTTP/process details or PR mutation |
| Semantic ports | Read PR/source, get actor permission, invoke A/B, emit Job Summary | Provider DTOs or writes to evaluated PR |
| Adapters | GitHub reads, official model transport, typed error mapping | Product verdict policy |
| Composition/entrypoint | Trusted workflow input, read-only token and adapters | Duplicate decision rules |
| Presentation | Escaped bounded summary states and next actions | Provider invocation or PR mutation |

~~~mermaid
flowchart LR
    W[Trusted workflow] --> U[Isolated pilot use case]
    U --> P[Pure admission and verdict policies]
    U --> R[Read-only GitHub and A/B ports]
    R --> X[Provider adapters]
    U --> V[Bounded summary presenter]
~~~

Text equivalent: the workflow adapts a trusted dispatch into one application use case; pure policies decide admission and outcome, adapters supply read-only GitHub facts and A/B calls, and presentation renders a bounded summary. The use case has no PR publication port. The run owns transient identity/evidence; no durable pilot receipt or PR state exists. Tests parse workflow permissions and enforce no write-port imports or calls.

## 9. UI/UX and content contract

The Job Summary starts with status, completed facts, next action and a run link. It uses text, headings and tables that work without color, icons or Mermaid. It escapes all externally supplied labels and never renders source excerpts, prompts, model responses, credentials or private case metrics. English is the required fallback; any supported localization must preserve the same state distinctions and links. One summary per run avoids PR comment noise.

Illustrative pending: “Shadow pilot running for PR 000 at the requested revisions. Admission passed. A/B analysis is pending. No PR change has been made.”

Illustrative action required: “Input rejected before model use: PR revision differs from the requested head. Open the PR and dispatch again with its current head and base.”

Illustrative blocked: “Technical failure during B verification. No clean result is available. Review the named prerequisite in this workflow run; after correction, start a new bounded run.”

Illustrative partial: “A returned three candidates; B confirmed one, refuted one and was inconclusive on one. Overall result incomplete. No approval or PR finding was published.”

Illustrative complete: “A returned one complete candidate; B refuted it for the pinned source. This run is complete for the selected revisions only. No PR approval was published.”

The summary identifies the fixed mode, repository/PR, requested head/base, trusted workflow SHA, effective A/B tuple, bounded outcome counts, B-not-invoked fact where applicable, next action and run link. It must not label a no-candidate or partial run as verified clean. No issue or PR comment is emitted by the pilot.

## 10. Failure, recovery, and cleanup

| Failure/partial state | Impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| Unauthorized actor or wrong ref | No model call | Run admission result only | No | Use permitted default-branch dispatch | No PR state |
| Closed, foreign or mismatched PR | No model call | Requested identity and reason | No | Select valid open PR | No PR state |
| Stale head/base before or after analysis | No current verdict | Pinned revisions and stale side | No | New exact dispatch | No PR state |
| Missing A evidence or B uncertainty | Incomplete, not clean | Bounded counts and phase | No | Repair evidence or choose new canary | No PR state |
| Provider/configuration failure | Technical, not zero findings | Safe phase and correlation | No | Fix prerequisite and dispatch again | No PR state |
| Cancellation | Further work stops | Canceled state where possible | No | Optional new dispatch | No PR state |

An external provider error is not silently retried. The summary distinguishes completed work from the failed phase and never claims a PR mutation. Cleanup means only ephemeral checkout/process disposal and existing workflow retention; no artifact upload or receipt is created.

## 11. Security, permissions, and privacy

Only a GitHub `User` account with effective write, maintain or admin repository permission may dispatch. Repository `visibility` and actor account type are reread from GitHub REST before model use; the event `private` flag alone is insufficient. The first installation admits only a public repository and the single PR number named by `BUGBOT_SHADOW_PILOT_CANARY_PR`; an unset or mismatched Variable rejects before model use. Its only credentialed model route is Codex with the OpenAI backend for both A and B. Other provider routes require a separate reviewed credential boundary and are not enabled by changing A/B Variables alone. The workflow file must run from trusted master, and the use case validates the actor, repository, workflow identity and ref before checkout/model use. The job token grants only read operations needed for PR/source and permission checks; no PAT, environment approval, write scope or privileged runner change is introduced. PR code and descriptions are untrusted evidence, never workflow code or instructions.

The evaluated PR gets no findings, checks, reviews, comments, approvals, receipts or artifacts from this route. Secrets, private source text, prompts, model responses and private case metrics cannot enter the summary. Sanitize Markdown/HTML, links and workflow commands; bound text lengths and counts. A moved or forged revision cannot be represented as current.

## 12. Observability and operational UX

The bounded Job Summary is the primary operator report. It names mode, selected PR/revisions, effective A/B tuple, counts, phase, outcome and next action without raw content. Workflow checks describe the run itself; they are not PR verification or approval checks. Safe diagnostics distinguish configuration, evidence, provider, stale and cancellation. A run link supplies correlation. No pilot telemetry publication or per-candidate artifacts are emitted.

Provider latency and GitHub scheduling are not correctness thresholds. A slow run remains pending until it ends, cancels or fails with a typed reason. An operator starts a fresh dispatch only after a technical prerequisite is corrected or the PR revision is stable. There is no automatic retry or noisy PR status card.

## 13. Compatibility, migration, rollout, and rollback

The shared BUGBOT_VERIFICATION_MODE remains disabled; normal PR A review, guarded approval and trusted enforced producer retain their existing code paths and permissions. The pilot is additive and manual. A reviewed implementation PR with final-SHA CI, coverage, workflow contract checks and Bugbot Review must reach the default branch before live dispatch. First live target is a dedicated public synthetic PR whose number and exact head/base are recorded in #1214. A no-candidate run does not prove B wiring. An actual source-bound B invocation and zero PR mutations are required for mechanism evidence.

This pilot does not change #975's negative qualification, historical oracles or thresholds. Enforced rollout remains a separate signed-policy and protected-environment decision. Rollback removes or disables this manual workflow through the normal reviewed path; there is no pilot PR state to migrate or clean up.

## 14. Testing strategy and numeric budget

The canonical inventory below has 14 distinct cases. Its risk allocation and reverse requirement links are derived from the exact cases rather than separately invented. Existing repository coverage gates remain in force; new pure policies need full branch coverage of admission, outcome and stale decisions. Deterministic fake ports replace live providers, waits and GitHub writes. Contract tests parse workflow structure and permissions. The live public canary is required human/operator evidence, not an automated unit case or a detector-quality score.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Admission | 5 | Observable scenarios in the case inventory. |
| Isolation | 3 | Observable scenarios in the case inventory. |
| Verification | 5 | Observable scenarios in the case inventory. |
| Summary | 1 | Observable scenarios in the case inventory. |
| Total | 14 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| bugbot-isolated-shadow-i1214-C01 | Admission | SDD-I1214-G01 | Manual default-branch dispatch accepts an open same-repository PR at the exact requested head and base. |
| bugbot-isolated-shadow-i1214-C02 | Admission | SDD-I1214-G01 | A non-default workflow ref, non-public repository, Bot account, wrong canary or malformed revision is rejected before model dispatch. |
| bugbot-isolated-shadow-i1214-C03 | Admission | SDD-I1214-G01, SDD-I1214-G03 | A fork, foreign repository, closed PR, or mismatched PR identity is rejected. |
| bugbot-isolated-shadow-i1214-C04 | Admission | SDD-I1214-G01, SDD-I1214-G03 | Head or base changes before or after analysis yield a stale outcome, never complete. |
| bugbot-isolated-shadow-i1214-C05 | Isolation | SDD-I1214-G02 | Shared mode disabled still yields only the internally fixed shadow/dry-run/telemetry-off pilot configuration. |
| bugbot-isolated-shadow-i1214-C06 | Verification | SDD-I1214-G04 | An A candidate with complete B confirmation is counted as confirmed with source-bound evidence. |
| bugbot-isolated-shadow-i1214-C07 | Verification | SDD-I1214-G04 | An A candidate refuted by B is counted separately and cannot be called confirmed. |
| bugbot-isolated-shadow-i1214-C08 | Verification | SDD-I1214-G04 | An inconclusive B verdict is visible as incomplete, never a clean pass. |
| bugbot-isolated-shadow-i1214-C09 | Verification | SDD-I1214-G04 | A B provider or evidence technical failure is visible as technical failure, never zero findings. |
| bugbot-isolated-shadow-i1214-C10 | Admission | SDD-I1214-G03 | Cancellation stops further work and emits a canceled state with no PR mutation. |
| bugbot-isolated-shadow-i1214-C11 | Verification | SDD-I1214-G04 | No A candidates reports B not invoked, without implying verification success. |
| bugbot-isolated-shadow-i1214-C12 | Isolation | SDD-I1214-G02, SDD-I1214-G05 | Dry-run execution cannot call PR finding, check, review, comment, approval, or receipt publication ports. |
| bugbot-isolated-shadow-i1214-C13 | Summary | SDD-I1214-G04, SDD-I1214-G05 | Job Summary renders pending, complete, incomplete, stale/canceled, and failure text without untrusted source or model content. |
| bugbot-isolated-shadow-i1214-C14 | Isolation | SDD-I1214-G02, SDD-I1214-G05 | Workflow and Action contract enforce read-only permissions, exact trusted ref, no PAT/environment, and no change to the enforced producer. |

## 15. Documentation and discoverability

Update the configuration guide with fixed pilot mode, A/B precedence and a manual dispatch example. Update quality/observability with the state table, bounded summary and no-candidate meaning. Update verification operations with permission setup, exact revisions, stale/technical/canceled recovery, public canary criteria and the unchanged #975 negative result. Navigation and examples must pass documentation validation. The companion is registered beside its owning SDD in the catalog.

| Path | Change |
|---|---|
| specs/bugbot-analysis-publication-and-autofix-issue-1214.md | create |
| specs/bugbot-analysis-publication-and-autofix.md | reference |
| specs/catalog.json | update |
| specs/CATALOG.md | update |
| .github/workflows/copilot_bugbot_isolated_shadow.yml | create |
| src/actions/isolated_bugbot_shadow_action.ts | create |
| src/application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case.ts | create |
| src/application/policies/isolated_bugbot_shadow_policy.ts | create |
| src/infrastructure/composition/isolated_bugbot_shadow_read_composition.ts | create |
| src/application/ports/bugbot_shadow_verification_ports.ts | reference |
| src/actions/github_action.ts and action.yml | update |
| src/actions/__tests__/isolated_bugbot_shadow_action.test.ts | create |
| src/application/policies/__tests__/isolated_bugbot_shadow_policy.test.ts | create |
| src/application/usecases/steps/commit/bugbot/__tests__/run_isolated_shadow_pilot_use_case.test.ts | create |
| scripts/validate-workflow-contract.cjs | update |
| docs/bugbot/configuration.mdx | update |
| docs/bugbot/quality-observability.mdx | update |
| docs/security-operations/operations/verification.mdx | update |

## 16. Acceptance scenarios

Each canonical case in section 14 is an executable scenario. The implementation is accepted when all fourteen pass with deterministic source and model fakes, workflow permission/route contracts pass on the final SHA, coverage is complete, the normal PR and enforced routes remain unchanged, and the public synthetic canary demonstrates a real B invocation without PR writes. Invalid actor/ref/PR/revision failures occur before model calls. No-candidate, overflow, evidence failure and inconclusive results cannot be rendered as clean. Cancellation and source moves do not publish to the evaluated PR.

Human review must inspect narrow and mobile Job Summary rendering, plain-language next actions and the absence of sensitive content. The canary's final PR SHA and CI/Review results are linked from #1214 before dispatch; a passing canary proves wiring only.

## 17. Requirements traceability

| Requirement | Cases |
|---|---|
| SDD-I1214-G01 | bugbot-isolated-shadow-i1214-C01, bugbot-isolated-shadow-i1214-C02, bugbot-isolated-shadow-i1214-C03, bugbot-isolated-shadow-i1214-C04 |
| SDD-I1214-G02 | bugbot-isolated-shadow-i1214-C05, bugbot-isolated-shadow-i1214-C12, bugbot-isolated-shadow-i1214-C14 |
| SDD-I1214-G03 | bugbot-isolated-shadow-i1214-C03, bugbot-isolated-shadow-i1214-C04, bugbot-isolated-shadow-i1214-C10 |
| SDD-I1214-G04 | bugbot-isolated-shadow-i1214-C06, bugbot-isolated-shadow-i1214-C07, bugbot-isolated-shadow-i1214-C08, bugbot-isolated-shadow-i1214-C09, bugbot-isolated-shadow-i1214-C11, bugbot-isolated-shadow-i1214-C13 |
| SDD-I1214-G05 | bugbot-isolated-shadow-i1214-C12, bugbot-isolated-shadow-i1214-C13, bugbot-isolated-shadow-i1214-C14 |

The requirement and case table is the normative test trace. Pure admission/outcome policies own the decisions, the application use case owns sequencing, GitHub/model adapters own I/O mapping, and the summary presenter owns safe wording. The documentation and workflow contract tests cover each requirement's user and security boundary.

## 18. Implementation sequence

First finalize the immutable dispatch/input and summary contracts. Implement pure admission, candidate and outcome policies with the canonical cases. Wire read-only GitHub and A/B adapters through one application use case, then the trusted default-branch workflow. Add summary rendering and contract tests with zero PR write-port calls. Update catalog evidence and all three operator pages with examples. Run focused tests, workflow/specification validation, typecheck, lint, build, coverage and the complete commit hook on the final SHA. Review the PR, merge through the normal release path, then run the public synthetic canary and record its exact result before considering any separate rollout.

## 19. Definition of Done

- [ ] Exact canonical requirement and case identities are preserved with reciprocal mappings and the 14-case numeric budget.
- [ ] Trusted ref, actor, PR and revision admission fail closed before model use.
- [ ] A/B identities and complete candidate evidence are source-bound; B-not-invoked, partial and technical outcomes remain explicit.
- [ ] The pilot emits only a bounded escaped Job Summary, with no evaluated-PR mutation, artifact or enforced receipt.
- [ ] Static workflow permissions and application dependency tests enforce Clean Architecture and read-only boundaries.
- [ ] All canonical cases, final-SHA CI, coverage, specification/catalog/documentation validation and Bugbot Review pass.
- [ ] A dedicated public synthetic canary demonstrates a real B call and zero PR writes; no #975 result is reclassified.
- [ ] Configuration, quality/observability and security-operations documentation agrees with the implemented workflow.
- [ ] No unresolved product or safety decision remains before claiming implementation readiness.

## 20. References and decisions

Primary sources: the issue and its maintainer answers; the selected repository's Bugbot workflows, existing shadow ports, owner SDD and catalog; GitHub manual dispatch and collaborator-permission documentation. Decision: one default-branch-only manual run, eight candidate maximum, read-only token, no artifact or PR write, and a public canary before any enforced consideration. Rejected alternative: changing the shared verification variable for one pilot, because it affects unrelated PRs. Follow-up outside this spec: historical #975 correction/qualification, detector quality and latency improvements, and any signed enforced rollout.

## Isolated shadow pilot: first-installation gate revision

- Status: Draft; the Action revision and workflow review are pending.
- Date: 2026-12-18.
- Catalog capability ID: bugbot-analysis-and-autofix.
- Owners: Bugbot maintainers.
- Scope: narrow the initial manual pilot to one public synthetic canary and one credential boundary.
- Related issue: https://github.com/vypdev/copilot/issues/1214.
- Open decisions: the persistent dispatch workflow requires separate installation approval; until then the pilot remains unavailable.

### 1. Executive summary

The existing fourteen pilot cases remain the baseline. This revision adds five installation and admission cases. A maintainer first chooses a public synthetic PR, records its number in the repository Variable `BUGBOT_SHADOW_PILOT_CANARY_PR`, and invokes a trusted default-branch manual workflow with that PR's exact source revisions. The Action rejects an unset or different canary, a non-public repository, a non-human actor, or a model identity outside the Codex/OpenAI credential boundary before any model call. The default remains disabled; no PR write or enforced verification is introduced. Text equivalent: setup canary -> validate actor, repository, PR and identity -> run A then B in read-only shadow -> bounded Job Summary.

### 2. Problem and evidence

The first SDD publication predates the concrete installation gate and provider restriction. The implementation branch now contains the public-canary and REST admission checks, but the verified published document must capture those changes at the exact head. The earlier failed Commit checks are retained as evidence of this mismatch. No canary execution or latency improvement has yet been demonstrated.

### 3. Actors and surfaces

A human maintainer with effective write, maintain or admin permission sets the repository Variable and dispatches the manual workflow. The issue's SDD card and Commit check show whether the revision is verified. The workflow run's Job Summary shows pending, complete, inconclusive, stale or failed without source or response content. The evaluated PR receives no pilot-origin mutation.

### 4. Goals, non-goals, and fixed invariants

| Requirement | Behavior |
|---|---|
| SDD-I1214-G06 | The initial installation MUST admit only a live public repository, a GitHub User actor with effective write permission, the exact public synthetic PR in `BUGBOT_SHADOW_PILOT_CANARY_PR`, and Codex/OpenAI A and B identities. Missing, mismatched or unsupported facts fail before model use. |
| SDD-I1214-G07 | The manual workflow MUST run from trusted master with a read-only GitHub token, no PAT, protected environment, artifact, automatic retry or PR write; it MUST preserve disabled shared verification and publish only a bounded safe Job Summary. |

The pilot is a wiring and evidence experiment. It does not qualify detection quality, revise the negative #975 result, enable automatic approval, or change production rollout. No input can weaken the exact revision, candidate cap, read-only or evidence-completeness constraints. Provider latency is not an acceptance threshold.

### 5. Journey and state

| Stage | Current | Required next state |
|---|---|---|
| Installation | Workflow absent; canary Variable unset | Reviewed workflow and explicit public canary Variable |
| Admission | No runnable pilot | Reject invalid actor, visibility, PR, revision or identity before model use |
| Run | No canary evidence | Record source-bound A and B identities and complete, partial or technical outcome |
| Completion | No result | Publish one sanitized Job Summary; keep PR untouched |

A canceled or moved source is stale, never clean. A technical failure remains a failure and may be rerun manually only after the prerequisite is corrected. Duplicate dispatches are independent bounded runs.

### 6. Configuration and compatibility

`BUGBOT_SHADOW_PILOT_CANARY_PR` is a repository Variable with no default number; unset means blocked. Dispatch inputs cannot override it. The recommended setting is the exact number of a dedicated public synthetic PR; another public synthetic PR may be selected only by an explicit maintainer Variable update before a new run. A/B model IDs may vary within the Codex/OpenAI route; a different provider needs a separately reviewed credential boundary. `BUGBOT_VERIFICATION_MODE=disabled` continues to govern the shared route. Existing checks and historical outcomes retain their meaning.

### 7. UI and recovery

The summary's first line states whether the run is waiting, complete, inconclusive, stale, canceled or failed. It next states what completed, the single next action, and links to the run and selected PR revision. For example, an unset canary reads: “Pilot blocked: no public synthetic canary is configured. Set the repository Variable, then dispatch again. No model was called and the PR was unchanged.” Partial B evidence reads “Inconclusive; inspect the run and correct the evidence source before a new dispatch.” English fallback, narrow layouts, escaped source labels, and one summary per run apply.

### 8. Clean Architecture design

The pure admission policy owns the public-canary, actor, identity and revision decisions. The application use case orders source reads, A discovery, bounded B verification and freshness checks through read-only semantic ports. GitHub REST adapters provide repository visibility and actor account type; composition maps the one authorized Codex/OpenAI credential. The entrypoint only parses trusted workflow inputs. The summary presenter escapes and bounds output separately from outcome policy. Dependency and workflow-contract tests reject a write port, an untrusted ref, a privileged token or a second credential route.

### 9. Security and observability

Recheck repository visibility with GitHub REST; the event `private` bit alone is insufficient. Recheck account type and effective collaborator permission. Do not send private PR content to the provider, include prompts or responses in summaries, or persist artifacts. The public synthetic canary is still untrusted code and data: it is read as evidence, never executed by the admission step. Status records exact source identities and typed outcome only. A missing workflow or missing approval remains an explicit installation block, not a passing pilot.

### 14. Testing strategy

Five distinct new cases supplement the original fourteen. Use deterministic fakes; no live provider call is a unit test. The changed admission policy requires every denial branch, and the workflow contract must be checked structurally on the final SHA. Repository coverage thresholds and full PR checks remain in force.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Admission | 4 | non-public repository, Bot actor, wrong canary, unsupported provider |
| Workflow | 1 | trusted manual route and read-only permissions |
| Total | 5 | No double counting |

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| bugbot-isolated-shadow-i1214-r1-C15 | Admission | SDD-I1214-G06 | A repository reported internal by REST is rejected even when the event says public. |
| bugbot-isolated-shadow-i1214-r1-C16 | Admission | SDD-I1214-G06 | A Bot account with effective write permission is rejected before model use. |
| bugbot-isolated-shadow-i1214-r1-C17 | Admission | SDD-I1214-G06 | An unset or nonmatching canary number is rejected before model use. |
| bugbot-isolated-shadow-i1214-r1-C18 | Admission | SDD-I1214-G06 | A provider or backend outside Codex/OpenAI is rejected before model use. |
| bugbot-isolated-shadow-i1214-r1-C19 | Workflow | SDD-I1214-G07 | The installed manual workflow admits only trusted master with read-only permissions and produces no PR write or artifact. |

### 15. Documentation and file inventory

Configuration documentation explains the canary Variable, Codex/OpenAI boundary, disabled shared mode and manual dispatch. Operations documentation explains absent workflow, stale source and inconclusive evidence. The quality page explains why a clean pilot result is not qualification. No migration of old PR state is required.

| Path | Change |
|---|---|
| specs/bugbot-analysis-publication-and-autofix-issue-1214.md | update |
| src/application/policies/isolated_bugbot_shadow_policy.ts | reference |
| src/application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case.ts | reference |
| .github/workflows/copilot_bugbot_isolated_shadow.yml | create |
| docs/bugbot/configuration.mdx | reference |
| docs/security-operations/operations/verification.mdx | reference |

### 16. Acceptance scenarios

The five cases in section 14 are executable. A public synthetic canary must demonstrate an actual B invocation with exact source-bound evidence, a bounded safe summary and zero pilot-origin PR writes before implementation is called ready. Without the separately approved workflow and configured canary, the state remains blocked. An unsuccessful canary is retained, not relabeled clean. A successful canary proves wiring only, not detection quality.

### 17. Requirements traceability

| Requirement | Cases |
|---|---|
| SDD-I1214-G06 | bugbot-isolated-shadow-i1214-r1-C15, bugbot-isolated-shadow-i1214-r1-C16, bugbot-isolated-shadow-i1214-r1-C17, bugbot-isolated-shadow-i1214-r1-C18 |
| SDD-I1214-G07 | bugbot-isolated-shadow-i1214-r1-C19 |

### 18. Implementation sequence

Verify the revision through the Action on the retained branch, rerun the Commit gate and full checks, obtain specific approval for the workflow installation, then install and review the read-only workflow. Configure one public synthetic canary and run one manual test. Keep shared verification disabled until a separately reviewed rollout.

### 19. Definition of Done

- [ ] The revised SDD is published and verified on the linked branch; the final Commit check is green.
- [ ] All five new cases, original pilot cases, full coverage, PR checks and documentation validation pass.
- [ ] The workflow has specific installation approval, structural permission checks and a reviewed final SHA.
- [ ] A real public synthetic canary calls A and B and leaves the PR untouched.
- [ ] The Job Summary preserves partial and failed outcomes and contains no source, responses or credentials.

### 20. References and decisions

The first publication and linked issue are the immutable baseline. This appendix clarifies the initial credential and canary boundaries. A different provider or enforced rollout is a separate decision and is not authorized by configuration alone.

## Isolated shadow pilot: source and outcome fidelity revision

- Status: Draft; Action publication and the manual workflow are pending.
- Date: 2026-12-18.
- Catalog capability ID: bugbot-analysis-and-autofix.
- Owners: Bugbot maintainers.
- Scope: preserve exact live source identity and auditable, privacy-bounded B outcomes.
- Related issue: https://github.com/vypdev/copilot/issues/1214.
- Open decisions: the persistent dispatch workflow still requires separate installation approval; no live canary has run.

### 1. Executive summary

The published nineteen cases and seven requirements remain the immutable baseline. This revision adds four cases for two requirements. The pilot compares the PR's live base-ref SHA with the requested base SHA before A or B. Cancellation during a source or model phase produces `canceled` with the known candidate count, rather than a generic technical failure. A bounded Job Summary reports up to eight ordinal candidate verdicts and citation counts, without candidate IDs, text, excerpts or model responses. A verdict without a pinned candidate never qualifies as complete. Text flow: exact head/base admission -> A -> at most eight pinned B assessments -> bounded per-candidate summary; any source drift or abort exits with its own state.

### 2. Problem and evidence

Review of PR #1221 found that the admission policy required a valid live base-ref SHA but did not compare it to the dispatch base SHA. It also found that a rejected in-flight phase after abort was wrapped as `unavailable`, and aggregate-only summary counts lost which B verdict belonged to each bounded candidate. These are prospective corrections; local focused tests are not a live canary. The historical #975 result remains negative and untouched.

### 3. Actors and surfaces

A human maintainer dispatches a selected public synthetic PR. The workflow run's Job Summary is the operator UI: it names the run state, source identity, A/B configuration, aggregate counts and bounded ordinal observations. The evaluated PR remains unmodified. The issue's SDD status and PR checks show publication and review readiness; neither is a verification result.

### 4. Goals, non-goals, and fixed invariants

| Requirement | Behavior |
|---|---|
| SDD-I1214-G08 | The pilot MUST compare the live PR base-ref object ID with the requested canonical base SHA before any model use; drift is stale. An in-flight abort MUST produce `canceled`, preserving a known candidate count, and MUST NOT be relabeled technical failure or complete. |
| SDD-I1214-G09 | The bounded Job Summary MUST preserve the ordinal association of at most eight B observations with closed verdict and citation-count labels, while excluding candidate identifiers, source excerpts, responses and private-case metrics. An unpinned B verdict MUST NOT qualify as a complete confirmation or refutation. |

This revision does not change the credential boundary, candidate limit, shared disabled mode, PR write prohibition, historical evaluator, or latency threshold. It does not install or activate the workflow.

### 5. Journey and state

| Stage | Trigger | Required state and next action |
|---|---|---|
| Admission | Live base-ref SHA differs from dispatch | `stale`; dispatch again with current head and base, no model call |
| Cancellation | Abort during source read, A or B | `canceled`; retain known candidate count; start a fresh run only if needed |
| Verification | B returns a source-bound verdict | Aggregate and ordinal outcome agree; inspect pinned run |
| Missing anchor | B-like verdict lacks a pinned candidate | `incomplete`; correct evidence, do not claim clean |

Repeated or concurrent dispatches are separate bounded runs. A source change after B still invalidates completion. A technical provider failure remains separate from cancellation.

### 6. Configuration and compatibility

The repository Variable `BUGBOT_SHADOW_PILOT_CANARY_PR` still selects one public synthetic PR. A/B IDs stay on the reviewed Codex/OpenAI route; `BUGBOT_VERIFICATION_MODE=disabled` continues to govern normal PR review. No new variable, secret, runner privilege or migration is introduced. Existing first-publication and first-revision requirement/case identities remain unchanged.

### 7. UI and recovery

Example safe Job Summary fragment: `Status: incomplete. Candidates: 2; B invoked: yes. Candidate 1: refuted; citations: 2. Candidate 2: inconclusive; citations: 0.` The ordinals are local to that run and do not reveal candidate IDs or code. A canceled run says `Status: canceled` with the known count and a new-run action. A stale base says `Status: stale` and asks for current revisions. Narrow layouts use one line per candidate; English fallback and escaped identity labels apply. No candidate prose or model response appears.

### 8. Clean Architecture design

A pure admission policy validates canonical live and requested object IDs. The application use case owns phase ordering, cancellation and candidate accounting through read-only ports. A pure outcome projection determines completeness and bounded ordinal labels; the summary presenter renders only those closed values. The workflow adapter supplies exact source identities and a cancellation signal but has no evaluated-PR mutation port. Structural dependency tests keep source, provider and publication boundaries separate.

### 9. Security and observability

Only the public synthetic canary may be sent to the authorized provider once workflow installation is separately approved. The summary contains no raw candidate ID, source path, excerpt, prompt, citation text, provider response, credential or private-case metric. Ordinal labels and citation counts are bounded to eight observations and 99 citations per label. A stale source, missing anchor or abort is never interpreted as an approval signal. Keep failed checks and the #975 negative result intact.

### 14. Testing strategy

Four distinct deterministic cases supplement the published nineteen, with no live provider call in unit tests. Validate the final specification, catalog, docs, typecheck, lint, build, coverage and complete hook after code changes. The workflow contract and public canary remain separate gates.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Admission | 1 | moved live base ref |
| Cancellation | 1 | abort during phase with known count |
| Projection | 1 | unbound verdict |
| Summary | 1 | bounded ordinal privacy |
| Total | 4 | Distinct scenarios, no double counting |

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| bugbot-isolated-shadow-i1214-r2-C20 | Admission | SDD-I1214-G08 | A live base-ref SHA differing from the requested base SHA is stale before A. |
| bugbot-isolated-shadow-i1214-r2-C21 | Cancellation | SDD-I1214-G08 | Abort during a source or B phase returns `canceled` with the known candidate count, not technical failure. |
| bugbot-isolated-shadow-i1214-r2-C22 | Projection | SDD-I1214-G09 | A verdict with citations but no pinned candidate remains incomplete and cannot count as confirmed or refuted. |
| bugbot-isolated-shadow-i1214-r2-C23 | Summary | SDD-I1214-G09 | At most eight ordinal verdict/citation labels appear, while candidate IDs, source and model prose do not. |

### 15. Documentation and file inventory

| Path | Change |
|---|---|
| specs/bugbot-analysis-publication-and-autofix-issue-1214.md | update |
| src/application/policies/isolated_bugbot_shadow_policy.ts | update |
| src/application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case.ts | update |
| src/application/policies/__tests__/isolated_bugbot_shadow_policy.test.ts | update |
| src/application/usecases/steps/commit/bugbot/__tests__/run_isolated_shadow_pilot_use_case.test.ts | update |
| docs/bugbot/quality-observability.mdx | update |

The catalog continues to register the same companion SDD under the same capability. Configuration and operations documentation retain the disabled shared mode and uninstalled-workflow warning.

### 16. Acceptance scenarios

The four cases in section 14 are executable. A public synthetic canary must demonstrate a real B call, exact source binding, a bounded safe summary and zero pilot-origin PR writes before implementation readiness. A missing workflow or failed canary keeps the pilot unavailable. A failed or partial B result remains visible and cannot become an approval.

### 17. Requirements traceability

| Requirement | Cases |
|---|---|
| SDD-I1214-G08 | bugbot-isolated-shadow-i1214-r2-C20, bugbot-isolated-shadow-i1214-r2-C21 |
| SDD-I1214-G09 | bugbot-isolated-shadow-i1214-r2-C22, bugbot-isolated-shadow-i1214-r2-C23 |

### 18. Implementation sequence

Publish and verify this append-only SDD revision through the Action. Apply the source, cancellation and summary corrections on the retained managed branch; update tests and docs. Run the final-SHA checks. Independently obtain specific workflow-installation approval, install the trusted manual route, then run one public synthetic canary. Do not alter shared verification or production approval policy as a shortcut.

### 19. Definition of Done

- [ ] The appendix is Action-published and verified on the official branch.
- [ ] The four new cases, focused tests, full coverage, specification validation, CI and Bugbot Review pass on the final SHA.
- [ ] The installed workflow, once separately authorized, passes structural permission checks.
- [ ] A real public synthetic canary calls A and B, reports bounded evidence and performs zero PR writes.
- [ ] No unresolved safety or product decision remains before claiming pilot readiness.

### 20. References and decisions

The first publication and r1 appendix are immutable baselines. This revision repairs source identity and outcome presentation without changing case or threshold definitions elsewhere. The workflow installation remains a separate decision and the historic #975 qualification failure remains negative.

## Isolated shadow pilot: default-branch dispatch security revision

- Status: Draft; the Action must publish this appendix before implementation.
- Date: 2026-12-18.
- Catalog capability ID: bugbot-analysis-and-autofix.
- Owners: Bugbot maintainers.
- Scope: replace the pilot's branch-selectable entry point with a default-branch-only manual API event.
- Related issue and PR: https://github.com/vypdev/copilot/issues/1214 and https://github.com/vypdev/copilot/pull/1221.
- Required review gates: security, architecture, workflow contract, CI, Bugbot Review and public canary.
- Open decisions blocking readiness: none; the public canary still must demonstrate the installed behavior.

### 1. Executive summary

The first publication and r1/r2 appendices remain intact. A Review finding on PR #1221 showed that the `workflow_dispatch` source guard runs inside a branch-selectable workflow revision. The pilot MUST instead accept only `repository_dispatch` with a dedicated event type. GitHub selects the default-branch workflow and commit for that event. A maintainer supplies one public canary PR and exact head/base identity in `client_payload`. The existing runtime checks and bounded dry-run summary remain in force.

```text
Maintainer sends one API event -> GitHub selects master workflow -> admission checks actor, canary and revisions -> A -> conditional B -> bounded Job Summary.
```

### 2. Problem, current behavior and evidence

The proposed workflow in PR #1221 uses `workflow_dispatch`. GitHub allows an API caller to choose a branch revision of that workflow after its first default-branch installation, so an in-workflow `GITHUB_REF` guard can be removed in a modified branch copy before it runs on the self-hosted runner. Bugbot Review recorded this as a high-severity security finding at https://github.com/vypdev/copilot/pull/1221#discussion_r4977641108. GitHub documents that `repository_dispatch` runs at the last default-branch commit and default-branch ref: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch. The existing runner's ambient session is a broader runner trust boundary; this appendix closes the pilot entry-point bypass, not all possible repository workflows. Retrospective as-built classification is not applicable: this pilot is not installed on master yet.

### 3. Actors, surfaces and terminology

| Actor | Goal | Entry point | Visible surface |
|---|---|---|---|
| Maintainer | Inspect one A→B public canary | Authenticated repository dispatch API | Workflow run and bounded Job Summary |
| Reviewer | Confirm trusted workflow source | PR and contract checks | Review threads and final SHA checks |

`client_payload` is untrusted event data. `master` is the current default branch. The evaluated PR supplies evidence only; it is never executable workflow code.

### 4. Goals, non-goals and fixed invariants

| Requirement | Behavior |
|---|---|
| SDD-I1214-G10 | MUST select the installed default-branch workflow revision before the pilot reaches its self-hosted runner. The pilot workflow MUST NOT expose `workflow_dispatch`, `pull_request`, or another branch-selectable trigger. Its only trigger is `repository_dispatch` with event type `copilot_bugbot_isolated_shadow_v1`; runtime admission still verifies the exact workflow path, default ref and workflow SHA. |
| SDD-I1214-G11 | MUST map exactly four bounded `client_payload` fields (`pull_number`, `head_sha`, `base_sha`, `base_ref`) to existing Action inputs. Malformed, missing or extra payload fields reject before model use. Actor permission, public canary Variable, live PR and source freshness checks remain. The API event MUST not grant PR write permissions, expose an Actions secret, enable shared verification, or publish PR results. |

Non-goals: changing runner access or privileges, adding an Environment, changing A/B algorithms or qualification thresholds, enabling automatic approval, retrying private cases, or changing the negative #975 result.

### 5. Current versus proposed journey

| Stage | Current proposal | Revised behavior | Operator effect |
|---|---|---|---|
| Start | Branch-selectable Run workflow | One authenticated API dispatch, no branch selector | Exact payload is prepared and reviewed |
| Source | In-workflow master guard | GitHub selects default-branch code; runtime also checks identity | Branch copy cannot change this pilot event's executable code |
| Result | Bounded Job Summary | Same | No PR mutation or private content |

```mermaid
flowchart LR
  M[Maintainer API event] --> G[GitHub selects master workflow]
  G --> I[Admission of canary and exact revisions]
  I --> A[Model A]
  A --> B[Conditional model B]
  B --> S[Bounded Job Summary]
```

Text equivalent: the maintainer sends one event, GitHub chooses the trusted workflow, admission checks the event and live PR, A finds candidates, B assesses any candidates, and the run displays a bounded summary.

### 6. Functional behavior and state model

The existing no-candidates, complete, incomplete, stale, canceled and technical-failure states retain their definitions. A malformed event or unauthorized actor is rejected before A or B. A duplicate dispatch creates a distinct bounded run; it does not edit an earlier run. A moved head/base becomes stale; cancellation stops further provider work where observable. A missing workflow on master yields no run and is an installation blocker, not a clean result.

### 7. Configuration

| Input | Default | Allowed value and persistence |
|---|---|---|
| Event type | No implicit event | Fixed `copilot_bugbot_isolated_shadow_v1` on the default-branch workflow |
| `client_payload` | None | Exactly one positive canary number, canonical 40-hex head/base SHA and bounded base ref per dispatch |
| `BUGBOT_SHADOW_PILOT_CANARY_PR` | Unset blocks | One repository Variable selecting the public synthetic PR |

The existing A/B model Variables, read-only permissions and shared `BUGBOT_VERIFICATION_MODE=disabled` remain. No migration of old runs; no `workflow_dispatch` compatibility window. Invalid or unknown payload values reject before model use. The event type, trusted ref and dry-run behavior are not configurable.

### 8. Clean Architecture design

| Boundary | Responsibility | Forbidden dependency |
|---|---|---|
| Pure admission policy | Accept only the exact event, workflow identity, actor and source | GitHub SDK or process state |
| Action entrypoint | Read bounded event payload into admission input | Duplicate admission policy |
| Application use case | Orchestrate A/B and source rereads | PR write ports |
| Workflow adapter | Default-branch-only trigger, exact payload mapping, read token | Branch-selectable dispatch or secret mapping |
| Presentation | Bounded Job Summary | Raw source or model prose |

The workflow contract validator MUST reject changed event names, extra triggers, unbounded payload mapping, write permissions, altered checkout, secret expressions and artifacts. Focused policy and Action tests MUST cover the event boundary. GitHub's default-branch selection is an external boundary verified by the installed public canary run.

### 9. GitHub UI and content

The run Summary remains the primary operator view. Pending: “Pilot queued for public canary; no verdict yet.” Action required: “Workflow absent on master; finish reviewed installation.” Blocked: “Event rejected before model use; check the four payload fields and actor permission.” Partial: “B incomplete; no PR approval.” Complete: “A and B assessed the pinned public revision; inspect bounded counts.” Each state links to the issue and run. The CLI recipe in configuration documentation includes a JSON payload example and a command that does not contain a secret. English remains the fallback; headings and text carry meaning without color, and no untrusted payload field is rendered unescaped. No pilot-origin PR comment is added.

### 10. Failure, recovery and cleanup

| Failure | Retained fact | Retry | Action |
|---|---|---|---|
| Workflow absent from master | No run | New event after installation | Merge reviewed workflow first |
| Wrong event or malformed payload | Rejected run if workflow starts | New event | Correct exact fields |
| Source drift | Stale run, no PR write | New event | Re-read current PR head/base |
| B technical failure or cancellation | Bounded partial counts | New event, no automatic retry | Inspect phase and prerequisite |

The operator does not delete the canary during investigation. Closing the disposable canary is a separate final cleanup after a terminal run.

### 11. Security, permissions and privacy

`repository_dispatch` chooses master before runner assignment. The workflow retains read-only `GITHUB_TOKEN` permissions, no PAT, no Environment, no Actions API key mapping and no PR write port. The existing self-hosted runner session is not claimed to be isolated from unrelated workflows; the pilot does not widen its privileges. Admission checks a real GitHub User with effective write, maintain or admin permission, public repository, exact canary number and exact live PR revisions. No private-case content, model response, credential or private-derived metric may appear in an issue, PR, run summary or artifact.

### 12. Observability and operations

The Job Summary keeps safe counts, A/B identities, pinned SHA and phase, with no raw prompts or results. GitHub run ID and workflow SHA correlate the event. There is one summary per run and zero pilot-origin PR notifications. A missing run after dispatch requires checking workflow installation and event type; it is not evidence that B ran.

### 13. Compatibility, rollout and rollback

The current branch-selectable workflow is not installed on master, so replacement needs no in-flight migration. Existing PR reviews and #975 evidence remain unchanged. Roll out only through the reviewed PR, normal merge to develop, protected minor release to master and one public canary. Rollback removes or disables this pilot event in a reviewed change; the shared mode remains disabled throughout.

### 14. Testing strategy and numeric budget

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Pure admission | 2 | Correct event accepted, old/other event rejected |
| Action payload | 2 | Exact four fields, malformed/missing field blocked |
| Workflow contract | 3 | No branch-selectable trigger, exact mapping, read-only/no secret |
| Installed integration | 1 | GitHub run starts on master and B is invoked for the public canary |
| **Total** | **8** | No double counting |

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| bugbot-isolated-shadow-i1214-r3-C24 | Pure admission | SDD-I1214-G10 | Default-branch repository event admits the exact public canary at pinned revisions. |
| bugbot-isolated-shadow-i1214-r3-C25 | Workflow contract | SDD-I1214-G10 | Branch-selectable trigger and altered event type are rejected. |
| bugbot-isolated-shadow-i1214-r3-C26 | Action payload | SDD-I1214-G11 | Missing, malformed or extra payload field rejects before a model call. |
| bugbot-isolated-shadow-i1214-r3-C27 | Workflow contract | SDD-I1214-G11 | Exactly four fields map to Action inputs with read-only permissions and no secret or PR write. |
| bugbot-isolated-shadow-i1214-r3-C28 | Installed integration | SDD-I1214-G10, SDD-I1214-G11 | A public canary run starts on master, invokes B and leaves the PR unchanged. |
| bugbot-isolated-shadow-i1214-r3-C29 | Pure admission | SDD-I1214-G10 | Event or workflow ref mismatch rejects before A. |
| bugbot-isolated-shadow-i1214-r3-C30 | Action payload | SDD-I1214-G11 | A maintainer rerun cannot replace an unauthorized original dispatch actor. |
| bugbot-isolated-shadow-i1214-r3-C31 | Workflow contract | SDD-I1214-G11 | Stale or invalid source identity does not produce a clean verdict. |

Keep repository coverage thresholds and changed-module coverage gates; use deterministic fixtures for unit tests. Validate the SDD/catalog, workflow contract, typecheck, lint, focused tests and full hook. Human review checks the final Job Summary for readability and zero PR writes. No test calls a provider with private cases.

### 15. Documentation and file inventory

Update `docs/bugbot/configuration.mdx` with the API dispatch recipe and exact fields, and the pilot operations/quality page with missing-run and stale-source recovery. Maintain the existing architecture and release notes. The catalog continues to register this same SDD and its implementation evidence; regenerate only if metadata changes.

| Path | Change |
|---|---|
| specs/bugbot-analysis-publication-and-autofix-issue-1214.md | update |
| .github/workflows/copilot_bugbot_isolated_shadow.yml | update |
| scripts/validate-workflow-contract.cjs | update |
| src/application/policies/isolated_bugbot_shadow_policy.ts | update |
| src/actions/isolated_bugbot_shadow_action.ts | update |
| src/application/policies/__tests__/isolated_bugbot_shadow_policy.test.ts | update |
| src/actions/__tests__/isolated_bugbot_shadow_action.test.ts | update |
| src/tooling/__tests__/validate_workflow_contract.test.ts | update |
| docs/bugbot/configuration.mdx | update |

### 16. Acceptance scenarios

| Case | Requirement | Executable outcome |
|---|---|---|
| bugbot-isolated-shadow-i1214-r3-C24 | G10 | Trusted default-branch repository event admits the exact public canary at pinned revisions. |
| bugbot-isolated-shadow-i1214-r3-C25 | G10 | Workflow contract rejects `workflow_dispatch`, other extra triggers and a modified event type. |
| bugbot-isolated-shadow-i1214-r3-C26 | G11 | Missing, malformed or wrong canary payload rejects before any model call. |
| bugbot-isolated-shadow-i1214-r3-C27 | G11 | Workflow maps exactly the four payload fields with read-only permissions and no Actions secret or PR write. |
| bugbot-isolated-shadow-i1214-r3-C28 | G10, G11 | A live public canary run starts from master, calls B for an A candidate, publishes only the bounded summary, and leaves the PR unchanged. |
| bugbot-isolated-shadow-i1214-r3-C29 | G10 | A mismatched event or workflow ref rejects before A. |
| bugbot-isolated-shadow-i1214-r3-C30 | G11 | The original sender's authority controls a rerun. |
| bugbot-isolated-shadow-i1214-r3-C31 | G11 | Source drift cannot become a clean verdict. |

### 17. Requirements traceability

| Requirement | Cases |
|---|---|
| SDD-I1214-G10 | bugbot-isolated-shadow-i1214-r3-C24, bugbot-isolated-shadow-i1214-r3-C25, bugbot-isolated-shadow-i1214-r3-C28, bugbot-isolated-shadow-i1214-r3-C29 |
| SDD-I1214-G11 | bugbot-isolated-shadow-i1214-r3-C26, bugbot-isolated-shadow-i1214-r3-C27, bugbot-isolated-shadow-i1214-r3-C28, bugbot-isolated-shadow-i1214-r3-C30, bugbot-isolated-shadow-i1214-r3-C31 |

### 18. Implementation sequence

Action-publish this append-only r3 SDD on the retained branch. Replace the event and payload mapping, then update policy, Action, validator, tests and docs. Run specification validation, graph update and full hook, push normally, resolve final-SHA Review and CI, merge to develop, promote through reviewed release, then dispatch once on the public canary. Do not enable the shared mode to test this route.

### 19. Definition of Done

- [ ] Action-published r3 SDD and catalog evidence verified on the official branch.
- [ ] The event, policy, Action and workflow contract tests cover G10/G11, with the numeric budget and coverage gates passing.
- [ ] User, setup and operator documentation show the exact safe dispatch and recovery path; summary states are readable without logs.
- [ ] Final-SHA CI, full hook and Bugbot Review pass with no unresolved high finding.
- [ ] Reviewed workflow reaches master and a public canary proves real B invocation, bounded evidence and zero PR writes.
- [ ] Shared verification remains disabled, #975 historical failure remains negative, and no private data is published.

### 20. References and decisions

Primary source: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch. The rejected branch-selectable route and Review evidence are linked in section 2. This appendix supersedes only the earlier pilot entry-point event and its associated test/CLI instructions; all other case identities, outcomes and thresholds remain unchanged.
