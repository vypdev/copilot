# Add a trusted producer for project-scoped A→B verification receipts

- Status: Draft
- Catalog capability: bugbot-analysis-and-autofix

## 1. Executive summary

This bounded delta adds a trusted, default-branch producer for project-scoped A→B verification receipts and binds the approval observer to that producer’s current run and exact artifact. It retains the existing behavior and cases in `specs/bugbot-analysis-publication-and-autofix.md` and the configurable two-model contract in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`. Production verification remains disabled. This work does not qualify a model pair or authorize pilot activation.

## 2. Problem, current behavior, and evidence

The retained contract establishes signed-policy admission, but a signed policy and authenticated artifact do not establish that the executable which produced the receipt was trusted. The existing PR-head workflow executes candidate-controlled code, so its receipt cannot authorize enforced approval. The retained owner also states that a later pilot needs a trusted receipt producer (`specs/bugbot-analysis-publication-and-autofix.md`).

The producer must run trusted default-branch code, bind authenticated repository and PR identity, immutable source revision, workflow/App identity, signed policy digest and generation, and exact effective A/B profiles before model dispatch. It obtains a complete A candidate inventory with source-pinned evidence, then independently runs B for every candidate. Only complete, fresh, bounded results may produce a receipt eligible for approval. The existing two-model contract defines A as the findings role and B as the independent verifier; incomplete, inconclusive, failed, canceled, or stale verification cannot be presented as clean (`specs/bugbot-analysis-publication-and-autofix-issue-1022.md`).

The current rollout boundary is explicit: production remains `BUGBOT_VERIFICATION_MODE=disabled`, and candidate-controlled workflow content, variables, artifacts, PR contents, and model output cannot grant trusted authority (`specs/bugbot-analysis-publication-and-autofix.md`). These are contract facts; this draft does not claim implementation or test execution.

## 3. Actors, surfaces, and terminology

The project maintainer owns the project’s signed policy and effective A/B profiles. The trusted default-branch producer analyzes the immutable PR revision and emits a bounded receipt. The approval observer admits only the current authenticated producer run and its exact artifact after checking repository, PR, head, base, policy generation, and model bindings. The PR author and reviewer see existing Bugbot outcomes; operators use the status card, Check, and Job Summary.

**A** is the configured findings model. **B** is the independently configured verifier that investigates each candidate against pinned source and permitted evidence. A **candidate** is a finding hypothesis from A. A **receipt** is the bounded record of the complete verification attempt and its bound identities and outcomes. A receipt is approval-eligible only when it is complete, current, and produced and observed through the trusted path. These terms extend the retained two-model contract in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`.

## 4. Goals, non-goals, and fixed invariants

Goals:

- Bind authenticated repository, PR, immutable source revision, trusted workflow/App, signed policy digest and generation, and exact effective A/B profiles before dispatch. Keep both roles configurable across supported providers, backends, models, and efforts, without language-specific heuristics.
- Obtain a complete A inventory with source-pinned evidence, independently verify every candidate with B, and emit a bounded approval-eligible receipt only for complete, fresh coverage.
- Ensure candidate-controlled workflows, bundles, artifacts, ordinary variables, prompts, and model responses cannot mint producer authority. Preserve guarded approval for protected-path changes.
- Preserve distinct confirmed, refuted, inconclusive, technical-failure, canceled, and stale-source effects. Rejection, policy change, or rollback must not promote an older clean receipt. The observer must reject foreign, replayed, ambiguous, stale, or PR-head-produced receipts before approval writes.
- Exercise the installed adapter end to end with controlled local Git fixtures, zero provider calls, and zero evaluated-PR writes. Provide safe operator status naming mode, policy generation, A/B identities, and a concrete next action without private source, prompts, model output, or private-case metrics; update setup and operator documentation.

Non-goals: changing `BUGBOT_VERIFICATION_MODE=disabled`; provisioning environments or signing-key custody; qualifying, activating, or enabling a project pair in production; approving evaluated PRs; publishing a release; changing runner privileges; or changing the frozen #975 evaluator, prior negative result, subjects, scorer, or thresholds. The separate investigations in #1020 and #1021 remain outside this delta.

Fixed invariants: PR content and artifacts are untrusted data; verification is pinned to immutable source and exact policy/profile identities; partial or stale work cannot create clean approval evidence; existing publication and guarded-approval behavior remains authoritative. This delta adds no authority to repository variables alone. Retain the contracts and cases in `specs/bugbot-analysis-publication-and-autofix.md` and `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`. Declarations and inventory counts do not establish semantic completeness, executed acceptance, or model-quality evidence.

