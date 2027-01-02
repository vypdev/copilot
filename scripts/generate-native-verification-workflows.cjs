const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const MAX_REQUESTS = 20;
const ACTION = './.git/copilot-verification-setup';
const { SOURCE_ACTION } = require('./prepare-native-source-action.cjs');
const CALLBACKS = ['copilot_issue_comment.yml', 'copilot_pull_request_comment.yml'];
const { COPILOT_COMMENT_RUNTIME: RUNTIME, COPILOT_COMMENT_REMOTE_WORKFLOW: REMOTE_WORKFLOW, COPILOT_COMMENT_SELF_WORKFLOW: SELF_WORKFLOW } = require('../src/domain/copilot_comment_workflow.ts');
const SELF_ACTION = '$/';
const SECRET_NAMES = ['PAT', 'OPENCODE_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY', 'OPENROUTER_API_KEY', 'CURSOR_API_KEY', 'CODEX_API_KEY'];
const BINDINGS = require('../src/infrastructure/copilot_comment_inputs.json');
const expr = value => '${{ ' + value + ' }}';
const CURSOR_SECRET = expr("(vars.AGENT_PROVIDER == 'cursor' || vars.FINDINGS_PROVIDER == 'cursor' || vars.FIXER_PROVIDER == 'cursor' || vars.PLANNER_PROVIDER == 'cursor' || vars.REVIEWER_PROVIDER == 'cursor' || vars.TESTER_PROVIDER == 'cursor' || ((vars.BUGBOT_VERIFICATION_MODE == 'shadow' || vars.BUGBOT_VERIFICATION_MODE == 'enforced') && vars.BUGBOT_VERIFIER_PROVIDER == 'cursor')) && secrets.CURSOR_API_KEY || ''");

