import type { BugbotVerificationAuthority } from '../../domain/bugbot/verification_receipt';
import type { AgentConfiguration } from '../../domain/agent';
import { admitBugbotRolloutAuthority } from '../../domain/bugbot/verification_rollout_policy';
import { ApplicationError } from '../../application/errors/application_error';
import { verifyBugbotRolloutEnvelope } from './verification_rollout_signature';

export interface BugbotRolloutAdapterInput {
    readonly eventName: string;
    readonly ref: string;
    readonly observerWorkflowRef: string;
    readonly observerWorkflowSha: string;
    readonly repository: { readonly id: number; readonly fullName: string; readonly defaultBranch: string };
    readonly producer: { readonly workflowId: number; readonly checkSuiteId: number };
    readonly environment: NodeJS.ProcessEnv;
    readonly readInput: (key: string) => string;
    /** Public key pinned in the authenticated default-branch checkout. */
    readonly readTrustedPublicKey: () => string | undefined;
    readonly resolveEffectivePair: () => { readonly detector: Readonly<AgentConfiguration>; readonly verifier: Readonly<AgentConfiguration> };
    /** Authenticated GitHub Checks API read; never trust an App ID from an artifact. */
    readonly readSourceAppId: (checkSuiteId: number) => Promise<number | undefined>;
    /** Authenticate the current successful Bugbot producer for either wakeup. */
    readonly resolveAuthenticatedProducer: (expectedWorkflowId: number) => Promise<{
        readonly workflowId: number; readonly checkSuiteId: number;
    } | undefined>;
}

/** Called only by the default-branch approval observer; absence means no authority. */
export async function readBugbotRolloutAuthority(
    input: BugbotRolloutAdapterInput,
): Promise<BugbotVerificationAuthority | undefined> {
    if (input.readInput('bugbot-verification-mode') !== 'enforced') return undefined;
    const unavailable = () => new ApplicationError('configuration.unsupported', 'Trusted Bugbot rollout authority is unavailable or does not match this workflow.');
    const envelope = input.environment.BUGBOT_ROLLOUT_POLICY;
    const minimumGeneration = Number(input.environment.BUGBOT_ROLLOUT_MIN_GENERATION);
    if (!envelope || !Number.isSafeInteger(minimumGeneration) || minimumGeneration <= 0
        || input.eventName !== 'workflow_run') throw unavailable();
    let publicKey: string | undefined;
    try { publicKey = input.readTrustedPublicKey(); } catch { throw unavailable(); }
    if (!publicKey) throw unavailable();
    const claims = verifyBugbotRolloutEnvelope(envelope, publicKey);
    if (!claims) throw unavailable();
    let producer: Awaited<ReturnType<BugbotRolloutAdapterInput['resolveAuthenticatedProducer']>>;
    try { producer = await input.resolveAuthenticatedProducer(claims.workflowId); }
    catch { throw unavailable(); }
    if (!producer || producer.workflowId !== claims.workflowId
        || !Number.isSafeInteger(producer.checkSuiteId) || producer.checkSuiteId <= 0
        || (input.producer.workflowId === claims.workflowId
            && input.producer.checkSuiteId !== producer.checkSuiteId)) throw unavailable();
    let sourceAppId: number | undefined;
    try { sourceAppId = await input.readSourceAppId(producer.checkSuiteId); } catch { throw unavailable(); }
    if (!sourceAppId) throw unavailable();
    let pair;
    try {
        pair = input.resolveEffectivePair();
    } catch { throw unavailable(); }
    const authority = admitBugbotRolloutAuthority(claims, {
        eventName: input.eventName, repositoryId: input.repository.id,
        repositoryFullName: input.repository.fullName, defaultBranch: input.repository.defaultBranch,
        ref: input.ref, observerWorkflowRef: input.observerWorkflowRef,
        observerWorkflowSha: input.observerWorkflowSha,
        workflowId: producer.workflowId, sourceAppId,
        minimumGeneration, mode: 'enforced', detector: pair.detector, verifier: pair.verifier,
    });
    if (!authority) throw unavailable();
    return authority;
}
