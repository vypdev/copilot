# Comment Automation and Authorization

- Status: Implemented
- Date: 2026-09-11
- Last updated: 2026-10-11
- Owners: Copilot maintainers
- Scope: parsing and routing issue/PR comments to read-only or mutation-capable use cases
- Related issues/PRs: Bugbot and branch synchronization SDDs
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none for the baseline

## 1. Executive summary

Comments expose two product paths: deterministic `/copilot` commands and
natural-language requests that mention the authenticated bot account. Public
metadata and read-only help remain broadly available; file or finding-state
mutations require repository ownership or explicit collaborator write authority;
organization membership remains a separate policy used only by member-restricted
automation. Ambiguous, unauthorized, or incomplete mutation requests fall
back to a read-only answer or explicit no-op, never an inferred broad edit.
Comments that contain neither an explicit command nor an exact mention are
discarded before project lookup, AI configuration, translation, or runtime
preparation, regardless of whether their author is a human or machine account.

```text
comment -> bounded parser -> explicit command OR mentioned intent
        -> authorization -> read-only answer/review OR guarded mutation
        -> verification/commit when applicable -> one published result
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Issue and PR comments mix untrusted prose, executable-looking text, bot mentions,
and requests with different side effects. Without a deterministic parser and
central authorization, a model classification error could expand privileges or
modify the wrong branch.

### 2.2 Current behavior

1. Commands are recognized only at the beginning, case-insensitively, with a
   2,000-character maximum; structured commands allow at most 20 arguments.
   Established prose/rule commands retain their argument-count exemption.
2. Invalid commands return `validation.invalid-input` with a closed safe
   cause and command-specific recovery; raw operands are never echoed.
3. Explicit read-only tasks use fixed command-specific instructions: explain
   inspects the supplied file/symbol/behavior or states an access limitation;
   diagnose separates evidence from hypotheses; clarify identifies missing
   information; estimate states effort/uncertainty; test-plan defines observable
   tests. The current comment owns the task; the issue description is background
   and MUST NOT replace it. Operands and issue content remain untrusted data.
   `help` and `status` are public metadata. Read-only plan/explain/diagnose/test
   and review commands invoke their assigned agent role.
4. `fix`, `implement`, `remember`, `dismiss`, `description`, and `sync-branch`
   apply command-specific authorization and availability checks.
5. Non-command prose needs an exact bot mention before any comment automation,
   including translation, can run. A bounded natural-language branch-sync
   phrase has a dedicated deterministic detector.
6. Unauthorized file-modifying intent routes to read-only Think or a visible no-op.
7. Successful workspace mutations pass preflight, path checks, verification,
   authenticated commit, and push before publication.
   Workspace status enumerates every untracked file inside a new directory.
   A directory cannot hide sensitive files or bypass the 100-file mutation limit.
   Diagnostics report repository-relative paths without reading file contents.
8. Unaddressed comments are successful no-ops before project/provider reads, so
   documentation, coverage, and other machine-authored reports cannot activate agents.
9. `fix` and `implement` require a PR review-comment event with its
   authoritative branch, or an explicitly branch-scoped execution. An
   `issue_comment` never scans open PRs or selects a first matching branch.
   The deterministic `remember` route verifies the exact current same-repository
   PR or native issue branch link before checkout, under the companion Bugbot
   SDD's canonical-write-target contract.
10. Issue and PR comment routes project one frozen, credential-free
    `CommentAutomationContext`; shared workflows receive only capability facts
    and repository-bound semantic ports.
11. A general PR-conversation comment is transported as `issue_comment`, but
    the trusted `issue.pull_request` marker and `issue.number` classify its
    target as that exact PR. It remains on the comment coordinator, skips
    issue-only setup, uses PR labels/locale/specialists, and supplies the PR
    number to read-only review commands without scanning for a candidate PR.
    Because this event omits head owner/ref/SHA, the review verifies that exact
    open PR and base repository through the provider, then uses its returned head
    identity under the ordinary pre- and post-publication freshness checks.

### 2.3 Evidence and contract classification

- Observed behavior: command domain, comment automation workflows/policies,
  actor authorization repository, comment use cases, and comment docs.
- Intentional contract: explicit commands first, exact mention boundary,
  capability-specific roles, mutation authorization, and safe fallback.
- Known debt and limitations: natural-language intent and addressed-comment
  translation depend on a configured agent and can be unavailable; arbitrary-language copy depends on a validated catalog with atomic fallback; live comment UX evidence is not stored.
- Unknown rationale: the historic command vocabulary is accepted as current
  product language, not evidence that every original name is optimal.
- Proposed improvements: command aliases or richer approval workflows require a
  separate compatibility/product decision.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Surface |
|---|---|---|---|
| Participant | ask/read status | issue or PR comment | result comment |
| Authorized maintainer | mutate files/state | explicit/mentioned request | branch, commit, finding |
| Bot account | identity and publication | PAT-authenticated run | comments/checks |
| Agent runtime | classify or act within role | semantic port | structured result |

“Read-only” means no repository file or finding-state mutation. “Authorized” is
calculated from current GitHub organization/repository facts, not self-asserted
comment text. “Mentioned” uses username boundaries, so a prefix collision is not
a mention.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Every accepted comment MUST resolve to a bounded, explainable route.
2. File/finding mutations MUST require fresh provider authorization.
3. Invalid or unauthorized commands MUST expose a useful safe result.
4. Unaddressed comments MUST NOT activate project, AI, runtime, or publication work.

### 4.2 Non-goals

1. Comments do not grant arbitrary shell access.
2. Natural language does not extend the command/configuration vocabulary.
3. This SDD does not define finding identity or branch merge mechanics.

### 4.3 Fixed product/safety invariants

1. Missing mutation arguments never imply “all”.
2. Prompt classification cannot override actor authorization.
3. Unmentioned prose cannot trigger general file mutation.
4. Agent output cannot commit or push directly; trusted runner code owns it.
5. Issue-only and general PR-conversation comments cannot infer a write target.
6. Comment author account type is not an authorization signal; explicit addressing
   is the machine-neutral admission boundary.
7. Repository-owner shortcuts require the provider owner type to be exactly
   `User`. Unknown, missing, or unsupported owner types cannot inherit either a
   username-match or organization-membership shortcut and MUST prove repository
   collaborator permission.

Explicit `fix` arguments are literal finding IDs or `all`. JSON double-quoted
IDs containing spaces are parsed losslessly and bypass language adaptation;
only existing unresolved IDs can reach autofix. The Bugbot SDD owns 15 new parser
and selection cases; the localization SDD owns two no-adaptation routing
cases. Neither allocation is double-counted in this capability's baseline budget.

## 5. Current versus proposed product journey

| Stage | Unsafe/unclear alternative | As-built contract | Effect |
|---|---|---|---|
| Admission | every comment activates AI | command or exact mention required | no passive machine loops |
| Intent | model parses addressed prose | command parser first | auditability |
| Mention | substring match | exact username boundary | no accidental trigger |
| Authority | prompt assertion | purpose-specific GitHub membership or repository-write permission | least privilege |
| Mutation | agent controls git | guarded runner commit/push | constrained blast radius |
| Failure | silence | result/no-op with reason | clear next action |

This is a greenfield contract change. Passive translation of unaddressed comments
is removed outright; there is no compatibility flag or legacy route.

## 6. Functional behavior and state model

### 6.1 Happy path

1. Discard the event unless it starts with the command prefix or contains an exact mention.
2. Parse a valid command or detect an exact mention.
3. Resolve only the agent roles reachable by that route.
4. Check authorization for state/file mutations.
5. Execute read-only or guarded mutation use case.
6. Publish one bounded result and relevant lifecycle state.

### 6.2 Alternative paths

- `/copilot help` and `/copilot status` do not require mutation authority.
- `/copilot analyze|review|findings|recheck` use read-only Bugbot.
- On a general PR-conversation comment, those review commands load the exact PR
  named by GitHub's payload and review its canonical diff; they never reinterpret
  the PR number as an issue-only target.
- `/copilot sync-branch --dry-run` prepares and aborts without push or agent.
- A plain comment without a bot mention receives no language, intent, project,
  runtime, or publication handling.
- An issue or general PR-conversation comment may ask for an answer or read-only
  review, but `fix`/`implement` requires the intended PR review thread or an
  explicitly branch-scoped execution.

### 6.3 State model

| State | Meaning | Next | Recovery |
|---|---|---|---|
| ignored | no actionable command/mention | terminal | mention bot/use command |
| invalid | parser rejected command | terminal | use shown syntax |
| classified | bounded route known | authorizing/executing | none |
| unauthorized | mutation denied | think/no-op | ask authorized maintainer |
| executing-read-only | analysis/help/status | complete/failed | retry |
| executing-mutation | guarded workspace action | verifying/aborted | inspect reason |
| verifying | commands and workspace checked | committed/aborted | fix tests |
| complete | result published | terminal | none |

Duplicate comment deliveries MUST converge through provider markers and
mutation preflight; already pushed commits are not repeated blindly.

## 7. User-facing configuration

| Input | Default | Bounds | Persistence |
|---|---|---|---|
| `ai-members-only` | `false` | boolean | repository/workflow |
| bot username | PAT identity | authenticated GitHub login | resolved per run |
| `bugbot-fix-verify-commands` | empty | bounded command list/policy | repository/workflow |
| `ai-ignore-files` | empty | comma-delimited patterns | per run |
| role provider/model/effort/command | common agent tuple | validated role tuple | Variables/inputs |

The command prefix, supported command names, 2,000-character/20-argument bounds,
required arguments, command-or-mention admission boundary, authorization rules,
mention boundary, and git ownership are
not configurable. New commands require compatibility docs and parser tests.

## 8. Clean Architecture design

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain | command grammar and branch-sync phrase/options | GitHub/agent SDK |
| Policies | route choice and authorization-independent decisions | I/O |
| Application | command/natural-language workflows and completion | provider DTOs |
| Ports | separate member-only and file-modification actor authorization, agent capabilities, git, finding state | concrete clients |
| Adapters | GitHub permission lookup and CLI invocation | route policy |
| Presentation | help/status/result text | mutations |

```mermaid
flowchart LR
  C[Untrusted comment] --> P[Command/mention admission]
  P -->|unaddressed| I[Successful inert exit]
  P --> A[Authorization use case]
  A --> R[Read-only route]
  A --> M[Guarded mutation route]
  R --> V[Result]
  M --> V
