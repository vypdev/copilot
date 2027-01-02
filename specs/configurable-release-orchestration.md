# Configurable Production-First Release Orchestration

- Status: Implemented baseline; #1351 exact-head reconciliation proof pending
  final-head CI and Review; live rollout, human UX validation, and concurrency
  conformance hardening pending
- Date: 2026-09-09
- Last updated: 2026-12-30
- Owners: Copilot maintainers
- Scope: release and hotfix promotion, publication, reconciliation, and cleanup
- Related proposals:
  [`deployment-concurrency-and-state-fencing.md`](./deployment-concurrency-and-state-fencing.md)
  owns the P0-B implementation contract;
  [`architecture-quality-and-scalability-hardening.md`](./architecture-quality-and-scalability-hardening.md)
  owns sequencing and shared gates
- Implementation: `df972490` plus the documentation/validation follow-up recorded
  in the companion traceability matrix
- Required review gates: architecture, product UX, security, and operations
- Open validation gates: AC-40 and the human portion of AC-46 must be captured
  from a real GitHub release/hotfix flow on desktop/mobile and light/dark views;
  P0-B must replace the unproven issue-body compare-before-write guarantee with
  verified cross-workflow serialization and simultaneous-invocation evidence
- Standard: [Product Specification Standard](./README.md)

## 1. Summary

Copilot shall replace its post-publication, runner-blocking branch merge flow with
an event-driven and resumable release orchestration.

A release branch remains a frozen cut of the configured development branch. It
is prepared and validated on that branch, promoted to the configured production
branch through a pull request, and only then tagged and published. After
publication, the accepted production state is reconciled into the current
development line.

The recommended default is:

```text
development branch
  -> cut release/<version>
  -> prepare, build, validate and smoke-test release/<version>
  -> PR release/<version> -> production branch
  -> GitHub-managed merge after required checks
  -> tag the accepted production commit
  -> publish npm through OIDC
  -> publish the GitHub Release and update the major action tag
  -> reconcile production -> development
  -> close the launcher issue and clean temporary branches
```

Hotfixes use the same production-first promotion rule, but their source is the
latest production tag rather than the development branch.

The behavior is configurable through a bounded set of validated strategies.
Arbitrary source/target graphs and publication before production acceptance are
intentionally not configurable.

## 2. Problem statement

The pre-implementation project workflow documented by this specification:

1. prepares and commits version/build files on the release branch;
2. creates the version tag from the release branch;
3. publishes npm and the GitHub Release;
4. runs a second post-publication branch-completion path; and
5. creates `release -> main` and `release -> development` PRs concurrently.

This has four correctness and reliability problems:

1. The package can be publicly available before the production branch accepts
   the release.
2. Both reconciliation PRs use the same release head SHA. GitHub's Checks API
   lists checks for a Git ref/SHA, so checks associated with different PR bases
   can be observed together or satisfy a same-named required context.
3. The Action waits and polls inside one runner with a finite timeout, despite
   GitHub already owning branch protection, required checks, auto-merge, and
   merge queues.
4. The operation is not resumable. A partial success can leave the package
   published, PRs open or merged, the source branch retained, and the launcher
   issue in an inconsistent state. Re-running may fail because the `deployed`
   label, tag, release, package, or PR already exists.

The v3.3.1 audit demonstrated the shared-SHA and timeout problem: publication
succeeded, both release PRs were created from the same head, the custom waiters
saw checks belonging to both PR contexts, and the workflow timed out before a
third-party check completed.

## 3. Terminology and branch roles

The design uses semantic branch roles. Concrete names continue to come from the
existing configuration.

| Role | Existing input | Default | Meaning |
|---|---|---|---|
| Production | `main-branch` | `master` | The accepted, production-ready source line |
| Development | `development-branch` | `develop` | Integration line for the next release |
| Release source tree | `release-tree` | `release` | Prefix for versioned release branches |
| Hotfix source tree | `hotfix-tree` | `hotfix` | Prefix for emergency production fixes |
| Reconciliation tree | new `reconciliation-tree` | `sync` | Prefix for ephemeral back-merge branches |

### 3.1 Release origin

A release branch MUST be created from the exact commit referenced by
`development-branch` at cut time:

```text
release origin branch = configured development branch
release origin SHA    = development HEAD when the branch is created
release branch        = <release-tree>/<version>
```

Commits added later to development are outside that release. Only commits made
or merged into the release branch after the cut are additional release content.

The release origin branch and SHA MUST be persisted with the launcher issue.
Changing repository Variables after a release starts MUST NOT change its stored
origin, branch roles, version, or orchestration strategy.

### 3.2 Hotfix origin

A hotfix branch MUST continue to be created from the latest accepted production
version tag:

```text
hotfix origin ref = tags/v<current-production-version>
hotfix branch     = <hotfix-tree>/<next-patch-version>
```

### 3.3 Promotion and reconciliation

- Promotion moves a prepared release or hotfix into production.
- Publication creates external artifacts from the accepted production commit.
- Reconciliation carries the accepted production state, or the original source
  branch in canonical Gitflow mode, into the current development line.
- A reconciliation branch is an ephemeral branch created from the current
  reconciliation target and updated with the selected reconciliation source.

## 4. Goals

1. Never publish a new version before its promotion PR is merged into the
   configured production branch.
2. Tag the exact accepted production commit, not the pre-merge release head.
3. Delegate required-check and review enforcement to GitHub.
4. Do not keep a runner alive while waiting for PR checks or human reviews.
5. Resume safely after cancellation, timeout, duplicate events, or manual
   workflow re-runs.
6. Support both production-lineage and canonical Gitflow reconciliation through
   safe, documented strategies.
7. Support direct PRs, ephemeral reconciliation branches, merge queues, and
   create-only/manual merging through bounded configuration.
8. Preserve development commits made after the release cut.
9. Keep release and hotfix behavior consistent where their semantics overlap.
10. Make setup templates, project workflows, Action inputs, persisted issue
    configuration, documentation, and tests agree.
11. Make the launcher issue and managed PRs understandable as a coherent product
    without requiring maintainers to inspect workflow logs.
12. Preserve Clean Architecture boundaries and make them executable through
    dependency and contract tests.

## 5. Non-goals and fixed safety limits

The following behavior is intentionally not configurable:

1. A release cannot use the current development branch as the source of the
   production PR. The source is always the frozen release branch.
2. A release cannot be defined as `release -> current development ->
   production`; that can promote post-cut development work.
3. A new npm version cannot be published before its production PR is merged.
4. A version tag cannot point at a commit other than the accepted production
   commit.
5. Managed promotion cannot bypass branch protection or force-push a protected
   branch.
6. User-provided arbitrary DAGs, arbitrary refs, shell fragments, or JSON merge
   plans are not accepted.
7. Production-lineage reconciliation cannot use squash or rebase merge because
   it must retain production ancestry. Managed promotion and reconciliation use
   merge commits unless a future specification defines equivalent ancestry
   guarantees.
8. The workflow never merges the current development branch into production to
   make a reconciliation PR "up to date".

## 6. User-facing configuration

All values MUST be Action inputs, accepted by local/setup configuration, exposed
as repository Variables by setup, validated at the boundary, documented, and
snapshotted into the launcher issue when orchestration starts.

### 6.1 Strategy inputs

#### `release-reconciliation-strategy`

Default: `production-lineage`

Allowed values:

- `production-lineage`: promote `release -> production`, then reconcile the
  accepted production commit into development.
- `canonical-gitflow`: promote `release -> production`, then reconcile the
  release head into development.
- `manual`: stop after successful publication; do not create a reconciliation
  PR and do not close the issue automatically.

#### `hotfix-reconciliation-strategy`

Default: `production-lineage`

Allowed values:

- `production-lineage`: promote `hotfix -> production`, then reconcile the
  accepted production commit into the selected hotfix back-merge target.
- `canonical-gitflow`: promote `hotfix -> production`, then reconcile the
  hotfix head into the selected hotfix back-merge target.
- `manual`: stop after successful publication.

#### `reconciliation-pr-mode`

Default: `auto`

Allowed values:

- `auto`: use merge queue when the target requires it; otherwise enable native
  auto-merge when the PR is not immediately mergeable; merge immediately only
  when GitHub reports all target requirements satisfied.
- `auto-merge`: use GitHub native auto-merge. Fail with an actionable message if
  repository settings do not support it.
- `merge-queue`: enqueue the PR. Fail if the target or required integrations do
  not support merge queues. Readiness is derived from live classic protection,
  effective rulesets, and required producer contracts; see
  [`merge-queue-readiness.md`](./merge-queue-readiness.md).
- `create-only`: create/reuse the PR and wait for an authorized person or another
  system to merge it.

All PR modes are event-driven and have no runner wait timeout. Checks, reviews,
branch protection, and merge timing remain owned by GitHub.

#### `reconciliation-backmerge-mode`

Default: `auto`

Allowed values:

- `auto`: inspect the target rules and branch relationship. Use `sync-branch`
  when a direct PR cannot safely satisfy an up-to-date requirement; otherwise
  use `direct`.
- `direct`: open the second PR directly from the selected reconciliation source
  to its target.
- `sync-branch`: create a branch from the current target, merge the selected
  reconciliation source into it, and open the PR from that unique head.

The `direct` mode MUST fail with guidance rather than updating production from
development when strict target rules make the direct source out of date.

### 6.2 Hotfix target selection

#### `hotfix-active-release-policy`

Default: `prefer-release`

Allowed values:

- `prefer-release`: if exactly one active release exists, reconcile the hotfix
  into that release; otherwise reconcile into development.
- `development`: always reconcile into the development branch.
- `both`: reconcile sequentially into the active release, when present, and
  development. Each target MUST use a unique reconciliation head when their
  required checks can be target-dependent.

If more than one active release is detected and the policy needs an active
release, orchestration MUST enter `blocked` and request an explicit maintainer
decision. It MUST NOT guess.

### 6.3 Lifecycle and cleanup inputs

#### `reconciliation-tree`

Default: `sync`

The branch prefix used for managed ephemeral branches. The generated name MUST
be deterministic and collision-resistant, for example:

```text
sync/release-3.4.0-to-develop-<operation-id-prefix>
```

#### `reconciliation-cleanup`

Default: `all`

Allowed values:

- `all`: delete the release/hotfix source and all reconciliation branches after
  full completion.
- `source-only`: delete the release/hotfix source and retain reconciliation
  branches.
- `sync-only`: retain the release/hotfix source and delete reconciliation
  branches.
- `none`: retain all branches.

No source branch is deleted before publication and every required reconciliation
target completes.

#### `reconciliation-issue-completion`

Default: `close`

Allowed values:

- `close`: close the launcher issue after the complete configured plan.
- `keep-open`: leave it open and publish a completion comment.

`manual` reconciliation always keeps the issue open until a maintainer explicitly
marks the operation complete.

#### `orchestration-presentation-mode`

Default: `guided`

Allowed values:

- `guided`: show the current phase, completed/pending steps, one concise diagram,
  artifact links, the expected next transition, and any required human action.
- `compact`: show status, current phase, next action, and primary links without a
  diagram or expanded technical context.
- `quiet`: publish only the initial control-center comment, actionable failures,
  requests for human input, and final completion.

Operational facts, failure impact, and required user action are never hidden by
presentation mode.

#### `orchestration-diagrams`

Default: `true`

When enabled in `guided` mode, render a small GitHub-supported Mermaid flow in
the issue control center and managed PR descriptions. Every diagram MUST have an
equivalent textual phase table. Diagrams are never the sole source of status or
instructions.

#### `orchestration-comment-mode`

Default: `update`

Allowed values:

- `update`: maintain one durable issue control-center comment and update it as
  the operation advances.
- `milestones`: update the control center and additionally publish a bounded
  notification for promotion merged, publication completed, reconciliation
  blocked, and orchestration completed.

`milestones` MUST publish at most four additional lifecycle comments for one
operation. Duplicate event delivery cannot create duplicate comments.

### 6.4 Current configuration contract

The following inputs retain their current meaning:

- `main-branch`
- `development-branch`
- `release-tree`
- `hotfix-tree`
- `release-workflow`
- `hotfix-workflow`
- `repository-locale`, default `en-US`, used for repository/run surfaces such as
  the deployment Job Summary
- `issues-locale`, an optional override for the issue control center and issue
  milestones; empty inherits `repository-locale`
- `pull-requests-locale`, an optional override for managed PR titles and
  descriptions; empty inherits `repository-locale`

Every operation snapshots the complete canonical locale profile with the branch
and strategy facts, so changing repository Variables cannot switch language
mid-operation. State without that profile is invalid and cannot be resumed,
inferred, or rewritten.

### 6.5 Project publication timing

The active Copilot repository workflow additionally exposes bounded repository
Variables for npm visibility checks:

| Variable | Default | Allowed range |
|---|---:|---:|
| `NPM_VISIBILITY_POLL_INTERVAL_SECONDS` | `20` | 10-60 seconds |
| `NPM_VISIBILITY_TIMEOUT_SECONDS` | `600` (10 minutes) | 60-900 seconds |

These are project workflow settings, not generic Action inputs, because the
reusable setup release template does not require npm. Invalid, missing, or
out-of-range values fail validation before publication rather than being passed
to shell arithmetic unchecked.

An accepted publication can remain in npm validation before the version is
publicly visible. Polling MUST use the full configured elapsed-time window,
bound each registry lookup by the remaining budget, and clamp sleeps to that
budget. It MUST recheck elapsed time after each lookup before accepting its
result: a response finishing after the deadline cannot establish visibility.
An in-flight lookup finishing exactly at the deadline may succeed; no lookup
may start after the budget is exhausted. The bundled runtime of
`actions/github-script@v9` executes this policy, while the npm job's explicit
Node setup supplies the npm executable.

### 6.6 Invalid combinations

Validation MUST reject at least:

- identical production and development branch names;
- any tree value equal to a protected long-lived branch name;
- empty or unsafe branch prefixes;
- `production-lineage` with a non-ancestry-preserving merge method;
- malformed merge-queue attestations at static input validation; live unknown
  or unsupported producers are rejected by runtime preflight before side
  effects and immediately before enqueue;
- automatic issue closure with `manual` reconciliation;
- `direct` back-merge when GitHub reports that satisfying strict rules would
  require merging development into production;
- unknown enum values, including case variants not explicitly normalized.

## 7. Recommended default flows

### 7.1 Release

```text
develop@D3
  -> create release/3.4.0@D3

develop:       D3---D4---D5
                \
release:         R1---R2---R3
                           |
                           +-- PR release/3.4.0 -> master
                                  |
                                  +-- required checks/reviews
                                  +-- GitHub merge
                                  +-- accepted production SHA P
                                          |
                                          +-- tag v3.4.0 -> P
                                          +-- npm publish from v3.4.0
                                          +-- GitHub Release
                                          +-- update v3
                                          +-- reconcile P -> current develop
```

When `sync-branch` is selected:

```text
sync branch = current develop + merge accepted production SHA P
PR sync branch -> develop
```

This preserves D4 and D5 while adding the release changes and production
lineage. D4 and D5 never enter production.

### 7.2 Hotfix

```text
latest production tag
  -> create hotfix/<next-patch>
  -> prepare and validate
  -> PR hotfix -> production
  -> accepted production SHA P
  -> tag and publish P
  -> reconcile P according to hotfix-active-release-policy
```

## 8. Durable orchestration state

The issue configuration schema contains one typed `deploymentOrchestration`
object. Missing, unknown, removed, and future fields or schema versions are
rejected; they are not round-tripped, inferred, or converted.

Minimum persisted shape:

