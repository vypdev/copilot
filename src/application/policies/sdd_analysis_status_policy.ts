import { SDD_MAX_OWNER_CANDIDATE_PATHS, SDD_MAX_OWNER_CANDIDATES, type SddOwnershipFailureReason } from '../../domain/pre_branch_sdd';

export function sddAnalysisStatusMarker(issueNumber: number): string {
  return `<!-- copilot:sdd-analysis-status:v1 issue="${issueNumber}" -->`;
}

const reasons: Record<SddOwnershipFailureReason, readonly [string, string]> = {
  'update-owner-mismatch': ['The update path does not belong to the selected catalog owner.', 'La ruta de actualización no pertenece al propietario seleccionado del catálogo.'],
  'companion-owner-unknown': ['The companion owner is absent from the catalog.', 'El propietario del SDD complementario no existe en el catálogo.'],
  'companion-path-registered': ['The companion path is already registered in the catalog.', 'La ruta del SDD complementario ya está registrada en el catálogo.'],
  'new-owner-registered': ['The proposed new capability already exists in the catalog.', 'La capacidad propuesta como nueva ya existe en el catálogo.'],
  'new-path-registered': ['The proposed new SDD path is already registered in the catalog.', 'La ruta propuesta como nueva ya está registrada en el catálogo.'],
  'behavior-owner-mismatch': ['The selected catalog owner does not match the issue’s primary requested behavior.', 'El propietario seleccionado no coincide con el comportamiento principal solicitado.'],
  'behavior-owner-ambiguous': ['The ownership evidence does not establish one catalog owner for the requested behavior.', 'La evidencia de propiedad no establece un único propietario del catálogo para el comportamiento solicitado.'],
};

/** Stateless diagnostic, deliberately separate from the validated readiness record. */
export function renderSddAnalysisStatus(issueNumber: number, locale: string | undefined, reason?: SddOwnershipFailureReason,
  candidates: readonly { readonly id: string; readonly paths: readonly string[] }[] = []): string {
  const spanish = /^es(?:-|$)/i.test(locale ?? '');
  const marker = sddAnalysisStatusMarker(issueNumber);
  if (!reason) return spanish
    ? `## Estado del análisis del SDD\n\nEl análisis posterior ha validado la propiedad. La publicación y la preparación de la rama siguen pendientes de sus comprobaciones.\n\n${marker}`
    : `## SDD analysis status\n\nA subsequent analysis validated ownership. Publication and branch readiness remain subject to their checks.\n\n${marker}`;
  const boundedHint = spanish ? ' (lista limitada; consulta el catálogo completo)'
    : ' (bounded list; inspect the full catalog)';
  const choices = candidates.length ? '\n\n' + (candidates.length === SDD_MAX_OWNER_CANDIDATES
    ? (spanish ? 'Solo se muestran hasta cuatro propietarios; consulta el catálogo completo.\n\n'
      : 'Only up to four owners are shown; inspect the full catalog.\n\n') : '') + candidates.map(candidate =>
    `- ${inlineCode(candidate.id)} → ${candidate.paths.map(inlineCode).join(', ')}`
      + (candidate.paths.length === SDD_MAX_OWNER_CANDIDATE_PATHS ? boundedHint : '')).join('\n') : '';
  return spanish
    ? `## Estado del SDD: análisis bloqueado\n\nNo se ha preparado ningún borrador ni publicación nueva. ${reasons[reason][1]}${choices}\n\n**Acción de mantenimiento:** Aclara en la misma issue el ID de capacidad del catálogo y la ruta: una actualización usa una ruta de ese propietario; un complemento usa un propietario existente y una ruta nueva; para confirmar una capacidad nueva, declara \`SDD owner: <ID nuevo>\` y su ruta sin registrar. Después vuelve a ejecutar el workflow original. Cada ejecución hace un solo análisis; no hay reparación ni reintento automático. Se conservan las respuestas, los SDD y las publicaciones anteriores.\n\n**Diagnóstico:** \`${reason}\`. La decisión rechazada no autoriza una rama ni la etiqueta de preparación.\n\n${marker}`
    : `## SDD work status: analysis blocked\n\nNo draft or new publication was prepared. ${reasons[reason][0]}${choices}\n\n**Maintainer action:** Clarify the catalog capability ID and path in this same issue: an update uses a path owned by that capability; a companion uses an existing owner and a new path; to confirm a new capability, declare \`SDD owner: <new ID>\` and its unregistered path. Then rerun the original workflow. Each invocation performs one analysis; there is no automatic repair or retry. Existing answers, SDDs and publications are retained.\n\n**Diagnostic:** \`${reason}\`. The rejected decision authorizes no branch or readiness label.\n\n${marker}`;
}

/** Use a delimiter longer than any backtick run in a catalog path. */
function inlineCode(value: string): string {
  const longest = (value.match(/`+/gu) ?? []).reduce((length, run) => Math.max(length, run.length), 0);
  const delimiter = '`'.repeat(longest + 1);
  return `${delimiter}${value}${delimiter}`;
}
