# Reduce Bugbot shadow investigation latency while preserving complete evidence

- Status: Draft
- Catalog capability: bugbot-analysis-and-autofix

## 1. Executive summary

This companion delta specifies a bounded investigation into the latency of Bugbot’s Luna→Sol/xhigh shadow verifier. The frozen #975 paired full-review campaign did not qualify that profile: added p95 was 486,697 ms against the registered 90,000 ms maximum. The proposal targets repeated interaction cost while preserving complete evidence, exact revision binding, and the existing verification and integrity controls. Production verification remains disabled. No implementation or performance improvement is presumed by this specification.

## 2. Problem, current behavior, and evidence

The retained #975 measurement at implementation `c119a4eb7a312db4d187709c54623edcc1782e43` records 42 latency observations, `observedAddedP95Ms: 486697`, `latency: false`, and zero evaluated-PR write attempts. Across 42 measured slots, the verifier made 109 turns. The three S2 slots used 12–17 turns and 42–62 broker evidence requests each, with 486.7–630.7 seconds of verification time; S1 reached 317.4 and 354.9 seconds when a candidate was present. A single turn took up to 204.9 seconds. These are aggregate measurements from private records; this delta does not reproduce or expose raw source, model messages, session token counts, or credentials. The records are referenced by issue #975 and the canonical #950 index.

The observed latency motivates testing whether a continuation design can reduce repeated conversation context while retaining all material evidence. Immutable receipts are one candidate mechanism, not an accepted design absent controlled comparison. Continuation and context recovery must preserve exact ranges and their bindings to candidate, operation, repository, and revision. Missing evidence must remain inconclusive; elapsed time, turns, reads, and tokens cannot terminate the investigation. Provider failure and explicit cancellation must be handled distinctly from completion. Forged or stale evidence must fail closed, and verification must remain read-only with respect to SCM writes.

An independent aggregate calculation over the retained S2 turn records found 19,618–25,508 session-output tokens per slot. The fastest observed turn in each slot delivered 47.8–48.9 output tokens per second. At those observed rates, the same output volume alone would take about 410–522 seconds, before any input or broker time. Provider speed is not a fixed lower bound, but this makes input compaction alone an insufficient causal hypothesis for the 90-second target. A diagnostic must measure turns, output-token volume, evidence completeness and wall time together; reducing only repeated input is not acceptance.

A diagnostic comparison must use an independently pinned, same-fixture native runtime and retain both outcomes. It is not qualification. Any changed implementation requires a new committed preregistration and a fresh pass of the unchanged 174-case detector corpus before paired measurement. Qualification then requires all unchanged 42-slot gates, including added p95 at most 90,000 ms; a diagnostic experiment or skipped verification cannot count as a latency improvement. The independent historical-baseline reproduction failure must also be resolved before claiming qualification. These are proposed gates; this delta records no rerun or acceptance result.

## 3. Actors, surfaces, and terminology

The verifier is the Luna→Sol/xhigh shadow analysis operating on a candidate at an exact repository revision. Evidence ranges are source or conversation material used to ground that analysis; a receipt is a recoverable, integrity-checked reference to such evidence. A context transition or recovery restores the candidate and available receipts so previously delivered ranges remain recallable and citable. An investigation is complete only on supported completion, actual provider failure, or explicit cancellation. Inconclusive denotes insufficient decisive evidence and must not be presented as confirmed or clean.

The operator-facing status surface reports safe aggregate progress, evidence counts, latency, and the actual blocked reason, with an appropriate next action. It must not expose raw source, private model messages, secrets, or personal data. Private #975 records support only the aggregate measurements stated here.

## 4. Goals, non-goals, and fixed invariants

Goals are to reduce repeated conversation cost through a causally demonstrated continuation mechanism; keep every evidence range and receipt recoverable and bound to the exact candidate, operation, repository, and revision across continuation and recovery; preserve completion semantics, citation grounding, cancellation, integrity checks, provider-failure handling, and read-only isolation; and provide safe aggregate operator status. The controlled diagnostic must retain both outcomes, while qualification remains subject to a fresh preregistration, the unchanged 174-case corpus, and all unchanged 42-slot gates, including added p95 at most 90,000 ms. These acceptance constraints do not assert that any experiment or gate has passed.

