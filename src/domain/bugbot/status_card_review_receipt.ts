import type { ApprovalReviewCheckIdentity } from '../pull_request_approval';

export const STATUS_CARD_REVIEW_RECEIPT_FILE = 'copilot-status-card-review-receipt.json';

/** The name is a lookup hint. Only the default-branch writer run authenticates its contents. */
export function statusCardReviewReceiptName(runId: number, attempt: number, checkRunId: number): string {
    return `copilot-status-card-review-receipt-v1-${runId}-${attempt}-${checkRunId}`;
}

export interface StatusCardReviewReceipt {
    readonly version: 1;
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly baseSha: string;
    readonly headSha: string;
    readonly policy: string;
    readonly sourceRunId: number;
    readonly sourceAttempt: number;
    readonly checkRunId: number;
    readonly writerRunId: number;
    readonly writerAttempt: number;
}

export function isBoundStatusCardReviewReceipt(
    receipt: StatusCardReviewReceipt, expected: { readonly repositoryId: number; readonly checkRunId: number;
        readonly identity: ApprovalReviewCheckIdentity; readonly writerRunId: number; readonly writerAttempt: number },
): boolean {
    const { identity } = expected;
    return receipt.version === 1 && receipt.repositoryId === expected.repositoryId
        && receipt.pullNumber === identity.pullNumber && receipt.baseSha === identity.baseSha
        && receipt.headSha === identity.headSha && receipt.policy === identity.policy
        && receipt.sourceRunId === identity.runId && receipt.sourceAttempt === identity.attempt
        && receipt.checkRunId === expected.checkRunId && receipt.writerRunId === expected.writerRunId
        && receipt.writerAttempt === expected.writerAttempt;
}
