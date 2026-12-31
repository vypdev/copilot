# CI coverage can fail without a terminal test receipt

- Status: Implemented baseline via #1310; #1348 host-link correction merged via #1350, without a claimed live GHES receipt; #1366 signal-test portability merged via #1377, without a claimed live Windows run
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
| SDD-I1307-U1-R1 | The coverage job produces a bounded same-job receipt with exact run, attempt, head, safe phase and native-log link, recording only a directly observed exit or signal. It preserves the command's original success, failure or cancellation even if receipt writing fails, without an automatic retry. |
| SDD-I1307-U1-R2 | When child exit or signal evidence is unavailable, the receipt reports the result as unknown. |
| SDD-I1307-U1-R3 | Diagnostic artifacts exclude raw output, environment, tokens, private cases, and model responses. |

## 5. Current versus proposed product journey

The existing `coverage` job in `.github/workflows/ci_check.yml` runs `pnpm run test:coverage` after checkout and setup, then validates generated guidance and performs an advisory Codecov upload. The reported PR #1306 run ended with failure but its archived coverage log lacked a terminal Jest summary or directly observed child result; the cause remains unknown. This delta adds a bounded receipt to that same job and command chain. On completion, the same-job Job Summary reports the exact GitHub run, attempt and head, a safe phase and command label, elapsed time, and only the child exit code or signal observed by the job. It links the native archived log. The receipt supplements the existing log and job result; it does not diagnose the underlying test failure.

## 6. Functional behavior and state model

The receipt lifecycle follows the command without changing its outcome. A successful child result is recorded as observed success evidence. A nonzero exit or directly observed signal is recorded with its safe phase and the job retains the command’s failure or cancellation outcome. If the child result was not observed, the receipt says `unknown`; it must not infer a result from the enclosing job state. Receipt writing is best effort: if it fails, that failure must not replace the original nonzero command result or trigger an automatic retry. Cancellation preserves the original cancellation behavior and does not retry automatically. Signal handlers remain installed through receipt publication; if cancellation arrives after the command result was rendered, a bounded later-event line records it while preserving the original child observation. Failure to append that correction is reported separately from the original command result. Abrupt worker loss can prevent the same-job receipt entirely. The receipt contains no raw output, environment, tokens, private cases, or model responses.

## 7. User-facing configuration

No user-facing configuration is introduced. Receipt behavior is fixed to the existing `CI / Tests and coverage` job and its `test:coverage` command chain. It does not change coverage thresholds, runner placement, permissions, or approval decisions. Broader opt-in diagnostics and live progress remain outside this delta and are covered by #1266.

## 8. Clean Architecture design

The workflow `.github/workflows/ci_check.yml` owns the existing job and passes the actual PR source head separately from GitHub's PR merge SHA. The package script invokes `scripts/coverage-receipt-cli.cjs`; its adapter in `scripts/run-coverage-with-receipt.cjs` runs the five existing phases in order: Jest coverage, coverage budgets, setup acceptance, publisher acceptance, and extension tests. The pure `scripts/lib/coverage-receipt-policy.cjs` maps only a directly observed nonnegative safe-integer child exit or OS-known signal to a bounded view; a missing child result remains unknown. The receipt shows an observed exit code even above the POSIX 8-bit status range, while the parent maps any status that its platform cannot represent to a nonzero failure, preventing a wrapped false success. The adapter passes through child output to the existing native log, but never passes it to the policy or Job Summary. It writes the summary after the last completed phase, with a bounded later-event correction if cancellation arrives during publication, and returns the original nonzero result or cancellation even if summary writing fails. On Windows, the adapter launches the package-manager JavaScript CLI exposed by `pnpm run` through Node for the extension phase, avoiding direct execution of a `.cmd` shim; the POSIX command stays the same. The extension's existing package contract recognizes the exact new root entrypoint; root adapter tests preserve the five-phase sequence, and CI still calls `pnpm run test:coverage`. The summary is diagnostic UI, not an approval or Check authority.

```mermaid
flowchart LR
  A[CI coverage step] --> B[Five fixed phases]
  B --> C[Direct child result]
  C --> D[Bounded receipt policy]
  D --> E[Same-job Job Summary]
  C --> F[Original command outcome]
```