The investigation remains open until supported completion, an actual provider failure, or explicit cancellation. No time, turn, token, or read limit may truncate it; incomplete evidence cannot produce a clean result. A changed implementation must not be qualified by a diagnostic alone. Cancellation must stop the owned provider operation and descendants and record interruption. Forged evidence, stale source, malformed or failed provider turns, and missing decisive evidence must fail closed or produce an explicit inconclusive outcome. Verification grants no SCM write authority and must never publish or resolve a finding from an incomplete investigation. Preserve Luna→Sol/xhigh and the 90,000 ms criterion.

This delta adds the latency and continuation work to the existing owner `specs/bugbot-analysis-publication-and-autofix.md`, which remains authoritative for its retained contract and cases. It does not replace existing owning contracts, claim a verified implementation, or authorize enabling production shadow verification.

| Requirement | Behavior |
| --- | --- |
| LAT1020-01 | A verifier investigation remains open until supported completion, an actual provider failure, or explicit cancellation; elapsed time, turns, reads and tokens never truncate it. |
| LAT1020-02 | Every evidence range and receipt remains recoverable and bound to the exact candidate, operation, repository and revision across provider continuation or context recovery. |
| LAT1020-03 | The provider continuation reduces repeated conversation cost through a demonstrated causal mechanism without omitting material evidence or changing Luna→Sol/xhigh. |
| LAT1020-04 | Cancellation, provider failure, forged evidence and stale source fail closed; the verifier retains no SCM write authority and never converts an incomplete investigation into a clean result. |
| LAT1020-05 | A changed implementation is freshly preregistered, passes the same 174-case corpus, then meets all unchanged 42-slot gates including added p95 at most 90,000 ms; a diagnostic experiment alone is not qualification. |
| LAT1020-06 | Operator status reports safe aggregate progress, evidence counts, latency and the actual blocked reason without exposing raw source, model messages, secrets or personal data. |

## 5. Current versus proposed product journey

The retained contract in `specs/bugbot-analysis-publication-and-autofix.md` continues to own finding identity, evidence completeness, publication, and autofix behavior. This companion changes only the latency follow-up for the read-only Luna→Sol/xhigh shadow verifier.

| Stage | Current journey | Proposed journey | Operator effect |
|---|---|---|---|
| Admission | A shadow investigation examines a candidate against exact-head evidence; the reported #975 campaign used 109 verifier turns across 42 measured slots and recorded an added p95 of 486,697 ms. | Keep the same candidate, repository, revision, model profile, and evidence obligations while evaluating a causal reduction in repeated conversation cost. | A slow investigation remains pending; elapsed time, turns, reads, and tokens do not terminate it. |
| Evidence and continuation | Repeated conversation context contributes to interaction cost; the issue reports long S2 investigations with 12–17 turns and 42–62 broker evidence requests. | Preserve every material evidence range and receipt in a form that can be recalled after continuation or context recovery, bound to its candidate, operation, repository, and revision. | Operators can distinguish retained evidence from missing or rejected evidence without receiving raw source or model messages. |
| Outcome | Shadow results remain isolated from authoritative publication and approval. | Publish a completed shadow outcome only after supported completion and final evidence validation; otherwise report failure, cancellation, or inconclusive status explicitly. | No incomplete investigation becomes a clean result or authorizes a write. |
| Qualification | Production verification remains disabled. | First demonstrate the proposed context-cost mechanism in a pinned same-fixture diagnostic; only a changed implementation with a new committed preregistration may enter the unchanged 174-case corpus and 42-slot qualification. | Diagnostic evidence is not qualification; the added p95 limit remains 90,000 ms and all existing gates remain in force. |

Text equivalent: admit the exact candidate and revision → continue without discarding evidence → validate a terminal result or retain a truthful blocked outcome → separately qualify a changed implementation under the unchanged gates. A latency improvement that skips verification, loses evidence, or changes Luna→Sol/xhigh is not an acceptable outcome. The reported measurements and campaign identity are issue-provided context: https://github.com/vypdev/copilot/issues/1020.