```json
{
  "schemaVersion": 3,
  "deploymentOrchestration": {
    "stateVersion": 1,
    "revision": 4,
    "operationId": "operation-12345678",
    "locale": {
      "repository": "en-US",
      "issue": "en-US",
      "pullRequest": "en-US"
    },
    "kind": "release",
    "version": "3.4.0",
    "title": "Release 3.4.0",
    "changelog": "Release changes",
    "phase": "promotion_pr_pending",
    "strategy": "production-lineage",
    "prMode": "auto",
    "backmergeMode": "auto",
    "hotfixActiveReleasePolicy": "prefer-release",
    "cleanup": "all",
    "issueCompletion": "close",
    "presentationMode": "guided",
    "diagrams": true,
    "commentMode": "update",
    "sourceBranch": "release/3.4.0",
    "sourceSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "originBranch": "develop",
    "originSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "productionBranch": "master",
    "developmentBranch": "develop",
    "reconciliationTree": "sync",
    "promotionPullRequest": 123,
    "tag": "v3.4.0",
    "publicationWorkflow": "release_workflow.yml",
    "publicationVerified": false,
    "reconciliationTargets": [
      {
        "targetBranch": "develop",
        "sourceBranch": "master",
        "sourceSha": "cccccccccccccccccccccccccccccccccccccccc",
        "syncBranch": "sync/release-3.4.0-to-develop-abcd1234",
        "syncSha": "dddddddddddddddddddddddddddddddddddddddd",
        "pullRequest": 124,
        "status": "pending"
      }
    ],
    "lastFailure": null
  }
}
```

SHAs, PR numbers, and phase transitions are runtime state. Strategy, branch
roles, and cleanup policy are immutable configuration snapshots for one
operation.

### 8.1 State machine

```text
preparing
  -> promotion_pr_pending
  -> promoted
  -> publishing
  -> published
  -> reconciliation_pending
  -> completed

Any non-terminal phase
  -> blocked

blocked
  -> previous safe phase after explicit correction/retry
```

Each transition MUST be monotonic and compare the stored operation ID and
expected phase before writing. Duplicate or out-of-order events MUST be no-ops
with an observable result.

`lastFailure` is mandatory in every snapshot. It is exactly `null` in every
non-blocked phase. A blocked snapshot must contain one closed failure object
with `category`, bounded safe `message`, `retryable`, and the exact non-blocked
`previousPhase`. Generic transitions cannot enter `blocked`; only the dedicated
failure-bearing transition may do so.

## 9. Event-driven orchestration

The system MUST NOT wait for PR checks in a long-running release job.

### 9.1 Initial release workflow

The workflow dispatched on the release branch shall:

1. enter the mutation queue;
2. verify the stored release origin and source branch;
3. update version files;
4. build;
5. run release validation and smoke tests;
6. commit generated/version files to the release branch;
7. persist the final release source SHA;
8. create or reuse the promotion PR to production;
9. request the configured GitHub merge behavior; and
10. exit successfully in `promotion_pr_pending` without creating a tag or
    publishing npm.

### 9.2 Promotion PR completion

A dedicated PR completion path shall listen for merged managed PRs. It cannot be
silently excluded by the generic `COPILOT_BOT_LOGIN` guard used for ordinary PR
automation.

Before advancing, it MUST verify:

- the event repository is the expected repository;
- the PR marker and operation ID match durable state;
- head and base branches match the stored plan;
- the PR is closed and merged, not merely closed;
- the reported production merge SHA exists and is reachable from the production
  branch; and
- the release source SHA included by the promotion is the stored prepared SHA.

It then persists `productionSha` and dispatches the publication continuation on
the production ref. The active `release_workflow.yml` and `hotfix_workflow.yml`
gain an internal execution-mode input with a default initial mode and a
continuation mode. A continuation dispatch includes the operation ID and issue
number, but all version, ref, strategy, and SHA facts are reloaded from durable
state instead of trusting dispatch input.

Keeping publication in the same workflow file preserves the npm trusted
publisher identity already bound to `release_workflow.yml`. The continuation
mode skips branch preparation and enters only the verified tag/publication path.

### 9.3 Publication continuation

The publication job shall:

1. create or verify `v<version>` at exactly `productionSha`;
2. check out the immutable tag;
3. install locked dependencies;
4. validate release identity and package contents;
5. run the npm package smoke test;
6. publish through npm trusted publishing/OIDC;
7. poll npm visibility using the bounded project timing configuration;
8. create or verify the GitHub Release;
9. create/update and verify the major action tag;
10. replace `deploy` with `deployed` idempotently after npm and GitHub
    publication are verified; and
11. create or reuse the configured reconciliation PRs.

The npm environment and `id-token: write` permission remain limited to the npm
publication job.

### 9.4 Reconciliation completion

For every configured target, a merged managed PR event advances that target to
`completed`. After every target completes, the orchestrator:

1. marks the operation `completed`;
2. applies the configured cleanup policy;
3. closes or comments on the launcher issue according to configuration; and
4. publishes a summary containing production SHA, version tag, package, release,
   promotion PR, reconciliation PRs, and retained/deleted branches.

### 9.5 Workflow event delivery

Managed PRs MUST be created with the configured PAT or another credential whose
events can start the repository's PR completion workflow. They MUST NOT rely on
events suppressed by GitHub's recursive `GITHUB_TOKEN` protection.

The completion workflow uses the `pull_request: closed` payload only as a wake-up
signal. It checks out a trusted base/production ref and invokes the orchestrator,
which reloads and verifies authoritative PR and issue state. It MUST NOT use
`pull_request_target` to execute code from the PR head.

## 10. Managed PR identity

Every managed PR MUST contain a machine-readable marker that is not used as the
sole authorization mechanism, for example:

```html
<!-- copilot-deployment operation-id="..." phase="promotion" issue="355" -->
```

The operation ID, issue configuration, exact source/base pair, and live GitHub
PR data MUST all agree.
The PR description updater MUST preserve a valid managed deployment marker and
its reviewed body for both automatic and command-triggered generation. A
malformed or repeated deployment marker blocks the update with a specific
identity diagnostic before any model call or body write.

PR creation is idempotent:

1. reuse an open PR with the same valid operation/phase marker;
2. accept an already merged matching PR and advance;
3. block when a matching PR was closed without merge;
4. block when multiple matching PRs are found; and
5. never reuse a PR based only on a title or branch-name substring.

## 11. Native GitHub merge behavior

The application layer shall expose semantic ports for:

- reading target rules/merge capabilities;
- creating/finding managed PRs;
- enabling auto-merge;
- enqueueing a PR;
- reading authoritative PR merge state;
- creating/deleting refs;
- merging a trusted source commit into an ephemeral reconciliation ref; and
- verifying commit reachability.

GitHub GraphQL/REST details remain in provider adapters.

No check-run polling is part of this design. Every mode MUST use GitHub's
mergeability and protection decisions instead of reproducing them from Checks
API responses.

In `auto` mode, both promotion and reconciliation MUST use the same readiness
decision. GitHub only permits enabling native auto-merge while a PR cannot merge
immediately. A pending advisory check does not necessarily block merging:

| Authoritative GitHub observation | `auto` behavior | Visible outcome |
|---|---|---|
| Non-draft, `MERGEABLE`, `CLEAN` or `UNSTABLE` | Request a normal merge pinned to the verified PR head SHA | PR merges if GitHub still accepts all requirements; its close event resumes the operation |
| Required checks/reviews pending, behind, conflicting, unknown, draft, hooks, or a future merge state | Never request a direct merge; retain the configured native/queue/manual path | GitHub owns the wait; no runner polls checks |
| Missing/invalid response, read failure, or changed head | Fail closed before a merge mutation | Existing PR and durable operation remain available for recovery |
| Head moves after inspection | GitHub rejects the expected-SHA merge; do not fall back to an unpinned merge or bypass | Retryable block preserves the PR identity and publication receipts |

The readiness adapter MUST read `headRefOid`, `mergeable`, `mergeStateStatus`,
and `isDraft` together from GitHub GraphQL. `UNSTABLE` means mergeable with a
non-passing status; it does not authorize bypassing required checks. Normal merge
requests MUST include the expected head SHA and remain subject to current
GitHub branch protection/rulesets. There is no admin bypass or uninspected
catch-and-merge fallback. The bounded readiness reinspection below is the only
automatic recovery from a rejected merge effect. Explicit `auto-merge`, queue, and `create-only` modes
retain their existing semantics. This fix adds no user configuration or durable
state migration; a retry re-observes the current provider facts.

### Initial merge setup race recovery (#525)