In text: the existing CI step runs the five declared phases; the direct child result feeds both the bounded receipt and the unchanged command outcome. The policy cannot read the child's stdout or stderr. The Job Summary link leads to GitHub's native run log. No phase or receipt failure retries a command.

## 9. UI/UX and content contract

The `CI / Tests and coverage` Job Summary is the primary receipt surface. It MUST put the outcome and impact first, then the directly observed terminal evidence, and then a descriptive link to the native archived log. The receipt is bounded and identifies the exact GitHub run, attempt, and head, a safe phase and command label, elapsed time, and only the exit code or signal directly observed from the child. If no child result was observed, it says `unknown`; it does not infer a result from the enclosing job state.

Representative receipt:

```markdown
## Coverage command receipt

**Status:** Failed
**Impact:** The original command failure is retained; no automatic retry occurred.
**Command:** `test:coverage`
**Phase:** Jest coverage
**Observed child result:** Exit code 1
**Elapsed:** 42 s
**Run:** [Run 12345, attempt 2](https://github.com/vypdev/copilot/actions/runs/12345/attempts/2) · Head `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`
**Archived log:** [Open the native GitHub Actions log](https://github.com/vypdev/copilot/actions/runs/12345/attempts/2)
```

The values above illustrate content only. Rendering MUST use actual run identity and observed evidence, safe labels, and valid descriptive native links. A successful command retains its success result. Cancellation remains cancellation. Receipt-write failure MUST be distinguishable from command outcome and MUST NOT replace it. The summary uses semantic headings and text, remains readable at narrow widths and in light/dark themes, and does not rely on color or icons to convey status. This repository's CI receipt uses fixed English copy, consistent with the named CI steps; there is no locale input or fallback selected by PR content.

## 10. Failure, recovery, and cleanup

| Failure or partial state | User impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| Coverage child exits nonzero | Job remains failed with the original command result | Directly observed exit code, safe phase and command label, elapsed time, run identity, and native log link when receipt writing succeeds | No | Inspect the native archived log to diagnose the failure | Do not upload a second full-log copy |
| Child directly reports a signal or is cancelled | Original cancellation or failure behavior remains visible | Record only the directly observed signal; otherwise report unknown; a signal received during summary publication gets a bounded later-event correction when possible | No | Inspect the run and native log | No extra artifact |
| Child result is not observed | Receipt cannot claim a terminal child outcome | `unknown`, with available safe phase and run identity | No | Inspect the native run; do not infer a child result from job status | No extra artifact |
| Receipt writing fails | Receipt may be missing, but the command result remains authoritative | Original nonzero result or cancellation is preserved | No | Inspect the native archived log and workflow failure | Do not mask the command result or retry automatically |
| Worker is lost abruptly | Same-job receipt may never be written | Native run and archived log may remain available; receipt absence is not evidence of success | No | Inspect native run evidence; classify child result as unknown if unobserved | No secondary log upload |

Errors and summaries state impact, observed cause or uncertainty, the inspection action, and retained state. Receipt failure never implies that the command succeeded or changes an already established command outcome.

## 11. Security, permissions, and privacy

The receipt MUST contain only bounded, safe metadata: exact run, attempt, and head identity; safe phase and command labels; elapsed time; and directly observed exit code or signal, or `unknown`. It MUST exclude raw output, environment values, tokens, private cases, and model responses. The native archived log is linked for authorized inspection; its contents are not copied into a new artifact or summary. Labels are fixed; repository, run, attempt and PR source head are validated before constructing a link. Invalid identity yields an explicit unavailable field and no external URL. The workflow retains its existing read-only job permission and runner placement. Since this CI job executes PR code, the summary is diagnostic evidence only and MUST NOT grant authority, alter approval decisions, or replace a protected Check.

## 12. Observability and operational UX

The same-job Job Summary provides the bounded terminal receipt and links the native archived log. Its run, attempt, and head fields let maintainers distinguish retries and correlate the receipt with the exact execution. The child exit code or signal is included only when directly observed; otherwise the summary says `unknown`. Elapsed time and safe phase identify where execution ended without exposing command output. No second full-log artifact, broad diagnostic bundle, live-progress surface, or automatic retry is added. Abrupt worker loss can prevent the summary receipt, so operators use the native run and archived log and do not treat a missing receipt as success.

