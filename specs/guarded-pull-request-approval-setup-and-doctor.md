# Guarded Pull-Request Approval: Setup, Doctor, and Operations

- Status: Draft — local implementation in progress; controlled live evidence pending
- Date: 2026-09-17
- Catalog capability ID: `guarded-pull-request-approval`
- Last verified: not applicable; setup/runtime permission parity inspected 2026-10-11 after live recommendation policy-read failure
- Owners: Copilot product and engineering maintainers
- Scope: install, validate, diagnose, document, and safely roll back the guarded approval policy defined in [the runtime SDD](./guarded-pull-request-approval.md).
- Related issues/PRs: [#536](https://github.com/vypdev/copilot/issues/536), recommendation setup with a fine-grained operator PAT; this is the configuration/operations companion to the runtime SDD.
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none on the default; recommendation-only is the first-install choice and guarded approval requires explicit operator attestation.

## 1. Executive summary

`copilot setup` offers recommendation-only approval assessment by default for **new** installations, asks for exact test and coverage producers and an explicit source/coverage attestation, previews the effective safety policy, and installs a dedicated observer workflow. `copilot doctor` checks the installed policy, bot identity/permissions, review configuration, effective branch rules, workflow event wiring, and evidence producers without mutating repository configuration. The installed workflow uses the workflow PAT bot; the local setup PAT never becomes an approver. Existing installations without the new Variable remain off until setup explicitly provisions the policy.

```text
setup answers + repository inspection -> validated policy and exact producer names
-> preview + explicit confirmation -> backed-up managed workflow + Variable
-> default-branch installation -> workflow_run observer
doctor -> read installed contract and GitHub facts -> pass/warn/fail/skipped + one action
```

The text equivalent is: setup gathers bounded choices and remote facts, previews one plan, provisions only approved resources, and requires the generated workflow to reach the default branch; doctor later reads the same contract and reports what is ready, missing, unsafe, or unverifiable. Runtime decision semantics remain exclusively in [the runtime SDD](./guarded-pull-request-approval.md).

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Simply adding an `auto-approve=true` input would make a security-sensitive action appear configured while checks might not wake it, coverage could be advisory, stale approvals might remain valid, and the supplied PAT might be the PR author. Installers need a preview of effective eligibility and a read-only diagnosis after installation. They must know when the feature is active but safely unable to approve, rather than discovering that from silence.

### 2.2 Current behavior — observed, not proposed

1. The [setup/doctor SDD](./setup-configuration-credentials-and-doctor.md) defines a typed setup configuration, immutable forward-only questionnaire, validation, plan, separate setup/workflow PAT collection, backups for changed managed files, and `pass`/`warn`/`fail`/`skipped` doctor checks. Doctor does not change repository configuration.
2. [Setup types](../src/domain/setup.ts), [defaults](../src/application/policies/setup_configuration_defaults.ts), [questionnaire](../src/application/policies/setup_questionnaire_policy.ts), [validation](../src/application/policies/setup_configuration_validation.ts), and [plan](../src/application/policies/setup_configuration_plan.ts) own the current fields/Variables/action inputs. The [workflow catalog](../src/domain/setup_workflow_catalog.ts) selects supplied files; the [workspace adapter](../src/infrastructure/setup_workspace_adapter.ts) and manifest own controlled installation.
3. The supplied [PR analysis](../setup/workflows/copilot_pull_request.yml) and [review-state workflow](../setup/workflows/copilot_pull_request_review_state.yml) are separate. The source PR workflow analyzes bot-authored same-repository code changes; review/metadata events retain bot loop guards. Neither waits for a selected consumer CI workflow to finish.
4. [Authentication docs](../docs/authentication.mdx) require a runtime `PAT` Secret with Pull requests write; the setup PAT is distinct. Existing health diagnostics can validate secrets through a workflow without disclosing secret values.
5. `copilot setup` currently recommends Bugbot severity `low`, dry-run false, telemetry true ([defaults](../src/application/policies/setup_configuration_defaults.ts)); a strict no-suppressed-finding approval gate requires the new setup plan to surface and resolve that mismatch deliberately.

### 2.3 Provider evidence and limits

- GitHub's [`workflow_run` event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) runs a workflow on the default branch after a named producer and can access secrets. It is a safe wakeup only if the observer never executes PR-head content. `check_run` and `check_suite` cannot be the primary trigger for Actions-generated checks ([event reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#check_run)).
- GitHub's [review API](https://docs.github.com/en/rest/pulls/reviews) requires Pull requests write for a fine-grained PAT; [PR authors cannot approve themselves](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request).
- Stale-approval dismissal, last-push approval, and CODEOWNERS are effective branch rules, not setup guesses ([protected branch reference](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)). A limited PAT may be unable to inspect classic protection, so doctor must report `skipped`/unverifiable rather than pass.
- Unknown: a generic green check's internal test/coverage semantics cannot be proved from its name. Setup may validate a known workflow step structurally or require the owner to select and attest an exact producer; it must label those evidence classes honestly.

### 2.4 Retrospective classification

Not applicable: prospective capability. The observed setup/doctor baseline is not being relabeled as implemented approval functionality.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| Setup owner | enable only a viable policy | interactive/non-interactive `copilot setup` | questionnaire, plan, confirmation, backup list |
| Repository administrator | manage branch protection and CI producer | GitHub settings/workflow | doctor report, rules, checks |
| Runtime bot | submit eligible approval | `PAT` Secret in observer | PR review and status card |
| Operator | diagnose missing approval | `copilot doctor`/observer dispatch | ordered checks, Job Summary |
| Maintainer | review risky or bot-authored PR | GitHub PR | recommendation and native review state |

**Configured mode** is `off`, `recommend`, or `guarded` in the versioned policy. **Effective readiness** is the current diagnosis, not a second stored mode. **Producer** is an exact workflow/check identity on the current head. **Setup PAT** is the local operator credential. **Workflow PAT** is the stored bot Secret. **Managed observer** is `copilot_pull_request_approval.yml`, distinct from PR analysis and review-state observation. **Trusted workflow** means code installed on the default branch, not a workflow file read from the PR head.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. `S1` New setup runs MUST default to `recommend`, visibly explain guarded approval's prerequisites, and offer `guarded` and `off` without concealing the choice.
2. `S2` Setup MUST install a bounded, exact event-wakeup and policy contract, with dry-run preview, explicit confirmation, backups, and no secret serialization.
3. `S3` Doctor MUST be read-only with respect to repository configuration, reuse setup validation, and identify one corrective action for every failed or unverifiable prerequisite.
4. `S4` Existing installations MUST remain approval-off until an explicit setup plan installs the versioned policy; runtime and doctor MUST fail closed on malformed/unknown policy.

### 4.2 Non-goals

1. Setup does not edit arbitrary consumer CI workflows silently; numeric coverage reporter integration is a separately reviewed step on the plan.
2. Doctor does not change branch protection, repair the Secret, dismiss reviews, dispatch a release, or approve a PR.
3. Setup cannot guarantee that every future CI run succeeds or every future PR is eligible. Doctor reports prerequisites, not an approval prediction.
4. No free-form shell snippets, arbitrary webhook URLs, branch-rule bypasses, or extra approval identities are configurable.

### 4.3 Non-configurable safety invariants

1. A missing policy Variable means `off`; neither a template fallback nor `--yes` may turn it into `guarded` implicitly at runtime.
2. Setup PAT and workflow PAT stay separate. The setup PAT is never persisted as an approval credential. A workflow PAT must resolve to a stable bot user ID and Pull requests write capability before a native approval can be considered.
3. The observer runs only trusted default-branch code; PR-head checkout, untrusted artifacts as executable input, and arbitrary PR-provided URLs are forbidden.
4. Effective stale-dismissal validation and runtime revalidation cannot be disabled by config. Failure means no native approval, even if setup previously passed.
5. Secret values, raw provider errors, and PR content are absent from plans, backup metadata, doctor reports, and documentation examples.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | Effect |
|---|---|---|---|
| Setup selection | PR automation and Bugbot questions | one approval-policy stage after Bugbot | clear optional default |
| CI/coverage selection | no approval producer map | inspect rules/workflows; ask for exact test/coverage checks | no generic-green inference |
| Plan | files/Variables/Secrets and warnings | add policy digest, producer list, observer file, branch-rule readiness | reviewable safety impact |
| Confirmation | one approved plan | same confirmation; changed observer backed up | no silent overwrite |
| Installation | PR/review workflows | add separate observer, installed only when mode != off | event separation |
| Doctor | credential, file, readiness checks | add named approval checks and actionable results | diagnosable missing approval |
| Upgrade | new Action code may run | missing Variable remains off | no surprise review writes |

## 6. Functional behavior and state model

### Organization reuse draft boundary (issue #538)

An imported policy is a setup proposal, not approval evidence. Reuse clears
test-producer identities, producer attestation, coverage check identity and
numeric reporter identity/attestation before target discovery. The existing
setup-only `allowIncomplete` validation may represent an empty numeric artifact
workflow while the questionnaire collects that target's producer; numeric
bounds and field types still apply. A nonempty unmatched workflow is invalid.
Final installation, parsing and runtime validation remain strict and reject
this incomplete proposal. The companion
[organization reuse specification](./organization-configuration-reuse-and-batch-setup.md)
owns the import journey and its tests.

### 6.1 Setup sequence

`S5` Add a conditional `pull-request-approval` questionnaire stage after `bugbot` and before `projects`. Skip it when `features.pullRequests=false`; set policy `off` in that case. The recommended answers are `recommend`, development target, selected routine branch kinds, distinct linked issue required, fixed protected-path exclusions, and no acceptance of dismissed findings. Setup asks for exact producer tuples and an explicit operator attestation of their App identity and coverage-enforcing step; it does not silently infer coverage from a green workflow. In non-interactive mode missing explicit producer data is an error with no writes, not an invented default. The plan states that a freshly copied observer will not run until committed on the default branch.

For the web presentation, replace raw `name|App ID|workflow` entry with
read-only discovery of *observed GitHub Actions job check runs* linked to
workflow run attempts and source App IDs. Offer 1–8 checkboxes with exact
identities, recency, required-by-branch evidence and links. The operator may
enter an exact tuple manually when discovery is absent or fails. The operator
can explicitly re-run the read-only query twice without restarting setup or
re-entering the PAT; no result means no *accessible observed* run, not proof
that CI is absent. A selected coverage check is one of those entries, not a
second free-text name. Because `coverage.checkName` stores only the name, the
trusted producer list must not contain two checks with the same name; setup
rejects this ambiguity and directs the operator to select one or rename the
jobs. The UI shows exact workflow/App identity and the run link, and calls
branch-required status `not checked` unless inspected separately. Neither
an observed green check nor a workflow file containing `coverage` sets
`producerAttested` or `reporterAttested`: the UI must show what the human
still needs to inspect and confirm. The current observer does not consume
legacy commit statuses as test producers; do not propose them as selectable
equivalents. Private-repository discovery may require conditional setup PAT
`Checks: read` and `Actions: read`, disclosed before PAT creation; refusal
keeps the manual path without falsely identifying an App.

The temporary **setup PAT** MUST NOT require Checks access for `recommend`
installation. Dogfooding [#536](https://github.com/vypdev/copilot/issues/536)
confirmed a 403 and no selectable Checks permission in GitHub's fine-grained
PAT form, consistent with its [documented limitations](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#fine-grained-personal-access-tokens-limitations).
The intent link and final permission audit MUST permit the manual exact-producer
path with Actions read, preserving unverified discovery/readiness diagnostics.
Guarded setup MUST still require the **setup PAT** to have Checks read for
CI-producer discovery. The **workflow PAT** omits Checks in both active modes;
the runtime job-local `GITHUB_TOKEN` reads Check Runs. No new setting or stored schema is added.
The pure permission policy owns this distinction; the final audit continues to
block missing required grants and never accepts a manual permission bypass.

```text
recommend + exact producer input -> operator audit without Checks
-> plan with unverified producer/readiness facts -> recommendation-only install
guarded + missing Checks -> blocked before installation -> use a compatible credential
```

Text equivalent: recommendation setup may install the reviewed exact producer
configuration without claiming discovery or native approval readiness; guarded
setup remains blocked when its Checks capability is unavailable. Runtime
evidence, branch rules, attestations and approval authorization are unchanged.

The setup plan MUST display, in order: configured mode; PR scope and fixed exclusions; selected test/coverage producer names and source IDs; Bugbot review floor and path exclusions; effective branch-rule/stale-dismissal readiness for each selected target; workflow files and event names; runtime PAT identity/permission status; Secret/Variable names only; and a one-line outcome (`can approve after installation`, `installed but recommendation only`, or `setup blocked`). In `guarded`, setup MUST block if the pinned organization PR workflow with `Copilot / Guarded Merge Gate` is absent or untrusted, or if a separate `Copilot / Review` status is still required; it names the rule to repair. `--dry-run` performs no writes and needs no token for local-only preview, marking remote facts `unverified` rather than passing them. `--non-interactive --yes` approves only the complete plan and cannot choose an ambiguous producer or credential.

Both `recommend` and `guarded` MUST include workflow PAT runtime Actions,
Contents, Administration and repository Variables read, plus Pull requests
write for the assessment card. The observer's job-local `GITHUB_TOKEN` reads
Check Runs; the workflow PAT does not need Checks access. In an organization
repository, both repository and organization Variables read are required when
approval assessment or either PR comment Review route is enabled. Runtime
checks the repository Variable first and may need the organization fallback
after a repository 404, regardless of the setup storage choice. An approval-only
installation MUST NOT request
Actions, Contents or Issues write. `off` contributes no approval permissions.
These grants enable the observer's reads and card; only the runtime policy can
authorize a native approval, and `recommend` never does so.
When issue-comment automation handles PR conversations or PR review-comment
automation handles inline comments, every PR Review command first reads the live
approval policy and effective target rules. The branch-rules read uses the
existing repository Metadata grant; the workflow PAT therefore needs
repository Variables read and, for a possible guarded
rerun, Actions write even if setup currently selects `off` or `recommend`.
The approval observer also reads classic branch protection through the
workflow PAT when the live policy permits guarded approval; therefore each
comment route requires repository Administration read for that policy switch.
In an organization repository, organization Variables read is required for
either comment route even if the current policy is repository-scoped or off.
With both comment routes disabled, recommendation mode
retains Actions read and `off` adds no approval grants. Setup audits these
conditional grants before installation; a denied rerun names Actions write.
Administration read remains conditional on release/hotfix orchestration,
approval assessment, or a comment route that can activate guarded approval.
The release 3.20.1 increment verifies both comment routes with setup mode
`off` and the no-route baseline (three permission controls).

### 6.2 Doctor sequence

`S6` Doctor uses a dedicated read-only `ApprovalReadinessUseCase` sharing strict policy validation and source inspection with setup. It produces stable ordered checks:

| Check ID | Fact | `pass` | `warn`/`skipped` | `fail` |
|---|---|---|---|---|
| `approval.policy` | versioned effective Variable, mode and bounds | valid and installed | `off` intentional; remote read unavailable | invalid/unknown/drifted policy |
| `approval.workflow` | managed file on default branch and enabled `workflow_run` producers | exact rendered contract | not yet merged; API unavailable | drift/unsafe trigger/PR checkout |
| `approval.bot` | runtime Secret health, user ID, PR write | reserved for independently verifiable permission evidence | Secret healthy but future write permission unprovable read-only | Secret missing or identity invalid |
| `approval.bot-login` | guarded `COPILOT_BOT_LOGIN` Variable readiness | none; read-only evidence cannot prove future approval | `warn` when configured; `skipped` when remote state is unavailable or policy is off | missing or invalid login in guarded mode |
| `approval.human-ids` | guarded effective `COPILOT_TRUSTED_HUMAN_IDS` Variable | none; operator attestation is still required | `warn` when configured; `skipped` when Variable read access is unavailable or policy is off | missing or invalid human IDs in guarded mode |
| `approval.rules` | effective selected target rules, stale dismissal, no self-required approval Check, strict up-to-date required statuses, pinned organization PR workflow for `guarded`, and no separate required `Copilot / Review` status | readable safe rules on every target; trusted workflow and strict rule verified in `guarded` | `skipped` when facts are incomplete and no inspected rule is known unsafe; no native approval | any inspected target has an unsafe rule, even when another target is unavailable: workflow absent/untrusted, loose status checks, conflicting Review status, stale dismissal missing, or `Copilot / Approval` required |
| `approval.roster-snapshot` | guarded version-1 `.copilot/guarded-human-roster.json` on each protected target branch against the effective Variable | readable and matching on every target | `skipped` when evidence is incomplete and no inspected snapshot is known broken, or policy is off | snapshot missing, malformed, or mismatched on any inspected target, even when another target is unavailable |
| `approval.stale-approval-rule` | guarded stale-review dismissal rule for each selected target | all selected rules readable and present | `skipped` when evidence is incomplete and no inspected target is known to lack the rule, or policy is off | any inspected guarded target lacks the rule, even when another target is unavailable |
| `approval.producers` | exact test/coverage names, App IDs, workflow paths, event wiring | unambiguous | not yet observed/unavailable | nonexistent/duplicate/mismatched producer |
| `approval.bugbot` | review enabled, telemetry complete-capable, `info` floor, dry-run off, ignored-path policy | compatible | PR workflow not installed yet | known incompatible config |
| `approval.overall` | conjunction of prerequisites | guarded viable only with verified evidence | recommendation only / disabled, including unprovable PAT write | unsafe invalid contract |

Checks are independent where possible; a failed setup PAT blocks remote probes as `skipped`, while local schema/file checks still run. `healthy` and exit behavior follow the existing doctor contract: `fail` yields nonzero; `warn` and `skipped` alone do not, but `approval.overall` never says native approval is ready when an input is unknown. Doctor links to the exact workflow, branch rules, CI run, credential-health run, or documentation action when available. It never exposes token values or raw provider prose. Runtime repeats critical checks for every PR, so a previous doctor pass is not authorization.

### 6.3 Installation/retry states

| State | Entered when | Meaning/next action | Recovery |
|---|---|---|---|
| `draft` | questionnaire collecting | no writes; choose exact producers | continue/cancel |
| `planned` | validated preview | files/resources/risks shown; confirm | approve/cancel |
| `installed-pending-default-branch` | local/remote resources written but workflow not on default branch | no event wakeups yet | commit/merge through normal repo process |
| `recommendation-only` | mode `recommend` or guarded prerequisite unknown | no native approvals | fix prerequisite or keep advisory mode |
| `ready` | policy, workflow, PAT, rules, producers, Bugbot pass, including independent live permission evidence | future eligible PRs may be approved; read-only doctor alone does not assert this state | controlled test/recheck |
| `partial` | only some approved setup writes succeed | names of completed and failed resources shown | rerun preserve-existing; backups retained |
| `disabled` | mode `off` | no observer/reviews created by feature | setup to re-enable |

Cancellation before confirmation writes nothing. If a changed managed workflow is not approved for replacement, setup preserves it and cannot claim the new feature installed. A retry compares expected bytes/digests and preserves valid resources; it does not duplicate a workflow, Variable, or Secret. Disabling stops future observations, but does not delete historical approval reviews.

## 7. User-facing configuration

### 7.1 Public contract and defaults

One top-level `pullRequestApproval` object joins `SetupConfiguration`; there is no separate redundant boolean. Setup serializes it as canonical versioned JSON in the non-secret `PR_APPROVAL_POLICY` Repository/Organization Variable and forwards it via `pr-approval-policy` Action input to the dedicated observer. The observer workflow's static `workflow_run.workflows` list is rendered from the selected exact producer **workflow names**, because GitHub workflow event filters cannot be populated from runtime Variables. The default suggested new-install policy is:

```yaml
pullRequestApproval:
  version: 1
  mode: recommend
  targetRoles: [development]
  branchKinds: [feature, bugfix, documentation, chore]
  requireLinkedIssue: true
  additionalExcludedPaths: []
  testChecks:
    - name: CI Check                 # example: selected from this repository, not universal
      sourceAppId: 15368             # example ID; setup verifies on the target repository
      workflowName: CI Check
  producerAttested: false           # change to true only after exact producer and coverage-step verification
  coverage:
    mode: check
    checkName: CI Check             # this repository's CI runs its coverage budget
  allowHumanDismissed: false
  skipWhenHumanApproved: true
```

The YAML is an example of setup config, **not** the runtime Variable representation. A meaningful alternative is the same evidence configuration with `mode: guarded` and `producerAttested: true`, which may post a native review after every runtime gate passes. `mode: off` selects no observer workflow and is the opt-out.

| Field | Type/default | Allowed values/range | Validation and scope |
|---|---|---|---|
| `version` | integer `1` | exactly 1 | unknown version fails closed; repository policy |
| `mode` | enum `recommend` for new setup | `off`, `recommend`, `guarded` | `off` selects no workflow; missing runtime Variable is off |
| `targetRoles` | array `['development']` | unique subset of `development`, `main`, 1–2 | resolved via configured branch names; no arbitrary ref |
| `branchKinds` | array routine kinds | unique nonempty subset of feature/bugfix/documentation/chore | resolve through installed issue workflow profile; no release/hotfix |
| `requireLinkedIssue` | boolean `true` | true/false | false must be explicit in setup plan |
| `additionalExcludedPaths` | `[]` | <=32 rooted globs, each <=120 chars; no negation/traversal | additive only to fixed trust-path exclusions |
| `testChecks` | selected exact tuples | 1–8 unique `(name, sourceAppId, workflowName)` | sourceAppId positive; names <=100 chars; guarded requires at least one |
| `producerAttested` | boolean `false` | true/false | guarded requires explicit operator confirmation of exact check/App/workflow and a coverage-enforcing CI step; runtime still verifies current-head evidence |
| `coverage.mode` | `check` | `check`, `numeric` | selected exact coverage producer required |
| `coverage.checkName` | selected check | one `testChecks` entry or separate exact trusted check | must be success on current head |
| `coverage.minDiffPercent` | absent | integer 0–100 only for `numeric` | not accepted with `check`; no inferred percentage |
| `coverage.artifactWorkflowName` | absent | exact installed workflow for numeric mode | path/run/head/base and artifact schema validated |
| `coverage.reporterAttested` | absent | boolean in numeric mode | guarded numeric mode requires explicit confirmation that the reporter is installed in trusted CI |
| `allowHumanDismissed` | boolean `false` | true/false | only verified human dismissals; unknown remains blocking |
| `skipWhenHumanApproved` | boolean `true` | true/false | avoids redundant bot review |

Total serialized policy <= 16 KiB; unknown keys, duplicates, malformed globs, conflicting mode/coverage fields, or source identities fail validation. Names are exact, not regex/wildcards. The fixed exclusions at least include `.github/workflows/**`, `.github/actions/**`, `.copilot/**`, `setup/workflows/**`, `action.yml`, `CODEOWNERS`, and approval-policy/observer implementation paths; setup exposes them in the plan but cannot remove them. Policy is reread for each observer invocation and fingerprinted before mutation. Repository Variables override accessible Organization Variables per existing GitHub precedence; setup config file defaults/explicit values are applied before the interactive questionnaire, while direct workflow input overrides are **not** allowed for this high-risk policy. The current `actionInputs` escape hatch MUST reject `pr-approval-policy` overrides.

### 7.2 Cross-field rules and coverage evidence

`S7` `guarded` requires PR automation, Bugbot enabled, `bugbot-dry-run=false`, telemetry enabled, severity `info`, complete review-capable workflow, at least one exact test check, a declared coverage producer, and explicit producer attestation. New setup suggests `info` Bugbot severity to make recommendation evidence complete; an explicitly configured weaker severity is never silently rewritten. The plan calls out the increase in low-severity review comments. Numeric guarded mode additionally requires an installed-reporter attestation and a live current-PR artifact before approval. If `ai-ignore-files` hides any changed code path not in a fixed/safely declared generated-only exemption, runtime withholds approval even if setup is otherwise valid.

For `coverage.mode=check`, setup either structurally verifies a selected trusted workflow job contains a coverage-enforcing step (for this repository `test:coverage` and its budget validation) or requires a clearly labeled operator attestation of that **exact** check/workflow/source. It does not invent a percentage or consider an advisory upload a gate. For `numeric`, a trusted CI workflow must publish one `copilot-diff-coverage-v1` artifact containing a <=16 KiB `copilot-diff-coverage.json` file from a successful run for the same PR/head/base; the strict data schema, math, and failure behavior are in [runtime section 7](./guarded-pull-request-approval.md#7-user-facing-configuration). Setup does not fetch arbitrary URLs or install a reporter into an unmanaged CI file without preview/approval. Numeric mode with no installed reporter is invalid for guarded mode; `recommend` may retain it as a visible unverified prerequisite.

### 7.3 Persistence and migration

`S8` Config-file schema, setup plan, Repository/Organization Variable, Action input, generated workflow, doctor reader, and runtime parser share one versioned policy codec. Setup writes the Variable after validated file/resource decisions; if remote writes fail, it reports exactly which effects remain. No policy Secret is added. For an existing repository with no Variable, runtime remains `off`; a new setup plan proposes `recommend`, offers guarded explicitly, and previews the new Variable and observer. If an old unmanaged observer file exists, setup treats it as unmanaged/changed and requires explicit approval/backup. Disabling sets policy `off` and proposes retiring only setup-owned observer files with backup under the existing manifest contract; it does not delete native reviews. Unknown future versions fail closed, not best-effort parse. No unbounded compatibility alias is introduced.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Boundary | Owns | Must not own/import |
|---|---|---|
| Domain | strict versioned `PullRequestApprovalPolicy`, exact producer identities, protected exclusions | Octokit, terminal, YAML |
| Pure application policies | defaults, validation, canonical serialization, plan diff, doctor check projection | prompts, credentials, provider DTOs |
| Application use cases | questionnaire transition, setup plan, read-only approval readiness diagnosis | filesystem/provider mutation in doctor |
| Semantic ports | branch-rule/workflow/check/credential identity queries; managed file comparison/provisioning | raw REST URLs and tokens |
| GitHub/workspace adapters | scope-aware remote reads, health dispatch, rendered workflow, backups/manifest | risk/approval decisions |
| CLI/composition | flags and bound ports; one locale catalog per doctor report | duplicate validation/implicit defaults |
| Presentation | setup plan and doctor view models; localized messages | mutation authority |

```mermaid
flowchart LR
  C[Setup config and answers] --> P[Validated approval policy]
  P --> S[Setup plan and managed workflow renderer]
  P --> D[Read-only doctor readiness use case]
  G[Bound GitHub/workspace adapters] --> S
  G --> D
  S --> R[Variable, backed-up workflow, manifest]
  D --> V[Ordered diagnostic report]
```

Text equivalent: one pure versioned policy feeds both setup's provisionable plan and doctor's read-only inspection; bound adapters provide remote facts, while only setup receives mutation ports. Runtime consumes the same codec but owns per-PR eligibility and approval.

### 8.2 Trust and installed workflow contract

- Extend `SetupConfiguration`, defaults, questionnaire, validation, plan, source-action input schema, `setup_workflow_catalog`, workflow asset renderer, manifest comparison/backup path, and doctor composition. The new workflow is generated from a bounded template: only exact escaped workflow names fill its `workflow_run.workflows` list; no user-provided YAML, expression, shell, URL, or arbitrary Action reference can enter it.
- Wake on `workflow_run: completed` for the supplied `Copilot - Pull Request` analysis workflow plus each selected test/coverage workflow (deduplicate, max eight total), and `workflow_dispatch` with a positive PR number for authorized manual recheck. Manual dispatch verifies the actor's repository permission. A completion event resolves only bound same-repository PRs by validated number or exact-head lookup, then queries **all** current PR evidence; the triggering run's conclusion is not itself the approval decision. Ambiguous or absent PR association is a safe skip with a diagnostic. If a selected external non-Actions status has no supported completion bridge, setup reports that automatic reevaluation is unavailable and guarded mode cannot claim fully automatic approval until a supported producer or explicit integration is installed.
- Place the observer on the default branch with a distinct fixed name and repository-wide concurrency group, so associated and SHA-only wakeups for one PR cannot race. The source repository's installed test workflow checks out exactly `github.sha` (the trusted default-branch revision) and runs the local bundled Action; local setup and doctor compare it to `setup/source-workflows/copilot_pull_request_approval.yml` and preserve it rather than replacing it with the consumer template. Distributed workflows use the published Action reference and must be retested after release. Neither observer checks out PR head, invokes an agent, nor executes artifacts. Supply `PAT` only to the bound approval adapter. Do not share the normal PR analysis concurrency group or Check name.
- The status card and native approval events must not wake full PR analysis or recursively approve. Retain bot-actor guards for `pull_request_review`; add only the narrow analysis-only bot-actor exception described in the runtime SDD for code-change PR events. `workflow_run` itself does not assume that a bot-authored PR can be approved.
- Doctor reads branch rules using the same effective ruleset/classic aggregation approach as [merge queue readiness](./merge-queue-readiness.md), with a separate approval-specific projection. It must not reuse a `merge_queue` producer attestation as evidence of stale-approval configuration.

### 8.3 Executable architecture constraints

AST tests reject provider imports in the policy/doctor layers and mutation-port injection into doctor. Schema tests cover every public field, precedence, size, unknown version, and direct Action override rejection. Workflow validators parse installed and distributed YAML to enforce event list, exact generated names, no checkout/head code/agent/cache, no `pull_request_target`, narrow job permissions, fixed check names, and parity with the selected plan. File/manifest tests verify backup-before-replace, disable retirement, and no unmanaged overwrite. Documentation fixtures must match the codec and generated workflow examples.

## 9. UI/UX and content contract

### 9.1 Setup plan and doctor hierarchy

The beginner-facing web card explains `recommend`, `guarded`, and `off` in
terms of whether Copilot only advises or can submit a native approval. For
each producer it shows the exact job, workflow, App, and evidence link before
requesting attestation. Coverage mode explains `check` as CI-enforced pass/fail
and `numeric` as the reviewed `copilot-diff-coverage-v1` artifact plus a
threshold. All these instructions are localized in the four supported web setup
catalogs (English, Spanish, French, and Portuguese) defined by the local-web SDD; stable producer names, IDs, workflow names, and
policy values are never translated. A blocked result must identify the
failed prerequisite and mutation facts in the browser, not only in terminal
output. See [local web setup assistant](./local-web-setup-assistant.md#93-first-time-comprehension-and-progressive-disclosure).

Setup's first view says what will be enabled, which PRs could receive a native review, and which prerequisites remain. It then shows changed files/Variables/Secret names, one confirmation, and technical details. Doctor's first line says whether native approvals can occur now; each check has stable ID, status, safe evidence, one action, and a link. Setup stays in English while creating the repository profile; doctor uses `repository-locale` (reviewed English/Spanish, complete dynamic catalog or atomic English fallback), consistent with [existing setup/doctor behavior](./setup-configuration-credentials-and-doctor.md).

Representative plan/doctor content, with examples rather than fixed repository names:

```text
Pending — Inspecting PR checks and branch rules. No changes have been made.
Selected: guarded approval for human-authored feature/bugfix/docs/chore PRs into develop.
Next: choose the exact CI check that enforces coverage.
```

```text
Action required — Two checks could be the test producer: CI Check and Unit Tests.
Choose one exact workflow/check pair. Setup will not infer a producer from a name.
No files or GitHub resources have been changed.
```

```text
Blocked — Guarded approval cannot be enabled for develop: stale approvals are not dismissed.
Enable dismissal in branch protection/rulesets, or select recommend/off.
The planned workflow and Variable remain unapplied. Inspect: Settings → Rules.
```

```text
Blocked — Guarded approval cannot issue a native review for master: the trusted PR workflow is not required by that branch.
Require the pinned organization PR workflow with Copilot / Guarded Merge Gate, then rerun copilot doctor and the observer; or use recommend.
Any earlier native approval remains visible for an authorized maintainer to assess.
```

```text
Partial — The policy Variable was updated, but copilot_pull_request_approval.yml was not replaced.
Native approval remains unavailable because the default-branch workflow is not installed.
Rerun setup after reviewing the backed-up file; the Variable is retained.
```

```text
Complete — Guarded approval is installed and doctor found its prerequisites healthy.
Future eligible human-authored PRs can receive one bot approval after CI and Bugbot finish.
No current PR was approved during setup. Review: installed workflow and approval policy.
```

For doctor, show `pass`, `warn`, `fail`, and `skipped` text alongside semantic meaning; do not rely on color/emoji. At narrow widths, render vertically, not a wide table. Use descriptive GitHub links and one primary action. Localize human prose but not stable check IDs, config keys, workflow filenames, SHA, or source IDs. Sanitize remote rule/workflow/error text, paths, Markdown, mentions, and URLs. Secret values never appear, including in dry-run or failure output.

### 9.2 PR and notification relation

For #1140, guarded readiness additionally requires an effective organization rule that requires the supplied PR workflow at a pinned reviewed `master` ancestor. For every mergeable open-PR event, the pinned workflow must contain its terminal merge gate. Its checkout source is its own workflow commit or the exact gate commit fixed in the distributed template; a moving release tag cannot qualify. The ruleset runs `opened`, `synchronize` and `reopened` events; a closed PR cannot merge and the gate job skips that lifecycle event. A lone App-pinned `Copilot / Review` status is insufficient because GitHub may accept neutral or skipped conclusions. Setup and doctor report a named failure when the rule, source commit, or terminal job cannot be verified. The distributed source pin is a release candidate while this PR is unmerged. Setup and doctor must fail closed until the exact pin is an ancestor of reviewed `master` and the released package contains it; local checks and a candidate PR Review do not establish rollout readiness. The rule and same-head rerun behavior remain subject to the live C14–C17 acceptance in the runtime SDD; a local pass does not imply guarded rollout readiness.

For #1285, guarded readiness also fails while a separate `Copilot / Review` status remains required. An absent Review Check can block a legitimate fork or bot-authored human-review path, while a present neutral or skipped conclusion can satisfy that separate required status. The authenticated Review Check remains mandatory evidence for native approval, but only the pinned workflow gate is the merge authority. The installed PR workflow analyzes bot-authored same-repository events, using only supported `opened`, `reopened` and `synchronize` required-workflow events, and uses a read-only human-decision gate for authenticated forks without an active bot approval. A different valid workflow filename containing spaces does not make the pinned source ambiguous; a malformed path does. Setup and doctor must not claim rollout readiness from these local controls alone.

The [runtime SDD](./guarded-pull-request-approval.md#9-uiux-and-content-contract) owns the one PR card/native review/Check content. Setup and doctor do not create PR comments or approvals. The plan names the `Copilot / Approval` Check as supplemental and warns not to make it a prerequisite of itself. At most one setup confirmation and one ordered doctor report appear per CLI invocation; there is no per-check comment spam.

## 10. Failure, recovery, and cleanup

| Condition | User impact | Retained facts | Automatic retry | Required action | Cleanup |
|---|---|---|---|---|---|
| ambiguous test/coverage producer | setup cannot install guarded policy | config/preview | no | choose exact producer or recommend/off | no writes |
| stale-dismissal absent | native approval unsafe | plan/config | runtime always blocks | enable rule or choose recommend/off | no bypass |
| PAT health unavailable | bot identity/permission unknown | Secret name and existing resources | next doctor | run health/check access | no value leak |
| observer not on default branch | no automatic wakeups | copied file and Variable | after normal merge | commit/merge file; rerun doctor | no duplicate file |
| workflow file changed/unmanaged | possible unsafe drift | original file and backup | rerun after approval | inspect diff/approve replacement | backup retained |
| remote Variable succeeds, file fails | partial installation | Variable name/value digest only | preserve-existing retry | correct file issue, rerun | no silent rollback |
| unknown policy version | no native approval | raw Variable untouched | after config fix | rerun setup with supported version | no best-effort parse |
| external producer never emits wakeup | no automatic reassessment | valid CI/check evidence | manual dispatch | install supported bridge or recheck | no poll loop |

`S9` Errors follow impact → cause → action → retained state. A retry preserves successful resources and names remaining work; it does not claim installation complete because a Variable exists. Doctor never repairs state. Disabling keeps GitHub review history and may retire only setup-owned workflow files after approved backup, under existing setup cleanup rules.

## 11. Security, permissions, and privacy

The setup PAT reads repository metadata, exact workflow files, effective branch rules, and resource scopes; its existing write privileges are used only after plan confirmation. Where classic protection inspection requires Administration read, setup/doctor request only that permission and clearly mark an unreadable rule as unverifiable. The workflow PAT is stored as `PAT`, identified through metadata or a credential-health run, and needs Pull requests write for the assessment card in either active mode and for native approval only in guarded mode, plus the necessary read access listed in section 6.1. No new Administration write, Secret readback, second token, or external network endpoint is required. The observer's `GITHUB_TOKEN` is read-only except any narrowly isolated Check publication permission; approval is through the bound PAT adapter.

Do not echo raw PAT, auth headers, arbitrary provider responses, PR titles/bodies, artifact content, or signed download URLs. Setup-generated YAML contains only validated workflow names and an immutable reviewed Action revision or package digest. Numeric coverage data is parsed in the trusted observer as bounded, non-executable data. An untrusted PR that changes workflow/setup/policy files is excluded from native approval, and those PR files never supply the running observer. See [GitHub secure-use guidance](https://docs.github.com/en/actions/reference/security/secure-use) for the privileged `workflow_run` boundary.

## 12. Observability and operational UX

Setup records a policy digest, selected resource names, producer identities, effective rule summaries, file decisions, and confirmation result without secrets. Doctor emits ordered `approval.*` checks and `approval.overall`, including dependency blockers and a stable reason code. Credential-health output identifies bot user ID/login and permission capability only, never Secret values. Workflow run names distinguish approval observation from PR analysis/review-state/merge-queue runs; the observer Job Summary gives exact PR/head, wakeup, evidence wait/block reason, and recheck action. Metrics aggregate install modes and doctor reasons without repository content. No background polling, repeated status comments, or silent success on unknown remote state.

## 13. Compatibility, migration, rollout, and rollback

`S10` There is no implicit migration of existing repositories: `PR_APPROVAL_POLICY` absent means off. A new setup version proposes the Variable and observer in its visible plan; new installs default to recommendation-only. Setup must not overwrite user-owned workflow files or reinterpret removed/unknown keys. Once installed, a policy-version change requires setup migration and backup rather than runtime guessing. The default `recommend` stage precedes guarded rollout in controlled repositories; live permission, branch-rule, and event-order evidence is required before the SDD status becomes Implemented. Rollback uses `mode: off` and, if desired, approved retirement of setup-owned observer workflow; already submitted GitHub approvals are historical and remain for human assessment. Reverting the Action alone must not cause an older binary to misread the new policy as another setting.

## 14. Testing strategy and numeric budget

The minimum **94 distinct setup/doctor cases** is derived from config safety, generated workflow privileges, secret identity, partial multi-resource installation, and diagnosis drift. Within that minimum, five recommendation-mode cases cover approval-only grants, repository evidence reads, selected organization capabilities, a per-variable scope override, and a preserved inherited policy. Six guarded setup cases distinguish unreadable rules, stale approvals, an approval-check cycle, a separate required `Copilot / Review` status, an absent required guarded workflow, and an untrusted workflow source. A separate Review status conflicts with the protected gate; it is not a substitute for the required workflow. The runtime SDD now requires **197 distinct base cases** in separate areas; with no shared case identities, the combined base implementation floor is **291** before separately stated incremental budgets.

Incremental budget for #536: **8 distinct regression cases**, comprising six
pure-policy cases (`off`, `recommend`, `guarded` for intent URLs and final grants)
and two application audit cases replaying an operator PAT with unavailable
Checks access. Recommendation succeeds; guarded remains blocked without a
confirmation bypass. Existing runtime permission and localized permission-copy
fixtures MUST continue to pass. Live evidence uses the one-day platform setup
PAT and an explicit exact-producer configuration, records only sanitized
capability outcomes, and distinguishes installation from default-branch/runtime
readiness. Existing coverage thresholds remain in force.

| Area | Minimum cases | Required risk cases |
|---|---:|---|
| Domain/defaults/codec/validation | 25 | every field/bound, absent/unknown version, invalid combinations, precedence, explicit vs default severity; recommend-mode permissions and scope parity |
| Questionnaire/plan/install/replay | 20 | interactive/non-interactive, ambiguous producer, cancel, backup, partial Variable/file, disable retirement; six distinct unsafe branch-rule causes block guarded setup with specific actions |
| Doctor/adapters | 16 | all seven checks, blockedBy, PAT/rule permission denial, identity, source mismatch, no mutation |
| Workflow/render/schema/architecture | 14 | exact static workflow names, safe escaping, default-branch trigger, no PR checkout/agent/cache, package parity |
| CLI UX/localization/sanitization | 8 | five states, narrow width, en/es/dynamic fallback, hostile diagnostics, secret masking |
| Integration/security/migration | 11 | fresh vs upgrade, same bot author, producer order, numeric reporter missing, rollback, live-shaped fixtures |
| **Total** | **94** | no double counting |

Keep global 90% lines/statements, 88% functions, and 82% branches. New config codec, validation, workflow renderer, and doctor result policies MUST achieve 100% statements/branches/functions/lines; changed setup/doctor application modules MUST meet 95% lines/statements and 90% branches/functions. Use temporary workspaces, fake terminal/GitHub/health ports, deterministic IDs/clocks, no real waits or live services. YAML and manifest tests parse structure and compare exact expected outputs. Golden plan/report fixtures require semantic assertions, not snapshots alone. Manual evidence covers interactive confirmation/cancel, 80-column terminal, masked Secret prompt, real branch-rule permissions, fresh default-branch installation, and controlled `workflow_run` producer-order inversions.

## 15. Documentation and discoverability

| Audience | Artifact/page | Required content | Validation/navigation |
|---|---|---|---|
| New user | `docs/how-to-use.mdx`, `docs/quick-start.mdx`, `docs/features.mdx` | recommendation default, guarded opt-in, first PR flow, no self-approval/no auto-merge | route/index/link check |
| Setup owner | `docs/configuration.mdx`, `docs/configuration-checklist.mdx`, `docs/pull-requests/configuration.mdx` | every field/default/bound, policy Variable, producer examples, numeric artifact integration, mode alternative | examples compiled against codec fixtures |
| Security/CI owner | `docs/authentication.mdx`, `docs/pull-requests/workflow-setup.mdx` | PAT separation/permissions, default-branch observer, `workflow_run` and fork boundaries, stale rules | workflow YAML contract fixture |
| Operator | new approval troubleshooting page and `docs/security-operations/operations/troubleshooting.mdx` | doctor IDs, blocked/skipped/partial recovery, rerun, rollback, retained reviews | decision-tree/link tests |
| Contributor | `docs/development/architecture.mdx`, both SDDs | pure policy, setup/doctor/runtime ownership and trust boundary | dependency/architecture checks |

Documentation must explain that `CI Check` and source App ID in examples are repository-specific, not magic defaults. The normal path and flow diagram precede advanced config/recovery. Navigation registrations and links are part of delivery. The shipped workflow template, config example, and docs are validated against the same fixtures.

## 16. Acceptance scenarios

1. `S1`: Given a fresh interactive setup with unique inspectable CI/coverage producer and compatible Bugbot, the proposal shows `recommend` mode, exact producer, `info` review floor, observer file, Variable, branch-rule readiness, and one confirmation before writes. Switching to `guarded` requires an explicit answer and producer attestation.
2. `S1`: Given explicit `recommend` or `off`, setup does not submit approvals; `off` selects no observer, while `recommend` retains assessments.
3. `S2`: Given two plausible producers, setup asks the user to choose; non-interactive setup without a choice fails before writes even with `--yes`.
4. `S2`: Given cancellation or declined changed-workflow replacement, no unapproved file/remote resource is overwritten and backup/retained state is named.
5. `S2/S7`: Given a selected coverage check whose Codecov upload is advisory, setup does not claim a numeric threshold; numeric mode needs a valid trusted reporter.
6. `S3`: Given doctor with valid policy, readable rules, and matching workflows, ordered checks identify verified prerequisites; PAT write permission remains an explicit warning because read-only diagnosis cannot prove a future review mutation. Doctor never approves a current PR.
7. `S3`: Given invalid PAT, missing default-branch workflow, disabled stale dismissal, or missing producer, doctor names each condition and a concrete fix; no mutation port is called.
8. `S4/S8/S10`: Given an upgraded repository without `PR_APPROVAL_POLICY`, runtime remains off; fresh setup proposes `recommend` and offers guarded explicitly, without silently backfilling approvals or old PR cards.
9. `S5`: Given `features.pullRequests=false`, the approval stage is skipped and no observer/Variable that claims guarded operation is installed.
10. `S6`: Given remote API denial, local doctor checks still run, dependent remote checks are `skipped`, and overall never claims readiness.
11. `S7`: Given explicit `bugbot-severity=low` and guarded mode, setup reports the conflict and requires a choice rather than silently raising review severity.
12. `S9`: Given Variable write success but workflow copy failure, setup reports partial retained state; a retry preserves the Variable, backs up only approved changed files, and converges.
13. Given hostile workflow names, policy JSON, provider error text, or PR payload, generated YAML cannot inject an expression/command, and plan/doctor never expose raw tokens or unsafe links.
14. Given English, Spanish, or invalid dynamic locale, doctor emits one complete catalog with stable IDs and no mixed-language fallback or color-only signal.
15. Given selected CI and Bugbot producer completions in either order, the observer is awakened after each, queries all current evidence, and can approve only after the final required fact; `check_run` is not relied upon.
16. Given the approval Check is configured as required, setup and doctor report the dependency cycle and runtime posts no approval.
17. Given recommend mode with other runtime routes disabled, setup requests the observer's evidence reads and assessment-card PR write, without Actions/Contents/Issues write. In an organization repository, both repository and organization Variables read remain necessary for runtime fallback even if setup stores the policy in the repository. Off mode without comment Review routes does not request approval grants. Recommendation mode never submits a native approval.
18. Given a fine-grained operator PAT without Checks API access and an explicitly selected valid producer tuple, recommendation setup's intent link and final audit do not request Checks; the plan retains unverified producer/readiness facts and no native approval is authorized. Guarded setup with that same missing capability is blocked. The stored bot PAT still needs all runtime evidence permissions in both active modes. Authentication documentation explains the supported manual path and compatible-credential recovery.

## 17. Requirements traceability

| Requirement | Policy/use case/adapter/presentation | Test/evidence | Documentation |
|---|---|---|---|
| `S1/S5`, default and stage | defaults + questionnaire policy | wizard/default/explicit-choice cases | quick start/configuration |
| `S2/S8`, managed install | plan/codec/workflow renderer/workspace adapter | cancel/backup/partial/YAML/manifest fixtures | workflow setup/upgrade |
| `S3/S6`, read-only diagnosis | approval readiness use case + doctor report policy | seven-check/mutation-denial cases | troubleshooting |
| `S4/S10`, safe migration | runtime missing-policy default + setup plan | absent/unknown config and upgrade fixtures | upgrade/configuration |
| `S7`, evidence prerequisites | pure validation + remote producer queries | severity/coverage/source/rule matrix | auth/configuration |
| `S9`, partial truth | setup provisioning workflow + presenter | Variable/file failure/replay tests | recovery guide |
| observer trust | workflow catalog/renderer + composition | parsed YAML, AST/security, live event order | security/architecture |
| locale/noise | plan and doctor view models | en/es/fallback, narrow/golden fixtures | CLI/doctor docs |

## 18. Implementation sequence

1. Ratify both SDDs and the default scope, then add catalog entry and failing schema/workflow fixtures.
2. Implement the versioned policy codec/defaults/validation/questionnaire/plan; add explicit producer selection and severity conflict behavior.
3. Add bounded managed observer rendering, workflow catalog selection, file comparison/backups/manifest and strict Action input/Variable mapping.
4. Add read-only doctor queries and stable checks, extend credential-health with bot identity/permission status without exposing Secret values.
5. Implement runtime decision and approval use case from [the runtime SDD](./guarded-pull-request-approval.md); wire the narrow bot-actor PR analysis exception and loop guards.
6. Add setup/doctor/PR presentation and all documentation together with fixtures; run workflow, architecture, package, docs, and specification validation.
7. Capture controlled installation, default-branch event, branch-rule, human/bot PR, and rollback evidence; update both SDDs/catalog only when implementation is verified.

## 19. Definition of Done

- [ ] Every `S1`–`S10` and normative requirement has observable acceptance and traceability.
- [ ] New setup defaults to recommendation-only for fresh installations; guarded requires explicit attestation, existing missing-policy installations remain off, and invalid config fails closed.
- [ ] Setup's workflow/Variable/Secret plan, confirmation, backup, retry, disable, and partial states are proven; doctor has no repository mutation port.
- [ ] At least 94 distinct setup/doctor cases and stated coverage thresholds pass, in addition to the runtime SDD's separate 197 base cases.
- [ ] Workflow event, default-branch trust, no PR-head execution, PAT separation, strict producer identity, and effective stale-rule checks pass automated and controlled live evidence.
- [ ] Pending, action-required, blocked, partial, and complete setup/doctor UX is localized, accessible, narrow-width readable, sanitized, and secret-free.
- [ ] User/setup/operator/security/contributor documentation, navigation, examples, and migration/rollback instructions are implemented and validated.
- [ ] `pnpm run generate:specifications` and `pnpm run validate:specifications` pass; implementation also passes test/coverage, lint, workflow, architecture, docs, build, and package gates.
- [ ] No readiness-blocking decision remains and both SDD statuses reflect verified implementation, not intent.

## 20. References and decisions

- Primary sources: [GitHub reviews API](https://docs.github.com/en/rest/pulls/reviews), [Actions events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), [secure workflow use](https://docs.github.com/en/actions/reference/security/secure-use), [protected branch rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
- Related repository specs: [runtime approval](./guarded-pull-request-approval.md), [setup/doctor baseline](./setup-configuration-credentials-and-doctor.md), [PR lifecycle](./pull-request-lifecycle-and-enrichment.md), [Bugbot reconciliation](./bugbot-review-state-reconciliation.md), [merge queue readiness](./merge-queue-readiness.md).
- Decision: one mode field, one versioned non-secret Variable, one generated trusted observer, exact selected producer identities, and no default-on migration. Rejected: arbitrary YAML injection, a simple `auto-approve=true`, silent CI selection, treating advisory Codecov upload as a numeric gate, and automatic branch-rule changes by doctor.
- Follow-up outside scope: automatic merge and generic external status webhooks. The documented manual recheck remains the recovery route for a producer without a supported completion bridge.

### Guarded bot identity setup prerequisite — #1284 (2026-12-22)

The required terminal gate needs `COPILOT_BOT_LOGIN` to identify the runtime PAT bot even for a human-authored PR. A repository Variable takes precedence over an organization Variable. Setup validates the effective login's bounded GitHub format using readable Variable inventories; an unreadable repository inventory cannot be replaced by an organization guess. Non-preview guarded setup stops before plan confirmation or writes when the value is absent, invalid or its Variable inventory is unreadable. Preview reports the missing prerequisite. Doctor adds `approval.bot-login` in guarded mode, reports `fail` for absent/invalid and `skipped` for unreadable, and names the exact Variable to repair in English or Spanish. A syntactically valid value reports `warn`, because setup cannot read the runtime PAT Secret or prove its account identity; it directs the operator to a protected live PR run before rollout. The existing `approval.bot` PAT check remains separate and cannot prove future write permission from a read-only query. On a same-repository PR path, the runtime compares the configured login with the authenticated workflow PAT user when guarded mode is effective; mismatch or unreadable policy stops before analysis. The terminal gate also resolves the configured bot ID and fails closed when that identity is unavailable. Recommend and off retain their existing defaults and allow a configured bot actor distinct from the PAT owner without PR lifecycle mutation.

The source PR workflow also admits bot-triggered `opened`, `reopened` or `synchronize` events on human-authored same-repository PRs to the analysis-only route. It may publish the bounded Review evidence and status card; it must not enter issue, branch, title, description or approval mutation. Forks, malformed payloads and unrelated bot events remain excluded. The summary describes a bot-triggered review-only run without claiming that a human-authored PR can never receive a later native approval. The runtime SDD's C53–C56 add four distinct controls: event admission and isolation (2), Variable precedence and unreadability (1), and setup/doctor blockage with localized repair (1). Existing 92 setup/doctor controls and all protected live canaries remain mandatory. No new Secret, policy mode, model or runner is introduced. Acceptance requires focused tests, the complete hook, documentation and spec validators, final-SHA CI/coverage/Review, then live protected-workflow evidence before rollout.

A later configured-bot `closed` PR event must stop before the normal lifecycle route even when the configured login differs from the PAT owner. For an unreadable effective bot-login Variable or human-review rule, doctor must describe unavailable evidence and direct the operator to restore read access before proposing any configuration or protection change. The same applies to unreadable branch-rule evidence. These are incremental guarded controls C68–C70 in the runtime SDD; the historical 92-case setup/doctor baseline remains unchanged.

### Effective human review rule and workflow source — #1284 (2026-12-22)

Guarded setup requires a readable effective ruleset pull-request rule that requires at least one approval and enables stale-review dismissal. Doctor reports a separate `approval.stale-approval-rule` blocker when the rule is missing or unreadable; this check confirms branch enforcement, not the identity of a reviewer; `off` does not require this rule. This is a prerequisite for the protected terminal gate on fork and bot-authored PRs, because dismissal of the only qualifying human approval must still block native merge after an earlier gate success. A classic-only rule is not positive evidence for the Metadata-read terminal gate. [GitHub requires Administration read for the classic branch-protection endpoint](https://docs.github.com/en/rest/branches/branch-protection#get-branch-protection), which the protected gate job does not receive. Setup preview remains non-mutating and reports the blocker. The bot login uses the bounded GitHub format with no consecutive hyphens. The pinned source workflow must subscribe exactly to the supported pull-request activities and reject a `ready_for_review` activity even when the file otherwise has a valid gate. The runtime SDD adds C57–C59 for the human-rule, trigger-source and login-format boundaries. The previous `d28655fabe` failed Review and incomplete Codecov result remain negative evidence; full final-SHA verification and live canaries remain required before guarded rollout.

The doctor check above reports only the existence of a branch rule with a positive approval count and stale-review dismissal. Its passing message explicitly says it does not prove a human approved a PR. For a human-authored PR, guarded autoapproval is intentional after the exact-head CI, coverage, Bugbot Review and protected gate succeed; the bot's own approval can satisfy that branch count. For a fork or bot-authored PR, the terminal gate separately verifies a current-head, eligible human approval and blocks on missing or unreadable evidence. These paths must not be collapsed into a universal human-review requirement, which would disable the advertised autoapproval mode. The check ID and English/Spanish doctor copy now say `stale-approval-rule` instead of `human-rule` to avoid an incorrect operator conclusion.

### Trusted gate source correction — #1284 (2026-12-26)

Review on `987deb5609c01d1c65cc46003e6093247c55f9bd` failed with four findings after exact-head CI and public Codecov diff coverage passed; the dependent guarded gate also failed. The distributed template still pinned `6185ba5ee3b7bc4169a31b463e1a0f9558aeec4f`, which predates the verified bot-identity gate fix. The replacement pin `987deb5609c01d1c65cc46003e6093247c55f9bd` contains that fix but is not yet a reviewed `master` ancestor. A failing-first setup-C93 regression showed that checking only the required workflow commit allowed a consumer template to select a gate commit outside reviewed `master`. Source provenance now checks both revisions. Setup and doctor must remain blocked until promotion to `master`; no current rollout qualification is claimed. The ruleset supports `opened`, `synchronize` and `reopened` PR activities, so the closed-event skip does not grant an open PR a passing gate. This is the documented GitHub ruleset behavior: https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules#supported-ruleset-workflow-events. The source and template comments now describe that boundary. These findings and the failed gate remain negative evidence; a new exact-head Review and gate are required.

Review on `73477b53b22c38c336534303c0d6c0d90d365bba` failed after CI and public diff coverage passed. Its setup finding exposed an obsolete five-case inventory: a separately required `Copilot / Review` status is a conflict, while absence of the pinned required workflow and an untrusted workflow source are distinct blockers. The six existing guarded setup controls are now named separately in the current 94-case floor, with the questionnaire/plan area increased by one. This does not rewrite the historical 92-case baseline or qualify a guarded rollout. The other finding and its C117 correction are recorded in the runtime SDD. A new exact-head Review and gate remain mandatory.

### Human identity roster prerequisite — #1302 (2026-12-27)

A guarded installation MUST read the effective GitHub Actions Variable `COPILOT_TRUSTED_HUMAN_IDS` before plan confirmation. A repository value overrides the organization value; unreadable repository inventory cannot be replaced with an organization guess. The value uses unique positive numeric GitHub account IDs, with a nonempty bound of 100 IDs and 4096 characters. Setup validates syntax, not whether an account is human; the operator attests that fact and excludes accounts used for automation. A non-preview plan stops with a specific named prerequisite when the value is absent, invalid or unreadable. Preview presents `approval.human-ids` as a blocker or warning with a concrete repair. Doctor includes the same stable check in English and Spanish: `fail` for missing/invalid, `skipped` for unreadable, `warn` for valid syntax with human operation still unverified. `off` and `recommend` do not require the list.

Example operator flow: set the per-project repository Variable to the IDs of maintainers who may author autoapprovable PRs or review bot/fork PRs; run `copilot doctor`; inspect the named `approval.human-ids` result; run a protected same-repository and bot/fork canary; then monitor exact-head Review and Approval checks. The Job Summary says `human-roster-unverified` with the exact Variable name when runtime cannot trust the list. A roster change requires auditing old approvals and a fresh protected workflow attempt, because changing an Actions Variable cannot retract an earlier native GitHub review.

This amendment adds **at least 9 distinct setup/doctor/workflow cases**: repository override, organization fallback, unreadable repository inventory, missing organization value, malformed list, non-preview rejection, preview diagnosis, doctor blocker, and preservation of the Variable in both managed workflow copies. Documentation work covers the approval and workflow setup pages. The product acceptance and rollout gates in the runtime SDD also apply.

### Protected roster snapshot readiness — #1304 (2026-12-27)

Guarded setup MUST inspect every selected target branch for a strict effective required-status rule and a readable version-1 `.copilot/guarded-human-roster.json` snapshot matching the effective human ID Variable. A missing, malformed, mismatched or unreadable snapshot and a loose or unreadable rule each block a non-preview installation with an explicit branch and repair; preview preserves the diagnosis without installing. Doctor reports `approval.roster-snapshot` with a distinct missing, invalid, mismatch or unavailable message and distinguishes loss of Contents read access from a missing file. Doctor reports a loose rule through `approval.rules` and names the up-to-date requirement. It remains read-only. Off and recommend do not require the roster; their terminal Review check still verifies real analysis evidence.

Operator flow: commit the intended snapshot through the protected branch process, update the matching Actions Variable, run Doctor, then synchronize open PRs and rerun their protected workflows. To revoke an ID, the protected snapshot commit is the effective transition that makes old PR heads stale; changing only the Variable does not revoke prior approvals. `COPILOT_TRUSTED_HUMAN_IDS` remains a repository/organization Actions Variable with repository precedence. The file is read from the base, never from PR head contents. No new Secret, privileged runner or PR write capability is required.

**Incremental setup test budget: at least 8 distinct cases** covering strict versus loose rules, matching versus missing/invalid/mismatched/unavailable snapshots, repository precedence, setup blocker and localized Doctor action. Acceptance includes real target-branch rule and file inspection as well as the runtime SDD gates; mocked inspection alone is insufficient for live rollout.

### Roster 404 classification and recovery — #1358 (2026-12-30)

GitHub may answer 404 for a private repository when the caller lacks access, so a 404 for the protected roster alone does not establish that the file is absent ([REST troubleshooting](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api), [Contents endpoint](https://docs.github.com/en/rest/repos/contents#get-repository-content)). In guarded Setup and Doctor, the adapter probes the root Contents directory on the **same repository and target ref** only after a roster 404. A valid directory response, including an empty directory, confirms Contents readability and permits `missing`. Nonempty responses require every entry to have a recognized Contents type and a nonempty path; a denied, absent, malformed or failed root response yields `unavailable`. A readable roster keeps the existing matching, mismatch and invalid outcomes. Off and recommend do not probe the roster. All probes are read-only and use the existing setup token; no roster IDs enter messages or logs.

```mermaid
flowchart TD
  R[Read protected roster on target branch] -->|valid file| V[Compare protected snapshot]
  R -->|invalid file| I[Invalid; block guarded setup]
  R -->|404| D[Read root Contents on same branch]
  R -->|other error| U[Unavailable; block guarded setup]
  D -->|valid directory| M[Missing; commit matching snapshot]
  D -->|error or malformed| U
```

Operator flow: run guarded Setup preview or Doctor against the target branch. A **missing** result names that branch and asks for the matching snapshot commit through branch protection. An **unavailable** result names the branch, asks the operator to check the setup token's Contents read permission and branch access, and forbids treating the roster as absent. For example, Doctor shows `approval.roster-snapshot: skipped — The protected human roster snapshot on develop could not be verified` followed by the Contents/branch access action. Non-preview guarded Setup remains blocked in either case; preview is diagnostic only. This changes neither the protected roster contents nor branch rules, Variables, runtime approval eligibility, provider credentials or check requirements.

**Incremental test budget: at least 11 cases**: roster 404 with readable nonempty and empty roots, supported file/directory/symlink/submodule entries, hidden root 404, denied root 403, transport failure, missing entry path, unknown entry type, empty entry path, Setup preview actions for missing versus unavailable, and Doctor statuses/actions. Also retain existing valid/invalid/mismatch and off/recommend controls. Acceptance: focused adapter, Setup and Doctor tests, typecheck, full repository hook and coverage pass; the 3.20.0 guarded rollout still needs live protected-branch verification and a separate canary.

### Consumer gate pin follows the roster contract — #1284 (2026-12-28)

Review on `b838dee8468f269363ef29d389b41f9420852efc` failed with two
new findings despite CI and coverage success. The consumer template and its
trusted-source manifest still selected `987deb5609c01d1c65cc46003e6093247c55f9bd`,
which predates the protected human-roster check. That negative Review remains
part of the history. The replacement immutable source
`572f0ed0463dc915f3c24dcebdae7b0d9ff9f5d1` includes the roster check and the later reviewed gate-source provenance fixes;
the template and manifest MUST select the same exact revision. The source
still is not a reviewed `master` ancestor, so setup and Doctor MUST remain
blocked until normal release promotion verifies its ancestry and the current
protected rule. This commit does not activate or qualify rollout.

The operator flow is: inspect the template and manifest pin, verify the pin
contains the protected-roster gate, promote that code through the reviewed
release path, then rerun setup/Doctor and a fresh guarded PR canary. A stale
pin must not become trusted merely because an older revision eventually
becomes an ancestor. No configuration, privilege or runner setting changes.
The existing source/consumer equality and provenance controls cover the pin;
the runtime SDD records the policy-mode boundary and new negative controls.

### Effective workflow path entries fail closed on line separators — #1420 (2027-01-02)

The effective required-workflow inventory is a security input. A separate
workflow entry may be ignored only when its path is a complete, direct
`.github/workflows/*.yml` or `.yaml` filename. A path containing control
characters or Unicode line and paragraph separators is malformed, even when
another entry is the exact protected workflow. A malformed entry MUST block
the protected-source decision rather than disappear from the inventory.
Setup and Doctor retain their existing named recovery; no rule, credential,
runner or approval mode changes.

The operator sees a blocked guarded readiness decision and checks the
effective organization workflow rule before installing or approving. The
incremental test budget is three distinct malformed Unicode separator
cases, plus retained ASCII control, trailing-terminator and valid
space-containing filename controls. Acceptance requires red-to-green focused
tests, complete hook, workflow/specification validation, final-SHA CI,
coverage and Review. The protected canary remains necessary after release.