```

Application and architecture tests MUST prevent provider types from entering
parsers/use-case contracts and keep presentation separate from mutation policy.

The issue-comment and PR-review-comment coordinators are the only aggregate
boundaries. They project the addressed comment, translation request, Think
request and selected specialist, status snapshot, and Bugbot facts into one
deeply readonly `CommentAutomationContext`. Permissions, translation, Think,
title, publication, configuration, and project-link leaves consume smaller
records. Repository identity and credentials are captured in composition and
exposed through bound semantic ports; none of these records contains a token,
provider client, `Ai` instance, or configuration getter. Command-specific review
overrides create a new frozen context and cannot mutate the run-wide AI model.
There is no legacy aggregate overload or compatibility route.

For a PR, the read-only status path reads the exact canonical PR, its complete
bounded comment inventory (newest 200), and its head again after reading the
card. It accepts exactly one trusted bot-owned canonical status card with a
closed-shape seven-state count marker correlated by PR, head and digest. Only
complete review coverage and outcome can supply counts. Missing, duplicate,
foreign, malformed, oversized or stale evidence returns `workflow.stale` and
asks for `/copilot recheck`; it never substitutes cached counts or zero. The
three logical reads do not use an agent, workspace, diff, rules or mutation
port. Issue-only/API contexts without bound PR read ports retain the existing
snapshot route without claiming fresh verified PR counts. The marker is
read-only evidence and cannot authorize approval or mutation.

```mermaid
flowchart LR
  C[Status command] --> P[Exact canonical PR]
  P --> B[One trusted complete card]
  B --> H[Read head again]
  H --> V[Current seven-state counts]
  B --> E[Unavailable: recheck and retry]
  H --> E