| Requirement | Behavior |
| --- | --- |
| SDD-I1031-U1-R1 | The trusted default-branch producer binds the current authenticated repository, PR, immutable source revision, workflow/App, signed policy digest and generation, and exact effective A/B profiles before model dispatch; both model roles remain configurable and language-agnostic. |
| SDD-I1031-U1-R2 | Candidate-controlled workflow, bundle, artifact, ordinary variable, prompt, or model response cannot mint producer authority, and guarded approval continues to protect protected-path changes. |
| SDD-I1031-U1-R3 | The trusted producer obtains a complete A candidate inventory with source-pinned evidence, runs B independently for every candidate, and emits a bounded receipt only when coverage and freshness are complete. Its verification-only route never creates, updates, or resolves findings or status comments on the evaluated PR. |
| SDD-I1031-U1-R4 | Confirmed, refuted, inconclusive, technical-failure, canceled, and stale-source outcomes retain their distinct existing publication and approval effects; rejection, policy change, or rollback never promotes an older clean receipt. |
| SDD-I1031-U1-R5 | The approval observer accepts only the current trusted producer run and exact artifact bound to the same PR, head, base, and policy generation; foreign, replayed, ambiguous, and PR-head-produced receipts fail closed before approval writes. Its bounded newer-run check excludes unrelated workflow history before the authenticated producer, and an incomplete API window remains unavailable. |
| SDD-I1031-U1-R6 | Controlled local Git fixtures exercise the installed adapter end to end with zero provider calls and zero evaluated-PR writes, covering complete success and trust/freshness failure families. |
| SDD-I1031-U1-R7 | Status card, Check, and Job Summary identify mode, policy generation, A/B identities, and a concrete next action without private source, prompts, model output, or private-case metrics; setup and operator documentation is updated. |
| SDD-I1031-U1-R8 | Keep BUGBOT_VERIFICATION_MODE=disabled; environment provisioning, signing-key custody, pair qualification, activation, production enablement, evaluated-PR approval, release publication, and runner-privilege changes remain outside this change; preserve the frozen #975 evaluator, prior negative result, subjects, scorer, and thresholds. |

## 5. Current versus proposed product journey

The retained contract in `specs/bugbot-analysis-publication-and-autofix.md` and the admission delta in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md` remain in force. This companion adds the trusted receipt producer and admission of its result; it does not replace their finding, evidence, publication, or approval cases.

| Stage | Current behavior | Proposed behavior | User/operator effect |
|---|---|---|---|
| Admit producer | The existing `workflow_run` approval workflow is an observer boundary; signed policy admission is specified by the #1022 companion. A PR-head workflow can produce shadow diagnostics, but its executable revision is candidate-controlled. | A trusted default-branch producer admits the authenticated repository, PR, immutable source revision, workflow/App, signed policy digest and generation, and exact effective A/B profiles before dispatch. It does not execute candidate code with credentials. | An event or artifact alone cannot establish producer trust; mismatches stop work before model dispatch. |
| Build and verify candidates | The retained owner defines source-bound findings, evidence, receipt integrity, freshness, and publication safeguards. | Under trusted executable code, obtain the complete A candidate inventory with source-pinned evidence (rerunning A is the safe baseline), then run B independently for every candidate. | Each candidate has a corresponding independent verdict against the pinned source; a missing or duplicated candidate, missing source pin, or missing B result leaves the batch incomplete. |
| Publish and observe | Existing distinct publication and guarded-approval effects apply. | The producer uses the diagnostic dry-run input plus an explicit verification-only route: it emits a bounded Check and artifact receipt for complete, fresh coverage without writing findings or status comments to the evaluated PR. Ordinary dry runs cannot issue receipts. The observer accepts only the exact artifact from the current trusted producer run, matching repository, PR, head, base, and policy generation. | The existing guarded approval policy remains in effect; foreign, replayed, ambiguous, or PR-head-produced receipts fail closed before approval writes. |
| Report lifecycle | Existing status card, Check, and Job Summary are the operator surfaces. | Report mode, policy generation, A/B identities, state, and a concrete next action without private source, prompts, model output, or private-case metrics. | Operators can distinguish complete, blocked, failed, canceled, stale, and superseded attempts and know what to inspect or retry. |

Text equivalent: successful PR event -> trusted default-branch admission -> complete A inventory and independent B verdicts on immutable source -> bounded current receipt -> observer binding and existing guarded approval, or a safe incomplete/failure status. Receipt freshness and completeness are necessary for approval eligibility; they do not qualify a model pair or activate production enforcement.

For this repository, use a dedicated `workflow_run` producer after the completed
`Copilot - Pull Request` workflow and wake the approval observer after that
producer completes. Both privileged workflows execute their own code from the
protected default branch. The candidate workflow and its artifacts are only
signals and untrusted data; the producer resolves the current PR and immutable
source revision from authenticated GitHub facts and reruns A under trusted code.
The observer reads the exact producer run and its bounded artifact, then
rechecks the current PR revision and policy generation. A producer run's
`head_sha` identifies its default-branch executable revision, not the PR head;
the receipt must carry and bind the independently authenticated PR head and
base. The three-workflow chain stays within GitHub's `workflow_run` depth limit.
Do not use `pull_request_target` for this path or check out and execute candidate
code with the producer's credentials. [GitHub's event semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
and [privileged-event security guidance](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
are the primary platform references.

## 6. Functional behavior and state model

Before dispatch, snapshot and bind the authenticated repository and PR, immutable source revision, trusted workflow/App identity, signed policy digest and generation, and exact effective A/B provider, backend, model, and effort profiles. Any change or unsupported value in a bound identity prevents dispatch. Both roles remain project-configurable and language-agnostic; no model identity or language heuristic is hardcoded. Preserve the admission and A/B routing contracts in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md` and the retained source-bound finding and publication contract in `specs/bugbot-analysis-publication-and-autofix.md`.

