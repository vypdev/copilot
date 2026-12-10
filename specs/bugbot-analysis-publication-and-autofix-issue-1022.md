# Productize configurable two-model Bugbot verification

- Status: Draft
- Catalog capability: bugbot-analysis-and-autofix

## 1. Executive summary

This companion delta makes Bugbot’s existing two-stage review configurable as a project-scoped product contract: Model A proposes candidates; independently configured Model B investigates each candidate against its pinned source and permitted evidence, trying to refute it. Only a complete, current, evidence-bound verification batch may govern the existing verified-publication projection. The retained owner remains `specs/bugbot-analysis-publication-and-autofix.md`; this delta adds the configurable A→B behavior and its rollout boundary without replacing that contract or its cases.

## 2. Problem, current behavior, and evidence

The retained contract describes verification with the effective detector model and records shadow dispositions separately while leaving ordinary publication unchanged. Current configuration documentation exposes disabled and shadow modes, describes verifier model selection, and says production enforcement stays disabled pending qualification. The policy rejects enforced mode without qualified verification authority; changing verifier provider requires an explicit compatible model. These selected-source facts are documented in `docs/bugbot/configuration.mdx` and `src/application/policies/bugbot_shadow_configuration_policy.ts`. The immutable retained owner is `specs/bugbot-analysis-publication-and-autofix.md`.

Issue #1022 proposes productizing the two-model mechanism independently of model-quality campaigns: project-scoped settings select both roles, and B’s independent investigation controls the verified projection. The issue reports the fixed EV-07 campaign failed historical reproduction and latency; that is issue-provided context, not a result re-established by this source inspection. Model-specific recall, accuracy, and latency remain separate prospective evaluation concerns. No measured improvement or rollout qualification is established here.

## 3. Actors, surfaces, and terminology

The project maintainer configures the two roles and controls trusted rollout authority. The PR author or reviewer sees the canonical Bugbot result; the operator sees verification progress and outcomes in the status card, Check, and Job Summary. The application pins source identity, validates candidate dispositions and completeness, and coordinates the existing publication/reconciliation path. Model A is the configured findings role. Model B is the separately configured verifier role, operating in an independent session without A’s rationale, confidence, or proposed fix. A candidate is a testable finding hypothesis; a verified projection is the publication-eligible result after B’s complete batch has been validated.

## 4. Goals, non-goals, and fixed invariants

Goals:

- Make A and B independently configurable per project through supported provider, backend, model, and effort choices; reject invalid combinations or missing trusted authority before review.
- Pin each eligible candidate and proposed historical resolution to immutable source identity and have B investigate it independently, without detector rationale, confidence, or proposed fix.
- Let only a complete, current, evidence-bound B batch govern publication: confirmed candidates may publish, refuted candidates are dropped, and inconclusive candidates keep the review incomplete. With zero candidates, start no B session and allow a complete empty verified projection when other gates pass.
- Fail closed on technical failure, unavailable or invalid evidence, wrong model identity, cancellation, stale source, or partial publication. Such outcomes cannot create a clean verification or approval receipt; keep the prior verified result visible, and report interruption honestly if a publication effect may already have occurred.
- Make pending, refuted, inconclusive, failed, canceled, and superseded outcomes and the next action clear in the status card, Check, and Job Summary without exposing private source, prompts, or raw model output.

Non-goals: changing the frozen #975 plan, scorer, oracle, thresholds, records, or negative decision; making detector recall or verifier accuracy a prerequisite for implementing the generic mechanism; qualifying a model pair; enabling production; releasing or installing a publisher; changing repository variables; or writing to evaluated PRs.

Fixed invariants: retain the existing owning contract, cases, immutable candidate IDs, head/base identity, exact evidence citations, cancellation, bounded concurrency, previous-finding protections, and status/receipt integrity. Provider/model choices must follow project-scoped role routing and allowlists; no pair is hardcoded as the product architecture. Repository variables alone cannot grant trusted enforced authority. Production remains disabled; any future enforced rollout requires separate trusted, project-specific authorization and prospective evidence. Preserve the frozen #975 negative result. Do not treat structural inventory counts or declarations as semantic completeness, executed acceptance, or model-quality evidence.

