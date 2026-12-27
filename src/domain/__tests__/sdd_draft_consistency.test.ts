import { assertSddCaseMinimumCapacity, readSddCaseInventoryIds, renderSddDerivedTables, reservedSddCaseIds, suppliedSddCaseIds,
  validateSddRiskBudget,
  validateSuppliedSddCaseIds, validateSddDraftConsistency, type SddConsistencyReason } from '../sdd_draft_consistency';
import { sddCaseReferenceFixture, sddConsistencyFixture } from '../../testing/sdd_consistency_fixture';

const inventory = {
  files: new Set(['docs/payments.mdx', 'docs/my_guide.mdx', 'backend/app.kt']),
  directories: new Set(['docs', 'backend']), blocked: new Set(['docs/link', 'submodule']),
};
const owners = [{ path: 'specs/payments.md', markdown: 'payments-C01: Missing bearer returns 401.' },
  { path: 'specs/other.md', markdown: 'payments-session-C09: Expired principal returns 401.' }];
const validate = (markdown: string) => validateSddDraftConsistency(markdown, owners, inventory, 'specs/change.md');

describe('generated SDD consistency', () => {
  it('accepts a risk budget grounded in multiple concrete case behaviors without copying a whole scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Missing credentials and valid credentials preserve the accepted principal.',
    );
    expect(() => validateSddRiskBudget(markdown)).not.toThrow();
  });

  it('1253 C210: treats an unrelated user as the subject of a concrete protected-access risk', () => {
    const markdown = sddConsistencyFixture().replace(/Missing credentials return 401\./gu,
      'Deny unrelated users access to protected payment reports.').replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Deny unrelated users access to protected payment reports.');
    expect(() => validateSddRiskBudget(markdown)).not.toThrow();
    expect(() => validateSddRiskBudget(markdown.replace(
      'Deny unrelated users access to protected payment reports. |',
      'Deny unrelated users access to protected payment reports; unrelated to this risk. |')))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 C212: rejects two case IDs with the same executable scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Valid credentials produce an accepted principal.', 'missing credentials return 401!');
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'duplicate-scenario', section: 14 })] }) }));
  });

  it('1253 C282: a renamed retained-owner scenario cannot count as a new case', () => {
    for (const header of ['| Case ID | Area | Requirements | Scenario |',
      '|Case ID|Area|Requirements|Scenario|']) {
      const retained = [{ path: 'specs/payments.md', markdown: [
        '## 14. Test inventory', header,
        '|---|---|---|---|',
        '| prior-payments-C01 | Policy | G-01 | Missing credentials return 401. |',
      ].join('\n') }];
      expect(() => validateSddDraftConsistency(sddConsistencyFixture(), retained, inventory, 'specs/change.md'))
        .toThrow(expect.objectContaining({ reason: 'case-identity', diagnostic: expect.objectContaining({
          facts: [expect.objectContaining({ detail: 'duplicate-retained-scenario', section: 14 })],
        }) }));
      retained[0].markdown = retained[0].markdown.replace('return 401.', 'return 403.');
      expect(() => validateSddDraftConsistency(sddConsistencyFixture(), retained, inventory, 'specs/change.md'))
        .not.toThrow();
    }
  });

  it('1253 C282: a malformed retained inventory cannot silently authorize a duplicate', () => {
    const header = '| Case ID | Area | Requirements | Scenario |';
    const row = '| prior-payments-C01 | Policy | G-01 | Missing credentials return 401. |';
    const validateOwner = (lines: string[]) => validateSddDraftConsistency(
      sddConsistencyFixture(), [{ path: 'specs/payments.md', markdown: lines.join('\n') }],
      inventory, 'specs/change.md');
    expect(() => validateOwner(['## 14. Legacy notes', '| Identifier | Behavior |', '|---|---|',
      '| prior-payments-C01 | Missing credentials return 401. |'])).not.toThrow();
    expect(() => validateOwner(['## 14. Test inventory', header, '|---|---|wrong|---|', row]))
      .toThrow(expect.objectContaining({ reason: 'case-identity', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'table-separator', section: 14 })],
      }) }));
    expect(() => validateOwner(['## 14. Test inventory', header, '|---|---|---|---|',
      '| prior-payments-C01 | Policy | Missing credentials return 401. |']))
      .toThrow(expect.objectContaining({ reason: 'case-identity', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'table-columns', section: 14 })],
      }) }));
  });

  it('1253 C283: a copied scenario that denies its risk cannot ground an allocation', () => {
    const markdown = sddConsistencyFixture()
      .replace('Missing credentials return 401; valid credentials are accepted.',
        'Missing credentials return 401; this does not pose a risk.')
      .replace('| payments-change-C01 | Policy | G-01 | Missing credentials return 401. |',
        '| payments-change-C01 | Policy | G-01 | Missing credentials return 401; this does not pose a risk. |');
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({ reason: 'case-budget',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })] }) }));
  });

  it('1253 C217: trailing comma cannot make a duplicate scenario distinct', () => {
    const markdown = sddConsistencyFixture().replace(
      'Valid credentials produce an accepted principal.', 'Missing credentials return 401,');
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'duplicate-scenario', section: 14 })] }) }));
  });
  it('1253 C264: ordinal labels cannot make one executable scenario distinct', () => {
    const markdown = sddConsistencyFixture()
      .replace('Missing credentials return 401.', 'Missing credentials return 401 (scenario 1).')
      .replace('Valid credentials produce an accepted principal.', 'Missing credentials return 401 (scenario 2).');
    expect(() => readSddCaseInventoryIds(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'duplicate-scenario', section: 14 })] }) }));
    expect(readSddCaseInventoryIds(sddConsistencyFixture().replace(
      'Valid credentials produce an accepted principal.', 'Missing credentials return 403 (scenario 2).'))).toHaveLength(3);
  });
  it('1253 C296: a contraction does not create a second executable scenario', () => {
    const markdown = sddConsistencyFixture()
      .replace('Missing credentials return 401.', 'The token is not valid and returns 401.')
      .replace('Valid credentials produce an accepted principal.', "The token isn't valid and returns 401.");
    expect(() => readSddCaseInventoryIds(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'duplicate-scenario', section: 14 })] }) }));
    expect(readSddCaseInventoryIds(markdown.replace("The token isn't valid and returns 401.",
      'The token is valid and returns 401.'))).toHaveLength(3);
  });
  it('1253 review: perfect-tense negative contractions retain scenario identity', () => {
    const markdown = sddConsistencyFixture()
      .replace('Missing credentials return 401.', 'The credential has not expired and returns 200.')
      .replace('Valid credentials produce an accepted principal.', "The credential hasn't expired and returns 200.");
    expect(() => readSddCaseInventoryIds(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'duplicate-scenario', section: 14 })] }) }));
    expect(readSddCaseInventoryIds(markdown.replace("The credential hasn't expired and returns 200.",
      'The credential has expired and returns 200.'))).toHaveLength(3);
  });
  it('1253 C236: paraphrasing the same precondition and outcome does not create another case', () => {
    const markdown = sddConsistencyFixture().replace(
      'Valid credentials produce an accepted principal.',
      'When credentials are missing, the endpoint responds with HTTP 401 as expected.');
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: expect.objectContaining({ facts: [expect.objectContaining({ detail: 'duplicate-scenario', section: 14 })] }) }));
    expect(readSddCaseInventoryIds(sddConsistencyFixture().replace(
      'Valid credentials produce an accepted principal.', 'Missing credentials return 403.'))).toHaveLength(3);
    expect(readSddCaseInventoryIds(sddConsistencyFixture().replace(
      'Valid credentials produce an accepted principal.', 'Missing credentials do not return 401.'))).toHaveLength(3);
  });

  it('1253 C237: reversing ordered actions creates a distinct executable scenario', () => {
    const markdown = sddConsistencyFixture()
      .replace('Missing credentials return 401.', 'Authenticate the user, then authorize the payment.')
      .replace('Valid credentials produce an accepted principal.',
        'Authorize the payment, then authenticate the user.');
    expect(readSddCaseInventoryIds(markdown)).toHaveLength(3);
  });

  it('rejects a budget rationale that disclaims the very risk assigned to its cases', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risk applies to the assigned Policy cases.',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('rejects a grounded scenario when its rationale says no risks exist for it', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risks exist for Missing credentials return 401; valid credentials are accepted.',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('1253 C251: a copied scenario described as not considered a risk cannot ground its rationale', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Missing credentials return 401; valid credentials are accepted, but this is not considered a risk.',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('rejects a grounded scenario preceded by a plural no-risks disclaimer', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risks: Missing credentials return 401; valid credentials are accepted.',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('1253 C227: a disclaimed inventory scenario cannot ground an unchanged risk rationale', () => {
    const markdown = sddConsistencyFixture().replace(
      '| payments-change-C01 | Policy | G-01 | Missing credentials return 401. |',
      '| payments-change-C01 | Policy | G-01 | This is not a risk: Missing credentials return 401. |',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('1253 C232: a scenario denying coverage cannot ground a copied area rationale', () => {
    const markdown = sddConsistencyFixture()
      .replace('Missing credentials return 401; valid credentials are accepted.',
        'This case does not cover token expiry; valid credentials are accepted.')
      .replace('| payments-change-C01 | Policy | G-01 | Missing credentials return 401. |',
        '| payments-change-C01 | Policy | G-01 | This case does not cover token expiry. |');
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('1253 C290: an explicit real-risk denial cannot ground a copied scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Missing credentials return 401; valid credentials are accepted. This is not a real risk.',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('1253 C298: a meaningful-risk denial cannot ground a copied scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Missing credentials return 401; valid credentials are accepted. No meaningful risk comes from this change.',
    );
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }),
    }));
  });

  it('reserves every operative requirement row before admitting an explicit case minimum', () => {
    expect(() => assertSddCaseMinimumCapacity(8190, 2)).not.toThrow();
    expect(() => assertSddCaseMinimumCapacity(8191, 2)).toThrow(expect.objectContaining({
      reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'minimum-row-capacity', expected: 8190, observed: 8191 })],
      }),
    }));
    const markdown = sddConsistencyFixture();
    expect(() => validateSddDraftConsistency(markdown, owners, inventory, 'specs/change.md', false, 8191))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('retains explicit case definitions from request and answers, deduplicating them and excluding immutable owner identities', () => {
    expect(suppliedSddCaseIds([
      'payments-C01: Retained owning acceptance.\npayments-change-C01: Missing credentials return 401.\n- `payments-change-C02`: Valid credentials succeed.',
      '1. **payments-change-C03**: Publishing preserves the principal.\npayments-change-C01: The same definition repeated.',
    ], owners)).toEqual(['payments-change-C01', 'payments-change-C02', 'payments-change-C03']);
  });

  it.each([
    'See payments-change-C01 for the retained baseline.',
    '> payments-change-C01: Quoted example.',
    '    payments-change-C01: Indented example.',
    '\tpayments-change-C01: Indented example.',
    '```md\npayments-change-C01: Fenced example.\n```',
    '<!-- payments-change-C01: Hidden example. -->',
    'C01: Short designator.\nHTTP-C1 component has a technical name.',
    '| Case ID | Reference |\n|---|---|\n| payments-change-C01 | Retained baseline |',
  ])('does not promote references or non-operative examples to new definitions: %s', input => {
    expect(suppliedSddCaseIds([input], [])).toEqual([]);
    expect(() => validateSuppliedSddCaseIds('No draft needs parsing when no definitions were supplied.', [])).not.toThrow();
  });

  it('reads operative Case ID tables with observable scenarios and preserves code-wrapped identities', () => {
    const definitions = '| Case ID | Scenario |\n|:---|---:|\n| `payments-change-C01` | Missing credentials return 401. |\n'
      + '| payments-change-C02 | Valid credentials succeed. |\n\npayments-change-C03: Publishing preserves the principal.';
    const supplied = suppliedSddCaseIds([definitions, '| Case ID | Assertion |\n|---|---|\n| payments-change-C03 | Publishing preserves the principal. |'], []);
    expect(supplied).toHaveLength(3);
    const markdown = sddConsistencyFixture().replace('| payments-change-C01 |', '| `payments-change-C01` |');
    expect(() => validateSuppliedSddCaseIds(markdown, supplied)).not.toThrow();
  });

  it('ignores malformed, empty and non-case table entries while reading subsequent real declarations', () => {
    const definitions = '| Case ID | Assertion |\n|---|bad|\n| invalid-change-C01 | Invalid separator |\n\n'
      + '| Case ID | Assertion |\n|---|---|\n| payments-change-C01 | Missing credentials return 401. |\n'
      + '| payments-change-C02 | |\n| C03 | Short identity |\n| extra-change-C01 | Extra | column |\n\n'
      + 'payments-change-C03: Publishing preserves the principal.';
    expect(suppliedSddCaseIds([definitions, '| Case ID | Scenario |', '| Case ID | Scenario |\n|---|',
      '| Case ID | Assertion |\n|---|---|'], [])).toEqual(['payments-change-C01', 'payments-change-C03']);
  });

  it('rejects renamed inventory aliases even when counts, assertions and prose references are retained', () => {
    const supplied = ['payments-change-C01', 'payments-change-C02', 'payments-change-C03'];
    const renamed = sddConsistencyFixture('renamed-change') + '\nReferences: ' + supplied.join(', ');
    expect(() => validateSuppliedSddCaseIds(renamed, supplied)).toThrow(expect.objectContaining({ reason: 'case-identity',
      diagnostic: { reason: 'case-identity', phase: 'validation', facts: [{ detail: 'case-identity', section: 14, expected: 3, observed: 0 }] } }));
  });

  it('reports only bounded counts for partial preservation without echoing supplied identifiers', () => {
    expect(() => validateSuppliedSddCaseIds(sddConsistencyFixture(), ['payments-change-C01', 'private-refinement-C99']))
      .toThrow(expect.objectContaining({ diagnostic: { reason: 'case-identity', phase: 'validation',
        facts: [{ detail: 'case-identity', section: 14, expected: 2, observed: 1 }] } }));
  });

  it('accepts complete tables with an independently scoped case namespace and exact reverse mappings', () => {
    expect(() => validate(sddConsistencyFixture())).not.toThrow();
  });

  it.each(['omitted', 'reference', 'update'] as const)('rejects a new SDD declared as %s even when a self-link resolves to its path', change => {
    const row = '| specs/change.md | create |';
    const markdown = sddConsistencyFixture().replace(row, change === 'omitted' ? '' : `| specs/change.md | ${change} |`) + '\n[Draft](./change.md)';
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'repository-path' }));
  });

  it('accepts a declared update to an immutable existing SDD', () => {
    const existing = { ...inventory, files: new Set([...inventory.files, 'specs/change.md']) };
    expect(() => validateSddDraftConsistency(sddConsistencyFixture('payments-change', 'specs/change.md', 'update'), owners, existing, 'specs/change.md')).not.toThrow();
  });

  it.each(['omitted', 'reference', 'create'] as const)('rejects an existing SDD declared as %s', change => {
    const existing = { ...inventory, files: new Set([...inventory.files, 'specs/change.md']) };
    const markdown = sddConsistencyFixture().replace('| specs/change.md | create |', change === 'omitted' ? '' : `| specs/change.md | ${change} |`);
    expect(() => validateSddDraftConsistency(markdown, owners, existing, 'specs/change.md')).toThrow(expect.objectContaining({ reason: 'repository-path' }));
  });

  it('rejects a canonical table truncated before its separator', () => {
    const markdown = `${sddConsistencyFixture().split('| Requirement | Cases |')[0]}| Requirement | Cases |`;
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'requirement-mapping' }));
  });

  it('rejects an empty canonical traceability table', () => {
    const markdown = sddConsistencyFixture().split('| Requirement | Cases |')[0] + '| Requirement | Cases |\n|---|---|\n';
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'requirement-mapping' }));
  });

  it('keeps shorter and mismatched fence markers inside the excluded example', () => {
    expect(reservedSddCaseIds([{ path: 'specs/examples.md', markdown: '````md\n```\n~~~\nignored-C01\n````\nretained-C01' }])).toEqual(['retained-C01']);
  });

  it.each([
    ['```', '```not-close'], ['```', '````not-close'], ['```', '``` \ttext'], ['```', '    ```'],
    ['~~~', '~~~not-close'], ['~~~', '~~~~not-close'], ['~~~', '~~~ \ttext'], ['~~~', '    ~~~'],
  ])('does not expose a fenced contract after the invalid closing line %j / %j', (marker, closing) => {
    const markdown = `${marker}md\n${closing}\n${sddConsistencyFixture()}\n${marker}\nretained-C01`;
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'requirement-mapping' }));
    expect(reservedSddCaseIds([{ path: 'specs/examples.md', markdown }])).toEqual(['retained-C01']);
  });

  it.each(['```', '~~~'])('accepts a longer %s closing fence with trailing spaces and tabs', marker => {
    const markdown = `${marker}md\nignored-C01\n   ${marker}${marker[0]} \t\n${sddConsistencyFixture()}`;
    expect(() => validate(markdown)).not.toThrow();
  });

  it.each(['```', '~~~'])('does not erase an HTML comment that makes a %s closing fence invalid', marker => {
    const markdown = `${marker}md\n${marker}<!-- not a closing fence -->\n${sddConsistencyFixture()}`;
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'requirement-mapping' }));
  });

  it('keeps comment syntax literal inside a fence so it cannot hide the visible contract after the close', () => {
    expect(() => validate('```md\n<!--\n```\n' + sddConsistencyFixture())).not.toThrow();
  });

  it('ignores a fence marker inside an HTML comment without hiding the visible contract after the comment', () => {
    expect(() => validate('<!--\n```md\n-->\n' + sddConsistencyFixture())).not.toThrow();
  });

  it('keeps owner identities around multiple inline comments while excluding their hidden identities', () => {
    const markdown = 'first-C01<!-- hidden-C01 -->middle-C01<!-- hidden-C02 -->final-C01';
    expect(reservedSddCaseIds([{ path: 'specs/examples.md', markdown }])).toEqual(['final-C01', 'first-C01', 'middle-C01']);
  });

  it('does not let an unclosed HTML comment expose its contract', () => {
    expect(() => validate(`<!--\n${sddConsistencyFixture()}`)).toThrow(expect.objectContaining({ reason: 'requirement-mapping' }));
  });

  it.each([
    ['primary collision', (s: string) => s.replace(/payments-change-C01/gu, 'payments-C01')],
    ['companion collision', (s: string) => s.replace(/payments-change-C01/gu, 'payments-session-C09')],
    ['duplicate definition', (s: string) => s.replace(/payments-change-C02/gu, 'payments-change-C01')],
    ['shorthand identity', (s: string) => s.replace(/payments-change-C02/gu, 'C02')],
    ['unknown reference', (s: string) => `${s}\nSee payments-missing-C99.`],
    ['missing inventory', (s: string) => s.replace('Case ID | Area', 'Other ID | Area')],
    ['hidden inventory', (s: string) => s.replace('| Case ID | Area', '<!--\n| Case ID | Area').replace('## 15.', '-->\n## 15.')],
    ['fenced inventory', (s: string) => s.replace('| Case ID | Area', '```md\n| Case ID | Area').replace('## 15.', '```\n## 15.')],
    ['malformed inventory separator', (s: string) => s.replace('|---|---|---|---|', '|---|---|bad|---|')],
    ['empty scenario', (s: string) => s.replace('Missing credentials return 401.', '')],
    ['extra inventory column', (s: string) => s.replace('Missing credentials return 401. |', 'Missing credentials return 401. | extra |')],
  ])('rejects %s before publication', (_name, mutate) => {
    expect(() => validate(mutate(sddConsistencyFixture()))).toThrow(expect.objectContaining({ reason: 'case-identity' }));
  });

  it.each([
    ['offsetting area errors', (s: string) => s.replace('| Policy | 2 |', '| Policy | 1 |').replace('| Adapter | 1 |', '| Adapter | 2 |')],
    ['unknown area', (s: string) => s.replace('| Adapter | G-02 |', '| Browser | G-02 |')],
    ['missing total', (s: string) => s.replace('| **Total** | **3** | No double counting |', '')],
    ['incorrect total', (s: string) => s.replace('**3**', '**4**')],
    ['zero allocation', (s: string) => s.replace('| Policy | 2 |', '| Policy | 0 |')],
    ['placeholder count', (s: string) => s.replace('| Policy | 2 |', '| Policy | <n> |')],
    ['unsafe integer', (s: string) => s.replace('| Policy | 2 |', '| Policy | 9007199254740992 |')],
    ['duplicate area', (s: string) => s.replace('| Adapter | 1 |', '| Policy | 1 |')],
    ['row after total', (s: string) => s.replace('| **Total** | **3** | No double counting |', '| **Total** | **3** | No double counting |\n| Extra | 1 | Duplicate |')],
    ['prose bypass', (s: string) => s.replace('Minimum distinct cases', 'Unknown budget') + '\nAt least 3 distinct cases.'],
    ['duplicate budget', (s: string) => s.replace('## 16.', '## 14. Testing strategy\n## 16.')],
  ])('rejects %s even if numeric prose or the grand total appears valid', (_name, mutate) => {
    const reason = _name === 'duplicate budget' ? 'case-identity' : 'case-budget';
    expect(() => validate(mutate(sddConsistencyFixture()))).toThrow(expect.objectContaining({ reason }));
  });

  it.each([
    ['one-sided requirement', (s: string) => s.replace('| G-02 | payments-change-C03 |', '| G-02 | payments-change-C02 |')],
    ['undefined requirement', (s: string) => s.replace('| Adapter | G-02 |', '| Adapter | G-09 |')],
    ['missing requirement coverage', (s: string) => s.replace('| G-02 | Preserve', '| G-09 | Preserve')],
    ['generic documentation check', (s: string) => s.replace('| G-02 | payments-change-C03 |', '| G-02 | documentation check |')],
    ['undefined case', (s: string) => s.replace('| G-02 | payments-change-C03 |', '| G-02 | C03 |')],
    ['duplicate mapping', (s: string) => s.replace('| G-02 | payments-change-C03 |', '| G-01 | payments-change-C03 |')],
    ['duplicate goal', (s: string) => s.replace('| G-02 | Preserve', '| G-01 | Preserve')],
    ['duplicate case requirement', (s: string) => s.replace('| Policy | G-01 |', '| Policy | G-01, G-01 |')],
    ['empty reverse links', (s: string) => s.replace('| G-02 | payments-change-C03 |', '')],
    ['missing requirement table', (s: string) => s.replace('| Requirement | Behavior |', '| Goal | Behavior |')],
    ['uncovered goal', (s: string) => s.replace('| G-02 | Preserve the accepted principal through publication. |', '| G-02 | Preserve the accepted principal through publication. |\n| G-03 | Describe recovery. |')],
    ['missing traceability table', (s: string) => s.replace('| Requirement | Cases |', '| Requirement | Evidence |')],
  ])('rejects %s', (_name, mutate) => {
    const reason = _name === 'undefined case' ? 'case-identity' : 'requirement-mapping';
    expect(() => validate(mutate(sddConsistencyFixture()))).toThrow(expect.objectContaining({ reason }));
  });

  it.each([
    ['nonexistent update', (s: string) => s.replace('docs/payments.mdx', 'docs/cloud-development-environment.md')],
    ['existing file declared new', (s: string) => s.replace('| update |', '| create |')],
    ['directory as file', (s: string) => s.replace('docs/payments.mdx', 'docs')],
    ['unsupported action', (s: string) => s.replace('| update |', '| someday |')],
    ['duplicate path', (s: string) => s.replace('| docs/payments.mdx | update |', '| docs/payments.mdx | update |\n| docs/payments.mdx | reference |')],
    ['traversal in table', (s: string) => s.replace('docs/payments.mdx', '../outside.mdx')],
    ['undeclared new citation', (s: string) => `${s}\nUpdate \`docs/missing.mdx\`.`],
    ['unformatted missing citation', (s: string) => `${s}\nUpdate docs/missing.mdx.`],
    ['unknown relative link', (s: string) => `${s}\n[Guide](../docs/missing.mdx)`],
    ['escaping link', (s: string) => `${s}\n[Guide](../../outside.mdx)`],
    ['invalid encoded link', (s: string) => `${s}\n[Guide](%broken)`],
    ['backslash path', (s: string) => s.replace('docs/payments.mdx', 'docs\\payments.mdx')],
    ['symlink proposal', (s: string) => s.replace('| docs/payments.mdx | update |', '| docs/link/new.md | create |')],
    ['submodule proposal', (s: string) => s.replace('| docs/payments.mdx | update |', '| submodule/new.md | create |')],
    ['file as parent', (s: string) => s.replace('| docs/payments.mdx | update |', '| backend/app.kt/new.md | create |')],
  ])('rejects %s against the immutable inventory', (_name, mutate) => {
    expect(() => validate(mutate(sddConsistencyFixture()))).toThrow(expect.objectContaining({ reason: 'repository-path' }));
  });

  it('allows intentional new files, relative file links, language-neutral paths, directories and external links', () => {
    const markdown = sddConsistencyFixture().replace('| docs/payments.mdx | update |', '| docs/new_guide.md | create |\n| backend/app.kt | reference |')
      + '\nSee `docs/new_guide.md`, `docs/my_guide.mdx`, `backend/`, `plain-text`, `/api/session`, `node command /path`, [self](./change.md), [existing](../docs/payments.mdx#intro), [same](#scope), [proposed](../docs/new_guide.md), [provider](https://example.test/path/file.md) and the retained payments-C01.';
    expect(() => validate(markdown)).not.toThrow();
  });

  it.each([
    ['docs/new.md', 'docs/new.md/child.md'],
    ['docs/new.md/child.md', 'docs/new.md'],
    ['docs/new.md', 'docs/new.md/nested/child.md'],
    ['docs/new.md/nested/child.md', 'docs/new.md'],
  ])('rejects incompatible proposed files %s and %s in either declaration order', (first, second) => {
    const markdown = sddConsistencyFixture().replace('| docs/payments.mdx | update |', `| ${first} | create |\n| ${second} | create |`);
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'repository-path' }));
  });

  it.each([
    ['docs/new/first.md', 'docs/new/second.md'],
    ['docs/new.md', 'docs/new.mdx/child.md'],
  ])('accepts compatible proposed files %s and %s', (first, second) => {
    const markdown = sddConsistencyFixture().replace('| docs/payments.mdx | update |', `| ${first} | create |\n| ${second} | create |`);
    expect(() => validate(markdown)).not.toThrow();
  });

  it.each([
    '../docs/payments.mdx?view=compact', '../docs/payments.mdx?view=compact#intro', './change.md?draft=1', '?view=compact',
  ])('resolves the repository pathname of relative destination %s without its query or fragment', href => {
    expect(() => validate(sddConsistencyFixture() + `\n[Guide](${href})`)).not.toThrow();
  });

  it.each([
    '../docs/missing.mdx?view=compact', '../docs/%broken.mdx?view=compact', '../docs/payments.mdx%3Fview=compact',
  ])('does not let a query or encoded query delimiter hide invalid repository evidence in %s', href => {
    expect(() => validate(sddConsistencyFixture() + `\n[Guide](${href})`)).toThrow(expect.objectContaining({ reason: 'repository-path' }));
  });

  it('reserves cases from every owner without treating hidden or fenced examples as definitions', () => {
    expect(reservedSddCaseIds([...owners, { path: 'specs/examples.md', markdown: '<!-- hidden-C01 -->\n```md\nexample-C01\n```' }]))
      .toEqual(['payments-C01', 'payments-session-C09']);
  });

  it('does not let a duplicate canonical inventory prove a single contract', () => {
    const markdown = sddConsistencyFixture().replace('## 15.', '| Case ID | Area | Requirements | Scenario |\n|---|---|---|---|\n| payments-extra-C01 | Policy | G-01 | Another case. |\n\n## 15.');
    expect(() => validate(markdown)).toThrow(expect.objectContaining({ reason: 'case-identity' satisfies SddConsistencyReason }));
  });

  it('reconciles shorthand legacy inventory rows against their fully qualified namespace', () => {
    expect(reservedSddCaseIds([{ path: 'specs/legacy.md', markdown: 'identity-access-C01 missing bearer; C02 invalid claims; C03 expired session.' }]))
      .toEqual(['identity-access-C01', 'identity-access-C02', 'identity-access-C03']);
  });

  it('reserves intermediate cases in a legacy shorthand range', () => {
    expect(reservedSddCaseIds([{ path: 'specs/legacy.md', markdown: 'identity-access-C01; C02–C05.' }]))
      .toEqual(['identity-access-C01', 'identity-access-C02', 'identity-access-C03', 'identity-access-C04', 'identity-access-C05']);
  });

  it('blocks an unreconcilable owner range rather than truncating its reservation', () => {
    expect(() => reservedSddCaseIds([{ path: 'specs/legacy.md', markdown: 'identity-access-C01; C02–C99999.' }])).toThrow('review the baseline');
  });
});


