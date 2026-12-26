import { renderSddDerivedTables, validateSddDraftConsistency, validateSddRiskBudget } from '../sdd_draft_consistency';
import { sddConsistencyFixture } from '../../testing/sdd_consistency_fixture';

const budgetSlot = '{{SDD_CASE_BUDGET}}';
const traceabilitySlot = '{{SDD_REQUIREMENT_CASES}}';
const draft = () => sddConsistencyFixture()
  .replace(/\| Area \| Minimum distinct cases[\s\S]*?(?=\| Case ID)/u, `${budgetSlot}\n\n`)
  .replace(/\| Requirement \| Cases \|[\s\S]*$/u, `${traceabilitySlot}\n`);
const inventory = { files: new Set(['docs/payments.mdx']), directories: new Set(['docs']), blocked: new Set<string>() };
const validate = (markdown: string) => validateSddDraftConsistency(markdown, [], inventory, 'specs/change.md');

describe('SDD derived tables', () => {
  it.each([['invalid legacy draft', 'legacy invalid draft'], ['valid complete draft', sddConsistencyFixture()]])('preserves bytes when slots are absent: %s', (_name, markdown) => {
    expect(renderSddDerivedTables(markdown)).toBe(markdown);
  });

  it('derives exact area counts, total and reciprocal links without changing case definitions', () => {
    const markdown = renderSddDerivedTables(draft());
    expect(markdown).toContain('| Policy | 2 |');
    expect(markdown).toContain('| Adapter | 1 |');
    expect(markdown).toContain('| Total | 3 |');
    expect(markdown).toContain('| G-01 | payments-change-C01, payments-change-C02 |');
    expect(markdown).toContain('| G-02 | payments-change-C03 |');
    expect(markdown).toContain('| payments-change-C03 | Adapter | G-02 | Publishing preserves the principal. |');
    expect(markdown).not.toContain('{{SDD_');
    expect(() => validateSddDraftConsistency(markdown, [], inventory, 'specs/change.md', true))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(markdown)).toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validate(renderSddDerivedTables(draft(), true))).not.toThrow();
  });

  it('1253 C259: an explicit case minimum still produces a grounded area rationale', () => {
    const markdown = renderSddDerivedTables(draft(), false, 3);
    expect(markdown).toContain('| Policy | 2 | Missing credentials return 401. |');
    expect(markdown).not.toContain('Observable scenarios in the case inventory.');
    expect(() => validateSddDraftConsistency(markdown, [], inventory, 'specs/change.md', true, 3)).not.toThrow();
  });

  it('1253: rejects a positive but generic or ungrounded area budget', () => {
    const markdown = sddConsistencyFixture();
    expect(() => validateSddRiskBudget(markdown)).not.toThrow();
    expect(() => validateSddRiskBudget(markdown.replace('Missing credentials return 401; valid credentials are accepted.',
      'Observable scenarios in the case inventory.'))).toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(markdown.replace('Missing credentials return 401; valid credentials are accepted.',
      'Unrelated hosting capacity review.'))).toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: accepts a concrete paraphrase grounded in inventory outcomes', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Reject unauthenticated requests with 401; accept requests with valid credentials.');
    expect(() => validateSddRiskBudget(markdown)).not.toThrow();
  });

  it('1253 review: accepts a same-area three-term citation without the complete scenario phrase', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Missing credentials are refused; valid credentials receive an accepted principal.');
    expect(() => validateSddRiskBudget(markdown)).not.toThrow();
  });

  it('1253 review: one shared word cannot justify an unrelated budget rationale', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Credentials unicorn latency.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: an identifier and one topic word cannot justify an unrelated budget', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Credentials 401 unicorn latency.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: two shared words cannot stand in for a cited inventory scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Missing credentials expose unrelated audit events.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: a disclaimed exact scenario does not justify an area budget', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Not applicable: Missing credentials return 401; valid credentials are accepted. These cases are unrelated to the allocated risk.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: a case explicitly excluded from coverage cannot justify its budget', () => {
    const markdown = sddConsistencyFixture().replace(
      '| payments-change-C01 | Policy | G-01 | Missing credentials return 401. |',
      '| payments-change-C01 | Policy | G-01 | Not covered: Missing credentials return 401. |');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget', diagnostic: expect.objectContaining({
        facts: [expect.objectContaining({ detail: 'risk-justification', section: 14 })],
      }) }));
    expect(() => validateSddRiskBudget(sddConsistencyFixture())).not.toThrow();
  });

  it('1253 review: a Spanish relevance denial cannot justify an exact copied scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No es relevante: Missing credentials return 401; valid credentials are accepted.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: N/A cannot justify a positive area budget by quoting a scenario', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'N/A: Missing credentials return 401; valid credentials are accepted.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(sddConsistencyFixture())).not.toThrow();
  });

  it('1253 review: an exact scenario called not a risk cannot justify its allocation', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'This is not a risk: Missing credentials return 401; valid credentials are accepted.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risk: Missing credentials return 401; valid credentials are accepted.')))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(sddConsistencyFixture())).not.toThrow();
  });

  it('1253 review: no-risk-applies disclaimer cannot justify a positive budget', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risk applies: Missing credentials return 401; valid credentials are accepted.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risk score is returned: Missing credentials return 401; valid credentials are accepted.')))
      .not.toThrow();
    expect(() => validateSddRiskBudget(sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No risk is associated with this allocation: Missing credentials return 401; valid credentials are accepted.')))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('1253 review: no-risk-for disclaimer cannot borrow an exact scenario', () => {
    for (const rationale of [
      'No risk for missing credentials; Missing credentials return 401.',
      'Sin riesgo para credenciales ausentes; Missing credentials return 401.',
    ]) {
      expect(() => validateSddRiskBudget(sddConsistencyFixture().replace(
        'Missing credentials return 401; valid credentials are accepted.', rationale)))
        .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    }
  });

  it('1253 review: plural and causal risk denials cannot ground an allocated area', () => {
    for (const rationale of [
      "Missing credentials aren't a risk; valid credentials are accepted.",
      'No risk arises from missing credentials; valid credentials are accepted.',
    ]) {
      expect(() => validateSddRiskBudget(sddConsistencyFixture().replace(
        'Missing credentials return 401; valid credentials are accepted.', rationale)))
        .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    }
    expect(() => validateSddRiskBudget(sddConsistencyFixture())).not.toThrow();
  });

  it('1253-C255: a denial of risk in the cited behavior cannot justify a positive budget', () => {
    for (const rationale of [
      'There is no risk in missing credentials; Missing credentials return 401; valid credentials are accepted.',
      'No risk is present for missing credentials; Missing credentials return 401; valid credentials are accepted.',
    ]) {
      expect(() => validateSddRiskBudget(sddConsistencyFixture().replace(
        'Missing credentials return 401; valid credentials are accepted.', rationale)))
        .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    }
  });

  it('1253 review: a rationale cannot deny that its cited scenario is still relevant', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'No longer relevant: Missing credentials return 401; valid credentials are accepted.');
    expect(() => validateSddRiskBudget(markdown))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(sddConsistencyFixture())).not.toThrow();
  });

  it('1253 review: the publication consistency gate enforces risk grounding', () => {
    const markdown = sddConsistencyFixture().replace(
      'Missing credentials return 401; valid credentials are accepted.',
      'Observable scenarios in the case inventory.');
    expect(() => validateSddDraftConsistency(markdown, [], inventory, 'specs/change.md', true))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddDraftConsistency(sddConsistencyFixture(), [], inventory, 'specs/change.md', true)).not.toThrow();
  });

  it('1253 review: generated budget cannot justify a generic scenario by copying it', () => {
    const generic = draft().replace('Missing credentials return 401.', 'Observable scenarios in the case inventory.');
    const assembled = renderSddDerivedTables(generic, true);
    expect(assembled).toContain('| Policy | 2 | Observable scenarios in the case inventory. |');
    expect(() => validateSddRiskBudget(assembled)).toThrow(expect.objectContaining({ reason: 'case-budget' }));
    const laterGeneric = draft().replace('Valid credentials produce an accepted principal.',
      'Observable scenarios in the case inventory.');
    expect(() => validateSddRiskBudget(renderSddDerivedTables(laterGeneric, true)))
      .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    expect(() => validateSddRiskBudget(renderSddDerivedTables(draft(), true))).not.toThrow();
  });

  it('1253 review: technical identifiers make a concise cited scenario specific', () => {
    const concise = sddConsistencyFixture()
      .replace('Missing credentials return 401;', 'TLS 1.3 rejects SHA-1;')
      .replace('Missing credentials return 401.', 'TLS 1.3 rejects SHA-1.');
    expect(() => validateSddRiskBudget(concise)).not.toThrow();
    const vague = sddConsistencyFixture()
      .replace('Missing credentials return 401;', 'Payment behavior;')
      .replace('Missing credentials return 401.', 'Payment behavior.');
    expect(() => validateSddRiskBudget(vague)).toThrow(expect.objectContaining({ reason: 'case-budget' }));
  });

  it('sdd-source-grounding-C46: whole-line code wrappers are presentation while hidden or malformed slots remain invalid', () => {
    for (const newline of ['\n', '\r\n']) {
      const source = draft().replace(budgetSlot, '`' + budgetSlot + '`')
        .replace(traceabilitySlot, '`' + traceabilitySlot + '`').replace(/\n/gu, newline);
      const markdown = renderSddDerivedTables(source, true);
      expect(markdown).toContain('| Total | 3 |');
      expect(markdown).toContain('| G-01 | payments-change-C01, payments-change-C02 |');
      expect(markdown).not.toContain('`|');
      expect(() => validate(markdown)).not.toThrow();
    }
    for (const wrapper of ['``' + budgetSlot + '``', '`' + budgetSlot, 'Text `' + budgetSlot + '`',
      '<!-- `' + budgetSlot + '` -->', '```md\n`' + budgetSlot + '`\n```']) {
      expect(() => renderSddDerivedTables(draft().replace(budgetSlot, wrapper)))
        .toThrow(expect.objectContaining({ reason: 'case-budget' }));
    }
  });

  it('compiles the 96-case seven-area distribution from #694 without independent arithmetic or reverse edges', () => {
    const areas = [['F', 12], ['N', 14], ['A', 12], ['I', 16], ['V', 14], ['S', 16], ['E', 12]] as const;
    const rows = areas.flatMap(([area, count]) => Array.from({ length: count }, (_, index) =>
      `| browser694-${area}-C${String(index + 1).padStart(2, '0')} | ${area} | G-01, G-02 | Reject invalid ${area} credential with status ${index + 400}. |`));
    const source = draft().replace(/\| payments-change-C01[\s\S]*?(?=\n## 15\.)/u, `${rows.join('\n')}\n`);
    const markdown = renderSddDerivedTables(source, true);
    for (const [area, count] of areas) expect(markdown).toContain(`| ${area} | ${count} |`);
    expect(markdown).toContain('| Total | 96 |');
    const expectedIds = areas.flatMap(([area, count]) => Array.from({ length: count }, (_, index) =>
      `browser694-${area}-C${String(index + 1).padStart(2, '0')}`)).join(', ');
    expect(markdown).toContain(`| G-01 | ${expectedIds} |`);
    expect(markdown).toContain(`| G-02 | ${expectedIds} |`);
    expect(() => validate(markdown)).not.toThrow();
  });

  it('keeps a multi-requirement case in each reverse mapping and counts it only once', () => {
    const markdown = renderSddDerivedTables(draft().replace('| Adapter | G-02 |', '| Adapter | G-01, G-02 |'), true);
    expect(markdown).toContain('| G-01 | payments-change-C01, payments-change-C02, payments-change-C03 |');
    expect(markdown).toContain('| Total | 3 |');
    expect(() => validate(markdown)).not.toThrow();
  });

  it('handles CRLF and emphasized definition cells through the same visible-table parser', () => {
    const markdown = renderSddDerivedTables(draft().replace('| Policy | G-01 |', '| **Policy** | `G-01` |').replace(/\n/gu, '\r\n'), true);
    expect(markdown).toContain('| Policy | 2 |');
    expect(() => validate(markdown)).not.toThrow();
  });

  it.each([
    ['missing budget', (s: string) => s.replace(budgetSlot, ''), 'case-budget'],
    ['missing reverse links', (s: string) => s.replace(traceabilitySlot, ''), 'requirement-mapping'],
    ['duplicate budget', (s: string) => s.replace(budgetSlot, `${budgetSlot}\n${budgetSlot}`), 'case-budget'],
    ['duplicate reverse links', (s: string) => s.replace(traceabilitySlot, `${traceabilitySlot}\n${traceabilitySlot}`), 'requirement-mapping'],
    ['hidden duplicate budget', (s: string) => `${s}\n<!-- ${budgetSlot} -->`, 'case-budget'],
    ['hidden duplicate reverse links', (s: string) => `${s}\n<!-- ${traceabilitySlot} -->`, 'requirement-mapping'],
    ['wrong budget section', (s: string) => s.replace(budgetSlot, '').replace(traceabilitySlot, `${budgetSlot}\n${traceabilitySlot}`), 'case-budget'],
    ['wrong reverse section', (s: string) => s.replace(traceabilitySlot, '').replace(budgetSlot, `${budgetSlot}\n${traceabilitySlot}`), 'requirement-mapping'],
    ['fenced budget', (s: string) => s.replace(budgetSlot, `\`\`\`text\n${budgetSlot}\n\`\`\``), 'case-budget'],
    ['fenced reverse links', (s: string) => s.replace(traceabilitySlot, `~~~text\n${traceabilitySlot}\n~~~`), 'requirement-mapping'],
    ['commented budget', (s: string) => s.replace(budgetSlot, `<!-- ${budgetSlot} -->`), 'case-budget'],
    ['commented reverse links', (s: string) => s.replace(traceabilitySlot, `<!-- ${traceabilitySlot} -->`), 'requirement-mapping'],
    ['inline budget', (s: string) => s.replace(budgetSlot, `Example ${budgetSlot}`), 'case-budget'],
    ['inline reverse links', (s: string) => s.replace(traceabilitySlot, `Example ${traceabilitySlot}`), 'requirement-mapping'],
  ] as const)('rejects %s instead of interpreting an example or hiding a declaration', (_name, mutate, reason) => {
    expect(() => renderSddDerivedTables(mutate(draft()))).toThrow(expect.objectContaining({ reason }));
  });

  it.each([
    ['missing requirements', (s: string) => s.replace('Requirement | Behavior', 'Goal | Behavior'), 'requirement-mapping'],
    ['duplicate requirements', (s: string) => s.replace('| G-02 | Preserve', '| G-01 | Preserve'), 'requirement-mapping'],
    ['invalid requirement ID', (s: string) => s.replace(/G-02/gu, 'goal'), 'requirement-mapping'],
    ['missing inventory', (s: string) => s.replace('Case ID | Area', 'Test | Area'), 'case-identity'],
    ['malformed inventory', (s: string) => s.replace('|---|---|---|---|', '|---|---|bad|---|'), 'case-identity'],
    ['duplicate cases', (s: string) => s.replace(/payments-change-C02/gu, 'payments-change-C01'), 'case-identity'],
    ['shorthand case', (s: string) => s.replace(/payments-change-C02/gu, 'C02'), 'case-identity'],
    ['undefined requirement', (s: string) => s.replace('| Adapter | G-02 |', '| Adapter | G-09 |'), 'requirement-mapping'],
    ['duplicate edge', (s: string) => s.replace('| Adapter | G-02 |', '| Adapter | G-02, G-02 |'), 'requirement-mapping'],
    ['uncovered requirement', (s: string) => s.replace('| Adapter | G-02 |', '| Adapter | G-01 |'), 'requirement-mapping'],
    ['reserved total area', (s: string) => s.replace('| Adapter | G-02 |', '| Total | G-02 |'), 'case-budget'],
  ] as const)('rejects %s without inventing, dropping or relabeling a definition', (_name, mutate, reason) => {
    expect(() => renderSddDerivedTables(mutate(draft()))).toThrow(expect.objectContaining({ reason }));
  });

  it.each([
    ['contradictory supplied budget', (s: string) => s.replace(budgetSlot, `${budgetSlot}\n| Area | Minimum distinct cases | Behaviors/risks covered |\n|---|---|---|\n| Total | 1 | Wrong |`), 'case-budget'],
    ['contradictory supplied reverse links', (s: string) => s.replace(traceabilitySlot, `${traceabilitySlot}\n| Requirement | Cases |\n|---|---|\n| G-01 | payments-change-C03 |`), 'requirement-mapping'],
    ['missing immutable path', (s: string) => s.replace('docs/payments.mdx', 'docs/absent.mdx'), 'repository-path'],
    ['bare case alias in prose', (s: string) => `${s}\nSee C03.`, 'case-identity'],
  ] as const)('preserves the writer rejection for %s', (_name, mutate, reason) => {
    expect(() => validate(renderSddDerivedTables(mutate(draft()), true))).toThrow(expect.objectContaining({ reason }));
  });

  it('does not authorize a case identity reserved by an immutable owner', () => {
    const markdown = renderSddDerivedTables(draft());
    expect(() => validateSddDraftConsistency(markdown,
      [{ path: 'specs/owner.md', markdown: 'payments-change-C01 already owns a different behavior.' }], inventory, 'specs/change.md'))
      .toThrow(expect.objectContaining({ reason: 'case-identity' }));
  });
});
