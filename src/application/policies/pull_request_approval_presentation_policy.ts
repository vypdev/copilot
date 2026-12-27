import type { ApprovalDecision, ApprovalEvidence } from '../../domain/pull_request_approval';
import type { ApprovalObservationTarget } from '../ports/pull_request_approval_ports';

export interface ApprovalPresentationInput {
    readonly target: ApprovalObservationTarget;
    readonly evidence: ApprovalEvidence;
    readonly decision: ApprovalDecision;
    readonly reviewId?: number;
    readonly locale: string;
}

function scopeRepair(code: string, spanish: boolean): string | undefined {
    if (code === 'target-role') return spanish
        ? 'Cambia la PR a un destino configurado en la política de aprobación y reejecuta el observador'
        : 'Target a configured target branch in the approval policy, then rerun the observer';
    if (code === 'branch-kind') return spanish
        ? 'Usa una rama gestionada de un tipo permitido por la política y reejecuta el observador'
        : 'Use a managed branch of a kind allowed by the policy, then rerun the observer';
    if (code === 'linked-issue') return spanish
        ? 'Añade a la descripción una referencia de cierre independiente como `Closes #123` para la issue de la rama y reejecuta el observador'
        : 'Add a standalone closing reference such as `Closes #123` to the PR body for its branch issue, then rerun the observer';
    return undefined;
}

