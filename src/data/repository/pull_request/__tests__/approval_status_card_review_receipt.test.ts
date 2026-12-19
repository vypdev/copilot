import { readApprovalStatusCardReviewReceipt } from '../approval_status_card_review_receipt';
import { isBoundStatusCardReviewReceipt, STATUS_CARD_REVIEW_RECEIPT_FILE } from '../../../../domain/bugbot/status_card_review_receipt';
import { approvalCoverageZip } from './fixtures/approval_coverage_zip_fixture';

const identity = { pullNumber: 42, baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40),
    policy: 'default', runId: 14, attempt: 1 };
const receipt = { version: 1, repositoryId: 17, pullNumber: 42, baseSha: identity.baseSha,
    headSha: identity.headSha, policy: 'default', sourceRunId: 14, sourceAttempt: 1,
    checkRunId: 90, writerRunId: 80, writerAttempt: 2 };
const expected = { repositoryId: 17, checkRunId: 90, identity, writerRunId: 80, writerAttempt: 2 };

it('accepts only a bounded exact Check and writer-attempt receipt', () => {
    const parsed = readApprovalStatusCardReviewReceipt(approvalCoverageZip(receipt, STATUS_CARD_REVIEW_RECEIPT_FILE));
    expect(parsed).toEqual(receipt);
    expect(isBoundStatusCardReviewReceipt(parsed!, expected)).toBe(true);
    expect(isBoundStatusCardReviewReceipt(parsed!, { ...expected, checkRunId: 91 })).toBe(false);
    expect(isBoundStatusCardReviewReceipt(parsed!, { ...expected, writerAttempt: 3 })).toBe(false);
    expect(readApprovalStatusCardReviewReceipt(approvalCoverageZip({ ...receipt, extra: true }, STATUS_CARD_REVIEW_RECEIPT_FILE)))
        .toBeUndefined();
    expect(readApprovalStatusCardReviewReceipt(approvalCoverageZip(receipt, 'other.json'))).toBeUndefined();
});
