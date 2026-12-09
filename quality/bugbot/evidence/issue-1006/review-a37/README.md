# Source-a37 review corrections

This source phase corrects ambiguous checkout-prefix selection, imported JSON
spelling and self-asserted reviewer eligibility. Current v2 authority is explicit
in the versioned amendment while the Action-selected companion remains immutable.
Runtime already rejected v1; the fourth finding identified a real documentation
ambiguity rather than demonstrated v1 runtime acceptance.

The trusted eligibility list is independently curated on the controlled default
revision. It does not come from an inventory PR or reviewer body. Actual known
personal-account curation and honest personal review remain operating obligations.
Controlled fixtures prove enforcement, not physical human review or installation.

`controlled-results.json` preserves the frozen before/after results and limitations:
26 path assertions change from 12 PASS / 14 FAIL to 26 PASS; eight pure authority
assertions from 1 PASS / 7 FAIL to 8 PASS; four complete-reader assertions from
1 PASS / 3 FAIL to 4 PASS. Fixture policy data migrated before both authority
phases. Every campaign retains unchanged phase-specific full test bytes; the
phases have distinct source identities and are not retrospectively conflated.

The SDK's original native timeout remains a negative result. The native log does
not prove which filesystem operation timed out. Three unchanged recovery oracles
now use byte-equivalent persisted records and avoid unrelated preparation flushes.
A paired injected preparation failure yields 0 PASS / 3 FAIL for the old fixture
and 3 PASS for the correction. Two real-file manual barriers catch a deliberately
unawaited flush (0 PASS / 2 FAIL) and pass with unchanged production (2 PASS).
No timeout, coverage floor or runtime journal implementation was weakened.

`observations.json` records the complete 26-suite local result, source bindings,
coverage and the 738-risk-row/63-semantic-case contract. Two journal tests are
separate SDK maintenance cases. All previous cases and negatives remain required.
Private originals retain full source, logs, provider fixtures and assertion bytes;
public evidence exposes safe results and digests only. Local evidence does not
admit source a37, a future untested SHA, a real producer or a native installation.
New package and complete native CI/Commit/Review acceptance remain required before
merge. Production stays disabled; evaluated pilots have zero write attempts.

The first complete local gate is also retained as negative: Node24.20 lost a
worker with SIGSEGV before its 30-case suite could run (972 suites and20,973 tests
passed;35 historical skips; no application assertion failure reported). The
matching native macOS report shows EXC_BAD_ACCESS at0xe in V8 root marking and
BaselineOutOfLinePrologue. This matches the upstream V8 correction included in
[Node24.22](https://nodejs.org/en/blog/release/v24.22.0). The exact application
trigger is unproved. The next gate uses a checksum-verified temporary official
Node24.22 binary with that correction, preserving the original run and all
unchanged mandatory hooks, assertions, worker bounds and timeouts. No global
runtime or runner configuration changes. Success remains pending until executed.