/** One bounded, text-first card. No PR prose or provider response is rendered. */
export function renderApprovalAssessment(input: ApprovalPresentationInput): string {
    const spanish = input.locale.toLowerCase().startsWith('es');
    const { evidence, decision, target } = input;
    const scopedAction = scopeRepair(decision.code, spanish);
    const url = `https://github.com/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repository)}/pull/${target.pullNumber}`;
    const approved = decision.code === 'approved' || decision.status === 'already-approved';
    const partial = decision.code === 'publication-unknown';
    const status = approved ? (spanish ? 'Aprobada por el bot' : 'Approved by the bot')
        : decision.code === 'compensation-unknown' ? (spanish ? 'Compensación sin confirmar' : 'Compensation unconfirmed')
        : decision.code === 'compensation-evidence-unavailable' || decision.code === 'compensation-superseded'
            ? (spanish ? 'Compensación detenida' : 'Compensation paused')
        : decision.code === 'approval-compensated' ? (spanish ? 'Aprobación anterior reemplazada' : 'Earlier approval superseded')
        : partial ? (spanish ? 'Resultado de publicación incierto' : 'Publication outcome uncertain')
            : decision.status === 'pending' ? (spanish ? 'Esperando evidencias' : 'Waiting for evidence')
                : decision.status === 'recommend' ? (spanish ? 'Revisión humana necesaria' : 'Human review needed')
                    : (spanish ? 'Aprobación bloqueada' : 'Approval blocked');
    const action = approved ? (spanish ? 'Ninguna; GitHub seguirá aplicando sus reglas.' : 'None; GitHub still applies its review rules.')
        : decision.code === 'compensation-unknown' ? (spanish ? 'Comprueba las revisiones nativas y reejecuta el observador; no des por válida la aprobación anterior.'
            : 'Inspect native reviews and rerun the observer; do not rely on the earlier approval.')
        : decision.code === 'compensation-evidence-unavailable' || decision.code === 'compensation-superseded'
            ? (spanish ? 'Comprueba la revisión actual y las revisiones nativas; reejecuta el observador cuando la evidencia sea estable.'
                : 'Inspect the current revision and native reviews; rerun the observer when evidence is stable.')
        : decision.code === 'approval-compensated' || decision.code === 'bot-changes-requested'
            ? (spanish ? 'Corrige el bloqueo, publica una nueva revisión y vuelve a ejecutar Review.'
                : 'Resolve the blocker, push a new revision, and rerun Review.')
        : partial ? (spanish ? 'Reejecuta el observador; comprobará la revisión antes de intentar publicarla otra vez.'
            : 'Rerun the observer; it reads the review before any retry.')
            : decision.status === 'pending' ? (spanish ? 'Espera al productor pendiente o reejecuta el observador.'
                : 'Wait for the pending producer or rerun the observer.')
                : decision.code === 'guarded-workflow-not-required'
                    ? (spanish ? 'Exige el workflow protegido de Review en la rama de destino, fijado a una revisión de confianza; después reejecuta el observador.'
                        : 'Require the trusted guarded workflow on the target branch, pinned to a trusted revision, then rerun the observer.')
                : decision.code === 'human-approval-rule-missing'
                    ? (spanish ? 'Exige al menos una aprobación en el ruleset de la rama y el descarte de aprobaciones antiguas; después reejecuta el observador.'
                        : 'Require at least one approval in the target branch ruleset with stale approvals dismissed, then rerun the observer.')
                : decision.code === 'review-check-conflicts-with-gate'
                    ? (spanish ? 'Exige el workflow guarded de confianza y quita el estado Copilot / Review de los checks obligatorios; después reejecuta el observador.'
                        : 'Require the trusted guarded workflow and remove the separate Copilot / Review required status, then rerun the observer.')
                : decision.code === 'review-check-not-required' || decision.code === 'review-check-source-not-required'
                    ? (spanish ? 'Exige Copilot / Review desde la App GitHub Actions en la rama de destino y reejecuta el observador.'
                        : 'Require Copilot / Review from the GitHub Actions App on the target branch, then rerun the observer.')
                : scopedAction ? `${scopedAction}.`
                : decision.status === 'recommend' ? (spanish ? 'Pide una decisión a una persona revisora.'
                    : 'Ask a human reviewer to decide.')
                    : (spanish ? 'Corrige el requisito indicado y reejecuta el observador.'
                        : 'Fix the named prerequisite and rerun the observer.');
    const completed = evidence.checks.filter(check => check.status === 'completed' && check.conclusion === 'success').length;
    const selected = evidence.checks.length;
    const bugbot = evidence.bugbot?.headSha === evidence.headSha && evidence.bugbot.outcome === 'complete'
        && evidence.bugbot.coverage === 'complete';
    const reviewCheck = evidence.reviewCheck;
    const reviewStatus = reviewCheck ? `${escapeMarkdown(reviewCheck.status)}/${escapeMarkdown(reviewCheck.conclusion ?? 'unknown')}`
        : (spanish ? 'ausente' : 'missing');
    const cause = decision.code === 'evidence-unavailable' ? evidence.diagnostics?.[0] : undefined;
    const detail = `${spanish ? spanishDecisionReason(decision.code) : escapeMarkdown(decision.detail)}`
        + (cause ? ` (${cause.operation}, ${cause.reason})` : '');
    const lines = [
        '<!-- copilot:approval-assessment:v1 -->',
        `### ${spanish ? 'Aprobación de Copilot' : 'Copilot approval'} · ${status}`,
        `**${spanish ? 'Estado' : 'Status'}:** ${detail}`,
        `**${spanish ? 'Completado' : 'Completed'}:** ${completed}/${selected} ${spanish ? 'checks de CI observados correctos' : 'observed CI checks succeeded'}; Bugbot ${bugbot ? (spanish ? 'completo' : 'complete') : (spanish ? 'no verificado' : 'unverified')}; Copilot / Review ${reviewStatus}.`,
        `**${spanish ? 'Acción necesaria' : 'Action required'}:** ${action}`,
        `**${spanish ? 'Impacto' : 'Impact'}:** ${approved
            ? (spanish ? 'Hay una revisión nativa para esta revisión; no se ha fusionado la PR.' : 'A native review exists for this revision; the PR was not merged.')
            : decision.code === 'approval-compensated' || decision.code === 'bot-changes-requested'
                ? (spanish ? 'El bot solicitó cambios en esta revisión; GitHub aplica las reglas de rama.'
                    : 'The bot requested changes on this revision; GitHub applies branch rules.')
            : decision.code === 'compensation-unknown'
                ? (spanish ? 'La aprobación anterior podría seguir activa; falta confirmar la revisión compensatoria.'
                    : 'The earlier approval may remain active; the compensating review is unconfirmed.')
            : decision.code === 'compensation-evidence-unavailable' || decision.code === 'compensation-superseded'
                ? (spanish ? 'La aprobación anterior podría seguir activa; no se publicó ninguna solicitud de cambios.'
                    : 'The earlier approval may remain active; no change request was posted.')
            : decision.code.startsWith('review-check-')
                ? (spanish ? 'Una aprobación anterior puede seguir en el historial; este Review no autoriza una nueva aprobación. Comprueba las revisiones nativas y la regla de Review.'
                    : 'An earlier approval may remain in history; this Review cannot authorize a new approval. Check native reviews and the Review branch rule.')
            : (spanish ? 'No se ha confirmado ninguna aprobación nueva para esta revisión.' : 'No new approval is confirmed for this revision.')}`,
        input.reviewId ? `[${spanish ? 'Abrir revisión' : 'Open review'}](${url}#pullrequestreview-${input.reviewId}) · [${spanish ? 'Ver checks' : 'See checks'}](${url}/checks)`
            : `[${spanish ? 'Ver checks' : 'See checks'}](${url}/checks)`,
        '<details>',
        `<summary>${spanish ? 'Evidencia técnica' : 'Technical evidence'}</summary>`,
        '',
        `${spanish ? 'Revisión' : 'Revision'}: \`${evidence.headSha.slice(0, 12)}\`; base: \`${evidence.baseSha.slice(0, 12)}\`; ${spanish ? 'motivo' : 'reason'}: ${escapeMarkdown(decision.code)}.`,
        '',
        '</details>',
    ];
    return lines.join('\n').slice(0, 1800);
}