The producer obtains the complete A inventory and pins each candidate and its evidence to the same immutable source revision. It runs B independently for every candidate and associates exactly one B outcome with each candidate. Receipt construction requires unique complete candidate coverage, supported source pins and evidence, current source, and a result for every candidate. Omitted or duplicated candidates, an absent source pin, a missing B result, cancellation, or source movement cannot yield an approval-eligible clean receipt. Bound receipt size and evidence to configured limits; overflow or unsupported evidence is an incomplete or failed attempt, never silent truncation presented as complete.

Keep outcomes distinct: confirmed and refuted retain their existing separate publication and approval effects; inconclusive and technical failure are not clean evidence; canceled and stale-source attempts cannot certify completion. Rejection, policy change, or rollback never promotes an older clean receipt. A retry is a new attempt bound to current source and policy generation. Receipt admission is idempotent for the same current run and exact artifact; duplicate, foreign, replayed, ambiguous, or PR-head-produced artifacts fail closed before approval writes. Preserve the guarded approval protection for protected-path changes even when receipt admission succeeds.

State progression is: pending after trusted admission; verifying while A inventory and B verdicts are collected; complete only after coverage, evidence, and freshness checks pass and a bounded receipt is emitted; inconclusive or technical failure when evidence or processing cannot establish a complete result; canceled when work is canceled; stale/superseded when bound source or policy is no longer current; rejected when the observer cannot bind the exact current trusted run and artifact. Only complete, current, admitted receipts may reach the existing approval policy. Other outcomes preserve their distinct existing effects and expose the next operator action. These behaviors are exercised by the approved inventory’s complete/incomplete batch, stale/canceled, outcome, and observer-admission cases.

## 7. User-facing configuration

Keep `BUGBOT_VERIFICATION_MODE=disabled`. Verification mode remains controlled by trusted rollout authority; an ordinary repository variable cannot create producer authority or enable enforcement. Preserve the signed canonical policy envelope, restricted default-branch Environment, pinned installer App public key, and generation rules specified by `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`. This change does not provision signing material or the Environment.

A and B remain independently configurable project-scoped provider/backend/model/effort profiles drawn from supported routing and allowlists. Resolve and snapshot the exact effective profiles before dispatch; reject unsupported or mismatched profiles before model work. There are no language-specific heuristics. The receipt records the effective identities and policy binding needed for observer comparison, not secrets or private prompts.

The producer’s receipt and evidence limits are bounded configuration constraints; the concrete limits and installed-project invocation or prerequisite for checking them remain unverified in this selected source. Configuration or policy changes during a run invalidate its binding and require a new attempt. A later model-pair qualification, activation, or rollback requires a separately authorized signed generation and prospective evidence; none is enabled here.

## 8. Clean Architecture design

