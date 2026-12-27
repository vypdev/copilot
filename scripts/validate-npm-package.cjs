#!/usr/bin/env node

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runNpmPack } = require('./npm-pack-command.cjs');

const repositoryRoot = path.resolve(__dirname, '..');
const packagePath = path.join(repositoryRoot, 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const errors = [];

function error(message) {
  errors.push(message);
}

if (packageJson.name !== '@vypdev/copilot') {
  error('package name must be @vypdev/copilot.');
}

if (packageJson.publishConfig?.access !== 'public') {
  error('publishConfig.access must be public.');
}

if (packageJson.bin?.copilot !== './build/cli/index.js') {
  error('the copilot bin must point to ./build/cli/index.js.');
}

if (packageJson.exports?.['./bugbot']?.default !== './build/api/index.js'
  || packageJson.exports?.['./bugbot']?.types !== './build/api/src/api.d.ts') {
  error('the @vypdev/copilot/bugbot export must expose its runtime and TypeScript declarations.');
}

const requiredPackageFiles = [
  'action.yml',
  'issue-admission/',
  'deployment-recovery/',
  'build/cli/index.js',
  'build/web/',
  'build/github_action/index.js',
  'build/deployment_recovery/index.js',
  'build/api/index.js',
  'build/api/src/',
  'setup/ISSUE_TEMPLATE/',
  'setup/actions/',
  'setup/workflows/',
  'setup/pull_request_template.md',
  'scripts/install-git-hooks.cjs',
];
const declaredFiles = Array.isArray(packageJson.files) ? packageJson.files : [];
for (const requiredFile of requiredPackageFiles) {
  if (!declaredFiles.includes(requiredFile)) {
    error(`files must include ${requiredFile}.`);
  }
}

const requiredRepositoryFiles = [
  'action.yml',
  'issue-admission/action.yml',
  'issue-admission/index.cjs',
  'deployment-recovery/action.yml',
  'deployment-recovery/index.cjs',
  'build/cli/index.js',
  'build/web/index.html',
  'build/github_action/index.js',
  'build/deployment_recovery/index.js',
  'build/api/index.js',
  'build/api/src/api.d.ts',
  'setup/workflows/copilot_issue.yml',
  'setup/workflows/copilot_bugbot_verification_producer.yml',
  'setup/actions/copilot-verification-setup/action.yml',
  'setup/ISSUE_TEMPLATE/config.yml',
  'setup/ISSUE_TEMPLATE/feature_request.yml',
  'setup/ISSUE_TEMPLATE/bug_report.yml',
  'setup/ISSUE_TEMPLATE/doc_update.yml',
  'setup/ISSUE_TEMPLATE/chore_task.yml',
  'setup/ISSUE_TEMPLATE/help_request.yml',
  'setup/ISSUE_TEMPLATE/hotfix.yml',
  'setup/ISSUE_TEMPLATE/release.yml',
  'setup/pull_request_template.md',
  'scripts/install-git-hooks.cjs',
];
for (const relativeFile of requiredRepositoryFiles) {
  const absoluteFile = path.join(repositoryRoot, relativeFile);
  if (!fs.existsSync(absoluteFile)) {
    error(`required repository file is missing: ${relativeFile}.`);
  }
}

const cliPath = path.join(repositoryRoot, packageJson.bin?.copilot ?? '');
if (fs.existsSync(cliPath)) {
  try {
    fs.accessSync(cliPath, fs.constants.X_OK);
  } catch (_) {
    error('build/cli/index.js must be executable.');
  }
}

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-npm-pack-'));
try {
  const output = runNpmPack(
    [
      '--dry-run',
      '--json',
      '--ignore-scripts',
      '--cache',
      path.join(temporaryDirectory, 'npm-cache'),
    ],
    { cwd: repositoryRoot, encoding: 'utf8' },
  );
  const metadata = JSON.parse(output);
  const packageFiles = new Set((metadata[0]?.files ?? []).map((file) => file.path));

  for (const requiredFile of requiredRepositoryFiles) {
    if (!packageFiles.has(requiredFile)) {
      error(`npm package is missing ${requiredFile}.`);
    }
  }

  const webIndex = fs.readFileSync(path.join(repositoryRoot, 'build/web/index.html'), 'utf8');
  const referencedAssets = [...webIndex.matchAll(/(?:\.\/)?(assets\/[A-Za-z0-9._-]+\.(?:js|css))/g)]
    .map(match => `build/web/${match[1]}`);
  if (referencedAssets.length < 2) error('local web setup index must reference packaged JS and CSS assets.');
  for (const asset of referencedAssets) {
    if (!packageFiles.has(asset)) error(`npm package is missing referenced web asset ${asset}.`);
  }
  const packagedWebAssets = [...packageFiles].filter(file => file.startsWith('build/web/assets/'));
  if (packagedWebAssets.length !== referencedAssets.length
    || packagedWebAssets.some(asset => !referencedAssets.includes(asset))) {
    error('npm package web assets must match exactly the JS/CSS files referenced by the web index.');
  }
  if ([...packageFiles].some(file => file.startsWith('build/web/') && file.endsWith('.map'))) {
    error('npm package must not include web source maps.');
  }

  const forbiddenFile = [...packageFiles].find((file) => {
    const normalized = file.toLowerCase();
    return normalized === '.env'
      || normalized.endsWith('/.env')
      || normalized.includes('node_modules/')
      || normalized.startsWith('.git/');
  });
  if (forbiddenFile) {
    error(`npm package contains a forbidden file: ${forbiddenFile}.`);
  }

  if (errors.length === 0) {
    console.log(`npm package validation: PASS (${packageFiles.size} files).`);
  }
} catch (packError) {
  error(`npm pack --dry-run failed: ${packError instanceof Error ? packError.message : String(packError)}.`);
} finally {
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