describe('Technical prose with literal48-case consistency', () => {
  const original = 'Existing household DEL/C1 read compatibility remains separate from stronger new-setup input validation.';
  it('sdd-case-ref-C25 accepts the reported fragment through the full consistency policy', () => {
    const markdown = sddCaseReferenceFixture(original);
    expect(markdown.match(/^\| entry-prose-C\d+ \|/gm)).toHaveLength(48);
    expect(() => validate(markdown)).not.toThrow();
  });
  it('1253 C261: the 48-case fixture stays distinct without ordinal labels', () => {
    const markdown = sddCaseReferenceFixture(original);
    const scenarios = [...markdown.matchAll(/^\| entry-prose-C\d+ \| [^|]+ \| [^|]+ \| ([^|]+) \|$/gmu)]
      .map(match => match[1]);
    expect(scenarios).toHaveLength(48);
    expect(new Set(scenarios.map(scenario => scenario.replace(/\d+/gu, '#'))).size).toBe(48);
  });
  it('sdd-case-ref-C26 retains byte-identical case rows and reverse mappings across technical wording', () => {
    const a = sddCaseReferenceFixture(original), b = sddCaseReferenceFixture(original.replace('DEL/C1', 'DEL and U+0080–U+009F'));
    expect(a.match(/^\| entry-prose-C\d+ \|.*$/gm)).toEqual(b.match(/^\| entry-prose-C\d+ \|.*$/gm));
    expect(a.split('## 17.')[1]).toBe(b.split('## 17.')[1]);
    expect(() => validate(a)).not.toThrow(); expect(() => validate(b)).not.toThrow();
  });
  it.each([
    ['sdd-case-ref-C27', 'case-identity', (s: string) => s.replace(/entry-prose-C01/gu, 'C01')],
    ['sdd-case-ref-C28', 'case-identity', (s: string) => s.replace(/entry-prose-C01/gu, 'payments-C01')],
    ['sdd-case-ref-C29', 'case-identity', (s: string) => s + '\nSee entry-unknown-C99.'],
    ['sdd-case-ref-C30', 'case-identity', (s: string) => s.replace('| G-01 | entry-prose-C01, ', '| G-01 | C01, ')],
    ['sdd-case-ref-C31', 'requirement-mapping', (s: string) => s.replace('| G-01 | entry-prose-C01, ', '| G-01 | ')],
    ['sdd-case-ref-C32', 'case-budget', (s: string) => s.replace('| Total | 48 |', '| Total | 47 |')],
  ])('%s retains its independent %s rejection', (_id, reason, mutate) => {
    expect(() => validate(mutate(sddCaseReferenceFixture(original)))).toThrow(expect.objectContaining({ reason }));
  });
  it('sdd-case-ref-C33 retains legacy shorthand and range reservations unchanged', () => {
    expect(reservedSddCaseIds([{ path: 'specs/legacy.md', markdown: 'retained-C01; C02–C05.' }]))
      .toEqual(['retained-C01','retained-C02','retained-C03','retained-C04','retained-C05']);
  });
  it('sdd-case-ref-C34 independently revalidates derived tables without rewriting technical prose', () => {
    const source = sddCaseReferenceFixture(original)
      .replace(/\| Area \| Minimum distinct cases[\s\S]*?(?=\| Case ID)/u, '{{SDD_CASE_BUDGET}}\n\n')
      .replace(/\| Requirement \| Cases \|[\s\S]*$/u, '{{SDD_REQUIREMENT_CASES}}\n');
    const assembled = renderSddDerivedTables(source, true);
    expect(assembled).toContain(original); expect(assembled.match(/^\| entry-prose-C\d+ \|/gm)).toHaveLength(48);
    expect(() => validate(assembled)).not.toThrow();
  });
  it.each(['<!-- Case C01 -->', '```md\nCase C01\n```'])('retains the owner visibility projection for a negative example: %s', example => {
    expect(() => validate(sddCaseReferenceFixture(original) + '\n' + example)).not.toThrow();
  });
});
