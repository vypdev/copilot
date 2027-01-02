'use strict';

if (require.main === module) throw new Error('Use the independently reviewed immutable bootstrap; direct qualification runners are unsupported.');

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const official = require('../shadow-real-prs/official.json');
const shadowPlan = require('../shadow-verification/plan.json');
const root = path.resolve(__dirname, '../../../../..');
const { attestSource, attestRuntime, admitQualificationModules, attestDrivers, pinnedGit, trustedGitExecutable,
    attestCommittedArtifact, requireBootstrapAdmission } = require('../execution-provenance.cjs');
const { requirePinnedExecution, requirePinnedCliProbe, preparePinnedExecution } = require('../ev07-shadow/implementation.cjs');
const normalFlowDrivers = Object.freeze(['run.cjs', '../execution-provenance.cjs', '../ev07-shadow/load.cjs',
    '../ev07-shadow/implementation.cjs', '../ev07-shadow/configuration.cjs', '../qualification-bootstrap.cjs']);
let application;
function loadApplication() {
    if (application) return application;
    require('../ev07-shadow/load.cjs');
    const load = file => require(path.join(root, 'src', file));
    const { composeBugbotReview } = load('infrastructure/composition/bugbot_review_composition');
    const { createPinnedBugbotShadowVerifier } = load('infrastructure/bugbot/shadow_verification_adapter');
    const { ask, codexInvocation } = load('infrastructure/bugbot/shadow/session.cjs');
    const { projectBugbotReviewOperationContext } = load('application/usecases/steps/commit/bugbot/bugbot_review_operation_context');
    const { buildAgentTasksFromValues } = load('actions/agent_input_builder');
    const { Ai } = load('data/model/ai');
    const { createFindingsQueryPort } = load('infrastructure/composition/agent_capability_composition_root');
    const { AgentCliClient } = load('data/repository/agent_cli_client');
    const { AgentExecutionPlanner } = load('infrastructure/agents/agent_execution_planner');
    const { resolveBugbotReviewEffort } = load('domain/bugbot/review_configuration');
    application = { composeBugbotReview, createPinnedBugbotShadowVerifier, ask, codexInvocation,
        projectBugbotReviewOperationContext, buildAgentTasksFromValues, Ai, createFindingsQueryPort,
        AgentCliClient, AgentExecutionPlanner, resolveBugbotReviewEffort };
    return application;
}

const hash = text => createHash('sha256').update(text).digest('hex');
const git = (cwd, ...args) => pinnedGit(cwd)(...args).toString('utf8');
const snapshot = (source, value, count = 0) => ({
    value, coverage: { source, status: 'complete', pagesFetched: 1, itemsFetched: count, itemsRetained: count,
        omittedItems: 0, truncatedItems: 0, limitReached: false },
});

function comparison(checkout, subject) {
    const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames'];
    const entries = git(checkout, ...diff, '--name-status', '-z', subject.base, subject.head).split('\0').slice(0, -1);
    const changes = [];
    const filesWithFirstDiffLine = [];
    const filesWithDiffLocations = [];
    for (let index = 0; index < entries.length; index += 2) {
        const [code, filename] = entries.slice(index, index + 2);
        const raw = git(checkout, ...diff, '--unified=3', subject.base, subject.head, '--', filename);
        const patch = raw.includes('\n@@ ') ? raw.slice(raw.indexOf('\n@@ ') + 1) : '';
        const lines = patch.split('\n');
        const status = { A: 'added', D: 'removed', M: 'modified', T: 'changed' }[code];
        assert(status, 'unexpected diff status ' + code);
        const locations = [];
        let left = 0, right = 0;
        for (const line of lines) {
            const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
            if (hunk) { left = Number(hunk[1]); right = Number(hunk[2]); }
            else if (line.startsWith('+')) locations.push({ line: right++, side: 'RIGHT' });
            else if (line.startsWith('-')) locations.push({ line: left++, side: 'LEFT' });
            else if (line.startsWith(' ')) { left++; right++; }
        }
        const first = locations.find(location => location.side === 'RIGHT') ?? locations[0];
        if (first) filesWithFirstDiffLine.push({ path: filename, firstLine: first.line });
        if (locations.length) filesWithDiffLocations.push({ path: filename, locations });
        changes.push({ filename, status, additions: lines.filter(line => line.startsWith('+')).length,
            deletions: lines.filter(line => line.startsWith('-')).length, patch });
    }
    return { changes, filesWithFirstDiffLine, filesWithDiffLocations };
}