## 13. Compatibility, migration, rollout, and rollback

This delta is limited to the existing `CI / Tests and coverage` job and its `test:coverage` command chain. Existing execution-lifecycle behavior remains owned by `specs/execution-admission-queue-and-publication.md`, `specs/execution-error-and-context-hardening.md`, `specs/execution-boundary-closure-audit.md`, `specs/push-and-single-action-context-hardening.md`, and `specs/early-issue-event-admission.md`; this companion adds the coverage terminal-receipt contract without replacing those owners.

No configuration, permission, runner-placement, threshold, or approval change is introduced. Existing and in-flight runs are not retroactively given a receipt. A later run may produce one under the updated job contract; a missing receipt remains an unknown child result. Rollback removes the receipt behavior while preserving the original coverage command and its result semantics. Broader opt-in diagnostics and live progress remain outside this issue and are tracked by #1266.

## 14. Testing strategy and numeric budget

The selected repository declares `pnpm run test:coverage`, `pnpm run validate:workflows`, `pnpm run validate:specifications`, `pnpm run validate:documentation`, and `pnpm run typecheck`; `pnpm install --frozen-lockfile` provisions the pinned dependencies. For the new receipt behavior, cover at least eight independent outcomes: successful command, nonzero exit, directly observed signal, cancellation, unavailable child result, receipt-write failure, exact run/attempt/head identity, and exclusion of sensitive diagnostic data. Keep the bounded receipt in the same CI job and link the native archived log. Do not retry automatically or change the coverage command’s original result. A receipt-write failure must not mask that result. Treat abrupt worker loss as a documented limit that can prevent receipt creation. The local focused suite has 24 passing cases, including cancellation during receipt publication, failed correction, the Windows package-manager CLI path, and an observed wide exit that must never wrap into a successful parent status. On 2026-12-27 the exact final local coverage chain passed: 1,004 Jest suites, 22,268 passing tests and 35 configured skips, followed by 5,291 passing extension tests. Typecheck, workflow, documentation and specification validators also passed. The first restricted local coverage run failed three loopback-dependent suites with `EPERM`; the first elevated run passed Jest but failed extension integration because its package contract still required the old script. Those failures remain negative evidence; a passing rerun does not erase them. On head `562728e170468dc2ef94ff6fc58498b5b43befcf`, remote CI Check and coverage passed and the live same-job Job Summary receipt was verified, while Copilot / Review failed with one inline finding. On the later head `ee5d3af50ede0c2541ecade328422cba2d6f9b76`, CI Check and coverage passed and the live receipt was verified again, while Review failed with another inline finding. Codecov updated its public coverage comment. Both Review failures remain negative evidence; final-head remote checks and receipt remain pending. Global Jest coverage thresholds in `jest.config.js` remain in force.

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
| inventory3-C04 | execution-lifecycle | SDD-I1307-U1-R1 | When the job is cancelled, it does not retry automatically or change the original command outcome. |
| inventory3-C05 | execution-lifecycle | SDD-I1307-U1-R2 | When the child result was not observed, the receipt records the result as unknown. |
| inventory3-C06 | execution-lifecycle | SDD-I1307-U1-R1 | When writing the receipt fails, the failure does not replace the command's original nonzero result or trigger an automatic retry. |
| inventory3-C07 | execution-lifecycle | SDD-I1307-U1-R1 | The receipt identifies the exact GitHub run, attempt, and head, with a safe phase and command label, and links the native archived log. |
| inventory3-C08 | execution-lifecycle | SDD-I1307-U1-R3 | The receipt excludes raw output, environment, tokens, private cases, and model responses; abrupt worker loss is documented as able to prevent the receipt. |

## 15. Documentation and discoverability

Update CI and recovery documentation together so maintainers can locate the same-job Job Summary receipt, understand its safe phase and command label, elapsed time, directly observed exit or signal, and `unknown` outcome, and follow its link to the native archived log. Explain that the receipt excludes raw output, environment, tokens, private cases, and model responses, and that abrupt worker loss can prevent it. Keep broader opt-in diagnostics and live progress in the related #1266 contract. This companion document is `specs/ci-coverage-terminal-receipt.md`.

