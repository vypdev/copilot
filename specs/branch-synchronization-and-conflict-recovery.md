# Branch Synchronization and Conflict Recovery

- Status: Implemented
- Date: 2026-09-11
- Last verified: 2026-12-28
- Owners: Copilot maintainers
- Scope: ordinary-branch drift observation, bounded comparison diagnostics, and authorized parent-to-working-branch synchronization
- Related issues/PRs: [PR #387](https://github.com/vypdev/copilot/pull/387), [issue #1322](https://github.com/vypdev/copilot/issues/1322), managed issue lifecycle, semantic GitHub publication, and agent runtime SDDs
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none

## 1. Executive summary

A lightweight ordinary-branch observer finds open parent→working-branch relationships,
compares them, and maintains one issue status card when a branch falls behind.
The card itself is the only initial notification. When a previously aligned
card becomes stale again, one short, source-fingerprinted action notification
links back to current status; equivalent retries remain silent.
Authorized users can dry-run or merge the parent into the working branch. Clean
merges need no agent; eligible conflicts may use the fixer inside a strict path,
Git-state, verification, credential, and remote-head boundary.

```text
push ordinary branch -> resolve dependencies -> compare -> upsert/resolve one card
                                             -> aligned-to-stale only: notify once
authorized sync -> fetch heads -> prepare merge -> clean OR guarded fixer
                -> verify -> recheck heads -> trusted commit/push -> observer resolves card
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Feature chains and long-running branches drift as parents advance. Running the
full issue/agent pipeline on main/develop/release pushes is expensive and noisy,
while blind automated merges can overwrite concurrent work or expose credentials.

### 2.2 Current behavior

1. `copilot_branch_sync.yml` observes every non-deletion push with no agent inputs.
2. It reads open issues/PRs with pagination and resolves dependencies first from
   durable Copilot configuration, then linked branches and PR base/head facts.
3. It compares affected relationships and upserts one bot-owned status card;
   alignment resolves the same card. The initial stale state creates no second
   comment, while a later aligned-to-stale transition creates one immutable,
   linked action notification per trusted source head.
4. `/copilot sync-branch` or a bounded mentioned phrase invokes authorization
   and resolves the conversation target.
5. `--dry-run`, `--no-agent`, and `--from` alter only documented bounded behavior.
6. Workspace preparation fetches exact remote heads and performs a no-ff merge.
7. Conflicts are eligible for fixer only at ≤20 non-sensitive conflicted paths.
8. The fixer edits conflict files without staging or Git index write authority.
   Trusted workspace code validates HEAD/merge parent, original paths, protected
   index entries and worktree markers, then stages only the original unresolved
   conflict paths before verification. It rechecks unresolved/unstaged paths and
   cached markers. Once validated, later verification-induced worktree/index
   changes are rejected rather than staged again. Staging failure aborts safely.
   When `specs/CATALOG.md` belongs to the original conflict set, the trusted
   adapter MUST validate resolved metadata and regenerate that derived index
   with the Action-bundled validator before staging and verification. A clean
   merge that already changes both catalog files receives the same canonical
   refresh before its protected index snapshot. Metadata/index input and index
   output are bounded to 10 MiB each; missing, invalid, non-regular or external
   evidence paths fail closed. The adapter MUST NOT execute repository code,
   expand the original merge paths, rewrite metadata, or refresh again after
   verification. This is fixed behavior with no configuration switch.
9. Verification, merge-state validation, and remote-head recheck precede trusted commit/push.

Live dogfooding [run 38137355386](https://github.com/vypdev/copilot/actions/runs/38137355386)
reproduced a catalog conflict whose resolved metadata retained new evidence but
whose generated index contained an incorrect path count. The verification test
rejected it and the merge aborted without a push. The canonical refresh above
addresses the derived-file resolution; metadata preservation remains the
fixer's responsibility and all merge-state and remote-head guards still apply.

### 2.3 Evidence and contract classification

- Observed behavior: branch-sync domain, policies, use cases, repositories,
  workspace/time adapters, workflow, and docs.
- Intentional contract: separate observer, durable-first discovery, sticky
  status card, transition-only notification, clean-merge fast path, conflict
  boundary, and race-safe push.
- Known debt and limitations: observation scales with open issue/PR pagination;
  relationships without durable configuration need an open PR; no live large-repo
  performance evidence is checked in.
- Unknown rationale: the original polling/GraphQL query shape is not a permanent API contract.
- Proposed improvements: indexed durable dependency storage requires a separate current-state design.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Surface |
|---|---|---|---|
| Contributor | know branch is stale | parent/child push | issue notice |
| Maintainer | align safely | comment command | result comment/commit |
| Observer workflow | compare only | ordinary-branch push | sticky notice |
| Fixer agent | resolve eligible conflicts | guarded merge workspace | conflict paths only |

“Parent” is the branch whose commits the “working branch” must contain. A
dependency is owned by durable issue configuration when available. “Aligned”
means the comparison shows no parent commits missing from the working branch.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Parent drift MUST become visible without invoking an agent.
2. Sync MUST never push work prepared from stale remote heads.
3. Conflict assistance MUST be path- and state-bounded.
4. Newly required human action MUST be visible without notifying on every push.

### 4.2 Non-goals

1. The observer does not run Bugbot, issue sizing, or full commit automation.
2. Sync does not rebase, force-push, auto-merge PRs, or resolve release reconciliation.
3. The fixer cannot choose branches or git operations.

### 4.3 Fixed product/safety invariants

1. Observer workflows MUST remain agent-free and observe every ordinary branch, including bot pushes and installer branches. The reserved `copilot-permission-test-*` namespace MUST be excluded at push admission; see the setup permission-probe admission contract.
2. Deletion pushes and invalid/same parent-child targets MUST not merge.
3. Sensitive/workflow paths and >20 conflicts MUST not use automated fixing.
4. Verification runs credential-free; only trusted fetch/push receives credentials.
5. Both remote heads MUST match preparation immediately before commit/push.
6. Only an aligned-to-stale transition with a canonical source head MAY create
   an action notification; a fingerprint replay MUST create none.

## 5. Current versus proposed product journey

| Stage | Broad/unsafe alternative | As-built contract | Effect |
|---|---|---|---|
| Observe | full commit workflow | metadata-only observer | low cost/no model |
| Notify | comment per push | one status card plus transition-only notification | current state stays visible without hiding newly required action |
| Merge | agent always | clean git merge first | deterministic |
| Conflict | unrestricted edits | exact conflict-path guard | bounded risk |
| Push | trust checkout | remote-head compare | race safety |

The implemented product change adds the transition-only notification without
changing dependency discovery, merge, authorization, or conflict safety.

## 6. Functional behavior and state model

### 6.1 Happy path

1. Observer resolves and compares an affected dependency.
2. It creates or updates a stale status card with branches and next command.
   Initial creation is the event's only notification.
3. Authorized maintainer invokes sync; clean merge is prepared and verified.
4. Remote heads remain unchanged; trusted code commits/pushes.
5. The bot-authored push runs the observer and resolves downstream/current cards.
6. If a later parent push makes an aligned card stale, the observer updates the
   card and creates one short notification linked to it.

### 6.2 Alternative paths

- Already aligned returns a no-op result.
- Dry run reports clean/conflicted, aborts, and invokes no agent.
- `--no-agent` permits clean merge and safely aborts conflict.
- `--from` overrides only the parent after ref validation.
- Eligible conflict invokes fixer, validates exact paths/state, then follows normal verify/push.

### 6.3 State model

| State | Meaning | Next | Recovery |
|---|---|---|---|
| unknown relation | no parent/working fact | observed when linked | create/link PR/config |
| aligned | no parent drift | stale | parent advances |
| stale | status card active | preparing/aligned | invoke sync/manual merge |
| preparing | exact heads/merge prepared | conflicted/verifying/aborted | wait |
| conflicted | git conflicts exist | fixing/aborted | eligible fixer/manual |
| verifying | merge state/commands checked | pushing/aborted | repair tests |
| pushing | heads revalidated | aligned/failed | inspect remote |
| aborted | no push completed | stale | retry latest |

Replays keep the same card and do not repeat a transition fingerprint.
Parent-child chains are reevaluated after bot
pushes. Precommit failures attempt merge abort. After a successful commit, publication failures preserve the committed workspace and report independently observed remote facts; they never attempt merge abort or infer that no push occurred. See [publication recovery](branch-sync-publication-recovery.md) for the phase, capability and uncertain-response contract.

## 7. User-facing configuration

| Input/option | Default | Allowed | Persistence |
|---|---|---|---|
| `check_branch_sync_action` | workflow-owned | exact single action | per observer run |
| `--dry-run` | false | flag | command only |
| `--no-agent` | false | flag | command only |
| `--from <branch>` | discovered parent | one validated ref | command only |
| fixer role tuple | common agent inheritance | validated provider/model/effort/command | run |
| verify commands | empty | bounded parsed commands | repository/run |

All-branch observation, no agent in observer, no-ff merge, conflict/file limits,
sensitive paths, credential isolation, remote-head validation, and no force push
are not configurable.

## 8. Clean Architecture design

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain | command options/natural-language phrase | Git/GitHub |
| Policies | dependency normalization, eligibility, outcome presentation | subprocesses |
| Use cases | observe and synchronize sequencing | provider DTOs |
| Ports | dependency query, compare, workspace, fixer, git, auth | concrete clients |
| Adapters | GraphQL pagination, Git workspace, timers | product policy |
| Workflows | event/permissions/composition inputs | agent configuration in observer |

```mermaid
flowchart LR
  P[Push] --> O[Observer use case]
  O --> D[Dependency/compare ports]
  C[Authorized command] --> S[Sync use case]
  S --> W[Workspace port]
  S --> F[Optional fixer port]
  S --> G[Trusted git port]
```

Architecture and workflow contract tests MUST forbid agent inputs in the
observer and keep git/provider implementations outside application policy.

## 9. UI/UX and content contract

```markdown
Pending: **`feature/B` is 3 commits behind `feature/A`.** No automatic merge is running.
Action required: **Synchronize the branch.** Run `/copilot sync-branch` in issue #42.
Blocked: **2 conflicts include `.github/workflows/ci.yml`.** Automated resolution is forbidden; merge manually.
Partial: **Merge prepared, but verification failed.** Nothing was pushed; the stale card remains.
Complete: **Merged `feature/A` into `feature/B` and pushed `abc1234`.** The card is resolved.
```

One sticky issue card owns current drift and links parent, working branch,
issue/PR, and command guidance. The first stale observation creates only this
card. An aligned-to-stale transition may additionally create this default-English
message:

```markdown
Branch synchronization needs attention: `feature/B` is behind `feature/A`. [Open the current status](https://github.com/example/project/issues/42#issuecomment-8).
```

The transition message is at most 400 characters and two links, is immutable
after publication, and is deduplicated by bot ownership, dependency identity,
closed action, and canonical push head—not by its wording. Command results name
outcome, verification count, and commit SHA when present. `--dry-run` explicitly
says nothing was pushed. English is the default and fallback; the configured
issue locale supplies one complete catalog for the card, transition, and
duplicate pointer. Visual icons have text; untrusted refs, translated Markdown,
paths, and diagnostics are sanitized.

When the complete sentence with branch names exceeds its fixed 120-character
copy budget, the notification uses a complete localized compact sentence and
the same trusted status link. The status card retains both exact branch names.
Visible notification and duplicate-pointer copy never contains internal
untrusted-content truncation markers or a partially displayed branch reference.
Provider-controlled copy remains sanitized and bounded before publication; this
presentation choice adds no configuration or publication side effect.

## 10. Failure, recovery, and cleanup

| Failure | Impact | Retained facts | Retry | Action | Cleanup |
|---|---|---|---|---|---|
| relation unavailable | no comparison | issue/PR facts | yes | link PR/config | none |
| compare/provider error | card may be stale | prior card | yes | rerun observer | none |
| ineligible conflict | no push | merge aborted | after manual resolution | merge manually | abort |
| verification/state fail | no push | remote branches | yes | fix command/code | abort |
| head race | no stale push | new heads | yes | rerun | abort |
| post-push card update fails | merge exists, card stale | commit SHA | yes | rerun observer | no commit rollback |
| action-notification create fails | stale card is current but the timeline alert may be absent | updated stale card and failing result | no domain replay | open the card from the run | later stale runs remain quiet |
| exact concurrent notification duplicate | duplicate timeline item | oldest exact bot-owned notification | automatic | none | delete duplicate or compact it to a localized pointer |

## 11. Security, permissions, and privacy

Observer has read-only implicit token permissions and uses explicit PAT only for
needed GitHub reads/comment writes. Sync requires fresh actor authorization.
Branch refs, issue markers, PR content, conflict paths, fixer output, and verify
commands are untrusted and validated. Credentials are scoped to trusted
subprocesses; agent/verification environments are credential-free. Sensitive
paths, unexpected index/worktree changes, and control sequences fail closed.

## 12. Observability and operational UX

Observer logs dependency count/comparison outcomes without agent telemetry.
Sticky cards expose current stale/aligned fact. The repository-locale Job
Summary records transition topic, target, fingerprint, created/reused effect,
and bounded duplicate-compaction IDs without copying visible prose. Sync result payload includes
outcome, branches, initial SHAs, conflicts, verification count, and commit SHA.
Failures say “no push completed” when true. Workflow contracts ensure bot pushes
remain observable and downstream relationships can update.

## 13. Compatibility, cutover, rollout, and rollback

There are no installed users or production marker state to migrate. Linked
branches and PR references use the current durable dependency contract. Stale
and aligned cards use only the shared semantic publication envelope; removed,
unknown, malformed, human-authored, and third-party markers are inert and are
never adopted or rewritten. Installing or removing the observer does not change
branch history. Rollback restores one complete known-good code/schema bundle;
existing cards and immutable notifications remain ordinary GitHub comments, and
any completed merge remains an auditable commit reverted normally if necessary.

### Explicit conflict recovery

Live dogfooding on 2026-10-11 found that `--no-agent` correctly aborted the
conflicted synchronization of issue #454, but its correlated reply discarded the
known cause and gave only generic workflow recovery. Conflict eligibility MUST
retain a closed recovery descriptor for agent-disabled and fixer-unavailable
states. English and Spanish presentation MUST identify the blocker, name the
existing synchronization command or configuration action, offer dry-run
inspection, and state that no synchronization commit was pushed. The descriptor
accepts only the fixed `/copilot sync-branch` command; translated catalog prose
cannot invent a command or override conflict, sensitive-path, verification or
remote-head safeguards. Workspace validation failures MUST carry a closed diagnostic code from
`src/domain/branch_sync_validation.ts` through the adapter, use case, workflow
log and correlated English/Spanish reply. Raw reasons, path names and provider
output MUST NOT become public recovery variables. Unknown codes map to
`unclassified`; constructing a forged public descriptor is rejected. These
codes distinguish invalid catalog evidence, unstaged changes, protected paths,
merge identity, staging, whitespace and remote races. The failure still aborts
without a push. Dogfooding run 38140515377 motivated this contract because the
resolution was rejected before verification, but the published failure hid which
workspace control rejected it.

When the trusted catalog refresh rejects a resolution, the operator log MUST
identify its closed validation phase: workspace/file boundary, metadata JSON
or remaining conflict markers, metadata/evidence shape, evidence path boundary,
catalog contract, or index output. It MUST NOT include repository paths,
metadata values, validator messages, exception text, or raw provider output.
This diagnosis does not relax validation, rewrite metadata, or permit a push.
Native dogfooding runs `38173557022` and `38176196334` returned
`sdd-catalog-invalid` without identifying the failing catalog phase; the abort
then restored the worktree, so inspecting retained Git status could not recover
that information. The phase is captured by trusted validation before abort.

## 14. Testing strategy and numeric budget

| Area | Minimum cases | Risks |
|---|---:|---|
| Commands/dependency/eligibility | 24 | options, links, limits, sensitive paths |
| State/idempotency/races | 59 | card/transition replay, concurrent duplicates, chains, remote heads, abort |
| Use cases/workspace | 98 | clean/conflict/dry-run/verify/push; four existing real-Git conflict cases, two trusted-staging failures, two localized recovery routes, and five real catalog merges covering preserved evidence, invalid metadata, verification mutation and clean refresh/abort; fifteen closed/forged diagnostic cases with localized replies and no push; ten real-Git generated-bundle cases preserving vendor whitespace while rejecting source/unregistered-path whitespace, staged/unstaged markers, protected index changes and verification mutation |
| Adapters/workflow contracts | 55 | pagination, git states, ordinary-branch/no-agent, probe exclusion, exact captured NUL records; thirteen canonical-index cases covering stale counts/markers, checkout line endings, missing/invalid/oversized inputs, unregistered/outside evidence and external symlinks; five closed-phase security cases preserving the index and suppressing untrusted metadata, paths and parser/validator output |
| UX/localization/sanitization | 21 | cards, transition/pointers, arbitrary locale, long refs, translated controls, errors, and two complete closed recovery presentations and one complete validation-diagnostic presentation |
| Integration/security/cutover | 29 | observe→sync→resolve→stale, credentials, exact current markers, removed-marker rejection, and two forged recovery-command rejections and one forged diagnostic-descriptor rejection |
| **Total** | **286** | no double counting |

Global thresholds remain; dependency/eligibility policies SHOULD reach 95%
branch coverage. Fake git/GitHub/timers replace live services and waits. Tests
must exercise interrupted merge states and remote races. Manual evidence covers
sticky card updates, transition notifications, chained branches, PR/issue rendering, and conflict guidance.

## 15. Documentation and discoverability

| Audience | Artifact | Required content |
|---|---|---|
| Contributor | branch synchronization | card, notification lifecycle, and commands |
| Maintainer | comment commands | authority/options |
| Operator | troubleshooting/security | abort/race/credentials |
| Developer | this SDD/architecture | ports and git boundary |

## 16. Acceptance scenarios

1. Any non-deletion branch push checks only affected open dependencies with no agent.
2. An initial stale push creates one card and no second comment; identical stale
   pushes mutate nothing, while a changed comparison updates only that card.
3. Dry run reports clean/conflicted and leaves worktree/remote unchanged.
4. Clean sync verifies and pushes without fixer.
5. Unauthorized, same-branch, invalid-ref, sensitive, or >20-conflict requests do not push.
6. Eligible conflicts allow only conflict-path edits and valid merge state.
7. Verification or remote-head race aborts and reports no push.
8. Bot push triggers observer and updates dependent child relations.
9. Untrusted paths/refs/output cannot expose credentials or escape commands.
10. An aligned-to-stale transition with a canonical source head updates the card
    and creates one localized linked notification; replay creates none.
11. Concurrent exact transition notifications retain the oldest bot-owned
    comment and delete or compact later duplicates without touching other users.
12. A transition-publication failure preserves the already updated stale card,
    returns a sanitized publication failure, and does not replay branch work.
13. A long Action-created ref or verbose localized copy produces a bounded,
    complete compact notification with its trusted status link, no partial ref,
    and no internal truncation marker; maximum refs and repository identifiers
    remain within the 400-character budget.

14. An agent can resolve a real merge by editing its allowed file without
    staging. Trusted code stages that file, runs all configured verification
    commands and performs the ordinary race-checked commit/push. Remaining
    markers, outside edits, staging failure and verification mutation produce
    no commit/push. This ownership is fixed and has no opt-out configuration.

## 17. Requirements traceability

| Requirement | Owner | Evidence | Documentation |
|---|---|---|---|
| dependency discovery | policy/repository | dependency tests | detection flow |
| sticky observer and actionable transition | observe use case + shared transition workflow | observer/policy/reconciliation tests | branch sync lifecycle |
| safe merge | sync use case/workspace | sync/workspace tests | align branch |
| conflict boundary | eligibility/workspace policies | security/path tests and six trusted-staging regressions including real Git | conflict boundary |
| workflow separation | workflow validator | contract tests | why separate |

## 18. Maintenance sequence

1. Update command/dependency/eligibility policies and tests.
2. Update observer/sync use cases including replay/race cases.
3. Update GraphQL/git/time adapters and workflow checks.
4. Update cards, notifications, results, docs, and catalog.
5. Run full automated and human branch-chain UX validation.

## 19. Definition of Done

- [x] The current 286-case budget, coverage, architecture, and workflow gates pass.
- [x] Clean/conflict/dry-run/replay/race/abort paths retain correct state.
- [x] Agent, verify, and credentials remain in separate trust boundaries.
- [x] Card/transition states, links, localization, accessibility, and noise budgets pass.
- [x] Documentation and catalog evidence are current.
- [x] Repository PR checks exercise the observer and publication behavior; live
      conflict resolution remains covered by the established fake-workspace suite.

## 20. References and decisions

- Primary sources: catalogued branch-sync code, workflows, tests, and docs.
- Related SDDs: managed issue lifecycle; comment automation; agent runtime.
- Decision: observe cheaply on all ordinary branches, excluding permission-probe refs; invoke fixer only for eligible conflicts.
- Rejected: full commit workflow everywhere, force push, agent-owned git.
- Follow-up: indexed dependency storage/performance study is outside this baseline.

### Dogfooding correction: Windows verification heap (2026-10-11)

Sync run 38149808386 merged develop e2b6b3e6 into the managed #454 workspace
without conflicts, then failed before commit/push because the full Jest process
exhausted its approximately 1.8 GB Node heap. The configured `pnpm run test
--runInBand` bypassed the repository's existing Windows service-worker recycling.
The remote feature head remained fb8f3d9b. This is a verification failure, not
proof that synchronization was published or that the merge itself failed.

The repository variable `BUGBOT_AUTOFIX_VERIFY_COMMANDS` now retains five checks:
typecheck, `pnpm run test:coverage`, lint, documentation, and specifications.
Coverage uses the existing maximum of two workers and the installed Windows
service flag's 512 MB idle-worker recycling. The existing coverage budgets and
setup acceptance validator also run. No tests, skips, thresholds, or runtime
permissions were weakened. Comment 6110538037 starts the Action-owned retry;
its final native verification and remote publication remain acceptance evidence
to collect, not an assumed successful result.

### Generated-bundle conflict recovery (2026-10-12)

Native readiness sync `38240164032` on macOS resolved nine conflicts, then stopped
before verification because ordinary ncc/vendor whitespace in the two generated
bundles failed `git diff --check`. No source conflict markers remained in that log;
no synchronization commit was pushed. Ten new real-Git cases reproduce three
false rejections and retain seven independent source, marker, index and
verification-mutation boundaries.

Whitespace validation MUST remain strict on source and every unregistered
path. Exactly `build/cli/index.js`, `build/api/index.js` and
`build/github_action/index.js` MAY retain generator whitespace; Git conflict-marker
validation MUST still run on all three, both before trusted staging and on the
staged result. No content is normalized or rewritten by this check. Protected
non-conflicted index entries, original conflict paths, HEAD/MERGE_HEAD, subsequent
verification immutability and remote-head fences remain unchanged. The 180-case
budget includes these ten additional cases; native recovery is pending.

### Command preparation and integration checks (2026-10-12)

Native38243835206 accepted a command with leading whitespace, prepared a clean
merge, then failed its first verification because the workflow had skipped Node,
pnpm and dependencies. Its literal prefix test disagreed with the whitespace-
accepting domain parser. The same canonical command in38244493155 prepared
tools, passed572suites7747tests20Windowsplatformskips and five verification
commands, and published0f016278. Its later provider read failure during
configuration persistence retained the completed push and durable reply;
reconciliation38251354862 reportedalready-aligned and completedSUCCESS without
a second merge/push. This distinguishes operation completion from run completion.

The installed preparation expressions MUST cover parser whitespace and bot
mentions when verification is configured. They MAY conservatively prepare an
otherwise read-only request; this is a toolchain scheduling hint and MUST NOT
authorize commands, edits, branch work or models. Existing fork/actor admission,
runner selectors, dry-run/no-agent semantics, timeout and test budgets remain
unchanged. Existing154structural workflow cases and fresh native whitespace
acceptance validate this reversible workflow correction; no mirrored prose tests
are added. The conflict prompt also requires available offline affected-module
tests and typecheck, including missing optional adapters and both entrypoints.
Independent mandatory verification remains the publication gate. This addresses
readiness integration38243961378, where7852cases passed but the optional-adapter
fallback was lost by the merge resolution. Native recovery remains pending.


### Recover issue work state after completed synchronization (2026-10-12)

Native run `38253646042` completed all five checks and published merge `86db9b1962915111f02613b4f49ec50a6a3f1cf6` on Windows, but issue #464 retained `state:blocked` and `state:awaiting-maintainer` while develop remained unchanged. Lifecycle policy recognized completed implementation and branch readiness, but not the completed synchronization result.

For an issue-comment request on a branch-bearing issue, a current successful `SyncBranchUseCase` result now recovers `working` only with canonical parent/child object IDs, bounded distinct branch names and a nonnegative integer check count. A merged result must have executed and retain a canonical pushed commit. Already-aligned evidence can recover work without repeating the merge or push. Any other current executed failure takes precedence. Dry-runs, unavailable/malformed/foreign results, branchless help, unrelated events and PR readiness remain unchanged. This is a coarse work-state transition, not certification of current SDD or approval readiness.

Twenty-four risk cases reproduce three missing transitions before the change; two additional nonexecuted-failure/count contracts complete 26 distinct regressions. They increase only the state allocation from 24 to 50 and the total from 180 to 206. No shared communication, SDD gate or feature case is recounted. Live recovery remains pending publication and replay on the aligned issue.

### Freeze the resolved workspace after trusted staging (2026-10-12)

Native diff synchronization `38270632343` passed all configured verification commands but was rejected by the final `unexpected-paths` guard. Six real-Git regressions reproduce original conflicts resolved to the child's unchanged bytes or deletion: trusted staging removes those paths from porcelain status, so the prepared unmerged path set is not the correct verification baseline.

After the first trusted staging and all existing checks, the adapter MUST freeze the resolved workspace paths. Only disappearance of original conflicted paths is admitted at this transition; new paths and disappearance of non-conflicted parent changes remain rejected. Every later validation retains exact equality with this resolved baseline. This also rejects staged or unstaged verification mutations that reintroduce an unchanged resolved path. HEAD, MERGE_HEAD, original conflict authority, protected index entries, whitespace, catalog, verification and remote-head guards remain required. The inventory is now 212 distinct cases, including six new real-Git resolution and mutation cases. Native retry remains required to certify the observed incident.


### Derive communication totals from verified evidence (2026-10-12)

Native history sync `38277725099` passed its functional tests but rejected the merged communication ledger: semantic allocations totaled 247 with declared total 245; locale allocations totaled 153 with declared total 157. Within an original conflict on `src/architecture/github_communication_test_budget.json`, trusted infrastructure MUST derive only each `allocatedCases` value from the retained file rows before first staging. It MUST validate the derived ledger with the Action-bundled validator, preserving the fixed baseline, identities, specification ownership, required 135/146 minima, disjoint evidence and actual qualifying test declarations. No merged-branch script is loaded. Invalid or missing metadata/evidence aborts with `communication-budget-invalid` and a closed phase only.

The ledger, specification and test files are regular files confined to the workspace and bounded to 512 KiB each; evidence remains within `src/…test.ts`, with at most 256 positive allocations per budget and at most 10,000 cases per row. These are fixed controls, without new configuration. Healthy ledger bytes remain untouched. Normalization MUST NOT occur for an unclaimed conflict, unrelated file or later verification pass. Sixteen adapter cases and five real-Git merge cases verify arithmetic-only repair, healthy preservation, unchanged invalid inputs, path/size/shape/privacy limits, evidence counts, original authority, verification mutation and moved-head protection. One additional existing localized diagnostic row covers the new closed code. The inventory is 234 distinct cases.

A real verification-mutation test also showed that Git's normal `merge --abort` can refuse a tracked resolution changed after staging. If normal abort fails, infrastructure MAY restore the originally clean prepared workspace with `reset --hard` to its captured child SHA only after independently confirming both HEAD and MERGE_HEAD still match the prepared identities. A moved identity MUST remain untouched; no untracked file cleanup is authorized. This fallback runs only inside the Action-owned prepared workspace, never on a contributor checkout.

Acceptance: a resolved ledger with correct retained rows and stale totals passes first validation with only totals changed; wrong minima/baseline, duplicate or overclaimed evidence never stage or push; a later verification mutation is rejected, never normalized again, and restores the original child when identities remain unchanged. A moved HEAD is retained. Every existing verification and final remote-head fence remains required. Native retry remains necessary to certify the observed history incident.

Local verification passed all 578 suites and 7,813 tests, with 35 configured platform skips (7,848 total), unchanged global/module gates and the explicit 308/350 setup ledger. The new normalizer has 100% lines/functions, 98.3% statements and 97.82% branches in its focused coverage run. Typecheck, lint, documentation, catalog/specifications and graph update passed. The first restricted run could not bind the local web fixtures to 127.0.0.1; the identical full suite passed with loopback permitted, without skips or test changes.


### Closed workspace-shape diagnosis (2026-10-12)

Native history retry `38287091398` on macOS stopped with `unexpected-paths` before metadata normalization. The abort preserved both remote branches, but no retained evidence distinguished additions from disappearing prepared paths. On this rejection, trusted infrastructure MUST report only a fixed phase (resolution, trusted staging or verification) and numeric counts of added paths, removed conflicted/protected paths and added canonical generated bundles. Private names, paths, raw Git/provider output and metadata values remain excluded. Validation authority and abort behavior remain unchanged. Three distinct phase/count/privacy cases extend the inventory from 234 to 237. The log supports a targeted recovery; it does not establish which cause occurred in the earlier run.

### Codex service platform scope (2026-10-12)

The Windows heap incident above remains historical verification evidence.
Agent-capable synchronization now uses the shared Mac/Ubuntu `codex` pool;
Windows service registrations omit `codex`. No new Windows-service Codex
sync/fixer retry is an acceptance requirement. General Windows fixtures and
coverage budgets remain. Failed verification preserves the managed remote
head, and model/CLI success is not proof of real tools. See the authoritative
[service retirement and six-case routing budget](./agent-runtime-provider-and-model-routing.md).


### Retire synchronization advice after native closure (2026-10-13, issue #478)

Native PR #473 merged and closed issue #472 with verified `100%` and Project
Done, while its existing card `6132289120` still requested synchronization.
The parent-push observer had read the issue while it was open; no closure step
retired the card. Native closure and Git alignment are independent facts.

```text
parent push -> discover dependency -> fresh native issue -> open: compare + fenced writes
                                                   -> closed: retire owned existing cards
merged PR -> native closure + selective metadata -> fresh closure -> retire owned cards
reopen/change/denied read -> retain current comments, report verification unavailable
```

The observer MUST verify the exact native issue before comparing and immediately
before every card, transition and duplicate mutation. A closed issue MUST NOT
receive new synchronization advice. The merged-PR route MUST run independent
retirement after completion reconciliation, including retained native closure
with a metadata failure. Retirement only reads native issue state and comments
and updates existing bot-owned shared-envelope branch-sync cards for that exact
issue and dependency key. It MUST NOT create/delete comments, mutate labels,
change branches, run a model or claim alignment/completion from closure alone.
Unknown/malformed envelopes, foreign users/targets, and immutable transition
notifications remain untouched. At most twenty matching status cards are
admitted per run; a larger set fails before writes. This fixed boundary has no
configuration or permission expansion.

Before each update the original card body and author MUST still match and a
fresh native sample MUST remain closed with the same reason. Reopening, changed
ownership/body/reason, denied reads and invalid identity stop publication.
Earlier completed updates survive a later failure and the result reports their
count; replay performs no unchanged writes. GitHub does not provide a joint
issue/comment conditional transaction: the fresh read bounds the race but cannot
make those separate provider operations atomic. A later closure reconciliation
repairs the card. Reopened work becomes eligible for fresh normal observation.

Representative English card: **Issue closed: synchronization recommendation
retired. No branch synchronization is required for this closed issue. The
previous recommendation is historical. Issue closure does not certify that the
branches are synchronized.** Spanish uses the complete equivalent catalog.
The original comment ID/link and marker identity remain; obsolete command and
comparison guidance disappear. Previous short transition alerts remain
historical and their status link now points to the retired card.

Forty distinct new cases extend the prior 237 to 277: nine observer
closure/denial/race cases, twenty-four retirement ownership/replay/provider/
partial-effect/limit cases, two complete English/Spanish presentations, and
three merged/unmerged workflow sequencing cases and two physical comment-facade cases. The new retirement use case
requires 95% lines/statements and 90% branches/functions; global and existing
module thresholds remain. Publication-writer architecture evidence explicitly
records the one retirement updater and fresh-open mutation wrappers.

Acceptance: merging an open managed PR closes its linked issue, retains native
completion metadata, and changes an existing status card to historical closure
without another alert or Git operation. Replaying that closed PR performs no
unchanged update. A concurrent reopen/changed card/provider denial leaves the
current card untouched and preserves earlier effects. User documentation in
`docs/issues/branch-synchronization.mdx` describes history, retry and reopening.
Native browser evidence must verify the existing link and retired copy after
promotion; local tests alone do not certify the provider lifecycle.


Native finding `4255545522` exposed a reopened issue whose aligned branch retained
the `closed:issue` card. Two explicit reopened comparisons verify terminal copy
is replaced by the fresh aligned/stale result; the aligned case failed before
the fix. A third case preserves quiet replay of an already aligned reopened
card. Retirement composition also supplies a physically frozen read/update-only
comment facade, excluding create/delete methods and capturing original bound
operations. Two capability cases verify that boundary and mutable-alias safety.
These five distinct cases complete the 277-case budget without changing any gate.


### Closed-issue lifecycle entrypoint (2026-10-13)

Native finding `4255769345` correctly observed that already-closed issues cannot
be discovered through the open-dependency query. Push-time retirement is a
race fence, not a historical closed-issue scan. Both installed and distributed
issue workflows MUST subscribe to `closed`, including bot-authored native
closures. Only exact `issues:closed` with native closed state and a positive
safe issue number bypasses the PAT-user loop gate; bot label/comment/other
feedback remains discarded and single actions retain their existing admission.

After the ordinary queue/setup reads, a trusted closed issue callback MUST enter
a dedicated retirement route before workflow admission or runtime preparation.
It receives only the existing-card retirement use case. It MUST NOT invoke
open-work routes, agents, lifecycle/activity label writers, branch/SDD preparation
or hidden configuration persistence, even when retirement fails or current
workflow labels are unmanaged. The same fresh native/card fences and replay
budget apply; normal open or unknown-state events retain their previous behavior.
Manually closed and inactivity-bot closed issues therefore retire their cards
without requiring a merged PR. Existing unrelated metadata is preserved.

Six additional distinct integration cases cover successful/failed terminal
routing, unmanaged closed work and the narrow bot-event positive/unsafe-ID/
feedback boundaries, extending this capability to 283 cases (237 + 46). Four
closed/open/unknown-state persistence cases belong only to execution lifecycle
and are not counted here. Existing workflow structural validation covers both
templates; runner, timeout and permission contracts remain unchanged.
Acceptance requires a real non-PR closure to update its existing owned card with
no branch, SDD, label, model or configuration effects, followed by quiet replay.


Two further structural workflow cases enforce the closed subscription and reject
using its bot exception on an ordinary comment workflow. The validator requires
the exact narrow exception only for issue lifecycle templates; all other actor
and fork gates retain their previous expressions. This brings the owning budget
to 285 (237 + 48). The four persistence cases above remain disjoint.


Native finding `4256491077` identified issue cards retired using the PR locale.
Merged-PR retirement MUST capture the issue locale, with complete English
fallback when a legacy partial context omits it. A distinct mixed-locale
projection case failed before the correction and verifies the immutable captured
issue locale; the budget is now 286 (237 + 49). CI `38370750425` also exposed
three new route fixtures inheriting live workflow identity after the existing
suite restored its environment. Their before/after hooks now isolate and
restore those four variables; the same tests and queue/runtime gates remain.


Native finding `4256651462` exposed retirement running on later edits or label
callbacks whose issue was already closed. Only exact `issues:closed` enters
retirement; other native closed-issue callbacks MUST be quiet no-ops before
runtime, open-work, retirement or lifecycle/activity mutations. This preserves
the earlier artifact-label protection while avoiding unsolicited cleanup
retries. Two distinct edit/label integration regressions failed before the
correction and raise this capability to 288 cases (237 + 51); the four separate
configuration-persistence cases remain owned by execution lifecycle.


Native finding `4256913955` exposed repeated full-history enumeration before each
card update. Retirement MUST enumerate the existing inventory once and use at
most twenty targeted native comment reads before updates. The shared physically
read-only native witness adapter verifies exact repository endpoint, comment ID,
issue URL, bot author and private SHA-256 body identity without redirects or
returning comment prose. The witness and target are frozen. Denied, unavailable,
changed or malformed native facts preserve closure and prevent that update;
previously completed updates remain reported. Existing native witness security
cases retain their own ownership and are not counted twice. One twenty-card
call-budget regression failed before the correction; two distinct targeted
reader rejection cases extend branch synchronization to 291 (237 + 54). Four
execution-persistence cases remain disjoint.


Retirement's no-model boundary intentionally differs from active observation:
English and Spanish use bundled complete copy, while other configured issue
locales MUST receive complete English fallback without a catalog-generation
request. Native finding `4257093263` interpreted the active-observation locale
paragraph as a promise for closure too. User documentation now makes the
retirement boundary explicit. One distinct unsupported-locale application case
verifies fallback, retained card identity and the narrow read budget; the owning
inventory becomes 292 (237 + 55), with four execution cases still separate.


Native review `38379114626` identified catalog resolution occurring before the
fresh native closure read. The observer MUST admit a currently open dependency
before requesting its locale catalog and MUST re-read native state after that
await before comparing branches. Closed dependencies enter static retirement
without invoking the catalog resolver. A dependency closing during localization
is retired without comparison or a new alert. One catalog promise remains shared
across admitted open dependencies. Five distinct order/race/call-budget cases cover initial closure (failed before
the correction), closure during localization, denied/foreign final native reads
and one shared catalog across two admitted dependencies. The owning inventory
is now 297 (237 + 60), plus four separately owned configuration-persistence cases.

### Generated resolution must precede trusted staging (2026-10-13)

Native Doctor synchronization `38380102768` passed 602 suites, 8,434 tests and
all six verification commands but correctly rejected `unstaged-changes` after
the build regenerated previously staged conflict bundles. The fixer prompt now
requires the existing offline build to regenerate admitted canonical bundles
before returning its resolution. It MUST preserve the original conflict-path
boundary and report any build touching a non-listed path; it cannot stage files.
Trusted staging and all verification immutability checks remain unchanged.
Arbitrary bundle changes during verification MUST still fail. Existing real-Git
verification-mutation cases retain their assertions and budget; this prompt
correction adds no counted case. Acceptance requires a fresh native parent sync
to pass the existing six commands and publish its verified head.


## Runtime prerequisites amendment — issue #620

The [repository verification runtime contract](./repository-verification-runtime-prerequisites.md)
specifies optional reviewed version requirements, operator-owned same-job bootstrap,
isolated fixed version probes and safe blocked recovery. Runner selection does not
install project language tools. Existing consumers without the declaration retain
legacy verification. This companion owns its shared incremental numeric test budget;
do not count it twice across the setup and synchronization capabilities.

### Concurrent terminal retirement — #622

Terminal synchronization cards follow the [concurrent completion contract](./managed-issue-and-branch-lifecycle.md#concurrent-completion-convergence--622-2026-10-20):
one inventory of at most 20 supported owned cards; exact final-body and fresh
native closure/reason verification before adopting another invocation's result;
retained effects and named failures for incomplete cleanup. Each card uses at
most two targeted witness reads. This does not widen synchronization, branch,
comment creation or deletion authority. Its eight new race/readback and bounded-diagnostic cases are
counted only in the lifecycle extension's budget.

## Repository setup amendment — issue #647

The [repository-owned setup contract](./repository-verification-setup-hooks.md) prepares the actual temporary merge immediately before each verification command when explicitly enabled. Composition captures immutable helper bytes from trusted main before workspace mutation; candidate edits never replace them. Setup and runtime preflight share the command's private environment. Setup failure follows existing abort behavior and withholds commit/push. Read-only status, dry run, aligned branches and empty command lists never execute the helper. The companion owns its incremental budget and local same-managed-ref acceptance; no release is included.

## Candidate dependency readiness and failure facts — #746 (2026-10-27)

### Evidence, scope, and invariants

[#746](https://github.com/vypdev/copilot/issues/746) records source runs
`40482795753` (#743, clean merge) and `40483017730` (#745, resolved conflicts).
Both installed the default `master` graph before preparing a different candidate;
`build` passed and extension typecheck could not resolve workspace dev tools.
Run `40482493129` (#741) independently reproduced the same sequence. Node/pnpm
were present; this was not a runner shortage or a need to weaken verification.
The root pnpm workspace already includes `extension`; a second hardcoded member
install is not the remedy. Commands after the failing typecheck were not reached.

The source coordinator MUST provision Node 24/pnpm 10.12.4 before the Action,
and MAY retain a frozen script/hook-free default-checkout install solely to seed trusted build tools for the fixer. It MUST NOT treat that seed as candidate dependency readiness. Removing the seed would regress the existing requirement to regenerate admitted conflicting bundles with the offline build before trusted staging. The existing
`prepare-source-verification` opt-in and `COPILOT_PREPARE_VERIFICATION` admission
hint authorize only the fixed source preparation described here: exact repository
`vypdev/copilot`, GitHub Actions, and a supported Linux, macOS or Windows source runner. The default source route remains Linux; configurable supported runner routes MUST retain dependency preparation. They do
not grant command/mutation authority. Consumer repositories, direct CLI calls,
read-only operations, aligned/dry-run branches and empty verification lists retain
their existing behavior and MUST NOT acquire an inferred installer. Optional
consumer `verification-setup` remains disabled by default and unchanged.

```text
trusted source runtime capture -> admitted candidate merge/fixer
 -> optional trusted native setup -> isolated runtime prerequisites
 -> current candidate frozen pnpm preparation -> configured verifier
 -> existing workspace and fresh remote-head guards -> commit/push
```

Text equivalent: prepare dependencies at each actual verifier boundary, after
candidate changes and in that verifier's private credential-free environment.
A previous install or successful application CI is never a readiness witness.

### Architecture, bounded configuration, and security

`GitCommitAdapter` captures a source-only dependency preparer before mutation.
The infrastructure adapter resolves the provisioned external `pnpm.cjs` once, including the reviewed pnpm/action-setup package layout behind its PNPM_HOME .bin shim; that shim is never executed;
it rejects candidate-local tools, Corepack/arbitrary shell wrappers and unsupported source
platforms. Its fixed version probe MUST run in the trusted tool directory:
pnpm 10.12.4 can load candidate hooks for `--version` even with
`--ignore-pnpmfile`. The install runs at the current candidate root, with fixed
argv: frozen lockfile, dev dependencies included, lifecycle scripts and pnpmfile
hooks disabled, manager auto-switching disabled, silent bounded output, and an
ignored `.tmp/copilot-verification-store` shared only as a package cache across
fresh verifier profiles. Cache symlinks, including dangling links, are rejected with no-follow entry metadata checks; absence is accepted only for ENOENT and metadata access errors fail closed. The same presence rule rejects dangling source npmrc entries; cached packages never
substitute for installing/revalidating the current graph. Existing runner checkout
cleanup owns ignored dependencies/cache; private HOME cleanup runs on success and
failure. This is not an OS sandbox against same-user hostile processes.

Supported source metadata is deliberately closed: root name `@vypdev/copilot`,
`packageManager: pnpm@10.12.4`, root `pnpm.overrides`, and workspace `packages`/
`overrides`. At most 32 member paths of 200 ASCII characters use literal relative
segments (no globs, parent traversal or absolute paths). Package/workspace
manifests are regular single-link contained files, at most 128 KiB each; the
frozen lock is at most 4 MiB. Descriptor identity uses exact BigInt device/inode
facts and bounded reads. Member pnpm configuration, `.npmrc`, plugins and unknown
workspace settings fail closed with `unsupported-graph`; they need a reviewed
policy change, not execution of candidate bootstrap. Candidate Git identity is
bound before/after preparation; tracked/index/publishable changes withhold the
verifier. Each child process is capped at five minutes and 64 KiB captured output;
the existing 20-command and 120-minute job budgets remain. Cancellation retains
ordinary runner cleanup semantics; no application-finally guarantee is claimed
for a force-killed process.

Closed domain facts own diagnostic validation. The existing shared command runner
classifies dependency/setup/runtime/command failure, preserves its one-based
command ordinal, and exposes only an allowlisted pnpm script label or
`configured-command`. Application sync owns abort and a nonretryable verification
result. The workspace adapter verifies the original head after abort; an abort
failure MUST yield `unverified`, never a restoration claim. Remote-head, protected
path, hook-isolated commit and guarded reset rules remain authoritative. No new
provider permissions, model calls, automatic retries, comment streams, labels,
configuration files or release operations are introduced. Existing architecture,
workflow mutation and semantic error validators enforce these boundaries.

### Product states, UI, and recovery

| State | User/operator view | Next action |
|---|---|---|
| Preparing | Run log: “Preparing candidate workspace dependencies…” | Wait; no action |
| Blocked graph/tool | Verification command 2, `pnpm run typecheck`, stage `dependencies`, reason `unsupported-graph`/`tool-unavailable` | Repair frozen candidate metadata or same-job source provisioning |
| Setup/runtime blocked | Distinct `repository-setup`/`runtime` stage | Repair reviewed same-job prerequisites |
| Command failed | `command` stage and bounded label/ordinal | Correct the configured verifier/code |
| Failed, restored | No sync commit/push attempted; original SHA and `restored` | Repair cause, then retry original command |
| Failed, uncertain cleanup | Original SHA and `unverified` | Inspect runner before retrying; do not reset moved work |
| Complete | Existing verified merge result and commit SHA | Observer converges normally |

Representative existing result-card body (the surrounding card retains its
native issue/PR/run links, correlation UUID and Check/Job Summary renderer):

```markdown
Impact: Branch synchronization stopped at verification command 2
(pnpm run typecheck): stage dependencies, reason unsupported-graph.
Action: Repair the frozen candidate workspace graph, then retry /copilot sync-branch.
Retained state: No synchronization commit or push was attempted.
Original head: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa. Local rollback: restored.
Retryable: No
```

English/Spanish catalogs provide complete impact/action/retained-state copy;
existing locale fallback and semantic text/Markdown rendering remain. Closed
technical codes are textual, not color-only. No raw argv, subprocess output,
provider body, credential, private path or arbitrary URL reaches this recovery.
`Retryable: No` means blind repetition is not a repair; it does not prove a failed
package fetch was permanent. Operators inspect provisioning/graph and retry once
corrected. No blanket transient classification is inferred from exit 1. A later
reporting failure cannot undo or mislabel an already completed push.

### Test budget, documentation, acceptance, and rollout

Incremental floor: **76 distinct cases**, counted only here: 56 source adapter/
security/real-Git cases (including clean and fixed-conflict workspace transitions,
version-probe directory, bounded descriptor changes, cache/path rejection and
credential-free ordering); 13 closed diagnostic validation cases; 4 sync failure/
rollback/localization cases; 1 workspace restoration guard; 1 workflow mutation;
1 additional complete bilingual recovery catalog fixture. Existing verifier,
consumer setup, credential, dry-run/race/publication suites remain required and
are not recounted. New pure diagnostic policy MUST have 100% branch coverage;
all modified coverable lines MUST be covered without partial lines in Codecov
against the actual PR base. Repository global/module budgets remain unchanged.
Real pnpm 10.12.4 replay supplements deterministic test doubles: it proves the
old graph misses a member dependency, candidate install resolves it, install/
pnpmfile hooks do not run, and Git restores the original head. Record actual host
and any source-platform test override; this is not native Linux job acceptance.
Remote Linux/macOS/Windows CI and complete final-head review remain merge gates.

Documentation changes: verification reference (ordering, limits, source versus
consumer setup), branch synchronization guide (safe failure/rollback/retry),
troubleshooting (default-versus-candidate graph), this SDD and companion
cross-references. Catalog evidence and generated index MUST stay current.
Acceptance requires: current graph on clean/fixer paths; no readiness cache;
unsafe/missing metadata/tool/process/candidate failure withholding verifier and
push; exact restored/unverified semantics; unchanged consumers and native setup;
closed bilingual copy; workflow distinguishing the fixed trusted tool seed from mandatory candidate readiness; full tests,
coverage, build/package, docs/spec/workflow validators and Graphify update.

Rollout is deliberately separate: merging this change to `develop` alone does
not update the `master` runtime used by comment events. A separately authorized,
reviewed promotion must include both runtime bundles and coordinator before
retrying affected PR sync commands. Do not retry an old installed runtime and
claim acceptance of this fix. No release/tag/deployment is authorized here.
Rollback uses the prior complete runtime/workflow pair and preserves remote work.
Implementation order is contracts/regressions, adapter and UI, workflow/docs/
catalog/bundles, full final-head checks, then separately approved adoption.
DoD: all acceptance above, no findings, strict Codecov, explicit protected-path
human decision where required; native rollout evidence remains pending until the
new runtime actually runs in the comment job.

Primary operational references: [pnpm 10 frozen workspace installation](https://pnpm.io/10.x/cli/install), [pnpm hook behavior](https://pnpm.io/10.x/pnpmfile), and [pnpm/action-setup v5 installed package/bin layout](https://github.com/pnpm/action-setup/blob/v5/src/install-pnpm/run.ts). The candidate version-probe hook behavior above is separately established by the real 10.12.4 replay, not inferred from later pnpm versions.


## Authoritative relationships and historical advisory repair — issue #723

### Evidence, decision, and acceptance boundary

[Issue #723](https://github.com/vypdev/copilot/issues/723) records three independent
consumer observations: vaultstadio #79 received a synchronized/resolved card for
#80; zstandard release #170 received a sync command for maintenance #171 against
`master`; vaultstadio #89 retained actionable advice for dependency #74 after
that dependency merged and #89 acquired its own branch. These establish wrong
relationship discovery and misleading advisory lifecycle. They do not establish
wrong command routing, unauthorized Git publication, or lost branch contents.
The executable issue79/PR81 regression failed before this change: it returned
both contextual PR branches in addition to the configured issue79 branch.

The observer MUST resolve at most one primary parent/working pair per issue:

1. One valid schema-v3 durable issue configuration with distinct valid
   `parentBranch` and `workingBranch` is authoritative. Other PRs, even natively
   linked PRs, MUST NOT add or replace a second pair over that declaration.
2. Missing configuration or a valid v3 configuration with neither branch field
   MAY fall back to native GitHub evidence: an explicitly linked branch with
   an open PR, or an open PR's native closing/linked-issue reference. The head
   repository, linked ref repository, and referenced issue repository MUST match
   the bound repository for their respective evidence. A fork's same-named head
   or an identically numbered foreign issue MUST NOT count as local evidence.
3. Fallback MUST yield exactly one distinct valid parent/working pair after
   deduplication. Same-head/different-parent pairs are ambiguous. Multiple PRs
   for the identical pair remain one relationship. Arbitrary `#N`, contextual
   mentions, and textual closing keywords without a native link MUST NOT count.
4. Malformed, unsupported, duplicate, partial or invalid durable declarations
   MUST withhold fallback, rather than let weaker evidence override authority.
   Full `refs/heads/` configuration values and surrounding whitespace are normalized;
   native GitHub `name`/`headRefName`/`baseRefName` values remain exact short names,
   including a literal `refs/heads/` prefix. Distinct native pairs MUST NOT collapse
   after prefix removal or delimiter concatenation; pair keys serialize a tuple.
   Invalid refs are rejected rather than repaired into another branch.
5. Outer issue/PR inventories MUST be complete. Missing or repeated continuation
   cursors fail discovery before writes. A completed stream MUST stay completed
   while later pages of the other stream are fetched; re-querying its first page
   MUST NOT re-enable it. Native fallback requires complete nested
   linked-branch and closing-reference inventories; truncated/unknown evidence
   withholds fallback. Durable authority does not depend on those optional lists.

GitHub interprets closing keywords against the default branch and exposes native
issue links separately; this observer MUST consume the native relation rather
than emulate GitHub's prose parser. The existing PR-link workflow preserves
native links for non-default target branches. See the primary
[GitHub linking contract](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue).

No secondary advisory is retained in this release. A future product requiring
multiple secondary relationships needs a separate scoped command and UX contract;
it MUST NOT silently reintroduce unqualified issue synchronization guidance.

### Flow, lifecycle, and race behavior

```mermaid
flowchart TD
  P[Parent or current working branch push] --> A{Valid durable pair?}
  A -->|yes| C[Select only configured pair]
  A -->|absent| N{Complete unique native pair?}
  A -->|invalid| X[No comparison or publication]
  N -->|yes| C
  N -->|no| X
  C --> F[Re-read native open issue and current relationship]
  F --> D[Compare current pair and inventory owned cards]
  D --> R[Retire verified cards for other pairs in place]
  R --> S[Reconcile current stale or aligned card]
```

Every write MUST re-read native open issue identity and resolve the same current
issue/conversation/parent/working relationship. A configured issue re-read is one
conversation query; unconfigured native fallback uses the complete inventory.
Closed issues keep the existing terminal retirement path before locale or
comparison work. Changes/unavailable reads fail closed with no further writes.
A post-write failure retains completed effects; no rollback may overwrite a
subsequent human or concurrent bot edit.

At the next eligible parent/current-branch observation, the observer MUST also
repair previously published status cards for other pairs on the same issue:

- Accept only a positive safe comment ID, trusted bot author, parsed current
  publication schema, exact issue target, branch-sync topic, recognized dependency
  key and recognized comparison/aligned/closed/relationship-retired source.
- Exclude the current pair's key. Preserve its active card byte-for-byte until
  normal current-pair reconciliation. Never infer authority from visible prose.
- Process at most **20** historical cards per issue/invocation. Exceeding the
  bound or lacking freshness capability fails before historical edits; do not
  silently truncate the inventory. There is no new user-configurable knob.
- Require original author/target/body-digest freshness immediately before edit,
  plus current native issue/relationship fences. Preserve the comment ID and old
  durable key; replace its body with a neutral historical notice naming the
  verified current issue, working branch and parent. No create/delete, new action
  notification, Git, label, command execution, or agent is reachable from repair.
- Verify final owned body and relationship after every edit. A lost response may
  converge only when the exact final body is read back; an acknowledged write
  without matching readback MUST fail. Equivalent concurrent repair can be
  adopted only after readback and the current-relationship fence.
- Identical replays perform no update. Native issue closure can subsequently
  retire the historical notice; if that pair later becomes current again,
  normal comparison reactivates its status without inventing an aligned-to-stale
  transition from a relationship-retired state.

This is opportunistic recovery, not a global comment migration: no eligible push,
no provable primary relationship, unsupported old marker, or more than 20 matching
historical cards leaves recovery pending. Context-only pushes to an unrelated
branch do not trigger issue repair. Historical immutable transition notifications
remain historical pointers; their status-card targets are neutralized. A maintainer
can trigger the ordinary observer with a legitimate parent/current-branch push
once current authority is established. Do not repeat a sync command merely to
retire a wrong advisory.

### Representative UI and diagnostics

```markdown
## Previous branch advisory retired

The current relationship for issue #89 is `bugfix/89-authorization`, with parent `develop`.

This previous card concerns a different relationship and no longer provides
instructions for this issue. Retirement does not certify synchronization of
either branch.
```

Spanish uses the complete bundled equivalents: “Aviso anterior de rama retirado”,
“La relación actual de la issue #89 es …”, and an explicit statement that retirement
does not certify synchronization. Other locales use the existing atomic catalog
resolution/fallback. Refs retain existing bounded safe rendering. The current
card alone may say “Action required” or “Branch synchronized” after comparison of
its actual pair. Retiring another card MUST NOT claim that the current issue's
recommendation was resolved. Results retain exact issue/parent/working identity
and acknowledged `retiredCards`; failed reconciliation reports incomplete work
and preserves those effects without exposing provider error prose or credentials.

### Architecture, tests, documentation, rollout

Discovery stays in the data adapter/pure policy; GraphQL supplies native identity
and completeness, not product wording. A small pure application selector scopes
historical cards. Its workflow receives only comment-update, freshness and read
fences. Composition binds the existing reply-request read capability. Existing
command authorization, verification, branch protection, merge preparation and
trusted publication remain unchanged. No consumer edits, repository variables,
credentials, new flags, release, or default-runtime promotion are part of #723.

Incremental floor: **59 distinct new cases**, conservatively counted by new test
declarations rather than parameter rows: 20 dependency-policy cases beyond the
six-case baseline; six repository/freshness cases; nine observer race/lifecycle
cases; 23 historical repair/ownership/bounds/readback/partial/locale cases; one
native closed-lifecycle convergence case. The modified existing adapter cases
also enforce incomplete-page failure without being counted again. Cover issue79,
release170 and dependency74→issue89, positive native links, fork/foreign identity,
ambiguous/malformed/partial evidence, unsafe refs, forged cards, 20/21 boundary,
concurrent edits, lost writes/readback, partial effects, replay, and current-pair
reactivation. Existing global/module budgets remain; dependency authority and the
new pure retirement selector and its bounded repair workflow MUST reach **100% lines/statements/functions/branches**.
Codecov MUST show all changed executable lines covered, with zero changed-line
misses or partials on the final PR head. Full Jest, extension, types/lint,
workflow/spec/documentation, build/package checks and Graphify update are required.

Update the branch-sync user guide and semantic-publication companion; catalog
and communication-ledger evidence MUST remain current and nonduplicated. The
59-case primary allocation belongs here; the communication ledger references
its presentation subset rather than counting a second independent acceptance
budget. Rollout occurs only when the consuming workflow actually uses the fixed
runtime; merging to `develop` alone does not promote a `master`-pinned comment
runtime. Rollback restores the prior coherent runtime but cannot restore retired
wrong advice as current fact. Acceptance requires successful current-head remote
review, all applicable checks and explicit complete Codecov patch coverage.


Review follow-up (#748): the reported colon-bearing pair is invalid under
[Git's ref rules](https://git-scm.com/docs/git-check-ref-format) and was already
rejected by the branch validator. Three additional cases distinguish that premise
from a reproduced native-name collision: `topic` and `refs/heads/topic` are distinct
valid short names, but unconditional prefix removal had deduplicated them and
could select the wrong linked branch. Both native-name regressions failed before
the correction. Only durable configuration accepts full-ref notation; provider
short names stay unchanged, and pair keys use JSON tuple serialization. Existing
positive identical-pair deduplication and strict ambiguity tests remain required.

## Catalog profile diagnosis and preserved recovery — #779

### Observed problem and selected boundary

The immutable before/adopted inputs cited in issue #779 both contain sixteen
legacy owners: specs arrays, combined evidence arrays, title-case statuses and
three null verification dates. All four fetched catalog/index blobs match both
their GitHub identities and the report's SHA-256 receipts. Their first absent
SDK field is workflows. The current refresh rejects evidence shape before
identifying the profile; a clean prepare throws a generic retryable workflow
failure. The actual consumer run aborts its merge without publication.

This correction adds diagnosis and a reviewed recovery route. It does not certify
the consumer's schema, execute its validator or convert its metadata.

### Requirements, ownership and state

catalog-profile-R01: classify the catalog as SDK v1, legacy combined evidence,
repository-native, ambiguous or unknown before model-assisted catalog work or
derived-index output. Recognize a complete SDK field set even when it retains
opaque legacy evidence as extension data. Mixed owner dialects and partial
legacy-to-SDK representations must not be silently normalized. Keep the existing
10 MiB metadata/index/output boundaries; new public numeric facts are integers
bounded by that byte limit, with zero denoting the document and positive values
denoting one-based capability positions. No new configuration or permission is
introduced.

catalog-profile-R02: report only closed profile, field and phase identifiers and
the bounded capability position. The legacy case identifies profile
legacy-evidence, capability 1 and field workflows. JSON/root failures identify
their document scope. SDK shape/path failures retain their corresponding closed
field/position when available. Raw IDs, titles, paths, statuses, dates, provider
text, schema URLs and evidence values never become public recovery operands.
Forged, extra, missing or out-of-range facts fail closed. Operator logs capture
the diagnostic before abort; the correlated CLI/GitHub reply retains it.

catalog-profile-R03: preserve the current clean-merge and conflict boundaries.
A clean unsupported catalog must abort before staging, verification, commit or
push. If the catalog is already readable during a relevant conflict, classify
it before the fixer. When catalog JSON is conflicted, read the two immutable
source blobs with regular-mode, size and object-ID checks: ordinary SDK/SDK
conflicts retain their normal fixer flow; unsupported or mixed formats stop
before the fixer. A clean reviewed migration that produces valid SDK metadata
must remain possible even when the old child used a legacy catalog. Do not make
the old child format an unconditional permanent blocker.

Catalog JSON changes and original JSON/index conflicts use this preflight.
Unrelated merges retain their normal behavior. After resolution, repeat the
normal full catalog/evidence validation. Only refreshes already admitted by the
original merge/conflict path set use the bundled trusted index publisher;
all other relevant catalog/index validation is read-only.
Preserve metadata bytes and all existing HEAD/MERGE_HEAD, conflict path, index,
whitespace, complete credential-free verification and remote-head controls.
Never execute a validator or script supplied by the merged branch.

catalog-profile-R04: carry structured catalog failures through both prepare and
resolved-merge validation. Preserve the existing boolean refresh wrapper for
callers while the workspace uses its detailed result. A new closed recovery
descriptor distinguishes compatibility from generic retryable workflow failure;
unsupported/ambiguous profiles require reviewed compatibility work, and invalid
SDK data requires correction. Abort status is completed or unverified; completed
means the abort call finished, not a new claim of verified application readiness.
If abort fails, show unverified local state and require inspection before retry.
No synchronization commit/push is attempted on this path.

catalog-profile-R03a (review finding, declared before correction): a conflict in
either catalog JSON or its index requires profile preflight. Conflicted JSON
uses both immutable originals even if the index merged without conflict or Git
left readable JSON without text markers (for example with a binary merge
attribute). A
metadata-only clean update receives the same full SDK validation. Readable
metadata changes are also classified before resolving unrelated conflicts;
their complete read-only validation runs after that resolution. Preserve the
original write authority: only an already-conflicted index or the existing clean
merge that changed both metadata and index may be regenerated. JSON-only
resolutions use read-only full catalog/index validation. If their canonical
index would differ, stop with a closed index-output diagnostic and preserve the
protected index; do not add it to the conflict set or write/stage another path.
An unrelated merge remains unchanged. No new user configuration is introduced.

Reserve at least **8 additional regression cases** for this correction beyond
the primary 48-case floor: four real JSON-only Git merges covering unsupported
originals and compatible SDK originals, two resolved JSON-only failures
(invalid SDK and noncanonical protected index), and two direct read-only index
validation cases. Verify no fixer/publication on unsupported preparation and
no index mutation or extra staging during read-only validation. The existing
full coverage, native-platform, protected-path and zero-active-finding gates
remain required.

catalog-profile-R05: reuse the existing correlated failure reply, with complete
English/Spanish content and the existing whole-catalog fallback for other
locales. No new card, command, timeline notification or settings flow is added.
Insert the trusted recovery-guide URL and existing sync command after
localization; catalog or translation data cannot select either destination.

Representative English content:

> Impact: Branch synchronization stopped at catalog compatibility. Profile:
> legacy-evidence; capability position: 1; field: workflows.
>
> Action: Review the catalog compatibility guide. Preserve the original
> evidence/readiness/history; obtain a reviewed compatible adapter or complete
> an explicitly reviewed lossless SDK mapping, then retry the existing command.
>
> Retained state: No synchronization commit or push was attempted. The
> compatibility check did not rewrite catalog/index data. Local abort: completed.
> Unverified abort requires workspace inspection before retrying.

Spanish conveys the same state/action/retention. Technical profile and field
codes are stable operands. Existing correlation and workflow links remain.

### Lossless maintainer recovery and compatibility

catalog-profile-R06: document a concrete review checklist. First preserve the
original catalog/index and both source object IDs. A repository retaining its
own schema/readiness must obtain a reviewed compatible adapter. A maintainer
choosing SDK v1 must explicitly map owner/spec identity and evidence roles,
retain every combined/directory evidence value and historical/null verification
fact in reviewed extension metadata, and select actual regular implementation
files only when they exist. The proposed-state contract from #777 permits honest
empty implementation arrays. A metadata-review date is a new reviewed fact,
not manufactured application/test verification; preserve the original null/date
history separately and keep unresolved decisions/readiness intact.

Review the mapping with the repository's own standards and normal CI outside
this Action, regenerate with the matching reviewed SDK and retry the original
sync command. No automatic migration, gate disablement, catalog deletion, fake
source/tests/date or exceptional recovery push is offered. Our consumer access
is read-only. Matching legacy profiles alone do not make them supported, and a
passing consumer validator does not grant an SDK publication adapter.

~~~mermaid
flowchart LR
    A[Authorized exact-head merge preview] --> P[Classify relevant catalog]
    P -->|SDK| V[Normal path and bundled contract checks]
    V --> W{Index refresh authorized by original paths}
    W -->|Yes| I[Trusted derived index publisher]
    W -->|No| J[Read-only canonical index check]
    I --> F[Full verifier and head fences]
    J --> F
    F --> C[Trusted normal commit and push]
    P -->|Unsupported or invalid| D[Closed profile field and position]
    D --> B[Abort and existing correlated recovery reply]
    B --> R[Reviewed compatible adapter or lossless maintainer mapping]
    R --> A
~~~

Text equivalent: classify the relevant catalog before catalog model/output work;
SDK input proceeds through unchanged safety/verification controls, while
unsupported data aborts and requires reviewed compatibility recovery. Retry
does not rewrite the original format automatically.

### Numeric test budget and executable acceptance

Reserve at least **48 distinct additional cases** before implementation:

| Area | Minimum | Observable risk/outcome |
|---|---:|---|
| Pure classification and closed facts | 16 | SDK/proposed/extension, native/legacy/mixed/unknown, root/version/array failures and forged bounds |
| Filesystem and index boundary | 10 | First field/position, size/mode/links/traversal, no downstream validator/output for unsupported data |
| Real Git preparation and abort | 10 | Clean/conflicted legacy, SDK/SDK conflicts, clean reviewed migration, replay and exact catalog/index/ref retention |
| Application ordering and failure | 6 | No fixer/verifier/push on rejection; clean/conflict diagnostic propagation and failed abort |
| Presentation and recovery | 6 | English/Spanish, complete fallback, fixed guide/command, malformed descriptor and preserved lossless history |
| **Total** | **48** | Existing cases and source receipts are not counted again |

The pure classifier/fact guard must reach 100% all coverage metrics. Changed
adapters, orchestration and shared recovery modules must meet the existing
95% statements/lines and 90% branches/functions floors; retain every prior
module/global budget. All changed coverable lines, including branches, require
100% actual-base Codecov diff coverage. Preserve existing platform capability
skips without adding incident-specific skips or timeout increases.

Replay both exact consumer catalog/index pairs against the original and
corrected preflight using trusted upstream code and owned temporary files.
Record original evidence-shape rejection versus the new closed compatibility
diagnostic, zero validator/model/writer calls and unchanged hashes. This
preflight receipt does not claim a complete consumer merge or application run.
Owned SDK/legacy scratch repositories prove actual abort/ref preservation and
SDK positive synchronization with the normal verifier and all push fences.

Update this owner, the semantic-publication companion, catalog evidence and
branch-sync/recovery guides together. The presentation subset is referenced
from the primary 48-case allocation, not added again to the communication
ledger's existing 135/146-case budgets. Run focused tests, full root/extension
coverage, build/package/web/types/lint, documentation/workflow/specification
contracts, Graphify and normal commit hooks. Fresh exact-head CI, every platform,
Codecov actual diff and complete review without active findings gate the
authorized develop merge. No release or consumer adoption is authorized here.


## Generated merge inputs — issue #937

The Action combination of PRs #938 and #939 prepared only two conflicts, then
passed every configured verifier. Canonical rebuilding changed automatically
text-merged ncc outputs after staging, so the unchanged `unstaged-changes` fence
correctly aborted publication (run 42473727507). Treating generated text as source
had hidden the regeneration work from the fixer's admitted path list.

The SDK repository declares `merge=binary` for its four checked-in ncc entry
bundles and `build/api/**/*.d.ts`. Keep text diffs and all existing whitespace
rules. When both sides modify these artifacts, Git exposes explicit conflicts;
resolve admitted source conflicts, run the existing offline canonical build,
inspect its complete output and return only changes inside the original conflict
list. The Action stages these resolutions before verification. An unlisted
change, altered index, stale head or post-verification mutation still aborts.
No generic conflict permission, staging-after-verification or consumer attribute
installation is added. Ordinary source merging and one-sided generated changes
keep their existing behavior. Remove the attributes to roll back this repository
policy; the strict verifier fence must remain.

Flow: two-sided generated edits → explicit conflict paths → source resolution
and canonical regeneration → trusted staging → unchanged full verification →
head/index checks → normal Action publication. A failed boundary returns the
existing closed diagnostic and publishes no synchronization commit.

Allocate **three additional distinct cases** in
`generated_artifact_merge_policy.test.ts`: C01 covers all four bundles and
repeatable canonical output, C02 covers nested API declarations, C03 covers
ordinary disjoint source merging and clean one-sided generated changes. These
are real owned temporary Git repositories with no remote, isolated configuration
and disabled fixture hooks. Both generated-conflict cases must fail before the
attributes are installed; all three must pass afterward. Retain the existing
real-Git tests rejecting verification mutation and protected-index changes.
Allocate these three cases once in the semantic-publication ledger; matrix
executions and existing guard cases add no new allocation. Update contributor
and branch-sync documentation, catalog evidence and generated catalog, run the
specification validator, and require a fresh Action-owned combination plus the
normal exact-head CI, coverage and review gates before claiming publication.


## Eligible-conflict refusal diagnostics — issues #911 and #937

The original Domus #911 job reports ten conflicts including a workflow, then
returns generic retryable workflow.failed without invoking the fixer. The current
eligibility policy still refuses sensitive paths and over-20 conflict sets, but
omits structured recovery for these two reasons. Preserve both safety refusals;
carry a closed reason and counts into the existing error UI instead of losing
that decision during formatting. Expose no raw path or provider prose.

Add separate protected-path and conflict-limit recovery variants, complete English
and Spanish messages, fixed command guidance and nonretryable refusal. Preserve
--no-agent, missing fixer, dry-run, abort, original heads and publication fences.
The flow is preview → eligibility decision → safe abort → reason/count/action;
ineligible sets invoke no model, verifier, author lookup or push. An already
failed abort must not claim restoration; these variants claim only no publication.

Allocate **eight additional distinct regression declarations**: the original ten
Domus paths, the 21-path refusal, pre-existing option/configuration precedence,
protected-path and count privacy, complete bilingual rendering, descriptor
rejection, full-use-case zero-effects/abort, and fresh eligible recovery. Existing
coverage and actual Git mutation guards remain required and are not recounted.
Update branch-sync/operator/error guides, catalog evidence and the semantic
publication ledger together. No new configuration or permission is introduced;
rollback removes the new presentation while retaining the safety refusal.

### Freeze canonical build outputs after trusted preparation — #1014 (2026-12-09)

Native PR #1011 synchronization [run 48362949792](https://github.com/vypdev/copilot/actions/runs/48362949792)
resolved the original conflicts and then stopped before push with the closed
`unexpected-paths` diagnostic at verification: two added paths, both canonical
bundles. The earlier fixer instruction asked the agent to build while preserving
the original conflict-path set. A build may legitimately change another
checked-in canonical bundle after the merge resolution; freezing the original
porcelain set before that build makes the later guard reject the verified merge.
The exceptional recovery of #1011 is incident evidence, not the normal workflow.

When a prepared merge has an original conflict in one of the four checked-in
bundle entrypoints and the bounded configured verification list includes the
exact `pnpm run build` command, the trusted Action MUST run that same offline
build once in the credential-free verification environment after checking the
agent's original path/index boundary and resolving any owned catalog metadata,
but before trusted staging and the final resolved path-set freeze. The fixer
MUST leave generated conflicts to this build. The build MAY change only
`build/cli/index.js`, `build/api/index.js`, `build/github_action/index.js` and
`build/deployment_recovery/index.js`; each changed output MUST be a regular file.
The build MUST NOT stage an index entry. Trusted infrastructure stages the
original conflict set plus only actual canonical output changes, checks both
working and staged marker/whitespace rules, and freezes the resulting paths and
protected index identities. The later configured build MUST reproduce those
bytes; any later added path, unstaged edit or staged bundle mutation blocks
publication. The three older ncc whitespace exceptions remain exactly three;
this change does not exempt `deployment_recovery` or source whitespace.

```mermaid
flowchart LR
  M[Prepared exact-head merge] --> A[Agent resolves source conflicts]
  A --> G[Action checks original paths and index]
  G --> B[Credential-free configured build]
  B --> S[Validate fixed outputs and trusted staging]
  S --> F[Freeze resolved paths and index]
  F --> V[Full verification and remote-head fences]
  V --> P[Normal push]
  B -->|invalid output or failure| X[Abort without push]
  V -->|later mutation| X
```

Text equivalent: prepare the exact merge, resolve only non-generated conflicts,
check that the agent stayed within its original authority, build canonical
outputs in isolation, validate and stage only fixed outputs, freeze the
resolved state, run every configured verification and final remote-head check,
then push normally. A failed build, unexpected output or later mutation stops
before publication and retains the original remote heads.

No new user setting, permission, runner privilege, migration or persistent
state is introduced. If the exact build command is absent, the fixer retains
the previous instruction to regenerate listed bundle conflicts with its existing
offline build and keep every output inside the original conflict list; the
Action does not run an additional preparatory build. If no canonical bundle is
conflicted, the existing path and verification behavior applies. The fixer
instruction and Action preparation MUST select the same configured-build branch.
The application use case selects the configured command; the workspace adapter
owns Git identity, path, mode and index checks; the Git adapter runs the build
without inherited credentials or caller-supplied environment. The Action's
existing correlated result card remains the user surface. For example:

> **Branch synchronization stopped during bundle preparation.** The configured
> build failed, so no synchronization commit or push was attempted. Inspect the
> build on this exact merge and retry `/copilot sync-branch` after correcting it.
> The original remote branch heads are retained. Technical code:
> `generated-bundle-preparation-failed`.

The card's existing English/Spanish recovery and link behavior remains; no
new notification, command or label is added. Only fixed diagnostic codes,
phases and counts may enter logs. Paths, build output, provider data and
credentials stay private. A failed local abort is reported as unverified, not
as restored. Dry-run, `--no-agent`, moved heads, protected paths, ordinary
non-bundle merges and existing in-flight operations keep their current rules.
Rollback is an ordinary source commit; it does not rewrite a published merge.

The incremental budget is **ten distinct real-Git cases** plus **two prompt
branch controls** for configured and absent build commands:

| Area | Cases | Required behavior |
|---|---:|---|
| Normal use case | 1 | Configured build, second verifier build, exact-head normal push and two-parent merge |
| Preparation and output boundaries | 5 | Canonical addition succeeds; thrown and returned build failures, foreign added path and changed tracked non-bundle path stop before stage |
| Index and post-freeze fences | 2 | Build index mutation and later staged bundle mutation fail |
| Compatibility and later path guard | 2 | No configured build retains refusal; later foreign path addition fails |
| **Total** | **10** | No case is counted twice |

The foreign-path test also checks that the diagnostic omits its private name.
The prompt controls assert that only the configured-build route defers bundles
to the Action; the absent-build route retains the original fixer build and
conflict-path boundary.
The real-Git fixture uses a 30-second test timeout for shared-runner scheduling;
no production verification deadline, retry count or acceptance threshold changes.
Retain all existing branch-sync real-Git, moved-head, no-force, catalog,
communication-budget, marker/whitespace, verification, workflow, coverage and
platform gates. Changed-module and repository coverage floors remain in force;
the new branch condition must be covered by positive and negative tests. Update
the [branch synchronization operator guide](../docs/issues/branch-synchronization.mdx)
and catalog test evidence. Acceptance requires the ten cases, full local
verification, exact-head CI and native review with zero unresolved findings;
the Action must reproduce the original generated-output shape without a force
push, while every later unexpected path and remote-head change still refuses.

## Bounded managed-branch comparison diagnosis — issue #1322 (2026-12-28)

Status: implementation candidate. The existing observer contract above remains
implemented; this extension is accepted only after its tests and a live
same-head observation. No release or credential change is implied by local tests.

### Evidence, decision, and product journey

Branch Sync on [PR #1321](https://github.com/vypdev/copilot/pull/1321)
failed on three heads; the latest is [run 52210640548](https://github.com/vypdev/copilot/actions/runs/52210640548).
The observer reported `Unable to compare branches` / `provider.unavailable`.
An operator comparison of the public managed refs succeeded, but it used a
different credential. The protected [PAT health run 52215202947](https://github.com/vypdev/copilot/actions/runs/52215202947)
passed authentication and repository metadata reads; it did not test the
comparison endpoint or the Action's effective refs. The cause of the failed
comparison is therefore still unknown. The denied optional Check publication
is a separate result and must not replace the comparison failure.

GitHub documents Contents read for [compare two commits](https://docs.github.com/en/rest/commits/commits#compare-two-commits).
It reserves [Check Run creation](https://docs.github.com/en/rest/checks/runs#create-a-check-run)
for GitHub Apps with Checks write. The ordinary-branch workflow deliberately
runs with `contents: read`; this extension does not grant Checks write to code
from an untrusted branch or substitute an operator credential.

```mermaid
flowchart LR
  P[Managed branch push] --> R[Resolve authoritative relationship]
  R --> C[Read-only GitHub comparison]
  C -->|success| S[Current branch status card]
  C -->|HTTP or transport failure| F[Bounded reason and correlation reference]
  F --> B[Stop without a new recommendation]
  B --> O[Report optional Check publication separately]
```

Text equivalent: a push resolves the current managed parent and working branch,
compares them through the read-only provider port, and updates the normal status
card only on success. A failed comparison records its operation and bounded
HTTP/transport reason, stops before a new recommendation, and keeps any optional
Check publication warning separate. Repeated, stale, canceled, or moved-head
events retain the existing relationship and freshness fences.

The primary operator view is the existing failed Branch Sync job and its
Job Summary. Representative additional content for a 404 is:

```text
Branch Sync could not compare the managed branches.
Reason: repos.compareCommits / http-404; required permission: contents-read.
Action: inspect both managed refs and the workflow credential; correct the
cause before retrying. Existing issue and PR state was preserved.
Reference: <correlation ID>
```

For a pending run, the current job remains pending without a success claim.
For a successful comparison, the existing aligned or stale card remains the
primary view. If a separate optional Check write fails after a comparison
failure, the primary comparison code and reference remain inspectable and the
Check warning is secondary. No new comment, label, notification or setting is
introduced. The existing English and Spanish catalogues render the same
semantic facts; arbitrary locales retain their whole-catalog fallback.

### Architecture, trust, and operations

The pure domain admits only `repos.compareCommits`, a closed HTTP/transport
reason, and `contents-read`; provider bodies, branch names, credentials, URLs,
and arbitrary keys are rejected. The GitHub adapter maps SDK failures at the
read boundary and the observer use case preserves the typed error without
issuing a card. Presentation localizes the closed descriptor and keeps a
correlation reference. The Action entry and optional Check publisher remain
separate from comparison policy. Dependency direction remains domain <-
application <- adapter/composition, with no provider DTO in the use case.
Existing architecture, workflow-permission, catalogue and specification checks
enforce that boundary.

Configuration and persistence: not applicable; this is a fixed safety
diagnostic for the existing read-only comparison. There is no migration or
automatic retry. Existing cards and PR state remain authoritative. A known
transient transport/rate failure may be retried after provider recovery; a
missing ref, authorization denial, or unclassified cause requires inspection.
Rollback removes the diagnostic projection, not historical failed checks.

### Test budget, documentation, acceptance

| Area | Minimum distinct cases | Risk covered |
|---|---:|---|
| Domain descriptor and validation | 6 | Closed operation, permission, reason, and forbidden extra facts |
| GitHub adapter | 7 | 401, 403, 404, 429, 503, timeout, unknown cause; no raw body |
| Observer use case | 1 | Typed failure retained; no aligned/stale card write |
| Presentation and localization | 3 | Catalogue completeness; English and Spanish bounded output |
| Optional publication integration | 1 | Secondary Check failure cannot replace comparison failure |
| **Total** | **18** | Distinct cases, with no double counting |

Use deterministic SDK fakes, no live token in unit tests. Changed-module and
repository coverage floors, full hook, generated bundles, workflow contract,
specification validator, CI, and native Review still apply. The branch-sync
operator guide and error reference MUST explain 404 versus authorization and
transport recovery and the separate optional Check limitation. Catalogue
evidence MUST include new domain/adapter/use-case/presentation tests.

Acceptance: a successful slash-containing managed ref still compares and
produces the prior card behavior; each mapped failure shows only its closed
reason and correlation reference, preserves failed state and does not publish
a new recommendation; an unknown raw cause is nonretryable and never leaks
provider text; a later successful live run must be recorded separately and
cannot erase the failed attempts. The optional Check denial must remain
distinct without granting write permissions to untrusted branch code. The
maintainer must review the live Action's effective compare result before
claiming the underlying access/ref problem solved. This extension is done only
after the above tests, documentation, full validation and exact-SHA Review pass.