| Requirement | Behavior |
| --- | --- |
| DV1022-G01 | A and B are independently configurable through supported project-scoped provider, backend, model and effort settings; invalid combinations and missing trusted authority fail before review. |
| DV1022-G02 | Every eligible detector candidate and proposed historical resolution is pinned to one immutable source identity and independently investigated by B without detector rationale, confidence or proposed fix. |
| DV1022-G03 | Only a complete, current and evidence-bound B batch may determine the verified publication projection: confirmed candidates may publish, refuted candidates are dropped, and inconclusive candidates keep the review incomplete. |
| DV1022-G04 | Technical failure, unavailable evidence, wrong model identity, cancellation, stale source or partial publication cannot create a clean verification or approval receipt; the previous verified result remains visible. |
| DV1022-G05 | The status card, Check and Job Summary explain the current verification state, completed facts and next action without exposing private source, prompts or raw model output. |
| DV1022-G06 | Production stays disabled in this issue; a later project-specific enforced rollout requires separate trusted authorization and its own prospective evidence. The frozen negative #975 result is preserved. |

## 5. Current versus proposed product journey

| Stage | Current behavior | Proposed behavior | User/operator effect |
|---|---|---|---|
| Configure | The existing role routing supports model selection; the verifier is presented mainly as a shadow diagnostic. Enforced publication remains gated by trusted rollout authority. | Configure detector A and verifier B independently within supported project-scoped provider, backend, model, and effort allowlists. Production remains disabled. | The project can see both effective model identities; configuration errors block review before it starts. |
| Detect and pin | A produces candidate findings under the existing Bugbot review and source-bound publication contract. | Pin each candidate and proposed historical resolution to the reviewed immutable source identity, head/base, location, and candidate identity. | The verifier's decision is tied to the exact claim and source under review. |
| Independently investigate | Shadow verification computes a verdict without governing ordinary publication. | B receives the pinned claim and allowed evidence, but not A's rationale, confidence, or proposed fix, and tries to refute it. | Verification has an independent evidence path; an ambiguous historical anchor remains inconclusive. |
| Project and publish | Existing verified publication and prior-finding protections remain authoritative. | A complete current batch projects confirmed candidates only; refuted candidates are dropped and inconclusive candidates keep coverage incomplete. No candidates means no B session and a complete empty projection when other gates pass. | The ordinary status and publication surface reflects verified eligibility rather than A's unverified output. |
| Report lifecycle | Existing source freshness, cancellation, failure, and receipt protections continue to apply. | Partial, failed, canceled, stale, superseded, or mismatched attempts cannot create a clean verification or approval receipt; the previous verified result remains visible. | The status card, Check, and Job Summary identify the state, completed facts, impact, and next action without private source or raw model output. |

Text equivalent: project configuration -> A candidates pinned to immutable source -> independent B investigation -> complete-batch verified projection -> safe status/publication or an explicit incomplete/failed state. Production activation remains a separate future decision requiring trusted authorization and prospective evidence; the frozen negative #975 result is unchanged.

## 6. Functional behavior and state model

A review snapshots the effective A and B role identities and the immutable source identity before dispatch. Unsupported or incompatible tuples, missing trusted authority for any enforced operation, or an invalid source identity fail closed before review. Repository variables cannot grant trusted enforced authority; default-disabled and authorized-shadow modes remain distinct.

For each eligible new candidate, preserve the candidate ID, current head, exact line, and source evidence. For a proposed historical resolution, pin both the prior claim and comparison source; if the anchor is ambiguous, return inconclusive. B independently investigates each pinned item using the allowed source and evidence. The application must not pass A's rationale, confidence, or proposed fix into B's investigation. Keep existing immutable candidate identities, bounded concurrency, cancellation, source-bound evidence, prior-finding protections, and receipt integrity from the retained owner.

A result is publishable only when every required item has a supported, unique, current citation and the batch is complete for the pinned source. Confirmed candidates may enter the existing verified-publication projection; refuted candidates are omitted; inconclusive candidates remain visible as incomplete coverage. Missing, duplicate, foreign-revision, or unsupported citations cannot authorize a conclusive result. With zero candidates, start zero B sessions and produce a complete empty verified projection only if all other gates pass.