## 6. Functional behavior and state model

### Investigation lifecycle

1. Admission snapshots the candidate, operation, repository, revision, and Luna→Sol/xhigh profile. The verifier retains its read-only boundary and begins with the evidence available for that exact scope.
2. Each provider continuation may reduce repeated conversation cost only through a demonstrated causal mechanism. Every material evidence range and receipt remains recoverable and cited against the same scope. A context transition must not silently discard prior evidence.
3. The investigation remains open while admissible evidence or supported continuation remains. Elapsed time, turns, reads, and tokens are observational metrics, never truncation limits.
4. Before producing a verdict, validate evidence completeness and binding. A missing decisive range produces a specific inconclusive outcome; a receipt bound to another candidate, operation, repository, or revision is rejected.
5. Supported completion can produce a completed shadow summary only after final citation validation. A provider failure, malformed turn, explicit cancellation, or integrity failure is recorded as such and cannot publish or resolve a finding. Cancellation stops the owned provider operation and its descendants and records interruption.
6. The verifier has no SCM write authority. Instrumented verification must observe zero SCM writer calls throughout the investigation.

| State | Meaning and allowed transition | Retained facts and next action |
|---|---|---|
| Pending/continuing | Evidence is being gathered or the provider is continuing; may continue or reach an explicit terminal event. | Show safe aggregate progress and evidence counts. No operator action is needed while progress is supported. |
| Context recovery | The provider context must be restored; resume only with the same candidate and available bound receipts. | Preserve evidence identity and scope. If required evidence cannot be restored, transition to inconclusive. |
| Completed | Supported completion and final evidence validation succeeded. | Report the verified outcome and aggregate latency/evidence metrics; retain shadow isolation. |
| Inconclusive | Decisive evidence is missing or cannot be validated. | State the blocked reason and safe next action; never imply a clean result. |
| Failed | The provider or a turn failed or returned malformed data. | Keep provider failure distinct from completion; do not resolve or publish a finding. |
| Canceled | An explicit cancellation stopped the owned operation and descendants. | Record interruption and retained evidence; do not report completion. |

The native diagnostic compares the proposed context-cost mechanism against an independently pinned same-fixture baseline and retains both outcomes. It does not qualify a profile. Qualification requires a new committed preregistration, a passing unchanged 174-case corpus before the paired phase, and all unchanged 42-slot historical, paired, positive, integrity, and latency checks. The added p95 must be at most 90,000 ms. The independent historical-baseline reproduction failure must also be resolved before claiming qualification.

## 7. User-facing configuration

No user-facing configuration is introduced. The model profile remains Luna→Sol/xhigh, production verification remains disabled, and the verifier remains read-only. No elapsed-time, turn, token, or evidence-read limit may truncate an investigation. These invariants are not configurable.

The context-cost mechanism is an implementation decision to be demonstrated by the controlled native diagnostic, not a public setting or operator-selected mode. Any campaign parameters must be frozen in the new committed preregistration before measured calls; they do not create runtime overrides or weaken the existing gates.

## 8. Clean Architecture design

### Responsibilities and dependency direction

| Boundary | Responsibility for this delta | Must not do |
|---|---|---|
| Domain policy | Define terminal-event rules, evidence completeness, exact-scope receipt binding, and the rule that incomplete evidence cannot yield a clean result. | Import provider DTOs or infer completion from elapsed time, turn count, reads, or token use. |
| Application use case | Own investigation continuation, context recovery, final evidence validation, cancellation, and distinct completed/inconclusive/failed/canceled outcomes. | Drop evidence during continuation or grant SCM mutation authority. |
| Semantic ports | Express provider continuation, evidence receipt storage/retrieval, and owned-operation cancellation using narrow scope-bound contracts. | Expose model-specific transport structures as domain facts. |
| Provider and evidence adapters | Map provider responses and failures; persist and recover evidence ranges and receipts with candidate, operation, repository, and revision binding. | Treat malformed or foreign receipts as valid or relabel provider failure as completion. |
| Infrastructure and composition | Wire the existing verifier profile, read-only provider access, receipt persistence, cancellation ownership, and aggregate telemetry. | Enable production verification or supply SCM write capability to the verifier. |
| Presentation | Render safe aggregate status, evidence counts, latency, and the actual blocked reason. | Render raw source, model messages, secrets, or personal data, or decide verdicts. |