Keep the existing Clean Architecture boundaries and extend them for trusted production and receipt admission. The retained owner defines the finding, source evidence, receipt, and publication contract in `specs/bugbot-analysis-publication-and-autofix.md`; the signed-policy authority boundary is specified in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`. Existing source evidence includes `src/domain/bugbot/verification_receipt.ts`, `src/application/policies/bugbot_verification_receipt_policy.ts`, `src/application/policies/bugbot_shadow_configuration_policy.ts`, and `src/infrastructure/bugbot/verification_rollout_authority_adapter.ts`.

| Boundary | Owns | Must not own |
|---|---|---|
| Domain and pure policies | Typed candidate/source identities, policy and receipt invariants, coverage and freshness decisions, outcome distinctions, bounded-receipt eligibility, and exact-run admission rules. | GitHub or provider DTOs, network calls, candidate-code execution, or trust inferred from ordinary inputs. |
| Application use cases and semantic ports | Snapshot admitted policy and A/B identities; request a complete A inventory; independently investigate each pinned candidate through B; collect outcomes; enforce coverage, cancellation, freshness, and receipt bounds; ask the observer to admit the exact current receipt before invoking existing guarded approval. | Provider-specific SDK details, workflow parsing, rendering, or approval-policy decisions duplicated from the existing owner. |
| Adapters and infrastructure | Map authenticated event, signed policy, source reads, model calls, workflow/run/check-suite identity, and artifact identity into immutable application contracts; map failures to explicit closed outcomes; compose trusted default-branch producer and observer. | Product policy, signature or identity shortcuts, or execution of PR-controlled code with credentials. |
| Entrypoints and presentation | Trusted producer/observer entrypoints validate event shape and delegate orchestration; status card, Check, and Job Summary render safe view models with mode, generation, A/B identities, state, impact, and next action. | Minting authority from candidate-controlled data; mutating approval from a rendered status; exposing private source, prompts, raw model output, or private-case metrics. |

The dependency direction is entrypoint -> application use case -> domain policy and semantic ports -> infrastructure adapters; presentation consumes application outcomes. Trusted event and signed policy establish authority; PR source, artifacts, workflow content from the PR head, ordinary variables, prompts, and model responses remain untrusted data. The producer analyzes immutable source without executing candidate code with credentials. The observer must bind the current authenticated producer run and exact artifact to repository, PR, head, base, and policy generation before any approval write. Producer concurrency is keyed by the authenticated source workflow run, so separate PRs sharing a head branch cannot cancel each other; repeated attempts for that source may supersede each other. Keep durable state, concurrency/idempotency, and publication/recovery ownership consistent with the retained contract; a retry cannot revive an older receipt.

Architecture constraints are acceptance requirements: typed immutable contracts must prevent missing or duplicate candidate coverage from appearing complete; provider errors and cancellation map to non-clean states; observer mismatch must stop before approval mutation; and presentation must exclude private material. Verify these constraints with deterministic tests and controlled local Git fixtures, zero provider calls, and zero evaluated-PR writes. Do not treat structural inventory mappings or declared commands as executed acceptance; the concrete selected-project validation invocation and prerequisite remain unverified.

## 9. UI/UX and content contract

The existing status card, Check, and Job Summary are the operator-facing surfaces for this delta. Each identifies verification mode, policy generation, effective A and B identities, current state, completed work, a concrete next action, and whether a human action is needed. A pending message says verification is running for the bound PR revision and no action is needed while it runs. A complete message states that every candidate was checked against the pinned source and describes the receipt’s status without implying that approval policy changed. Refuted, inconclusive, technical-failure, canceled, and superseded outcomes state their distinct consequences; incomplete or stale work is never described as clean. Rejection names a safe cause category and the supported next action. Link to the relevant PR and trusted run where available; keep technical evidence secondary and sanitized.

Example:

```markdown
# Bugbot verification

**Status:** Verification is running for this PR revision.
**Completed:** The trusted producer bound the current policy generation and A/B profiles.
**Next:** The independent verifier is checking each candidate against pinned source.
**Action:** No action is needed while this run is active.

[Open pull request](...) · [Inspect trusted run](...)
```

Keep textual status independent of color or icons, use semantic headings and descriptive links, and preserve narrow-screen readability and existing localization behavior. Do not expose private source, prompts, raw model responses, rejected candidate text, or private-case metrics in these surfaces. Treat repository text and model output as untrusted display content and sanitize Markdown, mentions, commands, markers, and URLs. The established Bugbot surface and publication contract remains in `specs/bugbot-analysis-publication-and-autofix.md`; the verification status distinctions are consistent with `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`.

## 10. Failure, recovery, and cleanup

A binding mismatch, invalid or unavailable signed policy, unsupported effective A/B profile, incomplete candidate inventory, missing or duplicate candidate result, absent source pin, provider failure, cancellation, or source movement prevents an approval-eligible clean receipt. Report impact, safe cause category, next action, and retained state. Do not retry deterministic policy/profile errors or stale evidence against the same inputs as transient failures. A later attempt must bind the then-current source and policy through the existing lifecycle gates.

On cancellation or supersession, stop queued work and discard invocation-only candidate and verifier results. Preserve prior durable findings and publication history under the existing owner’s reconciliation rules. A failure after a possible publication effect reports interruption and does not claim rollback or completion. Rejection, policy change, or rollback never promotes an older clean receipt; stale and canceled outcomes retain their separate existing effects. Keep the existing source-bound and recovery rules in `specs/bugbot-source-bound-framed-review.md` and `specs/bugbot-recovery-contract-grounding.md`.

## 11. Security, permissions, and privacy

Only trusted default-branch producer code may establish producer authority. Before model dispatch, bind the authenticated repository and PR, immutable source revision, trusted workflow/App identity, signed policy digest and generation, and exact effective A/B profiles. Candidate-controlled workflow, bundle, artifact, ordinary variable, prompt, or model response is untrusted input and cannot create or substitute that authority. The observer admits only the exact artifact from the current trusted producer run when repository, PR, head, base, and policy generation match; foreign, replayed, ambiguous, or PR-head-produced receipts fail closed before approval writes.

Keep analysis read-only with respect to evaluated PRs and do not execute candidate code with credentials. Do not expand credentials, network access, or write authority for verification. Continue applying the existing guarded approval policy to protected-path changes even when a receipt otherwise passes admission. Keep prompts, private source, raw model output, and rejected candidate content out of user-facing publication and ordinary telemetry. Existing trust and permission contracts remain in `specs/bugbot-analysis-publication-and-autofix.md` and `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`.

## 12. Observability and operational UX

The status card, Check, and Job Summary report pending, complete, refuted, inconclusive, technical-failure, canceled, and superseded states consistently. Safe operational evidence includes run/source correlation, policy generation, effective A/B identities, aggregate candidate and batch counts, completion state, and a sanitized failure category. Do not record prompts, private source, raw model output, rejected candidate text, or private-case metrics. Configured identities and aggregate counts do not establish model quality.

The producer and observer must make freshness and completeness observable enough to distinguish a complete receipt from an incomplete attempt. A source change, missing candidate result, or trust-binding rejection is visible as a blocked/incomplete outcome with a concrete next action, never as clean coverage. The historical #975 evaluator, prior negative result, subjects, scorer, and thresholds remain frozen; telemetry from this change does not revise or qualify them.

## 13. Compatibility, migration, rollout, and rollback

This is a prospective companion delta to the immutable owning contract in `specs/bugbot-analysis-publication-and-autofix.md`; retain that contract and its cases. Keep `BUGBOT_VERIFICATION_MODE=disabled`. A variable change alone must not enable enforced behavior. Environment provisioning, signing-key custody, pair qualification or activation, production enablement, evaluated-PR approval, release publication, and runner-privilege changes require a separate explicit project pilot and are outside this change. Preserve the frozen #975 evaluator and its prior negative result; #1020 and #1021 remain separate investigations.

Do not relabel an existing finding or receipt as verified by this producer without current source-bound evidence. Shadow computation does not confer approval authority. On rejection, policy change, interruption, or rollback, preserve visible history and prior verified state; do not silently erase publication effects or present incomplete work as clean. The current mode and activation boundary are stated in the issue context for #1031; the retained rollout contract is in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`.