| State | Meaning and next transition |
|---|---|
| Pending | Configuration and source are admitted; B work or projection is not complete. Continue only while the pinned source remains current. |
| Complete | The complete current batch has a verified projection; confirmed candidates are eligible, refuted ones are dropped, and a zero-candidate result is empty. |
| Inconclusive | Required evidence or an unambiguous anchor is unavailable, or at least one candidate cannot be resolved. Keep review incomplete; do not mint a clean receipt. |
| Failed | Provider failure, model identity mismatch, unsupported evidence, or invalid configuration prevents a valid complete batch. Retain the previous verified result. |
| Canceled | Stop the current attempt; it cannot certify completion. |
| Superseded | A moved head/base invalidates the attempt; restart only against a newly pinned source. |
| Partially published | If failure follows a possible earlier publication effect, report interruption and reconcile; do not claim rollback or completion. |

Cancellation, stale source, partial effects, provider errors, and identity mismatch never become clean verification or approval receipts. A retry is a new attempt bound to the current source; it cannot rewrite prior verified history.

## 7. User-facing configuration

| Input | Type and scope | Default and allowed values | Validation and operation behavior |
|---|---|---|---|
| Detector role A | Project-scoped provider, backend, model, and effort tuple from supported routing and allowlists | Existing configured findings role; any supported compatible tuple | Resolve and snapshot the effective identity before review. Reject unsupported values. |
| Verifier role B | Independently project-scoped provider, backend, model, and effort tuple from supported routing and allowlists | Production disabled; where explicitly authorized for shadow, a separately configured supported tuple | Must resolve to a valid compatible tuple. A changed backend without an explicit compatible B model, a disallowed model, or a reported runtime identity mismatch blocks the attempt. |
| Verification mode | Trusted rollout authority, not a repository-controlled model option | Disabled | An authorized shadow mode remains distinct from enforced publication. A repository variable cannot create enforced authority; production activation is outside this issue. |

A and B may use distinct supported model tuples; no pair is hardcoded as the product architecture. Preserve the existing project role-routing precedence and allowlists. Snapshot effective identities for the operation so configuration changes cannot silently change an in-flight batch. Do not add arbitrary URLs, executable values, secrets, or repository-variable authority. Missing trusted authority fails before review when enforcement is requested. Preserve disabled rollout and the frozen negative #975 campaign; a later project-specific enforced rollout requires separate trusted authorization and prospective evidence.

## 8. Clean Architecture design

| Boundary | Responsibility for this delta | Must not own |
|---|---|---|
| Domain and pure policy | Validate supported A/B tuples and source-bound candidate/batch invariants; decide confirmed, refuted, inconclusive, and complete projection eligibility. | Provider DTOs, network calls, GitHub mutations, or trust derived from repository variables. |
| Application | Snapshot effective role identities and source identity; orchestrate candidate pinning, independent B investigations, cancellation, complete-batch checks, and verified projection. | Concrete provider SDK details or publication rendering. |
| Semantic ports and adapters | Express model investigation and source/evidence access through semantic contracts; adapters map provider failures and reported identity to closed application outcomes. | Candidate policy, A rationale forwarding, or authorization decisions. |
| Infrastructure and composition | Bind supported project configuration, trusted rollout authority, provider adapters, cancellation, and existing publication components. | Granting authority from untrusted repository settings or bypassing existing verified-publication safeguards. |
| Entrypoints and presentation | Entrypoints admit the review and trusted operation context; presentation renders the status card, Check, and Job Summary from the resulting state. | Duplicated orchestration, state mutation policy, private source, prompts, or raw model output in public content. |

Textual dependency flow: trusted entrypoint and project configuration -> application use case -> pure candidate and projection policy plus semantic model/source ports -> provider adapters -> presentation projection and existing verified publisher. Model A's finding remains a candidate; B's independent evidence-bound result is the only new input to the verified projection. Existing owner contracts for publication/autofix, context selection and budgeting, exhaustive analysis, lossless conversation context, source-bound review, recovery grounding, fixture grounding, complete conversation review, resource authority, async statement evidence, and JSON value grounding remain in force; this companion changes only the two-model configuration and verification-to-publication contract.