```

Read-only status and description requests preserve durable lifecycle and
waiting labels unless the run produces an explicit lifecycle decision.

Target classification is independent from GitHub's event name: the
`issue_comment` transport continues to select the comment coordinator, while the
payload's PR marker selects PR setup and read-only PR capabilities. This avoids
both dual issue/PR setup and the previous false issue classification.

PR conversation setup queries the exact PR head through its bounded setup port to resolve a separate linked issue. The PR number is never used as its own linked issue. Status uses the restored linked working branch when the comment event omits a ref; an actual push ref remains authoritative. Selected PR command agents are prepared independently from issue-only admission. Live evidence: PR #459 on 2026-10-10.

## 9. UI/UX and content contract

```markdown
Pending: **Copilot is classifying this mentioned request.** No action is required.
Action required: **`/copilot fix` needs at least one finding ID.** Copy an ID from Bugbot status.
Blocked: **This account cannot modify repository files.** Ask an authorized maintainer; nothing changed.
Partial: **The requested edit was prepared, but verification failed.** No commit was pushed; inspect the command result.
Complete: **Request applied and pushed as `abc1234`.** A fresh review will verify the result.
Status: **1 open, 2 reopened, 3 verification required, 0 unknown, 4 resolved.**
Invalid status evidence: **Bugbot finding evidence is invalid.** Inspect the workflow result; no clean state was inferred.
```

Help MUST enumerate exact commands and side effects. Mutation responses state
branch, verification, commit/push, and whether independent review remains.
Notification budget is one generic result per addressed run plus feature-owned stable
status where applicable. Text accompanies icons; English fallback is required;
untrusted mentions, Markdown, markers, and URLs are sanitized.

## 10. Failure, recovery, and cleanup

| Failure | Impact | Retained facts | Retry | Action | Cleanup |
|---|---|---|---|---|---|
| invalid syntax | no route | comment | yes | correct command | none |
| denied actor | no mutation | authorization result | after access change | maintainer | none |
| no authoritative branch/context | mutation skipped | issue/PR state | yes | use intended PR review thread or branch-scoped execution | none |
| agent/verification | no commit | workspace aborted | yes | repair config/tests | abort changes |
| push race | no stale push | remote heads | yes | rerun latest | abort local operation |
| publication | work may be pushed | commit/result | yes | inspect run/commit | do not undo commit |
| missing or invalid current PR card | status cannot report safe counts | canonical PR/card/head reads | yes | `/copilot recheck`, then retry status | no cached or guessed counts |

## 11. Security, permissions, and privacy

Actor login comes from the event and authority from GitHub APIs. File and
finding-state mutations require repository ownership or
`push`/`maintain`/`admin` collaborator permission for both organization and
personal repositories. `ai-members-only` is evaluated independently: an
organization repository requires organization membership, while a personal
repository accepts its owner or a write-capable collaborator. Comment and
parent-thread text are bounded untrusted prompt context. Read-only agents cannot
write; mutation agents cannot own git credentials or trusted verification
execution. Only an exact provider owner type of `User` enables the owner-name
shortcut; only `Organization` enables organization membership. Unknown owner
types fail closed from both shortcuts and use the repository collaborator
permission check. Secrets and raw provider errors are redacted.

## 12. Observability and operational UX

Logs record parser route, authorization outcome, active roles, mutation phase,
verification count, and sanitized failure. Results identify explicit command
and review overrides. GitHub comments, commit SHA, finding/status links, Job
Summary, and lifecycle/activity labels are correlated. Unauthorized no-ops are
visible without being reported as workflow failures. Unaddressed comments emit
only a bounded internal log and exit successfully before result publication or
provider/runtime reads. `/copilot status` reports every non-clean Bugbot state;
malformed owned evidence is explicitly `invalid` and lifecycle remains blocked.

## 13. Compatibility, migration, rollout, and rollback

There are no installed users, so no legacy passive-comment behavior is retained.
Existing command names remain stable. New names MUST not reinterpret previously
ordinary comments as mutations without an explicit SDD change. Natural-language
classification may evolve only behind the same fixed admission and authorization boundaries.
Rollback of code edits uses normal Git history; Copilot never resets a remote
branch. Finding dismissal and learned rules require explicit follow-up commands.

## 14. Testing strategy and numeric budget

| Area | Minimum cases | Risks |
|---|---:|---|
| Parser/mention/route policy | 26 | limits, vocabulary, precedence, collisions, PR-conversation classification |
| Workflow/idempotency/races | 18 | fallback, duplicate, branch/push race |
| Authorization/adapters | 20 | purpose-separated org membership and repository-write permissions, exact personal ownership, unknown-owner fallback for file and member-only routes, collaboration, API errors |
| Workflow/config contracts | 8 | events, permissions, active roles, inert passive comments |
| UX/localization/sanitization | 19 | help/errors/links/mentions/Markdown, target locale, complete finding-state status, invalid-evidence recovery, internally consistent mutation-authority copy across all Bugbot pages |
| Integration/security/migration | 16 | comment→commit/review, exact PR diff, prompt injection |
| PR conversation context/runtime | 9 | Four live-head resolution cases including unavailable authority, two status branch cases, three specialist preparation cases |
| PR status identity | 2 | Linked issue differs from PR; unlinked PR never invents an issue |
| Conversation branch authority | 15 | Branchless implementation/fix intents stay read-only; ambiguous mutation rejected before spawn; twelve linked-issue/canonical-PR implementation, denied/foreign evidence, intent disagreement and exact prompt-target cases |
| Current command focus | 9 | Five trusted command tasks, three absent/unsupported task keys and one unrelated-issue-context integration case |
| Canonical PR status counts | 24 | Ten strict marker cases and fourteen exact-target, trusted-card, bounded-coverage, freshness and snapshot-route cases |
| Implementation receipt and truthful outcome | 27 | Nine orchestration cases and eighteen authority/localization/rendering cases; no success inferred from agent prose or an incomplete commit result |
| Semantic agent failure preservation | 3 | Timeout, cancellation and agent failure retain their exact code and correlation through the comment route |
| Untracked-directory mutation boundary | 2 | Real Git reveals nested runtime/sensitive paths and rejects 101 files in one new directory before commit |
| Bounded prose requests | 10 | Eight established prose/rule commands accept more than twenty words; implement and remember still reject oversized character input |
| Actionable rejected commands (#701) | 12 | Four parser boundaries, five distinct cause/recovery/privacy paths, three effect-free route/replay/corrected-retry cases; additional locale matrix below |
| Early comment-route validation (#1290) | 2 | Issue and PR review-comment entry points preserve the closed parser diagnostic before special history/doctor routing; no effects or raw input in replies |
| **Total** | **222** | no double counting |

The 31 canonical remember/quoted-dismiss cases belong to the companion Bugbot SDD budget and are not counted again here.

Global coverage remains mandatory; command and route policies SHOULD have 100%
branch coverage. Use fake authorization/agents/git; no live models or waits.
Manual evidence covers issue/PR/review-thread rendering, narrow screens, and
English/non-English requests.

## 15. Documentation and discoverability

| Audience | Artifact | Required content |
|---|---|---|
| User | comment commands | syntax, side effects, examples |
| Maintainer | Bugbot permissions/do request | authority and mutation journey |
| Operator | failure scenarios | no-op, verification, push recovery |
| Contributor | this SDD/architecture | route and trust boundaries |

## 16. Acceptance scenarios

1. A valid public help/status command returns metadata without mutation authority.
2. Unknown, oversized, or argument-less mutation commands fail validation.
3. `@vypbot-extra` does not mention `@vypbot`.
4. An unauthorized fix/implement/dismiss cannot mutate files or finding state.
5. An authorized explicit mutation runs verification before trusted commit/push.
6. A review request remains read-only.
7. A verification or remote-head failure aborts without push and reports recovery.
8. A duplicated delivery does not silently duplicate the mutation.
9. Untrusted comment text cannot inject shell, marker, mention, or secret output.
10. An issue-only or general PR-conversation `fix`/`implement` request performs no
    workspace operation and never scans open PRs for a branch.
11. An unaddressed human or machine comment exits before project lookup, AI
    configuration, runtime provisioning, translation, or publication.
12. `/copilot recheck` in a general PR conversation routes through the comment
    coordinator but projects the exact PR number, PR locale, reviewer role, and
    canonical PR diff; issue-only setup is not invoked.
13. `/copilot status` renders open, reopened, verification-required, unknown,
    and resolved counts from one trusted complete current-head card. Missing,
    malformed, partial, duplicate, foreign or superseded evidence returns
    `workflow.stale` with `/copilot recheck` recovery and never a clean count.
    A changed head during the bounded read is rejected before publication.
14. An organization member without repository write permission cannot run a
    file- or finding-state mutation, while an organization repository
    collaborator with `push`, `maintain`, or `admin` can.
15. `ai-members-only` still rejects a non-member even when that actor has a
    comment route, and its membership check is never substituted by the
    file-modification permission check.
16. An actor whose login matches the repository owner receives an ownership
    shortcut only when GitHub reports the owner type exactly as `User`; for an
    unknown, missing, or unsupported type, both file modification and
    member-only automation require `push`, `maintain`, or `admin` repository
    collaborator permission and never use an organization-membership lookup.
17. Every section of the do-user-request documentation states the same mutation
    authority: the personal repository owner or a repository collaborator with
    `push`, `maintain`, or `admin`; organization membership alone is never
    presented as sufficient, and semantic documentation validation enforces it.
18. The Autofix, Permissions, and Examples pages use the same repository-write
    rule for organization and personal repositories; membership alone never
    grants mutation authority in examples or comparison tables.

19. Given an explicit explanation of `src/domain/copilot_command.ts` on an
    issue about SDDs, the agent receives the file explanation as its fixed task
    and the issue as untrusted background. A live response explains that file or
    truthfully states that it could not inspect it; it never answers the older
    issue question instead. No configuration can remove this focus/trust boundary.

## 17. Requirements traceability

| Requirement | Owner | Evidence | Documentation |
|---|---|---|---|
| bounded grammar | command domain | command tests | comment commands |
| current command focus | fixed Think task + answer workflow | eight task-key cases and unrelated issue-context integration | comment commands |
| safe routing/admission | request/route/workflow policies | entrypoint and use-case tests | comment commands |
| authorization | authorization port/adapter | organization, user, unknown-owner, and collaborator repository tests | permissions |
| consistent authorization guidance | documentation contract | required authority sentences across all Bugbot pages and retired contradictory-copy checks | autofix/permissions/examples/do request |
| guarded mutation | workspace/git workflows | mutation tests | autofix/do request |
| safe output | result policies | publication tests | failure scenarios |
| truthful status evidence | canonical finding-state projection + status renderer | complete/non-clean and malformed status tests | comment commands, Bugbot observability |
| narrow comment context | issue/PR route projectors and bound ports | P2-D eight-case projection ledger plus route parity suites | architecture and dependency rules |

## 18. Maintenance sequence

1. Change grammar/route policy and exhaustive tests.
2. Change semantic use-case contracts and authorization cases.
3. Change adapters/workflows and security tests.
4. Change help/status/results, docs, examples, and catalog.
5. Run all automated gates and human GitHub UX review.

## 19. Definition of Done

- [ ] Commands, mentions, authorization, fallback, replay, and races are covered.
- [x] The 154-case budget, coverage, and architecture checks pass.
- [ ] No model output or comment can expand authorization or git authority.
- [ ] All five UI states and help content are reviewed and accessible.
- [ ] Workflows, documentation, and catalog agree.
- [ ] Human issue/PR/review-comment evidence is captured.

## 20. References and decisions

- Primary sources: catalogued command/comment code, tests, workflows, and docs.
- Related SDDs: Bugbot analysis; branch synchronization; agent runtime.
- Decision: deterministic commands precede agent intent; authorization is fixed.
- Rejected: model-only command parsing and silent unauthorized mutation.
- Follow-up: localized deterministic command errors are outside this baseline.

Live status recovery for #459 uses the setup-resolved issue #453 rather than the PR number carried in an issue-comment payload. The target line names PR and linked issue separately; absent linkage does not fabricate an issue.

Branchless help conversations remain on the read-only answer route regardless of classified mutation intent. A file-changing use case requires an authoritative branch before agent or Git execution. No changed paths after an admitted agent maps to agent.failed, preserving the distinction from a pre-spawn policy rejection.


### Live implementation branch recovery (2026-10-11)

Dogfooding issue #454 proved that an admitted, linked feature branch could reach
the explicit implementation route while the issue-comment commit branch was
empty. The implementation route MUST resolve the same authoritative conversation
target used by persisted learned-rule commands: the exact issue-linked branch
with a valid live SHA, or the exact current same-repository PR. A conflicting
intent branch, missing/denied read, foreign PR or malformed evidence blocks the
agent and commit. The selected branch MUST reach both implementation and commit,
and be named in the agent prompt. A branchless conversation retains its existing
read-only route. No configuration or authority grant changes.

Acceptance: an authorized implement request on a verified linked issue runs on
that exact ref despite an empty event commit branch; negative evidence invokes
neither the agent nor commit. The twelve new cases belong only to this capability.

### Live implementation outcome receipt (2026-10-11)

Issue #454 pushed `a396c0fc9baf837b548522b3cbcb2ef4e826ec6d` without a
conversation reply. The implementation included only part of its SDD. A green
workflow or push MUST NOT imply that the feature meets its acceptance criteria.

```mermaid
flowchart LR
  Request[Authorized implement request] --> Branch[Exact verified conversation ref]
  Branch --> Agent[Agent changes and configured verification]
  Agent --> Commit[Trusted commit and push]
  Commit --> Receipt[Closed typed outcome]
  Receipt --> Reply[One correlated localized reply]
  Receipt --> Working[Issue working; clear obsolete failure waiting state]