## 14. Testing strategy and numeric budget

Plan a minimum of 16 distinct deterministic controls, with no external model calls and no writes to evaluated PRs. Allocate coverage across: authority and effective-profile binding before dispatch; candidate-controlled trust forgery and guarded protected-path approval; complete A inventory, source pins, independent B coverage, receipt bounds, missing or duplicate work, cancellation, and source freshness; distinct verdict, failure, stale, and rollback lifecycle effects; exact current-run receipt admission and fail-closed observer rejection; local Git adapter integration; and safe operator presentation. These controls are risk-based minimums, not evidence that the behaviors have passed.

Use controlled local Git fixtures through the installed adapter for complete success and each trust and freshness failure family. Assert zero provider calls and zero evaluated-PR writes. Exercise profile variation with supported providers, backends, models, and efforts, without language-specific heuristics. Assert no approval-eligible clean receipt for incomplete inventory or B coverage, stale source, cancellation, technical failure, foreign or replayed artifact, ambiguous run, or PR-head-produced receipt. Pure trust and identity branches require complete branch coverage for their enumerated decisions; other new pure policies should meet the retained owner’s 95% branch-coverage target. Use fakes for GitHub and providers, deterministic identities and clocks, and no live services or real waits. Review safe status, Check, and Job Summary fixtures semantically for accessibility and absence of private source, prompts, model output, and private-case metrics. Existing owner budgets and cases remain authoritative regression references, not additions to this delta’s count.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| domain/configuration | 2 | Observable scenarios in the case inventory. |
| security | 2 | Observable scenarios in the case inventory. |
| domain/application | 5 | Observable scenarios in the case inventory. |
| state/recovery | 1 | Observable scenarios in the case inventory. |
| security/integration | 2 | Observable scenarios in the case inventory. |
| adapters/integration | 2 | Observable scenarios in the case inventory. |
| UI/privacy | 1 | Observable scenarios in the case inventory. |
| documentation/rollout | 1 | Observable scenarios in the case inventory. |
| Total | 16 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory1-C01 | domain/configuration | SDD-I1031-U1-R1 | Before dispatch, the producer binds authenticated repository, PR, immutable source revision, workflow/App, signed policy digest and generation, and exact effective A/B profiles; changing any bound identity prevents dispatch. |
| inventory1-C02 | domain/configuration | SDD-I1031-U1-R1 | Two configured A/B pairs using different providers, backends, models, or efforts operate without hardcoded model identities or language-specific heuristics. |
| inventory1-C03 | security | SDD-I1031-U1-R2 | Substitute candidate-controlled workflow, bundle, artifact, ordinary variable, prompt, or model response in turn; none can mint trusted producer authority. |
| inventory1-C04 | security | SDD-I1031-U1-R2 | A protected-path change remains protected by the guarded approval policy even when the receipt otherwise passes admission. |
| inventory1-C05 | domain/application | SDD-I1031-U1-R3 | A complete A inventory with source-pinned evidence receives one independent B verdict per candidate and produces a receipt within configured bounds. |
| inventory1-C06 | domain/application | SDD-I1031-U1-R3 | Omit or duplicate a candidate, omit a source pin, or leave a B result missing; each incomplete batch emits no approval-eligible clean receipt. |
| inventory1-C07 | domain/application | SDD-I1031-U1-R3 | Change the source revision during verification or cancel the run; stale or canceled work emits no approval-eligible clean receipt. |
| inventory1-C08 | domain/application | SDD-I1031-U1-R4 | Confirmed and refuted verdicts preserve their distinct existing publication and approval effects. |
| inventory1-C09 | domain/application | SDD-I1031-U1-R4 | Inconclusive and technical-failure outcomes remain distinct and neither is presented as clean approval evidence. |
| inventory1-C10 | state/recovery | SDD-I1031-U1-R4 | After rejection, policy change, or rollback, an older clean receipt is not promoted; canceled and stale-source outcomes retain their existing distinct effects. |
| inventory1-C11 | security/integration | SDD-I1031-U1-R5 | Observer accepts the exact artifact from the current trusted producer run only when repository, PR, head, base, and policy generation all match; success targets only that PR. |
| inventory1-C12 | security/integration | SDD-I1031-U1-R5 | Foreign, replayed, ambiguous, or PR-head-produced receipts each fail closed before any approval write. |
| inventory1-C13 | adapters/integration | SDD-I1031-U1-R6 | Controlled local Git fixture completes the installed adapter success journey with zero provider calls and zero evaluated-PR writes. |
| inventory1-C14 | adapters/integration | SDD-I1031-U1-R6 | Controlled local Git fixtures exercise each trust and freshness failure family end to end with zero provider calls and zero evaluated-PR writes; the SDD maps cases numerically. |
| inventory1-C15 | UI/privacy | SDD-I1031-U1-R7 | Status card, Check, and Job Summary each show mode, policy generation, A/B identities, and a concrete next action while excluding private source, prompts, model output, and private-case metrics. |
| inventory1-C16 | documentation/rollout | SDD-I1031-U1-R7, SDD-I1031-U1-R8 | Setup and operator documentation explains the producer, receipt, and next actions; the installed mode remains disabled and no pilot activation, signing-material provisioning, production enablement, evaluated-PR approval, release, or runner-privilege change occurs; frozen #975 evaluation inputs and thresholds remain unchanged. |

