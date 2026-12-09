# Native C58 durable journal waits

Source `ae3e2403fbf0bd37ca275748aadf71922eaa0c4a` passed local mandatory hooks:
972 SDK suites/20,612 tests,35 historical skips; its native SDK run instead
reported20,610 passes and two failures in the existing C58 branch cases.
[Original native job](https://github.com/vypdev/copilot/actions/runs/46164893405/job/141040122263).
The aggregate CI check correctly failed. No workflow was rerun.

Both failures report Jest's5,000ms case timeout, not an assertion mismatch. The
already installed observation-only recorder exposes real `handle.sync` waits:

| Observation | Recorded duration | State |
|---|---:|---|
| Test ordinal1 sync | 4,977ms | Completed |
| Earlier ordinal1 sync, observed after ordinal2 | 5,152ms | Still pending |
| Ordinal2 sync | 4,996ms | Still pending |

The original complete log is retained once, including the third diagnostic's
bounded-history omission count. [Exact observations and source identities](./observations.json)
record its byte digest and the untouched recorder. The underlying filesystem or
resource cause is unknown. The user confirmed that the four Ubuntu runners
share a server; that does not prove resource contention caused these waits.

Each C58 case performs two real durable journal traversals and cleanup. The
correction applies the existing20-second integration allowance only to those
four parameterized cases. TypeScript AST extraction verifies byte-identical
case data, title and callback body; only the invocation's timeout argument and
explanatory comment change. Real journals, effect counts, recovery, cancellation,
cleanup and all assertions remain in place. Global Jest settings, product/model
deadlines, qualification thresholds and coverage floors are unchanged. No test
is added or skipped.

The four original cases pass locally with their5-second default; the adjusted
complete82-case file also passes. This is not a local reproduction of the Linux
delay or a native before/after pass. Current-source native acceptance remains
pending. The original failed run and all local attempts remain retained; no
injected delay or mock persistence is used to turn an assertion green.

This test-fixture allowance changes no shipped program, producer authority,
installation or model qualification. The174 result remains negative,42 paired
reviews remain unstarted/not admitted, and the public publisher remains
uninstalled. Production verification stays disabled and evaluated-pilot writes0.