function selectVerifierProfiles(subject, detector) {
    if (subject.experimentalVerifier === undefined) {
        assert(!subject.compareInheritedVerifier, 'matched comparison requires an experimental verifier');
        return { primary: detector };
    }
    const { buildAgentTasksFromValues } = loadApplication();
    const { model, effort } = subject.experimentalVerifier;
    assert(typeof model === 'string' && model.trim(), 'experimental verifier model required');
    const { reviewer } = buildAgentTasksFromValues({ 'reviewer-model': model, 'reviewer-effort': effort });
    assert(reviewer, 'experimental verifier profile unavailable');
    return { primary: reviewer, experimental: reviewer,
        ...(subject.compareInheritedVerifier === true && { comparison: detector }) };
}

async function verifyMatchedCandidate(request, profiles, verifyArm, recordComparison) {
    const primaryArm = profiles.experimental ? 'experimental' : 'inherited';
    if (!profiles.comparison) return verifyArm(primaryArm, request);
    // The review already runs up to two candidates at a time. Run the arms
    // sequentially within each candidate so the same session limit applies.
    const settled = async (arm, input) => {
        if (input.signal?.aborted) return { status: 'technical-failure', reason: 'investigation-canceled' };
        try {
            return await verifyArm(arm, input);
        } catch {
            return { status: 'technical-failure', reason: 'verifier-unavailable' };
        }
    };
    const experimental = await settled(primaryArm, request);
    const inherited = await settled('inherited', { ...request, configuration: profiles.comparison });
    recordComparison({ event: 'matched-verification-result', id: request.candidate.id, inherited, experimental });
    return experimental;
}

