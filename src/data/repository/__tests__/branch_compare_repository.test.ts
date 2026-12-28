/**
 * Unit tests for BranchCompareRepository: getChanges, getSizeCategoryAndReason.
 */

import { OctokitBranchComparisonClientAdapter } from '../../../infrastructure/github/octokit_branch_adapters';
import { BranchCompareRepository } from '../branch_compare_repository';
import type { ChangeSizeLabels, ChangeSizeThresholds } from '../../../application/ports/branch_change_ports';
import { ApplicationError } from '../../../application/errors/application_error';
import { renderApplicationErrorText } from '../../../application/policies/application_error_presentation_policy';
import { resolveStaticApplicationErrorCatalog } from '../../../application/policies/application_error_message_catalog';

jest.mock('../../../utils/logger', () => ({
    logDebugInfo: jest.fn(),
    logError: jest.fn(),
}));

const mockCompareCommits = jest.fn();
jest.mock('@actions/github', () => ({
    getOctokit: () => ({
        rest: {
            repos: {
                compareCommits: (...args: unknown[]) => mockCompareCommits(...args),
            },
        },
    }),
}));

function makeSizeThresholds(): ChangeSizeThresholds {
    return {
        xxl: { lines: 10000, files: 500, commits: 200 },
        xl: { lines: 2000, files: 100, commits: 80 },
        l: { lines: 500, files: 50, commits: 30 },
        m: { lines: 200, files: 25, commits: 15 },
        s: { lines: 50, files: 10, commits: 5 },
        xs: { lines: 0, files: 0, commits: 0 },
    };
}

function makeLabels(): ChangeSizeLabels {
    return { xxl: 'XXL', xl: 'XL', l: 'L', m: 'M', s: 'S', xs: 'XS' };
}

