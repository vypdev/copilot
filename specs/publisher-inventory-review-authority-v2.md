# Publisher inventory: trusted human eligibility and v2 review authority

- Status: Ready for source implementation; execution and operational acceptance pending
- Date: 2026-11-29
- Catalog capability ID: setup-and-doctor
- Last verified: not applicable; this is an unreleased correction contract
- Owners: repository maintainers
- Scope: independent reviewer eligibility for the admitted #1006/#1007 source feature
- Related issues/PRs: [#1006](https://github.com/vypdev/copilot/issues/1006), [#1007](https://github.com/vypdev/copilot/pull/1007), [#977](https://github.com/vypdev/copilot/issues/977)
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking source readiness: none; actual reviewer identities and target policy curation are operational prerequisites, not assumed facts

## 1. Executive summary

A review may authorize an inventory only when its author belongs to an independently
curated human-reviewer policy on the selected trusted default revision, retains
current write/admin permission, is independent of preparation, and submits the
current personal-review statement. A body string or GitHub User account alone
MUST NOT establish human eligibility.

```text
Close executable source -> read trusted reviewer policy -> authenticate current
reviewer/permission -> validate personal statement -> show exact preview -> obtain
separate operation approval -> refresh the same facts before each effect
```

## 2. Problem, current behavior, and evidence

### 2.1 Problem

Source a37 accepts an eligible User account's own personal-review declaration.
GitHub also represents machine users as User accounts. A distinct service account
with repository write permission can therefore supply the declaration itself.
The declaration expresses an assertion; it does not independently classify its author.

### 2.2 Current behavior

The current implementation authenticates source, account, permission, authorship,
preparation history and v2 purpose bindings. It rejects v1 statements. It lacks a
separate source of human-account eligibility. These are observed source facts;
actual personal deliberation and any target installation remain unproved.

### 2.3 Evidence

Use `setup_publisher_inventory_review_policy.ts`,
`setup_publisher_inventory_review_adapter.ts`, their controlled tests and the
completed source-a37 native review. GitHub documents
[machine users in its User class](https://docs.github.com/en/get-started/learning-about-github/types-of-github-accounts).
The native SDK timeout is separate evidence: retain it and the recovery-fixture
and real-file durability controls without attributing an unobserved failing syscall.

### 2.4 Retrospective classification

Not applicable: this amendment prescribes an unreleased correction. Earlier
observations above are identified explicitly and do not establish this correction.

## 3. Actors, surfaces, and terminology

| Actor | Responsibility | Surface |
|---|---|---|
| Responsible maintainer | Curate known personal accounts and control policy changes on a trusted revision | Reviewed repository configuration |
| Independent reviewer | Personally inspect the source and attest under their own identity | Inventory PR review |
| Setup operator | Select a genuinely trusted revision and approve the exact operation | CLI/web preview |
| Preparing automation | Collect evidence and prepare changes; cannot manufacture human classification or review | Preparation PR and diagnostics |

**Trusted policy** means maintainer-controlled classification of known personal
accounts, independently of the inventory PR, its author and review body. It is
not a statement that GitHub's account type proves personhood. **Trusted revision**
retains the owning SDD's prerequisite of an independently reviewed, controlled
default snapshot. A branch name by itself does not supply that operating trust.

## 4. Goals, non-goals, and fixed invariants

Require the trusted classification, current authenticated identity and genuine
personal-review assertion together. Preserve source closure, all existing
author/preparer/Bot exclusions, latest decisions, qualified vetoes and exact
operation freshness. A listed Bot remains ineligible.

This amendment introduces no personhood service and does not prove a physical
review event. A responsible human's truthful review remains necessary. A compromised
or dishonestly curated trust root cannot be repaired by treating its own claim as
evidence; obtain a genuinely controlled revision before proceeding.

The policy MUST NOT authorize executable programs, bypass UNKNOWN source, change
the installation file scope, qualify Bugbot or enable production.

## 5. Current versus proposed product journey

| Stage | Source a37 | Required correction |
|---|---|---|
| Human eligibility | Account can assert its own personal classification | Immutable trusted policy supplies eligible actor IDs |
| Review purpose | v2 author-bound personal statement | Preserve the same eight required fields |
| Policy unavailable | No independent policy input | Stop before preparation/effects and direct the maintainer to configure it |
| Policy/source changes | Review decisions bind existing facts | Bind policy origin and bytes into current decisions and exact approval |

```mermaid
flowchart LR
  A[Complete source] --> B[Trusted reviewer policy]
  B --> C[Independent personal approval]
  C --> D[Exact preview]
  D --> E[Separate operation approval]
  E --> F[Refresh before each effect]
```

Text equivalent: source, policy and current personal approval are prerequisites
for a preview; operation approval and fresh prerequisites precede each effect.

## 6. Functional behavior and state model

The adapter MUST read the policy from the destination's selected default commit,
whose Git tree is independently resolved and matches the observed destination.
It MUST NOT read eligibility from the inventory PR head, proposal, review body or
an arbitrary caller-selected path. The review-only tree rule continues to permit
only the inventory document change.

The pure decision MUST require membership by immutable actor ID as well as all
existing identity, permission, independence and personal-statement rules. Only
eligible independent humans can supply approvals or qualified changes-requested
vetoes. Retain complete authenticated histories and conservative decision freshness.

| State | Meaning and primary action |
|---|---|
| Source unresolved | Complete source evidence first; no reviewer policy can override it |
| Policy absent/unverifiable/malformed | Ask a responsible maintainer to prepare the trusted policy, then inspect again |
| Unlisted account or missing personal statement | Obtain an eligible independent person's current review |
| Complete current authority | Inspect the exact preview and obtain separate operation approval |
| Revoked or changed facts after retained effects | Stop, preserve known effects and reconcile against a fresh approved plan |

## 7. User-facing configuration

The sole new input is the fixed maintainer-owned file
`.copilot/bugbot-publisher-human-reviewers.json` on the selected trusted destination
revision. It is a regular `100644` Git blob. The installer does not create or edit it.
There is no path override, automatic enrollment, body-supplied policy, fallback
classification or weakening switch.

The closed schema has exactly `schemaVersion: 1`,
`kind: "bugbot-publisher-human-reviewer-policy"` and
`humanReviewerActorIds`. IDs MUST be positive safe integers, strictly increasing,
unique and nonempty. Maximum 1,000 IDs matches the existing review-collection
bound; maximum 100,000 UTF-8 bytes matches the existing metadata-asset ceiling.
Use the current canonical JSON byte profile. Reject unknown/duplicate fields,
noncanonical bytes, invalid Unicode and other modes. No source limit is raised.

Example only: replace these fictional IDs with independently established people.

```json
{
  "humanReviewerActorIds": [
    123456,
    234567
  ],
  "kind": "bugbot-publisher-human-reviewer-policy",
  "schemaVersion": 1
}
```

One independently eligible person is sufficient when they are not a preparer.
A larger curated set is supported within the bound. An empty/unknown list grants
no authority. Do not generate the list by treating every User/write account as human.
Policy maintenance requires an independently controlled configuration change on
the trusted branch; an attester's unreviewed alteration is not a trusted revision.

## 8. Clean Architecture design

Domain types distinguish the policy document from authenticated policy facts.
Pure policy validates the closed document, target repository/commit and content
digest, then reduces current decisions. GitHub/Git mapping remains in the adapter.
The existing use cases, effect coordinator and presentation consume the same
verified review fact; serialized proposals cannot provide authenticated facts.

Bind policy repository ID, commit, canonical content SHA-256 and document into
`decisionsSha256`. Thus policy changes invalidate exact approval even when review
ID/state remain unchanged. Document schema 1, proposal schema 2, review statement
v2 and operation journal schema 2 remain unchanged. No token or email enters policy.

Existing dependency/architecture checks and pure-policy 100% coverage apply.
Missing, malformed or unreadable policy maps to unavailable review authority;
an origin mismatch cannot grant authority. Existing immutable Git validation applies.

## 9. UI/UX and content contract

Primary content states the current result, completed source inspection, next
maintainer/reviewer action, impact and inspectable review/policy links. Example:
"The independent review could not be verified. Ask a responsible maintainer to
check the trusted reviewer list, then obtain a current personal review."

Pending inspection needs no premature approval. A missing list is action-required;
unresolved source or changed facts blocks preparation. Retained effects remain
visible during recovery. A completed source preview still requires operation approval.
Technical hashes and policy paths belong in documentation/details, after the action.

Reuse the four existing locales and English fallback. Keep semantic text alongside
the diagram, existing narrow/light/dark views and sanitized links. This amendment
requires no new accessibility observations; the separately excluded accessibility
front remains excluded. Update only the canonical issue comment and current PR
description; reply once to each adjudicated review thread with published evidence.

## 10. Failure, recovery, and cleanup

Source, policy, permission or review failure stops before new effects. Do not retry
to pursue a favorable verdict. Preserve original negatives and observed-versus-durable
operation facts. Old readable journals retain their known resources; current policy
and exact approval must be established before continuation. Never remove an
unowned provider resource or erase a failure to make an admission pass.

Keep exact tested source/artifact identities and necessary originals. Retire owned
duplicate extractions only after verified archives and source guards exist.

## 11. Security, permissions, and privacy

Read the fixed policy through existing authenticated repository/Git reads; require
no new GitHub permission, organization-directory access or identity provider.
Trust derives from the independently controlled selected revision, not User type,
a body string, a team name, a topic or a generic trusted label. A service account
cannot enroll itself by altering its approval or inventory document.

Policy contains immutable account IDs, not names/emails/tokens. Current account
login/permission remain authenticated separately. Do not expose private source,
payloads or local paths in status comments or diagnostic evidence summaries.
Actual human-account classification and honest personal deliberation remain
the responsible maintainer/reviewer's obligations, not facts manufactured by a fixture.

## 12. Observability and operational UX

Retain safe source/revision/digest bindings and review outcomes. Distinguish policy
unavailability from a successful personal review, controlled tests from real
observations, and missing operational prerequisites from a failed CI workflow.
Retain full private originals and publish only safe counts/digests and limitations.
No polling, retry or comment budget is increased by this amendment.

## 13. Compatibility, migration, rollout, and rollback

This is an unreleased authority correction. Missing policy and v1 review statements
grant no approval. v2 keeps exactly the existing eight author/purpose-bound fields;
the destination revision already binds the corresponding policy snapshot. Obtain
a new genuine review after migrating to a newly trusted destination revision.

This document has normative precedence for current authority configuration and
v2 statement interpretation over the original Action-selected companion's v1/six-field
paragraph. That immutable companion remains the historical admitted baseline;
all other original requirements, C01-C62 identities and stronger gates remain.
The owning SDD, catalog and current operator guidance MUST link this current contract.

Source merge is separate from curating an actual target policy, actual independent
review, eligible preview and specifically authorized native installation. A rollback
cannot restore v1 authority or silently discard retained effects.

## 14. Testing strategy and numeric budget

Preserve all 663 inventory risk rows and 62 semantic cases. Add C63 for the trusted
human-policy boundary. Minimum new authority rows: 21 closed-format/boundary,
6 authenticated-policy shape, 9 pure eligibility/freshness and 13 complete
authenticated-reader/origin cases, total 49. Retain the separately proved 14
checkout-resolution and 12 JSON-spelling rows.
This amendment's historical subtotal was 738 risk rows and 63 semantic cases.
The owning SDD's current cumulative minimum is 862 inventory risk rows and 66
semantic cases, including later source-order and legacy image controls. Increase
it if independent uncovered risks require further cases; never claim counts
unexecuted.

The two PAT real-file durability barriers are additional SDK maintenance tests,
not duplicate inventory case IDs. Preserve all three recovery assertions and
their byte-equivalent persisted inputs. Retain the controlled preparation-fault
negative and deliberate unawaited-flush negative; change no timeout or limit.

Require pure policy/Git-reader 100% in all four dimensions, existing adapter and
coordinator floors, unchanged global floors, coverage/locales/docs contracts,
actual package controls and all final-source native CI/Commit/full Review parts.
Controlled provider DTOs and manual sync barriers make no real human, Windows,
qualification or installation claim. Actual target policy curation/review remains
separate operational evidence. All stronger existing acceptance gates remain.

## 15. Documentation and discoverability

Update current provisioning with policy setup, canonical example, v2 review and
migration; troubleshooting with unavailable/unlisted/revoked paths; architecture
with independent eligibility facts; owning SDD and catalog with explicit precedence
and evidence. Generate the catalog and run specification/documentation validation.

| Path | Change |
|---|---|
| specs/publisher-inventory-review-authority-v2.md | create current authority amendment |
| specs/organization-configuration-reuse-and-batch-setup.md | update precedence, configuration and risk ledger |
| specs/setup-bugbot-publisher-manifest-route.md | reference immutable historical baseline |
| specs/catalog.json | update current specification, tests and evidence paths |
| specs/CATALOG.md | regenerate |
| docs/security-operations/operations/provisioning.mdx | update setup, examples and migration |
| docs/agents/repository-guidance-troubleshooting.mdx | update recovery actions |
| docs/development/architecture.mdx | update trust boundaries |
| src/domain/setup_publisher_inventory_review.ts | update policy facts and fixed path/bounds |
| src/application/policies/setup_publisher_inventory_review_policy.ts | update parser and eligibility decisions |
| src/infrastructure/setup_publisher_inventory_review_adapter.ts | update trusted origin and portable source binding |
| src/application/policies/__tests__/setup_publisher_inventory_review_policy.test.ts | update pure regression controls |
| src/infrastructure/__tests__/setup_publisher_inventory_review_adapter.test.ts | update complete-reader controls |
| src/infrastructure/__tests__/setup_pat_audit.test.ts | refine existing recovery fixtures |
| src/infrastructure/__tests__/setup_permission_journal_durability.test.ts | create two real-file durability controls |

## 16. Acceptance scenarios

1. An independently listed current human reviewer with valid v2 purpose grants
   only the bound review fact; installation still awaits exact operation approval.
2. An unlisted User with write/admin and an otherwise exact personal claim grants no approval.
3. Policy supplied by a body, proposal or changed inventory-PR tree grants no authority.
4. Missing, malformed, oversized, incorrectly ordered, foreign or stale policy stops.
5. Policy changes revoke exact approval while preserving already known effects.
6. Author/preparer/Bot exclusions and qualified latest vetoes remain effective.
7. Different exact/case-folded checkout identities and unsafe imported JSON stop
   before review; identical immutable identity and unrelated paths remain supported.
8. Original recovery assertions survive unrelated preparation failure, while the
   two real-file barriers detect an actual durable-order regression.
9. Current documentation unequivocally requires v2 and the independent policy;
   v1 and absent policy cannot approve. All four locales preserve actionable states.

## 17. Requirements traceability

| Requirement | Owner | Executable evidence |
|---|---|---|
| IR977-R02/C11 and C63 | pure policy and immutable Git adapter | closed-policy, service-account and origin controls |
| IR977-R03/C29 | workspace resolution | frozen 14-row exact/case-folded pair |
| C27 | Node import binding | frozen 12-row JSON/pre/post pair |
| Existing SDK durability/recovery | journal and tests | three unchanged oracles, exact records and two mutant-detecting barriers |
| Authority UX/migration | current docs/catalog/presentation | specification, documentation, localization and setup acceptance checks |

## 18. Implementation sequence

Specify the independent root and precedence; add types and closed parser; prove
eligibility before/after; read the correct immutable origin and prove adapter
negatives; integrate existing operation freshness; update presentation/docs/catalog;
validate all final source and actual package/native gates; publish review replies;
merge only after admission. Actual target curation/installation follows separately.

## 19. Definition of Done

- [ ] Every normative requirement has executable acceptance and traceability.
- [ ] Pure/adapter/composition boundaries, numeric budget and all stronger coverage floors pass.
- [ ] Configuration, v2 statement, migration, freshness and retained-effect recovery agree.
- [ ] Current UX, four locales, documentation and generated catalog are validated.
- [ ] Originals, negatives, source/package identities and safe review evidence are retained.
- [ ] All current-source native CI/Commit/Review jobs and complete review parts pass or are causally resolved.
- [ ] No source-readiness decision remains; operational curation/review/install evidence is stated separately.

## 20. References and decisions

Apply the product specification standard, original admitted companion and owning
organization/setup SDD. Use GitHub's documented User/machine-user distinction.
Reject another self-asserted string as an independent eligibility source, account
name heuristics, GitHub topics, blanket executable trust flags and new privileged
identity services. Choose the fixed policy on the already required trusted revision.
Actual 174 qualification, paired 42, platform observations and native installation
remain outside this source correction and retain their existing admission gates.