function phaseSteps(action, inputAlias = 'copilot-inputs', id = 'copilot') {
  const steps = [];
  let previous = id;
  for (let count = 1; count <= MAX_REQUESTS; count++) {
    const setup = `verification_setup_${count}`;
    const continuation = `verification_continue_${count}`;
    const pending = `steps.${previous}.outputs.verification-setup-pending == 'true'`;
    const output = key => `\${{ steps.${previous}.outputs.verification-${key} }}`;
    steps.push({ name: `Prepare repository verification ${count}`, id: setup,
      if: `\${{ !cancelled() && steps.${previous}.outcome == 'success' && ${pending} }}`, uses: ACTION, 'timeout-minutes': 5,
      env: Object.fromEntries(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PATH', 'JAVA_HOME', 'JDK_JAVA_OPTIONS', 'GRADLE_USER_HOME', 'TMP', 'TEMP', 'TMPDIR'].map(key => [key, output(key.toLowerCase())])) });
    steps.push({ name: `Continue repository verification ${count}`, id: continuation,
      if: `\${{ always() && ${pending} }}`, uses: action, with: { alias: inputAlias },
      env: { COPILOT_NATIVE_PHASE: 'continue', COPILOT_NATIVE_SOURCE: `\${{ steps.${id}.outputs.verification-source }}`, COPILOT_NATIVE_DIGEST: `\${{ steps.${id}.outputs.verification-digest }}`, COPILOT_NATIVE_GIT: `\${{ steps.${id}.outputs.verification-git }}`, COPILOT_NATIVE_TICKET: `\${{ steps.${id}.outputs.verification-ticket }}`,
        COPILOT_NATIVE_REQUEST: `\${{ steps.${previous}.outputs.verification-request }}`,
        COPILOT_NATIVE_OUTCOME: `\${{ steps.${setup}.outcome }}` } });
    previous = continuation;
  }
  steps.push({ name: 'Complete repository verification', id: 'verification_complete',
    if: `\${{ always() && steps.${id}.outputs.verification-ticket != '' }}`, uses: action, with: { alias: inputAlias },
    env: { COPILOT_NATIVE_PHASE: 'finish', COPILOT_NATIVE_SOURCE: `\${{ steps.${id}.outputs.verification-source }}`, COPILOT_NATIVE_DIGEST: `\${{ steps.${id}.outputs.verification-digest }}`, COPILOT_NATIVE_GIT: `\${{ steps.${id}.outputs.verification-git }}`, COPILOT_NATIVE_TICKET: `\${{ steps.${id}.outputs.verification-ticket }}` } });
  return steps;
}

function renderSteps(action, alias = 'copilot-inputs', id = 'copilot') {
  return yaml.dump(phaseSteps(action, alias, id), { lineWidth: -1, noRefs: true, quotingType: '"' })
    .replace(/with:\n    alias: ([^\n]+)/g, 'with: *$1')
    .split('\n').map(line => line ? `      ${line}` : '').join('\n');
}

/** A completed comment run is only a wakeup. Approval rereads all current evidence. */
const APPROVAL_RECHECK_WAKEUP_SCRIPT = [
  "if (!/^\\s*\\/copilot\\s+recheck(?:\\s|$)/iu.test(context.payload.comment?.body ?? '')) return;",
  "const inline = context.eventName === 'pull_request_review_comment';",
  'const pullNumber = inline ? context.payload.pull_request?.number : context.payload.issue?.number;',
  'const repositoryId = context.payload.repository?.id;',
  'if (!Number.isSafeInteger(pullNumber) || !Number.isSafeInteger(repositoryId) || !(inline ? context.payload.pull_request : context.payload.issue?.pull_request)) return;',
  'const { data: pull } = await github.rest.pulls.get({ owner: context.repo.owner, repo: context.repo.repo, pull_number: pullNumber });',
  "if (pull.state !== 'open' || pull.head.repo?.id !== repositoryId || pull.base.repo?.id !== repositoryId) return;",
  "const checks = await github.paginate(github.rest.checks.listForRef, { owner: context.repo.owner, repo: context.repo.repo, ref: pull.head.sha, check_name: 'Copilot / Review', filter: 'all', per_page: 100 });",
  'const matches = checks.filter(check => {',
  "  const parts = (check.external_id ?? '').split(':');",
  "  return check.name === 'Copilot / Review' && check.app?.slug === 'github-actions'",
  "    && check.head_sha === pull.head.sha && check.status === 'completed' && check.conclusion === 'success'",
  "    && parts.length === 7 && parts[0] === 'bugbot' && parts[1] === String(pullNumber)",
  "    && parts[2] === pull.base.sha && parts[3] === pull.head.sha",
  "    && /^(?:default|[a-f0-9]{64})$/u.test(parts[4])",
  '    && parts[5] === String(context.runId) && parts[6] === process.env.GITHUB_RUN_ATTEMPT;',
  '});',
  "if (matches.length !== 1) { core.info('Approval wakeup withheld: no unique successful Review Check from this exact recheck and current PR revision.'); return; }",
  "try {",
  "  const dispatchToken = process.env.COPILOT_APPROVAL_DISPATCH_TOKEN;",
  "  if (!dispatchToken) throw new Error('Approval dispatch token unavailable');",
  "  const dispatchClient = getOctokit(dispatchToken);",
  "  await dispatchClient.rest.actions.createWorkflowDispatch({ owner: context.repo.owner, repo: context.repo.repo, workflow_id: 'copilot_pull_request_approval.yml', ref: context.payload.repository.default_branch, inputs: { pr: String(pullNumber) } });",
  "}",
  "catch { throw new Error('approval-recheck-observer-dispatch-unavailable: Review remains valid; check the default-branch Approval workflow and PAT Actions access.'); }",
  "core.info('A current-head Review from this recheck woke the Approval observer.');",
].join('\n');

function commentWorkflow(file, source = false) {
  const pr = path.basename(file) === CALLBACKS[1];
  return {
    name: `Copilot - ${pr ? 'Pull Request' : 'Issue'} Comment`,
    on: { [pr ? 'pull_request_review_comment' : 'issue_comment']: { types: ['created', 'edited'] } },
    concurrency: {
      group: expr("format('copilot-pr-comment-{0}-{1}', github.repository, (github.event.issue.pull_request && github.event.issue.number) || github.event.pull_request.number || github.event.issue.number || github.run_id)"),
      'cancel-in-progress': false,
      queue: 'max',
    },
    jobs: { [pr ? 'copilot-pull-requests' : 'copilot-issues']: {
      if: expr(pr ? "(vars.COPILOT_BOT_LOGIN == '' || github.actor != vars.COPILOT_BOT_LOGIN) && github.event.pull_request.head.repo.full_name == github.repository" : "vars.COPILOT_BOT_LOGIN == '' || github.actor != vars.COPILOT_BOT_LOGIN"),
      uses: source ? SELF_WORKFLOW : REMOTE_WORKFLOW,
      permissions: { actions: 'read', checks: 'write', contents: 'read', 'pull-requests': 'read' },
      with: { 'runs-on': JSON.stringify(source ? ['self-hosted', 'codex', 'Linux'] : 'ubuntu-latest'),
        ...(source ? { 'issue-managed-branches': 'true', 'pre-branch-sdd': 'true', 'ai-ignore-files': 'build/*,specs/CATALOG.md,quality/bugbot/evidence/issue-*/*.jsonl,quality/bugbot/evidence/issue-*/*.log.gz', 'prepare-source-verification': true } : {}) },
      secrets: Object.fromEntries(SECRET_NAMES.map(name => [name, name === 'CURSOR_API_KEY' ? CURSOR_SECRET : expr(`secrets.${name}`)])),
    }, 'refresh-approval-after-recheck': {
      name: 'Refresh Approval after current-head recheck',
      needs: pr ? 'copilot-pull-requests' : 'copilot-issues',
      // The command parser accepts whitespace between /copilot and recheck.
      // Keep this expression a coarse filter; the trusted script checks the exact command.
      if: expr(`needs.${pr ? 'copilot-pull-requests' : 'copilot-issues'}.result == 'success' && ${pr ? 'github.event.pull_request' : 'github.event.issue.pull_request'} && vars.BUGBOT_VERIFICATION_MODE != 'enforced' && contains(github.event.comment.body, '/copilot')`),
      'runs-on': source ? ['self-hosted', 'codex', 'Linux'] : 'ubuntu-latest',
      'timeout-minutes': 5,
      permissions: { actions: 'read', checks: 'read', contents: 'read', 'pull-requests': 'read' },
      steps: [{ name: 'Wake trusted Approval observer only for this successful Review',
        uses: 'actions/github-script@v9',
        env: { COPILOT_APPROVAL_DISPATCH_TOKEN: expr('secrets.PAT') },
        with: { 'github-token': expr('github.token'), script: APPROVAL_RECHECK_WAKEUP_SCRIPT } }],
    } },
  };
}

function runtimeWorkflow() {
  const inputs = { ...BINDINGS, token: expr('secrets.PAT') };
  for (const key of ['issue-managed-branches', 'pre-branch-sdd', 'ai-ignore-files']) {
    inputs[key] = BINDINGS[key].replace('${{ ', '${{ inputs.' + key + ' || ');
  }
  const initial = { name: 'Run Copilot', id: 'copilot', uses: SELF_ACTION, with: inputs,
    env: { COPILOT_NATIVE_PHASE: 'prepare',
      ...Object.fromEntries(['PROVIDER', 'MODEL_PROVIDER', 'MODEL', 'EFFORT', 'EXECUTABLE'].map(name => ['AGENT_' + name, expr('vars.AGENT_' + name + (name === 'PROVIDER' ? " || 'codex'" : name === 'MODEL_PROVIDER' ? " || 'openai'" : ''))])),
      AGENT_ALLOWED_MODEL_PROVIDERS: expr("vars.AGENT_ALLOWED_MODEL_PROVIDERS || 'openai'"),
      AGENT_ALLOWED_MODELS: expr("vars.AGENT_ALLOWED_MODELS || 'openai/gpt-6-luna'"),
      ...Object.fromEntries(SECRET_NAMES.filter(name => name !== 'PAT').map(name => [name, expr('secrets.' + name)])),
      COPILOT_EVIDENCE_TOKEN: expr('github.token') } };
  initial.env.CURSOR_API_KEY = CURSOR_SECRET;
  const preparation = "env.COPILOT_PREPARE_VERIFICATION == 'true'";
  const sourceHead = { name: 'Capture source PR head before analysis', id: 'source_head',
    if: expr("(github.event_name == 'issue_comment' && github.event.issue.pull_request) || github.event_name == 'pull_request_review_comment'"),
    uses: 'actions/github-script@v9', with: { 'result-encoding': 'string', script: [
      'const { data: pull } = await github.rest.pulls.get({',
      '  owner: context.repo.owner, repo: context.repo.repo, pull_number: context.issue.number,',
      '});',
      "if (!/^(?:[a-f\\d]{40}|[a-f\\d]{64})$/u.test(pull.head.sha)) throw new Error('bugbot-source-head-invalid');",
      "if (!/^(?:[a-f\\d]{40}|[a-f\\d]{64})$/u.test(pull.base.sha)) throw new Error('bugbot-source-base-invalid');",
      "core.setOutput('base', pull.base.sha);",
      'return pull.head.sha;',
    ].join('\n') } };
  const sourceIdentity = { COPILOT_BUGBOT_SOURCE_HEAD: expr('steps.source_head.outputs.result'),
    COPILOT_BUGBOT_SOURCE_BASE: expr('steps.source_head.outputs.base') };
  Object.assign(initial.env, sourceIdentity);
  const steps = [
    { name: 'Checkout Repository', uses: 'actions/checkout@v5', with: { 'persist-credentials': false, 'fetch-depth': 0 } },
    sourceHead,
    { name: 'Prepare repository pnpm', if: preparation, uses: 'pnpm/action-setup@v5', with: { version: '10.12.4', standalone: false, dest: expr('runner.temp') + '/setup-pnpm-' + expr('github.run_id') + '-' + expr('github.run_attempt') + '-' + expr('github.job') } },
    { name: 'Prepare repository Node', if: preparation, uses: 'actions/setup-node@v7', with: { 'node-version': '24.x' } },
    { name: 'Seed trusted source build tools', if: preparation, run: 'pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --config.manage-package-manager-versions=false --prod=false', shell: 'bash' },
    initial,
    ...phaseSteps(SELF_ACTION).map(step => ({ ...step, ...(step.with ? { with: inputs,
      env: { ...step.env, ...sourceIdentity } } : {}) })),
  ];
  const handoffSteps = ['verification_complete', ...Array.from({ length: MAX_REQUESTS }, (_, index) =>
    `verification_continue_${MAX_REQUESTS - index}`), 'copilot'];
  const handoffOutput = expr(handoffSteps.map(id => `steps.${id}.outputs.bugbot-status-card-handoff`).join(' || '));
  const reviewStartedOutput = expr(handoffSteps.map(id => `steps.${id}.outputs.bugbot-review-started`).join(' || '));
  const headOutput = expr([...handoffSteps, 'source_head'].map(id => 'steps.' + id + '.outputs.'
    + (id === 'source_head' ? 'result' : 'bugbot-status-card-head')).join(' || '));
  return { name: 'Copilot - Comment Runtime', on: { workflow_call: {
    inputs: { 'runs-on': { description: 'JSON runner labels or group retained by setup.', type: 'string', default: '"ubuntu-latest"' },
      ...Object.fromEntries(['issue-managed-branches', 'pre-branch-sdd', 'ai-ignore-files'].map(key => [key, { description: `Optional ${key} override; otherwise use the caller repository Variable.`, type: 'string', default: '' }])),
      'prepare-source-verification': { description: 'Retain Copilot source-repository verification prerequisites; ignored in consumer repositories.', type: 'boolean', default: false } },
    secrets: Object.fromEntries(SECRET_NAMES.map(name => [name, { required: false }])) } },
    jobs: { copilot: { name: 'Copilot',
      if: expr("(vars.COPILOT_BOT_LOGIN == '' || github.actor != vars.COPILOT_BOT_LOGIN) && (github.event_name == 'issue_comment' || (github.event_name == 'pull_request_review_comment' && github.event.pull_request.head.repo.full_name == github.repository))"),
      'runs-on': expr(`fromJSON(github.repository == 'vypdev/copilot' && '${JSON.stringify(['self-hosted', 'codex', 'Linux'])}' || inputs['runs-on'])`), 'timeout-minutes': 120,
      outputs: { 'bugbot-status-card-handoff': handoffOutput, 'bugbot-review-started': reviewStartedOutput,
        'bugbot-status-card-head': headOutput },
      permissions: { actions: 'read', checks: 'write', contents: 'read', 'pull-requests': 'read' },
      env: { COPILOT_BUGBOT_STATUS_CARD_ACK: expr("(github.event_name == 'issue_comment' || github.event_name == 'pull_request_review_comment') && 'deferred-v1' || ''"),
        COPILOT_PREPARE_VERIFICATION: expr("github.repository == 'vypdev/copilot' && inputs.prepare-source-verification && vars.BUGBOT_AUTOFIX_VERIFY_COMMANDS != '' && ((contains(github.event.comment.body, '/copilot') && ((contains(github.event.comment.body, 'sync-branch') && !contains(github.event.comment.body, '--dry-run')) || contains(github.event.comment.body, 'implement') || contains(github.event.comment.body, 'fix') || contains(github.event.comment.body, 'remember'))) || (vars.COPILOT_BOT_LOGIN != '' && contains(github.event.comment.body, format('@{0}', vars.COPILOT_BOT_LOGIN)) && !contains(github.event.comment.body, '--dry-run')))" ) }, steps },
    'acknowledge-bugbot-status-card': {
      name: 'Acknowledge Bugbot status card', needs: 'copilot',
      if: expr("always() && ((github.event_name == 'issue_comment' && github.event.issue.pull_request) || github.event_name == 'pull_request_review_comment') && needs.copilot.result != 'skipped' && needs.copilot.outputs.bugbot-review-started == 'true'"),
      'runs-on': 'ubuntu-latest', 'timeout-minutes': 120,
      permissions: { actions: 'read', checks: 'write', contents: 'read', 'pull-requests': 'read' },
      steps: [
        { uses: 'actions/checkout@v5', with: { 'persist-credentials': false } },
        { name: 'Acknowledge exact writer result', uses: SELF_ACTION, with: { token: expr('github.token') },
          env: { COPILOT_BUGBOT_STATUS_CARD_ACK: 'read-v1',
            COPILOT_BUGBOT_STATUS_CARD_HANDOFF: expr('needs.copilot.outputs.bugbot-status-card-handoff'),
            COPILOT_BUGBOT_STATUS_CARD_HEAD: expr('needs.copilot.outputs.bugbot-status-card-head'),
            COPILOT_BUGBOT_SOURCE_JOB_RESULT: expr('needs.copilot.result') } },
      ],
    } } };
}

function generate() {
  for (const directory of ['.github/workflows', 'setup/workflows']) for (const file of CALLBACKS) {
    fs.writeFileSync(path.join(directory, file), '# Generated by scripts/generate-native-verification-workflows.cjs\n# Project runtimes: .copilot/verification-prerequisites.json\n# Dependencies: .github/actions/copilot-verification-setup/action.yml\n# https://docs.page/vypdev/copilot/security-operations/operations/verification#repository-verification-prerequisites\n' + yaml.dump(commentWorkflow(file, directory.startsWith('.github')), { lineWidth: -1, noRefs: true }));
  }
  fs.writeFileSync(path.join('.github/workflows', RUNTIME), '# Generated by scripts/generate-native-verification-workflows.cjs\n' + yaml.dump(runtimeWorkflow(), { lineWidth: -1 }));
}

if (require.main === module) generate();
module.exports = { MAX_REQUESTS, ACTION, SOURCE_ACTION, CALLBACKS, RUNTIME, SELF_ACTION, REMOTE_WORKFLOW, SELF_WORKFLOW, SECRET_NAMES, BINDINGS, APPROVAL_RECHECK_WAKEUP_SCRIPT, phaseSteps, renderSteps, commentWorkflow, runtimeWorkflow, generate };