The application owns the investigation state and the association between each operation and its exact candidate scope. Receipt acceptance is a pure policy decision over that scope and evidence identity; adapters implement storage and provider operations. Context recovery restores the same scope and the available receipts before another turn is accepted. Explicit cancellation owns the provider operation and descendants. Presentation consumes a sanitized aggregate view and cannot mutate investigation state.

The concrete mechanism remains open until the native diagnostic demonstrates reduced repeated conversation cost while preserving complete evidence. The proposal must preserve dependency direction, exact revision binding, citation validation, cancellation, failure closure, and zero SCM writes. Deterministic controls cover continuation and receipt recall, recovery, cancellation, final citation validation, failure closure, and read-only isolation; the native comparison and separate corpus and paired qualification gates remain distinct evidence.

## 9. UI/UX and content contract

Retain the existing finding, check, and publication contract in `specs/bugbot-analysis-publication-and-autofix.md`. This delta adds operator-visible shadow-verification progress and latency context; it does not change the Luna→Sol/xhigh profile or treat skipped work as a successful review.

The status must distinguish pending, completed, inconclusive, failed, and canceled investigations. Show safe aggregate progress and evidence counts, the result’s completeness, and the next action. A completed status is allowed only after supported completion and final citation validation. Missing decisive evidence is inconclusive, never clean. On interruption or provider failure, retain the prior valid finding state and state plainly that the investigation did not complete.

Example: “Shadow verification is in progress. 18 evidence ranges are retained; the result is not final. No action is required.” A blocked summary identifies the actual reason and any available recovery action without exposing source text or model messages. A completed summary reports that verification completed and links to the existing review context. Keep the existing locale and fallback, descriptive links, accessible text status, and narrow-screen readability. `latency1020-C12` covers aggregate summaries for pending, failed, inconclusive, and completed states.

## 10. Failure, recovery, and cleanup

A verifier investigation remains open while admissible evidence may still be gathered. Elapsed time, turns, reads, and tokens are diagnostic measurements; none may truncate investigation or turn an incomplete result into a clean result. End only on supported completion, an actual provider failure, or explicit cancellation.

On continuation or context recovery, preserve the candidate and every available evidence receipt. Each range and receipt must remain recoverable and bound to the exact candidate, operation, repository, and revision. Reject a missing, malformed, stale, or foreign receipt before verdict publication. If decisive evidence is missing, report an inconclusive outcome and identify the bounded reason; do not infer a verdict. A malformed or failed provider turn cannot publish or resolve a finding.

Explicit cancellation stops the owned provider operation and its descendants and records interruption. A provider failure remains distinct from completion and cancellation; retain valid receipts for recovery where their bindings remain valid. No partial investigation may resolve findings or publish a clean result. The existing recovery and evidence-grounding owners remain in force, including `specs/bugbot-recovery-contract-grounding.md` and `specs/bugbot-lossless-conversation-context.md`.

## 11. Security, permissions, and privacy

Verification remains isolated and read-only with respect to source control. The verifier has no SCM write authority; an instrumented SCM writer must receive zero calls throughout verification. Preserve existing source trust boundaries, citation grounding, exact-revision freshness checks, and final citation validation defined by `specs/bugbot-analysis-publication-and-autofix.md` and the evidence-grounding owners.

Treat provider messages, source content, and receipts as untrusted. Validate receipt structure and exact candidate, operation, repository, and revision binding before accepting evidence or a verdict. Forged or stale evidence fails closed. Do not include raw source, model messages, secrets, or personal data in operator status, logs, or telemetry; expose only safe aggregate counts and bounded failure reasons.

