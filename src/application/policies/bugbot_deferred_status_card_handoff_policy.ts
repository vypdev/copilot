import type { CopilotEvidence } from '../ports/copilot_evidence_ports';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { parsePositiveSafeInteger } from '../../domain/positive_integer_policy';
import { BUGBOT_VERIFICATION_RECEIPT_MARKER } from '../../domain/bugbot/verification_receipt';

/** Public Check projection held between the analysis and acknowledgment jobs. */
export interface BugbotDeferredStatusCardHandoff {
    readonly version: 1;
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly sourceRunId: number;
    readonly sourceAttempt: number;
    readonly writerRunId: number;
    readonly writerTitle: string;
    readonly baseSha: string;
    readonly baseRefSha: string;
    readonly headSha: string;
    readonly policyDigest: string;
    readonly evidence: CopilotEvidence;
}

const keys = ['version', 'repositoryId', 'pullNumber', 'sourceRunId', 'sourceAttempt', 'writerRunId',
    'writerTitle', 'baseSha', 'baseRefSha', 'headSha', 'policyDigest', 'evidence'];
const evidenceKeys = ['name', 'headSha', 'conclusion', 'title', 'summary', 'verification'];
const verificationKeys = ['runId', 'attempt', 'receipt'];
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const exactKeys = (value: Record<string, unknown>, expected: readonly string[]) => Object.keys(value).length === expected.length
    && expected.every(key => Object.prototype.hasOwnProperty.call(value, key));
const optionalKeys = (value: Record<string, unknown>, expected: readonly string[]) => Object.keys(value).every(key => expected.includes(key));
const positive = (value: unknown): value is number => parsePositiveSafeInteger(value) !== undefined;

function valid(value: unknown): value is BugbotDeferredStatusCardHandoff {
    if (!record(value) || !exactKeys(value, keys) || value.version !== 1
        || !positive(value.repositoryId) || !positive(value.pullNumber) || !positive(value.sourceRunId)
        || !positive(value.sourceAttempt) || !positive(value.writerRunId)
        || canonicalGitObjectId(value.baseSha) !== value.baseSha
        || canonicalGitObjectId(value.baseRefSha) !== value.baseRefSha
        || canonicalGitObjectId(value.headSha) !== value.headSha
        || typeof value.policyDigest !== 'string'
        || !/^(?:default|[a-f0-9]{64})$/u.test(value.policyDigest)
        || typeof value.writerTitle !== 'string'
        || !value.writerTitle.startsWith(`Bugbot status · PR ${value.pullNumber} · `)
        || !/^[a-f0-9]{64}$/u.test(value.writerTitle.slice(`Bugbot status · PR ${value.pullNumber} · `.length))
        || !record(value.evidence) || !optionalKeys(value.evidence, evidenceKeys)
        || value.evidence.name !== 'Copilot / Review' || value.evidence.headSha !== value.headSha
        || !['success', 'failure', 'neutral'].includes(String(value.evidence.conclusion))
        || typeof value.evidence.title !== 'string' || value.evidence.title.length > 255
        || typeof value.evidence.summary !== 'string' || value.evidence.summary.length > 25_000) return false;
    if (value.evidence.verification === undefined) return true;
    const verification = value.evidence.verification;
    return record(verification) && exactKeys(verification, verificationKeys)
        && verification.runId === value.sourceRunId && verification.attempt === value.sourceAttempt
        && typeof verification.receipt === 'string' && verification.receipt.length <= 4_096
        && verification.receipt.startsWith(`<!-- ${BUGBOT_VERIFICATION_RECEIPT_MARKER} `)
        && value.evidence.summary.split(verification.receipt).length === 2;
}

export function encodeBugbotDeferredStatusCardHandoff(value: BugbotDeferredStatusCardHandoff): string | undefined {
    if (!valid(value)) return undefined;
    const encoded = Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    return encoded.length <= 48_000 ? encoded : undefined;
}

export function readBugbotDeferredStatusCardHandoff(encoded: unknown): BugbotDeferredStatusCardHandoff | undefined {
    if (typeof encoded !== 'string' || encoded.length > 48_000 || !/^[A-Za-z0-9_-]+$/u.test(encoded)) return undefined;
    try {
        const bytes = Buffer.from(encoded, 'base64url');
        if (bytes.toString('base64url') !== encoded) return undefined;
        const value: unknown = JSON.parse(bytes.toString('utf8'));
        return valid(value) ? value : undefined;
    } catch { return undefined; }
}
