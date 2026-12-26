/** Visible canonical tables shared by pure consistency and real Git publication fixtures. */
export function sddConsistencyFixture(prefix = 'payments-change', sddPath = 'specs/change.md', change: 'create' | 'update' = 'create'): string {
  return `# Payment behavior

- Status: Draft
- Owners: Maintainers

## 1. Executive summary
${'Preserve authorization, immutable evidence and the existing owning product contract. '.repeat(18)}

## 4. Goals
| Requirement | Behavior |
|---|---|
| G-01 | Reject missing credentials and accept valid credentials. |
| G-02 | Preserve the accepted principal through publication. |

## 8. Clean Architecture
The domain owns pure decisions; the workspace adapter reads immutable Git objects and the application coordinates validation before publication.

## 14. Testing strategy
| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Policy | 2 | Missing credentials return 401; valid credentials are accepted. |
| Adapter | 1 | Publishing preserves the principal. |
| **Total** | **3** | No double counting |

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| ${prefix}-C01 | Policy | G-01 | Missing credentials return 401. |
| ${prefix}-C02 | Policy | G-01 | Valid credentials produce an accepted principal. |
| ${prefix}-C03 | Adapter | G-02 | Publishing preserves the principal. |

## 15. Documentation
| Path | Change |
|---|---|
| docs/payments.mdx | update |
| ${sddPath} | ${change} |

## 16. Acceptance scenarios
The three cases above are observable product outcomes; runtime and security review remain separate acceptance gates.

## 17. Requirements traceability
| Requirement | Cases |
|---|---|
| G-01 | ${prefix}-C01, ${prefix}-C02 |
| G-02 | ${prefix}-C03 |
`;
}

/** Forty-eight distinct hypothetical input scenarios; these are not executed SDK regressions. */
export function sddCaseReferenceFixture(prose: string, sddPath = 'specs/change.md', change: 'create' | 'update' = 'create'): string {
  const prefix = 'entry-prose';
  const cases = Array.from({ length: 48 }, (_, index) => `${prefix}-C${String(index + 1).padStart(2, '0')}`);
  const invalidCredentials = [
    'absent bearer header', 'empty bearer token', 'malformed authorization scheme', 'expired token',
    'revoked token', 'invalid signature', 'unknown signing key', 'wrong issuer', 'wrong audience',
    'future not-before claim', 'replayed nonce', 'corrupted token encoding',
  ];
  const acceptedRoles = [
    'viewer', 'editor', 'billing', 'auditor', 'operator', 'support',
    'owner', 'approver', 'issuer', 'treasury', 'partner', 'administrator',
  ];
  const publishedTransitions = [
    'invoice creation', 'invoice update', 'invoice cancellation', 'refund issuance',
    'payment settlement', 'payout reconciliation', 'account opening', 'account closure',
    'chargeback recording', 'hold release', 'transfer reversal', 'mandate suspension',
    'mandate approval', 'mandate rejection', 'fee posting', 'fee waiver',
    'debit scheduling', 'debit cancellation', 'authorization capture', 'authorization expiry',
    'beneficiary verification', 'billing-contact rotation', 'statement import', 'ledger export',
  ];
  const scenarios = [
    ...invalidCredentials.map(condition => `A ${condition} rejects payment authorization with 401.`),
    ...acceptedRoles.map(role => `A valid ${role} credential identifies the accepted ${role} principal.`),
    ...publishedTransitions.map(transition => `Publishing a ${transition} event preserves the accepted principal in its audit record.`),
  ];
  const budget = '| Area | Minimum distinct cases | Behaviors/risks covered |\n|---|---:|---|\n'
    + `| Policy | 24 | ${scenarios[0]} |\n| Adapter | 24 | ${scenarios[24]} |\n`
    + '| Total | 48 | No double counting |\n\n';
  const inventory = '| Case ID | Area | Requirements | Scenario |\n|---|---|---|---|\n'
    + cases.map((id, index) => `| ${id} | ${index < 24 ? 'Policy | G-01' : 'Adapter | G-02'} | ${scenarios[index]} |`).join('\n') + '\n\n';
  const reverse = '| Requirement | Cases |\n|---|---|\n| G-01 | ' + cases.slice(0, 24).join(', ') + ' |\n| G-02 | ' + cases.slice(24).join(', ') + ' |\n';
  return sddConsistencyFixture(prefix, sddPath, change)
    .replace('## 8.', '## 6. Functional behavior\n' + prose + '\n\n## 8.')
    .replace(/\| Area \| Minimum distinct cases[\s\S]*?(?=\| Case ID)/u, () => budget)
    .replace(/\| Case ID \| Area[\s\S]*?(?=## 15\.)/u, () => inventory)
    .replace(/\| Requirement \| Cases \|[\s\S]*$/u, () => reverse);
}