## 12. Observability and operational UX

Report safe aggregate investigation progress, evidence-range and receipt counts, elapsed latency, outcome, and the actual blocked reason. Separate supported completion from provider failure, cancellation, and inconclusive evidence. Counts and timings describe observed work; they do not establish completeness or authorize a verdict. Do not expose raw source, model messages, secrets, or personal data. Preserve existing review-status and run navigation, without adding per-turn comments or notifications.

The supplied #975 campaign narrative reports 109 verifier turns across 42 measured slots, an added p95 of 486,697 ms against the unchanged 90,000 ms criterion, and zero evaluated-PR write attempts. It also reports high turn and evidence-request counts in S2. Treat these as aggregate retained-campaign claims, not a new measurement or evidence that this delta has been implemented. Any diagnostic comparison must retain both outcomes and use independently pinned, same-fixture inputs so the proposed reduction mechanism can be evaluated causally.

## 13. Compatibility, migration, rollout, and rollback

This is a companion delta to the immutable owning contract in `specs/bugbot-analysis-publication-and-autofix.md`; existing contracts and cases remain in force. It proposes no public configuration, persistence format, or change to the Luna→Sol/xhigh profile. The 90,000 ms added-p95 gate and the 174-case corpus remain unchanged. Production verification remains disabled unless the required qualification succeeds.

A diagnostic experiment alone does not qualify an implementation. Any changed implementation requires a new committed preregistration, a fresh PASS of the same 174-case corpus, and then all unchanged 42-slot gates, including the added-p95 maximum. The paired qualification retains its historical, paired, positive, integrity, and post-run latency checks; the independent historical-baseline failure must also be resolved before claiming qualification. Cancellation, incomplete evidence, provider failure, or skipped verification cannot count as a latency improvement.

Before publication, the specification must satisfy the required format; internal and cross-document consistency must be checked; and reciprocal catalog ownership, paths, and evidence must agree with the generated view. The concrete invocation and prerequisites for those checks are unverified in this selected source context. These outcomes do not assert that checks ran or that qualification passed.

## 14. Testing strategy and numeric budget