```

Only `CommentAutomation.ImplementationReply` with a successful, executed result
and a bounded `implementation-result` projection is eligible. Outcomes are
`changes-pushed` and `no-changes`; the branch is the verified target. No commit
SHA, verification count, acceptance claim or agent prose is manufactured. Empty,
skipped or failed agent work and absent, failed or foreign commit results produce
no success receipt. Errors in any agent result prevent the commit even if the
last result is successful. Existing correlated reply replay protection applies.

Representative English reply: “The requested changes were committed and pushed
to `feature/454-…`. Review the diff and acceptance criteria before considering
the feature complete.” Spanish has the same meaning. A no-change receipt states
that no commit or push was needed. Existing Markdown/mention neutralization
applies; the normal receipt remains below 800 characters. No configuration,
permission, runtime, provider or branch-management boundary changes.

Acceptance: successful push and no-change completion each publish one truthful
localized reply; a failed or skipped operation never publishes a success claim.
For issues, this typed evidence recovers `state:working` and removes obsolete
waiting labels while retaining unrelated labels. PR review state retains its
existing evidence rules. Documentation work covers the command page; the nine
lifecycle cases belong solely to the managed issue lifecycle budget.

The live #461 implementation exceeded the bounded 15-minute agent execution
time but its reply reported `workflow.failed`. Comment exception handling MUST
preserve a semantic application error's identity, retryability, recovery and
correlation. Plain unknown exceptions still map to the safe workflow fallback.
Three route cases cover timeout, cancellation and agent failure; the runtime SDD
owns the separate CLI-to-semantic mapping cases. A timeout publishes no success
receipt and does not reach commit/push. The existing bounded runtime stays fixed.

### Live prose request parsing (2026-10-11)

Dogfooding implementation requests in issues #462 and #463 were rejected by
the shared twenty-argument cap despite having only 770 and 883 UTF-8 bytes.
Natural-language arguments for the established adaptable-prose commands and
remember MUST remain bounded by the existing 2,000-character command limit;
they MUST NOT be rejected merely for containing more than twenty words.
Structured commands retain the twenty-argument limit, including fix/dismiss
finding identifiers. Parsing this prose does not grant mutation authority or
change branch, sandbox, verification or publication rules.


### Actionable command rejection — #701 (2026-10-26)

**Evidence and decision.** PR #699 comment `6400237990` hid the parser's
specific cause behind generic input advice. The originating recheck exceeded
20 operands while remaining under 2,000 characters; a bare recheck succeeded.
The intentional contract retains the complete grammar, admission, locale
adaptation, authorizations and limits. This fix changes safe diagnosis and
recovery only; it does not execute an invalid command or broaden accepted input.

**Contract.** Domain parsing MUST return one closed diagnostic: command length,
missing name, unknown name, argument count, unexpected arguments, missing
arguments, finding quoting, review option format, review effort, review boolean,
unknown review option, unknown synchronization option, or missing synchronization
parent (13 total). A diagnostic contains only its reason and an admitted command
name. Global length/name failures use the fixed help command. Reason/command
pairs MUST be validated against the closed vocabulary; missing/extra variables,
unknown commands and inconsistent pairs fail closed. Neither parser reasons nor
serialized validation errors may interpolate the rejected command, option name,
value, finding ID or explanatory prose.

```mermaid
flowchart LR
  C[Addressed comment] --> P[Pure command parser]
  P -->|invalid| E[Validated semantic recovery]
  P -->|valid| O[Existing authorization and option parser]
  O -->|invalid options| E
  O -->|valid| X[Existing command route]
  E --> L[Resolved locale and protected example]
  L --> R[Existing correlated reply]