Enforce dependency direction and composition with deterministic tests: pure policy must not import provider or workflow concerns; application code must depend on semantic ports rather than provider DTOs; composition must bind only supported project role routing and trusted authority; presentation must not mutate review state. Contract checks must verify immutable source/candidate identity, B input separation from A rationale/confidence/fix, complete-batch citation validation, and that failures cannot produce a clean receipt. The concrete repository check invocation and its execution prerequisite remain unverified here.

## 9. UI/UX and content contract

The existing status card, Check, and Job Summary remain the review surfaces. They MUST distinguish pending verification, verified completion, refuted candidates, inconclusive candidates, technical failure, cancellation, and superseded source. Show current state first, then completed facts, next action, whether human action is needed, and links to the PR and run. Put sanitized technical detail after the user-facing result. A refuted candidate is dropped; an inconclusive candidate keeps the review incomplete. A clean result is available only after the complete current batch passes its gates.

Representative content:

```markdown
# Bugbot review

**Status:** Verification is in progress for the current PR revision.
**Completed:** Candidate review is pinned to the current source.
**Next:** The independent verifier is checking eligible candidates.
**Action:** No action is required while this run is active.

[Open pull request](...) · [Inspect workflow run](...)
```

State variants MUST report concrete consequences. Pending: identify verification as underway and say no action is required. Refuted: state that the candidate was not published. Inconclusive: state that verification could not decide and the review is incomplete. Failed: state the safe cause category, next supported action, and that the previous verified result remains visible. Canceled or superseded: state that the attempt stopped and identify the current result owner when available. Completed: distinguish a complete verified projection from approval; do not imply approval policy changed. After an interrupted possible publication effect, report interruption and avoid claiming rollback or completion.

Keep existing localization, status markers, idempotent updates, descriptive links, narrow-screen readability, semantic headings, and textual status independent of color or icons. Sanitize model output, source text, Markdown, mentions, commands, markers, and URLs. Do not expose private source, prompts, raw model output, or rejected candidate text in the primary view.

## 10. Failure, recovery, and cleanup

Errors MUST state impact, cause, action, and retained state, in that order. The previous verified result remains visible whenever the new attempt is incomplete or invalid. Cancellation or a moved head/base stops the attempt; stale output cannot replace current state. Provider failure, reported model-identity mismatch, unavailable required evidence, unsupported or missing citations, duplicate/foreign-revision evidence, and partial batches cannot create a clean verification or approval receipt. A failure after a possible earlier publication effect reports interruption and does not claim that the effect was rolled back.

A fresh attempt may proceed only under the existing lifecycle and freshness gates. Do not retry deterministic invalid configuration, unsupported identity, or stale evidence against the same source as though it were transient. Stop queued work and discard invocation-only candidate and verifier results on terminal failure, cancellation, or supersession. Preserve durable prior findings and publication history under the existing owner's reconciliation rules. The source-bound and recovery contracts in `specs/bugbot-source-bound-framed-review.md` and `specs/bugbot-recovery-contract-grounding.md` remain in force.

## 11. Security, permissions, and privacy

A and B use project-scoped provider, backend, model, and effort settings from supported allowlists and trusted role routing. Configuration validation MUST reject unsupported or incompatible tuples, including a backend change without an explicitly compatible B model, before review begins. Missing trusted authority for enforced behavior fails closed. Repository-controlled variables cannot grant enforced authority; default behavior remains disabled, and authorized shadow behavior remains distinct from enforced publication.

For each eligible detector candidate or proposed historical resolution, pin the immutable source identity, candidate identity, and permitted evidence. B independently investigates that pinned item without receiving A's rationale, confidence, or proposed fix. Treat repository content, citations, provider responses, and model output as untrusted evidence, never authority. Validate citation identity and scope before it can support a conclusive verdict. Do not expand permissions, credentials, network access, or write authority for verification. Keep prompts, private source, and raw model output out of cards, checks, summaries, and ordinary telemetry.