## 15. Documentation and discoverability

Update the existing user configuration and operator verification documentation at `docs/bugbot/configuration.mdx` and `docs/security-operations/operations/verification.mdx`. Explain the trusted default-branch producer, signed policy and exact binding inputs, complete candidate coverage, receipt freshness and admission, rejection recovery, and disabled production mode. Show maintainers how to distinguish pending, admitted, incomplete, rejected, and stale outcomes and identify a concrete next action. Keep examples free of private source, prompts, raw model output, and private-case metrics. Preserve the existing status card, Check, and Job Summary as operator surfaces. The immutable owning contract is `specs/bugbot-analysis-publication-and-autofix.md`; the preceding A→B contract is `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`. Documentation review must confirm that setup and operator guidance agrees with both contracts; the concrete consumer invocation and its prerequisites remain unverified.

| Path | Change |
| --- | --- |
| specs/bugbot-analysis-publication-and-autofix-issue-1031.md | define and retain the acceptance contract |
| docs/bugbot/configuration.mdx | explain the trusted producer, exact receipt admission, and disabled rollout |
| docs/security-operations/operations/verification.mdx | explain the Environment, signer custody, and recovery path |

[specs/bugbot-analysis-publication-and-autofix-issue-1031.md](bugbot-analysis-publication-and-autofix-issue-1031.md)

## 16. Acceptance scenarios

1. Given an authenticated PR event, current signed policy, and supported effective A/B profiles, when the trusted default-branch producer prepares a run, then it binds repository, PR, immutable source revision, workflow/App, policy digest and generation, and both exact profiles before dispatch; changing any binding prevents dispatch.
2. Given two supported A/B profile pairs that differ in provider, backend, model, or effort, when each is configured, then both operate without hardcoded model identities or language-specific heuristics.
3. Given candidate-controlled workflow, bundle, artifact, ordinary variable, prompt, or model response in turn, when receipt authority is established, then none can mint producer authority.
4. Given a receipt that otherwise passes admission for a protected-path change, when guarded approval is evaluated, then the existing protected-path guard still applies.
5. Given a complete A candidate inventory with source-pinned evidence, when B investigates it, then each candidate gets an independent verdict and the producer emits only a bounded complete receipt.
6. Given an omitted or duplicated candidate, missing source pin, or missing B result, when the batch closes, then no approval-eligible clean receipt is emitted.
7. Given source revision movement during verification or cancellation, when the producer closes the run, then stale or canceled work cannot emit an approval-eligible clean receipt.
8. Given confirmed and refuted outcomes, when publication and approval are projected, then their distinct existing effects are preserved.
9. Given inconclusive or technical-failure outcomes, when status and approval eligibility are projected, then they remain distinct and neither is presented as clean evidence.
10. Given rejection, policy change, or rollback after an older clean receipt, when current state is resolved, then the old receipt is not promoted; canceled and stale-source effects remain distinct.
11. Given a current trusted producer run and its exact artifact for the same repository, PR, head, base, and policy generation, when the observer admits it, then only that PR is targeted.
12. Given a foreign, replayed, ambiguous, or PR-head-produced receipt, when the observer evaluates it, then it fails closed before any approval write.
13. Given controlled local Git fixtures, when the installed adapter completes the success path and each trust/freshness failure family, then there are zero provider calls and zero evaluated-PR writes.
14. Given any primary operator outcome, when the status card, Check, and Job Summary render, then mode, policy generation, A/B identities, and a concrete next action are clear without private source, prompts, model output, or private-case metrics.
15. Given a maintainer follows setup guidance for policy and producer admission, when they diagnose rejection or stale evidence, then the documentation identifies the supported recovery action and does not imply production activation.
16. Given publication and ownership metadata are reviewed, when the specification is checked, then required format, internal and cross-document consistency, and reciprocal catalog ownership, paths, and evidence against the generated view are observable outcomes; structural agreement is not claimed as semantic completeness or executed acceptance.

