import { readSingleJsonArtifact } from '../github/read_single_json_artifact';
import { STATUS_CARD_REVIEW_RECEIPT_FILE, type StatusCardReviewReceipt } from '../../../domain/bugbot/status_card_review_receipt';

export function readApprovalStatusCardReviewReceipt(bytes: Uint8Array): StatusCardReviewReceipt | undefined {
    const value = readSingleJsonArtifact(bytes, STATUS_CARD_REVIEW_RECEIPT_FILE);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const fields = ['version', 'repositoryId', 'pullNumber', 'baseSha', 'headSha', 'policy', 'sourceRunId',
        'sourceAttempt', 'checkRunId', 'writerRunId', 'writerAttempt'];
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length !== fields.length || !fields.every(field => field in record)
        || record.version !== 1 || !['repositoryId', 'pullNumber', 'sourceRunId', 'sourceAttempt', 'checkRunId',
            'writerRunId', 'writerAttempt'].every(field => Number.isSafeInteger(record[field]) && Number(record[field]) > 0)
        || !['baseSha', 'headSha'].every(field => typeof record[field] === 'string' && /^[a-f0-9]{40,64}$/u.test(record[field]))
        || typeof record.policy !== 'string' || !/^(?:default|[a-f0-9]{64})$/u.test(record.policy)) return undefined;
    return record as unknown as StatusCardReviewReceipt;
}