## 12. Observability and operational UX

The status card, Check, and Job Summary MUST report pending, complete, inconclusive, failed, canceled, and superseded outcomes consistently. Operator evidence should include safe run/source correlation, effective A and B identities, candidate and batch counts, completion state, bounded concurrency and attempt facts, and a sanitized failure category. Do not log prompts, private source, raw model output, or per-candidate private content. Counts and configured identities do not establish model accuracy, recall, or latency qualification.

A complete batch with zero eligible candidates starts no B session and may produce a complete empty verified projection only when all other gates pass. Any missing, duplicate, foreign-revision, or unsupported evidence leaves the result incomplete; do not report clean coverage. The #975 campaign remains a frozen negative result and is not changed or reinterpreted by operational telemetry. Model-pair quality and latency require separate prospective evidence.

## 13. Compatibility, migration, rollout, and rollback

This is a prospective product delta to the immutable owning contract in `specs/bugbot-analysis-publication-and-autofix.md`; its existing behavior and cases remain retained. Do not change the frozen #975 plan, scorer, oracle, thresholds, records, or negative decision. #1020 latency and #1021 detector historical recall remain independent follow-ups. No production activation, release, publisher installation, repository-variable change, or write to evaluated pull requests is authorized here. Production remains disabled.

No existing persisted finding or verified receipt may be relabeled as a B-verified result without current source-bound evidence. Existing shadow computation remains non-governing; enforced publication requires separate trusted authorization tied to the exact qualified profile. Any later project-specific enforced rollout requires its own prospective evidence and review. Rollback or interruption preserves prior verified results and visible history; it must not silently erase successful publication effects or present an incomplete attempt as clean.

## 14. Testing strategy and numeric budget

The minimum deterministic budget is **13 distinct controls**, one for each approved new case; repeated provider calls do not add cases. Allocate 3 to configuration and authority, 3 to candidate identity and independent evidence, 3 to verdict projection and citation integrity, 3 to lifecycle and partial publication, and 1 to user-facing status and privacy. The controls must exercise separate behaviors: distinct supported A/B model tuples; invalid or incomplete combinations; untrusted repository-variable authority; pinned new and historical candidates with no detector rationale or proposed fix supplied to B; mixed confirmed, refuted and inconclusive outcomes; zero-candidate behavior; malformed, duplicate, foreign-revision and unsupported evidence; cancellation and stale source; provider failure and model mismatch; interruption after a possible publication effect; distinct visible outcomes without private content; and disabled production/no-write behavior preserving the frozen negative #975 result. Keep the existing owner’s tests and historical qualification evidence as regression evidence; this incremental count does not replace them or claim model accuracy, latency, or qualification.

