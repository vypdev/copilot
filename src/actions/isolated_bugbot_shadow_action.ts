import * as core from '@actions/core';
import * as github from '@actions/github';
import { ApplicationError, toApplicationError } from '../application/errors/application_error';
import { PullRequestReviewOperationError } from '../application/ports/pull_request_review_errors';
import { readBugbotVerifierOverrides, resolveBugbotShadowConfiguration } from '../application/policies/bugbot_shadow_configuration_policy';
import { admitIsolatedShadow, identifyIsolatedShadowStaleSides, projectIsolatedShadowOutcome, renderIsolatedShadowSummary,
    type IsolatedShadowAdmission, type IsolatedShadowOutcome } from '../application/policies/isolated_bugbot_shadow_policy';
import { IsolatedShadowPilotPhaseError, runIsolatedShadowPilot,
    type IsolatedShadowPilotProgress } from '../application/usecases/steps/commit/bugbot/run_isolated_shadow_pilot_use_case';
import { createFindingsQueryPort } from '../infrastructure/composition/agent_capability_composition_root';
import { createIsolatedBugbotShadowReadComposition } from '../infrastructure/composition/isolated_bugbot_shadow_read_composition';
import { createInstalledBugbotShadowVerifier } from '../infrastructure/bugbot/installed_bugbot_shadow_adapter';
import { createGitHubBugbotCiReader } from '../infrastructure/bugbot/github_bugbot_ci_reader';
import { buildAgentTasksFromInputs } from './agent_input_builder';
import { getGithubActionInput } from './github_action_input';
import { prepareGithubAgentRuntime } from './github_action_runtime';
import { INPUT_KEYS } from '../application/contracts/input_keys';

const input = (name: string): string => core.getInput(name).trim();
const failed = (phase: string): IsolatedShadowOutcome => ({ ...projectIsolatedShadowOutcome(0, undefined, false),
    state: 'technical-failure', phase });