const SPANISH_DECISION_REASONS: Readonly<Record<string, string>> = Object.freeze({
    disabled: 'La aprobación automática está desactivada.',
    'unsupported-pr': 'Solo se evalúan PRs abiertas, no borrador, completas y del mismo repositorio.',
    'target-role': 'La rama de destino no pertenece a un rol de destino configurado.',
    'branch-kind': 'El tipo de rama gestionada no está permitido por la política de aprobación.',
    'linked-issue': 'Falta una referencia de cierre explícita para la issue de la rama gestionada.',
    'bot-author': 'Una persona debe revisar las PRs abiertas por bots.',
    'protected-path': 'Ha cambiado un archivo protegido de workflow, política o seguridad.',
    'bugbot-ignored-path': 'Bugbot omitió un archivo modificado; su resultado no permite aprobar.',
    'unsafe-rules': 'Las reglas de rama deben ser legibles y descartar aprobaciones antiguas.',
    'producer-unattested': 'Falta la confirmación del productor de CI y del paso obligatorio de cobertura.',
    'reporter-unattested': 'No se ha confirmado la instalación del reporter numérico en CI de confianza.',
    'merge-ref-unavailable': 'Se espera una fusión de prueba verificada para la base y revisión actuales.',
    'approval-check-cycle': 'El check Copilot / Approval no puede exigirse a sí mismo.',
    'review-check-not-required': 'Copilot / Review no es un check obligatorio de la rama de destino.',
    'review-check-source-not-required': 'El check obligatorio Copilot / Review no está fijado a la App GitHub Actions.',
    'guarded-workflow-not-required': 'El workflow protegido de Review no es obligatorio en esta rama o no está fijado a una revisión de confianza.',
    'human-approval-rule-missing': 'Falta una regla actual de revisión humana con al menos una aprobación y descarte de aprobaciones antiguas.',
    'review-check-conflicts-with-gate': 'El estado Copilot / Review sigue siendo obligatorio por separado y puede bloquear PRs de forks.',
    'approval-compensated': 'El bot solicitó cambios porque la evidencia dejó de permitir su aprobación anterior.',
    'compensation-unknown': 'La solicitud de cambios del bot aún no está confirmada; la aprobación anterior puede seguir activa.',
    'compensation-policy-changed': 'La política cambió antes de solicitar cambios; la aprobación anterior puede seguir activa.',
    'compensation-policy-unavailable': 'No se pudo releer la política antes de solicitar cambios; la aprobación anterior puede seguir activa.',
    'compensation-evidence-unavailable': 'No se pudo releer la evidencia antes de solicitar cambios; la aprobación anterior puede seguir activa.',
    'compensation-superseded': 'La revisión o la evidencia cambió antes de solicitar cambios; no se publicó ninguna solicitud.',
    'bot-changes-requested': 'El bot ya solicitó cambios tras una aprobación anterior de esta revisión.',
    'bugbot-configuration': 'Bugbot debe usar severidad info y tener desactivado dry-run.',
    'check-producer-unconfigured': 'Falta configurar un productor de confianza para un check obligatorio.',
    'check-missing': 'Se espera un check de la revisión actual.',
    'check-source': 'El origen de un check difiere del productor configurado.',
    'check-ambiguous': 'Hay intentos recientes ambiguos para un check.',
    'check-pending': 'Se espera a que termine un check.',
    'check-failed': 'Un check obligatorio no terminó correctamente.',
    'review-check-missing': 'Se espera el Check Copilot / Review de esta revisión.',
    'review-check-source': 'El Check Copilot / Review más reciente tiene un origen o revisión inválidos.',
    'review-executable-untrusted': 'No se pudo verificar que el ejecutable de Review fuera independiente del código de la PR. Instala la Action publicada y repite Bugbot en esta revisión.',
    'review-check-pending': 'Se espera a que termine el Check Copilot / Review más reciente.',
    'review-check-failed': 'El Check Copilot / Review más reciente no terminó correctamente.',
    'bugbot-missing': 'Se espera una revisión completa de Bugbot para esta revisión.',
    'bugbot-incomplete': 'La evidencia de Bugbot es parcial, fallida u obsoleta.',
    'bugbot-findings': 'Bugbot tiene hallazgos abiertos, desconocidos o descartados que bloquean.',
    'coverage-evidence': 'Falta evidencia numérica válida para la revisión actual.',
    'coverage-low': 'La cobertura del diff no alcanza el umbral configurado.',
    'reviews-unavailable': 'No se pudo leer todo el historial de revisiones.',
    'existing-approval': 'El bot ya aprobó esta revisión exacta.',
    'approval-dismissed': 'Una persona responsable descartó la aprobación del bot para esta revisión.',
    'changes-requested': 'Una persona revisora ha solicitado cambios.',
    'human-approved': 'Una persona ya aprobó esta revisión.',
    'recommend-mode': 'Las evidencias cumplen; una persona debe decidir.',
    eligible: 'Las evidencias y reglas permiten una aprobación nativa.',
    approved: 'El bot aprobó esta revisión; GitHub sigue aplicando las reglas de rama.',
    'publication-unknown': 'GitHub podría haber aceptado la revisión; reejecuta para comprobarla.',
    'invalid-policy': 'La política instalada no es válida; ejecuta copilot doctor.',
    'evidence-unavailable': 'No se pudo leer la evidencia de aprobación; reejecuta el observador.',
    'target-mismatch': 'La PR resuelta no coincide con el repositorio y número esperados.',
    'pre-submit-unavailable': 'No se pudo volver a leer la evidencia antes de publicar la aprobación.',
    superseded: 'La política o revisión cambió; vuelve a comprobar la revisión actual.',
});

