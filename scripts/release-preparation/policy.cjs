const SHA = /^[a-f0-9]{40}$/u;
const STAGES = new Set(['source', 'setup', 'dependencies', 'version', 'stage', 'build', 'build-validation', 'verification', 'tests', 'lint', 'commit', 'push', 'readback', 'ready']);
const REASONS = new Set(['unknown', 'ready', 'invalid-input', 'source-moved', 'staged-changes', 'scope', 'dirty', 'commit-failed', 'hook-unproved', 'push-failed', 'remote-unproved']);
const EARLY_STEPS = [
  ['PREPARE_CHECKOUT_OUTCOME', 'source'],
  ['PREPARE_SOURCE_GUARD_OUTCOME', 'source'],
  ['PREPARE_NODE_SETUP_OUTCOME', 'setup'],
  ['PREPARE_PNPM_SETUP_OUTCOME', 'setup'],
  ['PREPARE_INSTALL_OUTCOME', 'dependencies'],
  ['PREPARE_VERSION_OUTCOME', 'version'],
  ['PREPARE_BUILD_OUTCOME', 'build-validation'],
  ['PREPARE_VERIFICATION_OUTCOME', 'verification'],
];

function earlyFailure(env) {
  let stage;
  for (const [key, name] of EARLY_STEPS) if (env?.[key] === 'failure') stage = name;
  return stage ? { stage, candidate: 'none', result: { kind: 'unknown' }, reason: 'unknown' } : undefined;
}

function classifyProcessResult(result) {
  if (result?.status === 0 && !result.error && !result.signal) return { kind: 'success' };
  if (typeof result?.signal === 'string' && /^SIG[A-Z0-9]+$/u.test(result.signal)) {
    return { kind: 'signal', signal: result.signal };
  }
  if (Number.isInteger(result?.status) && result.status > 0 && result.status <= 255) {
    return { kind: 'exit', code: result.status };
  }
  return { kind: 'unknown' };
}

function normalizeBranch(name) {
  if (typeof name !== 'string' || name.length > 200 || !/^(?:release|hotfix)\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/u.test(name)
    || name.includes('..') || name.includes('//') || name.endsWith('/') || name.endsWith('.lock')) return undefined;
  return name;
}

function parseRemoteRef(output, branch) {
  if (!normalizeBranch(branch) || typeof output !== 'string') return undefined;
  const lines = output.trim().split('\n');
  if (lines.length !== 1) return undefined;
  const match = /^([a-f0-9]{40})\t(refs\/heads\/[a-zA-Z0-9._/-]+)$/u.exec(lines[0]);
  return match && match[2] === `refs/heads/${branch}` ? match[1] : undefined;
}

function safeReceipt(value) {
  const stage = STAGES.has(value?.stage) ? value.stage : 'source';
  const raw = value?.result;
  const result = raw?.kind === 'success' ? { kind: 'success' }
    : raw?.kind === 'exit' && Number.isInteger(raw.code) && raw.code > 0 && raw.code <= 255
      ? { kind: 'exit', code: raw.code }
      : raw?.kind === 'signal' && typeof raw.signal === 'string' && /^SIG[A-Z0-9]+$/u.test(raw.signal)
        ? { kind: 'signal', signal: raw.signal }
        : classifyProcessResult(raw);
  const reason = REASONS.has(value?.reason) ? value.reason : 'unknown';
  const localSha = SHA.test(value?.localSha ?? '') ? value.localSha : undefined;
  const candidate = value?.candidate === 'ready' && stage === 'ready' && result.kind === 'success'
    && reason === 'ready' && localSha ? 'ready'
    : value?.candidate === 'partial' && localSha ? 'partial' : 'none';
  return { stage, candidate, result, reason, ...(localSha ? { localSha } : {}) };
}

function renderSummary(value, language = 'en') {
  const receipt = safeReceipt(value);
  const result = receipt.result.kind === 'exit' ? `exit ${receipt.result.code}`
    : receipt.result.kind === 'signal' ? receipt.result.signal : receipt.result.kind;
  const stages = language === 'es'
    ? { source: 'origen', setup: 'configuración', dependencies: 'dependencias', version: 'versión', stage: 'índice Git', build: 'compilación', 'build-validation': 'compilación y validación', verification: 'verificación', tests: 'pruebas', lint: 'lint', commit: 'commit', push: 'push', readback: 'lectura remota', ready: 'listo' }
    : { source: 'source', setup: 'setup', dependencies: 'dependencies', version: 'version update', stage: 'Git index', build: 'build', 'build-validation': 'build and validation', verification: 'verification', tests: 'tests', lint: 'lint', commit: 'commit', push: 'push', readback: 'remote readback', ready: 'ready' };
  const reasons = language === 'es'
    ? { unknown: 'resultado no demostrado', ready: 'SHA remoto demostrado', 'invalid-input': 'datos de entrada inválidos', 'source-moved': 'origen o ref movido', 'staged-changes': 'índice Git con cambios previos', scope: 'archivos fuera del alcance', dirty: 'checkout compilado con cambios', 'commit-failed': 'validación o commit fallido', 'hook-unproved': 'validación del hook sin demostrar', 'push-failed': 'push normal fallido', 'remote-unproved': 'SHA remoto sin demostrar' }
    : { unknown: 'result unproved', ready: 'remote SHA proved', 'invalid-input': 'invalid inputs', 'source-moved': 'source or ref moved', 'staged-changes': 'Git index had prior changes', scope: 'files outside allowed scope', dirty: 'compiled checkout remained modified', 'commit-failed': 'validation or commit failed', 'hook-unproved': 'hook validation unproved', 'push-failed': 'normal push failed', 'remote-unproved': 'remote SHA unproved' };
  const next = receipt.candidate === 'ready'
    ? language === 'es' ? 'Continúan los controles de promoción.' : 'Promotion checks remain required.'
    : receipt.reason === 'source-moved' || receipt.candidate === 'partial'
      ? language === 'es' ? 'Compare el ref remoto exacto antes de reintentar; no fuerce el push.' : 'Compare the exact remote ref before retrying; do not force-push.'
      : receipt.reason === 'commit-failed'
        ? language === 'es' ? 'Revise la fase y el resultado observados en este run antes de corregir y reintentar.' : 'Inspect the observed phase and result in this run before correcting and retrying.'
        : language === 'es' ? 'Revise este run y obtenga evidencia independiente antes de reintentar.' : 'Inspect this run and obtain independent evidence before retrying.';
  if (language === 'es') {
    const candidate = { none: 'ninguno', partial: 'sin verificar', ready: 'confirmado' }[receipt.candidate];
    return `## Preparación de publicación\n\nÚltima fase observada: ${stages[receipt.stage]}. Resultado del proceso: ${result}. Motivo: ${reasons[receipt.reason]}. Candidato: ${candidate}.\n\n${next}\n`;
  }
  return `## Release preparation\n\nLast observed phase: ${stages[receipt.stage]}. Process result: ${result}. Reason: ${reasons[receipt.reason]}. Candidate: ${receipt.candidate}.\n\n${next}\n`;
}

module.exports = { classifyProcessResult, earlyFailure, normalizeBranch, parseRemoteRef, safeReceipt, renderSummary };
