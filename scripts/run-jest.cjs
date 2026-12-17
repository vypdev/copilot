#!/usr/bin/env node
'use strict';

const { spawn } = require('node:child_process');

function jestNodeArgs(platform, arch, entrypoint, args) {
  // Node 24+ can crash a Jest worker in V8 GC on macOS arm64. Keep the
  // workaround local to that platform; workers inherit the Node flag.
  const flags = platform === 'darwin' && arch === 'arm64' ? ['--no-sparkplug'] : [];
  return [...flags, entrypoint, ...args];
}

function main() {
  const entrypoint = require.resolve('jest/bin/jest');
  const child = spawn(process.execPath,
    jestNodeArgs(process.platform, process.arch, entrypoint, process.argv.slice(2)),
    { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (child.exitCode === null && child.signalCode === null) child.kill(signal);
    });
  }
  child.once('error', error => {
    console.error(`Jest could not start: ${error.code ?? 'unknown'}.`);
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    if (signal) console.error(`Jest process ended by ${signal}.`);
    process.exitCode = signal ? 1 : code ?? 1;
  });
}

if (require.main === module) main();
module.exports = { jestNodeArgs };