## 17. Requirements traceability

SDD-I1031-U1-R1 is exercised by the pre-dispatch binding and configurable-pair scenarios: `inventory1-C01` and `inventory1-C02`.

SDD-I1031-U1-R2 is exercised by the candidate-controlled forgery and protected-path guard scenarios: `inventory1-C03` and `inventory1-C04`.

SDD-I1031-U1-R3 is exercised by complete inventory and incomplete or stale batch scenarios: `inventory1-C05`, `inventory1-C06`, and `inventory1-C07`.

SDD-I1031-U1-R4 is exercised by distinct verdict, failure, cancellation, stale-source, rejection, policy-change, and rollback outcomes: `inventory1-C08`, `inventory1-C09`, and `inventory1-C10`.

SDD-I1031-U1-R5 is exercised by exact current-run admission and fail-closed observer rejection: `inventory1-C11` and `inventory1-C12`.

SDD-I1031-U1-R6 is exercised by the supplied controlled local Git fixture integration cases. Require zero provider calls and zero evaluated-PR writes for complete success and trust/freshness failures; fixture execution is evidence only when recorded, not by declaration.

SDD-I1031-U1-R7 is exercised by rendered status, Check, Job Summary, and setup/operator documentation review for identity, next action, privacy, and recovery.

SDD-I1031-U1-R8 remains a fixed scope and rollout invariant: keep `BUGBOT_VERIFICATION_MODE=disabled`; defer environment provisioning, signing-key custody, pair qualification, activation, production enablement, evaluated-PR approval, release publication, and runner-privilege changes. Preserve the frozen #975 evaluator, prior negative result, subjects, scorer, and thresholds. These restrictions do not create extra product goals or case definitions.

Each requirement must map only to cases that observe its behavior, and every case must map to at least one concrete requirement. Existing owner case IDs remain references, not new definitions. Reciprocal mappings and derived counts establish structural consistency only, not semantic completeness or executed acceptance.

| Requirement | Cases |
|---|---|
| SDD-I1031-U1-R1 | inventory1-C01, inventory1-C02 |
| SDD-I1031-U1-R2 | inventory1-C03, inventory1-C04 |
| SDD-I1031-U1-R3 | inventory1-C05, inventory1-C06, inventory1-C07 |
| SDD-I1031-U1-R4 | inventory1-C08, inventory1-C09, inventory1-C10 |
| SDD-I1031-U1-R5 | inventory1-C11, inventory1-C12 |
| SDD-I1031-U1-R6 | inventory1-C13, inventory1-C14 |
| SDD-I1031-U1-R7 | inventory1-C15, inventory1-C16 |
| SDD-I1031-U1-R8 | inventory1-C16 |

## 18. Implementation sequence

1. Retain the immutable owning contract and its cases, including the existing A→B verification, publication, approval, status, and privacy safeguards. Add the trusted producer and observer behavior as a bounded delta; keep the A/B role profiles configurable and language-agnostic.
2. Define the producer’s authenticated bindings and admission boundary before dispatch: current repository and PR, immutable source revision, trusted workflow/App identity, signed policy digest and generation, and exact effective A/B profiles. Candidate-controlled workflows, bundles, artifacts, ordinary variables, prompts, and model responses remain untrusted data. The producer must not execute candidate code with credentials.
3. Implement a default-branch trusted producer that obtains a complete A candidate inventory with source-pinned evidence, then runs B independently for every candidate. Emit a bounded receipt only when candidate coverage, evidence, and source freshness are complete. Treat missing, duplicate, unpinned, canceled, stale, or incomplete work as ineligible for a clean approval receipt.
4. Preserve distinct confirmed, refuted, inconclusive, technical-failure, canceled, and stale-source effects under the retained publication and approval contract. The observer must admit only the exact artifact from the current trusted producer run when repository, PR, head, base, and policy generation match. Foreign, replayed, ambiguous, and PR-head-produced receipts fail closed before approval writes. Rejection, policy change, or rollback must not promote an older clean receipt.
5. Add the 16 distinct deterministic controls in the approved inventory, including controlled local Git fixture coverage of complete success and trust/freshness failures through the installed adapter, with zero provider calls and zero evaluated-PR writes. Keep model-pair qualification and production evidence separate from mechanism correctness.
6. Update setup and operator documentation alongside the implementation. Ensure the status card, Check, and Job Summary identify mode, policy generation, A/B identities, and a concrete next action without private source, prompts, model output, or private-case metrics. Keep production disabled and preserve the frozen #975 evaluator, prior negative result, subjects, scorer, and thresholds.