| Path | Change |
| --- | --- |
| specs/ci-coverage-terminal-receipt.md and catalog | define the bounded contract and evidence ownership |
| .github/workflows/ci_check.yml and package.json | pass the PR source head and preserve the five-phase coverage chain |
| scripts/coverage-receipt-cli.cjs and scripts/run-coverage-with-receipt.cjs | invoke and observe the command chain without copying output |
| scripts/lib/coverage-receipt-policy.cjs | render only allowlisted, validated facts |
| src/tooling/__tests__/coverage_receipt.test.ts | exercise result, signal, cancellation, unknown, publication and identity cases |
| extension/tooling/package_contract.mts and extension/test/integration/package.test.ts | recognize only the reviewed root coverage entrypoint and reject command drift |
| docs/development/testing.mdx and docs/development/release-process.mdx | explain receipt, native logs, limits and recovery |

[specs/ci-coverage-terminal-receipt.md](ci-coverage-terminal-receipt.md)

## 16. Acceptance scenarios

The scenarios exercise successful completion without changing the command result; a nonzero child exit recorded while preserving the original failure; a directly observed signal with cancellation or failure behavior preserved; cancellation without automatic retry or altered outcome; and an unobserved child result represented as unknown. They also verify that receipt-write failure cannot replace the original nonzero result or trigger a retry, that the receipt identifies the exact GitHub run, attempt, and head with a safe phase and command label and links the native archived log, and that prohibited diagnostic data is excluded while the abrupt-worker-loss limitation is documented. Retained owner cases remain references; these scenarios add the bounded coverage receipt behavior.

## 17. Requirements traceability

The three new requirements map only to cases that demonstrate their behavior: truthful bounded terminal evidence and preservation of the command result; explicit unknown status when child evidence is unavailable; and exclusion of raw output, environment, tokens, private cases, and model responses. The success, nonzero, observed-signal and receipt-identity scenarios exercise the first requirement. Cancellation and receipt-write failure also exercise its preservation and no-retry clause. The two missing-child-result scenarios exercise only the unknown-result requirement; the sensitive-data scenario exercises the exclusion requirement. The repository's Jest, specification, workflow, documentation and typecheck commands provide executable gates; exact-head CI and a real Job Summary remain required before this rollout is considered verified.

| Requirement | Cases |
|---|---|
| SDD-I1307-U1-R1 | inventory1-C01, inventory1-C02, inventory1-C03, inventory3-C01, inventory3-C02, inventory3-C03, inventory3-C04, inventory3-C06, inventory3-C07 |
| SDD-I1307-U1-R2 | inventory1-C04, inventory3-C05 |
| SDD-I1307-U1-R3 | inventory1-C02, inventory3-C08 |

## 18. Implementation sequence

Implement the receipt within the existing `CI / Tests and coverage` job around its `test:coverage` command chain. Keep it in the same job and write a bounded GitHub Job Summary containing the exact run, attempt, and head identity; a safe phase and command label; elapsed time; and only the exit code or signal directly observed from the child. Report the result as `unknown` when the child result was not observed. Link the native archived log instead of copying it. Preserve the command’s original nonzero result and cancellation; do not retry automatically or change coverage thresholds, runner placement, permissions, or approval decisions. A receipt-write failure must not replace the command’s original nonzero result or trigger a retry. Document that abrupt worker loss can prevent the same-job receipt. Keep broader opt-in diagnostics and live progress in #1266. Update CI and recovery documentation together, with the receipt limited to the specified evidence and free of raw output, environment, tokens, private cases, and model responses.

## 19. Definition of Done

The coverage command’s success result remains unchanged. On failure, the receipt identifies the directly observed exit code or signal and phase while preserving the original failure; if no child result was observed, it says `unknown`. Cancellation remains intact, and no automatic retry occurs. The bounded same-job receipt includes exact run, attempt, and head identity, safe phase and command label, elapsed time, and a link to the native archived log. It contains no raw output, environment, tokens, private cases, or model responses. Receipt-write failure does not mask the command’s original nonzero result. Documentation states that abrupt worker loss can prevent a receipt. The complete coverage chain, local hook, specification and documentation validators, exact-head CI, Codecov, Review, and live same-job Job Summary must all be checked before declaring this implementation complete; the initial #1306 failure remains historical evidence.

