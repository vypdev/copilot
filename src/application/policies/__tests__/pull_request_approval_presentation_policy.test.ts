import { renderApprovalAssessment, renderApprovalRunSummary } from '../pull_request_approval_presentation_policy';
import type { ApprovalDecision, ApprovalEvidence } from '../../../domain/pull_request_approval';

const target = { owner: 'owner', repository: 'repo', repositoryId: 17, pullNumber: 42 };
const evidence = {
  headSha: 'a'.repeat(40), baseSha: 'b'.repeat(40),
  checks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check',
    headSha: 'a'.repeat(40), status: 'completed', conclusion: 'success', runId: 8, attempt: 1 }],
  reviewCheck: { id: 91, sourceAppSlug: 'github-actions', externalId: `bugbot:42:${'b'.repeat(40)}:${'a'.repeat(40)}:default:14:1`, headSha: 'a'.repeat(40),
    status: 'completed', conclusion: 'failure' },
  bugbot: { headSha: 'a'.repeat(40), outcome: 'complete', coverage: 'complete' },
} as unknown as ApprovalEvidence;

function card(status: ApprovalDecision['status'], code: string, locale = 'en-US', detail = 'Waiting for CI.') {
  return renderApprovalAssessment({ target, evidence, decision: { status, code, detail }, locale });
}

