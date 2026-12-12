import type { AgentConfiguration } from '../agent';
import type { BugbotVerificationAuthority } from './verification_receipt';

export interface BugbotRolloutModelIdentity {
    readonly provider: AgentConfiguration['provider'];
    readonly modelProvider: string;
    readonly model: string;
    readonly effort: string | null;
}

/** Claims are signed by the installer. Their values still require source-bound checks. */
export interface BugbotRolloutClaims {
    readonly version: 1;
    readonly repositoryId: number;
    readonly observerWorkflowRef: string;
    readonly observerWorkflowSha: string;
    readonly workflowId: number;
    readonly sourceAppId: number;
    readonly policyDigest: string;
    readonly generation: number;
    readonly mode: BugbotVerificationAuthority['mode'];
    readonly detector: BugbotRolloutModelIdentity;
    readonly verifier: BugbotRolloutModelIdentity;
}

export interface BugbotRolloutObservation {
    readonly eventName: string;
    readonly repositoryId: number;
    readonly repositoryFullName: string;
    readonly defaultBranch: string;
    readonly ref: string;
    readonly observerWorkflowRef: string;
    readonly observerWorkflowSha: string;
    readonly workflowId: number;
    readonly sourceAppId: number;
    /** Installation-owned monotonic floor; same generation is valid on repeated observations. */
    readonly minimumGeneration: number;
    readonly mode: BugbotVerificationAuthority['mode'];
    readonly detector: Readonly<AgentConfiguration>;
    readonly verifier: Readonly<AgentConfiguration>;
}

export interface BugbotTrustedProducerObservation {
    readonly eventName: string;
    readonly repositoryId: number;
    readonly repositoryFullName: string;
    readonly defaultBranch: string;
    readonly ref: string;
    readonly workflowRef: string;
    readonly workflowSha: string;
    readonly workflowId: number;
    readonly runHeadRepositoryId: number;
    readonly runHeadSha: string;
    readonly sourceAppId: number;
    readonly minimumGeneration: number;
    readonly detector: Readonly<AgentConfiguration>;
    readonly verifier: Readonly<AgentConfiguration>;
}

const sha = /^[a-f0-9]{40}$/u;
const digest = /^[a-f0-9]{64}$/u;
const positive = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

export function projectBugbotModelIdentity(configuration: Readonly<AgentConfiguration>): BugbotRolloutModelIdentity {
    return Object.freeze({
        provider: configuration.provider,
        modelProvider: configuration.modelProvider ?? '',
        model: configuration.model,
        effort: configuration.effort ?? null,
    });
}

/** A verified signature is necessary but never sufficient to mint authority. */
export function admitBugbotRolloutAuthority(
    claims: Readonly<BugbotRolloutClaims>,
    observation: Readonly<BugbotRolloutObservation>,
): BugbotVerificationAuthority | undefined {
    if (claims.version !== 1 || observation.eventName !== 'workflow_run'
        || !positive(observation.repositoryId) || !positive(observation.workflowId)
        || !positive(observation.sourceAppId) || !positive(observation.minimumGeneration)
        || !observation.defaultBranch || observation.ref !== `refs/heads/${observation.defaultBranch}`
        || observation.observerWorkflowRef !== `${observation.repositoryFullName}/.github/workflows/copilot_pull_request_approval.yml@refs/heads/${observation.defaultBranch}`
        || !sha.test(observation.observerWorkflowSha) || !digest.test(claims.policyDigest)
        || !positive(claims.generation) || claims.generation < observation.minimumGeneration
        || !positive(claims.workflowId) || !positive(claims.sourceAppId)
        || claims.repositoryId !== observation.repositoryId || claims.workflowId !== observation.workflowId
        || claims.sourceAppId !== observation.sourceAppId
        || claims.observerWorkflowRef !== observation.observerWorkflowRef
        || claims.observerWorkflowSha !== observation.observerWorkflowSha
        || claims.mode !== observation.mode
        || !sameIdentity(claims.detector, projectBugbotModelIdentity(observation.detector))
        || !sameIdentity(claims.verifier, projectBugbotModelIdentity(observation.verifier))) return undefined;

    return Object.freeze({ mode: claims.mode, policyDigest: claims.policyDigest,
        generation: claims.generation, workflowId: claims.workflowId, sourceAppId: claims.sourceAppId });
}

/** A producer is trusted only when its own executable is the signed default-branch revision. */
export function admitTrustedBugbotProducer(
    claims: Readonly<BugbotRolloutClaims>,
    observation: Readonly<BugbotTrustedProducerObservation>,
): BugbotVerificationAuthority | undefined {
    if (observation.workflowRef !== `${observation.repositoryFullName}/.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/${observation.defaultBranch}`
        || !sha.test(observation.workflowSha)
        || observation.workflowSha !== observation.runHeadSha
        || observation.runHeadRepositoryId !== observation.repositoryId) return undefined;
    return admitBugbotRolloutAuthority(claims, {
        eventName: observation.eventName,
        repositoryId: observation.repositoryId,
        repositoryFullName: observation.repositoryFullName,
        defaultBranch: observation.defaultBranch,
        ref: observation.ref,
        observerWorkflowRef: `${observation.repositoryFullName}/.github/workflows/copilot_pull_request_approval.yml@refs/heads/${observation.defaultBranch}`,
        observerWorkflowSha: observation.workflowSha,
        workflowId: observation.workflowId,
        sourceAppId: observation.sourceAppId,
        minimumGeneration: observation.minimumGeneration,
        mode: 'enforced',
        detector: observation.detector,
        verifier: observation.verifier,
    });
}

function sameIdentity(left: BugbotRolloutModelIdentity, right: BugbotRolloutModelIdentity): boolean {
    return left.provider === right.provider && left.modelProvider === right.modelProvider
        && left.model === right.model && left.effort === right.effort;
}