## 20. References and decisions

Scope and rationale: [Issue #1307](https://github.com/vypdev/copilot/issues/1307) records a completed coverage job whose archived log lacked terminal child-result evidence and an actionable failure category; the cause remains unknown. Limit this delta to the existing `CI / Tests and coverage` job and `test:coverage` command chain. Retain the existing owning contracts and cases in `specs/execution-admission-queue-and-publication.md`, `specs/execution-error-and-context-hardening.md`, `specs/execution-boundary-closure-audit.md`, `specs/push-and-single-action-context-hardening.md`, and `specs/early-issue-event-admission.md`; this companion adds the bounded receipt behavior without rewriting them. Broader opt-in diagnostics and live progress remain with [Issue #1266](https://github.com/vypdev/copilot/issues/1266).

Decision: use a same-job bounded Job Summary receipt, preserve the original command outcome, and report only directly observed terminal evidence or `unknown`. Link the native archived log. Do not copy full logs or sensitive diagnostic data. The cited issue describes the observed run, not a deterministic reproduction or established product or runner cause. Verification uses the repository's declared `pnpm` commands and exact-head GitHub checks; a candidate-side local run cannot prove the live Job Summary on its own.

### Host-aware native run links — #1348 (2026-12-30)

**Observed source defect and status.** The baseline was integrated through
[PR #1310](https://github.com/vypdev/copilot/pull/1310) as
`e1d884dec325fed376cab2192193d043812cc090`. The earlier Review failures
and pending-state prose in section 14 describe that historical candidate; they
are not rewritten as successes. Its renderer currently hardcodes
`https://github.com` for both native links, so a GitHub Enterprise Server job
with otherwise valid run identity points to the wrong host. This defect is
demonstrated by source and a failing synthetic renderer test; no live GHES run
is claimed. #1348 changes only link construction, not terminal evidence,
command outcome, runner placement, permissions, thresholds, or approval.

**Required behavior and boundary.** GitHub documents `GITHUB_SERVER_URL` as
the server base used with `GITHUB_REPOSITORY` and `GITHUB_RUN_ID` to form a
workflow URL. The adapter MUST pass that job-provided value into the pure
receipt policy. The policy MUST accept only a bounded HTTPS origin without
userinfo, control characters, path, query or fragment; it MUST use the same
validated origin for the run and archived-log links. A missing or invalid
origin MUST omit both native links and show the existing “Run identity
unavailable” and current-job-page fallback. It MUST NOT guess github.com or
render the untrusted origin. The observed child result, exact run/attempt/head,
same-job summary and original command result remain under the previous
contract. There is no user Variable, default host, migration or new artifact.

```mermaid
flowchart LR
  A[Actions server URL] --> B[Validate HTTPS origin]
  B -->|valid| C[One origin for run and log links]
  B -->|missing or invalid| D[Omit links; use current job page]
  C --> E[Bounded same-job receipt]
  D --> E
```

In text: the server origin is validated before either link is made. Valid
GitHub Cloud and GHES origins share the same run identity and point to their
own host. Missing or unsafe origins leave both links out while preserving the
status and observed child result. A representative GHES receipt uses
`https://github.enterprise.example/vypdev/copilot/actions/runs/12345/attempts/2`
for both links; an invalid origin instead shows “Run identity unavailable in
this step” and “Use the current GitHub Actions job page.” These examples are
synthetic. The existing semantic headings, English text, narrow-width reading,
bounded comment budget and no-color dependency continue unchanged. No
human UX evidence is needed for this link-only correction.

**Architecture, security and operations.** `run-coverage-with-receipt.cjs`
remains the environment adapter; `coverage-receipt-policy.cjs` remains the
pure renderer and sole validator of run-link inputs. Neither layer receives
child stdout/stderr. Invalid origin handling cannot change the exit status,
retry, cancellation or summary-write behavior. The diagnostic summary is not
an approval authority. Existing in-flight runs retain their old receipt;
new runs use the new renderer after the reviewed code reaches CI. Rollback
restores the older links, so an operator facing an invalid origin should use
the current job page instead of treating a missing link as a missing test.

**Incremental test budget: four behavior groups.** One Cloud control retains
the correct native run link; one GHES case proves both links share its origin;
one table of unsafe and missing origins proves both links are omitted without
echoing input; one adapter case proves `GITHUB_SERVER_URL` reaches the policy.
The unsafe table includes insecure scheme, credentials, path, query, fragment,
control characters and empty input. Existing exit/signal/cancellation and
receipt-write tests remain mandatory. Focused tests, specification/catalog and
documentation validation, the full hook, complete coverage and exact-head
remote CI/Review are required. A live GHES job is outside the available
evidence; do not claim one from synthetic tests.

**Acceptance and traceability.** Given a valid Cloud or GHES origin with valid
run identity, both links use that origin and the exact run/attempt/head.
Given an unsafe or absent origin, neither link renders and the fallback is
visible without changing status. Given a failing coverage child, the adapter
passes the job origin while preserving its nonzero exit. These scenarios map
to `src/tooling/__tests__/coverage_receipt.test.ts`, the two scripts above,
`docs/development/testing.mdx` and `docs/development/release-process.mdx`.
The generated catalog must reflect the updated owning SDD. Completion also
requires a new live same-job receipt on the final head; it does not require
uploading a full-log artifact. Primary source: [GitHub Actions default
variables](https://docs.github.com/en/actions/reference/workflows-and-actions/variables).

## 21. Portable host signal tests — #1366 (2026-12-30)

The receipt policy accepts signal names present in the running host's
`os.constants.signals` and reports other names as `unknown`. A previous test
expected `SIGPIPE` unconditionally, which is not an invariant of every
supported host. A test failure on a host without that name must not motivate
expanding the production allowlist or inventing a child signal. The earlier
unpublished promotion Review remains failed historical evidence.

```mermaid
flowchart LR
  C[Observed child result] --> H{Signal in host map?}
  H -->|Yes| S[Record known signal and retain failure]
  H -->|No| U[Report unknown; retain failed validation]
```

In text: only an actually observed signal that the host recognizes appears
as a named signal in the bounded receipt. An unsupported name remains unknown;
neither case grants approval or changes the original command outcome. The
portable tests choose a signal available on the current host and independently
exercise a limited synthetic signal map with a known and absent name. They do
not claim a live Windows CI run from a mock.

**Incremental budget: three controls.** Verify host-known signal
classification, host-known signal exit mapping and receipt text, and a
limited-map case that classifies an absent `SIGPIPE` as unknown in both policy
and receipt. Existing cancellation, nonzero exit, unknown result, privacy and
same-job receipt controls remain mandatory. No production script, workflow,
runner, permission, threshold or configuration variable changes. Update the
testing guide and catalog scope together. Require focused tests, the full
hook, documentation and specification validators, exact-head CI, coverage and
Review before merge. A live Windows run remains a separate validation if
available; absence of one must be stated rather than inferred from these
deterministic tests.

## 22. Requirement traceability correction — #1383 (2026-12-30)

The closed 3.20.0 promotion PR #1379 retained a failed Review that identified
an inconsistency in this SDD's case mapping. The section 14 behavior for
`inventory3-C04` and `inventory3-C06` concerns preservation of cancellation
or the original nonzero result and no automatic retry. Those cases now map to
`R1`, whose wording includes that existing invariant. `inventory3-C05` reports
an unobserved child result as unknown and now maps to `R2`. Section 17 mirrors
the same mapping, and `R1` also states the already documented exact receipt
identity exercised by `inventory3-C07`. The original failed Review remains
historical evidence; this amendment does not relabel an observed run.

**Validation budget: three corrected case mappings.** Check the `C04`, `C05`
and `C06` rows against their scenario text and the section 17 reverse table;
run specification and documentation validators, the full hook, and exact-head
CI and Review. Acceptance is a one-to-one semantic match between each case
and its mapped requirement with no duplicate or missing case. This is a
documentation correction within the existing receipt and privacy contract;
the operator still reads the same bounded Job Summary and native log link.
