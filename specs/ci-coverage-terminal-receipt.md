# CI coverage can fail without a terminal test receipt

- Status: Draft
- Catalog capability: execution-lifecycle

## 1. Executive summary

This companion specification defines a bounded terminal receipt for the `test:coverage` command in the existing `CI / Tests and coverage` job. The same-job Job Summary reports the exact run, attempt, and head; a safe phase and command label; elapsed time; and only the child exit code or signal directly observed. If no child result was observed, it says `unknown`. The receipt preserves the command’s original failure or cancellation, does not retry, and excludes raw output and sensitive diagnostic data. It complements the existing `execution-lifecycle` contract without replacing its owners.

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Maintainers need to distinguish a failed coverage command’s observed terminal result from a run where the child result was never observed. Without a bounded receipt, a completed job may provide no terminal test outcome or actionable phase while leaving the cause unresolved.

### 2.2 Current behavior

Issue [#1307](https://github.com/vypdev/copilot/issues/1307) reports that the first `CI / Tests and coverage` attempt for PR #1306 ended in failure without a terminal Jest summary, explicit child-process exit or signal, actionable failure category, or diagnostic artifact. The issue identifies run `52065277465`, attempt `1`, job `160987342409`, and head `bfc866a1d7a1b64fbb52ea004a4474797cd79b2b`. This is an observed intermittent failure, not a deterministic reproduction. Its cause is unknown; the evidence establishes neither a product regression nor a runner failure.

The selected workflow defines the coverage job and runs `pnpm run test:coverage` in its “Run tests with coverage” step in `.github/workflows/ci_check.yml`. The selected `package.json` declares that script as a chain beginning with Jest coverage and continuing through coverage and acceptance validators and extension tests. These declarations establish the command and chain, not that any particular child result is currently captured into a terminal receipt. The workflow’s later `CI Check` job reports the coverage job result in its Summary; that aggregate result does not itself identify the child exit or signal.

### 2.3 Evidence

The incident facts above are from the issue’s linked archived run and stated report; no cause is inferred. Source declarations are `.github/workflows/ci_check.yml` and `package.json`. The broader result-publication and sanitized-failure invariants remain owned by `specs/execution-admission-queue-and-publication.md` and `specs/execution-error-and-context-hardening.md`; this companion narrows the delta to the coverage job’s terminal evidence. Related issue #1266 retains broader opt-in diagnostics and live progress. Abrupt worker loss may prevent a same-job receipt from being written.

## 3. Actors, surfaces, and terminology

The **maintainer** inspects the GitHub Actions run and its Job Summary to understand the coverage command’s terminal evidence. The **coverage job** is the existing Linux `CI / Tests and coverage` job in `.github/workflows/ci_check.yml`; the **command chain** is the `test:coverage` package script and its declared steps. A **terminal receipt** is a bounded summary written in that same job, not a second archive of the command’s full output. **Observed terminal evidence** means only an exit code or signal directly reported by the child process; absent such observation, the receipt reports `unknown`. The native archived log remains the destination for detailed output.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Produce a bounded same-job Job Summary receipt for successful, failed, and canceled coverage runs. Identify the exact GitHub run, attempt, and head; safe phase and command label; elapsed time; and directly observed child exit code or signal. State `unknown` when the child result was not observed.
2. Preserve the command’s original nonzero result and cancellation outcome, including when receipt writing fails. Do not retry automatically.
3. Link the native archived log and keep the receipt free of raw output, environment, tokens, private cases, and model responses.

### 4.2 Non-goals

1. Broader opt-in diagnostics and live progress remain within #1266.
2. This change does not alter coverage thresholds, runner placement, permissions, approval decisions, or the coverage command’s product scope.
3. It does not claim that a same-job receipt can survive abrupt worker loss or establish the unknown cause of the reported incident.
4. It does not upload another copy of full logs.

### 4.3 Fixed product and safety invariants

1. The receipt MUST distinguish a directly observed exit code or signal from an unobserved child result; it MUST report the latter as `unknown` and MUST NOT infer a result from job status alone.
2. Receipt generation MUST NOT change the original command outcome, replace its nonzero result with a receipt-write failure, or trigger an automatic retry.
3. The receipt MUST be bounded and MUST NOT contain raw output, environment values, tokens, private cases, or model responses. Detailed output remains available through the native archived-log link.
4. The receipt MUST identify the exact run, attempt, and head so that evidence from another attempt or later same-head retry is not conflated with the observed run.

| Requirement | Behavior |
| --- | --- |
| SDD-I1307-U1-R1 | A failed coverage command produces a truthful, bounded terminal receipt that identifies the directly observed command exit or signal and phase while preserving the original failure. |
| SDD-I1307-U1-R2 | When child exit or signal evidence is unavailable, the receipt reports the result as unknown. |
| SDD-I1307-U1-R3 | Diagnostic artifacts exclude raw output, environment, tokens, private cases, and model responses. |

## 5. Current versus proposed product journey

The existing `coverage` job in `.github/workflows/ci_check.yml` runs `pnpm run test:coverage` after checkout and setup, then validates generated guidance and performs an advisory Codecov upload. The reported PR #1306 run ended with failure but its archived coverage log lacked a terminal Jest summary or directly observed child result; the cause remains unknown. This delta adds a bounded receipt to that same job and command chain. On completion, the same-job Job Summary reports the exact GitHub run, attempt and head, a safe phase and command label, elapsed time, and only the child exit code or signal observed by the job. It links the native archived log. The receipt supplements the existing log and job result; it does not diagnose the underlying test failure.

## 6. Functional behavior and state model

The receipt lifecycle follows the command without changing its outcome. A successful child result is recorded as observed success evidence. A nonzero exit or directly observed signal is recorded with its safe phase and the job retains the command’s failure or cancellation outcome. If the child result was not observed, the receipt says `unknown`; it must not infer a result from the enclosing job state. Receipt writing is best effort: if it fails, that failure must not replace the original nonzero command result or trigger an automatic retry. Cancellation preserves the original cancellation behavior and does not retry automatically. Abrupt worker loss can prevent the same-job receipt entirely. The receipt contains no raw output, environment, tokens, private cases, or model responses.

## 7. User-facing configuration

No user-facing configuration is introduced. Receipt behavior is fixed to the existing `CI / Tests and coverage` job and its `test:coverage` command chain. It does not change coverage thresholds, runner placement, permissions, or approval decisions. Broader opt-in diagnostics and live progress remain outside this delta and are covered by #1266.

## 8. Clean Architecture design

Keep receipt production within the existing CI workflow boundary: `.github/workflows/ci_check.yml` owns the job and command ordering, while the invoked package script is declared in `package.json` as `test:coverage`. The receipt adapter must distinguish directly observed child exit or signal evidence from unknown evidence and serialize only the bounded allowlisted fields. It must not pass command output, environment values, credentials, private test cases, or model responses into the summary. Preserve the command’s exit and cancellation semantics even when receipt publication fails; do not retry either the command or receipt automatically. Acceptance must exercise success, nonzero exit, directly observed signal, cancellation, missing child result, receipt-write failure, exact run/attempt/head identity, and sensitive-data exclusion. The specification remains a proposal; these criteria do not claim implementation or executed acceptance.

## 9. UI/UX and content contract

The `CI / Tests and coverage` Job Summary is the primary receipt surface. It MUST put the outcome and impact first, then the directly observed terminal evidence, and then a descriptive link to the native archived log. The receipt is bounded and identifies the exact GitHub run, attempt, and head, a safe phase and command label, elapsed time, and only the exit code or signal directly observed from the child. If no child result was observed, it says `unknown`; it does not infer a result from the enclosing job state.

Representative receipt:

```markdown
## Coverage command receipt

**Status:** Coverage command failed.
**Impact:** The original command failure is preserved; no automatic retry occurred.
**Command:** `test:coverage`
**Phase:** Test execution
**Observed result:** Exit code 1
**Elapsed:** 00:42
**Run:** [GitHub Actions run, attempt 1](<native run URL>) · Head `0123456789abcdef`
**Archived log:** [View the native coverage log](<native log URL>)
```

The values above illustrate content only. Rendering MUST use actual run identity and observed evidence, safe labels, and valid descriptive native links. A successful command retains its success result. Cancellation remains cancellation. Receipt-write failure MUST be distinguishable from command outcome and MUST NOT replace it. The summary uses semantic headings and text, remains readable at narrow widths and in light/dark themes, and does not rely on color or icons to convey status. Localization follows the existing CI surface conventions; exact locale support and fallback for this summary remain to be confirmed against the retained owner.

## 10. Failure, recovery, and cleanup

| Failure or partial state | User impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| Coverage child exits nonzero | Job remains failed with the original command result | Directly observed exit code, safe phase and command label, elapsed time, run identity, and native log link when receipt writing succeeds | No | Inspect the native archived log to diagnose the failure | Do not upload a second full-log copy |
| Child directly reports a signal or is cancelled | Original cancellation or failure behavior remains visible | Record only the directly observed signal; otherwise report unknown | No | Inspect the run and native log | No extra artifact |
| Child result is not observed | Receipt cannot claim a terminal child outcome | `unknown`, with available safe phase and run identity | No | Inspect the native run; do not infer a child result from job status | No extra artifact |
| Receipt writing fails | Receipt may be missing, but the command result remains authoritative | Original nonzero result or cancellation is preserved | No | Inspect the native archived log and workflow failure | Do not mask the command result or retry automatically |
| Worker is lost abruptly | Same-job receipt may never be written | Native run and archived log may remain available; receipt absence is not evidence of success | No | Inspect native run evidence; classify child result as unknown if unobserved | No secondary log upload |

Errors and summaries state impact, observed cause or uncertainty, the inspection action, and retained state. Receipt failure never implies that the command succeeded or changes an already established command outcome.

## 11. Security, permissions, and privacy

The receipt MUST contain only bounded, safe metadata: exact run, attempt, and head identity; safe phase and command labels; elapsed time; and directly observed exit code or signal, or `unknown`. It MUST exclude raw output, environment values, tokens, private cases, and model responses. The native archived log is linked for authorized inspection; its contents are not copied into a new artifact or summary. Labels and links MUST be generated from trusted workflow context and fixed safe values, not interpolated from child output. Existing workflow permissions remain unchanged. The receipt is diagnostic evidence only and MUST NOT grant authority, alter approval decisions, or change coverage thresholds or runner placement.

## 12. Observability and operational UX

The same-job Job Summary provides the bounded terminal receipt and links the native archived log. Its run, attempt, and head fields let maintainers distinguish retries and correlate the receipt with the exact execution. The child exit code or signal is included only when directly observed; otherwise the summary says `unknown`. Elapsed time and safe phase identify where execution ended without exposing command output. No second full-log artifact, broad diagnostic bundle, live-progress surface, or automatic retry is added. Abrupt worker loss can prevent the summary receipt, so operators use the native run and archived log and do not treat a missing receipt as success.

## 13. Compatibility, migration, rollout, and rollback

This delta is limited to the existing `CI / Tests and coverage` job and its `test:coverage` command chain. Existing execution-lifecycle behavior remains owned by `specs/execution-admission-queue-and-publication.md`, `specs/execution-error-and-context-hardening.md`, `specs/execution-boundary-closure-audit.md`, `specs/push-and-single-action-context-hardening.md`, and `specs/early-issue-event-admission.md`; this companion adds the coverage terminal-receipt contract without replacing those owners.

No configuration, permission, runner-placement, threshold, or approval change is introduced. Existing and in-flight runs are not retroactively given a receipt. A later run may produce one under the updated job contract; a missing receipt remains an unknown child result. Rollback removes the receipt behavior while preserving the original coverage command and its result semantics. Broader opt-in diagnostics and live progress remain outside this issue and are tracked by #1266.

## 14. Testing strategy and numeric budget

Use the existing project test and documentation validation approach where its selected-source invocation is verified. For the new receipt behavior, cover at least eight independent outcomes: successful command, nonzero exit, directly observed signal, cancellation, unavailable child result, receipt-write failure, exact run/attempt/head identity, and exclusion of sensitive diagnostic data. Keep the bounded receipt in the same CI job and link the native archived log. Do not retry automatically or change the coverage command’s original result. A receipt-write failure must not mask that result. Treat abrupt worker loss as a documented limit that can prevent receipt creation. The concrete project validation invocation and its prerequisites remain unverified in this draft; command names or claims of execution require selected-source evidence.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| terminal receipt | 4 | Observable scenarios in the case inventory. |
| execution-lifecycle | 8 | Observable scenarios in the case inventory. |
| Total | 12 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory1-C01 | terminal receipt | SDD-I1307-U1-R1 | A successful coverage command completes without changing its success result. |
| inventory1-C02 | terminal receipt | SDD-I1307-U1-R1, SDD-I1307-U1-R3 | A failed coverage command records its directly observed exit or signal and phase, preserves the original failure, and emits no prohibited diagnostic data. |
| inventory1-C03 | terminal receipt | SDD-I1307-U1-R1 | A cancelled coverage command preserves the cancellation outcome and reports directly observed terminal evidence. |
| inventory1-C04 | terminal receipt | SDD-I1307-U1-R2 | A coverage command with no observed child result reports the exit or signal as unknown. |
| inventory3-C01 | execution-lifecycle | SDD-I1307-U1-R1 | A successful test:coverage child produces a same-job bounded Job Summary receipt with the observed exit code and elapsed time. |
| inventory3-C02 | execution-lifecycle | SDD-I1307-U1-R1 | A nonzero test:coverage child produces a receipt with its directly observed nonzero exit code, and the job preserves that result. |
| inventory3-C03 | execution-lifecycle | SDD-I1307-U1-R1 | When the child process directly reports a signal, the receipt records that observed signal and the job preserves cancellation or failure behavior. |
| inventory3-C04 | execution-lifecycle | SDD-I1307-U1-R2 | When the job is cancelled, it does not retry automatically or change the original command outcome. |
| inventory3-C05 | execution-lifecycle | SDD-I1307-U1-R1 | When the child result was not observed, the receipt records the result as unknown. |
| inventory3-C06 | execution-lifecycle | SDD-I1307-U1-R2 | When writing the receipt fails, the failure does not replace the command's original nonzero result or trigger an automatic retry. |
| inventory3-C07 | execution-lifecycle | SDD-I1307-U1-R1 | The receipt identifies the exact GitHub run, attempt, and head, with a safe phase and command label, and links the native archived log. |
| inventory3-C08 | execution-lifecycle | SDD-I1307-U1-R3 | The receipt excludes raw output, environment, tokens, private cases, and model responses; abrupt worker loss is documented as able to prevent the receipt. |

## 15. Documentation and discoverability

Update CI and recovery documentation together so maintainers can locate the same-job Job Summary receipt, understand its safe phase and command label, elapsed time, directly observed exit or signal, and `unknown` outcome, and follow its link to the native archived log. Explain that the receipt excludes raw output, environment, tokens, private cases, and model responses, and that abrupt worker loss can prevent it. Keep broader opt-in diagnostics and live progress in the related #1266 contract. The prospective document is `specs/ci-coverage-terminal-receipt.md`.

| Path | Change |
| --- | --- |
| specs/ci-coverage-terminal-receipt.md | create |

[specs/ci-coverage-terminal-receipt.md](ci-coverage-terminal-receipt.md)

## 16. Acceptance scenarios

The scenarios exercise successful completion without changing the command result; a nonzero child exit recorded while preserving the original failure; a directly observed signal with cancellation or failure behavior preserved; cancellation without automatic retry or altered outcome; and an unobserved child result represented as unknown. They also verify that receipt-write failure cannot replace the original nonzero result or trigger a retry, that the receipt identifies the exact GitHub run, attempt, and head with a safe phase and command label and links the native archived log, and that prohibited diagnostic data is excluded while the abrupt-worker-loss limitation is documented. Retained owner cases remain references; these scenarios add the bounded coverage receipt behavior.

## 17. Requirements traceability

The three new requirements map only to cases that demonstrate their behavior: truthful bounded terminal evidence and preservation of the command result; explicit unknown status when child evidence is unavailable; and exclusion of raw output, environment, tokens, private cases, and model responses. The success, nonzero, observed-signal, receipt-identity, and unknown-result scenarios exercise the first requirement where applicable; missing evidence also exercises the unknown-result requirement; the sensitive-data scenario exercises the exclusion requirement. Receipt-write failure and cancellation scenarios verify preservation and no-retry behavior as specified. Keep publication constraints in the owning invariant and existing validation evidence: the specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisites for those checks remain unverified.

| Requirement | Cases |
|---|---|
| SDD-I1307-U1-R1 | inventory1-C01, inventory1-C02, inventory1-C03, inventory3-C01, inventory3-C02, inventory3-C03, inventory3-C05, inventory3-C07 |
| SDD-I1307-U1-R2 | inventory1-C04, inventory3-C04, inventory3-C06 |
| SDD-I1307-U1-R3 | inventory1-C02, inventory3-C08 |

## 18. Implementation sequence

Implement the receipt within the existing `CI / Tests and coverage` job around its `test:coverage` command chain. Keep it in the same job and write a bounded GitHub Job Summary containing the exact run, attempt, and head identity; a safe phase and command label; elapsed time; and only the exit code or signal directly observed from the child. Report the result as `unknown` when the child result was not observed. Link the native archived log instead of copying it. Preserve the command’s original nonzero result and cancellation; do not retry automatically or change coverage thresholds, runner placement, permissions, or approval decisions. A receipt-write failure must not replace the command’s original nonzero result or trigger a retry. Document that abrupt worker loss can prevent the same-job receipt. Keep broader opt-in diagnostics and live progress in #1266. Update CI and recovery documentation together, with the receipt limited to the specified evidence and free of raw output, environment, tokens, private cases, and model responses.

## 19. Definition of Done

The coverage command’s success result remains unchanged. On failure, the receipt identifies the directly observed exit code or signal and phase while preserving the original failure; if no child result was observed, it says `unknown`. Cancellation remains intact, and no automatic retry occurs. The bounded same-job receipt includes exact run, attempt, and head identity, safe phase and command label, elapsed time, and a link to the native archived log. It contains no raw output, environment, tokens, private cases, or model responses. Receipt-write failure does not mask the command’s original nonzero result. Documentation states that abrupt worker loss can prevent a receipt. The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisites for these checks remain unverified.

## 20. References and decisions

Scope and rationale: [Issue #1307](https://github.com/vypdev/copilot/issues/1307) records a completed coverage job whose archived log lacked terminal child-result evidence and an actionable failure category; the cause remains unknown. Limit this delta to the existing `CI / Tests and coverage` job and `test:coverage` command chain. Retain the existing owning contracts and cases in `specs/execution-admission-queue-and-publication.md`, `specs/execution-error-and-context-hardening.md`, `specs/execution-boundary-closure-audit.md`, `specs/push-and-single-action-context-hardening.md`, and `specs/early-issue-event-admission.md`; this companion adds the bounded receipt behavior without rewriting them. Broader opt-in diagnostics and live progress remain with [Issue #1266](https://github.com/vypdev/copilot/issues/1266).

Decision: use a same-job bounded Job Summary receipt, preserve the original command outcome, and report only directly observed terminal evidence or `unknown`. Link the native archived log. Do not copy full logs or sensitive diagnostic data. The cited issue describes the observed run, not a deterministic reproduction or established product or runner cause. Concrete repository verification invocations and prerequisites were not established here.