Require at least twelve distinct cases, counted once: eight deterministic controls for investigation continuation, evidence integrity and closure, provider recovery and failure, cancellation, and read-only isolation; one native diagnostic comparing the proposed context-cost mechanism; two qualification gates for preregistration/corpus and paired campaign; and one operator presentation case. The cases must preserve all delivered evidence ranges and receipts across continuation and recovery, bind them to candidate, operation, repository, and revision, and reject incomplete or forged evidence before any clean result. The diagnostic must use an independently pinned same-fixture comparison and retain both outcomes; it does not qualify a change. Qualification retains the unchanged 174-case corpus and all 42 slots, including the 14 subjects by three repetitions and each historical, paired, positive, integrity, and latency check. Preserve all unchanged coverage and quality gates; every modified coverable line must meet the owning contract’s coverage requirement. Use deterministic provider and SCM fakes for controls; the instrumented writer must show zero calls. Do not count repetitions, assertions, or an experiment as extra distinct cases or as executed evidence. The frozen #975 observations and the retained exact-head, source-bound, conversation, recovery, and fixture contracts remain authoritative in `specs/bugbot-analysis-publication-and-autofix.md`, `specs/bugbot-context-selection-and-budgeting.md`, `specs/bugbot-exhaustive-partitioned-analysis.md`, `specs/bugbot-lossless-conversation-context.md`, `specs/bugbot-source-bound-framed-review.md`, `specs/bugbot-recovery-contract-grounding.md`, and `specs/bugbot-fixture-value-grounding.md`.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Pure policy | 1 | Observable scenarios in the case inventory. |
| Continuation | 1 | Observable scenarios in the case inventory. |
| Evidence integrity | 1 | Observable scenarios in the case inventory. |
| Evidence closure | 1 | Observable scenarios in the case inventory. |
| Provider adapter | 2 | Observable scenarios in the case inventory. |
| Cancellation | 1 | Observable scenarios in the case inventory. |
| Security integration | 1 | Observable scenarios in the case inventory. |
| Native diagnostic | 1 | Observable scenarios in the case inventory. |
| Corpus qualification | 1 | Observable scenarios in the case inventory. |
| Paired qualification | 1 | Observable scenarios in the case inventory. |
| Presentation | 1 | Observable scenarios in the case inventory. |
| Total | 12 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| latency1020-C01 | Pure policy | LAT1020-01 | Given a long investigation with additional admissible evidence, continued turns remain allowed until a real terminal event. |
| latency1020-C02 | Continuation | LAT1020-02, LAT1020-03 | After a context transition, a previously delivered exact range can be recalled and cited without silently dropping it. |
| latency1020-C03 | Evidence integrity | LAT1020-02, LAT1020-04 | A receipt from another candidate, operation or revision is rejected before a verdict. |
| latency1020-C04 | Evidence closure | LAT1020-01, LAT1020-02 | Missing decisive evidence yields a specific inconclusive result, not a confirmed or clean result. |
| latency1020-C05 | Provider adapter | LAT1020-03, LAT1020-04 | Context recovery preserves the candidate and available receipts and handles a provider failure separately from completion. |
| latency1020-C06 | Cancellation | LAT1020-01, LAT1020-04 | Explicit cancellation stops the owned provider operation and descendants and records interruption. |
| latency1020-C07 | Provider adapter | LAT1020-04 | A failed or malformed provider turn cannot publish or resolve a finding. |
| latency1020-C08 | Security integration | LAT1020-04 | An instrumented SCM writer receives zero calls throughout verification. |
| latency1020-C09 | Native diagnostic | LAT1020-03, LAT1020-05 | An independently pinned same-fixture comparison measures turns, input and output usage, evidence completeness, and wall time for the proposed context-cost mechanism and retains both outcomes. |
| latency1020-C10 | Corpus qualification | LAT1020-05 | A new committed preregistration and unchanged 174-case detector corpus pass before the paired phase starts. |
| latency1020-C11 | Paired qualification | LAT1020-05 | The 14 subjects by three repetitions satisfy every unchanged historical, paired, positive, integrity and post-run latency check. |
| latency1020-C12 | Presentation | LAT1020-06 | Pending, failed, inconclusive and completed summaries reveal aggregate metrics and next action without sensitive model or source content. |

## 15. Documentation and discoverability

Update the Bugbot user guidance in `docs/bugbot/detection.mdx` and operator guidance in `docs/bugbot/quality-observability.mdx` with the investigation’s pending, inconclusive, failed, canceled, and completed meanings; safe aggregate progress and evidence counts; latency reporting; and the next action when blocked. Explain that elapsed time, turns, reads, and tokens do not terminate investigation, that missing decisive evidence cannot yield a clean result, and that unchanged Luna→Sol/xhigh and qualification gates still apply. Keep raw source, model messages, secrets, and personal data out of operator output. Update the owning contract and reciprocal catalog evidence and generated view through the repository’s established publication process. Verify required format, internal and cross-document consistency, and agreement among reciprocal catalog ownership, paths, evidence, and generated view. The consumer project’s concrete validation invocation and prerequisites are unverified here; preserve these validation outcomes without inventing a command or claiming execution.

| Path | Change |
| --- | --- |
| specs/bugbot-analysis-publication-and-autofix-issue-1020.md | create |

[specs/bugbot-analysis-publication-and-autofix-issue-1020.md](bugbot-analysis-publication-and-autofix-issue-1020.md)

## 16. Acceptance scenarios