function spanishDecisionReason(code: string): string {
    return SPANISH_DECISION_REASONS[code] ?? 'No se pudo completar la evaluación de aprobación.';
}

export function renderApprovalRunSummary(input: ApprovalPresentationInput & {
    readonly mode: string;
    readonly publication: string;
    readonly wakeup: string;
}): string {
    const spanish = input.locale.toLowerCase().startsWith('es');
    const compensationRecovery = input.decision.code === 'compensation-unknown'
        ? (spanish ? 'una aprobación anterior puede seguir activa; comprueba las revisiones nativas y reejecuta el observador cuando la evidencia sea estable; no confíes en la aprobación anterior'
            : 'an earlier approval may still be active; inspect native reviews and rerun the observer when evidence is stable; do not rely on the earlier approval')
        : input.decision.code === 'compensation-policy-changed'
        ? (spanish ? 'la política cambió; comprueba las revisiones nativas y evalúa la aprobación anterior bajo el modo actual'
            : 'the policy changed; inspect native reviews and assess the earlier approval under the current mode')
        : input.decision.code === 'compensation-policy-unavailable'
            ? (spanish ? 'restaura la lectura de PR_APPROVAL_POLICY, comprueba las revisiones nativas y reejecuta el observador'
                : 'restore PR_APPROVAL_POLICY read access, inspect native reviews, and rerun the observer')
            : input.decision.code === 'compensation-evidence-unavailable'
                ? (spanish ? 'restaura la lectura de la evidencia de PR, comprueba las revisiones nativas y reejecuta el observador'
                    : 'restore PR evidence access, inspect native reviews, and rerun the observer')
                : input.decision.code === 'compensation-superseded'
                    ? (spanish ? 'comprueba la revisión actual y las revisiones nativas; reejecuta el observador con evidencia estable'
                        : 'inspect the current revision and native reviews; rerun the observer with stable evidence')
            : undefined;
    const checks = input.evidence.checks.slice(0, 8).map(check =>
        `- \`${escapeMarkdown(check.name)}\` · App ${check.sourceAppId} · \`${escapeMarkdown(check.workflowName)}\` · ${escapeMarkdown(check.status)}/${escapeMarkdown(check.conclusion ?? 'unknown')} · run ${check.runId}/${check.attempt}`);
    return [
        `### ${spanish ? 'Observación de aprobación' : 'Approval observation'} · PR #${input.target.pullNumber}`,
        `- ${spanish ? 'Inicio' : 'Wakeup'}: ${escapeMarkdown(input.wakeup)}`,
        `- ${spanish ? 'Modo' : 'Mode'}: \`${escapeMarkdown(input.mode)}\`; ${spanish ? 'resultado' : 'result'}: \`${escapeMarkdown(input.decision.status)}\` (\`${escapeMarkdown(input.decision.code)}\`)`,
        `- ${spanish ? 'Revisión/base' : 'Head/base'}: \`${input.evidence.headSha}\` / \`${input.evidence.baseSha}\``,
        `- Bugbot: ${escapeMarkdown(input.evidence.bugbot?.outcome ?? 'missing')}/${escapeMarkdown(input.evidence.bugbot?.coverage ?? 'missing')}`,
        `- Copilot / Review: ${escapeMarkdown(input.evidence.reviewCheck?.status ?? 'missing')}/${escapeMarkdown(input.evidence.reviewCheck?.conclusion ?? 'unknown')} · Check ${input.evidence.reviewCheck?.id ?? 'missing'} · executable ${input.evidence.reviewCheck?.executableVerified === true ? 'verified' : 'unverified'}`,
        ...(input.evidence.diagnostics?.[0] ? [`- ${spanish ? 'Diagnóstico' : 'Diagnostic'}: ${input.evidence.diagnostics[0].operation} (${input.evidence.diagnostics[0].reason}) · ${input.evidence.diagnostics[0].permission}`] : []),
        `- ${spanish ? 'Revisión nativa' : 'Native review'}: ${input.reviewId ?? (spanish ? 'ninguna confirmada' : 'none confirmed')}`,
        `- ${spanish ? 'Tarjeta/Check' : 'Card/Check'}: ${escapeMarkdown(input.publication)}`,
        ...(checks.length > 0 ? [spanish ? 'Productores observados:' : 'Observed producers:', ...checks] : []),
        `- ${spanish ? 'Recuperación' : 'Recovery'}: ${compensationRecovery ?? scopeRepair(input.decision.code, spanish) ?? (spanish
            ? 'corrige el bloqueo y reejecuta Copilot - Pull Request Approval con el número de PR'
            : 'fix the blocker and rerun Copilot - Pull Request Approval with the PR number')}.`,
    ].join('\n');
}

function escapeMarkdown(value: string): string {
    return [...value].map(character => character === '@' ? '@\u200b'
        : '\\`*_{}[]()#+.!|>~-<>'.includes(character) ? `\\${character}` : character).join('');
}