describe('approval assessment presentation', () => {
  it.each([
    ['pending', 'check-missing', 'Waiting for evidence'],
    ['recommend', 'bot-author', 'Human review needed'],
    ['blocked', 'unsafe-rules', 'Approval blocked'],
    ['pending', 'publication-unknown', 'Publication outcome uncertain'],
    ['already-approved', 'approved', 'Approved by the bot'],
  ] as const)('renders the %s state with one clear action', (status, code, label) => {
    const body = card(status, code);
    expect(body).toContain(label);
    expect(body).toContain('**Action required:**');
    expect(body).toContain('**Impact:**');
    expect(body).toContain('See checks');
    expect(body.length).toBeLessThanOrEqual(1800);
  });

  it('uses Spanish for the PR locale and English for unsupported locales', () => {
    const spanish = card('recommend', 'bot-author', 'es-ES', 'A human must review pull requests opened by a bot.');
    expect(spanish).toContain('Revisión humana necesaria');
    expect(spanish).toContain('Una persona debe revisar');
    expect(spanish).not.toContain('A human must review');
    expect(card('recommend', 'bot-author', 'fr-FR')).toContain('Human review needed');
  });
  it.each([
    ['target-role', 'target role', 'rama de destino', 'configured target', 'destino configurado'],
    ['branch-kind', 'branch kind', 'tipo de rama', 'managed branch', 'rama gestionada'],
    ['linked-issue', 'closing reference', 'referencia de cierre', 'Closes #123', 'Closes #123'],
  ])('names the %s scope repair in the card and Job Summary in both locales',
    (code, englishReason, spanishReason, englishAction, spanishAction) => {
      const english = card('recommend', code, 'en-US', `Missing ${englishReason}.`);
      const spanish = card('recommend', code, 'es-ES', `Missing ${englishReason}.`);
      expect(english).toContain(englishReason);
      expect(english).toContain(englishAction);
      expect(spanish).toContain(spanishReason);
      expect(spanish).toContain(spanishAction);
      expect(spanish).not.toContain(`Missing ${englishReason}.`);
      for (const [locale, action] of [['en-US', englishAction], ['es-ES', spanishAction]]) {
        const summary = renderApprovalRunSummary({ target, evidence,
          decision: { status: 'recommend', code, detail: `Missing ${englishReason}.` },
          mode: 'guarded', publication: 'published', wakeup: 'workflow_run', locale });
        expect(summary).toContain(action);
      }
    });

  it('names a missing Spanish Review and unverified Bugbot without implying approval', () => {
    const body = renderApprovalAssessment({ target,
      evidence: { ...evidence, reviewCheck: undefined, bugbot: undefined },
      decision: { status: 'pending', code: 'review-check-missing', detail: 'Waiting for Review.' }, locale: 'es-ES' });
    expect(body).toContain('Copilot / Review ausente');
    expect(body).toContain('Bugbot no verificado');
    expect(body).not.toContain('Bugbot completo');
  });

  it('reports an unknown Review conclusion when the Check has no conclusion', () => {
    const body = renderApprovalAssessment({ target,
      evidence: { ...evidence, reviewCheck: { ...evidence.reviewCheck!, conclusion: null } },
      decision: { status: 'pending', code: 'review-check-pending', detail: 'Waiting for Review.' }, locale: 'en-US' });
    expect(body).toContain('Copilot / Review completed/unknown');
  });

  it('neutralizes Markdown, HTML, and mentions from reason text', () => {
    const body = card('blocked', 'check-source', 'en-US', '@alice <script> **bad**');
    expect(body).not.toContain('@alice');
    expect(body).not.toContain('<script>');
    expect(body).toContain('@\u200balice');
  });

  it('shows retained native approval and source-bound run evidence in the summary', () => {
    const decision = { status: 'already-approved' as const, code: 'approved', detail: 'Approved.' };
    const summary = renderApprovalRunSummary({ target, evidence, decision, reviewId: 71,
      mode: 'guarded', publication: 'failed', wakeup: 'workflow_run', locale: 'es-ES' });
    expect(summary).toContain('Revisión nativa: 71');
    expect(summary).toContain('App 15368');
    expect(summary).not.toContain('Card/Check: failed');
    expect(summary).toContain('Tarjeta/Check: failed');
    expect(summary).toContain('Copilot / Review: completed/failure · Check 91');
  });
  it('explains a later failed Review even when an older approval remains in history', () => {
    const english = card('blocked', 'review-check-failed', 'en-US', 'The latest Copilot / Review Check did not succeed.');
    const spanish = card('blocked', 'review-check-failed', 'es-ES', 'The latest Copilot / Review Check did not succeed.');
    expect(english).toContain('Copilot / Review completed/failure');
    expect(english).toContain('An earlier approval may remain in history');
    expect(spanish).toContain('El Check Copilot / Review más reciente no terminó correctamente');
    expect(spanish).toContain('Una aprobación anterior puede seguir en el historial');
  });
  it.each([
    ['review-check-not-required', 'no es un check obligatorio'],
    ['review-check-source-not-required', 'no está fijado a la App GitHub Actions'],
  ])('names the %s rule failure and gives an actionable repair', (code, spanishReason) => {
    const english = card('blocked', code, 'en-US', 'The target Review rule is unsafe.');
    const spanish = card('blocked', code, 'es-ES', 'The target Review rule is unsafe.');
    expect(english).toContain('Require Copilot / Review from the GitHub Actions App');
    expect(spanish).toContain(spanishReason);
    expect(spanish).toContain('Exige Copilot / Review desde la App GitHub Actions');
    expect(spanish).not.toContain('No se pudo completar la evaluación de aprobación');
  });
  it('explains why a separate required Review status conflicts with the trusted gate', () => {
    const english = card('blocked', 'review-check-conflicts-with-gate', 'en-US', 'The separate Review status conflicts with the gate.');
    const spanish = card('blocked', 'review-check-conflicts-with-gate', 'es-ES', 'The separate Review status conflicts with the gate.');
    expect(english).toContain('remove the separate Copilot / Review required status');
    expect(spanish).toContain('puede bloquear PRs de forks');
  });
  it('names the missing pinned guarded workflow and its repair in both languages', () => {
    const detail = 'Require the trusted, pinned Copilot guarded Review workflow on this target.';
    const english = card('blocked', 'guarded-workflow-not-required', 'en-US', detail);
    const spanish = card('blocked', 'guarded-workflow-not-required', 'es-ES', detail);
    expect(english).toContain('Require the trusted guarded workflow on the target branch');
    expect(spanish).toContain('El workflow protegido de Review no es obligatorio');
    expect(spanish).toContain('Exige el workflow protegido de Review en la rama de destino');
    expect(spanish).not.toContain('No se pudo completar la evaluación de aprobación');
  });
  it('1140 review C67: names the removed human-review rule and its repair in both languages', () => {
    const detail = 'Require a current approving-review rule with stale-review dismissal before native bot approval.';
    const english = card('blocked', 'human-approval-rule-missing', 'en-US', detail);
    const spanish = card('blocked', 'human-approval-rule-missing', 'es-ES', detail);
    expect(english).toContain('Require at least one approval in the target branch ruleset');
    expect(spanish).toContain('Falta una regla actual de revisión humana');
    expect(spanish).toContain('Exige al menos una aprobación en el ruleset de la rama');
  });
  it('distinguishes confirmed native compensation from an ambiguous change request', () => {
    const confirmed = card('blocked', 'approval-compensated', 'es-ES', 'The bot requested changes.');
    const ambiguous = card('pending', 'compensation-unknown', 'en-US', 'The change request is unconfirmed.');
    expect(confirmed).toContain('Aprobación anterior reemplazada');
    expect(confirmed).toContain('El bot solicitó cambios');
    expect(confirmed).toContain('publica una nueva revisión');
    expect(ambiguous).toContain('Compensation unconfirmed');
    expect(ambiguous).toContain('The earlier approval may remain active');
    expect(ambiguous).toContain('Inspect native reviews');
  });
  it.each([
    ['compensation-evidence-unavailable', 'No se pudo releer la evidencia'],
    ['compensation-superseded', 'La revisión o la evidencia cambió'],
  ])('explains why %s posted no change request', (code, spanishReason) => {
    const english = card('pending', code, 'en-US', 'Earlier approval may remain active.');
    const spanish = card('pending', code, 'es-ES', 'Earlier approval may remain active.');
    expect(english).toContain('Compensation paused');
    expect(english).toContain('no change request was posted');
    expect(spanish).toContain(spanishReason);
    expect(spanish).toContain('no se publicó ninguna solicitud de cambios');
  });
  it('names a policy change or unreadable policy in the unpublished Job Summary', () => {
    const changed = renderApprovalRunSummary({ target, evidence,
      decision: { status: 'pending', code: 'compensation-policy-changed', detail: 'SECRET' },
      mode: 'guarded', publication: 'not-applicable', wakeup: 'workflow_dispatch', locale: 'en-US' });
    const unreadable = renderApprovalRunSummary({ target, evidence,
      decision: { status: 'pending', code: 'compensation-policy-unavailable', detail: 'SECRET' },
      mode: 'guarded', publication: 'not-applicable', wakeup: 'workflow_dispatch', locale: 'es-ES' });
    expect(changed).toContain('the policy changed; inspect native reviews');
    expect(unreadable).toContain('restaura la lectura de PR_APPROVAL_POLICY');
    expect(changed + unreadable).not.toContain('SECRET');
  });
  it.each([
    ['en-US', 'inspect native reviews', 'earlier approval'],
    ['es-ES', 'revisiones nativas', 'aprobación anterior'],
  ])('keeps unconfirmed compensation recovery in the %s Job Summary when the card fails', (locale, inspection, earlier) => {
    const summary = renderApprovalRunSummary({ target, evidence,
      decision: { status: 'pending', code: 'compensation-unknown', detail: 'SECRET' },
      mode: 'guarded', publication: 'failed', wakeup: 'workflow_dispatch', locale });
    expect(summary).toContain(inspection);
    expect(summary).toContain(earlier);
    expect(summary).not.toContain('SECRET');
  });
  it('names the untrusted executable and recovery in English and Spanish', () => {
    const detail = 'The Review executable could not be verified. Install the published Action and rerun Bugbot.';
    expect(card('blocked', 'review-executable-untrusted', 'en-US', detail)).toContain('Install the published Action');
    expect(card('blocked', 'review-executable-untrusted', 'es-ES', detail)).toContain('Instala la Action publicada');
  });
  it('keeps a denied executable read causal in the Job Summary', () => {
    const withDiagnostic = { ...evidence, diagnostics: [{ operation: 'review-executable-base', reason: 'http-403', permission: 'contents-read' }] } as unknown as ApprovalEvidence;
    const summary = renderApprovalRunSummary({ target, evidence: withDiagnostic,
      decision: { status: 'blocked', code: 'evidence-unavailable', detail: 'Unavailable.' },
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'en-US' });
    expect(summary).toContain('Diagnostic: review-executable-base (http-403) · contents-read');
    expect(summary).not.toContain('Unavailable.');
    const assessment = renderApprovalAssessment({ target, evidence: withDiagnostic,
      decision: { status: 'blocked', code: 'evidence-unavailable', detail: 'Unavailable.' }, locale: 'es-ES' });
    expect(assessment).toContain('review-executable-base, http-403');
  });
  it('shows verified Review provenance and a causal diagnostic in the Spanish summary', () => {
    const verifiedEvidence = {
      ...evidence,
      reviewCheck: { ...evidence.reviewCheck, executableVerified: true },
      diagnostics: [{ operation: 'review-executable', reason: 'http-403', permission: 'repository-read' }],
    } as unknown as ApprovalEvidence;
    const summary = renderApprovalRunSummary({ target, evidence: verifiedEvidence,
      decision: { status: 'blocked', code: 'evidence-unavailable', detail: 'Unavailable.' },
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'es-ES' });
    expect(summary).toContain('Copilot / Review: completed/failure · Check 91 · executable verified');
    expect(summary).toContain('Diagnóstico: review-executable (http-403) · repository-read');
  });
  it('names a missing Review Check and its unverified executable in the Job Summary', () => {
    const withoutReview = { ...evidence, reviewCheck: undefined } as unknown as ApprovalEvidence;
    const summary = renderApprovalRunSummary({ target, evidence: withoutReview,
      decision: { status: 'pending', code: 'review-check-missing', detail: 'Waiting for Review.' },
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'en-US' });
    expect(summary).toContain('Copilot / Review: missing/unknown · Check missing · executable unverified');
  });
});
