import { createHash, createPublicKey, verify } from 'node:crypto';
import type { BugbotRolloutClaims, BugbotRolloutModelIdentity } from '../../domain/bugbot/verification_rollout_policy';

const claimKeys = ['version', 'repositoryId', 'observerWorkflowRef', 'observerWorkflowSha', 'workflowId',
    'sourceAppId', 'policyDigest', 'generation', 'mode', 'detector', 'verifier'];
const modelKeys = ['provider', 'modelProvider', 'model', 'effort'];
const base64url = /^[A-Za-z0-9_-]+$/u;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
    Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));

/** v1.<canonical claims base64url>.<Ed25519 signature base64url>. No signing key enters the Action. */
export function verifyBugbotRolloutEnvelope(envelope: string, publicKeyPem: string): BugbotRolloutClaims | undefined {
    if (envelope.length > 8192 || publicKeyPem.length > 4096) return undefined;
    const parts = envelope.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1' || !base64url.test(parts[1]) || !base64url.test(parts[2])) return undefined;
    const payload = Buffer.from(parts[1], 'base64url');
    const signature = Buffer.from(parts[2], 'base64url');
    if (payload.length > 4096 || signature.length !== 64
        || payload.toString('base64url') !== parts[1] || signature.toString('base64url') !== parts[2]) return undefined;
    let claims: unknown;
    try { claims = JSON.parse(payload.toString('utf8')); } catch { return undefined; }
    if (!isClaims(claims) || canonicalBugbotRolloutClaims(claims) !== payload.toString('utf8')
        || claims.policyDigest !== bugbotRolloutPolicyDigest(claims)) return undefined;
    try {
        const key = createPublicKey(publicKeyPem);
        if (key.asymmetricKeyType !== 'ed25519'
            || !verify(null, Buffer.from(`v1.${parts[1]}`, 'ascii'), key, signature)) return undefined;
    } catch { return undefined; }
    return claims;
}

/** Exported for the separately provisioned installer and deterministic fixture signer. */
function canonicalPolicy(claims: BugbotRolloutClaims) {
    const model = (identity: BugbotRolloutModelIdentity) => ({
        provider: identity.provider, modelProvider: identity.modelProvider,
        model: identity.model, effort: identity.effort,
    });
    return {
        version: claims.version, repositoryId: claims.repositoryId,
        observerWorkflowRef: claims.observerWorkflowRef, observerWorkflowSha: claims.observerWorkflowSha,
        workflowId: claims.workflowId, sourceAppId: claims.sourceAppId,
        generation: claims.generation, mode: claims.mode,
        detector: model(claims.detector), verifier: model(claims.verifier),
    };
}

/** Digest excludes the digest field itself and identifies every other policy claim. */
export function bugbotRolloutPolicyDigest(claims: BugbotRolloutClaims): string {
    return createHash('sha256').update(JSON.stringify(canonicalPolicy(claims)), 'utf8').digest('hex');
}

export function canonicalBugbotRolloutClaims(claims: BugbotRolloutClaims): string {
    const { detector, verifier, ...head } = canonicalPolicy(claims);
    return JSON.stringify({ ...head, policyDigest: claims.policyDigest, detector, verifier });
}

function isClaims(value: unknown): value is BugbotRolloutClaims {
    if (!isRecord(value) || !exactKeys(value, claimKeys) || value.version !== 1
        || ![value.repositoryId, value.workflowId, value.sourceAppId, value.generation].every(positive)
        || typeof value.observerWorkflowRef !== 'string' || typeof value.observerWorkflowSha !== 'string'
        || typeof value.policyDigest !== 'string'
        || !['disabled', 'shadow', 'enforced'].includes(String(value.mode))) return false;
    return isModel(value.detector) && isModel(value.verifier);
}

function isModel(value: unknown): value is BugbotRolloutModelIdentity {
    return isRecord(value) && exactKeys(value, modelKeys)
        && ['codex', 'opencode', 'cursor'].includes(String(value.provider))
        && typeof value.modelProvider === 'string' && value.modelProvider.length > 0
        && typeof value.model === 'string' && value.model.length > 0
        && (value.effort === null || typeof value.effort === 'string');
}