```

Text equivalent: an addressed comment is parsed; a syntax failure becomes a
validated recovery descriptor. Valid command names retain existing authorization
and option parsing. Invalid options use the same recovery boundary; valid
requests continue through their existing route. Presentation resolves prose in
the repository locale and inserts trusted syntax/destinations afterward, then
uses the existing source-comment reply identity. Domain policy imports no
application, provider, localization or Markdown code. The application error
factory and presenter cannot start a review, model, file mutation or sync.
Existing architecture dependency/AST suites enforce those boundaries.

**UX and lifecycle.** A rejection is terminal for that input: no command action
ran. It names the cause, shows one concrete recovery example and command-help
link, retains `validation.invalid-input`, nonretryable status and the existing
correlation reference. Pending, canceled or partially successful command states
are not introduced: these belong to admitted operations and remain unchanged.
A corrected new comment is a new request; replay of an unchanged source reuses
its semantic reply. An oversized command after existing prose translation also
uses this descriptor without claiming the language adapter never ran.

Representative reply for the incident:

> **Impact:** The command exceeds the limit of 20 arguments.
>
> **Action:** Remove extra arguments and send explanations in a separate comment.
> Finding IDs in valid double quotes count as one argument. Example: `/copilot recheck`.
> [Command help](https://docs.page/vypdev/copilot/issues/comment-commands).
>
> **Retained state:** No command action ran. Existing files, branches and reviews were preserved.

Missing finding IDs show a replacement placeholder; malformed quoting shows a
quoted example ID that must be replaced. Review examples use supported key=value
controls; sync examples preview the configured parent with `--dry-run`, avoiding
an invented branch. The complete 21-command argument audit is maintained in
`docs/issues/comment-commands.mdx`. The help surface states the bounds and
review/prose distinction. Legacy tolerated/ignored operands on help/description
are documented; they are not silently rejected by this fix.

**Configuration, safety and operations.** There is no new flag, migration,
persistence schema, provider permission, network operation, automatic retry or
counter. Limits, command vocabulary, review options, member-only admission and
mutation authorization are intentionally non-configurable here. Existing
event/correlation and semantic error records are sufficient for diagnosis; raw
input is not added to logs. Deployment/rollback follows the normal Action bundle
update; rollback restores generic diagnosis, without data migration. The helper
retains generic behavior for callers lacking command-specific evidence.

**Acceptance and risk budget.** Twelve distinct minimum regressions are added
to section 14: (1–4) exact 2,000/2,001-character boundary, 20/21 structured
operands, prose exemption, and lossless quoted IDs; (5–9) safe cause/recovery for
missing/unknown input, no-operand/required-operand contracts, malformed finding
quoting, review options and synchronization options including absent parent;
(10–12) rejection before effects, corrected bare recheck, and one-reply replay.
The implemented matrices additionally audit all 21 commands, every closed
recovery, forged variables and member authorization. Locale acceptance covers
reviewed en-US/es-ES, base aliases en-AU/es-MX, representative dynamic fr-FR,
de-DE, ar-SA and ja-JP, cached resolution and atomic fallback. Arbitrary BCP 47
support does not imply a human review of every possible translation.

Traceability: parser invariants -> `copilot_command_validation.test.ts`;
safe/localized copy and exact variables ->
`comment_command_validation_presentation.test.ts` and shared error presentation
suites; route/privacy/replay/retry -> `command_validation_diagnostics.test.ts`;
defensive post-interpretation reparse -> `command_validation_diagnostics.test.ts`;
production language-adapter rejection remains covered by
`comment_automation_use_case.test.ts`. Documentation
and the error reference MUST agree with these assertions. Completion requires
full Jest/extension coverage and architecture checks, type/lint, generated
bundles, specification/catalog/documentation validation, Graphify refresh,
complete remote review and 100% modified coverable lines in Codecov against the
exact current base. Existing protected-path approval remains independent.

### Early comment-route diagnostic preservation — #1290 (2026-12-22)

Issue and PR review-comment entry points parse commands before their special
history route. They MUST pass the parser's closed validation descriptor into
the shared invalid-command result. Otherwise a rejected command loses its
specific cause and the Job Summary and reply show generic input advice even
though downstream comment automation has actionable diagnostics. The two
additional cases in section 14 exercise the actual entry points, one per event,
and assert localized recovery, no raw operand in the result, and no language,
model or authorization effects. The grammar, limits, authorization, error code,
reply correlation and publication mechanism remain unchanged. No configuration,
provider call, migration or new permission is required.

The first branch commit `524da657eb1fadefed275e56c507a6c90d3afbb6` passed
the full hook, but a focused coverage audit found that its one-operand route
fixtures reached only downstream option validation: both early-return
statements remained unexecuted. That negative test result is retained. The
replacement fixtures use 21 structured operands, assert the specific bounded
argument-count recovery in both locales, and now execute each early return.
They are still the same two distinct route controls in section 14.