1. Given a long investigation with additional admissible evidence, continued turns remain available until supported completion, actual provider failure, or explicit cancellation; no elapsed-time, turn, read, or token limit truncates it (latency1020-C01).
2. Given a context transition, an exact previously delivered evidence range remains recallable and citable without silent loss; its receipt remains bound to the exact candidate, operation, repository, and revision across continuation or recovery (latency1020-C02).
3. Given a receipt from another candidate, operation, or revision, reject it before a verdict; if decisive evidence is missing, return a specific inconclusive outcome rather than confirmed or clean (latency1020-C03, latency1020-C04).
4. Given context recovery, preserve the candidate and available receipts; report provider failure separately from completion. A failed or malformed provider turn cannot publish or resolve a finding (latency1020-C05, latency1020-C07).
5. Given explicit cancellation, stop the owned provider operation and descendants and record interruption. Throughout verification, an instrumented SCM writer receives zero calls (latency1020-C06, latency1020-C08).
6. Given the pinned fixture, an independently pinned native comparison measures the proposed causal context-cost mechanism and retains both outcomes without asserting qualification (latency1020-C09).
7. Given a changed implementation, require a new committed preregistration and a passing unchanged 174-case detector corpus before paired measurement; then require every unchanged 42-slot gate, including added p95 at most 90,000 ms, to pass. A diagnostic experiment alone does not qualify the change (latency1020-C10, latency1020-C11).
8. Given pending, failed, inconclusive, or completed work, show safe aggregate progress, evidence counts, latency, and the actual blocked reason and next action without exposing raw source, model messages, secrets, or personal data (latency1020-C12).

## 17. Requirements traceability

LAT1020-01 is exercised by latency1020-C01, latency1020-C04, and latency1020-C06: continuation has no truncating limits, missing decisive evidence stays inconclusive, and explicit cancellation is terminal interruption.

LAT1020-02 is exercised by latency1020-C02, latency1020-C03, and latency1020-C04: exact evidence and receipts survive context transitions, foreign bindings are rejected, and missing evidence is not promoted.

LAT1020-03 is exercised by latency1020-C02, latency1020-C05, and latency1020-C09: continuation demonstrates receipt recall, recovery preserves candidate context, and the pinned native diagnostic measures the proposed cost mechanism while retaining both outcomes and Luna→Sol/xhigh.

LAT1020-04 is exercised by latency1020-C03, latency1020-C05, latency1020-C06, latency1020-C07, and latency1020-C08: forged or stale evidence, provider failure, malformed turns, cancellation, and SCM write attempts fail closed without converting incomplete work to clean.

LAT1020-05 is exercised by latency1020-C09, latency1020-C10, and latency1020-C11: the diagnostic is explicitly non-qualifying; a changed implementation requires committed preregistration and the unchanged 174-case PASS before all unchanged paired gates, including the added p95 limit, can qualify it.

LAT1020-06 is exercised by latency1020-C12: operator status exposes safe aggregate progress, evidence counts, latency, blocked reason, and next action without sensitive content.

| Requirement | Cases |
|---|---|
| LAT1020-01 | latency1020-C01, latency1020-C04, latency1020-C06 |
| LAT1020-02 | latency1020-C02, latency1020-C03, latency1020-C04 |
| LAT1020-03 | latency1020-C02, latency1020-C05, latency1020-C09 |
| LAT1020-04 | latency1020-C03, latency1020-C05, latency1020-C06, latency1020-C07, latency1020-C08 |
| LAT1020-05 | latency1020-C09, latency1020-C10, latency1020-C11 |
| LAT1020-06 | latency1020-C12 |

## 18. Implementation sequence

1. Define the continuation and immutable-receipt contracts, their exact candidate/operation/repository/revision binding, and the provider-failure, cancellation, and incomplete-evidence states. Keep Luna→Sol/xhigh and the verifier’s read-only authority fixed. Retain the existing lifecycle, evidence, and publication contracts in `specs/bugbot-analysis-publication-and-autofix.md` and the relevant evidence-selection and partitioning contracts in `specs/bugbot-context-selection-and-budgeting.md` and `specs/bugbot-exhaustive-partitioned-analysis.md`.
2. Implement the smallest causal change to repeated conversation cost, then add deterministic controls for continued investigation, exact-range recall across context recovery, receipt rejection, evidence closure, provider failures, explicit cancellation, and zero SCM writes. A latency or token limit must never truncate verification.
3. Run a separately pinned native diagnostic on the same fixture, preserving both outcomes and measuring the proposed mechanism. This diagnostic is not qualification. If implementation changes, commit a fresh preregistration and pass the unchanged 174-case corpus before starting any paired measurement.
4. Run the unchanged 14-subject, three-repetition paired qualification only after the corpus gate passes. Retain all attempts and outcomes; apply every unchanged historical, paired, positive-control, integrity, and latency gate, including added p95 ≤ 90,000 ms. Resolve the independent historical-baseline reproduction failure before any qualification claim.
5. Update operator-facing status and documentation, then complete specification, catalog, generated-view, documentation, Graphify, CI, and exact-head review gates. Do not treat a declared command, diagnostic result, or unstarted/skipped verification as a passing gate.

