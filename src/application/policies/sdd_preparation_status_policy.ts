import type { SddResourceFailure } from '../../domain/sdd_resource_budget';
import { SDD_CATALOG_COMPATIBILITY_REASONS, type SddCatalogCompatibilityReason } from '../../domain/sdd_catalog_compatibility';
import { isSddSourceContextDiagnostic } from '../../domain/agent_source_snapshot';
import { APPLICATION_ERROR_METADATA, APPLICATION_ERROR_RECOVERY_IDS, isApplicationErrorCorrelationId } from '../../data/model/application_error';
import { isSddDraftMinimumDiagnostic, normalizeSddValidationDiagnostic, type SddValidationDiagnostic } from '../../domain/sdd_validation_diagnostic';
import { resolveStaticApplicationErrorCatalog, type ApplicationErrorMessageReader } from './application_error_message_catalog';
import { buildApplicationErrorPresentation, type ApplicationErrorPresentationSource } from './application_error_presentation_policy';
import { sddAnalysisStatusMarker } from './sdd_analysis_status_policy';
import { resolveStaticSddPreparationCatalog, type SddPreparationMessageId } from './sdd_preparation_message_catalog';

export interface SddWorkflowRunFacts {
  readonly serverOrigin: string;
  readonly owner: string;
  readonly repository: string;
  readonly runId: string;
}
export type SddPreparationPhase = 'admission' | 'source' | 'analysis' | 'inventory' | 'draft' | 'validation' | 'freshness' | 'publication';
const SDD_PREPARATION_PHASES: readonly SddPreparationPhase[] = ['admission', 'source', 'analysis', 'inventory', 'draft', 'validation', 'freshness', 'publication'];
type Catalog = ReturnType<typeof resolveStaticSddPreparationCatalog>;

/** Runtime-owned coordinates; rejected documents cannot supply destinations. */
export function sddWorkflowRunUrl(facts?: SddWorkflowRunFacts): string | undefined {
  if (!facts || ![facts.owner, facts.repository].every(value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,100}$/u.test(value))
    || typeof facts.runId !== 'string' || !/^[1-9]\d{0,19}$/u.test(facts.runId)
    || typeof facts.serverOrigin !== 'string' || facts.serverOrigin.length > 2048 || /\s/u.test(facts.serverOrigin)) return undefined;
  try {
    const origin = new URL(facts.serverOrigin);
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) return undefined;
    const url = `${origin.origin}/${facts.owner}/${facts.repository}/actions/runs/${facts.runId}`;
    return url.length <= 4096 ? url : undefined;
  } catch { return undefined; }
}

