import { canonicalGitObjectId } from '../../domain/git_object_id';
import type { BugbotNativeAttempt } from './bugbot_verification_receipt_policy';

export const BUGBOT_ACTIONABLE_REVIEW_MARKER = 'copilot-bugbot-actionable-review:v1';
const prefix = `<!-- ${BUGBOT_ACTIONABLE_REVIEW_MARKER} `;
const marker = /<!-- copilot-bugbot-actionable-review:v1 ([A-Za-z0-9_-]{1,1200}) -->/gu;
const keys = ['version', 'repositoryId', 'pullNumber', 'baseSha', 'headSha', 'runId', 'attempt', 'actionableCount'];

type RecordValue = Readonly<Record<string, unknown>>;
const record = (value: unknown): value is RecordValue => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const exactKeys = (value: RecordValue): boolean => Object.keys(value).length === keys.length
    && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));

interface ActionableReviewMarker {
    readonly version: 1;
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly baseSha: string;
    readonly headSha: string;
    readonly runId: number;
    readonly attempt: number;
    readonly actionableCount: number;
}

function valid(value: unknown): value is ActionableReviewMarker {
    return record(value) && exactKeys(value) && value.version === 1
        && [value.repositoryId, value.pullNumber, value.runId, value.attempt, value.actionableCount].every(positive)
        && canonicalGitObjectId(value.baseSha) === value.baseSha
        && canonicalGitObjectId(value.headSha) === value.headSha;
}

/** Issued only after a complete review with actionable findings and no technical failure. */
export function buildBugbotActionableReviewMarker(native: BugbotNativeAttempt, headSha: string,
    actionableCount: number): string | undefined {
    const value = { version: 1, ...native, headSha, actionableCount };
    if (!valid(value)) return undefined;
    const encoded = Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    return `${prefix}${encoded} -->`;
}

/** The caller authenticates the exact GitHub Actions Check before reading this marker. */
export function readBugbotActionableReviewMarker(summary: string, native: BugbotNativeAttempt,
    headSha: string): number | undefined {
    if (summary.length > 25_000 || summary.split(prefix).length !== 2) return undefined;
    const found = [...summary.matchAll(marker)];
    if (found.length !== 1) return undefined;
    try {
        const bytes = Buffer.from(found[0][1], 'base64url');
        if (bytes.toString('base64url') !== found[0][1]) return undefined;
        const value: unknown = JSON.parse(bytes.toString('utf8'));
        return valid(value) && value.repositoryId === native.repositoryId && value.pullNumber === native.pullNumber
            && value.baseSha === native.baseSha && value.headSha === headSha
            && value.runId === native.runId && value.attempt === native.attempt
            ? value.actionableCount : undefined;
    } catch { return undefined; }
}