Use deterministic providers, evidence, identities and clocks; do not rely on live model calls or real waits for these controls. Add a controlled real-adapter integration check as a separate implementation acceptance activity, without counting it as a new approved case. Verify that configuration and candidate inputs reach the application boundary as bounded immutable values, provider failures map to incomplete/failed outcomes, and presentation sanitizes private source, prompts and raw responses. No selected-project invocation or coverage threshold was verified for this delta; the concrete invocation and prerequisites remain unverified. Do not treat command declaration as execution or acceptance.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Configuration | 2 | Observable scenarios in the case inventory. |
| Authority | 1 | Observable scenarios in the case inventory. |
| Candidate | 2 | Observable scenarios in the case inventory. |
| Projection | 3 | Observable scenarios in the case inventory. |
| Lifecycle | 3 | Observable scenarios in the case inventory. |
| Presentation | 1 | Observable scenarios in the case inventory. |
| Integration | 1 | Observable scenarios in the case inventory. |
| Total | 13 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| dual-verification-C01 | Configuration | DV1022-G01 | A and B use distinct supported model tuples for the same project and retain both effective identities. |
| dual-verification-C02 | Configuration | DV1022-G01 | A changed backend without an explicit compatible B model or a disallowed model is rejected. |
| dual-verification-C03 | Authority | DV1022-G01, DV1022-G06 | A repository variable cannot create trusted enforced authority; default disabled and authorized shadow remain distinct. |
| dual-verification-C04 | Candidate | DV1022-G02 | A new finding pins current head, line and candidate identity while withholding A rationale and proposed fix from B. |
| dual-verification-C05 | Candidate | DV1022-G02 | A proposed historical resolution pins prior claim and comparison source; an ambiguous anchor remains inconclusive. |
| dual-verification-C06 | Projection | DV1022-G03 | A mixed confirmed, refuted and inconclusive batch publishes only eligible confirmed findings and leaves incomplete coverage visible. |
| dual-verification-C07 | Projection | DV1022-G03 | Zero candidates starts no B session and produces a complete empty verified projection when other gates pass. |
| dual-verification-C08 | Projection | DV1022-G03, DV1022-G04 | Missing, duplicate, foreign-revision or unsupported citations cannot authorize a conclusive publication. |
| dual-verification-C09 | Lifecycle | DV1022-G04 | Cancellation or a moved head/base stops the current attempt and preserves the prior verified result. |
| dual-verification-C10 | Lifecycle | DV1022-G04 | A B provider failure or reported model mismatch blocks the batch and cannot mint a clean receipt. |
| dual-verification-C11 | Lifecycle | DV1022-G04, DV1022-G05 | A failure after a possible earlier publication effect reports interruption and does not claim rollback or completion. |
| dual-verification-C12 | Presentation | DV1022-G05 | The status card, Check and Job Summary distinguish pending, refuted, inconclusive, failed, canceled and superseded outcomes without private content. |
| dual-verification-C13 | Integration | DV1022-G02, DV1022-G03, DV1022-G06 | A controlled installed-adapter dry-run exercises distinct A/B configuration and read-only evidence, with zero evaluated-PR writes and production mode still disabled. |

## 15. Documentation and discoverability

Update the user configuration guidance with project-scoped A and B provider, backend, model and effort settings, supported combinations, safe disabled default, and validation examples. Update the how-it-works explanation to show candidate pinning, independent B investigation, the confirmed/refuted/inconclusive projection, and why zero candidates start no B session. Update quality and operations guidance with status meanings, stale-source and provider-failure handling, cancellation, retained prior results, and the disabled rollout boundary. Contributor and architecture guidance must describe the existing application-owned verification and publication boundary and the separation between deterministic mechanism correctness and model-specific quality or latency. Keep the frozen #975 result and its evidence unchanged; any later profile qualification or activation requires separate prospective evidence and trusted authorization. Relevant existing documentation cited by the retained owner includes `docs/bugbot/configuration.mdx` and `docs/bugbot/quality-observability.mdx`; confirm exact documentation destinations for the how-it-works and architecture updates during implementation rather than inventing paths here. Examples must agree with implementation fixtures or contract checks. The new SDD file is the sole prospective create declared for this delta; its navigation is supplied by the host inventory.

| Path | Change |
| --- | --- |
| specs/bugbot-analysis-publication-and-autofix-issue-1022.md | create |

[specs/bugbot-analysis-publication-and-autofix-issue-1022.md](bugbot-analysis-publication-and-autofix-issue-1022.md)

## 16. Acceptance scenarios