export function renderSddPreparationFailure(options: Readonly<{
  issueNumber: number;
  locale?: string;
  error: ApplicationErrorPresentationSource;
  diagnostic?: SddValidationDiagnostic;
  resource?: Pick<SddResourceFailure, 'stage' | 'unit' | 'limit' | 'observed'>;
  catalogReason?: SddCatalogCompatibilityReason;
  missingCatalogSource?: string;
  attempts?: 1 | 2;
  technicalPhase?: SddPreparationPhase;
  publicationPending?: boolean;
  run?: SddWorkflowRunFacts;
}>, catalog: Catalog = resolveStaticSddPreparationCatalog(options.locale ?? 'en-US'), errorMessage?: ApplicationErrorMessageReader): string {
  if (!Number.isSafeInteger(options.issueNumber) || options.issueNumber < 1
    || !Object.prototype.hasOwnProperty.call(APPLICATION_ERROR_METADATA, options.error.code)
    || typeof options.error.retryable !== 'boolean' || !isApplicationErrorCorrelationId(options.error.correlationId)) {
    throw new TypeError('Invalid SDD status identity or semantic error facts.');
  }
  const missingCatalogSource = options.missingCatalogSource;
  if (missingCatalogSource !== undefined && (typeof missingCatalogSource !== 'string'
    || !/^[a-f0-9]{40}$/u.test(missingCatalogSource) || options.catalogReason !== undefined || options.diagnostic !== undefined)) {
    throw new TypeError('Invalid exclusive missing trusted-catalog facts.');
  }
  if (options.catalogReason !== undefined && (!SDD_CATALOG_COMPATIBILITY_REASONS.includes(options.catalogReason) || options.diagnostic)) {
    throw new TypeError('Invalid exclusive catalog compatibility facts.');
  }
  const recovery = options.error.recovery;
  const minimum = recovery?.id === 'sdd-draft-response-too-short' && isSddDraftMinimumDiagnostic(recovery.variables) ? recovery.variables : undefined;
  if (recovery?.id === 'sdd-draft-response-too-short' && !minimum) throw new TypeError('Invalid SDD minimum recovery facts.');
  let diagnostic = options.diagnostic ? normalizeSddValidationDiagnostic(options.diagnostic) : undefined;
  if (minimum) {
    if (options.catalogReason !== undefined || missingCatalogSource !== undefined || options.publicationPending) {
      throw new TypeError('SDD minimum response facts cannot describe another failure phase.');
    }
    const observed = minimum.observed === 'unavailable' ? undefined : minimum.observed;
    if (diagnostic && (diagnostic.reason !== 'response-minimum' || diagnostic.facts[0].expected !== minimum.minimum
      || diagnostic.facts[0].observed !== observed)) throw new TypeError('SDD minimum projections disagree.');
    if (options.attempts !== undefined && options.attempts !== minimum.attempts) throw new TypeError('SDD minimum attempts disagree.');
    diagnostic = normalizeSddValidationDiagnostic({ reason: 'response-minimum', phase: 'response',
      facts: [{ detail: 'minimum-length', section: 0, expected: minimum.minimum, ...(observed === undefined ? {} : { observed }) }] });
  }
  if (diagnostic?.reason === 'response-minimum' && !minimum) throw new TypeError('SDD minimum response requires its semantic recovery.');
  if (options.attempts !== undefined && options.attempts !== 1 && options.attempts !== 2) throw new TypeError('Invalid SDD diagnostic attempt count.');
  if (options.technicalPhase !== undefined && !SDD_PREPARATION_PHASES.includes(options.technicalPhase)) throw new TypeError('Invalid SDD preparation phase.');
  const message = (key: SddPreparationMessageId) => catalog.message(key);
  const sourceRecovery = recovery?.id === 'sdd-source-context-unavailable' && isSddSourceContextDiagnostic(recovery.variables);
  const source = { code: options.error.code, retryable: options.error.retryable, correlationId: options.error.correlationId,
    ...(recovery && (sourceRecovery || minimum || (APPLICATION_ERROR_RECOVERY_IDS.includes(recovery.id)
      && (recovery.id.startsWith('sdd-draft-') || recovery.id.startsWith('sdd-catalog-'))
      && recovery.variables && Object.keys(recovery.variables).length === 0)) ? { recovery } : {}) };
  const view = buildApplicationErrorPresentation(source, errorMessage ?? resolveStaticApplicationErrorCatalog(catalog.locale).message);
  const minimumCaseGap = diagnostic?.facts.some(fact => fact.detail === 'minimum-distinct-cases') ?? false;
  const runUrl = sddWorkflowRunUrl(options.run);
  const lines = [
    `## ${message(options.publicationPending ? 'sddPreparation.publicationHeading' : 'sddPreparation.heading')}`,
    '',
    options.publicationPending ? message('sddPreparation.publicationRetained') : message('sddPreparation.noPublication'),
    '', `**${message('sddPreparation.impact')}:** ${minimumCaseGap ? message('sddPreparation.minimumCaseImpact') : view.impact}`,
    '', `**${message('sddPreparation.actionLabel')}:** ${minimumCaseGap ? message('sddPreparation.minimumCaseAction') : `${diagnostic && !minimum ? message('sddPreparation.action') + ' ' : ''}${view.action}`}`,
    '', `**${message('sddPreparation.retainedLabel')}:** ${sourceRecovery || minimum ? view.retainedState : message('sddPreparation.retained')}`,
    '', runUrl ? `[${message('sddPreparation.workflow')}](${runUrl})` : message('sddPreparation.runUnavailable'),
    '', '<details>', `<summary>${message('sddPreparation.diagnostics')}</summary>`, '',
    `**${message('sddPreparation.code')}:** \`${view.code}\``,
    `**${message('sddPreparation.reference')}:** \`${view.reference}\``,
  ];
  if (sourceRecovery) {
    lines.push(`**${message('sddPreparation.phase')}:** \`${recovery.variables.phase}\``,
      `**${message('sddPreparation.reason')}:** \`${recovery.variables.reason}\``);
  } else if (missingCatalogSource) {
    lines.push(`**${message('sddPreparation.missingCatalogSource')}:** \`${missingCatalogSource}\``,
      '', message('sddPreparation.missingCatalogFact'));
  } else if (options.catalogReason) {
    lines.push(`**${message('sddPreparation.catalogCompatibility')}:** \`${options.catalogReason}\``,
      '', message('sddPreparation.catalogProfile'), '', message('sddPreparation.catalogRetained'));
  } else if (options.resource) {
    const { stage, unit, observed, limit } = options.resource;
    if (!['input', 'owner', 'plan', 'unit', 'assembly', 'publication'].includes(stage)
      || !['bytes', 'units', 'rows', 'edges', 'identities', 'milliseconds'].includes(unit)
      || ![observed, limit].every(n => Number.isSafeInteger(n) && n >= 0) || observed <= limit) {
      throw new TypeError('Invalid SDD resource diagnostic.');
    }
    lines.push('**' + message('sddPreparation.phase') + ':** ' + stage,
      '- ' + message('sddPreparation.expected') + ': ' + limit + ' ' + unit,
      '- ' + message('sddPreparation.observed') + ': ' + observed + ' ' + unit);
  } else if (diagnostic) {
    lines.push(`**${message('sddPreparation.reason')}:** \`${diagnostic.reason}\``,
      `**${message('sddPreparation.phase')}:** \`${diagnostic.phase}\``);
    const attempts = minimum?.attempts ?? options.attempts;
    if (attempts !== undefined) lines.push(`**${message('sddPreparation.attempts')}:** ${attempts}`);
    for (const fact of diagnostic.facts) {
      lines.push('', `- ${message(`sddPreparation.fact.${fact.detail}`)}`);
      for (const key of ['section', 'row', 'expected', 'observed'] as const) {
        if (fact[key] !== undefined && (key !== 'section' || fact.section !== 0)) {
          const label = key === 'row' && ['path-inline-reference', 'path-prose-reference', 'path-link-reference'].includes(fact.detail)
            ? 'referenceOrdinal' : key;
          lines.push(`  - ${message(`sddPreparation.${label}`)}: ${fact[key]}`);
        }
      }
      if (fact.detail === 'minimum-length' && fact.observed === undefined) {
        lines.push(`  - ${message('sddPreparation.observed')}: ${message('sddPreparation.lengthUnavailable')}`);
      }
    }
  } else {
    if (options.technicalPhase) lines.push(`**${message('sddPreparation.phase')}:** \`${options.technicalPhase}\``);
    lines.push('', message('sddPreparation.noEvidence'));
  }
  lines.push('', message('sddPreparation.privacy'), '', '</details>', '', sddAnalysisStatusMarker(options.issueNumber));
  const body = lines.join('\n');
  if (body.length > 16_000) {
    return renderSddPreparationFailure(options, resolveStaticSddPreparationCatalog('en-US'),
      resolveStaticApplicationErrorCatalog('en-US').message)
      + '\n\n' + resolveStaticSddPreparationCatalog('en-US').message('sddPreparation.fallbackSize');
  }
  return body;
}

/** Clears the prior failure view without creating another source of branch authority. */
export function renderSddPreparationRecovered(issueNumber: number, phase: 'waiting' | 'published', locale?: string, catalog = resolveStaticSddPreparationCatalog(locale ?? 'en-US')): string {
  return [`## ${catalog.message('sddPreparation.recoveredHeading')}`, '',
    catalog.message(`sddPreparation.${phase}`), '', sddAnalysisStatusMarker(issueNumber)].join('\n');
}