/** Manual default-branch repository event. Its token and ports have read authority only. */
export async function runIsolatedBugbotShadowAction(): Promise<void> {
    const context = github.context;
    const repository = context.payload.repository;
    const payload = context.payload.client_payload;
    const fields = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : undefined;
    const dispatchPayloadValid = context.payload.action === 'copilot_bugbot_isolated_shadow_v1'
        && fields !== undefined
        && Object.keys(fields).sort().join(',') === 'base_ref,base_sha,head_sha,pull_number'
        && typeof fields.pull_number === 'number' && Number.isSafeInteger(fields.pull_number)
        && typeof fields.head_sha === 'string' && typeof fields.base_sha === 'string'
        && typeof fields.base_ref === 'string';
    const token = getGithubActionInput(INPUT_KEYS.TOKEN, { required: true });
    const owner = context.repo.owner;
    const name = context.repo.repo;
    // Re-runs retain the original dispatcher's authority, not the re-run initiator's.
    const actor = context.actor;
    const requested: IsolatedShadowAdmission = {
        owner, repository: name, repositoryId: repository?.id ?? 0,
        repositoryPublic: false, // REST visibility is required before admission; the event flag is insufficient.
        canaryPullNumber: Number(process.env.BUGBOT_SHADOW_PILOT_CANARY_PR ?? ''),
        defaultBranch: repository?.default_branch ?? '', event: context.eventName, dispatchPayloadValid,
        ref: context.ref, workflowRef: process.env.GITHUB_WORKFLOW_REF ?? '',
        workflowSha: process.env.GITHUB_WORKFLOW_SHA ?? '', actorPermission: '', actorType: '',
        pullNumber: Number(input('isolated-shadow-pull-number')),
        headSha: input('isolated-shadow-head-sha'), baseSha: input('isolated-shadow-base-sha'),
        baseRef: input('isolated-shadow-base-ref'),
    };
    const runUrl = `${context.serverUrl}/${owner}/${name}/actions/runs/${context.runId}`;
    let admission = requested;
    let detector;
    let verifier;
    let outcome: IsolatedShadowOutcome | undefined;
    let progress: IsolatedShadowPilotProgress | undefined;
    const controller = new AbortController();
    const abortOnSignal = () => controller.abort();
    process.once('SIGTERM', abortOnSignal);
    process.once('SIGINT', abortOnSignal);
    let phase = 'actor-permission';
    try {
        const octokit = github.getOctokit(token);
        const [permission, currentRepository, currentActor] = await Promise.all([
            octokit.rest.repos.getCollaboratorPermissionLevel({ owner, repo: name, username: actor }),
            octokit.rest.repos.get({ owner, repo: name }),
            octokit.rest.users.getByUsername({ username: actor }),
        ]);
        if (controller.signal.aborted) throw new Error('Pilot canceled.');
        admission = { ...requested, repositoryId: currentRepository.data.id,
            repositoryPublic: currentRepository.data.visibility === 'public' && currentRepository.data.private === false,
            defaultBranch: currentRepository.data.default_branch, actorPermission: permission.data.permission,
            actorType: currentActor.data.type };
        phase = 'admission';
        const read = createIsolatedBugbotShadowReadComposition({ owner, repository: name, token,
            workspace: process.env.GITHUB_WORKSPACE ?? process.cwd() });
        if (!read.context.getSourceBoundPullRequest) throw new ApplicationError('configuration.unsupported', 'Source-bound PR reads are unavailable.');
        const pull = await read.context.getSourceBoundPullRequest(admission.pullNumber);
        if (controller.signal.aborted) throw new Error('Pilot canceled.');
        const decision = admitIsolatedShadow(admission, pull);
        if (decision === 'rejected') throw new ApplicationError('validation.invalid-input', 'The pilot actor, workflow, or input is not admissible.');
        if (decision === 'stale') {
            outcome = { ...projectIsolatedShadowOutcome(0, undefined, false), state: 'stale', phase: 'admission',
                staleSides: identifyIsolatedShadowStaleSides(admission, pull) };
        } else {
            phase = 'configuration';
            const tasks = buildAgentTasksFromInputs(getGithubActionInput, process.env);
            detector = tasks.reviewer ?? tasks.findings;
            if (!detector) throw new ApplicationError('configuration.invalid', 'Detector A is unconfigured.');
            verifier = resolveBugbotShadowConfiguration(detector, readBugbotVerifierOverrides(getGithubActionInput, process.env));
            if (detector.provider !== 'codex' || detector.modelProvider !== 'openai'
                || verifier.provider !== 'codex' || verifier.modelProvider !== 'openai') {
                throw new ApplicationError('configuration.unsupported', 'This pilot admits only the current Codex/OpenAI A and B route.');
            }
            phase = 'agent-runtime';
            if (controller.signal.aborted) throw new Error('Pilot canceled.');
            prepareGithubAgentRuntime({ ...tasks, reviewer: detector, findings: verifier }, ['reviewer', 'findings']);
            phase = 'analysis';
            outcome = await runIsolatedShadowPilot(admission, detector, verifier, {
                context: read.context, source: read.source, detector: createFindingsQueryPort(),
                verifier: createInstalledBugbotShadowVerifier({ owner, name },
                    process.env.GITHUB_WORKSPACE, undefined,
                    createGitHubBugbotCiReader({ owner, repo: name }, octokit.rest.actions)),
            }, controller.signal, current => { progress = current; });
            phase = 'summary';
            if (outcome.state !== 'canceled') {
                const finalPull = await read.context.getSourceBoundPullRequest(admission.pullNumber);
                if (controller.signal.aborted) outcome = { ...outcome, state: 'canceled', phase: 'summary' };
                else if (admitIsolatedShadow(admission, finalPull) !== 'accepted') {
                    outcome = { ...projectIsolatedShadowOutcome(outcome.candidates, undefined, false),
                        state: 'stale', phase: 'summary', staleSides: identifyIsolatedShadowStaleSides(admission, finalPull),
                        bInvoked: outcome.bInvoked };
                }
            }
        }
    } catch (cause) {
        const semantic = toApplicationError(cause, 'workflow.failed', 'The isolated shadow pilot failed.');
        // Never render provider prose, model output, source, or raw exception text.
        const failurePhase = cause instanceof IsolatedShadowPilotPhaseError
            ? `${cause.phase}-${cause.reason}`
            : cause instanceof PullRequestReviewOperationError ? `${phase}-provider-${cause.operation}`
            : `${phase}-${semantic.code}`;
        outcome = controller.signal.aborted
            ? outcome ? { ...outcome, state: 'canceled', phase }
                : { ...projectIsolatedShadowOutcome(0, undefined, false, true), phase }
            : outcome ? { ...projectIsolatedShadowOutcome(outcome.candidates, undefined, false),
                state: 'technical-failure', phase: failurePhase, verified: outcome.verified, bInvoked: outcome.bInvoked }
                : { ...failed(failurePhase), ...(progress ?? {}) };
    }
    const placeholder = { provider: 'unavailable', modelProvider: 'unavailable', model: 'unavailable' };
    try {
        await core.summary.addRaw(renderIsolatedShadowSummary(admission, outcome ?? failed('workflow.failed'),
            detector ?? placeholder, verifier ?? placeholder, runUrl)).write();
        if (outcome?.state === 'technical-failure') core.setFailed(`Isolated Bugbot shadow pilot failed in ${outcome.phase}.`);
        if (outcome?.state === 'stale') core.setFailed('Isolated Bugbot shadow pilot source became stale.');
        if (outcome?.state === 'canceled') core.setFailed('Isolated Bugbot shadow pilot was canceled.');
    } finally {
        process.off('SIGTERM', abortOnSignal);
        process.off('SIGINT', abortOnSignal);
    }
}
