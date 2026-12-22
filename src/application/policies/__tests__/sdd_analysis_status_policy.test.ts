import { renderSddAnalysisStatus } from '../sdd_analysis_status_policy';
import { isSddCatalogOwnerPath } from '../../../domain/sdd_catalog_compatibility';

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

  it('directs the maintainer to the catalog when four shown owners may omit others', () => {
    const candidates = Array.from({ length: 4 }, (_, index) => ({
      id: `owner-${index + 1}`, paths: [`specs/owner-${index + 1}.md`],
    }));
    expect(renderSddAnalysisStatus(42, 'en-US', 'behavior-owner-ambiguous', candidates))
      .toContain('Only up to four owners are shown; inspect the full catalog.');
    expect(renderSddAnalysisStatus(42, 'es-ES', 'behavior-owner-ambiguous', candidates))
      .toContain('Solo se muestran hasta cuatro propietarios; consulta el catálogo completo.');
  });

  it('gives a specific blocked status when the catalog cannot supply any owner candidate', () => {
    const status = renderSddAnalysisStatus(42, 'en-US', 'behavior-owner-ambiguous');
    expect(status).toContain('The ownership evidence does not establish one catalog owner');
    expect(status).toContain('Clarify the catalog capability ID and path');
    expect(status).not.toContain('Only up to four owners are shown');
  });

  it('renders a catalog-admitted Markdown-shaped path as literal code in both locales', () => {
    const path = 'specs/`[Review](/issues/123)``.md';
    expect(isSddCatalogOwnerPath(path)).toBe(true);
    for (const locale of ['en-US', 'es-ES']) {
      const status = renderSddAnalysisStatus(42, locale, 'behavior-owner-ambiguous',
        [{ id: 'existing-owner', paths: [path] }]);
      expect(status).toContain('```' + path + '```');
    }
  });
});
