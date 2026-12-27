'use strict';

const { constants } = require('node:os');

const PHASE_LABELS = Object.freeze({
  'jest-coverage': 'Jest coverage',
  'coverage-budgets': 'Coverage budget validation',
  'setup-acceptance': 'Setup acceptance validation',
  'publisher-acceptance': 'Publisher acceptance validation',
  'extension-tests': 'Extension tests',
});

const OBSERVED_SIGNALS = new Set(Object.keys(constants.signals)
  .filter(name => /^SIG[A-Z0-9]+$/.test(name)));

function observedChildResult(code, signal, hadSpawnError = false) {
  if (hadSpawnError) return Object.freeze({ kind: 'unknown' });
  if (Number.isInteger(code) && code >= 0 && code <= 255) {
    return Object.freeze({ kind: 'exit', code });
  }
  if (OBSERVED_SIGNALS.has(signal)) return Object.freeze({ kind: 'signal', signal });
  return Object.freeze({ kind: 'unknown' });
}

function safeRunIdentity({ repository, runId, attempt, headSha } = {}) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository || '')
    || !/^[1-9]\d{0,19}$/.test(runId || '')
    || !/^[1-9]\d{0,5}$/.test(attempt || '')
    || !/^[a-f0-9]{40}$/.test(headSha || '')) return undefined;
  return Object.freeze({ repository, runId, attempt, headSha });
}

function resultText(result) {
  if (result?.kind === 'exit' && Number.isInteger(result.code)
    && result.code >= 0 && result.code <= 255) return `Exit code ${result.code}`;
  if (result?.kind === 'signal' && OBSERVED_SIGNALS.has(result.signal)) {
    return `Signal ${result.signal}`;
  }
  return 'Unknown; the child result was not observed';
}

function receiptState(result, cancellationRequested) {
  if (cancellationRequested) return ['Canceled', 'The original cancellation is retained; no automatic retry occurred.'];
  if (result?.kind === 'exit' && result.code === 0) {
    return ['Passed', 'The original success is retained; no automatic retry occurred.'];
  }
  if (result?.kind === 'exit' || result?.kind === 'signal') {
    return ['Failed', 'The original command failure is retained; no automatic retry occurred.'];
  }
  return ['Incomplete', 'The child result is unknown; validation remains failed and no automatic retry occurred.'];
}

function renderCoverageReceipt({ phaseId, result, elapsedMs, identity, cancellationRequested = false }) {
  const [status, impact] = receiptState(result, cancellationRequested);
  const phase = PHASE_LABELS[phaseId] || 'Unknown coverage phase';
  const duration = Number.isSafeInteger(elapsedMs) && elapsedMs >= 0
    ? `${Math.floor(elapsedMs / 1000)} s` : 'unknown';
  const safeIdentity = safeRunIdentity(identity);
  const runUrl = safeIdentity
    ? `https://github.com/${safeIdentity.repository}/actions/runs/${safeIdentity.runId}/attempts/${safeIdentity.attempt}`
    : undefined;
  const runLine = safeIdentity
    ? `[Run ${safeIdentity.runId}, attempt ${safeIdentity.attempt}](${runUrl}) · Head \`${safeIdentity.headSha}\``
    : 'Run identity unavailable in this step';
  const logLine = runUrl
    ? `[Open the native GitHub Actions log](${runUrl})`
    : 'Use the current GitHub Actions job page';
  return [
    '## Coverage command receipt',
    '',
    `**Status:** ${status}`,
    `**Impact:** ${impact}`,
    '**Command:** `test:coverage`',
    `**Phase:** ${phase}`,
    `**Observed child result:** ${resultText(result)}`,
    `**Elapsed:** ${duration}`,
    `**Run:** ${runLine}`,
    `**Archived log:** ${logLine}`,
    '',
  ].join('\n');
}

module.exports = { observedChildResult, safeRunIdentity, renderCoverageReceipt };