Observed evidence: fresh 3.5.3 (#522) published successfully and created #524,
then blocked with an unclassified merge effect failure. Original GitHub cause
was lost; neither a provider outage nor a readiness race is established by that
message. This change addresses two identified correctness gaps: no recovery
from the provider's readiness rejection after a snapshot, and loss of the
attempted action/error classification.

The application MUST preserve the provider-neutral error category and attempted
merge action. The adapter maps only bounded HTTP statuses and known GraphQL
rejections; malformed entries cannot be dropped to manufacture an exact clean
rejection. Provider messages, requests, headers, and unknown error type strings
MUST NOT enter public state. Unclassified failures are workflow failures, not
claims of service unavailability. Existing dashboard, locale, comment, and
correlation contracts remain in force; diagnostic detail uses existing technical
fields and does not add notifications.

In default `auto` mode only, a rejected normal merge (HTTP 405), or the exact
native auto-merge clean/unstable-state rejection, permits **one** fresh authoritative PR
and rules/readiness inspection. This is a fixed safety limit, not configuration.
The service verifies repository, number, node ID, base/head branches, frozen SHA,
and operation/phase/launcher marker before any alternate effect. Changed
identity is a nonretryable block; closed-unmerged, unreadable policy, or another
rejection retains the existing PR and receipts. A concurrently merged matching
PR or already-enabled matching native wait is accepted without duplication.

```text
Read current rules -> attempt permitted action
  -> typed readiness rejection -> re-read same PR and current rules once
     -> same permitted action: retain block (or accept observed completed effect)
     -> different permitted action: persist selected mode -> apply once
```

Provider fixtures include the reported API messages with a duplicated "Pull
request" prefix and both clean/unstable ready states. These exact variants are
observed in [a raw GraphQL failure report](https://github.com/rjwalters/loom/issues/3371)
and [an auto-merge adapter report](https://github.com/peter-evans/enable-pull-request-automerge/issues/355).
The prefix variation does not relax the one-error, typed-rejection, same-head,
and fresh-policy requirements.

The second effect MUST be independently authorized by fresh policy. Normal
merge and native enablement both pin the frozen head (`sha` / `expectedHeadOid`).
Current queue rules and producer proof remain mandatory. Explicit `auto-merge`,
`merge-queue`, and `create-only` do not fall back to another mode. There is no
check polling, admin bypass, automatic retry on permission denial/head conflict,
or recursive retry. One alternate failure ends the invocation.

Representative retained failure: "GitHub could not configure automatic merge
for PR #524. GitHub rejected merge (readiness-changed; HTTP 405). Check the PR
and retry the stored reconciliation phase." Permission errors retain their
permission classification and nonretryability in both the returned error and
durable failure. Resume refuses nonretryable state and requires maintainer
review. The existing dashboard states publication is already successful; a
maintainer resumes a retryable reconciliation after correcting its cause.
Pending successful native enablement needs no action; a merge closes the PR and
normal continuation completes cleanup. Completed state requires every target
accepted, never just a closed launcher or green publication job.

No new inputs, state schema, migration, SDK/runtime assumptions, or privileges
are introduced. Existing in-flight version-1 operations use the same
receipt-verified `resume` workflow. Recovery must not execute npm, version-tag,
GitHub Release, or major-tag steps. Rollback uses the previous runtime with the
same retained state; published immutable artifacts remain untouched.

Test budget: **minimum 60 distinct cases**, risk-derived and non-overlapping:
31 provider mapping/sanitization rows, 27 application race/identity/explicit-mode/
replay cases, and two adapter/binding expected-head contracts. Additional
integration cases cover persisted failure diagnostics and the alternate action
through the real coordinator. Deterministic fakes use no sleeps/providers.
Global Jest thresholds remain; new service/mapping target at least 95% lines and
90% branches, with all safety branches exercised. Architecture/cycle, type,
lint, docs, workflow, specification, bundle and npm package checks remain gates.

Acceptance: a first-attempt reconciliation fixture changing from ready to
pending establishes native waiting; pending-to-clean establishes an expected-head
merge. Unknown/denied/head-changed effects never try another action. Same-state
or twice-rejected cases block once. Existing live 3.5.3 resumes through the
reviewed Action ref, #524 merges as the Action actor, durable state becomes
completed, source cleanup occurs, and npm integrity/v3.5.3/v3 remain unchanged.
This recovery does not count as a fresh unattended-release success; another
version needs separate authorization.

For unattended operation, maintainers MUST enable repository auto-merge and
activate the intended required validation on every target branch. This project's
`CI Check` is required on `master` and `develop`; RepoWise remains advisory.

Merge queue support MUST be accompanied by a `merge_group` trigger covering
`checks_requested` in every required GitHub Actions workflow. The explicit
filtered form is recommended and equivalent unfiltered GitHub syntax is valid.
Runtime, setup, and doctor share the
fail-closed evidence policy in
[`merge-queue-readiness.md`](./merge-queue-readiness.md): accessible GitHub
Actions producers are verified automatically, while an otherwise-unknown
producer needs an exact reviewed attestation. Known contrary evidence cannot be
overridden.

## 12. Idempotency and recovery rules

### 12.1 Tags

- Missing tag: create it at `productionSha`.
- Existing tag at `productionSha`: treat as complete.
- Existing tag at another SHA: block; never move the immutable version tag.

### 12.2 npm

- Version absent: publish through OIDC.
- Exact version already visible: do not republish; verify package identity and
  continue.
- Registry response ambiguous: retry bounded reads before deciding.
- Published package identity inconsistent with the stored operation: block.

### 12.3 GitHub Release and major action tag

- Reuse an existing release only when its tag matches the operation.
- Updating the moving major tag is allowed only after the immutable version tag
  and published package are verified.
- Verify the final major tag target after update.

### 12.4 Labels and issue closure

- An existing `deployed` label is a fact, not an error.
- A closed launcher issue may be updated with the final summary without failing
  the operation.
- Issue closure is not used as proof that reconciliation completed.

### 12.5 Branches

- Existing expected source/sync branches are reused after verifying their SHAs.
- A name collision with a different operation blocks the run.
- Deleted source branches do not block a retry after all facts needed from them
  have been persisted and verified.

## 13. Failure semantics

Failures before production merge do not create a tag or publish external
artifacts.

Failures after production merge but before publication leave the operation
resumable from `promoted`.

Failures after publication leave the issue open unless configured otherwise,
retain enough state and branches to resume reconciliation, and report that the
artifact is already public.

Closing a promotion PR without merging sets `blocked` and does not publish.
Closing a reconciliation PR without merging sets `blocked` and does not delete
source branches or close the issue.

Every failure comment and Job Summary MUST distinguish:

- promotion failure;
- publication failure;
- reconciliation failure; and
- cleanup/reporting failure after functional completion.

Cleanup/reporting failures MUST NOT falsely mark publication or merges as
failed; they remain retryable post-completion tasks.

## 14. Security requirements

1. npm publication uses OIDC trusted publishing; no npm automation token is
   introduced.
2. The PAT may create PRs, comments, refs, tags, and workflow dispatches only
   through existing scoped repository operations.
3. A privileged continuation MUST NOT check out or execute an arbitrary PR head.
   It checks out the verified production SHA or immutable version tag.
4. Managed events MUST be same-repository events and must pass the identity
   checks in section 10.
5. Auto-merge and merge queue MUST respect branch protection; no admin bypass is
   part of this design.
6. Source branch names, target names, prefixes, operation IDs, and version values
   are validated before reaching GitHub API calls.
7. Secrets and OIDC claims are never persisted in issue configuration, PR
   markers, summaries, logs, or setup Variables.

## 15. Observability

Every invocation shall log and summarize:

- operation ID and kind;
- previous and resulting phase;
- immutable strategy snapshot;
- source/origin/production/development branches and relevant SHAs;
- created or reused PRs;
- selected PR and back-merge modes, including why `auto` selected them;
- tag/package/release verification status;
- pending external action, if any; and
- explicit recovery instructions when blocked.

No invocation should emit repeated PR check polling logs.

## 16. GitHub product experience and UI/UX

The GitHub issue is the product's release control center. Managed PRs are
focused execution surfaces for one transition. Workflow logs and Job Summaries
are technical evidence, not the primary place where a maintainer must discover
what is happening.

### 16.1 Presentation principles

Every issue, PR description, comment, and Job Summary MUST answer, in this
order:

1. What is the current state?
2. What has already completed?
3. What is happening or expected next?
4. Does a person need to do anything?
5. What changed, and where can it be inspected?
6. Where are the technical details if they are needed?

The primary view uses plain product language. Internal use-case names, enum
values, operation IDs, full SHAs, GraphQL terminology, and stack traces belong
in a collapsed technical section or Job Summary.

Success, pending, warning, blocked, and failure states MUST use both an icon and
a textual label. Color or emoji alone never communicates status.

### 16.2 Overall visual model

In guided mode, the issue control center contains a compact diagram equivalent
to the following:

```mermaid
flowchart LR
    D[Development snapshot] --> R[Release prepared]
    R --> P[Production PR]
    P --> A[Accepted in production]
    A --> N[Package and GitHub Release]
    N --> B[Back-merge PR]
    B --> C[Complete]
```

The diagram MUST be generated from fixed, localized node labels. Branch names,
titles, errors, and other untrusted values MUST NOT be interpolated into Mermaid
syntax. The adjacent textual phase table remains the accessible and canonical
status representation.

### 16.3 Issue control center

One durable bot-owned comment is created per orchestration operation and found
through an operation marker. In `update` mode it is edited in place. It is never
recreated because of a retry or duplicate event.

The guided presentation follows this information hierarchy:

```markdown
<!-- copilot-deployment-dashboard operation-id="..." issue="355" -->

## 🚀 Release 3.4.0

> **Dashboard snapshot revision: 4.** This comment can lag behind durable state.
> **Status in this snapshot: waiting for production approval**
>
> No action is required while GitHub checks are running.

### Progress

- [x] Release cut from `develop` at [`abc1234`](...)
- [x] Version files, build, validation, and smoke test
- [ ] Promotion PR [#401](...) into `master`
- [ ] npm package and GitHub Release
- [ ] Reconciliation into `develop`
- [ ] Cleanup and issue completion

### Current transition

| From | To | State |
|---|---|---|
| `release/3.4.0` | `master` | ⏳ Checks and review |

### What happens next

After [PR #401](...) is merged, Copilot will tag the accepted `master` commit,
publish `@vypdev/copilot@3.4.0`, and start development reconciliation.

### Links

[Promotion PR](...) · [Compare changes](...) · [Workflow run](...)

<details>
<summary>Technical details</summary>

Strategy, operation ID, full SHAs, selected merge mode, and verification facts.
</details>
```

The actual renderer MAY use a table instead of a checklist in compact mode, but
MUST preserve the same semantic facts and ordering.

The top status statement MUST distinguish at least:

- preparing release;
- waiting for production checks;
- waiting for production review/manual merge;
- publishing artifacts;
- waiting for registry visibility;
- reconciling development;
- waiting for reconciliation review/manual merge;
- blocked before publication;
- published but reconciliation blocked; and
- completed.

When no action is needed, say so explicitly. When action is needed, the first
visible section after status is `Action required` and contains one primary
instruction with a direct link or copyable command.

### 16.4 Blocked and failure presentation

A blocked presentation uses the following order:

```markdown
## ❌ Release 3.4.0 needs attention

> **Published package:** No
> **Production updated:** No
> **Development synchronized:** No

### What happened

The production PR was closed without merging, so publication was stopped.

### Action required

Reopen [PR #401](...) or run `/copilot retry-release` after correcting the
problem.

### What Copilot protected

No npm version, GitHub Release, or version tag was created.

<details>
<summary>Technical details</summary>
Sanitized diagnostic and correlation data.
</details>
```

For failures after publication, the first block MUST state that the package is
already public and MUST NOT be republished. Errors use the structure `impact ->
cause -> action -> retained state`, not a raw API message.

### 16.5 Promotion PR UX

Promotion PR titles are deterministic and human-readable:

```text
release(3.4.0): promote to master
hotfix(3.4.1): promote to master
```

Its first screen follows this compact visual contract:

```markdown
# 🚀 Promote release 3.4.0 to `master`

> **Purpose:** accept the prepared release in production.
> **After merge:** Copilot will publish npm and the GitHub Release from the
> accepted `master` commit. This PR does not publish before merge.

| Origin | Prepared source | Destination | Publication |
|---|---|---|---|
| `develop@abc1234` | `release/3.4.0@def5678` | `master` | After merge |

## Ready before review

- ✅ Build and release validation
- ✅ Package smoke test
- ⏳ Protected-branch checks and reviews

[Compare release](...) · [Release control center](...)
```

The PR body contains, in this order:

1. a one-sentence purpose and publication consequence;
2. the route from origin snapshot to source branch to production;
3. a release-scope table with version, origin SHA, prepared SHA, target, and
   launcher issue;
4. the validation already completed before PR creation;
5. required GitHub checks/reviews still owned by the target branch;
6. an explicit `After merge` list explaining tag, package, release, major tag,
   and back-merge actions;
7. a compare link and launcher issue link; and
8. collapsed technical metadata and the managed marker.

The promotion PR references the launcher issue but MUST NOT close it. Only final
orchestration completion may close the issue.

### 16.6 Reconciliation PR UX

Reconciliation PR titles are deterministic:

```text
release(3.4.0): reconcile master into develop
hotfix(3.4.1): reconcile master into develop
```

For canonical Gitflow mode, the title and body name the release/hotfix source
instead of production. For an ephemeral branch, the title describes the
semantic source and target, not the generated sync branch name.

Its first screen follows this compact visual contract:

```markdown
# 🔄 Reconcile release 3.4.0 into `develop`

> **Package status: already published.** Merging or closing this PR cannot
> publish `@vypdev/copilot@3.4.0` again.

| Production fact | Development preserved | Completion effect |
|---|---|---|
| `v3.4.0` at `fed9012` | Commits made after the release cut | Close issue and clean branches |

Copilot selected a sync branch because `develop` requires an up-to-date head.

[Compare reconciliation](...) · [Release control center](...)
```

The PR body MUST prominently say:

- whether the package is already public;
- that the PR cannot publish or republish anything;
- which production tag/SHA it reconciles;
- which post-cut development commits are preserved;
- why a sync branch was selected, when applicable;
- what completion and cleanup will happen after merge; and
- what happens if the PR is closed without merge.

### 16.7 Comments and notification budget

- Routine transitions update the issue control center rather than adding new
  comments.
- No comment is produced for each check poll, check-run update, or unchanged
  state observation.
- PRs do not receive duplicate status comments already visible in the issue or
  GitHub merge box.
- `milestones` mode emits only the bounded events defined in section 6.3.
- A human-action request and a recovery confirmation are separate comments only
  when editing the control center would be unlikely to notify the maintainer.
- Every separately published comment has its own stable idempotency marker.

### 16.8 Links and actionable controls

Every visible entity name links to its GitHub or registry page when a URL exists:

- launcher issue;
- source, production, development, and sync branches;
- short commit SHA;
- compare view;
- promotion and reconciliation PRs;
- immutable version tag;
- npm package version;
- GitHub Release;
- major action tag; and
- relevant workflow run.

Link labels describe their destination. Generic labels such as `click here` are
not allowed. Destructive actions are never represented as one-click links in a
comment; they require an authorized command or GitHub confirmation surface.

### 16.9 Labels and lifecycle projection

The orchestration reuses the existing lifecycle, activity, and waiting label
dimensions rather than creating a label for every internal phase:

| Orchestration state | Durable lifecycle | Waiting label |
|---|---|---|
| Preparing/building/publishing | `state:in-progress` | none |
| Promotion or reconciliation PR open | `state:reviewing` | none |
| PR checks complete but manual merge required | `state:ready` | `state:awaiting-maintainer` |
| Blocked | `state:blocked` | `state:awaiting-maintainer` when human action is required |
| Completed | `state:verified` | none |

The `deploy` label means publication was requested. It is replaced idempotently
by `deployed` immediately after npm and GitHub publication are verified. The
issue remains open until reconciliation completes. `deployed` therefore reports
the external deployment fact, while lifecycle labels report orchestration state.

Managed PRs inherit the release or hotfix type label and the relevant durable
lifecycle label when doing so does not conflict with existing PR lifecycle
automation. Labels supplement, but never replace, the PR body status.

### 16.10 Localization

Issue-facing presentation uses the effective issue locale; PR-facing
presentation uses the effective pull-request locale; the Job Summary uses the
repository locale. Empty issue and PR overrides inherit `repository-locale`,
whose default is `en-US`.

All orchestration-owned headings, status sentences, instructions, table labels,
and failure guidance MUST come from a typed message catalog rather than scattered
string literals. The implementation provides complete `en-US` and `es-ES`
catalogs. Any other valid BCP-47 locale uses one schema-constrained dynamic
catalog resolution for the required slice. Missing, invalid, unsafe, or
unavailable dynamic output falls back atomically to `en-US`; fallback is recorded
in the Job Summary and never creates a second timeline comment or a mixed-language
artifact.

The localization-evidence heading, table labels, descriptor count, and
fallback-reason labels in that Job Summary use the same repository-locale
catalog. Locale tags, catalog source names, descriptor counts, and
machine-readable fallback reasons remain provider facts and are not translated.

Branch names, package names, tag names, GitHub check names, and copied provider
facts are not translated.

### 16.11 Accessibility and responsive readability

- Status is never encoded only through color, emoji, a checkbox, or a Mermaid
  node style.
- Images and diagrams have concise alternative text or an adjacent textual
  equivalent.
- Decorative GIFs are omitted from every orchestration surface; no image
  configuration is exposed.
- Primary status and required action are never hidden inside `<details>`.
- Tables use at most four columns and avoid long unbroken full SHAs.
- Full SHAs and verbose provider facts remain available in technical details.
- Headings follow a logical hierarchy without skipped levels.
- The presentation remains readable in GitHub desktop/mobile layouts and light
  and dark themes.
- Generated Markdown is bounded and sanitized through the existing publication
  boundary. Untrusted values cannot create mentions, workflow commands, hidden
  markers, injected Mermaid syntax, or misleading headings.

### 16.12 Job Summary

The Job Summary projects the operation's current semantic facts for operators;
it does not replay internal use-case steps:

- result and phase at the top;
- transition performed by this invocation;
- verified input/output SHAs;
- durable operation identity, revision, origin, prepared source, and accepted
  production fact;
- publication evidence;
- pending external dependency;
- sanitized failure classification and retryability; and
- a final set of descriptive artifact and PR links.

Raw `Result.steps`, provider narration, and duplicate “created/reused/skipped”
logs remain in machine-searchable logs. They are not copied into the Job Summary
because the operation state and descriptive links already communicate the useful
result.

It MUST distinguish `waiting externally` from `workflow failure`. A workflow that
successfully creates a pending auto-merge PR finishes green and reports the
pending PR as the next external transition.

## 17. Clean Architecture design

### 17.1 Layer ownership

| Layer | Owns | Must not own |
|---|---|---|
| Domain and pure policies | phases, strategies, invariants, transition decisions, branch-role plans, configuration validation | Octokit types, Actions contexts, Markdown, npm commands, timers |
| Application use cases | orchestration, semantic ports, idempotent transition coordination, typed results | GitHub SDK calls, filesystem/process details, workflow YAML assumptions |
| Data/repository adapters | GitHub/npm data mapping, managed PR/tag/ref persistence, provider error classification | release policy or presentation decisions |
| Infrastructure/composition | Octokit/process implementations, clocks, logging, dependency wiring | business branching rules |
| Action/workflow entrypoints | input adaptation, trusted event facts, workflow outputs, composition selection | duplicated orchestration policy |
| Presentation policies | localized issue/PR/summary view models and safe Markdown rendering | provider mutations or phase transitions |

Dependency direction remains inward. Domain and application production code
cannot import GitHub SDKs, Actions packages, concrete repositories, CLI/process
libraries, or workflow-specific payload types.

### 17.2 Narrow contracts

New orchestration policies MUST receive narrow immutable contracts rather than
the complete `Execution` aggregate. `Execution` is adapted once at the
route/composition boundary.

Recommended application contracts include:

- `DeploymentOperationSnapshot`
- `DeploymentTransitionFacts`
- `DeploymentPlan`
- `DeploymentTransitionDecision`
- `ManagedPullRequestIdentity`
- `PublicationEvidence`
- `ReconciliationTargetState`
- `DeploymentPresentationModel`

Provider DTOs are translated into these contracts at adapter boundaries.

### 17.3 Pure state and presentation policies

The following decisions MUST be pure and exhaustively unit-testable:

- configuration normalization and invalid-combination detection;
- release/hotfix origin and target planning;
- next valid state transition;
- duplicate/out-of-order event handling;
- direct versus sync-branch selection;
- hotfix active-release target selection;
- cleanup eligibility;
- lifecycle/waiting label projection;
- issue control-center view-model construction;
- PR title/body view-model construction; and
- localized Markdown rendering and link selection.

The orchestrator produces structured facts. It does not embed large Markdown
strings in generic `Result.steps`. Presentation policies render structured
deployment results at the publication boundary.

### 17.4 Ports and failures

Ports describe semantic capabilities such as `enableAutoMerge`,
`findManagedPullRequest`, `verifyTagTarget`, or `mergeIntoReconciliationRef`.
They do not expose raw REST/GraphQL request shapes.

Expected operational failures use typed `ApplicationError` categories with
retryability and sanitized diagnostics. Provider exceptions and stack traces do
not cross into domain decisions or user-facing models.

### 17.5 Persistence and concurrency

Durable transitions validate operation ID, expected phase, and monotonic state
revision before writing. Because GitHub's issue update endpoint does not provide
an atomic conditional `PATCH`, this read/compare/write sequence is a defensive
staleness fence rather than a compare-and-set mutex.

Authoritative mutual exclusion MUST be provided by one repository-wide GitHub
Actions concurrency group shared by every mutation path for the same launcher
issue, including release, hotfix, managed-PR continuation, publication,
reconciliation, cleanup, and retry. The group is
`copilot-deployment-<repository-id>-<issue-number>`, queues without canceling an
admitted mutation, and may use a trusted read-only resolver job before the
serialized mutation job. After admission, the use case reloads state and
provider facts before every irreversible side effect. Duplicate invocations may
repeat safe reads, but only the admitted current-phase invocation may mutate.

The P0-B implementation in the 2026-09-12 worktree applies this contract to all
three workflow routes and includes a deterministic simultaneous-writer test.
Controlled live GitHub queue evidence remains outstanding. The P0-B
[`deployment-concurrency-and-state-fencing.md`](./deployment-concurrency-and-state-fencing.md)
owns the detailed contract and remaining human evidence.

Persisted orchestration and configuration readers accept only the current
schema. Missing, malformed, or different-version state fails closed instead of
being inferred or transformed by orchestration.

### 17.6 Executable architecture constraints

Architecture tests MUST enforce:

- no domain/application import of `@octokit`, `@actions`, concrete adapters, or
  Node process/filesystem APIs;
- no adapter-to-use-case dependency cycle;
- presentation policies cannot call mutation ports;
- provider DTOs cannot appear in public application port signatures;
- workflow/action entrypoints depend on composition roots rather than construct
  provider clients ad hoc; and
- every new production import resolves and the production dependency graph
  remains acyclic.

## 18. Testing strategy and required quantity

Test quantity is a floor, not a substitute for requirement coverage. This
feature MUST add or materially update at least **72 distinct test cases**. Each
`it`/`test` case counts once; parameterized rows count only when they represent a
distinct input/output behavior.

Minimum distribution:

| Test area | Minimum cases | Required focus |
|---|---:|---|
| Domain/configuration/planning policies | 18 | enum normalization, invalid combinations, release origin, strategy plans, strict-safe selection |
| State machine/idempotent application orchestration | 18 | every transition, duplicate and stale events, cancellation/retry, partial publication |
| GitHub/repository adapters and port contracts | 12 | PR identity, auto-merge, queue, refs, tag target, reachability, provider error mapping |
| Workflow/setup contracts | 8 | phase dispatch, permissions, OIDC environment, PAT event delivery, variables, templates |
| UI/UX, rendering, localization, and sanitization | 10 | all primary states, links, diagrams/fallbacks, en-US/es-ES, bounded comments |
| Integration/replay/security scenarios | 6 | multi-run lifecycle, concurrent delivery, forged events, strict develop, schema rejection |
| **Total** | **72** | Cases cannot be double-counted between rows |

The 2026-10-16 ready-PR regression adds or materially updates **29 distinct
cases** beyond this baseline ledger, without double-counting between areas:

| Area | Cases | Risk covered |
|---|---:|---|
| Readiness/merge adapters | 24 | Two ready states; ten non-ready/draft/conflicting/future combinations; eight malformed responses; one sanitized provider failure; changed head; expected-SHA request; post-inspection head conflict |
| Orchestration | 4 | Pinned promotion, native reconciliation while waiting, pinned ready reconciliation, and retryable promotion after merge rejection |
| Bound port contract | 1 | Expected head reaches the repository adapter with repository identity and credentials |

These tests use deterministic provider fixtures. Existing queue, explicit-mode,
replay, and publication tests remain required. Live acceptance records both PR
merges, their actors, the required CI results, publication receipt, moving major
tag, and completed launcher state; no manual PR merge may be presented as proof
of unattended completion. Existing broad UI acceptance gates are unchanged.

### 18.0.1 Recorded reconciliation recovery regression (#520)

The post-publication recovery change has a **minimum 28-case budget**: 21
application/replay/security cases (recorded pending PR, duplicate, nine identity
mismatches, stale ID/version, absent/conflicting receipts, open/merged sync PR,
closed PR, absent sync proof, nonretryable block, and safe provider diagnostic),
and seven workflow cases (four active/setup contracts and three proof-bypass rejections). Each workflow case executes the
read-only proof against supported, stale, incomplete, and nonretryable states;
its fixture rows do not count as additional independent cases. Existing completed
replay and cleanup tests are retained. Global coverage gates below remain in force;
no new pure policy is introduced. Provider fixtures and VM script execution use
no real waits or live service calls. Live evidence must show the existing PR
merged by automation, unchanged publication identity, and completed durable state.

The observed defect was a pending target with a recorded PR being skipped by the
planner; retrying publication also failed its correct phase guard. The initial
provider error was not preserved, so its precise external cause is unknown.
The intentional contract preserves the existing readiness-based merge policy
and records safe PR-specific merge setup diagnostics without provider payloads.

The internal workflow mode enum is `prepare | publish | resume`. `resume` requires
the existing issue, operation ID, and version; title/changelog MUST be empty. The
workflow MUST prove schema-v3/state-v1 supported durable state with a safe revision,
matching publication receipt and verified publication, and an effective phase of
`reconciliation_pending` or `completed`. A blocked state MUST be retryable. There
is no state migration, arbitrary script/URL/ref input, or permission to overwrite
immutable tags. The active workflow executes its immutable dispatch commit; setup
uses the distributed Action. Operators MUST use a reviewed fix ref for recovery
of an older published implementation. Rollback removes the new entrypoint without
modifying existing durable state or published packages.

```mermaid
flowchart LR
  A[Published; reconciliation blocked] --> B[Resume under issue mutex]
  B --> C[Verify identity and live receipts]
  C --> D[Reload and verify recorded PR]
  D --> E[Configure automatic merge]
  E --> F[Merge event verifies reachability]
  F --> G[Cleanup and completed]
```

Text equivalent: recovery verifies the existing publication and PR, reapplies
merge configuration, and lets the merge continuation finish cleanup. It MUST NOT
create a second PR, publish npm, recreate a Release/tag, or update the major tag.
Application guards recheck ID/version before effects, current publication receipts
before clearing a block, and PR marker/number/repository/branches/frozen head before
merge configuration. A merged sync PR uses its persisted head even after branch
cleanup. Partial pending and already-completed targets retain ordered processing.
The application stays provider-neutral; adapters own GitHub readiness observations,
workflow composition owns the shared mutex, and the existing state boundary owns
revision fencing. Contract tests enforce the job DAG, phase gates, permissions,
SDK runtime, and absence of publication steps.

The existing localized dashboard and Job Summary remain the UI, with no new
comment stream. Representative blocked content: “Release 3.5.2 is published;
reconciliation needs attention. GitHub could not configure automatic merge for
PR #519. Check the PR and resume the stored reconciliation phase.” During recovery
it shows reconciliation pending, links to the existing PR, and requires no human
merge. Completion shows publication verified, all targets completed, and cleanup
done. Missing/conflicting receipts or changed head retain actionable blocked facts.
User/operator documentation is in `/issues/deployment-orchestration` and
`/development/release-process`; the traceability ledger and catalog evidence are
updated with the implementation. Acceptance requires the full test/coverage,
workflow, architecture, documentation, specification, type, lint, build, and package
gates plus recorded live recovery evidence.

### 18.1 Coverage requirements

The existing global Jest thresholds remain mandatory:

- lines: 90%;
- statements: 90%;
- functions: 88%; and
- branches: 82%.

In addition:

- new pure planning, state-transition, configuration, and presentation policies
  require 100% branch coverage;
- new orchestration use cases require at least 95% line/statement coverage and
  90% branch/function coverage;
- changed modules cannot reduce repository-wide coverage; and
- every MUST requirement has at least one test or an explicit workflow/manual
  verification entry in the traceability matrix.

### 18.2 Required test styles

- Table-driven unit tests cover every enum value and invalid combination.
- Deterministic fakes own clocks, UUIDs, GitHub facts, registry facts, and delays;
  tests do not sleep or call live services.
- Contract tests parse active and setup workflow YAML rather than searching only
  for unstructured text.
- Replay tests invoke the same event multiple times and in reordered sequences.
- Race tests use a deterministic barrier to start two invocations from the same
  phase and verify one admitted mutation sequence. A stale-phase mock without
  simultaneous admission does not satisfy this requirement.
- Adapter tests cover success, already-exists, not-found, conflict, protection,
  permission, rate-limit, and transient failure mappings.
- Presentation tests assert semantic sections, ordering, stable markers, URLs,
  localization, and sanitization. Snapshot tests are used only for reviewed
  complete Markdown fixtures and are not the sole assertions.

### 18.3 UX fixture matrix

Golden Markdown fixtures MUST include at least:

- release preparing;
- promotion pending with no human action;
- promotion ready for manual merge;
- publishing/registry pending;
- reconciliation pending;
- blocked before publication;
- blocked after publication;
- completed with cleanup;
- promotion PR body; and
- reconciliation PR body.

At least the critical pending, blocked, and completed states are rendered in
both `en-US` and `es-ES`, in guided and compact modes. Quiet-mode suppression and
milestone comment limits receive separate policy tests.

### 18.4 Human GitHub UX acceptance

Before completion, the implementation PR MUST include evidence from a test
repository showing:

- issue control center on desktop and narrow/mobile width;
- promotion and reconciliation PR bodies;
- pending, blocked, published-but-not-reconciled, and completed states;
- light and dark GitHub themes;
- Mermaid enabled and disabled/fallback presentations; and
- en-US and es-ES output.

Reviewers verify that the current state and required next action can be
identified without opening workflow logs and that no primary instruction is
hidden below technical details.

## 19. Documentation and discoverability

Documentation is part of the implementation, not a follow-up.

### 19.1 Required user documentation

Update or add:

- release lifecycle: origin snapshot, preparation, promotion, publication,
  reconciliation, and cleanup;
- hotfix lifecycle and active-release behavior;
- a complete configuration reference with defaults, allowed values, safe limits,
  invalid combinations, and examples;
- setup/upgrade instructions and the exact repository Variables/workflow changes;
- OIDC/trusted publishing prerequisites;
- protected branch, strict check, auto-merge, and merge-queue guidance;
- operator recovery for every blocked/partial-publication phase;
- strict behavior for absent, malformed, and different-version operation state;
- issue/PR UI examples for guided, compact, and quiet modes; and
- a troubleshooting decision tree beginning with the visible orchestration
  phase rather than raw error text.

### 19.2 Documentation information design

Each user-facing page follows progressive disclosure:

1. recommended default and one diagram;
2. normal happy-path steps;
3. configuration choices and when to use them;
4. failure/recovery guidance; and
5. technical/security detail.

Examples use real semantic branch names but clearly state that concrete names
come from configuration. Every diagram has an adjacent textual explanation.
Documentation never describe `release` as originating from production.

### 19.3 Developer documentation

Update the architecture guide with the state machine, dependency boundaries,
ports, persistence schema, event trust model, and presentation boundary. Add a
requirements traceability table mapping:

```text
SDD requirement -> policy/use case/adapter -> automated tests -> user docs
```

The implementation PR description links this SDD and summarizes any accepted
deviation. Deviations require an explicit update to this specification.

### 19.4 Documentation validation

- Register every new MDX route in `docs.json`.
- `validate:documentation`, `validate:docs-page`, link/asset validation, and
  workflow-contract validation MUST pass.
- Examples are copied from or checked against workflow/configuration fixtures so
  documented input names and defaults cannot silently diverge.

## 20. Required code and workflow changes

### 20.1 Domain and configuration

- Add provider-neutral enums and validation policies for every new input.
- Extend `SetupRepositoryConfiguration`, defaults, validation, plan generation,
  and override merging.
- Add Action inputs and `INPUT_KEYS` entries.
- Read the values in GitHub and local configuration builders.
- Add repository Variables to active and setup workflow templates.
- Snapshot effective values into durable issue orchestration state.
- Define schema v3 as the only accepted persisted configuration and operation
  contract; reject every other schema without inference.

### 20.2 Application

- Replace the current two-element merge plan with a typed phase/state policy.
- Add a narrow orchestration context rather than expanding the full `Execution`
  dependency across new policies.
- Add an idempotent `advance deployment orchestration` use case that performs at
  most the safe transitions enabled by verified current facts.
- Separate deployment-label facts, publication facts, reconciliation, issue
  completion, and cleanup so each can be retried independently.

### 20.3 GitHub adapters

- Add managed PR lookup and marker parsing.
- Add native auto-merge and merge-queue capabilities.
- Add target-rule/capability inspection.
- Add tag-at-SHA and reachability verification.
- Add reconciliation ref creation and trusted server-side merge support.
- Keep provider response types outside the application layer.

### 20.4 Workflows

- Change the active project release workflow and setup template to prepare and
  promote before tagging/publishing.
- Make the hotfix workflow follow the same production-first phase model.
- Add a dedicated managed-PR completion path that can process bot-authored PRs
  without enabling generic bot recursion.
- Add `merge_group` support only when merge-queue mode is supported by all
  required workflows.
- Keep project-specific npm publication in the active project workflow; the
  reusable setup template retains generic deployment extension points.

### 20.5 Presentation

- Add typed deployment view models separate from orchestration results and
  provider DTOs.
- Add a stable control-center marker and an idempotent find-or-update comment
  port; never identify the dashboard from mutable prose.
- Add safe localized renderers for the issue control center, promotion PR,
  reconciliation PR, milestone comment, failure guidance, and Job Summary.
- Add fixed-label Mermaid renderers with an adjacent textual phase table and a
  configuration-controlled fallback.
- Build every URL from verified repository entities and sanitize all untrusted
  values before Markdown publication.
- Keep `Result.steps` as internal execution evidence; deployment orchestration
  uses its dedicated structured presentation boundary and never replays those
  steps into GitHub conversation UI or its Job Summary.

### 20.6 Documentation

- Correct the existing statement that release branches are created from main.
- Document release origin as a development snapshot and hotfix origin as a
  production tag.
- Document every strategy, default, invalid combination, state, recovery path,
  and strict-branch caveat.
- Update release, hotfix, deployment, setup, configuration, and troubleshooting
  pages.

### 20.7 Generated artifacts

- Do not edit `build/` manually.
- Rebuild the Action and CLI bundles after source and workflow-contract tests
  pass.
- Run `graphify update .` after implementation.

## 21. Version boundary, rollout, and rollback

1. There is no compatibility window or alternate deployment implementation.
2. An issue without a valid schema-v3 orchestration block is not resumable and
   MUST fail with instructions to inspect external artifacts before starting a
   fresh operation.
3. Different-version configuration and operation payloads are rejected; fields
   are neither inferred nor silently preserved.
4. Setup dry-run shows the complete Variables and workflow changes before
   provisioning.
5. Rollout requires the shared continuation and every enabled publisher on the
   default branch before the first operation starts.
6. Rollback restores one complete known-good bundle of Action code, setup
   workflows, active workflows, and current-schema state contracts. It never
   re-enables a removed deployment path.

## 22. Acceptance scenarios

The implementation is not complete until deterministic automated tests, or the
explicitly identified human UX evidence where automation cannot establish
readability, cover at least the following scenarios.

1. A release is cut from the exact current development SHA and that SHA is
   persisted.
2. Development advances after the cut; those commits never appear in the
   production promotion diff.
3. Release-only version, build, changelog, and fix commits reach production.
4. No tag, npm publication, GitHub Release, or major tag update occurs before the
   promotion PR merges.
5. The immutable tag points at the accepted production merge SHA.
6. A required check remains pending longer than ten minutes; the original
   workflow has already exited and no timeout failure occurs.
   Both managed phases enable native auto-merge while required validation is
   pending. A ready non-draft `CLEAN`/`UNSTABLE` PR instead merges at its verified
   SHA even when advisory checks remain pending. Incomplete readiness or a moved
   head prevents unsafe merging, and a rejected pinned merge retains retryable
   operation state without republishing.
7. Two PRs would otherwise share a release SHA; sync-branch mode generates a
   unique reconciliation SHA and observes only its own target validation.
8. Development is strict and has advanced; auto back-merge selects a sync branch
   without merging development into production.
9. Development is loose and compatible; auto back-merge may select a direct PR.
10. A promotion PR is manually merged; the event resumes publication.
11. A promotion PR is closed unmerged; publication does not occur and the issue
    reports `blocked`.
12. A reconciliation PR is closed unmerged; published artifacts remain valid,
    source branches are retained, and retry is possible.
13. The same merged event is delivered twice; the second delivery is a no-op.
14. A workflow is canceled between tag creation and npm publish; retry verifies
    the tag and resumes.
15. npm already contains the exact version; retry does not attempt another
    publish.
16. An existing version tag points to another SHA; orchestration blocks.
17. The GitHub Release already exists for the correct tag; it is verified/reused.
18. The `deployed` label already exists; retry continues rather than failing.
19. Repository Variables change mid-release; the stored release strategy and
    branch roles remain unchanged.
20. `canonical-gitflow` reconciles the prepared release head, not current
    development, into development.
21. `production-lineage` reconciles the accepted production commit and preserves
    its ancestry.
22. An active release exists during a hotfix; each active-release policy produces
    its documented target plan.
23. Multiple active releases with `prefer-release` block for a decision.
24. `manual` publishes successfully, creates no reconciliation PR, and leaves the
    issue open.
25. Every cleanup and issue-completion mode follows its configuration.
26. Bot-authored managed PR events advance the operation while ordinary
    bot-authored PR automation remains suppressed.
27. A forged marker, wrong operation ID, wrong head/base, fork PR, or stale SHA
    cannot advance or publish.
28. Setup validation rejects all invalid combinations from section 6.6.
29. Workflow contract tests verify OIDC permissions and npm environment scoping.
    The npm timing regression budget is 24 deterministic table rows: twelve
    scenarios for each active release and hotfix workflow. A fake clock covers
    immediate visibility, a lookup finishing exactly at 600 seconds, timeout
    after the full window, a non-divisible final interval, invalid bounds and
    numeric syntax for timeout and interval, a hung lookup killed within its
    remaining budget, and rejection of a late successful response. These rows
    execute the workflow's actual bundled JavaScript with a fake clock and
    process boundary; they add no real-time waits or separate integration/E2E
    tests.
30. Architecture tests confirm that GitHub SDK types do not enter application or
    domain policies.
31. One operation creates exactly one marked issue control center; retries,
    duplicate events, and reordered events update it without duplicating it.
32. Guided, compact, and quiet presentation modes expose their documented
    information and never suppress an actionable failure.
33. Guided mode renders a fixed-label Mermaid diagram and an equivalent textual
    phase representation; untrusted content cannot alter either structure.
34. All primary pending, blocked, partially complete, and complete states render
    correctly in `en-US` and `es-ES`; an unsupported locale safely falls back.
35. Promotion and reconciliation PRs use deterministic titles and ordered bodies
    that explain origin, destination, publication consequence, and next action.
36. A blocked-before-publication view and a published-but-not-reconciled view
    state the production, package, and development facts without ambiguity.
37. Every available issue, PR, compare, commit, tag, package, release, branch,
    and workflow entity has a descriptive verified link.
38. `deploy` changes to `deployed` immediately after publication verification,
    while lifecycle labels continue to show reconciliation as pending.
39. Check updates and unchanged external state create no comment spam; milestone
    mode never exceeds its configured four additional lifecycle comments.
40. Manual UX evidence verifies desktop, narrow/mobile, light-theme, dark-theme,
    Mermaid, and textual-fallback readability.
41. Malicious branch names, titles, errors, provider facts, or configuration
    cannot inject mentions, workflow commands, headings, markers, or Mermaid.
42. Job Summary distinguishes a successful wait on an external PR from a failed
    workflow and links to the pending transition.
43. Documentation routes, links, examples, defaults, and configuration names are
    checked against implementation fixtures and pass all documentation validators.
44. Architecture tests enforce the dependency direction, provider-neutral ports,
    acyclic production imports, and mutation-free presentation policies.
45. The feature adds or materially updates at least 72 distinct cases with the
    distribution and coverage floors from section 18 and a complete traceability
    matrix.
46. In a ten-second comprehension review, a maintainer unfamiliar with the run
    can identify the operation kind, current phase, published/not-published fact,
    branch transition, and whether human action is required without opening logs.

## 23. Implementation sequence

1. Add configuration enums, defaults, validation, Action inputs, setup Variables,
   typed localization catalogs, and documentation stubs.
2. Define narrow domain/application/presentation contracts and add executable
   dependency-boundary tests before provider implementation.
3. Add strict schema-v3 durable orchestration state and rejection tests.
4. Add pure planning, transition, lifecycle-label, and presentation-view-model
   policies with exhaustive table-driven tests.
5. Add managed PR identity and idempotent lookup.
6. Add native auto-merge, merge queue, target-rule inspection, and tag-at-SHA
   ports/adapters.
7. Implement the idempotent issue control center, promotion/reconciliation PR
   renderers, safe links, diagrams/fallbacks, and Job Summary.
8. Implement promotion creation without publication and convert release/hotfix
   workflows to the new first phase.
9. Implement verified merged-PR continuation and production-SHA persistence.
10. Move tag/npm/GitHub Release/major-tag publication behind production merge
    and project `deploy`/`deployed` labels from verified facts.
11. Implement direct and sync-branch reconciliation.
12. Implement hotfix active-release target policies.
13. Implement final cleanup, issue completion, bounded notifications, and
    recovery commands.
14. Complete the 72-case minimum, UX fixture matrix, race/replay tests, and
    requirement traceability matrix.
15. Update active workflows, setup templates, user/developer docs, workflow
    contracts, and all generated bundles.
16. Capture the human GitHub UX evidence required by section 18.4.
17. Run unit, integration, architecture, workflow-contract, documentation, lint,
    build, coverage, and Graphify update checks.

### 23.1 Required concurrency hardening increment

The concurrency/state-fencing increment is implemented; only its controlled
live serialization evidence remains a human gate. The exact contract is
[`deployment-concurrency-and-state-fencing.md`](./deployment-concurrency-and-state-fencing.md).
The implementation:

1. adds cross-workflow group and deterministic simultaneous-invocation tests;
2. adds the trusted issue resolver and shared queued/non-canceling mutation group
   to active workflows and setup templates;
3. defines the sole initial state schema/revision, rejects unversioned shapes,
   and performs pre-effect revalidation without a migration path;
4. decomposes phase handlers and provider rule normalization behind narrow contracts;
5. updates this SDD, traceability, operator recovery, bundles, and catalog
   evidence; and
6. satisfies P0-B's automated test budget and repository gates. Controlled live
   queue evidence remains explicitly pending.

## 24. Definition of done

- Every functional and safety requirement in this specification is implemented.
- All automatable acceptance scenarios have deterministic coverage; human-only
  readability scenarios have the reviewed evidence required by section 18.4.
- The active project release path publishes only from a tag on the accepted
  production commit.
- No default release/hotfix path polls PR checks inside a runner.
- A canceled or duplicated run can resume without duplicate tags, packages,
  releases, PRs, comments, labels, or merges.
- Cross-workflow concurrency and a deterministic simultaneous-invocation test
  prove that only one current-phase mutation sequence is admitted.
- Release origin and strategy are visible and immutable for the duration of an
  operation.
- Default setup produces the recommended production-lineage, auto PR, automatic
  strict-safe back-merge behavior.
- Documentation and runtime behavior agree about release and hotfix origins.
- Clean Architecture boundaries are enforced by automated dependency and port
  contract tests, not only described in documentation.
- At least 72 distinct feature cases and every section 18 coverage floor pass;
  every MUST requirement is represented in the traceability matrix.
- The issue control center and both managed PR types satisfy the semantic order,
  direct-link, accessibility, responsive, localization, sanitization, and
  comment-budget requirements from section 16.
- Reviewed fixtures cover every primary state in guided and compact modes, plus
  quiet-mode suppression and both `en-US` and `es-ES`.
- The implementation PR contains desktop/mobile and light/dark UX evidence, and
  reviewers can identify status, publication fact, next transition, and required
  action without inspecting workflow logs.
- User, setup, recovery, architecture, and troubleshooting documentation passes
  route/link/example validation and is linked from the implementation PR.

## 25. External references

- [A successful Git branching model](https://nvie.com/posts/a-successful-git-branching-model/)
  defines release branches from development, production-first release finishing,
  and the active-release exception for hotfix back-merges.
- [Automatically merging a pull request](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/automatically-merging-a-pull-request)
  defines GitHub-native auto-merge behavior after required reviews and checks.
- [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
  defines strict versus loose required status checks.
- [Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
  defines temporary merge groups and the required `merge_group` workflow event.
- [REST API endpoints for check runs](https://docs.github.com/en/rest/checks/runs?apiVersion=2022-11-28)
  documents that check runs are listed for a Git reference rather than a unique
  PR/base pair.

### Unpublished candidate replacement — issue #732

The companion [unpublished-candidate replacement SDD](unpublished-candidate-replacement.md)
owns explicit workflow `replace` mode, its 112-case risk floor, native readonly
preflight, complete fresh producer proof and immutable successor history. It
preserves this specification's publication/acceptance and issue-scoped mutex.
An explicit replacement save expectation alone may advance the operation ID; its
proposal must equal the canonical successor preserving every frozen origin,
version, locale and policy field. Ordinary saves cannot change identity. Exact
replays recover only the durable validated successor; old callbacks are stale.
Up to eight six-field predecessor records are optional on existing v1 state;
malformed/duplicate histories and unknown versions still block. This adds no
alternate writer, manual state reset or live deployment acceptance claim.


### Publication launcher restoration — #740 (2026-10-28)

Tag-push publication MUST restore the explicit validated launcher issue before
resolving its stored operation, regardless of incidental event/ref metadata.
The existing operation ID, version, publication-phase and accepted-production-SHA
checks remain mandatory before creating a GitHub release. Missing context is a
configuration block, not evidence of supersession or remote publication absence.
Completed package effects and durable state are preserved; operators restore
verified context before retrying the supported workflow with the same identity.
No deployment, package retry, manual release or new permission is authorized by
this diagnostic. The complete flow, compatibility, recovery UI and exclusive
32-case budget are specified in
[CLI and single-action execution](./cli-and-single-action-execution.md#explicit-action-target-restoration--740-2026-10-28).

## 24. Deferred native issue completion (#792, 2026-10-30)

The existing contract that promotion must not close its launcher includes GitHub's
native relationship, not only PR text. Release/hotfix preparation calls
`createLinkedBranch(issue)`. GitHub automatically associates the subsequent PR
with that issue, so a default-branch merge can close it before any PR-closed
handler even when the body has no closing keyword. This mechanism is documented
by [GitHub branch creation](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-a-branch-for-an-issue)
and [linked PR closure](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue).
The report's private timeline is supplied evidence; it has not been independently
read. A generic temporary-reference probe does not establish its exact producer.

```mermaid
flowchart LR
  A[Linked release branch] --> B[Native promotion PR association]
  B --> C[Verify owner and remove only launcher closing reference]
  C --> D[Verify reference absent and use configured native merge policy]
  D --> E[Verified publication and all reconciliation]
  E --> F[Cleanup and persist completed state]
  F --> G[Native issue completion and metadata]
```

Before configured merge, auto-merge, queue or create-only handoff, verify the
native repository, PR/issue IDs, managed operation/phase, branches and frozen head.
Use GitHub's `removeCloseIssueReferences` only for this launcher and managed PR;
never alter repository auto-close settings or delete a branch. Verify that the
closing relationship is absent afterwards. The current host's schema was checked
read-only; [the documented mutation](https://docs.github.com/en/graphql/reference/issues)
does not remove body-keyword references. Missing support, unreadable/changed
identity, a failed mutation or a remaining relationship blocks merge setup with
existing semantic diagnostics and an instruction to inspect closing references.
Retain all required checks, environment review and expected-head pins. At most
one reference-removal mutation and two pages of 100 closing references per
attempt; the existing one merge-readiness recovery remains the retry bound.
Separate provider calls are observations, not atomic compare-and-swap.

Fresh native completion facts must identify a validated durable deployment that
has not completed. Generic merged-PR closure, closed-issue progress metadata and
recommendation retirement must defer for it. Native closure alone is not evidence
of publication or reconciliation. Malformed/unsupported durable state cannot be
downgraded to ordinary completion. Preserve ordinary completed, duplicate and
not-planned issue handling and configured keep-open behavior. Do not infer a
new native reopen authority from a historical premature close; retain that fact
and explain deferred completion rather than claiming repair.

Final completion requires verified publication and its immutable receipt, all
configured reconciliation and successful cleanup. Persist completed functional
state before the final issue close so its native callback observes the correct
boundary. Supported replay must finish any remaining issue projection without
republishing, changing operation identity or repeating completed cleanup. A
projection failure retains completed irreversible effects and reports a truthful,
retryable result. No new public input, schema, provider permission or rollout is
introduced. A rollback may restore the old premature relationship behavior for
new promotions; finish active plans with the corrected runtime.

Representative pending UI remains: `Release 3.4.0 — publishing artifacts`, with
production accepted, publication/reconciliation/cleanup unchecked and the launcher
open below 100%. Only the complete configured plan may produce closed/100%.
Existing dashboard, result steps and Job Summary carry deferred/error guidance;
no routine additional comment or notification is introduced. Update the release
guide, catalog/traceability and generated bundles with this implementation.

Reserve **at least 39 distinct new cases before implementation**:

| Area | Minimum | Required behavior |
|---|---:|---|
| Pure completion policy | 10 | pending phases, verified completion, incomplete publication/targets, unknown state, ordinary completion |
| Native PR relationship adapter | 10 | exact owned unlink, retained keyword reference, identity changes, provider failures, response/pagination bounds and idempotence |
| Native issue facts adapter | 4 | valid pending/completed state, ordinary metadata and malformed durable state |
| Application and finalization | 8 | deferred generic close/labels/cards, cleanup failure, completion-before-close ordering, projection retry and keep-open |
| Stateful causal integration | 4 | actual linked-branch/PR producer, pre-handler provider auto-close, queued/failed publication and ordinary-control preservation |
| Completion Job Summary | 3 | failed native projection remains actionable in en-US/es-ES and the real Action summary, while functional completion facts remain immutable |
| **Total** | **39** | no double counting; record additional distinct acceptance extensions |

Use owned deterministic provider fixtures, with event-order assertions before the
closed handler. No real tag, package upload, release, environment bypass or private
consumer execution is part of regression verification. Keep existing timeouts,
global/module floors, architecture and setup ledger. New pure policy requires
100% all metrics; changed adapters/application modules require at least 95%
lines/statements and 90% branches/functions, plus exact added runtime lines 100%.
Fresh CI/native Linux/macOS/Windows acceptance, deferred cleanup, coverage and
complete zero-active-findings review remain merge gates. Run specification,
workflow/documentation validators, package smoke and the AST graph update.

The completion Job Summary must show a failed, retryable native issue projection
even when functional state is already `completed`. This is transient result
evidence, never a rewrite of persisted completion/publication facts. Reserve the
three presentation/Action cases above before implementing this projection.

### Release preparation failure evidence and candidate integrity — #1201 (2026-12-17)

**Decision and status.** This appendix records the internal workflow contract
implemented under #1201 and #1204. The cause of the two failed
#1200 prepare attempts is **unresolved**. The later bounded snapshot of the same
runner cannot establish the historical exit or resource condition. The failed
runs and the rejected pre-branch SDD drafts remain negative evidence; this
appendix does not recast them as successful preparation.

**Problem and evidence.** The version-file commit step of #1200 failed twice
before a candidate commit existed. Its third-party Git wrapper displayed an
empty `Error:` and then attempted an unchanged push, leaving maintainers without
a trustworthy phase or exit fact. The current workflow uses a Git commit action
inside the self-hosted prepare job; dependency installation installs the local
pre-commit hook, which runs build, tests and lint. The hook reports a child exit
or signal when it survives to observe one, but cannot report its own abrupt
death. The current release issue reports `prepare` failure and links the run.
[Failed run](https://github.com/vypdev/copilot/actions/runs/49991774743),
[Git hooks](https://git-scm.com/docs/githooks), and the
[wrapper's v9 commit catch](https://github.com/EndBug/add-and-commit/blob/v9/src/main.ts)
are inspectable evidence. Neither the empty error nor elapsed time proves OOM,
I/O, a timeout, a runner restart, or a provider fault.

**Goals and fixed limits.** The release operator MUST learn the last proven
preparation phase, the commit or hook's observed exit code or signal when one
exists, the candidate status, and the next safe action from a bounded Job
Summary. A failed or unproven commit MUST NOT be presented as a candidate,
advanced to promotion, or followed by an unchanged push described as success.
Build, tests, lint, source identity, protected-branch checks, review, and
publication receipts remain mandatory. No new public variable is proposed;
diagnostic limits, sanitization and candidate proof are not configurable.
Changing runner placement, permissions, production mode, or the user's review
policy is outside this amendment. Uploading full logs, provider responses, or
private cases as artifacts is a separate privacy-reviewed capability.

**Flow and ownership.** The trusted release workflow owns source checkout and
stage ordering; the existing hook owns local build, tests and lint. A pure
classification decision maps only trusted process observations to a closed
status; the Git/process adapter obtains exit or signal facts without letting
untrusted error text become a public category. The presentation renderer writes
bounded summary text separately from Git mutation. The issue/orchestration
adapter retains the existing operation identity and run link. No provider DTO,
secret, environment dump, or raw child output may cross into the classification
or public issue card.

```mermaid
flowchart LR
  S[Verified release source] --> H[Build, tests and lint in commit hook]
  H -->|observed failure| F[Blocked; no candidate proof]
  H -->|commit completed| P[Push with expected ref]
  P -->|remote SHA proved| C[Candidate ready for promotion]
  P -->|failure or unknown| F
```

Text equivalent: verify the source, run all hook checks, commit, push only a
successful commit, and prove that the remote SHA is the candidate before
promotion. Any unproven transition blocks and preserves the original issue,
source ref, failed run and retriable operation identity.

| State | Visible fact | Next action |
|---|---|---|
| Pending | Source SHA pinned; commit validation has not completed | Wait for the prepare job |
| Failed before commit | Last observed hook stage and bounded exit/signal, or `unknown` | Inspect linked run and correct the diagnosed cause |
| Commit created, push unproved | Local SHA exists; remote candidate is unverified | Compare the exact remote ref before retry; never infer publication |
| Candidate proved | Remote ref equals the committed SHA; checks remain mandatory | Continue ordinary protected promotion |
| Completed | Tag, package, Release and reconciliation receipts verified | Close only through existing completion rules |

**Representative GitHub content** (illustrative values; no host cause claimed):

```markdown
## Release 3.16.3 — preparation in progress
Source: pinned release branch. Candidate: pending. No action required yet.
[Open preparation run](https://github.com/vypdev/copilot/actions/runs/49991774743)

## Release 3.16.3 — preparation blocked
Commit validation stopped during build. Observed result: unavailable.
Candidate: none proved. No production change was made.
Action: inspect the linked run and retry the same reviewed source after correction.
[Open preparation run](https://github.com/vypdev/copilot/actions/runs/49991774743)

## Release 3.16.3 — commit made, push unproved
Local commit exists; the remote branch has not been proved to contain it.
Candidate: blocked. Action: compare the exact ref before a supported retry.

## Release 3.16.3 — candidate ready
Remote candidate SHA proved. Protected promotion and its checks are next.

## Release 3.16.3 — complete
Publication and reconciliation receipts verified. No action required.
```

The first visible content answers status, completed facts, next action, impact,
and inspection link. English and Spanish variants MUST use the same semantic
facts and a textual status; narrow/mobile, light/dark and screen-reader views
MUST NOT depend on color or icon alone. A stable issue card is updated in place;
the new diagnostic does not add routine comments. Technical process facts may
appear in a collapsed detail or Job Summary, never as an opaque blank error.

**Failure and recovery.** An observed nonzero exit names the exact stage and
bounded code. An observed signal names the signal. If the hook or wrapper dies
without a trustworthy child result, the status is `unknown`; it MUST NOT label
the event OOM or timeout. Any resource category is reported only when a
trusted, timestamped runner or process fact supports it. A timeout, cancellation,
stale source, moved remote ref, failed push, missing SHA, or partial prior push
retains the last verified state and blocks candidate promotion. A retry MUST
re-read the exact source and remote ref under the existing operation identity
and must never force-push, duplicate a release, or erase the failed attempt.
Before an irreversible publication, existing candidate replacement and recovery
contracts still govern any source change. Rollback of this diagnostic leaves
prior durable receipts untouched; it must not reinterpret a failed run as passed.

**Security, configuration and observability.** Existing self-hosted runner
placement and workflow permissions remain fixed. Environment variables, tokens,
private model content, raw stdout/stderr and stack traces MUST NOT be copied into
issue comments or a downloadable diagnostic artifact. The workflow may retain
its ordinary GitHub Actions log under existing access controls; the bounded Job
Summary exposes only phase, exit/signal or `unknown`, candidate proof state,
operation/run link and next action. Correlation uses the existing run and issue
identity; no new persistent schema or opt-in variable is introduced. There is
no automatic retry of an unclassified failure. The operator guide MUST explain
what a missing process result means and how to obtain independent host evidence.

**Architecture and verification boundary.** Pure process-result classification
MUST be testable without GitHub, a runner, network or filesystem. The hook and
workflow are adapters/entrypoints; neither may reinterpret an unknown result as
success. Existing workflow-contract validation MUST assert commit-step ordering,
all three checks, normal push semantics, unchanged ref and permission contracts,
and candidate SHA proof. Dependency tests MUST reject a presentation component
that mutates Git state or an adapter that supplies a speculative host category.
A small implementation may use existing modules; any new file requires an SDD
and catalog evidence update in #1201 before it is treated as part of this
contract.

**Implementation mapping for #1201.** The pure classifier and
localized summary renderer live in `scripts/release-preparation/policy.cjs`;
`scripts/release-preparation/prepare.cjs` is the Git/process and Job Summary
adapter. `scripts/git-hooks/release-stage-receipt.cjs` records only the current
build, tests or lint stage and the child result in runner scratch; the existing
`scripts/git-hooks/pre-commit.cjs` invokes it. The two internal workflows
`.github/workflows/release_workflow.yml` and
`.github/workflows/hotfix_workflow.yml` replace the third-party commit/push
step, pin the next checkout to the proved version commit, and require the
compiled candidate output before promotion. Their guards are in
`scripts/deployment-replacement-contract.cjs` and
`scripts/validate-workflow-contract.cjs`, with cases in
`src/tooling/__tests__/release_preparation.test.ts`,
`src/tooling/__tests__/pre_commit_hook.test.ts`,
`src/tooling/__tests__/deployment_replacement_workflows.test.ts`, and
`src/tooling/__tests__/validate_workflow_contract.test.ts`. Installed setup
templates still use their existing process and are outside this internal
runner incident; this amendment does not claim that they have the new receipt.

**Review correction for pre-commit failures.** The internal workflow now passes
the fixed GitHub `steps.<id>.outcome` fields for checkout, source guard, setup,
dependency installation, version update, build/validation and full replacement
verification to its summary adapter. If one fails before the commit adapter
starts, a closed mapping names the failed phase and leaves the process result
`unknown` and candidate `none`; it never guesses a child exit, signal or host
cause. A real commit-adapter receipt takes precedence. The workflow contract
checks each step ID and outcome binding, and direct tests cover absent receipts
and failed installation/build. If checkout itself fails, the repository script
may not be present to write a summary; the run remains the authoritative
failure record. These regression cases supplement the 26 reserved cases below.

**Review correction for empty diffs and test integrity.** An unchanged version
or compiled tree now takes the same commit-hook gate through an allow-empty
commit, producing a new SHA only after build, tests and lint pass. A failed
hook leaves no candidate and no push. The adapter rejects an unchanged local
SHA even after a reported successful commit. A successful Git exit also needs
the hook's bounded `complete` receipt; if it is missing, the local commit is
partial and cannot be pushed or exposed as a candidate. Git fixture cases
cover both preparation modes, a failed empty-diff hook and absent completion.
The hook-order tests now assert
the presence of both events before comparing positions, so a missing stage
receipt cannot satisfy ordering by an `indexOf` value of -1.

**Numeric test budget for #1201: 26 distinct new cases.** These are regression
requirements, not evidence that the historical job passed.

| Area | Minimum distinct cases | Required behavior |
|---|---:|---|
| Pure result classification | 5 | success, nonzero exit, signal, missing result, unsupported category |
| Hook and process adapter | 5 | build/test/lint stage, abrupt hook termination, no secret echo |
| Workflow and Git contract | 6 | exact staged file, successful commit/push, no unchanged push, moved ref, failed push, missing remote SHA |
| Presentation and localization | 8 | pending, blocked, partial and ready in English and Spanish, safe links and redaction |
| Integration and recovery | 2 | same-source replay, partial remote state without duplicate candidate |
| **Total** | **26** | No double counting; existing repository-wide gates remain |

The following inventory reserves each distinct case and its observable result.

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| release-prep-C01 | Pure result classification | RPE-1 | successful child exit maps to success |
| release-prep-C02 | Pure result classification | RPE-1 | nonzero child exit retains its bounded code |
| release-prep-C03 | Pure result classification | RPE-1 | observed child signal retains its name |
| release-prep-C04 | Pure result classification | RPE-1 | missing result maps to unknown rather than success |
| release-prep-C05 | Pure result classification | RPE-1, RPE-4 | unsupported resource detail is rejected |
| release-prep-C06 | Hook and process adapter | RPE-1, RPE-5 | build stage is recorded before invocation |
| release-prep-C07 | Hook and process adapter | RPE-1, RPE-5 | tests stage follows successful build only |
| release-prep-C08 | Hook and process adapter | RPE-1, RPE-5 | lint stage follows successful tests only |
| release-prep-C09 | Hook and process adapter | RPE-1 | abrupt hook death retains last stage without invented signal |
| release-prep-C10 | Hook and process adapter | RPE-4 | bounded receipt excludes environment and secret text |
| release-prep-C11 | Workflow and Git contract | RPE-2 | only the version file is staged for its commit |
| release-prep-C12 | Workflow and Git contract | RPE-2, RPE-5 | successful commit pushes once and proves remote SHA |
| release-prep-C13 | Workflow and Git contract | RPE-1, RPE-2 | failed commit cannot push or create candidate proof |
| release-prep-C14 | Workflow and Git contract | RPE-3 | moved source or target ref blocks preparation |
| release-prep-C15 | Workflow and Git contract | RPE-3 | failed push retains local SHA but blocks candidate |
| release-prep-C16 | Workflow and Git contract | RPE-2, RPE-3 | missing remote SHA cannot count as candidate |
| release-prep-C17 | Presentation and localization | RPE-4 | pending summary is actionable in English |
| release-prep-C18 | Presentation and localization | RPE-4 | pending summary is actionable in Spanish |
| release-prep-C19 | Presentation and localization | RPE-1, RPE-4 | blocked summary states unknown cause in English |
| release-prep-C20 | Presentation and localization | RPE-1, RPE-4 | blocked summary states unknown cause in Spanish |
| release-prep-C21 | Presentation and localization | RPE-3, RPE-4 | partial push summary is actionable in English |
| release-prep-C22 | Presentation and localization | RPE-3, RPE-4 | partial push summary is actionable in Spanish |
| release-prep-C23 | Presentation and localization | RPE-2, RPE-4 | ready summary proves candidate in English |
| release-prep-C24 | Presentation and localization | RPE-2, RPE-4 | ready summary proves candidate in Spanish |
| release-prep-C25 | Integration and recovery | RPE-3, RPE-5 | same-source replay checks exact ref and retains failure |
| release-prep-C26 | Integration and recovery | RPE-2, RPE-3 | partial remote state cannot create duplicate candidate |

| Requirement | Reserved cases |
|---|---|
| RPE-1 | release-prep-C01, release-prep-C02, release-prep-C03, release-prep-C04, release-prep-C05, release-prep-C06, release-prep-C07, release-prep-C08, release-prep-C09, release-prep-C13, release-prep-C19, release-prep-C20 |
| RPE-2 | release-prep-C11, release-prep-C12, release-prep-C13, release-prep-C16, release-prep-C23, release-prep-C24, release-prep-C26 |
| RPE-3 | release-prep-C14, release-prep-C15, release-prep-C16, release-prep-C21, release-prep-C22, release-prep-C25, release-prep-C26 |
| RPE-4 | release-prep-C05, release-prep-C10, release-prep-C17, release-prep-C18, release-prep-C19, release-prep-C20, release-prep-C21, release-prep-C22, release-prep-C23, release-prep-C24 |
| RPE-5 | release-prep-C06, release-prep-C07, release-prep-C08, release-prep-C12, release-prep-C25 |


Changed pure decision branches require full branch coverage; added runtime lines
and all new workflow branches require direct tests. Existing global coverage,
workflow, architecture, specification, documentation, package and native Linux
checks remain in force. Deterministic fake processes and Git refs test failure
paths; no live provider call, private corpus, production write or runner mutation
is acceptance evidence. A reviewer MUST inspect one rendered pending, blocked,
partial and ready summary for wording and narrow-view readability.

**Acceptance and traceability.** #1201 is complete only when: (RPE-1) a failing
build, test or lint reports the proven stage and exit/signal or `unknown` and no
candidate; (RPE-2) a successful commit is pushed once and its remote SHA is
proved before promotion; (RPE-3) a push/identity failure retains a partial
state and safe same-source recovery; (RPE-4) all public issue and summary output
passes privacy, localization and accessibility checks; (RPE-5) no existing
verification or protected merge gate is weakened. RPE-1 maps to pure and hook
cases, RPE-2/3 to workflow and integration cases, RPE-4 to presentation cases,
and RPE-5 to workflow-contract and package gates. The operator release process
is the user documentation for every requirement; the implementation PR must
update the SDD, catalog evidence, tests and guide together if its concrete
boundary differs from this proposal.

**Implementation sequence and definition of done.** First reproduce the generic
failure with a deterministic fake hook; then implement the bounded result and
candidate proof behind the existing workflow boundary; then test every failure,
partial and replay path; then update the Job Summary, guide and catalog; finally
run all required checks and a native canary. The PR must include 26 distinct
passing cases, changed-module and global coverage, workflow/spec/docs validation,
clean architecture checks, protected Review on its final SHA, and an operator
inspection of the rendered states. A later host report can refine a *new*
operational action but cannot alter the preserved #1200 result.

### Trusted preparation checkout history — #1205 (2026-12-17)

**Observed problem and decision.** A later #1200 preparation run reached the
version-file pre-commit hook and failed workflow-contract validation because
its checkout was shallow. The protected Bugbot Action validator requires proof
that the pinned SHA belongs to official `master` history. The first two #1200
failures remain unattributed; this diagnosis applies only to the later run.
Both internal release and hotfix `prepare-version-files` jobs MUST fetch full
history, matching their existing `prepare-compiled-files` jobs. The version
checkout is the trust boundary for the hook and compiled validation.

```mermaid
flowchart LR
  S[Reviewed source ref] --> C[Full-history preparation checkout]
  C --> H[Version-file hook: build, tests, lint]
  H --> V[Prove pinned Action SHA in official master]
  V --> P[Prove candidate SHA on remote ref]
  C -- shallow or untrusted --> B[Block with no candidate]
  V -- proof fails --> B
```

**Operator flow and output.** A successful hook and remote proof may produce a
`ready` preparation summary. A shallow checkout fails validation and the Job
Summary stays `blocked`, with `candidate: none`; the issue retains the failed
run link. An example operator note is: “Preparation blocked in tests; no
candidate was proved. Inspect the linked run and trusted checkout history.”
It does not claim OOM, I/O, or a cause for earlier attempts. No model response,
private case, token, or raw runner log enters the summary or issue.

**Configuration and ownership.** The internal release/hotfix workflows own
checkout depth; `scripts/validate-workflow-contract.cjs` enforces it for both
preparation jobs. The installed setup templates are outside this correction.
No new user variable, permission, runner location, timeout, model setting, or
weaker Action pin rule is introduced. Existing protected review and source
identity gates remain mandatory.

**Numeric regression budget and acceptance.** Four direct workflow-contract
cases cover release/version, release/compiled, hotfix/version, and
hotfix/compiled. Each MUST accept the full-history checkout and reject depth
one; the version cases are new and the compiled cases retain their prior
coverage. The full workflow validator, specification and documentation gates,
package smoke, hook, and final-SHA CI/Review remain required. The operator
guide MUST describe the checkout requirement and distinguish the known later
failure from the two unresolved earlier failures. This correction is complete
only when both internal workflows, the contract validator, these four cases,
the SDD/catalog, and the guide agree, and a fresh preparation run proves a
candidate without skipping the hook.

### Report a blocked deploy-label dispatch — #1268 (2026-12-20)

**Observed behavior.** The `deploy` event on release issue #1265 finished green
without starting the release workflow. The remote release ref existed, but the
issue had no verified GitHub linked branch. The Issue route correctly withheld
dispatch because branch readiness was false, yet it emitted no deployment result.
The exact link state at the earlier event is not archived; retain that limit.
The later explicit preparation run and failed promotion Review are separate
facts and must not be reclassified by this correction.

```mermaid
flowchart LR
  L[Deploy label event] --> R{Exact linked branch and SDD ready?}
  R -- yes --> D[Dispatch configured workflow once]
  R -- no --> B[Fail Issue job with specific blocked result]
  B --> H[Repair link and rerun, or use reviewed explicit dispatch]
```

**Contract and UI.** For an admitted release or hotfix deploy-label event, the
Issue route MUST dispatch only after its existing exact branch-readiness proof.
If the branch, required SDD, or issue admission is unready, it MUST publish a
failed `DeployAddedUseCase` result and fail the Issue job. The result names the
unproved prerequisite and one safe recovery path; it never claims dispatch.
Example: “Deployment was not dispatched: The exact linked branch for this issue
is not verified. Repair the issue branch link and rerun the issue workflow, or
use the documented explicit dispatch after reviewing the exact source.” The
same information must remain legible in the Issue comment for admitted routes
and in the Job Summary for every blocked event, including admission failures
that deliberately suppress issue-comment writes. Ordinary non-deploy issue
events remain unchanged. No branch
link is fabricated, no duplicate release operation is started, and no new
permission, runner, model, variable, or timeout is introduced.
If the provider rejects dispatch or its response is lost, the result MUST name
the intended workflow and branch, say that dispatch is unconfirmed, and direct
the operator to inspect runs before retrying. It must not claim that no run
started or show a generic workflow error.

**Verification.** Four direct cases are required: (C1) a release deploy-label
event with an existing remote ref but no issue-linked branch fails with the
specific blocked result and zero dispatches; (C2) a verified branch still
dispatches exactly once; (C3) a provider dispatch error reports an unconfirmed
run and a read-before-retry action without generic wording; (C4) invalid,
disabled and conflicting release admission each retain the admission error,
add a blocked dispatch result and cause zero dispatches. Existing no-label
and SDD-pending cases remain in force. Run the focused Issue suite, typecheck,
specification and documentation validators, graph update and full hook. CI, coverage and
Bugbot Review on the final PR SHA are the merge gate. Native replay of the
missing-link path should show a failed Issue job and no release workflow; it
must not relabel or redispatch the active #1265 operation.

The first Review of [#1272](https://github.com/vypdev/copilot/pull/1272)
on `9c2e46a7e` failed while CI, coverage and Codecov passed. Preserve that
failure. `IssueUseCase` returns early for invalid, disabled or conflicting
admission before the branch-readiness route; the blocked deployment result
must also be emitted there when the event is a release/hotfix `deploy` label.
It supplements the specific admission error, with zero branch preparation or
dispatch. A non-deploy event retains its existing admission-only result.
The C4 controls failed before correction and passed afterward. Repeat the
focused suites and all final-SHA gates. The failed
Review is not reclassified by the local correction.

Review on `9f2d86990` failed with two more findings while CI, coverage and
Codecov passed. Preserve that failed Review. Admission is decided in
`common_action.ts` before `IssueUseCase` runs, so a deploy-label event stopped
there MUST carry the blocked-dispatch result in the returned Job Summary and
fail the job; a disabled durable operation MUST NOT turn that explicit event
into a successful no-op. Do not start branch work, publish an issue comment,
or change the durable operation from a blocked admission. The blocked result
carries a typed recovery ID so the static English or Spanish Job Summary
can render its specific reason and action without replaying internal result
steps or relying on a generic `workflow.failed` message alone.
The first local full hook rejected a provisional summary implementation that
read `Result.steps` and `Result.id`: one architectural suite failed while the
other 1,000 suites passed. No commit or remote push resulted from that hook.
The typed recovery presentation replaced it; the architectural and focused
controls then passed. Preserve that failed attempt as local negative evidence.
An admitted SDD
draft whose branch preparation fails MUST say to repair branch preparation,
not to complete publication on a branch that does not exist. A drafted SDD
with a verified branch but failed publication retains the publication
recovery action.

Three direct cases extend the incremental budget to **seven**: (C5) invalid,
conflicting and disabled durable deploy-label admissions are blocked at the
runtime gate with a specific dispatch result and zero route calls; (C6) a
drafted SDD with failed or incomplete branch preparation directs the operator
to repair that preparation before rerunning; (C7) a stopped admission renders
the bounded dispatch reason and action in the Job Summary without an Issue
comment or configuration write. All three regressions failed before correction
and passed afterward. Repeat the full
hook, documentation/specification validators, graph update and exact-head CI,
coverage, Codecov and Bugbot Review. Neither failed Review is reclassified.

Review on `e24357d4a` also failed after CI, coverage and Codecov passed.
Preserve that failed Review. A waiting or blocked SDD gate can have no draft or
branch; its deployment diagnostic MUST ask the maintainer to resolve the gate
or answer its questions, rather than to publish a nonexistent draft. An
eligible release or hotfix whose `in-progress` workflow has not started MUST
name that prerequisite, not misclassify the issue as unadmitted. If
issue-managed branches are disabled, either early configuration guard MUST
also emit the blocked deployment result for an explicit deploy-label event.
All three paths withhold dispatch; only the applicable cause and recovery are
shown in the Issue result and localized Job Summary.

Five direct cases, C8–C12, extend the incremental budget to **twelve**: C8
covers an SDD gate waiting before draft publication; C9 covers eligible but
unstarted deploy intent; C10 covers both early unmanaged-branch guards, with
and without the SDD gate. C11–C12 verify specific English and Spanish recovery
actions for the new unstarted and undrafted causes. The four workflow
executions failed before correction and passed afterward; the two presentation
controls verify their localized recovery contract. Repeat focused Issue and presentation suites, typecheck,
specification and documentation validation, graph update, build and the full
hook. The final SHA still requires CI, coverage, Codecov and Bugbot Review;
no failed Review is retroactively qualified.

### Preserve a published release through sync conflicts and reviewed recovery — #1279 (2026-12-20)

**Observed behavior.** Release #1265 published version 3.19.0 and entered
`reconciliation_pending`. Its first development sync could not be completed
automatically and the workflow gave a generic failure. A reviewed sync PR was
later merged into `develop`, but its final head advanced beyond the SHA stored
when the PR was created. The deployment close event was skipped after its PR
description lost the managed marker (tracked separately in #1281). The exact
provider status behind the original sync failure is not established by the
archived workflow; the HTTP 409 mapping below is a deterministic contract test,
not a retrospective assertion about that run.

```mermaid
flowchart LR
  P[Published; reconciliation pending] --> C{Sync merge result}
  C -->|conflict| B[Blocked with specific retryable cause; publication retained]
  B --> R[Resolve sync branch conflict]
  R --> U[Resume same operation; record managed PR]
  U --> M[Review and merge PR]
  M --> V{Identity and ancestry verified?}
  V -->|yes| D[Reachability, cleanup and completion]
  V -->|no| F[Blocked without republishing or closing]
```

Text equivalent: a sync conflict keeps the published release and an actionable
failure. The operation retains its chosen sync branch. After resolving the
conflict, resume the same operation so the Action creates and records its
managed PR; review and merge that PR afterward. The existing operation then
verifies identity, ancestry and target reachability before cleanup. Missing
proof stays blocked.

**Contract and UI.** The Git adapter MUST map a source/target conflict to a
typed, retryable `provider.conflict` and unavailable-provider errors to their
semantic categories without exposing provider response text. The application
MUST retain publication receipts and persist a reconciliation-specific blocked
message. Example: “Release 3.19.0 is published; development reconciliation
needs attention. GitHub reported conflicting source and target trees for the
sync branch. Resolve them on that branch, resume the same deployment to create
its managed PR, then review and merge it.” An operator MUST NOT
start another release or republish the
version to recover this phase. This adds no user setting, permission, runner,
credential or schema migration; the existing issue mutex and resume-only
workflow remain in force.
When preparation fails before PR creation, the chosen sync branch MUST be
persisted with the blocked receipt, but no PR or cleanup SHA may be invented.
Retry MUST keep that branch even if current merge rules would select a direct
path. A branch inconsistent with the operation identity MUST block before a
provider write. An unrecorded manually merged PR is not recovery evidence;
the operator must resume first so the Action records the managed PR.

For an already **merged** managed sync PR whose final head differs from its
stored SHA, recovery MUST prove the marker, operation, issue, repository, PR
number and branches; prove that both the stored sync SHA and published source
are ancestors of the final head; prove that the final head is in the PR merge
commit; and prove the merge commit and published source are reachable from the
target. The last two checks use the existing acceptance path. If any proof
fails, recovery MUST block without closing the issue or repeating publication.
Once the later head is proven, recovery MUST record that reviewed head as the
sync branch cleanup SHA before completing the target. Cleanup MUST compare the
branch with this verified SHA, so a moved or unexpected branch still blocks.
The same proof and SHA update MUST run when the merged PR event arrives before
an operator resume. Both event and resume paths converge on the acceptance
boundary; neither may mark the target complete using a stale cleanup SHA.
If the provider cannot be read during those ancestry checks, recovery MUST
record a specific retryable provider failure with the publication receipt
intact and no provider response text in the issue or Job Summary.
This applies equally to the final target reachability reads for the merge
commit and published source, on both the merge-event and resume paths.
An **open** PR with a moved head remains blocked under the existing frozen-head
rule. This narrow exception exists only after a merged sync PR and does not
authorize replacing a promotion PR or an unmerged reconciliation head.

**Numeric regression budget and acceptance.** Eighteen new distinct controls are
required: two adapter status/sanitization cases (HTTP 409 and 503); one
application conflict/receipt case; one merged descendant completion case; and
three missing-ancestry cases (stored head, published source, merge head); and
one open moved-head rejection; one unavailable-provider ancestry case; and one
reviewed-head cleanup SHA case; one conflict-to-recorded-PR retry case; and one
mismatched recorded sync branch rejection. The conflict retry must prove that a
change in current merge rules cannot discard the recorded sync-branch choice.
Two event-path controls prove that a merged descendant is pinned before cleanup
and an unproven descendant blocks without cleanup or issue closure.
Four target-read controls cover merge and published-source reachability failures
on both the merge-event and resume paths; each must retain a retryable,
provider-specific diagnosis without exposing the provider response.
Existing PR identity, target reachability, publication receipt and
resume workflow cases remain mandatory. Use deterministic fakes, preserve
repository-wide coverage and full hook gates, and review exact-head CI,
coverage and Bugbot Review. Live recovery of #1265 MUST verify the existing
published tag/package/Release, complete its durable phase and issue without
republishing, and retain the prior failed attempts as audit evidence. The
operator guide and traceability ledger MUST agree with these rules.

### Hotfix dispatch contract and safe failures — #1327 (2026-12-28)

**Status and evidence.** This is a proposed correction to the issue-side
launcher; it does not claim that #1325 has been promoted. On #1325 the `deploy`
event and one rerun both ended at `DeployAddedUseCase` with
`provider.unavailable`; neither produced a visible `Task - Hotfix` run or PR.
The provider's HTTP status was not recorded, so the exact cause remains
unproved. The installed launcher converts release issue IDs to text but sends
hotfix IDs as numbers. GitHub documents non-boolean `workflow_dispatch` inputs
as strings ([workflow dispatch inputs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#providing-inputs)).

```mermaid
flowchart LR
  A[Authorized deploy label] --> B[Issue launcher]
  B --> C[String dispatch inputs]
  C --> D[GitHub workflow dispatch]
  D --> E[Accepted request or classified failure]
  E --> F[Verify run before retry or promotion]
```

Text equivalent: an authorized deploy label reaches the issue launcher, which
sends typed inputs to GitHub. An accepted request still requires run observation;
a failure produces a safe category and recovery action before any retry.

The launcher MUST send the issue ID as a decimal string for both release and
hotfix. Its semantic dispatch port MUST reject numeric input at type-check time;
Boolean inputs remain valid for workflows that explicitly declare them. A
successful API response MUST mean only that dispatch was requested, not that a
run, PR, tag or publication has completed. Before retrying an ambiguous failure,
the operator MUST inspect the workflow run list for the same issue/ref to avoid
duplicate preparation. Existing issue labels, branch and completed external
effects MUST be retained.

For every unconfirmed dispatch result, the semantic error's `retryable` flag
MUST be false even when the underlying provider category normally permits a
retry. This includes transient transport, HTTP 408/5xx, rate limit, conflict,
and an already classified retryable `ApplicationError` from the dispatch port.
The HTTP/category diagnosis remains specific and provider text stays private;
the false flag prevents machine consumers from replaying a side effect whose
acceptance was not observed. Run-list and issue-state inspection can authorize
a later explicit attempt if no launch occurred. Test budget for this delta:
one classifier table covering the existing HTTP categories, one transient
transport control, one preclassified-error control, and one issue-workflow
control proving that dispatch remains unconfirmed and the board is not moved.

The launcher MUST request the workflow before moving the issue on the project
board. A rejected or ambiguous dispatch MUST leave that board move unattempted.
Once dispatch is accepted, a board update failure MUST be reported as a
separate result while the successful dispatch remains visible. A board error
MUST NOT be classified as a dispatch error or imply that accepted preparation
was canceled. A 404 recovery MUST acknowledge both a missing target and
restricted credential visibility; the status alone cannot distinguish them.

HTTP 401 MUST report invalid credentials; 403 without rate-limit evidence MUST
report denied authority; 403 with a depleted rate limit and 429 MUST report a
rate limit; 404 MUST report that the target was not exposed to the credential
without asserting whether a ref or permission is missing; 409 MUST report a
conflict; 400 and 422 MUST report a dispatch contract error; 408 and 5xx or recognized
transport failures MUST report provider unavailability. Other 4xx responses and unknown failures MUST
remain unclassified and require correlation-based investigation. No raw provider
body, headers, token, issue text, or stack trace may enter the public error.
The provider cause remains private. Existing `deploy-label` and
`hotfix-workflow` settings and their precedence do not change; there is no new
setting, permission, durable schema, runner or migration. Manual dispatch and
publication remain separate explicitly authorized operations.

Representative blocked issue/Job Summary content:

```text
Hotfix 3.19.1 — preparation was not confirmed.
Completed: the hotfix branch is retained; no preparation run is confirmed.
Next: inspect Task - Hotfix runs for this issue and branch before retrying.
Cause: workflow dispatch rejected the request (HTTP 422; provider.contract-invalid).
Details: correlation ID in the Action summary. No provider response body shown.
```

Pending, accepted, retried, canceled and completed states retain the existing
deployment dashboard and issue links. This blocked view uses plain text before
the stable code; it is readable without color, emoji or raw logs in en-US and
the configured repository locale. It updates the existing issue result rather
than adding a routine comment or notification. A 204 dispatch response is an
accepted request, not completion evidence. A failed or canceled run remains
failed even if a later authorized run succeeds.

The risk-derived minimum is **25 distinct controls**: two release/hotfix input
type cases, ten distinct HTTP status classifications (400, 401, 403, 404, 408,
409, 422, 429, 503 and other 4xx), three 403 rate-limit versus permission cases
(depleted primary limit, retry-after and Headers-like provider response),
one recognized transport failure, one unknown-status case, one private-body
sanitization case, one adapter request-contract case, and one issue-result
recovery/retained-state case. Parameter rows count only for distinct behaviors.
Four additional controls cover ambiguous 404 recovery, dispatch-before-board
ordering, a board exception after accepted dispatch, and a board failure result
after accepted dispatch. One localized-content control covers the same hidden
resource guidance in English and Spanish. The extra HTTP control distinguishes
a contract-rejected 400 from an unclassified other 4xx response.
Use deterministic provider fakes, no live dispatch. All added pure branches
require 100% branch coverage; changed use case and adapter lines require the
repository coverage gate, full hook, specification and documentation validation,
and final-SHA CI/Codecov/Review. The operator must also inspect one public
failed and one accepted run without inferring publication from the dispatch.

Acceptance: a hotfix and release issue both dispatch a string issue ID; each
listed HTTP/transport class produces the corresponding safe code and action;
private provider text is absent from JSON, issue and Job Summary; an ambiguous
failure preserves state and directs run inspection; no launch result is
presented as a completed promotion; a board failure never erases a confirmed
dispatch. Update the hotfix guide and error reference
with this recovery path. Rollback restores the previous launcher only after
verifying that no active hotfix requires the corrected input contract.

## Release Review Repair: Sync Merge Errors and Admission Truth (#1343)

The exact-head Review of the unpublished 3.20.0 promotion (#1342) identified
two operator-facing defects. The sync-branch merge adapter collapsed a rejected
credential into permission denial, missed secondary rate-limit evidence on HTTP
403, and treated HTTP 422 as retryable unavailability. The blocked deploy-label
message also asserted retention of an existing operation without establishing
that any prior operation existed. These are source-level findings, not proof
that either condition occurred in the release run. The failed Review remains
visible until a corrected candidate receives its own checks and review.

| Observed branch merge result | Public category | Operator action |
|---|---|---|
| HTTP 401 | `authorization.credential-invalid` | Repair the credential before a new attempt. |
| HTTP 403 with rate-limit evidence or HTTP 429 | `provider.rate-limited` | Wait for the provider limit, then inspect state and retry if needed. |
| HTTP 403 without rate-limit evidence | `authorization.denied` | Review the required permission. |
| HTTP 409 | `provider.conflict` | Resolve the named sync branch, then resume the recorded operation. |
| HTTP 404 | `provider.not-found` | Verify the target reference and credential visibility. |
| HTTP 400 or 422 | `provider.contract-invalid` | Review the supported API contract before retrying. |
| Unknown transport or HTTP 5xx | `provider.unavailable` | Inspect the current operation and provider condition. |

Text equivalent: the adapter classifies the exact provider failure, retains the
specific 409 branch-conflict recovery, and never copies provider text into the
Issue result or Job Summary. The application use case still owns the durable
operation; this error mapping does not publish, dispatch or alter branch state.
The GitHub adapter MUST reuse the shared safe status classifier rather than
introducing a second status hierarchy. Its private exception remains the cause
of the semantic `ApplicationError`, while the public message contains only the
sync-branch identity, safe HTTP status and recovery. No new Variable, secret,
permission, runner, workflow trigger, durable schema or configuration default
is introduced. Existing in-flight operations keep their prior revision and
the replacement workflow remains the reviewed migration path.

For a blocked admission with no observed previous operation, the Issue result
MUST say: “Deployment was not dispatched. This run did not start branch work or
a deployment workflow. No prior operation state was verified.” The Spanish
view MUST state the same retained facts. If a previous operation exists, this
result still does not certify its state; the operator checks that operation
before manual dispatch. The message updates the existing Job Summary/result,
without a new comment or notification. A successful or failed publication in
another run is never reclassified by this admission message.

Incremental deterministic budget: **twelve distinct cases**, ten adapter rows
(400, 401, denied 403, rate-limited 403, 404, 409, 422, 429, 5xx and unknown transport)
and two localized retained-state renderings (English and Spanish). Each adapter
row asserts its code, retryability, 409 recovery where applicable, no provider
body in the public message, and zero branch create/delete calls. The message
controls assert no unverified prior-operation claim. The existing dispatch,
reconciliation, idempotency, privacy and approval controls remain in force.
Run the focused tests, the complete hook, specification and documentation
validators, CI, coverage and exact-head Review on the final candidate. The
operator guide must show both the safe status distinctions and the admission
limit. Acceptance requires every mapped category and localized message to
match this table while the unpublished candidate stays unpromoted until all
current-head findings are resolved. Rollback may restore the previous adapter
only after checking the recorded sync operation; it must not reinterpret a
previous failed Check as successful.

| Requirement | Owner | Deterministic evidence | Operator documentation |
|---|---|---|---|
| Safe sync-branch merge classification without provider text | Shared GitHub error policy and deployment Git adapter | Deployment adapter status, retryability and no-mutation matrix | Deployment orchestration, sync-branch recovery |
| Honest blocked-admission retained state in both locales | Application error message catalog and presentation policy | English and Spanish recovery renderings | Deployment orchestration, deploy-label readiness |
| Unchanged candidate and approval trust boundaries | Deployment use case and existing protected workflows | Existing orchestration, receipt, branch and Review gates | Candidate replacement and release process |

## Exact Reconciliation Head Proof (#1351; 2026-12-30)

**Observed source defect and scope.** The GitHub adapter compared a published
source SHA with a mutable sync-branch name, then read a branch ref and returned
that later SHA as already reconciled. The branch could move between those two
observations. The reconciliation use case likewise read the sync ref and its
source reachability concurrently; those answers could describe different
heads. Deterministic interleaving tests reproduced both unsafe combinations
before the correction. No live release failure is claimed, and the historical
failed Review of unpublished PR #1342 remains failed. This correction does not
publish, merge a protected PR, change a tag, or reinterpret a prior receipt.

**Contract and user flow.** The adapter MUST compare reachability from the
exact commit it read, not from a mutable branch name. If that commit already
contains the source, it MAY return that pinned SHA. Otherwise it MUST request
the normal source merge and return the provider's merge commit receipt only on
success. Before recording a sync-branch PR, the use case MUST require its head
to equal the observed sync head and MUST verify source ancestry from that exact
immutable head. A mismatch or missing ancestry MUST block reconciliation and
retain the verified publication and recorded operation. The existing Issue
dashboard and Job Summary are the recovery surfaces; no new routine comment
or notification is needed.

```mermaid
flowchart LR
  A[Read sync ref to commit SHA] --> B[Compare published source with that SHA]
  B -->|included| C[Return pinned commit]
  B -->|missing| D[Merge source into sync branch]
  C --> E[Read PR and current sync head]
  D --> E
  E --> F{PR head equals sync head and contains source?}
  F -->|yes| G[Record exact reviewed head]
  F -->|no| H[Block retryably; retain publication]
```

In text: only an immutable commit can prove ancestry. A valid PR is recorded
with the exact head that was checked. A changed PR or branch head blocks with
“head does not match the current sync-branch head”; a head missing the
published source blocks with “head does not contain the published source
commit.” Both are retryable because no PR SHA has been recorded: after repairing
the branch or PR, the operator resumes this operation and the full exact-head
proof runs again. A previously recorded PR whose head later drifts still uses
the existing nonretryable identity guard. The messages remain readable without
color or emoji.
An already merged PR still follows the existing recorded-head, merged-ancestry
and target-reachability proof before cleanup. Pending checks, manual merge,
cancel, retry and later resume retain their existing states and ownership.

**Architecture and boundaries.** `GithubDeploymentGitRepository` owns GitHub
ref and comparison calls. `ReconciliationHandler` owns the decision to record
or block a managed PR through the existing credential-bound `DeploymentGitPort`.
The repository returns a commit SHA; the use case never infers ancestry from a
branch-name comparison. No Variable, secret, permission, runner, workflow
trigger, configuration default, durable field or migration changes. Existing
back-merge modes and production-first ordering remain fixed. Provider errors
retain their prior safe classifications and private causes; the blocked public
messages contain no provider body or token. Rollback must not bless an
unverified sync PR as reviewed. GitHub's [Compare two commits REST
contract](https://docs.github.com/en/rest/commits/commits#compare-two-commits)
accepts commit SHAs; a read-only comparison of two known repository commits
confirmed the SHA form used by this adapter.

**Incremental test budget: five behavior cases.** One interleaving moves the
branch between comparison and ref read and must never return the unrelated
head; one already-contained source returns its pinned commit without a second
merge; one missing source uses the normal merge receipt; one mismatched PR and
sync head blocks before ancestry is queried; one matching PR head without
source ancestry blocks before PR persistence; both blocks assert retryability
and require a fresh exact-head proof on resume. Existing merge-status, retry,
published-state preservation, merged-PR ancestry and cleanup controls remain
mandatory. Changed branches require complete coverage, the full local hook,
specification and documentation validators, and exact-head CI, Codecov and
Review. There is no live deployment acceptance claim from synthetic tests.

**Acceptance and traceability.** Given a branch that moves after an earlier
comparison, the adapter compares the newly read immutable SHA and cannot
return it without a matching source proof. Given a PR at another head or a
head lacking the published source, the handler records neither `syncSha` nor
merge readiness and shows the distinct blocked recovery. Given a valid pinned
head, it records that head under the existing operation and GitHub still owns
required checks and merge protection. Adapter tests and deployment phase
handler tests prove these cases; `docs/issues/deployment-orchestration.mdx`
explains recovery. The catalog must record the updated release contract.

## 2026-12-30 amendment: merged direct reconciliation head proof (#1364)

**Observed gap and decision.** The unpublished 3.20.0 candidate
[#1361](https://github.com/vypdev/copilot/pull/1361) failed native Review with a
finding on direct reconciliation. A merged managed direct PR bypassed the
open-PR frozen-head check, while acceptance independently proved target
reachability of the merge commit and published source without proving which
final reviewed head the merge included. This amendment extends the existing
merged-sync ancestry rule to a merged direct PR: its final reviewed head MUST
descend from the immutable stored release SHA and MUST be an ancestor of the PR
merge commit before completing that target. The target must still contain the
merge commit and published source. An open moved-head PR remains blocked. No
new backmerge mode, Variable, permission or publication effect is introduced.

```mermaid
flowchart LR
  A[Managed direct PR is merged] --> B[Final head contains stored release SHA]
  B --> C[Merge commit contains final head]
  C --> D[Target contains merge and published source]
  D --> E[Complete reconciliation target]
  B & C & D -->|Missing or unreadable proof| F[Keep publication; block completion]
```

The diagram means that a positive target-branch reachability check cannot
replace a head-to-source or merge-to-head proof. The application use case owns
the acceptance order and blocked state; the existing semantic Git port asks
immutable-commit ancestry questions; the GitHub adapter owns provider calls.
The same acceptance boundary runs for a merged PR event and durable resume.
The Job Summary and issue dashboard name `Merged direct reconciliation PR`
when a proof is false, or a retryable final-head ancestry read failure when
the provider is unavailable. Neither result closes the launcher, cleans up
branches, reruns publication or includes a provider response body. The
operator inspects the merged PR, repairs provider access if needed, and resumes
the same operation. Rollback preserves the publication receipt and leaves an
unverified target pending; it never marks that target complete by inference.

**Incremental test budget: five distinct cases.** Two false-ancestry cases
separately remove source-to-head and head-to-merge proof; one positive direct
descendant proves both; one unavailable Git read remains retryable; and one
durable-resume case proves that a previously merged direct PR cannot bypass
the acceptance boundary. Existing sync-branch descendant, identity,
target-reachability, cleanup and duplicate-publication controls remain in
force. Run the focused deployment suites, full hook and coverage,
specification/docs validators, then exact-head remote CI and Review. Update
the release catalog, traceability ledger and deployment recovery guide.
Synthetic tests do not constitute a live release acceptance claim.

## 2027-01-02 amendment: discovered merged reconciliation PRs use final-head proof (#1420)

A publication continuation may discover an already merged managed reconciliation
PR before its number has been recorded in durable state. The planning route MUST
record the exact PR identity and apply the same final reviewed-head ancestry
and merge-inclusion proof as a merged PR event or durable resume. It MUST NOT
apply the open-PR exact-head comparison first: that would reject a legitimate
merged descendant before the stronger final-head proof runs. An open moved-head
PR remains blocked. A false or unavailable merged proof keeps the publication
receipt and target pending; no cleanup or second publication occurs.

The operator sees a specific merged-head diagnosis. An unavailable provider
read is retryable after access recovers; a false immutable ancestry or
merge-inclusion proof is nonretryable and requires maintainer inspection, not
automatic resumption of the same blocked state. This changes no
backmerge mode, branch protection, credential or publication effect. Two
incremental tests cover a discovered merged direct descendant with complete
proof and one missing stored-source ancestor; existing event, resume, sync
and provider-failure controls remain mandatory. Acceptance requires the
focused suite, full hook, specification/docs validators, final-SHA CI,
coverage and Review.

## 2027-01-02 amendment: discovered merged sync proof and no-content merge recovery (#1420, #1428, #1429)

The ninth candidate Review found two reconciliation gaps. A publication
continuation that discovers an already merged sync PR may have no durable
`syncSha` yet. The planner MUST verify that the current named sync branch
contains that PR's reviewed head, then persist that exact head with the managed
PR identity before running the existing final-head, published-source,
merge-inclusion and target-reachability proof. It MUST NOT substitute an
undefined head or treat a matching branch name alone as proof. Missing or
unreadable branch ancestry blocks completion while retaining publication.
After a merge, the branch may have advanced, so containment is required;
equality with the current branch head is reserved for an open PR.

A second writer may include the published source after the adapter compares
its earlier immutable sync head. GitHub may then answer the source merge with
HTTP 204 and no new commit SHA. On that exact response only, the adapter MUST
read the current sync ref, compare source ancestry against the resulting
immutable commit, reread the ref and return the commit only if the ref is
stable and ancestry is proven. Missing ancestry or a moving ref produces a
specific retryable conflict. A response without a commit SHA on any other
status remains a contract failure. No response body may enter public output.

The incremental budget is six controls: discovered merged sync success,
missing-head containment and unavailable branch read, plus HTTP 204 with
stable ancestry, without ancestry and with ref drift. Retain the existing direct/sync event,
resume, publication-once and provider-failure controls. Missing containment
of a discovered merged sync head is nonretryable; a failed provider read is
retryable. Neither authorizes cleanup or re-publication. Update the recovery
guide and traceability ledger; require the full hook, SDD/docs validation,
exact-head CI, Codecov and Bugbot Review before release. Earlier failed
candidate Reviews remain negative evidence.