## 19. Definition of Done

- [ ] Every new requirement maps to at least one concrete case, and each case maps only to requirements it exercises; the inventory retains all twelve distinct supplied behaviors and the numeric minimum of twelve cases.
- [ ] Investigation remains open until supported completion, an actual provider failure, or explicit cancellation. Elapsed time, turns, reads, and tokens never truncate it; incomplete decisive evidence cannot produce a clean or confirmed result.
- [ ] Exact evidence ranges and receipts remain recoverable across continuation and context recovery and are bound to the candidate, operation, repository, and revision. Forged or stale receipts fail before verdict publication.
- [ ] A controlled same-fixture comparison demonstrates the causal context-cost reduction while preserving material evidence and Luna→Sol/xhigh. Both diagnostic outcomes are retained; the diagnostic alone does not qualify the profile.
- [ ] Cancellation stops the owned provider operation and descendants and records interruption. Provider failure or malformed turns fail closed. An instrumented SCM writer receives zero calls, and incomplete investigation never becomes a clean result.
- [ ] For changed implementation, a new committed preregistration precedes measurement; the unchanged 174-case corpus passes before paired measurement; all 42 slots (14 subjects × three repetitions) meet every unchanged historical, paired, positive-control, integrity, and post-run latency check, including added p95 ≤ 90,000 ms. A diagnostic experiment, skipped verification, or old result cannot substitute.
- [ ] Pending, failed, inconclusive, and completed operator summaries report safe aggregate progress, evidence counts, latency, the actual blocked reason, and next action without raw source, model messages, secrets, or personal data.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The repository's `pnpm run validate:specifications` has passed for this amended draft; this structural check does not establish a causal mechanism or product acceptance. Regenerate the catalog if its metadata changes.
- [ ] Documentation, catalog evidence, generated artifacts, Graphify, CI, and exact-head review are complete. No declaration or command name is reported as execution, a passing check, campaign result, or product acceptance.

## 20. References and decisions

- Issue #1020, “Reduce Bugbot shadow investigation latency while preserving complete evidence,” supplies the requested problem statement, measurements, and acceptance constraints: https://github.com/vypdev/copilot/issues/1020. Its reported #975 figures and private evidence are issue-provided context, not measurements performed for this draft.
- The retained owning contract is `specs/bugbot-analysis-publication-and-autofix.md`; relevant existing context and partitioning owners are `specs/bugbot-context-selection-and-budgeting.md` and `specs/bugbot-exhaustive-partitioned-analysis.md`. This companion specifies only the latency follow-up and does not replace their contracts or cases.
- The Action generated the initial draft from source revision `d489c057dba53595708d0ebe82b88df13d2fd386`. The amended draft passed `pnpm run validate:specifications`; no implementation, native diagnostic, corpus rerun, or paired rerun is implied.
- The causal mechanism remains an implementation decision. Immutable receipts are a candidate design, not an accepted implementation; controlled evidence must establish that any chosen mechanism reduces repeated conversation cost without losing evidence. The independent historical-baseline reproduction failure remains a separate prerequisite to a qualification claim.
- The retained S2 aggregate shows that unchanged output-token volume would exceed the 90-second target even at the fastest observed per-turn output rate. Input-only compaction is therefore not selected as the correction. A proposed mechanism must also reduce unnecessary turns or output work while retaining exact evidence and verdict quality; the native diagnostic decides whether it actually does so.
- Production verification remains disabled. This specification grants no campaign execution, write authority, release, or activation.
