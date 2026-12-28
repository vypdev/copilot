import { catalogPlaceholders, validateCatalogDefinition, type CatalogMessage } from '../../../domain/message_catalog';
import { APPLICATION_ERROR_METADATA } from '../../../data/model/application_error';
import { ResolveMessageCatalogUseCase } from '../../usecases/localization/resolve_message_catalog_use_case';
import {
  APPLICATION_ERROR_CATALOG_DEFINITIONS,
  APPLICATION_ERROR_CODES,
  APPLICATION_ERROR_MESSAGE_IDS,
  ENGLISH_APPLICATION_ERROR_DEFINITION,
  SPANISH_APPLICATION_ERROR_DEFINITION,
  resolveApplicationErrorCatalog,
  resolveStaticApplicationErrorCatalog,
} from '../application_error_message_catalog';

const configuration = { provider: 'codex' as const, model: 'model' };

function translatedMessages(): Record<string, CatalogMessage> {
  return Object.fromEntries(Object.entries(ENGLISH_APPLICATION_ERROR_DEFINITION.messages).map(([id, message]) => [
    id,
    `FR ${message as string}`,
  ]));
}

describe('application error message catalog', () => {
  it('explains guarded gate blockers in Spanish without assuming Review itself failed', () => {
    const catalog = resolveStaticApplicationErrorCatalog('es-ES');
    expect(catalog.message('error.workflow.guarded-review-gate-blocked.impact')).toContain('bloqueó el merge');
    const action = catalog.message('error.workflow.guarded-review-gate-blocked.action');
    expect(action).toContain('guarded-review-gate');
    expect(action).toContain('permisos o configuración');
    expect(action).toContain('aprobación humana');
    expect(action).toContain('workflow completo');
  });

  it.each(['impact', 'action', 'retainedState'] as const)('falls back atomically if catalog compatibility %s is untranslated', async field => {
    const messages = translatedMessages(); delete messages['error.recovery.branch-sync-catalog-incompatible.' + field];
    const resolver = new ResolveMessageCatalogUseCase({ query: jest.fn().mockResolvedValue({ targetLocale: 'fr-FR', messages }) });
    const catalog = await resolveApplicationErrorCatalog('fr-FR', configuration, resolver);
    expect(catalog).toMatchObject({ locale: 'en-US', resolutionSource: 'fallback', fallbackReason: 'dynamic-response-invalid' });
    expect(catalog.message('error.recovery.branch-sync-catalog-incompatible.impact', { profile: 'legacy-evidence', phase: 'profile-compatibility', capabilityNumber: 1, field: 'workflows' })).toContain('Branch synchronization stopped for catalog review');
    expect(catalog.message('error.label.action')).toBe('Action');
  });
  it('ships complete, unique, immutable English and Spanish definitions', () => {
    expect(new Set(APPLICATION_ERROR_MESSAGE_IDS).size).toBe(APPLICATION_ERROR_MESSAGE_IDS.length);
    expect(APPLICATION_ERROR_CODES).toEqual(Object.keys(APPLICATION_ERROR_METADATA));
    for (const definition of APPLICATION_ERROR_CATALOG_DEFINITIONS) {
      expect(validateCatalogDefinition(definition, APPLICATION_ERROR_MESSAGE_IDS)).toEqual([]);
      expect(Object.isFrozen(definition)).toBe(true);
      expect(Object.isFrozen(definition.messages)).toBe(true);
    }
    for (const id of APPLICATION_ERROR_MESSAGE_IDS) {
      expect(catalogPlaceholders(SPANISH_APPLICATION_ERROR_DEFINITION.messages[id]))
        .toEqual(catalogPlaceholders(ENGLISH_APPLICATION_ERROR_DEFINITION.messages[id]));
    }
  });

  it('explains completed reviews with findings without generic retry advice in both locales', () => {
    const english = resolveStaticApplicationErrorCatalog('en-US');
    const spanish = resolveStaticApplicationErrorCatalog('es-ES');
    expect(english.message('error.workflow.actionable-findings.impact')).toContain('completed the review');
    expect(english.message('error.workflow.actionable-findings.action')).toContain('correct or resolve the findings');
    expect(spanish.message('error.workflow.actionable-findings.impact')).toContain('completó la revisión');
    expect(spanish.message('error.workflow.actionable-findings.action')).toContain('corrige o resuelve los hallazgos');
    expect(spanish.message('error.workflow.actionable-findings.action')).not.toContain('reintenta el paso fallido');
  });

  it('distinguishes incomplete review evidence from a completed review in both locales', () => {
    const english = resolveStaticApplicationErrorCatalog('en-US');
    const spanish = resolveStaticApplicationErrorCatalog('es-ES');
    expect(english.message('error.workflow.review-incomplete.impact')).toContain('could not be established');
    expect(spanish.message('error.workflow.review-incomplete.impact')).toContain('No se pudo confirmar');
    expect(spanish.message('error.workflow.review-incomplete.action')).toContain('cobertura');
  });

  it('describes provider contract failures consistently for requests and responses', () => {
    expect(resolveStaticApplicationErrorCatalog('en-US').message('error.provider.contract-invalid.impact'))
      .toContain('request or response');
    expect(resolveStaticApplicationErrorCatalog('es-ES').message('error.provider.contract-invalid.impact'))
      .toContain('petición o respuesta');
  });

  it('keeps hidden-resource recovery explicit in English and Spanish', () => {
    expect(resolveStaticApplicationErrorCatalog('en-US').message('error.provider.not-found.action'))
      .toContain('credential access');
    expect(resolveStaticApplicationErrorCatalog('es-ES').message('error.provider.not-found.action'))
      .toContain('acceso de la credencial');
  });

  it.each(APPLICATION_ERROR_CODES)('derives exact English semantic content for %s', (code) => {
    expect(ENGLISH_APPLICATION_ERROR_DEFINITION.messages[`error.${code}.impact`])
      .toBe(APPLICATION_ERROR_METADATA[code].impact);
    expect(ENGLISH_APPLICATION_ERROR_DEFINITION.messages[`error.${code}.action`])
      .toBe(APPLICATION_ERROR_METADATA[code].action);
    expect(ENGLISH_APPLICATION_ERROR_DEFINITION.messages[`error.${code}.retainedState`])
      .toBe(APPLICATION_ERROR_METADATA[code].retainedState);
  });

  it.each([
    ['en-US', 'en-US', 'exact'],
    ['en-AU', 'en-US', 'base'],
    ['es-ES', 'es-ES', 'exact'],
    ['es-MX', 'es-ES', 'base'],
    ['fr-FR', 'en-US', 'fallback'],
  ] as const)('resolves %s as %s from %s', (requested, resolved, source) => {
    expect(resolveStaticApplicationErrorCatalog(requested)).toMatchObject({
      requestedLocale: requested,
      locale: resolved,
      resolutionSource: source,
    });
  });

  it('resolves and caches a complete arbitrary-language catalog atomically', async () => {
    const query = jest.fn().mockResolvedValue({ targetLocale: 'fr-FR', messages: translatedMessages() });
    const resolver = new ResolveMessageCatalogUseCase({ query });

    const first = await resolveApplicationErrorCatalog('fr-FR', configuration, resolver);
    const replay = await resolveApplicationErrorCatalog('fr-FR', configuration, resolver);

    expect(first.message('error.provider.rate-limited.action'))
      .toBe('FR Retry after the provider limit resets.');
    expect(replay).toMatchObject({ locale: 'fr-FR', resolutionSource: 'dynamic' });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('falls back atomically when any translated descriptor is missing', async () => {
    const messages = translatedMessages();
    delete messages['error.label.action'];
    const resolver = new ResolveMessageCatalogUseCase({
      query: jest.fn().mockResolvedValue({ targetLocale: 'fr-FR', messages }),
    });

    const catalog = await resolveApplicationErrorCatalog('fr-FR', configuration, resolver);

    expect(catalog).toMatchObject({
      locale: 'en-US',
      resolutionSource: 'fallback',
      fallbackReason: 'dynamic-response-invalid',
    });
    expect(catalog.message('error.label.action')).toBe('Action');
    expect(catalog.message('error.provider.unavailable.impact')).not.toContain('FR ');
  });
});