## 19. Definition of Done

- [ ] Every declared requirement maps to at least one concrete inventory case, and each case maps only to requirements it exercises. Retain every approved independent case identity and observable assertion; existing owning cases remain references, not new definitions.
- [ ] Before model dispatch, trusted producer authority is bound to the current authenticated repository and PR, immutable source revision, trusted workflow/App, signed policy digest and generation, and exact effective A/B profiles. Both roles remain configurable and language-agnostic.
- [ ] Candidate-controlled workflows, bundles, artifacts, ordinary variables, prompts, and model responses cannot mint producer authority. Protected-path changes remain subject to guarded approval.
- [ ] The trusted producer obtains a complete A inventory with source-pinned evidence, runs B independently for every candidate, and emits a bounded receipt only for complete, fresh coverage. Missing, duplicate, unpinned, incomplete, canceled, or stale work cannot yield an approval-eligible clean receipt.
- [ ] Confirmed, refuted, inconclusive, technical-failure, canceled, and stale-source outcomes retain their distinct existing publication and approval effects. Rejection, policy change, and rollback never promote an older clean receipt.
- [ ] The observer accepts only the current trusted producer run and exact artifact bound to the same repository, PR, head, base, and policy generation. Foreign, replayed, ambiguous, and PR-head-produced receipts fail closed before approval writes.
- [ ] Controlled local Git fixtures exercise the installed adapter end to end with zero provider calls and zero evaluated-PR writes, covering complete success and each trust/freshness failure family. The 16 distinct controls are accounted for without treating structural counts as semantic completeness or executed acceptance.
- [ ] The status card, Check, and Job Summary identify mode, policy generation, A/B identities, and a concrete next action without private source, prompts, model output, or private-case metrics. Setup and operator documentation is updated and discoverable.
- [ ] `BUGBOT_VERIFICATION_MODE=disabled` remains in effect. This change does not provision environments or signing keys, qualify or activate a pair, enable production, write evaluated-PR approvals, publish a release, or change runner privileges. The frozen #975 evaluator, prior negative result, subjects, scorer, and thresholds remain unchanged.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The root `package.json` declares `pnpm run validate:specifications`; its entrypoint is `scripts/validate-specification-catalog.cjs`, which invokes the catalog validator, followed by the communication-budget and browser-extension specification checks. The command was not executed for this draft, and declaration is not acceptance.
- [ ] Deterministic controls, adapter integration, no-write behavior, documentation, and required repository validation outcomes are recorded as evidence. Specification format, consistency, and reciprocal catalog/generated-view agreement are explicit publication outcomes; inventory counts and reverse mappings alone do not establish them.

## 20. References and decisions

This is a bounded prospective delta for issue [#1031](https://github.com/vypdev/copilot/issues/1031) at selected immutable source revision `aae4848667d3633aacce3784b7e03e295292a53a`. The retained contract and cases remain in `specs/bugbot-analysis-publication-and-autofix.md`; the preceding A→B verification contract is in `specs/bugbot-analysis-publication-and-autofix-issue-1022.md`. The applicable specification standard and template are `specs/README.md` and `specs/_template.md`. The capability evidence is registered in `specs/catalog.json`.

The retained owner defines disabled, shadow, and enforced verification, project-scoped A/B profiles, fail-closed receipt handling, and approval safeguards. Its issue #1025 delta specifies signed-policy admission but identifies the trusted receipt producer as a remaining boundary. This companion specifies that producer and the observer’s receipt admission while preserving the owner’s behavior and cases.

Decision: use a dedicated default-branch `workflow_run` producer, with rerunning A under trusted executable code as the baseline for obtaining the complete candidate inventory. Bind its bounded receipt to authenticated repository/PR and immutable source, trusted workflow/App, signed policy generation and digest, exact effective A/B profiles, and complete independent B coverage. Candidate-controlled workflow execution and data cannot establish producer authority. The producer's authenticated run SHA is the default-branch executable revision; the separately authenticated PR head/base belong in the receipt. The concrete workflow ID and implementation remain to be established by implementation evidence.

Keep `BUGBOT_VERIFICATION_MODE=disabled`. Environment provisioning, signing-key custody, profile qualification, activation, production enablement, evaluated-PR approval, release publication, and runner-privilege changes remain outside this delta. Preserve the frozen #975 evidence unchanged. No model quality, rollout qualification, command execution, or production acceptance is established by this specification.
