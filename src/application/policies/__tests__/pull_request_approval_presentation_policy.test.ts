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
    expect(summary).toContain('Copilot / Review: completed/failure · Check 91 · ejecutable verificado');
    expect(summary).toContain('Diagnóstico: review-executable (http-403) · repository-read');
    const english = renderApprovalRunSummary({ target, evidence: verifiedEvidence,
      decision: { status: 'blocked', code: 'evidence-unavailable', detail: 'Unavailable.' },
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'en-US' });
    expect(english).toContain('Copilot / Review: completed/failure · Check 91 · executable verified');
  });
  it('translates an unverified executable in the Spanish summary', () => {
    const summary = renderApprovalRunSummary({ target, evidence,
      decision: { status: 'blocked', code: 'review-executable-untrusted', detail: 'Unavailable.' },
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'es-ES' });
    expect(summary).toContain('Copilot / Review: completed/failure · Check 91 · ejecutable no verificado');
    expect(summary).not.toContain('executable unverified');
  });
  it('names a missing Review Check and its unverified executable in the Job Summary', () => {
    const withoutReview = { ...evidence, reviewCheck: undefined } as unknown as ApprovalEvidence;
    const summary = renderApprovalRunSummary({ target, evidence: withoutReview,
      decision: { status: 'pending', code: 'review-check-missing', detail: 'Waiting for Review.' },
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'en-US' });
    expect(summary).toContain('Copilot / Review: missing/unknown · Check missing · executable unverified');
  });

  it('shows a present but unfinished Review Check as unknown instead of claiming a conclusion', () => {
    const pending = { ...evidence, reviewCheck: { ...evidence.reviewCheck!, status: 'in_progress', conclusion: null } } as ApprovalEvidence;
    const decision = { status: 'pending' as const, code: 'review-check-pending', detail: 'Waiting for Review.' };
    const card = renderApprovalAssessment({ target, evidence: pending, decision, locale: 'en-US' });
    const summary = renderApprovalRunSummary({ target, evidence: pending, decision,
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'es-ES' });
    expect(card).toContain('Copilot / Review in\\_progress/unknown');
    expect(summary).toContain('Copilot / Review: in\\_progress/unknown · Check 91 · ejecutable no verificado');
  });

  it('distinguishes missing Review and Bugbot evidence in both operator locales', () => {
    const missing = { ...evidence, reviewCheck: undefined, bugbot: undefined } as ApprovalEvidence;
    const decision = { status: 'pending' as const, code: 'review-check-missing', detail: 'Review is pending.' };
    const english = renderApprovalAssessment({ target, evidence: missing, decision, locale: 'en-US' });
    const spanish = renderApprovalAssessment({ target, evidence: missing, decision, locale: 'es-ES' });
    expect(english).toContain('Bugbot unverified; Copilot / Review missing');
    expect(spanish).toContain('Bugbot no verificado; Copilot / Review ausente');
    const summary = renderApprovalRunSummary({ target, evidence: missing, decision,
      mode: 'guarded', publication: 'skipped', wakeup: 'workflow_run', locale: 'en-US' });
    expect(summary).toContain('Bugbot: missing/missing');
    expect(summary).toContain('Copilot / Review: missing/unknown · Check missing');
    expect(summary).toContain('Native review: none confirmed');
  });
});
