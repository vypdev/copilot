# Setup, Configuration, Credentials, and Doctor

- Status: Implemented — automated architecture, UX, documentation, and coverage gates complete; controlled live GitHub permission-path evidence remains external
- Date: 2026-09-11
- Last updated: 2026-10-24
- Catalog capability ID: `setup-and-doctor`
- Last verified: 2026-10-09 (PR #452 per-role override and native Metadata-response regressions; prior shared-session, resource-progress and repository-only Apply fixture evidence remains applicable; live GitHub path remains external)
- Owners: Copilot maintainers
- Scope: interactive/non-interactive installation planning, file and resource provisioning, credential validation, and metadata-only diagnosis
- Related issues/PRs: merge-queue readiness SDD; architecture quality and
  scalability hardening SDD
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none for the baseline

The [PAT capability SDD](./setup-pat-permission-guidance-and-verification.md)
is authoritative for the audited operator/runtime credential contract. Identity
and reads precede temporary create/read/delete checks during initial PAT
verification, including conditional writes. Preview/dry-run remains read-only,
including recovery; persistent installation requires approval and
require confirmed cleanup. Scope-sensitive inventory failures block before that
approval. Guided bot identity is bound before its capability transactions, and
the selected Project role is checked in addition to the disposable grant proof.
Runtime routes include Contents read where they inspect branches/commits without
writing. Local fixtures do not close live provider, accessibility or Windows ACL
gates; this revision includes no dogfooding.

## Configuration management entry (2026-10-08)

Web mode now starts with an inspectable configuration panel and supports focused,
independently approved runtime adjustments. The additive contract, state model,
96-case budget, architecture and evidence gates live in
[Configuration panel and focused adjustments](./setup-configuration-management.md).
This supersedes the web-only assumption that every launch immediately starts the
installation questionnaire. Terminal behavior and full-wizard guards remain.


## 1. Executive summary

`copilot setup` builds and previews a validated installation plan before writing
workflows, templates, Variables, Secrets, labels, issue types, projects, or the
initial tag. `copilot doctor` inspects the expected contract without changing
repository configuration, but its normal credential check may dispatch an
installed GitHub Action. `copilot doctor --read-only` skips that dispatch,
reports Secret values as unverified, and performs only read operations. The
setup PAT is separate from the workflow PAT and
provider credentials; secret values never enter config files or plan objects.

```text
repository + config -> inspect remote -> choose bounded options/storage
                    -> validate credentials/readiness -> preview -> confirm -> provision
repository + same config -> doctor -> pass/warn/fail/skipped report only
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Installing Copilot spans local files and remote GitHub resources with different
permissions and scopes. Partial or implicit setup can leave workflows present
but unusable, overwrite hand-maintained files, or expose credentials.

### 2.2 Current behavior

1. The CLI verifies it runs at a Git repository root and resolves owner/repo.
2. Defaults and optional YAML/JSON overrides form one typed configuration.
3. An immutable questionnaire collects choices, inspects remote
   repository/organization state, chooses Secret and Variable storage, validates
   cross-field rules, and shows a plan without giving terminal code product policy.
4. Credential collection validates the setup PAT, checks other effective existing
   credentials remotely where possible, and asks to keep/replace/skip for those
   credentials. The workflow PAT always requires a supplied, audited value.
5. Only confirmed plans provision selected files and GitHub resources; changed
   managed files require approval and backups.
6. Doctor compares the repository to the same expected configuration and emits
   stable, ordered `pass`, `warn`, `fail`, or dependency-blocked `skipped`
   checks without mutation. Local checks continue after setup-PAT failure. One
   resolved repository-locale catalog supplies every human heading, summary,
   state, and action in the report; the default and atomic fallback are English.

### 2.3 Evidence and contract classification

- Observed behavior: `src/domain/setup.ts`, setup use cases/policies, CLI setup
  and doctor commands, setup adapters, and `setup/` assets.
- Intentional contract: preview/confirmation, separate credentials, bounded
  configuration, preserve-existing storage, backups, and read-only doctor.
- Known limitations: GitHub cannot reveal Secret values or a complete inventory
  of fine-grained PAT grants; health and write permission evidence may be
  `unverifiable`; controlled live GitHub permission-path evidence remains an
  external rollout check.
- Unknown rationale: historic defaults predating the typed wizard are not
  assumed intentional unless represented by current policy and docs.
- Implemented hardening: questionnaire/terminal separation, named doctor checks,
  pure report policy, and narrow remote query/command adapters are specified in
  [`setup-doctor-architecture-hardening.md`](./setup-doctor-architecture-hardening.md),
  under the shared gates in
  [`architecture-quality-and-scalability-hardening.md`](./architecture-quality-and-scalability-hardening.md).
  Role-specific PAT guidance and safe permission evidence are specified in
  [`setup-pat-permission-guidance-and-verification.md`](./setup-pat-permission-guidance-and-verification.md).
  Assisted operator PAT creation is proposed in
  [`temporary-setup-operator-authorization.md`](./temporary-setup-operator-authorization.md),
  not an implemented setup path.
  Guided creation of the separate persistent bot PAT is proposed in
  [`guided-bot-pat-onboarding.md`](./guided-bot-pat-onboarding.md),
  without a local account manager.
  Transactional rollback across local and GitHub writes requires a separate design.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| Setup owner | install safely | `copilot setup` | prompts, plan, backups |
| Operator | diagnose drift | `copilot doctor` | pass/warn/fail/skipped report |
| Organization admin | share credentials/config | storage prompt | org resources/access |
| Workflow runner | use provisioned contract | generated workflows | Actions runs |

The setup PAT authorizes installation only. The workflow PAT is stored as a
Secret for runtime. Provider API keys and runner authentication satisfy agent
credential groups. “Effective” means the repository value or an accessible
organization value that GitHub Actions will expose.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. Setup MUST show a complete plan before mutations.
2. Setup and doctor MUST validate the same configuration contract.
3. Secret values MUST never be serialized to configuration, logs, or plans.

### 4.2 Non-goals

1. Setup does not create arbitrary workflow code or execute user scripts.
2. Doctor does not repair drift.
3. Credential health does not promise verification where providers expose no safe check.

### 4.3 Fixed product/safety invariants

1. Invalid setup PAT or invalid required credential blocks provisioning.
2. Changed managed files require explicit approval and backup.
3. `.env` is not a supported credential source.
4. Organization storage MUST be permission-checked and safely scoped.
5. Merge-queue mode fails closed unless workflow support is proven or attested.
6. Setup remains authoritative English while it creates the repository profile;
   subsequent doctor output uses the configured repository locale. Issue and
   pull-request overrides never select setup or doctor language.
7. Raw PAT, credential-health, rule, and workflow-provider messages never enter
   a setup plan or doctor report.

## 5. Current versus proposed product journey

| Stage | Earlier/manual risk | As-built contract | Effect |
|---|---|---|---|
| Selection | copy all assets | feature-driven file catalog | smaller installation |
| Credentials | one ambiguous token | setup/workflow/provider separation | least privilege |
| Remote state | overwrite assumptions | inspect + preserve/replace decision | controlled drift |
| Readiness | discovered during release | setup and doctor checks | earlier action |
| Diagnosis | mutation required | explicit metadata-only `doctor --read-only`; ordinary doctor may dispatch the installed health Action | safe inspection or separately authorized active check |

The architecture hardening preserves the product contract while making
cancellation, skipped diagnosis, ordering, and read-only authority explicit.

## 6. Functional behavior and state model

### 6.1 Happy path

1. Load defaults plus bounded overrides.
2. Inspect remote state and choose repository/organization storage.
3. Validate config, merge queue, setup PAT, workflow PAT, and required agent credentials.
4. Show selected files/resources/warnings and confirm. Verify GitHub identity and
   every required remote Secret/Variable inventory before copying local setup
   files; rejected or unavailable inventory leaves the workspace untouched.
5. Prepare the selected files, provision remote resources, and verify.

### 6.2 Alternative paths

- `--non-interactive` creates no terminal; it uses defaults, explicit config,
  flags, and credentials, and MUST fail on missing external inputs.
- `--yes` approves only the final plan and never supplies a missing decision.
- `--skip-variables` and `--skip-secrets` leave those remote resource classes untouched.
- Existing valid non-workflow credentials may be kept only when the effective storage policy
  preserves their current scope. Disabling `preserveExisting`, or selecting an
  explicit per-resource override that moves the Secret to another scope,
  converts `keep` into a replacement flow; setup MUST collect and validate the
  value before provisioning the selected target. An explicit override that
  names the already-effective scope does not require a redundant rewrite.
- Workflow `PAT` is an exception: setup always requires a supplied value and a
  complete permission audit before provisioning at its selected default/override
  scope. An existing target gets a replacement warning in the plan and prompt,
  even with preservation enabled. Organization warnings disclose shared impact
  and inspect namespace presence independently of repository access. Interactive
  repository shadows pause for manual deletion/recheck, an explicit PAT-only
  repository override or cancellation; unavailable inventory never clears a
  conflict. See the [57-case amendment](./guided-bot-pat-onboarding.md#existing-pat-replacement-and-scope-conflict-recovery--2026-10-07).
- Invalid required credentials must be replaced.
- Terminal credential-health validation MAY temporarily create and remove the
  selected-branch health workflow before final Apply. As soon as the create
  request is attempted, the journey MUST disclose a possible remote mutation;
  a subsequent failure or cancellation MUST report a partial outcome and
  direct the operator to inspect the selected branch, even if cleanup appeared
  successful, because the create/delete commits remain in history. A failed
  create request is conservatively classified as possible mutation when its
  remote outcome is uncertain. The browser path does not bootstrap a workflow
  before Apply. Initial PAT verification may already have completed and cleaned
  isolated temporary resources; persistent installation retains its approval boundary.
- A missing remote resource snapshot is never an empty inventory. Selected
  Secret/Variable management MUST stop before all remote resource, label,
  issue-type, and tag calls when inspection fails, its port is absent, or a
  selected inventory access state is unavailable. The questionnaire receives
  bounded unavailable facts before final scope-sensitive validation. Selected
  Secret/Variable names require repository inventory even when targeting
  organization scope, because a repository value of the same name wins at
  workflow runtime; a known shadow blocks that organization target before
  mutation. Unrelated organization access may remain unavailable for
  repository-only targets. The
  result names a bounded inspection recovery action and never exposes raw
  provider errors.
- Runner login may satisfy explicitly declared alternative credential groups.

### 6.3 State model

Questionnaire state order is exact and forward-only:

```text
capabilities -> agent-runtime -> agent-model-defaults -> agent-role-overrides
-> repository -> deployment -> bugbot -> projects -> provisioning -> storage
-> review -> confirmation -> completed
```

Any active state can transition to `cancelled`. Conditional states are skipped
by policy when irrelevant; there is no legacy state alias or back-navigation
mode. After questionnaire completion, credential validation and provisioning
remain separate application flows.

The pre-PAT intent review may start a **new questionnaire pass** over the
current in-memory draft. Each pass remains forward-only; this explicit review
loop is not an implicit reset or back-navigation inside a questionnaire. The
journey presentation reopens `Setup choices` only before PAT entry and returns
to `Setup PAT` when that pass finishes.

Cancellation before confirmation makes no setup Secret write; a Secret manually
deleted in GitHub during conflict recovery is not restored.
Cancellation before confirmation writes nothing through setup. Partial remote provisioning
retains successful facts and reports remaining work; retries MUST preserve valid
existing resources and avoid duplicate shadowing.

## 7. User-facing configuration

| Group | Recommended default | Bounded alternatives | Persistence/precedence |
|---|---|---|---|
| features | all except inactivity closure | named `SetupFeature` booleans | config file → prompts |
| branches | `master`, `develop`, standard prefixes | non-empty, no whitespace | repository Variables |
| assignment | 1 assignee, 1 reviewer | 0–10 / 0–15 | Variables |
| locales | repository `en-US`; issue/PR inherit | any valid canonical BCP-47 tag; reviewed `en`/`es`, dynamic otherwise | Variables; repository → issue/PR inheritance |
| agent roles | `codex` / `openai/gpt-6-luna` | `codex`, `opencode`, `cursor` + allowed model | Variables |
| Bugbot | low, smart in setup, non-blocking | bounded enums/1–100 comments | Variables |
| storage | repository, preserve existing except the PAT Secret | repository/org per resource; PAT is always supplied and audited | remote GitHub |
| initial version | automatic for enabled release/hotfix issues | not configurable; no question | remote version tags |
| provisioning | `auto` | `always`, `disabled` | Variable |

Repository values take precedence at runtime over organization values. Setup
therefore requires repository inventory for every selected Secret/Variable name
and rejects a same-name repository shadow before provisioning an organization
target; it never reports a shadowed organization value as effective. Storage
scope, visibility (`selected` recommended), and per-resource overrides are
validated. Branch names, counts, enum values, model identifiers, rule length,
deployment combinations, and storage combinations reject invalid input. Safety
rules, secret serialization, backups, and confirmation are not configurable.

Explicit CLI flags override only the corresponding config-file fields.
`--agent` changes the provider for each role while preserving its configured
model provider, model, effort, and executable; defaults fill only absent fields.

The initial-version decision is derived from the effective issue workflow profile,
including the Issues switch. Neither frontend asks about it and `createInitialTag`
is not an accepted config-file override. During Apply, a complete GitHub tag
inventory is queried with the setup PAT; setup does not fetch or rewrite local
`v1`, `v2` or `v3` moving references. Only exact `x.y.z`/`vx.y.z` version tags
participate, with numeric version ordering across pages. Existing versions skip
creation. A completed inventory without a version creates `v1.0.0` on the default
branch only for release/hotfix issue workflows. Failed, malformed or truncated
reads never authorize creation; the adapter caps inspection at 100 pages of
100 tags. The existing immutable-tag create/verify boundary remains authoritative
for a concurrent creation, and does not replace an existing tag.

Example plan content: `Initial tag: v1.0.0 when no version tag exists` or
`Initial tag: not needed by selected issue workflows`. No extra prompt precedes
this decision.

## 8. Clean Architecture design

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain | setup plan/check/value types | prompts/Octokit/fs |
| Policies | defaults, immutable clone/questionnaire, validation, storage, plans, typed message catalogs, doctor report | terminal I/O or language/provider selection |
| Use cases | drive one frontend-neutral setup session (repository through result), questionnaire, credential decisions, provision, doctor probes, resolve one complete doctor catalog | provider DTOs, terminal/browser objects, feature-local language branches |
| Ports | raw terminal, render/present/confirm, workspace, narrow remote queries/commands, health | provider implementation |
| Adapters | terminal mechanics, presenters, filesystem, narrow Octokit reads/writes, health query/bootstrap | product defaults/question order |
| CLI composition | command flags, concrete wiring, exit-code adaptation and terminal cleanup | duplicated validation, stage ordering, mutation classification |

```mermaid
flowchart LR
  C[CLI/config] --> W[Setup/Doctor use cases]
  W --> P[Pure plan and validation]
  W --> S[Semantic ports]
  A[Prompt/filesystem/GitHub adapters] --> S
```

Config objects contain names and policies, never secret values. The workspace
adapter owns backups and writes; GitHub adapters own remote error mapping.
Architecture tests and workflow/catalog validators enforce dependencies and
asset parity.

Repository installation is independent of issue workflow admission. CLI Apply
passes repository identity, approved setup configuration and validated credentials
to the shared action adapter without a fabricated issue or `single-action-issue`.
The application issue-resolution policy treats `initial_setup` as repository
work before reading configured issue numbers or event metadata. Even legacy
callers supplying issue `1`, an issue event, a PR branch or a push branch cannot
make installation load issue labels, descriptions, configuration or version
metadata, including the unlinked-PR configuration fallback. The previous
setup-only tolerance for failed issue-label reads is removed, since installation
does not read issue labels. Authentication and all setup validation/provisioning ports still run;
issue-bound actions retain their admission checks. `InitialSetupUseCase` receives
its existing narrow repository setup context, rather than an issue-shaped input.
An omitted Codex API key remains valid when runner authentication is the selected
alternative; installation does not invoke Codex to validate an unrelated issue.

The Actions resource facade delegates inventory reads to
`GithubActionsResourceInspector` and scope-preserving mutations to
`GithubActionsResourceCommands`, sharing only collection decoding. Provider
protocols must match the installed Octokit: Secrets belong to `rest.actions`,
effective organization inventory accepts `owner`/`repo`, and organization
Variables use distinct create/update methods. Missing methods or malformed
collections cannot masquerade as empty inventory. The SDK integration test
uses an intercepted fixture transport, exercises organization inventory and
Secret/Variable provisioning, and makes no live provider request.
For effective `selected` visibility, provisioning requires repository identity.
Secrets also require the selected-repository grant endpoint before writing.
New Variables include that repository in their creation request. Existing
Variables preserve visibility and reuse confirmed access from the paginated
inherited organization inventory; unknown, unavailable or malformed inventory
does not prove access. Without that evidence, the grant endpoint is required
before writing and access is granted separately. Missing prerequisites produce
a resource error without mutation. A rejected required grant cannot increment
the success count; private/all visibility does not require that endpoint.


The shared coordinator is the authority for stage order, cancellation before
mutation, single-flight Apply, and the conservative partial outcome once a
write may have started. Terminal and browser ports use the existing
questionnaire, PAT, plan, credential, and provider use cases; neither adapter
may substitute its own setup policy. An in-memory resource receipt records
`not-started`, `in-progress`, `completed`, `skipped`, or
`needs-inspection`; a crash or unknown remote response is not rollback
evidence. The browser exposes only a redacted projection. See the acceptance
ledger in [local web setup assistant](./local-web-setup-assistant.md#14-testing-strategy-and-numeric-budget).

The setup composition binds remote version-tag inspection to the same explicit
repository and operator credential as the other installation ports. The Git CLI
adapter remains unchanged for runtime branch/version operations. A Variable
named `PAT` follows normal preservation rules; only the workflow PAT Secret
requires reentry and audit. Existing organization Variable updates send name and
value, retaining visibility; selected repository access is granted separately
only when inherited inventory does not already confirm it.
Variable write failures cross the semantic port as value-free name, scope,
phase and bounded reason (authorization, invalid input, conflict, rate limit or
unavailability). Apply correlates these facts with the partial receipt and logs
a named recovery message without provider response bodies or Variable values.
The result contract MUST identify any unclassified messages separately from
typed failures. Apply MUST retain those messages even in a mixed failure batch;
if that explicit list is absent, it MUST conservatively retain all error
messages rather than suppress evidence based on the presence of typed failures.
The October 7 logs did not retain HTTP evidence, so the exact live Variable
failure is still unconfirmed. This request shape follows the optional visibility
contract in [GitHub's organization Variable update API](https://docs.github.com/en/rest/actions/variables#update-an-organization-variable).

## 9. UI/UX and content contract

### Interactive journey presentation (2026-09-28 amendment)

Interactive `copilot setup` MUST show a bounded, text-first six-stage journey:
`Repository → Setup choices → Setup PAT → Plan → Bot PAT & credentials → Apply`.
The active stage is named in words, previously completed stages are marked
complete, and later stages remain pending. A stage number describes position,
not a percentage or a count of questions. Show the journey at meaningful
transitions, not after every answer. Never mark `Apply` complete until the
action reports success; failure after application begins is **Partial**, not
`No changes`. Before application begins, say `No changes have been applied`.
Cancellation or a blocked audit does not advance the journey. Dry-run ends
after plan review with an explicit `No changes` result; unattended input keeps
its existing non-interactive output rather than receiving interactive prompts.

```text
Copilot setup · owner/repo
Stage 2/6 · Setup choices
Complete: Repository
Now: Setup choices
Next: Setup PAT → Plan → Bot PAT & credentials → Apply
No changes have been applied.
```

Text equivalent: the named current phase follows repository detection; all
other phases are explicitly complete or pending, and no remote mutation has
started. In a narrow terminal, each status remains on its own wrapped line.
Icons and color may reinforce the state but MUST NOT be its only carrier.
The journey is a view of existing setup state, not a new questionnaire or
source of permission truth. The application boundary owns stage ordering and
transition validity; the terminal adapter owns width, wrapping, and ANSI.
Do not persist phase state or print credentials. Detailed permission tables
remain available on explicit request and for manual/unattended paths; the
interactive guided review defaults to an exact compact grant summary.

If the operator chooses to review intent again, the journey MUST visibly
reopen `Setup choices`, label the review pass, and mark `Setup PAT` pending
until the repeated questions finish. This is the only backwards journey
transition and is allowed only before PAT entry and before mutation. The
terminal MUST explain that existing answers remain as defaults, Enter keeps
them, the flow returns to PAT review afterward, and no setup changes have
been applied. It MUST NOT reuse the first-pass introduction. On completion,
show an explicit return to `Setup PAT` and recalculate the permission preview.
The later full wizard still does not re-ask the pre-PAT answers. No fixed
question counter or percentage is displayed because the set is conditional.

```text
Copilot setup · owner/repo
Stage 2/6 · Setup choices · review pass 2
Complete: Repository
Now: reviewing saved setup choices
Next: Setup PAT → Plan → Bot PAT & credentials → Apply
No changes have been applied.
```

Text equivalent: the operator deliberately returned to a second pass over
saved choices, will reach PAT review afterward, and has not begun mutation.
This amendment adds at least **eight distinct cases** beyond the original
journey budget: three transition/guard cases, two introduction and narrow
no-color presentation cases, and three CLI return/cancellation/permission
preview integration cases. The existing coverage thresholds remain.

The presentation introduces no new flags or persisted configuration. It has
no effect on GitHub Actions, issues, PRs, comments, or checks. Rollback removes
the stage renderer and restores the existing table-first presentation without
changing saved setup state. The amendment adds a minimum **12 distinct tests**:
four pure transition/view-model cases, three terminal width/color cases,
three guided/manual detail cases, and two end-to-end dry-run/partial-state
cases. Changed presentation code targets 95% line and 90% branch coverage.
Acceptance requires stage ordering, accurate no-change/partial claims, no
duplicate intent questions, exact summary-to-table grants, and secret-free
output in both wide and narrow no-color terminals. User and contributor docs
MUST describe the phases and where the full permission table can be opened.

```markdown
Pending: **Inspecting existing Copilot resources.** No changes have been made.
Action required: **The workflow `PAT` Secret is missing.** Add or enter it to enable release workflows.
Blocked: **Setup PAT cannot manage repository Variables.** Grant access or choose local-only setup.
Partial: **8 files installed; 1 workflow kept from backup after a remote failure.** Review the listed path.
Complete: **Copilot setup is healthy.** 12 workflows, 8 templates, Variables, and credentials verified.
```

The plan MUST group files, Variables, Secrets by name only, credentials by
status/source scope, warnings, and merge-queue readiness. One confirmation is
the primary action. Secret input is masked. Text and status words accompany
icons; output remains readable at narrow terminal widths. Setup is English while
creating the profile. Doctor uses the repository locale: English and Spanish are
bundled, other valid locales use one bounded complete-catalog request, and any
unavailable or invalid dynamic response falls back atomically to English.
Provider messages are replaced by stable semantic reasons and one concrete
recovery action rather than echoed or partially translated.

Plan warnings derive only from the validated current setup configuration and
current readiness facts. Callers cannot inject migration, compatibility, or
arbitrary warning text into the pure plan builder.

## 10. Failure, recovery, and cleanup

| Failure | Impact | Retained facts | Retry | Action | Cleanup |
|---|---|---|---|---|---|
| invalid config | no writes | config file | yes | fix named field | none |
| unverifiable credential | feature may be unsafe | name/scope only | yes | run health/manual check | none |
| denied changed file | file unchanged | backup status | yes | approve/adapt | remove unused backup manually |
| partial GitHub writes | subset installed | resource names/status | yes | rerun preserve-existing | no destructive rollback |
| read-only doctor fail | no mutation or Action dispatch | diagnostic report | yes | fix access and rerun | none |

## 11. Security, permissions, and privacy

The setup PAT is read from `--token` or `PERSONAL_ACCESS_TOKEN`, validated, and
not stored. Workflow/provider credentials are requested separately, masked,
validated before write, and represented thereafter only by name/status. Secret
and Variable scopes are independent. The product MUST not expose values through
plan objects, errors, command history suggestions, backups, or doctor output.

### Credential health transport hardening (issue #682, 2026-10-24)

**Observed defect:** generated health jobs put provider/PAT values in curl argv;
Google also put the value in a query string. Shared self-hosted processes can
inspect arguments independently of GitHub's log masking. This was observed in
GeckoCV PR #21 and is present in both source workflow surfaces.

**Required behavior:** health checks MUST retain their existing explicit input,
requested-secret-only environment, read-only endpoints, job IDs and timeout.
Each request MUST deliver its sensitive authentication header over stdin via
curl's `--header @-`; neither raw nor Basic-encoded credentials may enter argv
or URLs. Cursor retains Basic authentication, with encoding performed through
stdin. Google uses the provider-supported `x-goog-api-key` header. Empty values
and CR or LF MUST fail before HTTP. curl MUST disable user curlrc processing,
require HTTPS, keep its 20-second limit and reject redirects before forwarding
custom secret headers. A failed request MUST fail the job; PAT's second check
MUST NOT run after its first check fails. No additional provider, request retry,
permission, configuration option or inferred health dispatch is introduced.

```text
Explicit check flag -> requested Secret in job environment -> validate value
  -> authentication headers over stdin -> bounded HTTPS request -> job status
```

Text equivalent: the operator selects a check, only its requested Secret enters
that job, validation runs before HTTP, authentication travels on stdin and the
bounded request determines the existing job status. The shell and runner remain
trusted to hold the requested value in memory/environment; this does not add
OS-level isolation between processes running as the same account.

This is a transport correction in the distributed workflow adapter, independent
of the frontend-neutral setup/doctor use cases, health ports and orchestration.
The narrow Actions permission probe pins the exact reviewed packaged health
workflow digest. Its pin is updated with this asset; an unexpected remote file
still uses the existing disabled-job override instead of trusted direct dispatch.
No durable state or public schema changes. Existing installations must update
the managed health workflow as part of a reviewed setup upgrade; backup and
preservation rules remain unchanged. A source merge does not update copied
consumer files. Rollback restores the preceding workflow and its old behavior.

The user-visible job names and default-disabled inputs remain unchanged.
Representative GitHub states are `Verify PAT: queued`, `Verify PAT: in progress`
and a successful check. Validation details contain only `Required credential is
missing.` or `Credential contains invalid line breaks.`; failed HTTP requests
retain curl's bounded failure status and never print a response body or key.
There are no additional issue comments, notifications or persisted secret files.
The operator corrects the named Secret, or reviews a changed canonical provider
endpoint when a redirect is rejected, before explicitly retrying the check.

**Additional test floor: 82 distinct cases**, independent of existing budgets:
80 black-box shell cases (8 credential types × 2 source workflows × valid,
missing, CR, LF and HTTP-failure states), plus 2 structural opt-in/permission/
secret-scope cases. A fake curl records actual argv and stdin without real
credentials or network. Valid cases assert authentication arrives, both raw and
Basic values are absent from argv, HTTPS/time/redirect bounds remain, output is
value-free and PAT checks both endpoints. Negative cases assert zero HTTP for
invalid input and one request/no retry on transport failure. Shell cases run on
Unix; Windows retains both structural cases because canonical health execution
is on Ubuntu. Existing repository coverage and native platform gates remain.

Acceptance/traceability: argv/URL confidentiality, header authenticity and request
bounds map to `credential_health_transport.test.ts` positive cases; validation
and failure propagation map to its negative cases; opt-in and privilege bounds
map to its structural cases. The existing workflow validator, setup/doctor
adapter tests and catalog checks retain their boundaries. Documentation lives in
`docs/security-operations/security/credentials.mdx`. Definition of Done includes
these 82 cases, generated/source workflow parity, build/lint/type/docs/spec gates,
consumer adoption and current-head review without unresolved findings.

Primary references: [curl header stdin and redirect behavior](https://github.com/curl/curl/blob/master/docs/cmdline-opts/header.md)
and [Gemini header authentication](https://ai.google.dev/gemini-api/docs/api-key).


## 12. Observability and operational UX

Setup reports the plan, credential checks, merge-queue checks, file decisions,
and provisioning results. Doctor returns a non-zero exit exactly when at least
one check is `fail`; `warn` and `skipped` preserve a successful exit when no
failure exists. Every check has a stable ID, status, summary, safe evidence,
blocker IDs, and an action where useful. Reports render in declared order even
when independent read-only probes complete out of order. Logs correlate
owner/repository but redact values. Catalog resolution records requested locale,
resolved locale, exact/base/dynamic/fallback source, descriptor count, and a
stable fallback reason without storing prose. No telemetry service is required.

## 13. Compatibility, migration, rollout, and rollback

There are no installed users, external API consumers, or production setup state
to migrate. The implementation is a greenfield cutover: no compatibility
adapter, deprecated result shape, dual reader/writer, state alias, or legacy test
suite remains. Existing unmanaged repository files are still product data and
remain untouched; changed managed files require approval and backup. Unknown
keys or values fail validation rather than being guessed. Rollback uses backups
and the previous workflow revision; successful remote writes are reported for
manual reversal.

## 14. Testing strategy and numeric budget

| Area | Minimum cases | Risks |
|---|---:|---|
| Defaults/config/storage policy | 29 | bounds, precedence, cross-fields, organization-target shadow detection, keep-versus-replace decisions for disabled preservation and scope-moving overrides |
| Questionnaire/wizard/idempotency | 24 | transitions, immutability, cancel, preserve, replace |
| Credentials/provider adapters | 49 | valid/invalid/missing/unverifiable/groups; selected-repository prerequisites, atomic Variable creation, confirmed inherited access and unavailable/malformed inventory |
| Workflows/assets/schema | 26 | selection, parity, readiness, permissions; four repository-only installation cases reject incidental configured issue/event linkage; two mixed Variable error cases retain partial evidence |
| Prompt/CLI UX/sanitization/localization | 18 | masking, status order, non-interactive, English default, Spanish exact/base, arbitrary locale, atomic fallback, hostile diagnostic suppression |
| Integration/security/cutover | 34 | backup, org scope, doctor, no `.env`, bounded pre-plan inspection and no remote provisioning after selected inventory or shadow validation fails; execution bootstrap, Apply/authentication and real SDK paginated inherited Variable access |
| **Total** | **180** | no double counting |

The repository-only Apply correction adds **10 distinct automated cases**:
four in `execution_issue_number_policy.test.ts`, two in
`setup_execution_workflow.test.ts` and four in
`local_setup_apply_contract.test.ts`. The last four exercise the production
local action, execution setup, single-action dispatch and installation use case
with fixture provider/workspace ports: an approved Codex plan without API keys,
the same plan with legacy issue `1` or PR event metadata, and invalid setup authentication with zero
installation writes. No live GitHub resources or runner authentication are tested.

The automatic-version and Variable correction adds **40 distinct automated
cases**: six questionnaire selection/revision/invalid-answer cases, one config rejection and
one PAT resource-kind preservation case, eight Apply skip/failure-mapping cases
(including mixed batches with and without explicit unclassified metadata),
nine remote tag inventory/order/failure/bound cases, fourteen Variable request/grant/
value-free failure cases (including 403 rate limits and non-HTTP redaction), and one composition credential-binding case. The
existing intercepted Octokit transport case additionally checks remote tag
reads and existing Variable update payloads; it is not counted again. Existing
version detection and creation tests continue to assert the default tag and no
creation after a failed query.

The selected Variable access correction adds **8 distinct automated cases**:
seven adapter cases cover confirmed access with and without the grant endpoint,
atomic creation, denied inventory, a different inherited name and two malformed
inventories. One intercepted real SDK case confirms access found on a later
inventory page prevents redundant grant requests. These are fixture tests,
not evidence of successful live GitHub writes.

Global coverage thresholds remain; questionnaire, doctor catalog/report, shared
merge-readiness message, and doctor presenter policies MUST reach 100%
statements/branches/functions/lines, and changed setup
application modules MUST reach at least 90% branch coverage. Tests use temporary directories, fake prompts and GitHub adapters, no
live services. Workflow checks parse YAML. Manual evidence covers terminal
widths, canceled prompts, secret masking, and GitHub permission variants.

## 15. Documentation and discoverability

| Audience | Artifact | Required content |
|---|---|---|
| User | `docs/how-to-use.mdx` | normal setup path and plan |
| Setup owner | configuration checklist/provisioning | permissions and storage |
| Operator | CLI workflow/doctor + troubleshooting | diagnosis/recovery |
| Contributor | this SDD and architecture | policy/port/adapter ownership |

## 16. Acceptance scenarios

1. Given defaults, setup previews selected workflows/templates/resources before writing.
2. Given non-interactive missing required input, setup fails without prompting or writes.
3. Given valid organization Secret and preserve-existing, no repository shadow is created.
4. Given invalid required existing credential, setup requires replacement.
5. Given canceled confirmation without a prior credential-health bootstrap
   attempt, local and GitHub state are unchanged. With such an attempt, setup
   reports a partial result and requires branch/history inspection.
6. Given a changed managed file, setup backs up before approved replacement.
7. Given `doctor --read-only`, no mutation or credential-health dispatch port
   is called; installed Secret names are inspected but values are unverified,
   and unhealthy state returns non-zero. Given ordinary doctor, any installed
   credential-health dispatch is an explicit, separately chosen active check.
8. Given merge-queue without proven support, setup/doctor reports fail closed.
9. Given output inspection, no secret value appears.
10. Given no explicit locale, doctor renders one complete English report.
11. Given `es-MX`, doctor resolves the reviewed Spanish base catalog while
    keeping check IDs, enums, branch names, and credential names unchanged.
12. Given a valid non-bundled locale, doctor requests one complete catalog and
    reuses it for report checks, merge readiness, and terminal presentation.
13. Given an invalid dynamic catalog response, every human string in the doctor
    artifact falls back to English rather than mixing languages.
14. Given hostile PAT, credential-health, or rule-provider prose, doctor omits
    the raw value and renders only the catalogued reason and recovery action.
15. Given an existing valid Secret and `preserveExisting: false`, choosing
    `keep` cannot satisfy the requirement; setup requests and validates a value
    and provisions the configured target, or fails before mutation when no
    value is available.
16. Given an existing valid organization Secret and an explicit repository
    override, choosing `keep` follows the same replacement path; an explicit
    organization override may keep it because the effective scope does not move.
17. Given remote resource inspection fails or is not configured, selected
    Secret/Variable provisioning reports a bounded error and performs no
    Secret/Variable/label/issue-type/tag mutation; absence cannot be
    interpreted as an empty repository inventory. Pre-plan failures still
    reach the final audit as bounded unavailable access facts.
18. Given terminal credential-health bootstrap was attempted and cleanup
    fails, setup reports `partial` with branch-inspection guidance rather
    than `blocked` or "no changes applied"; the same conservative outcome
    applies when creation times out ambiguously. Without a bootstrap attempt,
    pre-Apply cancellation remains `cancelled`.
19. Given an organization Secret or Variable target, repository inventory is
    available and confirms that no same-name repository resource exists;
    otherwise setup blocks before credential collection or mutation, even with
    an explicit organization override or `preserveExisting: false`.
20. Given a `selected` organization resource, missing repository identity
    prevents writing. Secrets require the grant endpoint; a new Variable
    includes repository access on creation, and an existing Variable with
    confirmed inherited access needs no redundant grant. Unknown or malformed
    inherited inventory still requires the endpoint. A denied required grant
    never counts as created/updated; private visibility succeeds without it.
    Execute the selected-resource, Variable-failure and real SDK suites.
21. Given an approved setup plan with Codex runner authentication and no API
    key, Apply reaches repository installation without looking up any issue.
    A legacy explicit issue `1` or issue/PR/push event does not change that
    scope. Invalid setup authentication still prevents file, Secret and Variable
    writes. Execute `local_setup_apply_contract.test.ts` and the execution
    issue-resolution/workflow suites; issue-bound actions keep their existing
    admission regressions.

## 17. Requirements traceability

| Requirement | Owner | Evidence | Documentation |
|---|---|---|---|
| bounded plan | setup policies/wizard | setup wizard tests | how-to-use |
| credential separation | credential use case/ports | credential tests | credentials |
| policy-safe existing credentials | storage policy + credential use case | disabled-preservation and scope-move tests | credentials/provisioning |
| authoritative resource snapshot | wizard, resource grouping + initial setup workflow | bounded pre-plan inspection and no remote mutation after failed inspection | troubleshooting/provisioning |
| safe files | workspace adapter | workspace tests | provisioning |
| initial version | setup issue-workflow policy, initial setup workflow, version-tags query | `initial_setup_use_case.test.ts` | how-to-use |
| agent flag precedence | merge setup overrides policy | `setup_command_options.test.ts` per-role preservation cases | how-to-use |
| read-only doctor | doctor use case/composition | doctor tests | workflow-and-cli |
| readiness | readiness use case | readiness tests | checklist |

## 18. Maintenance sequence

1. Update typed configuration/defaults/validation and tests.
2. Update plan, credential, and doctor use cases.
3. Update adapters/assets with backup and contract tests.
4. Update prompts, examples, docs, and catalog.
5. Run unit, integration, workflow, documentation, and specification gates.

## 19. Definition of Done

- [x] Every new option has default, bounds, precedence, persistence, retirement/rejection, and security rules.
- [x] The 180-case budget and coverage thresholds pass.
- [x] Setup cancel/retry/partial state and metadata-only `doctor --read-only`
      behavior pass; ordinary doctor dispatch is disclosed separately.
- [x] Secrets are absent from plans, config, logs, errors, and backups.
- [x] Workflow/assets, documentation, and catalog checks pass.
- [ ] Human terminal and permission-path UX evidence is captured.

## 20. References and decisions

- Primary sources: catalogued setup code, tests, assets, and docs.
- Related SDD: `merge-queue-readiness.md`.
- Implemented hardening: `setup-doctor-architecture-hardening.md` owns setup questionnaire,
  doctor, and remote configuration adapter decomposition; the architecture
  hardening SDD owns shared sequencing and verification gates.
- Permission companion: `setup-pat-permission-guidance-and-verification.md`
  owns the pre-prompt matrices, post-entry evidence states, and read-only probe
  boundary for setup and workflow PATs.
- Future interface companion: [local web setup assistant](./local-web-setup-assistant.md)
  specifies an optional, loopback-only `--web` adapter over the same setup
  policies and application gates. This baseline describes the shipped CLI;
  the web mode is not implemented by this amendment.
- Decision: one configuration policy serves setup, doctor, and workflow inputs.
- Rejected: storing credentials in YAML/JSON or silently overwriting managed files.
- Follow-up: cross-provider transactional rollback is outside this baseline.


## GitHub conversation runtime doctor extension — issue #461

The companion `github-runtime-doctor-command.md` owns the deterministic
`/copilot doctor` conversation audit. It uses the Action runtime credential,
not the local setup operator PAT. Its physically frozen query port exposes only
repository, issue, native linked branch, canonical PR and trusted effective
approval policy reads. It never exposes local setup provisioning, credential
health dispatch, approval submission, model or Git/file mutation capabilities.

All public strings join the existing publication catalog (35 reviewed English
and Spanish message IDs). Independent unavailable checks preserve successful
facts. A valid active approval policy reports declared prerequisites as a warning,
without inferring producer health or write grants. Existing off semantics require
trusted verified absence. The feature adds 124 distinct contract and risk cases
across the numeric companion budget; live promotion and browser proof remain
pending until their actual results are recorded.


## Organization reuse and batch setup amendment — 2026-10-17

The [organization reuse and batch companion](./organization-configuration-reuse-and-batch-setup.md)
amends this specification for an explicit interactive source/scope choice.
Current-repository Customize retains its existing replacement/PAT re-entry
contract. Organization reuse and batch keep existing effective Secret bindings,
including PAT, without obtaining or rewriting their values. They read only
trusted default-branch health evidence; missing evidence remains pending and
authentication alone is never full capability proof. Single-repository saved
configurations and current-checkout Apply stay compatible.

Both presentations share typed import/preparation/Apply use cases. Reuse skips
valid compatible questions and storage/replacement prompts. Batch selects 1–25
explicit IDs in one organization, reviews each exact base/ref/files/access plan,
then audits the required temporary Write probes before sequential installation.
Shared values and visibility remain immutable; only approved additive target
access is allowed. Installer refs use `setup/copilot/<operation-id>` and matching
prepared-commit receipts; Action-managed issue branches retain their lifecycle.
No automatic merge, tag, release or deploy is introduced.

Private metadata-only journals support an explicit same-plan/base resume with
fresh credentials and review via `--resume-operation`. Changed bases or desired
plans are rejected before probes. Successful effects remain on stop/failure;
one guarded retry is available per paired session. A matching-file target gets
no PR and remains verification pending after label/type/resource checks. A setup
PR means Waiting for merge, never Installed/Verified.

Evidence: `setup_organization_import_wizard.test.ts`,
`setup_organization_secret_reuse.test.ts`, `setup_batch_flow.test.ts`,
`apply_setup_batch_use_case.test.ts`, `setup_batch_github_*_adapter.test.ts`,
`setup_trusted_health_sdk_contract.integration.test.ts`, and
`web_setup_batch_components.test.ts`. Owning test budget, migration, UX and
operational acceptance are in the companion; existing quality gates remain.

## Documentation navigation companion — issue #617 (2026-10-20)

The bounded web/CLI documentation-navigation contract and its shared 15-case
incremental test budget are owned by the [web assistant amendment](./local-web-setup-assistant.md#documentation-navigation-amendment--issue-617-2026-10-20).
It adds public tutorial, first-workflow and recovery links to command help and
presentations, with no setup decision, credential, configuration, durable-state
or permission changes. The 15 cases are shared evidence, not counted again
here; existing quality gates and human UX limitations remain.

## Source credential-health operating policy proposal (#979)

This source-only amendment is submitted for maintainer policy review; approval
is not inferred from tests or this document. The current authenticated default
snapshot remains master@ace49e4a7ce0f6a007fef5d11479eb9b7a5846e3 with the old
hosted health workflow. The develop baseline uses self-hosted Linux. Preserve
both observations; a prepared PR does not establish default installation.

The proposed selector requires an explicit check, workflow_dispatch, repository
vypdev/copilot, that repository's current default ref and the exact health
workflow/ref identity. Original actor IDs 1783618 and 260864876 correspond to
current administrators efraespada and vypbot; reruns also require triggering_actor
in that named set. A changed actor/default/workflow selection skips before runner
assignment. All eight jobs retain their existing secret-only environments,
read-only endpoints, false defaults, names and transport behavior. Source jobs
explicitly select group vypdev with self-hosted/codex/Linux. Consumer installation
templates and their health/probe hashes remain unchanged. No public option,
additional provider, Secret write or organization setting is introduced.

```text
Explicit check -> source actor/ref/workflow selector -> self-hosted job
  -> existing value validation -> fake-tested HTTPS transport -> native result
```

The textual flow has two separate trust layers: GitHub requires repository write
access for dispatch; the mutable source selector reduces accidental actor/ref
selection. Neither it nor its editable validator independently constrains an
actor who can replace workflow code. Such actors remain credential holders under
the proposed trust assumption. The maintainer MUST explicitly approve that
assumption and actor/ref policy, or request a different external design, before
this proposal can be called accepted. Do not describe the selector as hardened
against workflow editors. No organization controls or branch protections change
in this delivery.

Actual observed evidence is in issue-979/observed-baseline.json: two collaborator
admins; default token write/approval capabilities narrowed by the health workflow
to contents:read; only an npm environment, with none on health; effective strict
CI Check rule and a separate classic-protection 404; organization runner-group
metadata unavailable (403). Repository runner count zero cannot establish shared
organization capacity. PAT/provider grants and OS isolation remain unknown.
A successful authentication endpoint is not proof of complete credential scopes.

Native UX keeps Verify PAT/provider identities and adds actor/ref to the run
title. An unexpected skipped run directs the operator to inspect actor/ref and
selected flags, then explicitly retry on default. Queued, skipped, failed or
unavailable jobs are not successful health evidence. Existing readers retain
exact default SHA/workflow and freshness checks and preserve unknown results.
Rollback restores the prior source workflow under maintainer review; no consumer
file is overwritten. No live dispatch is needed for this proposal.

Test budget: **three new declarations / eleven executed cases**, comprising nine
actor/ref/workflow/fork/event/opt-in rows, all-job selection/runner consistency,
and a causal mutable-condition counter-control. Reuse, without double-counting,
the 82 existing fake-curl cases and 58 trusted-health reader cases for missing
credentials, denied reads, provider failure and immutable evidence boundaries.
The focused four-suite set also retains 352 workflow tests. Documentation updates
are trust-boundaries, self-hosted-runners and the review artifact. Register tests
and the source contract in the catalog; run workflow/docs/specification checks,
build/lint/type/coverage gates and final-SHA native review. Do not close the policy
approval or unavailable external-evidence requirements merely because tests pass.


### Publisher-route coordination (#998, 2026-11-21)

The new explicit publisher selection dispatches before the ordinary questionnaire, local Git discovery, web session or resource provisioning. Generic setup and doctor retain their current defaults. This route inspects its named GitHub target and may run outside a checkout; its dry-run requires a credential and creates no journal or remote effects.

The officially published [publisher companion](./setup-bugbot-publisher-manifest-route.md)
and [batch delivery owner](./organization-configuration-reuse-and-batch-setup.md#reviewed-publisher-purpose-delivery-998-2026-11-21)
own the additional 64-case contract and shared delivery changes. This coordination
note does not complete this SDD's existing external or prospective gates. Actual
#977 installation/native evidence and #981/#982 observations remain separate.

## Proposed change: Provision Bugbot verifier and debug variables in setup

- Status: Draft
- Catalog capability: setup-and-doctor

### 1. Executive summary

This delta extends the retained setup and doctor contract in `specs/setup-configuration-credentials-and-doctor.md` for issue [#1026](https://github.com/vypdev/copilot/issues/1026). Setup must plan an explicit safe debug and Bugbot verification baseline and a complete effective verifier profile, then carry that profile consistently through configuration, provisioning, organization reuse, allowlists, credential checks, workflows, and doctor. Existing setup preview, validation, approval, and mutation boundaries remain in force.

### 2. Problem, current behavior, and evidence

#### 2.1 Problem

Installed workflows consume `DEBUG`, `BUGBOT_VERIFICATION_MODE`, and the `BUGBOT_VERIFIER_*` values, but setup must represent these values as part of its validated configuration and generated variable plan. Without a verifier profile, setup cannot reliably include a selected verifier backend and model in its generated allowlists or account for its credentials. The result can be a mismatch between setup's effective plan and runtime expectations.

#### 2.2 Selected-source evidence and delta

In the selected source, `buildSetupRepositoryVariables` in `src/application/policies/setup_configuration_plan.ts` emits the ordinary agent role variables and constructs `AGENT_ALLOWED_MODEL_PROVIDERS` and `AGENT_ALLOWED_MODELS` from `SETUP_AGENT_TASKS`. The shown builder does not emit `DEBUG`, `BUGBOT_VERIFICATION_MODE`, or verifier variables. The installed pull request workflow reads `BUGBOT_VERIFICATION_MODE` in `setup/source-workflows/copilot_pull_request_approval.yml`; the Bugbot contract in `specs/bugbot-analysis-publication-and-autofix.md` documents the verification mode, verifier provider/backend/model/effort inputs, allowlist validation, and distinction between profile selection and activation. This delta specifies setup's coverage of that existing contract; it does not claim implementation or test results.

The issue reports that the setup doctor and documentation do not cover the complete A/B variable set. Treat that as the reported defect to resolve, not as independently verified source evidence. The concrete acceptance controls are the eight new setup, doctor, and workflow cases defined by the host inventory.

### 3. Actors, surfaces, and terminology

The setup owner configures and reviews the plan; the operator may later inspect effective configuration with doctor; the workflow runner consumes the installed Actions variables. The setup configuration file and wizard, repository or organization variable storage, generated workflow inputs, and doctor are the affected surfaces.

For this delta, A is the ordinary effective agent role used as the compatible inherited verifier profile. B is the Bugbot verifier profile, described by provider, model backend, model, and optional effort. “Effective” means the value setup resolves from defaults, configuration, wizard choices, organization reuse, and explicit overrides for the plan. “Repository variable only” refers to setting verification mode to `enforced` through a repository variable without the trusted authority required by the existing Bugbot contract.

### 4. Goals, non-goals, and fixed invariants

#### 4.1 Goals

1. Default setup emits `DEBUG=false`, `BUGBOT_VERIFICATION_MODE=disabled`, and explicit `BUGBOT_DRY_RUN=false`. Missing optional variables retain documented safe fallbacks.
2. Setup resolves and emits a complete effective B provider/backend/model tuple. Its safe default is compatible with A; projects can select B explicitly. Effort remains unset unless configured.
3. Setup validates the selected B provider, backend, model, and effort against installed runtime compatibility rules and includes B in generated model-provider and model allowlists. Invalid combinations fail before remote writes.
4. Credential requirements account for B when shadow verification is selected or B is explicitly configured. Diagnostics and plans never print credential values.
5. Setup configuration files, wizard, organization reuse, explicit overrides, installed workflow inputs, and doctor agree on variable names and effective values. Doctor reports missing variables, allowlist drift, or credential drift without exposing secrets.
6. Optional-value fallback remains safe, and repository variables alone do not enable enforced verification or change production mode.

#### 4.2 Non-goals

This delta does not decide trusted admission for enforced verification, activate production verification, release software, install a publisher, change runner privileges, publish private cases, mutate evaluated pull requests, or write variables to the current repository. It does not redefine the retained setup contract or the Bugbot verification authority contract.

#### 4.3 Fixed invariants

Keep `disabled`, `shadow`, and `enforced` distinct. Profile selection does not authorize activation; a repository variable alone must continue to fail closed for `enforced`, and production remains unchanged. Preserve setup's validated-plan, preview, confirmation, and write boundaries. Reject invalid verifier combinations before writes. Keep secrets out of configuration, plans, logs, and doctor output. Maintain consistency between the effective setup values and workflow consumption, while retaining documented optional-variable fallbacks.

| Requirement | Behavior |
| --- | --- |
| SV1026-G01 | Default setup emits DEBUG=false, BUGBOT_VERIFICATION_MODE=disabled, and BUGBOT_DRY_RUN=false. |
| SV1026-G02 | Setup emits an effective Bugbot verifier provider/backend/model tuple with safe A-compatible defaults, supports project-specific verifier selection, and leaves effort unset unless configured. |
| SV1026-G03 | The selected verifier backend and model appear in generated allowlists; invalid provider, backend, model, or effort combinations are rejected before writes. |
| SV1026-G04 | Credential requirements include the verifier when shadow verification is selected or a verifier is explicitly configured, without printing credential values. |
| SV1026-G05 | Installed workflow inputs, setup configuration and wizard, organization reuse, and doctor agree on variable names and effective values. |
| SV1026-G06 | Missing optional variables retain documented safe fallbacks; repository variables alone do not enable enforced verification or change production mode. |

### 5. Current versus proposed product journey

The retained setup journey remains selection, configuration and remote inspection, credential/readiness validation, plan review, confirmation, and provisioning. This delta adds the Bugbot verifier profile to the same effective configuration used by setup and doctor. A default plan explicitly emits `DEBUG=false`, `BUGBOT_VERIFICATION_MODE=disabled`, and `BUGBOT_DRY_RUN=false`, and resolves verifier B to a profile compatible with the effective agent profile. Operators may select B independently. This represents configuration only: selecting a verifier does not enable shadow or enforced verification, authorize production behavior, or change the trusted-admission contract. The installed workflows already expose these inputs and use `disabled` and `false` fallbacks for verification mode and dry run; for example, see `setup/workflows/copilot_pull_request.yml` and `setup/workflows/copilot_pull_request_approval.yml`. The verifier variable contract and fail-closed enforcement boundary remain owned by `specs/bugbot-analysis-publication-and-autofix.md`.

### 6. Functional behavior and state model

Extend the retained configuration-to-plan flow so verifier values are resolved, validated, and included in the proposed GitHub Variable set before any remote write. With no verifier override, resolve provider, backend, and model from the shared A profile (`AGENT_*`, sourced from findings in setup). A PR review may use a different `REVIEWER_*` detector without changing this concrete B default or the configured A role. When the verifier stays on the same backend, an explicit model may use that backend; when it crosses backends, require a matching provider/model combination accepted by the existing compatibility rules. Preserve inherited effort when it is expressible, and leave the verifier effort unset unless configured. Add the effective verifier backend and model to the generated model and provider allowlists.

Reject invalid provider, backend, model, and effort combinations during plan validation, before remote provisioning. Credential planning includes the verifier credential when shadow verification is selected or a verifier is explicitly configured, according to its provider; never put credential values in configuration, plans, doctor output, or logs. Setup and doctor compare the same effective names and values. Doctor reports missing variables, allowlist drift, or missing required credentials without revealing values and does not repair them. Missing optional inputs retain the documented safe fallbacks. A repository variable alone cannot enable enforced verification; that mode remains subject to the separate trusted-admission contract.

The eight defined controls observe: the default emitted values; inherited profile compatibility across PR and Commit routes without changing the wrong agent role; same-backend selection and allowlist inclusion; cross-backend selection, allowlists, and credential requirements; rejection before writes; agreement among config-file, wizard, organization reuse, and explicit override; redacted doctor drift reporting; and workflow-name agreement with safe optional fallback and fail-closed variable-only enforcement. These controls refine the retained setup, doctor, and workflow journeys without replacing their existing cases.

### 7. User-facing configuration

Add verifier provider, model provider/backend, model, and optional effort to the existing bounded agent-role configuration and effective-value resolution. The generated repository Variables use the installed names `BUGBOT_VERIFIER_PROVIDER`, `BUGBOT_VERIFIER_MODEL_PROVIDER`, `BUGBOT_VERIFIER_MODEL`, and `BUGBOT_VERIFIER_EFFORT`; setup also explicitly provisions `DEBUG`, `BUGBOT_VERIFICATION_MODE`, and `BUGBOT_DRY_RUN` with the safe defaults `false`, `disabled`, and `false`. The workflow input names and defaults are visible in `setup/workflows/copilot_pull_request.yml`; the approval workflow consumes the verification-mode and dry-run inputs in `setup/workflows/copilot_pull_request_approval.yml`.

The default verifier tuple follows the effective agent profile when compatible. Project configuration can select a distinct compatible verifier. Effort is omitted unless the operator configures a valid value. Include the selected verifier model and backend in the generated allowlists, and derive credential requirements from the resolved configuration and verification mode. Config-file values, interactive answers, organization reuse, and explicit overrides must resolve to the same tuple and names. Invalid combinations block plan approval and remote writes. Doctor identifies missing or inconsistent values and required credentials without displaying secret contents. Preserve the documented workflow fallbacks when optional variables are missing; absent verifier settings do not turn on verification, and repository variables by themselves do not admit enforced mode. No repository variables are written as part of this specification change.

### 8. Clean Architecture design

Keep the existing Clean Architecture boundaries and extend their setup configuration contract. Domain/configuration values represent the optional verifier selection and resolved effective tuple without secret values. Pure policies own defaults, inheritance, provider/backend/model/effort compatibility, allowlist construction, and credential-requirement calculation. The setup plan use case presents these validated values through the existing plan and remote-resource ports; the GitHub adapter remains responsible for provisioning Variables. Doctor uses the same resolved contract and reporting boundaries to detect missing values, allowlist mismatch, or credential drift without mutation or secret disclosure.

Keep workflow variable names and safe fallbacks aligned with the installed workflow assets, including `setup/workflows/copilot_pull_request.yml` and `setup/workflows/copilot_pull_request_approval.yml`. Validation must demonstrate agreement across setup configuration, wizard, organization reuse, doctor, and workflow inputs; invalid verifier combinations must be rejected before writes. This is a setup configuration and diagnosis delta only. It does not change Bugbot enforcement admission, production mode, publisher installation, runner privileges, or workflow authorization.

### 9. UI/UX and content contract

For this delta to the immutable retained owner, setup’s configuration and plan must expose the effective Bugbot verifier profile alongside the existing agent role choices. The interactive wizard and file-based configuration must lead to the same effective provider, model backend, and model; effort remains inherited when unset. The preview names the proposed Variables and shows verification disabled, debug false, and dry run false by default. It must not imply that selecting a verifier enables shadow or enforced verification. Preserve the existing text-first, masked, value-free plan and confirmation presentation. The installed workflow input names and optional defaults are evidenced in `setup/workflows/copilot_pull_request_review_state.yml` and `.github/workflows/copilot_comment_runtime.yml`; the Bugbot verification contract documents the verifier variable semantics in `specs/bugbot-analysis-publication-and-autofix.md`.

### 10. Failure, recovery, and cleanup

Reject invalid provider, backend, model, or effort combinations during configuration validation, before any remote write. The error identifies the invalid setting and a bounded correction action without echoing credential values or raw provider messages. If a required verifier credential is missing or unverifiable when shadow verification is selected or a verifier is explicitly configured, block provisioning and report the credential name and status only. A partial write retains the existing setup recovery behavior: report completed resource names and statuses, then allow a preserve-existing retry. Doctor reports missing verifier Variables, allowlist drift, or credential drift as findings; it does not repair them. No destructive rollback is added.

### 11. Security, permissions, and privacy

Verifier credentials follow the existing separation between the setup PAT, workflow PAT, and provider credentials. Require the selected verifier’s provider credential when shadow verification is selected or a verifier is explicitly configured, and keep credential values out of configuration files, plans, errors, logs, and doctor output. Defaults must leave verification disabled and must not enable enforcement. A repository Variable by itself does not establish trusted authority for enforced verification or change production mode; the existing fail-closed runtime contract remains authoritative in `specs/bugbot-analysis-publication-and-autofix.md`. This delta does not change permissions, runner privileges, publisher installation, or evaluated-PR mutation.

### 12. Observability and operational UX

The setup plan and doctor must make the effective verifier tuple and its validation status inspectable without exposing secrets. Doctor identifies missing expected Variables, mismatch between the selected verifier and generated model allowlists, and missing or unverifiable required credentials using stable, actionable, value-free findings consistent with the retained report contract. Configuration file, wizard, organization reuse, and explicit override must resolve to the same effective tuple. Installed workflow inputs must consume the same Variable names and preserve safe fallbacks when optional values are absent; a repository Variable alone cannot activate enforced verification. The existing installed input mapping is visible in `setup/workflows/copilot_pull_request_review_state.yml` and `.github/workflows/copilot_comment_runtime.yml`.

### 13. Compatibility, migration, rollout, and rollback

This is an additive setup configuration and diagnosis delta. Existing installations with missing optional Variables retain the documented safe workflow fallbacks; applying setup may provision the explicit safe defaults and effective verifier profile through the existing preview, confirmation, preservation, and backup rules. Changed managed workflow files still require approval and backup. Setup must not write current repository Variables as part of this source change, activate shadow or enforced verification by default, or alter production mode. Rollback uses the retained setup backup and previous workflow revision; successful remote Variable writes remain reported for manual reversal.

### 14. Testing strategy and numeric budget

The deterministic validation budget is eight distinct controls, defined in section 16. The controls cover default variable emission; inherited verifier compatibility across PR and Commit routes; explicit same-backend and cross-backend selection; rejection before remote writes; configuration, wizard, and organization reuse; doctor drift reporting; and workflow fallback behavior. Existing controls count only when they demonstrate the stated observable behavior. Keep the frozen negative #975 result and the distinction between disabled, shadow, and enforced verification intact. Do not run private provider cases for this setup correction.

For this update, validate the delta against the immutable retained owner at `specs/setup-configuration-credentials-and-doctor.md`, the Bugbot verification contract in `specs/bugbot-analysis-publication-and-autofix.md`, and the existing catalog evidence in `specs/catalog.json`. The available source context establishes the issue's required outcomes, but does not establish a concrete installed verification command or its execution prerequisites. The required validation outcomes are: the specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisites for format, consistency, and catalog validation remain unverified. Confirm the eight controls and their requirement mappings structurally; this does not establish semantic completeness or executed acceptance. Require final-SHA CI checks before implementation acceptance; no CI result is established by this draft.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| setup | 6 | Observable scenarios in the case inventory. |
| doctor | 1 | Observable scenarios in the case inventory. |
| workflow | 1 | Observable scenarios in the case inventory. |
| Total | 8 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| setup-verifier-variables-C01 | setup | SV1026-G01 | Default plan emits DEBUG=false, BUGBOT_VERIFICATION_MODE=disabled, and BUGBOT_DRY_RUN=false. |
| setup-verifier-variables-C02 | setup | SV1026-G02 | Default B follows the shared A profile on PR and Commit routes while their configured detector A roles remain distinct. |
| setup-verifier-variables-C03 | setup | SV1026-G02, SV1026-G03 | Explicit same-backend verifier model appears in emitted variables and allowed models. |
| setup-verifier-variables-C04 | setup | SV1026-G02, SV1026-G04 | Explicit cross-backend verifier has matching provider/model variables, allowlists, and credential requirements. |
| setup-verifier-variables-C05 | setup | SV1026-G03 | Invalid provider, backend, model, or effort blocks before remote writes. |
| setup-verifier-variables-C06 | setup | SV1026-G05 | Config file, wizard, organization reuse, and explicit override yield the same effective verifier tuple. |
| setup-verifier-variables-C07 | doctor | SV1026-G04, SV1026-G05 | Doctor reports missing variables, allowlist or credential drift without printing secret values. |
| setup-verifier-variables-C08 | workflow | SV1026-G05, SV1026-G06 | Workflow inputs match setup names; optional fallback remains safe and variable-only enforced verification fails closed. |

### 15. Documentation and discoverability

Document that setup provisions `DEBUG=false`, `BUGBOT_VERIFICATION_MODE=disabled`, and `BUGBOT_DRY_RUN=false` by default, plus an effective verifier provider/backend/model tuple compatible with the selected A profile. Explain project-specific verifier selection, optional effort inheritance when unset, generated allowlists, and credential requirements when shadow verification is selected or a verifier is explicitly configured. State that credential values are never printed.

Keep the setup configuration file, wizard, organization reuse, explicit override, installed workflow inputs, and doctor aligned on names and effective values. Explain safe fallbacks for missing optional variables and that a repository variable alone cannot enable enforced verification or change production mode. Preserve the separation from the trusted enforced-admission question in issue #1025. Do not write current repository variables as part of this source change or imply production activation, releases, publisher installation, runner privilege changes, private-case publication, or evaluated-PR mutation.

| Path | Change |
| --- | --- |
| specs/setup-configuration-credentials-and-doctor.md | update |
| specs/bugbot-analysis-publication-and-autofix.md | reference |
| specs/catalog.json | update |

[specs/setup-configuration-credentials-and-doctor.md](setup-configuration-credentials-and-doctor.md) · [specs/bugbot-analysis-publication-and-autofix.md](bugbot-analysis-publication-and-autofix.md) · [specs/catalog.json](catalog.json)

### 16. Acceptance scenarios

Define exactly these eight new cases in the inventory; preserve each identity and its concrete assertion. `setup-verifier-variables-C01` verifies that the default plan emits `DEBUG=false`, `BUGBOT_VERIFICATION_MODE=disabled`, and `BUGBOT_DRY_RUN=false` (SV1026-G01).

`setup-verifier-variables-C02` verifies that default B follows the shared A profile on PR and Commit routes while their configured detector A roles remain distinct (SV1026-G02). `setup-verifier-variables-C03` verifies that an explicit same-backend verifier model appears in emitted variables and allowed models (SV1026-G02, SV1026-G03). `setup-verifier-variables-C04` verifies that an explicit cross-backend verifier has matching provider/model variables, allowlists, and credential requirements (SV1026-G02, SV1026-G04).

`setup-verifier-variables-C05` verifies that an invalid provider, backend, model, or effort is rejected before remote writes (SV1026-G03). `setup-verifier-variables-C06` verifies that the configuration file, wizard, organization reuse, and explicit override yield the same effective verifier tuple (SV1026-G05). `setup-verifier-variables-C07` verifies that doctor reports missing variables, allowlist drift, or credential drift without printing secret values (SV1026-G04, SV1026-G05). `setup-verifier-variables-C08` verifies that workflow inputs match setup names, optional fallbacks remain safe, and variable-only enforced verification fails closed (SV1026-G05, SV1026-G06). These are deterministic setup, doctor, and workflow controls; they do not authorize trusted enforcement or production activation.

### 17. Requirements traceability

SV1026-G01 maps to `setup-verifier-variables-C01`. SV1026-G02 maps to `setup-verifier-variables-C02`, `setup-verifier-variables-C03`, and `setup-verifier-variables-C04`. SV1026-G03 maps to `setup-verifier-variables-C03` and `setup-verifier-variables-C05`. SV1026-G04 maps to `setup-verifier-variables-C04` and `setup-verifier-variables-C07`. SV1026-G05 maps to `setup-verifier-variables-C06`, `setup-verifier-variables-C07`, and `setup-verifier-variables-C08`. SV1026-G06 maps to `setup-verifier-variables-C08`. Each case lists only the requirements exercised by its observable assertion. Retain the existing owner’s cases unchanged; no additional case identities or aliases are introduced.

| Requirement | Cases |
|---|---|
| SV1026-G01 | setup-verifier-variables-C01 |
| SV1026-G02 | setup-verifier-variables-C02, setup-verifier-variables-C03, setup-verifier-variables-C04 |
| SV1026-G03 | setup-verifier-variables-C03, setup-verifier-variables-C05 |
| SV1026-G04 | setup-verifier-variables-C04, setup-verifier-variables-C07 |
| SV1026-G05 | setup-verifier-variables-C06, setup-verifier-variables-C07, setup-verifier-variables-C08 |
| SV1026-G06 | setup-verifier-variables-C08 |

### 18. Implementation sequence

Implement the delta within the setup owner retained at immutable revision `7231e291c6135acbcc640ecbfd9fbf4e84c53964`. Extend the typed setup configuration and pure planning/validation path so defaults emit `DEBUG=false`, `BUGBOT_VERIFICATION_MODE=disabled`, and `BUGBOT_DRY_RUN=false`, and every plan carries an effective verifier provider/backend/model tuple. Resolve inherited selection compatibly for PR and Commit routes without changing the configured A role; preserve an unset verifier effort unless explicitly configured. Reject invalid provider, backend, model, or effort combinations before any remote write. Include the selected verifier in generated model/provider allowlists and in credential requirements whenever shadow mode is selected or a verifier is explicitly configured, without placing credential values in plans or diagnostics.

Carry the same effective tuple and variable names through the config file, wizard, organization reuse and overrides, installed workflow inputs, and doctor. Doctor must identify missing variables, allowlist drift, and missing credential bindings without revealing secret values. Keep optional-variable fallbacks safe, enforcement disabled by default, and repository variables insufficient to authorize enforced verification. Preserve the existing eight distinct setup, doctor, and workflow controls in the section 14 inventory; together they cover default values, route-compatible inheritance, same- and cross-backend selection, pre-write rejection, configuration precedence/reuse, redacted doctor drift reporting, and workflow fallback/fail-closed behavior.

Update the setup and Bugbot contract documentation and the catalog evidence with the implemented paths. The current plan builder emits `BUGBOT_DRY_RUN` and ordinary role variables but does not emit verifier variables; the installed input mapping reads the verifier names and supplies disabled/false fallbacks for mode and dry run. These facts are evidenced by `src/application/policies/setup_configuration_plan.ts` and `src/infrastructure/copilot_comment_inputs.json`.

### 19. Definition of Done

- [ ] All six delta requirements are mapped to concrete acceptance behavior, and each of the eight distinct controls in the section 14 inventory exercises only the requirements it actually covers.
- [ ] Default planning emits `DEBUG=false`, `BUGBOT_VERIFICATION_MODE=disabled`, and `BUGBOT_DRY_RUN=false`; verifier selection, route-compatible inheritance, model allowlists, credential requirements, and invalid-combination blocking meet the specified observable outcomes.
- [ ] Setup configuration, wizard, organization reuse and override, installed workflow inputs, and doctor agree on effective names and values. Missing optional values remain safe; repository variables alone do not enable enforced verification or change production mode.
- [ ] Doctor drift output identifies missing verifier variables, allowlist entries, or credentials while keeping credential values out of output.
- [ ] Documentation and `specs/catalog.json` identify the updated ownership, paths, and evidence. The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view.
- [ ] The declared `pnpm run validate:specifications` entrypoint and the focused product-validation invocation are assessed for their actual scope and run where applicable; declarations alone do not count as passing checks. The selected package declares `pnpm@10.12.4`, and its specification-validation script delegates to `scripts/validate-specification-catalog.cjs`; no focused invocation for these eight new controls is established here, so its concrete invocation and prerequisites remain unverified. Record results rather than implying execution.
- [ ] No credential value is printed, and the change does not activate verification, alter production mode, install or release a publisher, change runner privileges, publish private cases, or mutate evaluated PRs.

### 20. References and decisions

- Primary source evidence: `src/application/policies/setup_configuration_plan.ts` currently builds repository variables, including `BUGBOT_DRY_RUN` and ordinary agent role bindings; `src/infrastructure/copilot_comment_inputs.json` maps workflow inputs from `vars.DEBUG` and the Bugbot verification variables, with disabled/false fallbacks for mode and dry run. The issue reports a deterministic setup-plan omission; these inspected files support the planned delta, not a claim that the proposed behavior is implemented.
- Retained owner: `specs/setup-configuration-credentials-and-doctor.md` at immutable revision `7231e291c6135acbcc640ecbfd9fbf4e84c53964`. Companion contract: `specs/bugbot-analysis-publication-and-autofix.md`. Catalog ownership: `specs/catalog.json`.
- Related issue: https://github.com/vypdev/copilot/issues/1026. The setup-variable correction is independent of #1025 trusted enforced-mode admission. Selecting verifier model B grants no authority to enable enforcement; preserve the frozen negative #975 result and keep disabled, shadow, and enforced distinct.
- Decision: default B to a profile compatible with A while allowing explicit project selection; leave effort unset unless configured. Do not write repository variables as part of this source change. No unresolved decision is introduced by this bounded delta.
