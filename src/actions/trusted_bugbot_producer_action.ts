import * as core from '@actions/core';
import * as github from '@actions/github';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationError } from '../application/errors/application_error';
import { buildCopilotEvidence } from '../application/policies/copilot_evidence_policy';
import { readBugbotVerifierOverrides, resolveBugbotShadowConfiguration } from '../application/policies/bugbot_shadow_configuration_policy';
import { NativeBugbotReviewCancellationAdapter } from '../infrastructure/bugbot/native_review_cancellation_adapter';
import { readTrustedBugbotProducerAuthority } from '../infrastructure/bugbot/verification_rollout_authority_adapter';
import { createCopilotEvidenceCompositionRoot } from '../infrastructure/composition/copilot_evidence_composition_root';
import { createProjectBoardCompositionRoot } from '../infrastructure/composition/project_board_composition_root';
import { createPullRequestUseCaseCompositionRoot } from '../infrastructure/composition/pull_request_use_case_composition_root';
import { readTrustedProducerTarget } from '../infrastructure/github/github_bugbot_trusted_producer_target';
import { buildAgentTasksFromInputs } from './agent_input_builder';
import { buildGithubActionExecution, readGithubActionSingleAction } from './github_action_execution';
import { readGithubActionAiInputs } from './github_action_ai_inputs';
import { buildGithubActionEventInputs } from './github_event_inputs';
import { getGithubActionInput } from './github_action_input';
import { prepareGithubAgentRuntime } from './github_action_runtime';
import { INPUT_KEYS } from '../application/contracts/input_keys';

const positive = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const safe = (value: string): string => value.replace(/[^a-z0-9._/+:-]/giu, '').slice(0, 100);