describe('BranchCompareRepository', () => {
    const repo = new BranchCompareRepository(new OctokitBranchComparisonClientAdapter());

    beforeEach(() => {
        mockCompareCommits.mockReset();
    });

    describe('getChanges', () => {
        it('returns comparison with heads refs when head and base are branch names', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 2,
                    behind_by: 0,
                    total_commits: 2,
                    files: [
                        {
                            filename: 'a.ts',
                            status: 'modified',
                            additions: 10,
                            deletions: 2,
                            changes: 12,
                            blob_url: 'https://blob',
                            raw_url: 'https://raw',
                            contents_url: 'https://contents',
                            patch: 'diff',
                        },
                    ],
                    commits: [
                        {
                            sha: 'abc',
                            commit: {
                                message: 'msg',
                                author: { name: 'A', email: 'a@x.com', date: '2024-01-01' },
                            },
                        },
                    ],
                },
            });

            const result = await repo.getChanges('o', 'r', 'feature/1-foo', 'develop', 'token');

            expect(mockCompareCommits).toHaveBeenCalledWith({
                owner: 'o',
                repo: 'r',
                base: 'heads/develop',
                head: 'heads/feature/1-foo',
            });
            expect(result.aheadBy).toBe(2);
            expect(result.behindBy).toBe(0);
            expect(result.totalCommits).toBe(2);
            expect(result.files).toHaveLength(1);
            expect(result.files[0].filename).toBe('a.ts');
            expect(result.files[0].changes).toBe(12);
            expect(result.commits).toHaveLength(1);
            expect(result.commits[0].author.name).toBe('A');
        });

        it('uses tag ref when head contains tags/', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 0,
                    behind_by: 0,
                    total_commits: 0,
                    files: [],
                    commits: [],
                },
            });

            await repo.getChanges('o', 'r', 'tags/v1.0', 'develop', 'token');

            expect(mockCompareCommits).toHaveBeenCalledWith(
                expect.objectContaining({
                    head: 'tags/v1.0',
                    base: 'heads/develop',
                }),
            );
        });

        it('maps missing file fields to 0 and author to defaults', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 0,
                    behind_by: 0,
                    total_commits: 1,
                    files: [
                        {
                            filename: 'b.ts',
                            status: 'added',
                            blob_url: '',
                            raw_url: '',
                            contents_url: '',
                        },
                    ],
                    commits: [
                        {
                            sha: 'def',
                            commit: {
                                message: 'm',
                                author: undefined,
                            },
                        },
                    ],
                },
            });

            const result = await repo.getChanges('o', 'r', 'h', 'b', 'token');

            expect(result.files[0].additions).toBe(0);
            expect(result.files[0].deletions).toBe(0);
            expect(result.files[0].changes).toBe(0);
            expect(result.commits[0].author.name).toBe('Unknown');
            expect(result.commits[0].author.email).toBe('unknown@example.com');
        });

        it('throws and logs on compareCommits error', async () => {
            const { logError } = require('../../../utils/logger');
            mockCompareCommits.mockRejectedValue(new Error('API error'));

            await expect(repo.getChanges('o', 'r', 'h', 'b', 'token')).rejects.toThrow('API error');
            expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unable to compare branches.' }));
        });
    });

    describe('getSizeCategoryAndReason', () => {
        const sizeThresholds = makeSizeThresholds();
        const labels = makeLabels();

        it('returns XS for small changes', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 1,
                    behind_by: 0,
                    total_commits: 1,
                    files: [
                        { filename: 'f', status: 'modified', additions: 5, deletions: 2, changes: 7, blob_url: '', raw_url: '', contents_url: '' },
                    ],
                    commits: [],
                },
            });

            const result = await repo.getSizeCategoryAndReason(
                'o', 'r', 'head', 'base', sizeThresholds, labels, 'token',
            );

            expect(result.size).toBe('XS');
            expect(result.githubSize).toBe('XS');
            expect(result.reason).toMatch(/Small changes/);
        });

        it('returns S when over s threshold by lines', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 1,
                    behind_by: 0,
                    total_commits: 1,
                    files: [
                        { filename: 'f', status: 'modified', additions: 60, deletions: 0, changes: 60, blob_url: '', raw_url: '', contents_url: '' },
                    ],
                    commits: [],
                },
            });

            const result = await repo.getSizeCategoryAndReason(
                'o', 'r', 'head', 'base', sizeThresholds, labels, 'token',
            );

            expect(result.size).toBe('S');
            expect(result.githubSize).toBe('S');
            expect(result.reason).toContain('50 lines');
        });

        it('returns M when over m threshold', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 5,
                    behind_by: 0,
                    total_commits: 5,
                    files: Array.from({ length: 30 }, (_, i) => ({
                        filename: `f${i}.ts`,
                        status: 'modified',
                        additions: 10,
                        deletions: 2,
                        changes: 12,
                        blob_url: '',
                        raw_url: '',
                        contents_url: '',
                    })),
                    commits: [],
                },
            });

            const result = await repo.getSizeCategoryAndReason(
                'o', 'r', 'head', 'base', sizeThresholds, labels, 'token',
            );

            expect(result.size).toBe('M');
            expect(result.githubSize).toBe('M');
        });

        it('returns L when over l threshold by commits', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 40,
                    behind_by: 0,
                    total_commits: 40,
                    files: [{ filename: 'x', status: 'modified', additions: 1, deletions: 0, changes: 1, blob_url: '', raw_url: '', contents_url: '' }],
                    commits: [],
                },
            });

            const result = await repo.getSizeCategoryAndReason(
                'o', 'r', 'head', 'base', sizeThresholds, labels, 'token',
            );

            expect(result.size).toBe('L');
            expect(result.githubSize).toBe('L');
        });

        it('returns XL and XXL for higher thresholds', async () => {
            mockCompareCommits.mockResolvedValue({
                data: {
                    ahead_by: 3000,
                    behind_by: 0,
                    total_commits: 1,
                    files: [{ filename: 'x', status: 'modified', additions: 3000, deletions: 0, changes: 3000, blob_url: '', raw_url: '', contents_url: '' }],
                    commits: [],
                },
            });

            const result = await repo.getSizeCategoryAndReason(
                'o', 'r', 'head', 'base', sizeThresholds, labels, 'token',
            );

            expect(result.size).toBe('XL');
            expect(result.githubSize).toBe('XL');
        });

        it('throws and logs when getChanges fails', async () => {
            const { logError } = require('../../../utils/logger');
            mockCompareCommits.mockRejectedValue(new Error('compare failed'));

            await expect(
                repo.getSizeCategoryAndReason('o', 'r', 'head', 'base', sizeThresholds, labels, 'token'),
            ).rejects.toThrow('compare failed');
            expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unable to compare branches.' }));
        });
    });

    it('exposes the parent-to-working comparison through the branch-sync port', async () => {
        mockCompareCommits.mockResolvedValue({
            data: { ahead_by: 4, behind_by: 2, total_commits: 6, files: [], commits: [] },
        });

        await expect(repo.compare('o', 'r', 'develop', 'feature/42', 'token'))
            .resolves.toEqual({ aheadBy: 4, behindBy: 2 });
        expect(mockCompareCommits).toHaveBeenCalledWith(expect.objectContaining({
            base: 'heads/develop',
            head: 'heads/feature/42',
        }));
    });

    it('preserves an already-classified comparison failure', async () => {
        const classified = new ApplicationError('authorization.denied', 'Comparison was denied.');
        const instance = new BranchCompareRepository(new OctokitBranchComparisonClientAdapter());
        jest.spyOn(instance, 'getChanges').mockRejectedValueOnce(classified);

        await expect(instance.compare('o', 'r', 'develop', 'feature/42', 'token'))
            .rejects.toBe(classified);
    });

    it.each([
        [401, 'authorization.credential-invalid', false],
        [403, 'authorization.denied', false],
        [404, 'provider.not-found', false],
        [429, 'provider.rate-limited', true],
        [503, 'provider.unavailable', true],
    ] as const)('reports a bounded compare failure for HTTP %i', async (status, code, retryable) => {
        mockCompareCommits.mockRejectedValue({ status, response: { data: { message: 'SECRET_PROVIDER_BODY' } } });

        const failure = await repo.compare('o', 'r', 'develop', 'bugfix/1322-diagnostic', 'token')
            .catch((cause: unknown) => cause);

        expect(failure).toBeInstanceOf(ApplicationError);
        expect(failure).toMatchObject({ code, retryable, recovery: { id: 'branch-comparison-read-failed', variables: {
            operation: 'repos.compareCommits', reason: `http-${status}`, permission: 'contents-read',
        } } });
        for (const locale of ['en-US', 'es-MX'] as const) {
            const text = renderApplicationErrorText(failure as ApplicationError,
                resolveStaticApplicationErrorCatalog(locale).message);
            expect(text).toContain(`http-${status}`);
            expect(text).toContain('repos.compareCommits');
            expect(text).not.toContain('SECRET_PROVIDER_BODY');
        }
    });

    it.each([
        [{ code: 'ETIMEDOUT', message: 'SECRET_PROVIDER_BODY' }, 'provider.unavailable', 'transport-timeout', true],
        [new Error('SECRET_PROVIDER_BODY'), 'unexpected', 'no-http-status', false],
    ] as const)('separates a known transport failure from an unknown cause', async (cause, code, reason, retryable) => {
        mockCompareCommits.mockRejectedValue(cause);

        const failure = await repo.compare('o', 'r', 'develop', 'bugfix/1322-diagnostic', 'token')
            .catch((error: unknown) => error);

        expect(failure).toMatchObject({ code, retryable, recovery: { id: 'branch-comparison-read-failed', variables: {
            operation: 'repos.compareCommits', reason, permission: 'contents-read',
        } } });
        expect(renderApplicationErrorText(failure as ApplicationError)).not.toContain('SECRET_PROVIDER_BODY');
    });
});