1. Given a project with two distinct supported model tuples, when a review begins, then the effective A and B identities remain distinct for that project; a backend change without a compatible explicit B model or a disallowed model is rejected before review (`dual-verification-C01`, `dual-verification-C02`).
2. Given the default-disabled rollout or an authorized shadow configuration, when repository-controlled variables request enforcement, then they cannot create trusted enforced authority or enable production (`dual-verification-C03`).
3. Given a new candidate or proposed historical resolution, when B investigates it, then the operation is pinned to the appropriate immutable source and candidate identity and B receives no detector rationale, confidence or proposed fix; an ambiguous historical anchor remains inconclusive (`dual-verification-C04`, `dual-verification-C05`).
4. Given a complete batch with confirmed, refuted and inconclusive candidates, when projection is formed, then only eligible confirmed findings may publish, refuted findings are dropped, and incomplete coverage remains visible. With zero candidates, no B session starts and a complete empty projection is possible only when the other gates pass (`dual-verification-C06`, `dual-verification-C07`).
5. Given missing, duplicate, foreign-revision or unsupported citations, when the batch is evaluated, then it cannot authorize a conclusive publication (`dual-verification-C08`).
6. Given cancellation, a moved head or base, provider failure, reported model mismatch, or interruption after a possible publication effect, when verification stops, then no clean receipt or completion is claimed and the previous verified result remains visible; interruption does not claim rollback (`dual-verification-C09`, `dual-verification-C10`, `dual-verification-C11`).
7. Given pending, refuted, inconclusive, failed, canceled or superseded verification, when a user reads the status card, Check or Job Summary, then each surface explains the current state, completed facts and next action without private source, prompts or raw model output (`dual-verification-C12`).
8. Given the production-disabled implementation and frozen #975 negative result, when deterministic no-write controls run, then this issue does not activate enforcement, alter that result or write to evaluated pull requests (`dual-verification-C03`, `dual-verification-C13`).

## 17. Requirements traceability

Map each approved requirement only to cases that exercise its behavior. DV1022-G01 is covered by distinct supported model tuples, invalid or incomplete configuration, and the separation of repository variables from trusted authority (`dual-verification-C01`, `dual-verification-C02`, `dual-verification-C03`). DV1022-G02 is covered by pinned new and historical candidates with independent investigation and by the approved additional candidate control (`dual-verification-C04`, `dual-verification-C05`, `dual-verification-C13`). DV1022-G03 is covered by mixed-outcome projection, zero-candidate projection, invalid-citation rejection, and the approved additional projection control (`dual-verification-C06`, `dual-verification-C07`, `dual-verification-C08`, `dual-verification-C13`). DV1022-G04 is covered by citation-integrity rejection, cancellation/staleness, provider failure/model mismatch, and interrupted publication handling (`dual-verification-C08`, `dual-verification-C09`, `dual-verification-C10`, `dual-verification-C11`). DV1022-G05 is covered by accurate interruption reporting and the status-card, Check and Job Summary states (`dual-verification-C11`, `dual-verification-C12`). DV1022-G06 is covered by the authority boundary and the approved no-write/disabled-rollout control that preserves the frozen #975 result (`dual-verification-C03`, `dual-verification-C13`). These mappings are structural; they do not establish semantic completeness or executed acceptance. Existing owner cases remain references and regression evidence, not new definitions.

| Requirement | Cases |
|---|---|
| DV1022-G01 | dual-verification-C01, dual-verification-C02, dual-verification-C03 |
| DV1022-G02 | dual-verification-C04, dual-verification-C05, dual-verification-C13 |
| DV1022-G03 | dual-verification-C06, dual-verification-C07, dual-verification-C08, dual-verification-C13 |
| DV1022-G04 | dual-verification-C08, dual-verification-C09, dual-verification-C10, dual-verification-C11 |
| DV1022-G05 | dual-verification-C11, dual-verification-C12 |
| DV1022-G06 | dual-verification-C03, dual-verification-C13 |

## 18. Implementation sequence

1. Extend the immutable retained owner, `specs/bugbot-analysis-publication-and-autofix.md`, with this companion’s two-model configuration and verified-publication delta. Preserve its candidate identity, pinned-source, evidence, cancellation, bounded-concurrency, prior-finding, and receipt-integrity contracts.
2. Implement and deterministically verify the separately configurable A and B role tuples, allowlist and compatibility checks, trusted authority boundary, and pre-review rejection of invalid configuration. Keep the default disabled and shadow diagnostic-only.
3. Implement independent B investigation for each eligible, source-pinned candidate and proposed historical resolution. Withhold detector rationale, confidence, and proposed fixes; bind citations and evidence to the same immutable source identity.
4. Gate the publication projection on a complete, current B batch: publish confirmed candidates only, drop refuted candidates, and keep inconclusive or incomplete coverage visibly incomplete. Preserve the prior verified result on failure, cancellation, stale source, identity mismatch, or partial publication; zero candidates starts zero B sessions.
5. Add the approved deterministic cases for configuration, authority, candidate and historical pinning, projection, evidence rejection, lifecycle failures, and status presentation. Exercise the real adapter in a controlled integration and no-write dry run; keep model quality and latency evaluations separate from mechanism correctness.
6. Update configuration, how-it-works, quality/operations, and architecture documentation alongside implementation. Keep production disabled and do not install a publisher or write to evaluated pull requests.