/** Isolated default-branch route: authenticated PR objects are data; PR code is never checked out. */
export async function runTrustedBugbotProducerAction(): Promise<void> {
    const unavailable = () => new ApplicationError('configuration.unsupported', 'Trusted Bugbot producer prerequisites are unavailable.');
    const event = github.context;
    const sourceRun = event.payload.workflow_run;
    const repository = event.payload.repository;
    const nativeRunId = Number(process.env.GITHUB_RUN_ID);
    const nativeAttempt = Number(process.env.GITHUB_RUN_ATTEMPT);
    const workspace = process.env.GITHUB_WORKSPACE;
    const evidenceToken = process.env.COPILOT_EVIDENCE_TOKEN;
    if (event.eventName !== 'workflow_run' || event.payload.action !== 'completed'
        || !sourceRun || !repository || !positive(nativeRunId) || !positive(nativeAttempt)
        || !positive(sourceRun.id ?? 0) || !positive(sourceRun.run_attempt ?? 0)
        || !workspace || !evidenceToken) throw unavailable();
    const token = getGithubActionInput(INPUT_KEYS.TOKEN, { required: true });
    const client = github.getOctokit(token);
    const authority = await readTrustedBugbotProducerAuthority({
        eventName: event.eventName, ref: event.ref,
        workflowRef: process.env.GITHUB_WORKFLOW_REF ?? '',
        workflowSha: process.env.GITHUB_WORKFLOW_SHA ?? '',
        repository: { id: repository.id ?? 0, fullName: repository.full_name ?? '',
            defaultBranch: repository.default_branch ?? '' },
        nativeRunId, nativeAttempt, environment: process.env,
        readInput: getGithubActionInput,
        readTrustedPublicKey: () => {
            const path = join(workspace, '.copilot', 'bugbot-rollout-public-key.pem');
            return lstatSync(path).isFile() ? readFileSync(path, 'utf8') : undefined;
        },
        resolveEffectivePair: () => {
            const tasks = buildAgentTasksFromInputs(getGithubActionInput, process.env);
            const detector = tasks.reviewer ?? tasks.findings;
            return { detector, verifier: resolveBugbotShadowConfiguration(detector,
                readBugbotVerifierOverrides(getGithubActionInput, process.env)) };
        },
        readNativeRun: async () => {
            const run = (await client.rest.actions.getWorkflowRun({ owner: event.repo.owner,
                repo: event.repo.repo, run_id: nativeRunId })).data;
            return { id: run.id, attempt: run.run_attempt ?? 0, workflowId: run.workflow_id,
                checkSuiteId: run.check_suite_id ?? 0, headRepositoryId: run.head_repository?.id ?? 0,
                headSha: run.head_sha, event: run.event };
        },
        readSourceAppId: async checkSuiteId => (await client.rest.checks.getSuite({
            owner: event.repo.owner, repo: event.repo.repo, check_suite_id: checkSuiteId,
        })).data.app?.id,
    });
    const target = await readTrustedProducerTarget(token, {
        owner: event.repo.owner, repo: event.repo.repo, repositoryId: repository.id ?? 0,
        runId: sourceRun.id!, attempt: sourceRun.run_attempt!,
    });
    if (!target) throw new ApplicationError('workflow.stale', 'No unique current same-repository PR matched the authenticated source run.');
    const pull = (await client.rest.pulls.get({ owner: event.repo.owner, repo: event.repo.repo,
        pull_number: target.pullNumber })).data;
    if (pull.state !== 'open' || pull.head.sha !== target.headSha || pull.base.sha !== target.baseSha
        || pull.head.repo?.id !== target.repositoryId || pull.base.repo?.id !== target.repositoryId) {
        throw new ApplicationError('workflow.stale', 'The PR revision moved before trusted analysis.');
    }
    const eventInputs = buildGithubActionEventInputs({
        eventName: 'pull_request', actor: pull.user?.login ?? event.actor, repo: event.repo,
        payload: { action: 'synchronize', repository, pull_request: pull, after: target.headSha },
    });
    const aiInputs = readGithubActionAiInputs(getGithubActionInput, process.env, authority);
    const tokenUser = (await client.rest.users.getAuthenticated()).data.login;
    const execution = await buildGithubActionExecution({ getInput: getGithubActionInput,
        eventInputs, projectQuery: createProjectBoardCompositionRoot().query,
        debug: false, token, tokenUser, singleAction: readGithubActionSingleAction(getGithubActionInput), aiInputs });
    execution.issueNumber = target.pullNumber;
    prepareGithubAgentRuntime(aiInputs.requestedAgentTasks, ['reviewer']);
    const detector = execution.ai.getAgentConfiguration('reviewer');
    const verifier = resolveBugbotShadowConfiguration(detector, readBugbotVerifierOverrides(getGithubActionInput, process.env));
    if (verifier.provider !== detector.provider || verifier.modelProvider !== detector.modelProvider) {
        prepareGithubAgentRuntime({ findings: verifier, fixer: verifier }, ['findings']);
    }
    const results = await createPullRequestUseCaseCompositionRoot({
        owner: event.repo.owner, repository: event.repo.repo, token,
        reviewCancellation: new NativeBugbotReviewCancellationAdapter(),
        shadow: { workspace }, verificationAuthority: authority,
    }).reviewOnly(execution, { verificationOnly: true });
    const current = (await client.rest.pulls.get({ owner: event.repo.owner, repo: event.repo.repo,
        pull_number: target.pullNumber })).data;
    if (current.state !== 'open' || current.head.sha !== target.headSha || current.base.sha !== target.baseSha) {
        throw new ApplicationError('workflow.stale', 'The PR revision moved during trusted verification.');
    }
    const identity = `${safe(detector.provider)}/${safe(detector.modelProvider ?? '')}/${safe(detector.model)}`;
    const verifierIdentity = `${safe(verifier.provider)}/${safe(verifier.modelProvider ?? '')}/${safe(verifier.model)}`;
    const summary = `Bugbot verification mode: enforced. Policy generation: ${authority.generation}. A: ${identity}. B: ${verifierIdentity}. `
        + 'Inspect this run and the PR Check; rerun on a new PR revision or policy generation if evidence is incomplete.';
    const evidence = buildCopilotEvidence({ eventName: 'pull_request', headSha: target.headSha,
        summary, results, failOnUnresolvedFindings: aiInputs.bugbotReviewConfiguration.failOnUnresolved,
        bugbotNativeAttempt: { runId: nativeRunId, attempt: nativeAttempt,
            repositoryId: target.repositoryId, pullNumber: target.pullNumber, baseSha: target.baseSha } });
    await core.summary.addRaw(`${summary}\n\nVerification receipt: ${evidence?.verification ? 'recorded' : 'incomplete'}.`).write();
    if (evidence) await createCopilotEvidenceCompositionRoot().publish(evidence,
        event.repo.owner, event.repo.repo, evidenceToken);
    if (!evidence?.verification || results.length === 0 || results.some(result => !result.success)) {
        throw new ApplicationError('validation.evidence-unavailable', 'Trusted Bugbot verification is incomplete; no approval-eligible receipt was emitted.');
    }
}
