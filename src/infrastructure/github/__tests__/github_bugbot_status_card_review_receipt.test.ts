import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { publishGithubBugbotStatusCardReviewReceipt } from '../github_bugbot_status_card_review_receipt';
import { STATUS_CARD_REVIEW_RECEIPT_FILE, statusCardReviewReceiptName } from '../../../domain/bugbot/status_card_review_receipt';

const mockDefaultUpload = jest.fn();
jest.mock('@actions/artifact', () => ({
    DefaultArtifactClient: jest.fn().mockImplementation(() => ({ uploadArtifact: mockDefaultUpload })),
}));

const source = { repositoryId: 17, pullNumber: 42, base: 'a'.repeat(40), baseRef: 'b'.repeat(40),
    head: 'c'.repeat(40), policy: 'default' };

it('publishes the protected writer identity and exact observed Check ID in a private runtime artifact', async () => {
    const previousRun = process.env.GITHUB_RUN_ID;
    const previousAttempt = process.env.GITHUB_RUN_ATTEMPT;
    process.env.GITHUB_RUN_ID = '80';
    process.env.GITHUB_RUN_ATTEMPT = '2';
    try {
        const upload = jest.fn(async (name: string, file: string) => {
            expect(name).toBe(statusCardReviewReceiptName(14, 1, 90));
            expect(file.endsWith(STATUS_CARD_REVIEW_RECEIPT_FILE)).toBe(true);
            expect(statSync(file).mode & 0o777).toBe(0o600);
            expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
                version: 1, repositoryId: 17, pullNumber: 42, baseSha: source.base, headSha: source.head,
                policy: 'default', sourceRunId: 14, sourceAttempt: 1, checkRunId: 90,
                writerRunId: 80, writerAttempt: 2,
            });
            return { id: 100 };
        });
        await publishGithubBugbotStatusCardReviewReceipt(source, 14, 1, 90, upload);
        expect(upload).toHaveBeenCalledTimes(1);
    } finally {
        if (previousRun === undefined) delete process.env.GITHUB_RUN_ID;
        else process.env.GITHUB_RUN_ID = previousRun;
        if (previousAttempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
        else process.env.GITHUB_RUN_ATTEMPT = previousAttempt;
    }
});

it('uses the Actions artifact client for the protected writer by default', async () => {
    const previousRun = process.env.GITHUB_RUN_ID;
    const previousAttempt = process.env.GITHUB_RUN_ATTEMPT;
    process.env.GITHUB_RUN_ID = '80';
    process.env.GITHUB_RUN_ATTEMPT = '2';
    mockDefaultUpload.mockImplementation(async (name: string, files: string[], directory: string) => {
        expect(name).toBe(statusCardReviewReceiptName(14, 1, 90));
        expect(files).toHaveLength(1);
        expect(files[0]).toBe(join(directory, STATUS_CARD_REVIEW_RECEIPT_FILE));
        expect(JSON.parse(readFileSync(files[0], 'utf8'))).toMatchObject({ checkRunId: 90, writerRunId: 80 });
        return { id: 100 };
    });
    try {
        await expect(publishGithubBugbotStatusCardReviewReceipt(source, 14, 1, 90)).resolves.toBeUndefined();
        expect(mockDefaultUpload).toHaveBeenCalledTimes(1);
    } finally {
        mockDefaultUpload.mockReset();
        if (previousRun === undefined) delete process.env.GITHUB_RUN_ID;
        else process.env.GITHUB_RUN_ID = previousRun;
        if (previousAttempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
        else process.env.GITHUB_RUN_ATTEMPT = previousAttempt;
    }
});

it('rejects a missing writer runtime identity before creating an artifact', async () => {
    const previousRun = process.env.GITHUB_RUN_ID;
    const previousAttempt = process.env.GITHUB_RUN_ATTEMPT;
    delete process.env.GITHUB_RUN_ID;
    delete process.env.GITHUB_RUN_ATTEMPT;
    try {
        const upload = jest.fn();
        await expect(publishGithubBugbotStatusCardReviewReceipt(source, 14, 1, 90, upload))
            .rejects.toMatchObject({ code: 'workflow.status-card-receipt-unavailable' });
        expect(upload).not.toHaveBeenCalled();
    } finally {
        if (previousRun === undefined) delete process.env.GITHUB_RUN_ID;
        else process.env.GITHUB_RUN_ID = previousRun;
        if (previousAttempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
        else process.env.GITHUB_RUN_ATTEMPT = previousAttempt;
    }
});

it('fails the protected writer when the artifact service returns no immutable ID', async () => {
    const previousRun = process.env.GITHUB_RUN_ID;
    const previousAttempt = process.env.GITHUB_RUN_ATTEMPT;
    process.env.GITHUB_RUN_ID = '80';
    process.env.GITHUB_RUN_ATTEMPT = '2';
    try {
        const upload = jest.fn(async () => ({}));
        await expect(publishGithubBugbotStatusCardReviewReceipt(source, 14, 1, 90, upload))
            .rejects.toMatchObject({ code: 'workflow.status-card-receipt-unavailable' });
        expect(upload).toHaveBeenCalledTimes(1);
    } finally {
        if (previousRun === undefined) delete process.env.GITHUB_RUN_ID;
        else process.env.GITHUB_RUN_ID = previousRun;
        if (previousAttempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
        else process.env.GITHUB_RUN_ATTEMPT = previousAttempt;
    }
});
