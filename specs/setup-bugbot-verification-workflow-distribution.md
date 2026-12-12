# Distribute the trusted A→B producer and wake the installed approval observer

- Status: Draft
- Catalog capability: setup-and-doctor

## 1. Executive summary

This companion specifies how setup distributes the trusted Bugbot verification producer and wakes the installed approval observer when that producer completes. With pull-request support enabled, setup presents the producer and observer as a coordinated, reviewable change. The verification mode stays disabled by default; installation or source implementation alone does not qualify a project for enforced approval.

```text
Preview producer and observer together -> review and approve proposed file changes -> install without overwriting unapproved local edits -> keep verification disabled until separately authorized
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

A project cannot use the two-model verification path if setup does not distribute its producer or the installed observer does not listen for the producer’s completed run. The issue describes both gaps: the source-owned producer exists, while the setup producer template is missing, and the installed observer’s workflow filter does not include that producer. A variable change cannot make this path complete. The issue also states that the published `v3` Action predates this source-only path; that release limitation must not be hidden by treating source changes as an installed capability.

### 2.2 Current behavior

1. The source-owned observer template in `.github/workflows/copilot_pull_request_approval.yml` listens for the exact producer name alongside the ordinary pull-request and CI workflows. Its enforced job is restricted to the producer workflow path, including the default-branch-qualified form, and checks out `github.sha` with persisted credentials disabled.
2. The distributed observer template in `setup/workflows/copilot_pull_request_approval.yml` uses the `__PR_APPROVAL_WORKFLOW_NAMES__` substitution, retains an enforced job, and checks out `github.sha` without persisted credentials. Its rendered filter and enforced-job admission behavior depend on setup rendering; this template alone does not establish that the producer is included or that the event path is restricted.
3. The inspected setup workflow directory has no `copilot_bugbot_verification_producer.yml` entry. The issue identifies the source producer as `.github/workflows/copilot_bugbot_verification_producer.yml`; its setup distribution is prospective in this delta.
4. The installed observer template defaults verification mode to `disabled`. The enforced job requires `BUGBOT_VERIFICATION_MODE` to equal `enforced` and uses the `bugbot-verification` Environment. These facts describe workflow configuration; they do not prove that signed policy, signing authority, a current released Action, or project approval is present.

### 2.3 Evidence

- The source-owned observer and its workflow filter, enforced path condition, default-branch checkout, and permissions are in `.github/workflows/copilot_pull_request_approval.yml`.
- The installed observer template, placeholder filter, mode conditions, Environment, and checkout are in `setup/workflows/copilot_pull_request_approval.yml`.
- The existing setup owner establishes disabled verification as a setup boundary and says repository variables alone cannot enable enforced verification: `specs/setup-configuration-credentials-and-doctor.md`.
- Issue #1033 supplies the intended producer-distribution gap, source-only limitation, release boundary, and non-activation constraints: https://github.com/vypdev/copilot/issues/1033.
- The installed template’s final rendered workflow-name list and setup preview/apply behavior are not established by these workflow files alone. Treat exact rendering and preservation behavior as requirements to verify through the implementation and its contract tests, not as already implemented facts.

### 2.4 Retrospective classification

Not applicable: this is a prospective companion delta, not a reconstruction of an implemented baseline.

## 3. Actors, surfaces, and terminology

| Actor | Goal | Entry point | Visible surfaces |
|---|---|---|---|
| Setup operator | Inspect and approve the producer and observer changes | Setup preview and apply | Proposed workflow files and approval prompt |
| Pull-request author | Receive approval evaluation when eligible verification evidence is available | A pull request and its ordinary producer workflows | Approval check and pull-request status |
| Repository maintainer | Preserve source ownership and decide whether a project may enter a pilot | Reviewed source workflow and separate project-specific authorization | Repository workflow, protected Environment, signed policy, and operator guidance |
| Setup maintainer | Keep catalog, installer, rendering policy, and validation contracts aligned | Setup implementation and contract review | Setup catalog and generated workflow files |

**Producer** means the workflow that runs the trusted A→B verification path and emits a candidate receipt. **Observer** means the approval workflow that wakes on a completed run and evaluates current evidence. **A** remains the normal finding producer; **B** is an independent verifier bound to the approved source and policy. A producer completion is only an event: it does not itself authorize approval or make PR-head code trusted. **Installed workflow** means the project’s setup-managed copy, distinct from the source repository’s reviewed workflow. **Qualification** means a separate decision based on current protected authority and release prerequisites; it is not implied by source code, setup preview, or installation.

## 4. Goals, non-goals, and fixed invariants

### 4.1 Goals

1. When pull-request support is enabled, include exactly one trusted verification producer in the setup plan and file inventory; when pull-request support is disabled, exclude both that producer and its approval observer. The operator can inspect these changes together before applying them.
2. Render the installed observer’s completed-workflow filter with the exact producer workflow name once alongside ordinary sources, and admit enforced evaluation only for the producer’s trusted default-branch workflow path. Foreign, PR-head, ambiguous, or stale producer events cannot enter enforced approval.
3. Define the distributed producer to use trusted default-branch code, exact source binding, the existing signed-policy Environment, a fixed read-only dry-run receipt path, and the released Action route. It must not execute PR-head code with secrets or mutate evaluated pull requests.
4. Make missing or stale authority visible as a blocked prerequisite. Source implementation, reviewed installation, pilot eligibility, and quality qualification remain distinct statuses with a safe next action.
5. Make setup preview and apply distinguish a missing producer from an unchanged installed producer. Changed producer or observer files require the existing explicit approval and backup behavior before replacement. The source repository retains its reviewed local producer and observer when compared with setup templates.
6. Keep verification mode disabled. This change performs no release, default-branch installation, project activation, protection change, runner privilege change, or evaluated-PR write.

### 4.2 Non-goals

- Changing Bugbot or approval semantics, resolving the separate latency or historical-reproduction work, or reversing the existing negative result tracked by issue #975.
- Enabling enforced mode by setting a variable, broadening trust to PR-head code, promoting all development code to the default branch, or allowing an ordinary variable or PR artifact to mint authority.
- Releasing the Action, installing workflows into a live project, making a pilot decision, changing repository protection or runner privileges, or writing to evaluated pull requests.

### 4.3 Fixed product and safety invariants

1. Preserve the existing setup owner’s contract and cases; this companion adds only the producer distribution and observer wake-up delta.
2. The enforced observer accepts only an event whose workflow identity and path establish the trusted default-branch producer. It checks out the trusted event revision and never checks out PR-head code for this decision.
3. Producer code and receipt inputs are bound to trusted default-branch code and the existing signed policy. Use the existing protected `bugbot-verification` Environment; a missing signing key, signed policy, generation, protected Environment, or released Action blocks qualification and activation.
4. The verification mode remains `disabled` by default and after this code change. Source merge, setup preview, file installation, and producer completion do not constitute release, pilot eligibility, quality qualification, or activation.
5. Setup must not overwrite changed installed producer or observer files without the existing explicit approval and backup safeguards. The source repository’s reviewed local workflows remain source-owned.
6. The receipt path is read-only and dry-run. No evaluated pull request receives a write as part of this change.

| Requirement | Behavior |
| --- | --- |
| DIST-R01 | Setup catalog and installer include exactly one producer when PR support is enabled; disabled PR support excludes it. |
| DIST-R02 | Installed observer listens for the exact producer workflow name alongside ordinary sources, and the enforced job accepts only the trusted default-branch producer path. |
| DIST-R03 | Producer uses trusted default-branch code, exact source binding, existing signed-policy Environment and read-only dry-run receipt path; no PR-head execution with secrets or evaluated-PR mutations. |
| DIST-R04 | Current v3 and missing protected authority are shown as prerequisites, never as a successful installation or quality qualification. |
| DIST-R05 | Setup upgrade/preview handles missing, unchanged and changed producer/observer without overwriting unapproved files; existing source-repository workflow stays source-owned. |
| DIST-R06 | Mode remains disabled; no release or project activation is performed. |

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User/operator effect |
|---|---|---|---|
| Select workflows | Setup’s workflow catalog includes `copilot_pull_request_approval.yml` for pull request support, but not a verification producer. | Include exactly one `copilot_bugbot_verification_producer.yml` when pull request support is enabled; exclude it and its approval observer when pull request support is disabled. | Preview and Apply show the producer and observer as part of one inspectable setup plan. |
| Wake approval observer | The installed observer’s workflow filter contains the ordinary pull request workflow and configured CI producers. | Render the exact producer workflow name once alongside those sources. The enforced job accepts only the trusted default-branch producer workflow path. | A completed trusted producer can wake the installed observer; foreign, PR-head, ambiguous, or stale producer events cannot enter enforced approval. |
| Install and compare files | The source repository has a reviewed local producer, while the setup producer template is proposed for creation. Existing managed files are subject to setup’s review and backup boundaries. | Preview distinguishes a missing producer from an unchanged installed producer. A changed producer or observer requires the existing explicit approval and backup; template comparison preserves the source repository’s reviewed local workflows. | Operators can inspect the complete change before applying it, and unapproved local edits are preserved. |
| Qualify or activate | The published `v3` Action predates this source-only path; a variable or source merge does not establish an installed, qualified pilot. | Report implementation, reviewed installation, pilot eligibility, and quality qualification as distinct states. Missing protected authority blocks qualification and activation. | Setup and operator guidance provide an accurate status and safe next action without implying activation. |

Text equivalent: enable pull request support → preview and review the producer and observer together → apply only approved file changes → separately establish protected authority and pilot eligibility before any qualification or activation. This delta retains the setup journey and approval boundaries in `specs/setup-configuration-credentials-and-doctor.md`.

## 6. Functional behavior and state model

### 6.1 Happy path

1. When pull request support is enabled, setup selects one producer template and the approval observer. The setup plan and file inventory expose both for review before Apply.
2. The observer’s rendered `workflow_run.workflows` filter includes the exact producer workflow name once, alongside the ordinary pull request workflow and configured CI checks.
3. The producer runs only when verification mode is `enforced` and its event is an eligible same-repository pull request run. It checks out the trusted default-branch revision, uses the protected `bugbot-verification` Environment, binds the candidate to its source, and produces a fixed dry-run receipt through the released Action route. It does not execute PR-head code with secrets or mutate evaluated PRs.
4. The enforced observer job admits only the trusted default-branch producer workflow path. It reads the resulting source-bound receipt and makes the approval decision under the existing authority contract. A producer completion alone grants no authority.
5. Setup Preview and Apply distinguish a missing producer from an unchanged installed producer. A changed producer or observer is not overwritten without the existing explicit approval and backup. Template comparison retains the source repository’s reviewed local producer and observer.

### 6.2 Alternative and blocked paths

- With pull request support disabled, exclude both the producer and its approval observer.
- A foreign-repository, PR-head, ambiguous, or stale producer event cannot enter enforced approval; fail closed without an approval decision based on that event.
- Missing signing key or signed policy, generation, protected Environment, or released Action blocks qualification and activation. Mode remains disabled by default and existing organization mode remains disabled; this change does not activate a pilot.
- Missing or changed managed files remain subject to setup’s existing inspect, review, approval, backup, and partial-result behavior. Do not treat an unapproved changed file as an unchanged installation.

### 6.3 State model

| State | Entered when | User-visible meaning | Allowed next states | Recovery/owner |
|---|---|---|---|---|
| Not selected | Pull request support is disabled | Producer and observer are excluded from this setup plan. | Preview | Setup catalog and plan |
| Missing | Pull request support is enabled and no producer is installed | Preview proposes the producer and observer together. | Approved Apply; cancel | Setup owner reviews the plan |
| Unchanged | Installed producer and observer match the selected templates | No file replacement is needed for these workflows. | Continue setup | Setup file comparison |
| Changed | An installed producer or observer differs from its template | Local changes require explicit approval and backup before replacement. | Approve and apply; retain; cancel | Setup owner reviews differences |
| Installed, unqualified | Reviewed files are installed, but protected authority or another prerequisite is missing or stale | Source implementation or installation is not pilot eligibility or quality qualification. | Remain blocked; establish prerequisites through separate reviewed work | Operator follows the safe next action |
| Qualified for separate pilot decision | Required current authority and protected prerequisites are present and independently reviewed | Qualification permits a separate pilot decision; it does not activate the mode. | Separate explicit pilot decision | Authorized project owner |

Duplicate or unrelated workflow completions do not satisfy trusted-path admission. Out-of-order or stale events fail closed; this delta grants no retry, release, or activation behavior.

## 7. User-facing configuration

| Input or boundary | Type | Recommended default | Allowed values/range | Scope/persistence |
|---|---|---|---|---|
| Pull request support | Existing setup feature selection | Existing project configuration | Enabled or disabled under the existing setup contract | Determines whether the producer and approval observer are selected for the setup plan and installed files. |
| `BUGBOT_VERIFICATION_MODE` | Existing repository or organization Variable consumed by workflows | `disabled` | Existing mode contract; this delta does not expand it | Runtime configuration. Setup does not change it to activate a pilot. |
| Protected verification authority | Existing signed policy, signing key, generation, protected Environment, and released Action prerequisites | No authority is provisioned or inferred by this delta | Must be current and valid for qualification under the existing authority contract | Project-specific protected configuration; absence or staleness blocks qualification and activation. |

No new user-facing configuration setting is introduced by this delta. Workflow selection follows the existing pull request feature selection. A recommended default remains mode `disabled`; a separately reviewed project may later decide on a pilot only after all protected prerequisites are present. Missing or stale authority is a blocked state, not a successful installation or quality qualification. Preview and operator guidance must state the distinction and give a safe next action. No setup action in this scope releases software, installs to the default branch, enables mode, changes protection or runner privileges, or writes to evaluated pull requests.

## 8. Clean Architecture design

### 8.1 Responsibilities and dependency direction

| Layer/boundary | Owns | Must not own/import |
|---|---|---|
| Domain workflow catalog | Feature-based selection of distributed workflow files in `src/domain/setup_workflow_catalog.ts` | Provider calls, filesystem writes, or guesses about workflow trust |
| Domain rendering policy | Exact, deduplicated approval producer names and safe single-line validation in `src/domain/setup_approval_workflow.ts` | GitHub event execution or mutable provider state |
| Application setup policy | Existing setup plan, preview, approval, backup, and Apply decisions | Producer authorization inferred from variables or source merge |
| Setup file adapter | Reading and comparing setup assets under `src/utils/setup_files.ts` | Overwriting changed managed files without the existing approval and backup boundary |
| Workflow assets | Producer and observer event filters, permissions, Environment, trusted checkout, and Action inputs | PR-head execution with secrets, evaluated-PR mutation, or authority minting from an ordinary variable |
| Entrypoints and documentation | Present setup status and operator next steps | Claiming installation, eligibility, qualification, or activation without evidence for that state |

Dependency direction remains setup use case → pure selection/rendering policies and semantic file/remote ports → adapters. Provider-specific operations remain behind existing adapters; the policies remain deterministic and side-effect free.

### 8.2 Contracts, state, and trust boundaries

- Pure decisions: select the producer and observer together according to pull request support; render the exact producer name once with ordinary sources; reject unsafe names; compare installed files and templates under existing setup rules.
- Workflow contracts: the producer is gated by enforced mode and eligible same-repository pull request completion, checks out trusted default-branch code, uses the protected Environment and signed-policy inputs, and follows the fixed dry-run receipt path. The enforced observer admits only the trusted default-branch producer path.
- Trust boundary: event metadata, PR code, ordinary variables, and producer completion are not authority. Missing, foreign, ambiguous, or stale evidence cannot enter enforced approval. No evaluated PR receives a write.
- State ownership: setup owns its preview and approved file changes; protected project policy and Environment own authority; the observer consumes source-bound receipt evidence. This delta defines no new durable state or schema.
- Failure mapping: unavailable or stale protected prerequisites produce blocked status and a safe next action; changed managed files require explicit approval and backup. Do not report a blocked prerequisite as successful installation or qualification.

### 8.3 Executable architecture constraints

Keep selection and rendering deterministic: the selected workflow inventory contains exactly one producer when pull request support is enabled and neither producer nor observer when disabled; rendered observer filters contain the exact producer name once; enforced admission rejects foreign, PR-head, ambiguous, and stale producer paths. Contract tests must cover these outcomes and the producer’s trusted checkout, Environment, signed-policy inputs, dry run, and released Action route. Installation tests must distinguish missing, unchanged, and changed files, preserve the source repository’s reviewed local workflows, and require existing approval and backup before replacing changes. Missing protected prerequisites must block qualification and activation while the default and existing mode remain disabled. These are acceptance criteria for future implementation; this draft does not claim that checks have run.

## 9. UI/UX and content contract

The companion delta adds the trusted producer to setup selection and installation, and adds its exact workflow name to the installed approval observer’s `workflow_run` filter. When PR support is enabled, preview must show the producer and observer as one inspectable setup change; when PR support is disabled, neither is selected. The observer retains its ordinary PR and configured CI sources. In enforced mode, only a completed producer run from the trusted default-branch workflow path may enter the enforced job. The source-owned workflow at `.github/workflows/copilot_bugbot_verification_producer.yml` remains source-owned; setup compares against it without claiming setup ownership or replacing a reviewed local copy.

The setup journey must distinguish preview from installation and make file decisions understandable by path and status. For example:

```text
Preview · Pull request workflows
Add: copilot_bugbot_verification_producer.yml
Add: copilot_pull_request_approval.yml
No changes have been applied.

