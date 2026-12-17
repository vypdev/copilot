const fs = require('node:fs');
const path = require('node:path');

/** Record only the hook phase and observed child outcome in the runner-owned scratch area. */
function recordReleaseStage(stage, result, environment = process.env) {
  const file = environment.COPILOT_RELEASE_HOOK_STAGE_PATH;
  if (!file) return;
  const root = environment.RUNNER_TEMP;
  const relative = typeof root === 'string' ? path.relative(root, file) : '..';
  if (!path.isAbsolute(file) || !path.isAbsolute(root ?? '') || relative.startsWith('..')
    || path.isAbsolute(relative) || !/^(?:build|tests|lint|complete)$/u.test(stage)) {
    console.error('Commit verification cannot write its bounded release stage receipt.');
    process.exit(1);
  }
  const status = Number.isInteger(result?.status) && result.status >= 0 && result.status <= 255 ? result.status : null;
  const signal = typeof result?.signal === 'string' && /^SIG[A-Z0-9]+$/u.test(result.signal) ? result.signal : null;
  try {
    fs.writeFileSync(file, `${JSON.stringify({ stage, status, signal })}\n`, { mode: 0o600 });
  } catch {
    console.error('Commit verification could not persist its bounded release stage receipt.');
    process.exit(1);
  }
}

module.exports = { recordReleaseStage };
