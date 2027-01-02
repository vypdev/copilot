import { isBranchComparisonReadDiagnostic } from '../branch_comparison_read_diagnostic';
import { ApplicationError } from '../../application/errors/application_error';

describe('branch comparison read diagnostic', () => {
    const valid = { operation: 'repos.compareCommits', reason: 'http-404', permission: 'contents-read' } as const;

    it('accepts a closed comparison descriptor', () => {
        expect(isBranchComparisonReadDiagnostic(valid)).toBe(true);
        expect(new ApplicationError('provider.not-found', 'Comparison failed.', {
            recovery: { id: 'branch-comparison-read-failed', variables: valid },
        }).recovery).toMatchObject({ variables: valid });
    });

    it.each([null, 'provider-body', []])('rejects a non-record diagnostic', candidate => {
        expect(isBranchComparisonReadDiagnostic(candidate)).toBe(false);
    });

    it.each([
        { ...valid, operation: 'issues.get' },
        { ...valid, permission: 'checks-write' },
        { ...valid, reason: 'SECRET_PROVIDER_BODY' },
        { ...valid, reason: 'http-999' },
        { ...valid, branchName: 'private-branch' },
    ])('rejects invalid or extra provider facts', candidate => {
        expect(() => new ApplicationError('provider.not-found', 'Comparison failed.', {
            recovery: { id: 'branch-comparison-read-failed', variables: candidate as typeof valid },
        })).toThrow();
    });
});