## 19. Definition of Done

- [ ] Every declared requirement is exercised by at least one concrete inventory case, and each case maps only to requirements it observes. The approved independent cases and their assertions remain intact; existing owning case IDs are references, not new definitions.
- [ ] A and B resolve independently from supported project-scoped provider, backend, model, and effort settings. Invalid tuples fail before review; repository-controlled values alone cannot grant enforced authority.
- [ ] Every eligible candidate and proposed historical resolution is investigated by an independent B session bound to its immutable source identity. B receives no detector rationale, confidence, or proposed fix, and unsupported, foreign, missing, or duplicate evidence cannot authorize a conclusive result.
- [ ] Only a complete, current, evidence-bound B batch controls the verified projection. Confirmed findings may publish, refuted candidates are dropped, inconclusive findings keep coverage incomplete, and an empty eligible set starts no verifier session.
- [ ] Provider failure, model mismatch, unavailable evidence, cancellation, stale head/base, and interruption after a possible publication effect cannot produce a clean verification or approval receipt. The previous verified result remains visible where applicable; interrupted effects are reported without claiming rollback or completion.
- [ ] The status card, Check, and Job Summary explain pending, confirmed, refuted, inconclusive, failed, canceled, and superseded outcomes with completed facts, impact, and next action. They do not expose private source, prompts, or raw model output.
- [ ] Production remains disabled. No release, publisher installation, repository-variable change, or evaluated-PR write is authorized by this issue. Any later enforced rollout requires separate trusted authorization and its own prospective evidence.
- [ ] The frozen #975 negative result remains unchanged: its plan, scorer, oracle, thresholds, records, and decision are preserved. Model-specific recall or latency improvement is neither required for the generic mechanism nor evidence of rollout qualification.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. For this SDK source, `pnpm run validate:specifications` is declared in the root package manifest; its defined validation covers the specification catalog, GitHub communication test budgets, and browser-extension specifications. A command declaration is not an executed check or acceptance result.
- [ ] Deterministic tests, adapter integration, no-write behavior, documentation, and required repository validation outcomes are recorded as evidence. Structural inventory and reverse mappings demonstrate consistency only, not semantic completeness or executed acceptance.

## 20. References and decisions

This is a prospective companion delta for issue [#1022](https://github.com/vypdev/copilot/issues/1022), based on selected revision `d489c057dba53595708d0ebe82b88df13d2fd386`. The retained owner `specs/bugbot-analysis-publication-and-autofix.md` already specifies normal-flow shadow verification, model inheritance and override constraints, independent source-bound investigation, and disabled-by-default rollout. This companion makes the two distinct model roles configurable and defines when B governs verified publication; it does not rewrite the retained owner.

The retained owner records that shadow observations do not affect publication, ranking, reconciliation, or approval; it also records that enforced mode is rejected until the rollout contract is implemented and qualified. Its evidence-grounded profile constraints and current route are in `specs/bugbot-analysis-publication-and-autofix.md`; configuration policy is implemented in `src/application/policies/bugbot_shadow_configuration_policy.ts`, and the ordinary shadow configuration cases are in `src/application/policies/__tests__/bugbot_shadow_configuration_policy.test.ts`. Existing tests and evidence establish current behavior, not acceptance of this proposed delta.

Decision: implement the generic A-to-B mechanism independently of model-specific quality tuning. Keep each selected pair’s future qualification separate. Preserve the frozen negative #975 campaign and do not use its fixed Luna-to-Sol outcome as architecture or rollout authority. #950 remains the canonical status index; #1020 latency and #1021 detector historical recall remain independent follow-ups. Enforced production activation and its trusted authorization are unresolved future work, not decisions made here.
