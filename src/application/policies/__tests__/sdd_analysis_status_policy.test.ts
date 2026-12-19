import { renderSddAnalysisStatus } from '../sdd_analysis_status_policy';

describe('SDD ownership status', () => {
  const paths = Array.from({ length: 32 }, (_, index) => `specs/owner-${index + 1}.md`);

  it('explains bounded catalog choices and how to confirm a new owner in both locales', () => {
    const candidates = [{ id: 'existing-owner', paths }];
    const english = renderSddAnalysisStatus(42, 'en-US', 'behavior-owner-ambiguous', candidates);
    const spanish = renderSddAnalysisStatus(42, 'es-ES', 'behavior-owner-ambiguous', candidates);
    expect(english).toContain('bounded list; inspect the full catalog');
    expect(english).toContain('SDD owner: <new ID>');
    expect(spanish).toContain('lista limitada; consulta el catálogo completo');
    expect(spanish).toContain('SDD owner: <ID nuevo>');
    expect(english).toContain('specs/owner-32.md');
  });
});