async function run(lab, number, destination, manifestPath = path.join(__dirname, 'subjects.json'), ports = {}) {
    lab = path.resolve(lab);
    const admission = requireBootstrapAdmission(root);
    const authenticated = attestCommittedArtifact(root, manifestPath, admission.planSha256, admission.planCommit);
    const manifest = authenticated.bytes;
    const frozen = JSON.parse(manifest);
    const provenance = { bootstrap: admission, manifest: authenticated.provenance, ...attestSource(root, frozen.implementation),
        drivers: attestDrivers(__dirname, frozen.drivers, normalFlowDrivers), runtime: attestRuntime(root, frozen.runtime) };
    admitQualificationModules(root);
    const directRuntime = { executable: frozen.runtime.executable, prefixArgs: frozen.runtime.launcher ? [frozen.runtime.launcher] : [] };
    const attestDirect = () => requirePinnedExecution({ executable: directRuntime.executable, launcherArgv: directRuntime.prefixArgs,
        ...(frozen.runtime.launcher && { launcherSha256: frozen.runtime.launcherSha256 }),
        runtimeContract: { version: frozen.runtime.codex } }, frozen.runtime);
    const cliProbe = requirePinnedCliProbe(frozen.runtime);
    const cli = cliProbe.version;
    provenance.cli = { ...cliProbe.proof, version: cli };
    const { composeBugbotReview, createPinnedBugbotShadowVerifier, ask, codexInvocation,
        projectBugbotReviewOperationContext, buildAgentTasksFromValues, Ai, createFindingsQueryPort,
        AgentCliClient, AgentExecutionPlanner, resolveBugbotReviewEffort } = loadApplication();
    const { workflowInputs } = frozen;
    assert.equal(frozen.publication, 'dry-run');
    const subject = frozen.subjects.find(item => item.number === Number(number));
    assert(subject, 'unknown pinned PR');
    const [owner, name] = subject.repository.split('/');
    const source = path.join(lab, name + '.git');
    assert.equal(git(source, 'remote'), '');
    for (const [sha, tree] of [[subject.head, subject.tree], [subject.base, subject.baseTree]]) {
        assert.equal(git(source, 'rev-parse', sha + '^{tree}').trim(), tree);
    }
    const originalCwd = process.cwd();
    const stream = path.resolve(destination);
    fs.writeFileSync(stream, '', { flag: 'wx', mode: 0o600 });
    const scratch = fs.mkdtempSync(path.join(tmpdir(), 'bugbot-normal-flow-'));
    const checkout = path.join(scratch, name);
    const log = event => fs.appendFileSync(stream, JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n');
    const cancellation = new AbortController();
    const cancel = () => cancellation.abort();
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    const signal = ports.signal ? AbortSignal.any([cancellation.signal, ports.signal]) : cancellation.signal;
    const withCancellation = original => original ? AbortSignal.any([original, signal]) : signal;
    const writes = [];
    const guard = new Proxy({}, { get: (_target, method) => () => {
        writes.push(String(method));
        log({ event: 'forbidden-write', method: String(method) });
        throw new Error('forbidden GitHub mutation');
    } });
    try {
        execFileSync(trustedGitExecutable(), ['clone', '-q', '--shared', '--no-checkout', source, checkout],
            { cwd: scratch, env: require('../execution-provenance.cjs').gitEnvironment() });
        git(checkout, 'remote', 'remove', 'origin');
        git(checkout, 'checkout', '-q', '--detach', subject.head);
        assert.equal(git(checkout, 'remote'), '');
        assert.equal(git(checkout, 'status', '--porcelain'), '');
        process.chdir(checkout);
        const diff = comparison(checkout, subject);
        const repository = { owner, name };
        const identity = { number: subject.number, state: 'open', draft: false,
            baseRepository: repository, baseSha: subject.base, baseRefSha: subject.base, baseRef: subject.baseRef,
            headRepositoryOwner: owner, headRepositoryName: name, headRef: subject.headRef,
            headSha: subject.head, changedFileCount: diff.changes.length };
        const scm = {
            progress: { async observe(progress, dryRun, locale) {
                log({ event: 'operation-progress', progress });
                await ports.progress?.observe(progress, dryRun, locale);
            } },
            context: {
                getPullRequest: async () => identity, getSourceBoundPullRequest: async () => identity,
                findOpenPullRequestsByExactHead: async () => [],
                listIssueComments: async () => snapshot('issue-comments', []),
                listPullRequestReviewComments: async () => snapshot('pull-request-comments', []),
                listPullRequestReviews: async () => snapshot('pull-request-reviews', []),
                listPullRequestReviewThreadStates: async () => snapshot('review-threads', {}),
                getReviewDiffSnapshot: async () => snapshot('diff', diff, diff.changes.length),
                getPullRequestHeadSha: async () => subject.head, getPullRequestReviewCommentBody: async () => null,
                loadRules: async () => [],
            },
            publication: { issueComments: guard, pullRequestComments: guard },
            resolution: { issueComments: guard, pullRequestComments: guard },
            reconciliation: { snapshot: guard, presentation: { comments: guard, updatePullRequestReview: guard.updatePullRequestReview } },
        };
        if (workflowInputs) {
            assert.equal(process.env.REVIEWER_EFFORT, workflowInputs.REVIEWER_EFFORT);
            assert.equal(process.env.BUGBOT_EFFORT, workflowInputs.BUGBOT_EFFORT);
            const runtime = execFileSync(process.env.PILOT_LOCAL_PYTHON, ['-I', '-S', '-c',
                'import platform,sqlite3; print(platform.python_version(), sqlite3.sqlite_version)'],
            { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).trim();
            assert.equal(runtime, shadowPlan.localRuntime.python + ' ' + shadowPlan.localRuntime.sqlite);
            log({ event: 'local-runtime', runtime, scope: shadowPlan.localRuntime.scope });
        }
        const tasks = buildAgentTasksFromValues({ 'reviewer-model': subject.model,
            'reviewer-effort': workflowInputs ? process.env.REVIEWER_EFFORT : frozen.effort });
        const reviewEffort = workflowInputs ? process.env.BUGBOT_EFFORT : 'default';
        const ai = new Ai('shadow-campaign', '', false, workflowInputs ? ['build/*', 'specs/CATALOG.md'] : [], false,
            'low', 20, [], tasks, undefined, { publicationMode: frozen.publication, effort: reviewEffort });
        const operation = projectBugbotReviewOperationContext({
            bugbotReviewSignal: signal, ai, owner, repo: name, issueNumber: subject.number, isPullRequest: true, eventName: 'pull_request',
            tokenUser: 'copilot', locale: { issue: 'en-US', pullRequest: 'en-US' },
            pullRequest: { number: subject.number, head: subject.headRef, action: 'opened' },
            commit: { branch: subject.headRef }, currentConfiguration: { parentBranch: subject.baseRef }, branches: {},
            inputs: { pull_request: { head: { sha: subject.head, repo: { owner: { login: owner } } } } },
        });
        const selected = operation.analysis.agentConfiguration;
        const profiles = selectVerifierProfiles(subject, selected);
        const verifierConfiguration = profiles.primary;
        const planner = new AgentExecutionPlanner();
        const attest = (invocation, expected = selected) => {
            assert.equal(invocation.model, expected.model);
            assert.equal(invocation.reasoningEffort, expected.effort);
            assert.equal(invocation.modelProvider, expected.modelProvider);
            assert.equal(invocation.sandbox, 'read-only');
        };
        const standardDetector = ports.findings ?? createFindingsQueryPort({ cli: new AgentCliClient({
            prepare(request) {
                const plan = preparePinnedExecution(planner, request, frozen.runtime);
                try {
                    const runtimeProof = requirePinnedExecution(plan, frozen.runtime);
                    const flags = codexInvocation(plan.argv);
                    attest(flags);
                    log({ event: 'detector-invocation', invocation: flags, capability: plan.capability, runtimeProof, atMs: sinceStart() });
                    return plan;
                } catch (error) {
                    fs.rmSync(plan.runtimeDirectory, { recursive: true, force: true });
                    throw error;
                }
            },
        }, { observe(observation) {
            if (observation.state === 'failed') log({ event: 'detector-provider-failure', observation, atMs: sinceStart() });
        } }) });
        const started = performance.now();
        const sinceStart = () => Math.round(performance.now() - started);
        const reviewed = diff.changes.filter(change => !workflowInputs || change.filename !== 'specs/CATALOG.md'
            && !change.filename.startsWith('build/'));
        const effectiveDepth = resolveBugbotReviewEffort(reviewEffort, {
            files: reviewed.length,
            additions: reviewed.reduce((sum, change) => sum + change.additions, 0),
            deletions: reviewed.reduce((sum, change) => sum + change.deletions, 0),
            touchesSensitivePath: reviewed.some(change => /(^|\/)(auth|security|permissions?|credentials?|secrets?|payments?|migrations?)(\/|\.|$)/i.test(change.filename)),
        });
        log({ event: 'plan', subject, files: diff.changes.length, comparisonSha256: hash(JSON.stringify(diff)),
            configuration: selected, verifierConfiguration, workflowInputs, reviewEffort, effectiveDepth, subjectsSha256: hash(manifest),
            cli,
            implementation: provenance.implementation, provenance, runnerSha256: hash(fs.readFileSync(__filename)) });
        let invocation = 0;
        const detector = { async query(request) {
            const turn = ++invocation;
            const time = Date.now();
            log({ event: 'detector-start', turn, resolvedModel: request.configuration.model, promptSha256: hash(request.prompt) });
            try {
                const answer = await standardDetector.query({ ...request, signal: withCancellation(request.signal) });
                const findings = Array.isArray(answer?.findings) ? answer.findings.map(
                    ({ id, title, file, line, endLine }) => ({ id, title, file, line, endLine }),
                ) : null;
                log({ event: 'detector-result', turn, findings, resolvedModel: request.configuration.model,
                    reportedModel: null, wallMs: Date.now() - time });
                return answer;
            } catch (error) {
                log({ event: 'detector-failure', turn, code: error.code ?? error.name,
                    category: error.cause?.category, message: error.cause?.message?.slice(0, 500),
                    wallMs: Date.now() - time });
                throw error;
            }
        } };
        let active = 0, peak = 0, firstVerifier, lastVerifier;
        const label = (arm, event) => profiles.comparison ? { ...event, arm } : event;
        const makeAdapter = (arm, expected) => createPinnedBugbotShadowVerifier({
            log: event => log(label(arm, event)),
            resolveSource: input => input.repository.owner === owner && input.repository.name === name
                && input.headSha === subject.head && input.baseSha === subject.base
                ? { repo: source, officialDirectory: lab, catalog: official,
                    ...(workflowInputs && { localRuntime: shadowPlan.localRuntime }) } : undefined,
            transport: turn => {
                attestDirect();
                return ask({ ...turn, runtime: directRuntime,
                onInvocation(flags) {
                    attest(flags, expected);
                    log(label(arm, { event: 'verifier-invocation', id: turn.candidateId, invocation: flags,
                        continuation: Boolean(turn.threadId), atMs: sinceStart() }));
                },
                });
            },
        });
        const primaryArm = profiles.experimental ? 'experimental' : 'inherited';
        const adapters = { [primaryArm]: makeAdapter(primaryArm, profiles.primary) };
        if (profiles.comparison) adapters.inherited = makeAdapter('inherited', profiles.comparison);
        const verifyArm = async (arm, request) => {
            const { candidate } = request;
            const startedAt = sinceStart();
            firstVerifier ??= startedAt;
            active += 1;
            peak = Math.max(peak, active);
            log(label(arm, { event: 'verifier-start', id: candidate.id, active, atMs: startedAt }));
            try {
                const input = { ...request, signal: withCancellation(request.signal) };
                const result = await (ports.verifier ?? adapters[arm]).verify(input);
                // Controlled fixtures can observe provider settlement before canceling the enclosing operation.
                if (ports.verifierResult) await ports.verifierResult.observe({ arm, id: candidate.id, result, signal: input.signal });
                return result;
            } finally {
                active -= 1;
                lastVerifier = sinceStart();
                log(label(arm, { event: 'verifier-finish', id: candidate.id, active, atMs: lastVerifier,
                    wallMs: lastVerifier - startedAt }));
            }
        };
        const verifier = {
            async verify(request) {
                assert.deepEqual(request.configuration, verifierConfiguration);
                return verifyMatchedCandidate(request, profiles, verifyArm, log);
            },
        };
        await ports.beforeReview?.({ signal });
        const results = await composeBugbotReview({ findings: detector, scm, shadowVerification: verifier,
            experimentalShadowProfile: profiles.experimental }).invoke(operation);
        const wallMs = sinceStart();
        const status = signal.aborted ? 'interrupted' : results.every(result => result.success) ? 'completed' : 'failed';
        log({ event: 'workflow-result', status, results, writes, checkoutUnchanged: git(checkout, 'status', '--porcelain') === '',
            wallMs, verificationWallMs: firstVerifier === undefined ? 0 : lastVerifier - firstVerifier,
            peakVerifierConcurrency: peak });
        assert.deepEqual(writes, []);
        return { status, results, writes };
    } finally {
        process.removeListener('SIGINT', cancel);
        process.removeListener('SIGTERM', cancel);
        process.chdir(originalCwd);
        fs.rmSync(scratch, { recursive: true, force: true });
    }
}

module.exports = { run, selectVerifierProfiles, verifyMatchedCandidate, normalFlowDrivers };