Blocked · Approval pilot prerequisites are incomplete.
The producer and observer templates are available for review; this does not qualify a pilot.
Action: review the signed policy and protected Environment requirements.
```

Text equivalent: preview names each proposed workflow; a blocked status explains that templates do not establish pilot eligibility and gives the operator a safe next action. Output must remain readable without color and at narrow terminal widths. Status words carry meaning without icons, and detailed technical evidence is available through the existing setup and operator guidance. Do not describe a source merge, variable change, or preview as an installed or qualified pilot. The observer’s rendered filter and enforced path guard are the behavioral contract; implementation-specific rendering belongs with the retained setup owner and the companion’s workflow contract.

## 10. Failure, recovery, and cleanup

Preview and Apply must distinguish a missing producer from an unchanged installed producer. An unchanged pair is reported as unchanged; a missing producer is proposed for installation with the observer change visible in the same plan. If either installed producer or observer differs from its setup template, preserve the existing explicit approval and backup protections: do not overwrite an unapproved changed file. Show the affected path, whether a backup was retained, and the next review action. A failed or partial Apply must report which workflow changes completed and which remain; retry uses the existing setup preservation rules and must not silently overwrite later human edits.

When setup compares templates in the source repository, it must retain the reviewed local producer and observer. Recovery or rollback follows the existing approved-file and backup rules; it does not revert successful remote writes automatically. A stale, foreign, ambiguous, or PR-head producer event must fail closed before enforced approval, with a safe operator action to inspect the installed workflow and authority prerequisites. No retry may convert missing authority into qualification.

## 11. Security, permissions, and privacy

The producer and observer form a trust boundary. The producer must use trusted default-branch code, bind its receipt to the exact source, use the existing protected Environment and signed-policy inputs, and follow the fixed read-only dry-run receipt path and released Action route. It must not execute PR-head code with secrets or mutate an evaluated PR. The installed observer must accept the exact trusted producer workflow name and default-branch workflow path; a foreign, ambiguous, stale, or PR-head event cannot satisfy the enforced gate.

`BUGBOT_VERIFICATION_MODE` remains `disabled` by default and existing organization mode remains disabled. The current published `v3` Action predates this source-only path, so its presence cannot qualify the producer. Missing signing key, signed policy, generation, protected Environment, or released Action blocks qualification and activation. These prerequisites are not successful installation signals. A source change or setup installation alone does not grant pilot authority, and this delta performs no release, default-branch installation, protection change, runner privilege change, or evaluated-PR write. Preserve the existing setup credential handling and never expose credential or signing-key values in plans, errors, logs, or operator guidance. The broader credential and setup contract remains in `specs/setup-configuration-credentials-and-doctor.md`.

## 12. Observability and operational UX

Setup status must separate source implementation, reviewed installation, pilot eligibility, and quality qualification. Preview and Apply report producer and observer file decisions independently, with paths and safe recovery guidance. Operator guidance must say when the producer is missing, changed, or unchanged; identify missing protected authority as a blocker; and point to review of the signed policy and protected Environment. A completed producer run is not itself evidence that an approval was authorized.

The observer’s enforced path guard and mode condition determine whether the event can proceed. A blocked or rejected event must not be presented as an approval success. Reports and logs may identify repository, workflow, event classification, and blocker reason, but must not disclose secrets, signing material, PR-head content, or untrusted provider payloads. Keep status text concise and actionable; detailed diagnostics belong in the existing operator documentation, including `docs/security-operations/operations/verification.mdx` and `docs/bugbot/configuration.mdx`.

## 13. Compatibility, migration, rollout, and rollback

This is a setup distribution and observer-filter delta within the existing `setup-and-doctor` capability. Preserve the existing owning contract and cases in `specs/setup-configuration-credentials-and-doctor.md`; the companion adds this bounded producer/observer distribution contract without changing Bugbot or approval semantics. The source repository’s reviewed local producer and observer remain source-owned. For consuming repositories, preview must show the missing or changed workflow files, and Apply must retain existing approval, backup, and preserve-existing behavior.

The existing published package remains 3.10.13 and its `v3` Action predates this source-only path. Do not imply that changing a variable, merging source, or installing templates upgrades that release or qualifies a pilot. Rollout requires a future reviewed release, a reviewed setup preview and installation, then separate project-specific signed policy, public key, protected Environment, and explicit pilot decision. Mode remains disabled throughout this issue; no release or project activation is performed. Rollback uses the existing reviewed file and backup flow and preserves newer human edits.

Before publication, observable gates are: the specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisites for these checks remain unverified in this consumer context. These outcomes do not claim that checks ran or that implementation was accepted.

## 14. Testing strategy and numeric budget

The minimum is 12 distinct deterministic cases: three for catalog/configuration selection, three for observer workflow-name and path admission, three for installation/upgrade/source preservation, two for security and fail-closed qualification, and one for status and documentation. These are separate observable outcomes; structural counts do not establish semantic completeness or acceptance. The cases must cover selection of exactly one producer with PR support, its exclusion when PR support is disabled, exact observer-name rendering, trusted-path admission, producer workflow contract, rejection of foreign, PR-head, ambiguous, or stale events, preview and Apply for missing and unchanged files, approval and backup before replacing changed files, preservation of source-owned workflows, disabled mode and zero evaluated-PR writes, missing authority blocking qualification, and accurate setup/operator status with a safe next action.

Use deterministic policy and workflow fixtures; do not invoke live services, wait on real time, or execute evaluated PR code. The source declares pnpm 10.12.4 and Node >=24 in `package.json`. Its `validate:workflows` script invokes `node scripts/validate-workflow-contract.cjs`; that validator reads workflow files and checks defined workflow contracts, including approval observer structure and trust boundaries. `validate:npm-package` invokes `node scripts/validate-npm-package.cjs`, which checks package declarations and required files and performs an npm pack dry run. These checks do not by themselves prove all SDD requirements, installation behavior, or pilot qualification. The exact invocation and execution prerequisites for the targeted Jest suites and full hook/CI gates remain unverified here; require the corresponding test, build/type, lint, coverage, hook, and final-head CI outcomes without assuming an uninspected command or treating a declaration as execution. No checks were run for this draft.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| catalog/configuration | 2 | Observable scenarios in the case inventory. |
| workflow filter | 2 | Observable scenarios in the case inventory. |
| workflow contract | 1 | Observable scenarios in the case inventory. |
| security | 2 | Observable scenarios in the case inventory. |
| installation | 3 | Observable scenarios in the case inventory. |
| configuration | 1 | Observable scenarios in the case inventory. |
| status/documentation | 1 | Observable scenarios in the case inventory. |
| Total | 12 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| dist-C01 | catalog/configuration | DIST-R01 | PR support selects one trusted producer and its observer in the setup plan and file inventory, including with default approval mode `off`. |
| dist-C02 | catalog/configuration | DIST-R01 | Disabled PR support excludes the producer and its approval observer. |
| dist-C03 | workflow filter | DIST-R02 | The installed observer renders the exact producer name once with ordinary PR and configured CI producers. |
| dist-C04 | workflow filter | DIST-R02 | The enforced observer job admits only the producer's trusted default-branch workflow path. |
| dist-C05 | workflow contract | DIST-R03 | The distributed producer uses the default-branch checkout, protected Environment, signed-policy inputs, fixed dry run, and the released Action route. |
| dist-C06 | security | DIST-R02 | A foreign, PR-head, ambiguous, or stale producer event cannot enter enforced approval. |
| dist-C07 | installation | DIST-R01, DIST-R05 | Preview and Apply distinguish a missing producer from an unchanged installed producer. |
| dist-C08 | installation | DIST-R05 | A changed installed producer or observer is not overwritten without the existing explicit approval and backup. |
| dist-C09 | installation | DIST-R05 | The source repository retains its reviewed local producer and observer when setup compares templates. |
| dist-C10 | configuration | DIST-R06 | The default and existing organization mode remain disabled after the code change and no evaluated PR receives a write. |
| dist-C11 | security | DIST-R03, DIST-R04, DIST-R06 | A missing signing key, signed policy, generation, protected Environment, or released Action blocks qualification and activation. |
| dist-C12 | status/documentation | DIST-R04, DIST-R06 | Setup and operator guidance distinguish source implementation, reviewed installation, pilot eligibility, and quality qualification with a safe next action. |

## 15. Documentation and discoverability

Update setup and operator guidance in `docs/how-to-use.mdx`, `docs/pull-requests/workflow-setup.mdx`, `docs/bugbot/configuration.mdx`, and `docs/security-operations/operations/verification.mdx`. Explain that source implementation, reviewed installation, pilot eligibility, and quality qualification are distinct states; show the disabled default, the producer and observer as one inspectable setup change, required signed policy and protected Environment, failure conditions, and the next safe operator action. Make clear that missing or stale authority blocks qualification and that neither a source merge nor an installation PR is a qualified pilot.

Keep the proposal as a companion to the immutable retained owner `specs/setup-configuration-credentials-and-doctor.md`; preserve that owner's contract and cases. The host-owned file inventory supplies literal paths and operations for the companion, setup owner reference, catalog and generated catalog view, source policy and workflow files, validators, focused tests, and user/operator documentation. Its create rows are prospective outputs, not evidence of existing files. Existing setup installation logic in `src/utils/setup_files.ts` distinguishes managed files and handles changed approval observer content through explicit backup handling; the proposed producer must follow the existing preview, approval, and backup boundary. The source repository producer at `.github/workflows/copilot_bugbot_verification_producer.yml` is source-owned and remains so when setup compares templates.

| Path | Change |
| --- | --- |
| specs/setup-bugbot-verification-workflow-distribution.md | create |
| specs/setup-configuration-credentials-and-doctor.md | reference |
| specs/catalog.json | update |
| specs/CATALOG.md | update |
| src/domain/setup_workflow_catalog.ts | update |
| src/domain/setup_approval_workflow.ts | update |
| src/application/policies/setup_runner_policy.ts | update |
| src/utils/setup_files.ts | reference |
| scripts/validate-workflow-contract.cjs | update |
| scripts/validate-npm-package.cjs | update |
| setup/workflows/copilot_bugbot_verification_producer.yml | create |
| setup/workflows/copilot_pull_request_approval.yml | update |
| .github/workflows/copilot_bugbot_verification_producer.yml | reference |
| src/domain/__tests__/setup_workflow_catalog.test.ts | update |
| src/domain/__tests__/setup_approval_workflow.test.ts | update |
| src/application/policies/__tests__/setup_runner_policy.test.ts | update |
| src/application/policies/__tests__/setup_configuration_policy.test.ts | update |
| src/tooling/__tests__/validate_workflow_contract.test.ts | update |
| src/utils/__tests__/setup_files.test.ts | update |
| docs/how-to-use.mdx | update |
| docs/pull-requests/workflow-setup.mdx | update |
| docs/bugbot/configuration.mdx | update |
| docs/security-operations/operations/verification.mdx | update |

[specs/setup-bugbot-verification-workflow-distribution.md](setup-bugbot-verification-workflow-distribution.md) · [specs/setup-configuration-credentials-and-doctor.md](setup-configuration-credentials-and-doctor.md) · [specs/catalog.json](catalog.json) · [specs/CATALOG.md](CATALOG.md) · [src/domain/setup\_workflow\_catalog.ts](../src/domain/setup_workflow_catalog.ts) · [src/domain/setup\_approval\_workflow.ts](../src/domain/setup_approval_workflow.ts) · [src/application/policies/setup\_runner\_policy.ts](../src/application/policies/setup_runner_policy.ts) · [src/utils/setup\_files.ts](../src/utils/setup_files.ts) · [scripts/validate-workflow-contract.cjs](../scripts/validate-workflow-contract.cjs) · [scripts/validate-npm-package.cjs](../scripts/validate-npm-package.cjs) · [setup/workflows/copilot\_bugbot\_verification\_producer.yml](../setup/workflows/copilot_bugbot_verification_producer.yml) · [setup/workflows/copilot\_pull\_request\_approval.yml](../setup/workflows/copilot_pull_request_approval.yml) · [.github/workflows/copilot\_bugbot\_verification\_producer.yml](../.github/workflows/copilot_bugbot_verification_producer.yml) · [src/domain/\_\_tests\_\_/setup\_workflow\_catalog.test.ts](../src/domain/__tests__/setup_workflow_catalog.test.ts) · [src/domain/\_\_tests\_\_/setup\_approval\_workflow.test.ts](../src/domain/__tests__/setup_approval_workflow.test.ts) · [src/application/policies/\_\_tests\_\_/setup\_runner\_policy.test.ts](../src/application/policies/__tests__/setup_runner_policy.test.ts) · [src/application/policies/\_\_tests\_\_/setup\_configuration\_policy.test.ts](../src/application/policies/__tests__/setup_configuration_policy.test.ts) · [src/tooling/\_\_tests\_\_/validate\_workflow\_contract.test.ts](../src/tooling/__tests__/validate_workflow_contract.test.ts) · [src/utils/\_\_tests\_\_/setup\_files.test.ts](../src/utils/__tests__/setup_files.test.ts) · [docs/how-to-use.mdx](../docs/how-to-use.mdx) · [docs/pull-requests/workflow-setup.mdx](../docs/pull-requests/workflow-setup.mdx) · [docs/bugbot/configuration.mdx](../docs/bugbot/configuration.mdx) · [docs/security-operations/operations/verification.mdx](../docs/security-operations/operations/verification.mdx)

## 16. Acceptance scenarios

With PR support enabled, setup preview and its file inventory show one producer and the approval observer together; with PR support disabled, neither is selected. Rendering places the exact producer workflow name once alongside ordinary PR and configured CI producers. The enforced observer accepts only the trusted default-branch producer path; foreign, PR-head, ambiguous, and stale producer events cannot reach enforced approval.

The producer uses trusted default-branch code, exact source binding, the existing signed-policy Environment, a fixed read-only dry-run receipt path, and the released Action route. It does not execute PR-head code with secrets or mutate evaluated PRs. Missing signing key, signed policy, generation, protected Environment, or released Action blocks qualification and activation. Preview and Apply distinguish a missing producer from an unchanged installed producer; changed producer or observer files require the existing explicit approval and backup, while the source repository retains its reviewed local producer and observer during template comparison.

After the code change, default and existing organization mode remain disabled, no release or project activation occurs, and no evaluated PR receives a write. Setup and operator guidance distinguish source implementation, reviewed installation, pilot eligibility, and quality qualification and provide a safe next action.

## 17. Requirements traceability

Trace catalog selection and disabled-feature exclusion to `src/domain/setup_workflow_catalog.ts`, setup file planning to `src/utils/setup_files.ts`, and their focused contract evidence to `src/domain/__tests__/setup_workflow_catalog.test.ts` and `src/utils/__tests__/setup_files.test.ts`. The observer name rendering policy is in `src/domain/setup_approval_workflow.ts`; observer and trusted-path workflow constraints are covered by `src/tooling/__tests__/validate_workflow_contract.test.ts` and the workflow contract in `scripts/validate-workflow-contract.cjs`.

Trace producer trust, default-branch checkout, source binding, Environment, signed-policy inputs, fixed dry run, and released Action route to the proposed distributed producer contract and its workflow-contract evidence. Keep these producer requirements distinct from the observer admission requirement: the source producer currently resides at `.github/workflows/copilot_bugbot_verification_producer.yml`, while the setup producer is a prospective create row. The installed observer template is `setup/workflows/copilot_pull_request_approval.yml`; its current workflow-run filter uses `__PR_APPROVAL_WORKFLOW_NAMES__`, and the current renderer includes the ordinary PR workflow plus configured test-check names. The required producer wakeup is a proposed change, not current behavior.

Trace missing, unchanged, and changed-file handling and source preservation to `src/utils/setup_files.ts` and `src/utils/__tests__/setup_files.test.ts`. Trace disabled defaults and missing-authority fail-closed outcomes to `src/application/policies/__tests__/setup_configuration_policy.test.ts`, the workflow contracts, and the producer/observer security scenarios. Trace status distinctions and safe recovery guidance to the four setup, PR workflow, Bugbot configuration, and verification operations pages named above. These links establish evidence targets; they do not represent executed tests or completed acceptance. Publication acceptance must separately establish valid required format, internal and cross-document consistency, and agreement between reciprocal catalog ownership, paths, and evidence and the generated catalog view.

| Requirement | Cases |
|---|---|
| DIST-R01 | dist-C01, dist-C02, dist-C07 |
| DIST-R02 | dist-C03, dist-C04, dist-C06 |
| DIST-R03 | dist-C05, dist-C11 |
| DIST-R04 | dist-C11, dist-C12 |
| DIST-R05 | dist-C07, dist-C08, dist-C09 |
| DIST-R06 | dist-C10, dist-C11, dist-C12 |

## 18. Implementation sequence

1. Update the setup workflow catalog and configuration planning so PR support selects the producer once and includes it in the inspectable plan and file inventory; when PR support is disabled, exclude both the producer and approval observer.
2. Render the installed approval observer’s completed-run filter with the exact producer workflow name alongside its ordinary sources. Preserve the existing enforced job’s trusted default-branch path restriction and reject foreign, PR-head, ambiguous, and stale producer events.
3. Add the distributed producer template from the source workflow contract. Keep its default-branch checkout, source binding, protected `bugbot-verification` Environment, signed-policy inputs, fixed dry run, and released Action route. The source-owned workflow remains in the source repository and is compared as a reviewed local file.
4. Extend pure rendering and runner policy behavior, workflow-contract checks, package validation, and deterministic tests. Preserve setup preview/apply behavior: identify missing versus unchanged files, and require the existing explicit approval and backup before replacing changed producer or observer files.
5. Update setup guidance, operator verification guidance, and the companion SDD/catalog evidence together. Explain that source implementation, reviewed installation, pilot eligibility, and quality qualification are distinct states, with a safe next action for missing authority.
6. Keep verification mode disabled, perform no release or project activation, and make no default-branch installation, protection, or runner-privilege change as part of this work. Finish with the documented validation outcomes and review gates; a declared command is not evidence that it ran or passed.

## 19. Definition of Done

- [ ] The producer is present exactly once in setup planning and the install inventory when PR support is enabled, and absent with the approval observer when PR support is disabled.
- [ ] The installed observer wakes for the exact producer completion name alongside ordinary sources. Its enforced job accepts only the trusted default-branch producer path; foreign, PR-head, ambiguous, and stale events cannot enter enforced approval.
- [ ] The distributed producer uses trusted default-branch code, exact source binding, the existing signed-policy Environment, a fixed read-only dry-run receipt path, and the released Action route. No PR-head code receives secrets and no evaluated PR is mutated.
- [ ] Current `v3` availability and missing protected authority are shown as prerequisites, never as proof of successful installation or quality qualification. Missing signing key, signed policy, generation, protected Environment, or released Action blocks qualification and activation.
- [ ] Preview and Apply distinguish missing from unchanged producer files. Changed producer or observer files are not overwritten without the existing explicit approval and backup. The source repository retains its reviewed local producer and observer when templates are compared.
- [ ] The default and existing organization mode remain disabled. No release, project activation, or evaluated-PR write occurs in this change.
- [ ] Setup and operator guidance distinguish source implementation, reviewed installation, pilot eligibility, and quality qualification and give a safe next action.
- [ ] The minimum twelve distinct deterministic cases cover catalog/configuration selection and exclusion, observer filter/path and event rejection, installation preview/upgrade/source preservation, security fail-closed behavior, and status/documentation. Each declared goal is exercised by its mapped cases, and cases map only to goals they exercise; inventory counts and reciprocal links establish structural consistency, not semantic completeness or executed acceptance.
- [ ] Relevant workflow and setup contracts, targeted tests, build/types/lint, coverage, full hook, final-head CI, and review outcomes meet the issue’s acceptance criteria. The selected package declaration identifies `pnpm@10.12.4`; repository package scripts run from the project root. `pnpm run validate:workflows` invokes `scripts/validate-workflow-contract.cjs`, whose inspected checks include the trusted producer and observer workflow contracts. `pnpm run validate:npm-package` invokes `scripts/validate-npm-package.cjs`, whose inspected setup inventory includes distributed workflows. These declarations do not establish execution or passage; exact invocations/prerequisites for the remaining targeted, hook, CI, coverage, and review outcomes remain unverified here.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The SDK package declares `pnpm run validate:specifications` and `pnpm run generate:specifications`; their declarations are not execution evidence. Verify these three publication outcomes against the selected repository tooling and report any unverified invocation or prerequisite explicitly. Generic maintainer acceptance or source-claim review cannot replace them.

## 20. References and decisions

- Issue: https://github.com/vypdev/copilot/issues/1033
- Selected immutable source: `ce9bdec1b4a67b61ec74e22a14583a1e044780e4`.
- Existing setup contract retained unchanged: `specs/setup-configuration-credentials-and-doctor.md`. This companion remains under the existing `setup-and-doctor` capability; it adds distribution and installation behavior without changing the owner’s existing contract or cases.
- Source workflow and distributed observer contract: `.github/workflows/copilot_bugbot_verification_producer.yml`, `setup/workflows/copilot_pull_request_approval.yml`, and `scripts/validate-workflow-contract.cjs`. The inspected source workflow uses an enforced-mode gate, same-repository pull-request source binding, default-branch checkout, protected Environment, and fixed dry run. The workflow-contract definition checks the source producer and observer filter/path contracts. The distributed producer is a prospective create; do not treat it as an existing source file.
- Distribution and installation evidence: `src/domain/setup_workflow_catalog.ts`, `src/domain/setup_approval_workflow.ts`, `src/application/policies/setup_runner_policy.ts`, `src/utils/setup_files.ts`, and `scripts/validate-npm-package.cjs`. Related tests: `src/domain/__tests__/setup_workflow_catalog.test.ts`, `src/domain/__tests__/setup_approval_workflow.test.ts`, `src/application/policies/__tests__/setup_runner_policy.test.ts`, `src/application/policies/__tests__/setup_configuration_policy.test.ts`, `src/tooling/__tests__/validate_workflow_contract.test.ts`, and `src/utils/__tests__/setup_files.test.ts`.
- Catalog, documentation, and operations evidence: `specs/catalog.json`, `specs/CATALOG.md`, `docs/how-to-use.mdx`, `docs/pull-requests/workflow-setup.mdx`, `docs/bugbot/configuration.mdx`, and `docs/security-operations/operations/verification.mdx`. The prospective documentation and catalog updates must make evidence and ownership agree with the generated view.
- Decision: preserve disabled mode and the reviewed release and installation boundaries. Do not promote all of `develop`, enable enforcement to compensate for missing workflows, or let an ordinary variable or PR artifact mint authority. Missing or stale signed authority blocks qualification. Release, default-branch installation, project activation, protection or runner privilege changes, latency work, historical reproduction, and overturning #975’s negative result remain outside this issue.
