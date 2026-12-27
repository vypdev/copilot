import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApplicationError } from '../../application/errors/application_error';
import { isBugbotStatusCardSource, type BugbotStatusCardSource } from '../../application/policies/bugbot_status_card_publication_policy';
import { STATUS_CARD_REVIEW_RECEIPT_FILE, statusCardReviewReceiptName, type StatusCardReviewReceipt } from '../../domain/bugbot/status_card_review_receipt';

type Upload = (name: string, file: string, directory: string) => Promise<{ id?: number }>;

async function upload(name: string, file: string, directory: string): Promise<{ id?: number }> {
    const { DefaultArtifactClient } = await import('@actions/artifact');
    return new DefaultArtifactClient().uploadArtifact(name, [file], directory);
}

/** Called only after the protected default-branch writer has published the terminal card. */
export async function publishGithubBugbotStatusCardReviewReceipt(
    source: BugbotStatusCardSource, sourceRunId: number, sourceAttempt: number, checkRunId: number,
    uploadArtifact: Upload = upload,
): Promise<void> {
    const writerRunId = Number(process.env.GITHUB_RUN_ID);
    const writerAttempt = Number(process.env.GITHUB_RUN_ATTEMPT);
    const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
    if (!isBugbotStatusCardSource(source)
        || ![sourceRunId, sourceAttempt, checkRunId, writerRunId, writerAttempt].every(positive)) {
        throw new ApplicationError('workflow.status-card-receipt-unavailable',
            'The protected writer cannot bind the terminal Review Check to its native run.');
    }
    const directory = mkdtempSync(join(tmpdir(), 'copilot-status-card-receipt-'));
    try {
        const receipt: StatusCardReviewReceipt = {
            version: 1, repositoryId: source.repositoryId, pullNumber: source.pullNumber,
            baseSha: source.base, headSha: source.head, policy: source.policy,
            sourceRunId, sourceAttempt, checkRunId, writerRunId, writerAttempt,
        };
        const file = join(directory, STATUS_CARD_REVIEW_RECEIPT_FILE);
        writeFileSync(file, JSON.stringify(receipt), { mode: 0o600, flag: 'wx' });
        const result = await uploadArtifact(statusCardReviewReceiptName(sourceRunId, sourceAttempt, checkRunId), file, directory);
        if (!positive(result.id ?? 0)) throw new Error('Artifact ID unavailable.');
    } catch {
        throw new ApplicationError('workflow.status-card-receipt-unavailable',
            'The protected writer could not publish the exact Review Check receipt.');
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}
