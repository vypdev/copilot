import {
    APPLICATION_ERROR_METADATA,
    ApplicationError,
    type ApplicationErrorCode,
    toApplicationError,
} from '../application_error';
import { runAtApplicationErrorBoundary, runWithApplicationErrorCorrelation } from '../application_error_context';

const CORRELATION_ID = '6f173f89-96a3-4fc8-b90e-4f8f48e0e319';

describe('ApplicationError', () => {
    it.each([
        { operation: 'issues.update', reason: 'http-503', permission: 'issues-read' },
        { operation: 'issues.get', reason: 'http-503;PRIVATE', permission: 'issues-read' },
        { operation: 'issues.get', reason: 'http-999', permission: 'issues-read' },
        { operation: 'issues.get', reason: 'http-503', permission: 'contents-write' },
        { operation: 'issues.get', reason: 'http-503', permission: 'issues-read', body: 'PRIVATE' },
    ])('rejects forged description-read recovery facts %#', variables => {
        expect(() => new ApplicationError('provider.unavailable', 'Safe.', {
            recovery: { id: 'issue-description-read-failed', variables } as never,
        })).toThrow(TypeError);
    });
    it.each([
        { operation: 'pulls.get', reason: 'http-503', permission: 'pull-requests-read' },
        { operation: 'pulls.list', reason: 'http-503;PRIVATE', permission: 'pull-requests-read' },
        { operation: 'pulls.list', reason: 'http-999', permission: 'pull-requests-read' },
        { operation: 'pulls.list', reason: 'http-503', permission: 'contents-write' },
        { operation: 'pulls.list', reason: 'http-503', permission: 'pull-requests-read', body: 'PRIVATE' },
    ])('rejects forged exact-head recovery facts %#', variables => {
        expect(() => new ApplicationError('provider.unavailable', 'Safe.', {
            recovery: { id: 'bugbot-exact-head-read-failed', variables } as never,
        })).toThrow(TypeError);
    });
    it.each([
        { phase: 'PRIVATE', profile: 'legacy-evidence', field: 'workflows', capabilityNumber: 1, abort: 'completed' },
        { phase: 'profile-compatibility', profile: 'legacy-evidence', field: 'workflows', capabilityNumber: 1, abort: 'PRIVATE' },
        { phase: 'profile-compatibility', profile: 'legacy-evidence', field: 'workflows', capabilityNumber: 1, abort: 'completed', secret: 'PRIVATE' },
    ])('rejects forged catalog recovery operands %#', variables => {
        expect(() => new ApplicationError('configuration.unsupported', 'Catalog review required.', {
            recovery: { id: 'branch-sync-catalog-incompatible', variables } as never,
        })).toThrow(TypeError);
    });
    it.each([
        { id: 'stored-configuration-schema-missing', variables: { issueNumber: 0, expectedVersion: 3 } },
        { id: 'stored-configuration-invalid', variables: { issueNumber: 144, expectedVersion: 0 } },
        { id: 'stored-configuration-schema-unsupported', variables: { issueNumber: 144, expectedVersion: 3, actualVersion: 'PRIVATE' } },
        { id: 'stored-configuration-schema-unsupported', variables: { issueNumber: 144, expectedVersion: 3, actualVersion: -1 } },
        { id: 'stored-configuration-schema-unsupported', variables: { issueNumber: 144, expectedVersion: 3, actualVersion: Number.MAX_SAFE_INTEGER + 1 } },
        { id: 'stored-configuration-schema-missing', variables: { issueNumber: 144, expectedVersion: 3, body: 'PRIVATE' } },
    ])('rejects forged stored-configuration facts: $id $variables', recovery => {
        expect(() => new ApplicationError('configuration.invalid', 'Invalid state.', {
            recovery: recovery as never,
        })).toThrow();
    });
    it('rejects a forged branch synchronization diagnostic descriptor', () => {
        expect(() => new ApplicationError('workflow.failed', 'private', {
            recovery: { id: 'branch-sync-resolution-invalid', variables: { validationCode: 'TOKEN=secret', command: '/copilot sync-branch' } } as never,
        })).toThrow('synchronization validation code is invalid');
    });

    it('exposes the closed semantic contract for every error code', () => {
        const codes = Object.keys(APPLICATION_ERROR_METADATA) as ApplicationErrorCode[];

        expect(codes).toHaveLength(33);
        for (const code of codes) {
            const error = new ApplicationError(code, 'Safe public message.', { correlationId: CORRELATION_ID });
            expect(error).toMatchObject({
                name: 'ApplicationError',
                code,
                kind: APPLICATION_ERROR_METADATA[code].kind,
                retryable: APPLICATION_ERROR_METADATA[code].retryable,
                correlationId: CORRELATION_ID,
            });
            expect(error.impact).not.toBe('');
            expect(error.action).not.toBe('');
            expect(error.retainedState).not.toBe('');
        }
    });

    it('classifies a completed review with actionable findings as a nonretryable result', () => {
        const error = new ApplicationError('workflow.actionable-findings', 'Safe result.', { correlationId: CORRELATION_ID });
        expect(error).toMatchObject({ kind: 'workflow', retryable: false });
        expect(error.impact).toContain('completed the review');
        expect(error.action).toContain('correct or resolve the findings');
        expect(error.action).not.toContain('retry the failed step');
    });

    it('does not claim a complete review when actionable findings have incomplete outcome evidence', () => {
        const error = new ApplicationError('workflow.review-incomplete', 'Safe result.', { correlationId: CORRELATION_ID });
        expect(error).toMatchObject({ kind: 'workflow', retryable: false });
        expect(error.impact).toContain('could not be established');
        expect(error.action).toContain('review coverage and outcome');
    });

    it('explains presentation backlog without claiming the provider is down', () => {
        const error = new ApplicationError('workflow.presentation-pending',
            '1 Bugbot review status block remains pending.', {
                correlationId: CORRELATION_ID,
                recovery: { id: 'bugbot-review-blocks-pending', variables: { pendingCount: 1 } },
            });
        expect(error).toMatchObject({ kind: 'workflow', retryable: true });
        expect(error.impact).toContain('historical review summaries');
        expect(error.action).toContain('Bugbot recheck');
        expect(error.impact).not.toContain('provider');
        expect(error.recovery).toEqual({
            id: 'bugbot-review-blocks-pending', variables: { pendingCount: 1 },
        });
        for (const pendingCount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
            expect(() => new ApplicationError('workflow.presentation-pending', 'Invalid.', {
                correlationId: CORRELATION_ID,
                recovery: { id: 'bugbot-review-blocks-pending', variables: { pendingCount } },
            })).toThrow('pending count is invalid');
        }
    });

    it('serializes only public allowlisted fields', () => {
        const cause = new Error('provider-secret');
        const error = new ApplicationError('provider.unavailable', 'Unable to reach provider.', {
            cause,
            correlationId: CORRELATION_ID,
        });

        expect(error.toJSON()).toEqual({
            name: 'ApplicationError',
            message: 'Unable to reach provider.',
            code: 'provider.unavailable',
            kind: 'provider',
            retryable: true,
            impact: 'The provider was temporarily unavailable.',
            action: 'Retry when the provider is available.',
            retainedState: 'Existing persisted state and completed external effects were preserved.',
            correlationId: CORRELATION_ID,
        });
        expect(JSON.stringify(error)).not.toContain('provider-secret');
        expect('cause' in error).toBe(false);
    });

    it('allows retryability to narrow but never broaden', () => {
        expect(new ApplicationError('provider.unavailable', 'Unavailable.', {
            retryable: false,
            correlationId: CORRELATION_ID,
        }).retryable).toBe(false);
        expect(() => new ApplicationError('validation.invalid-input', 'Invalid.', {
            retryable: true,
            correlationId: CORRELATION_ID,
        })).toThrow('Retryability cannot be broadened');
    });

    it('preserves only closed, immutable recovery descriptors with bounded variables', () => {
        const error = new ApplicationError('provider.unavailable', 'Enrichment failed.', {
            correlationId: CORRELATION_ID,
            recovery: {
                id: 'managed-branch-enrichment-failed',
                variables: { branchName: 'feature/42-add-login' },
            },
        });

        expect(error.recovery).toEqual({
            id: 'managed-branch-enrichment-failed',
            variables: { branchName: 'feature/42-add-login' },
        });
        expect(Object.isFrozen(error.recovery)).toBe(true);
        expect(Object.isFrozen(error.recovery?.variables)).toBe(true);
        expect(error.toJSON()).toMatchObject({ recovery: error.recovery });
    });

    it.each([
        { id: 'managed-branch-enrichment-failed', variables: { branchName: '`forged`' } },
        { id: 'managed-branch-enrichment-failed', variables: {} },
        { id: 'inactivity-explanation-failed', variables: { issueNumber: 0 } },
        { id: 'pull-request-link-restored', variables: { unexpected: 'value' } },
        { id: 'execution-setup-unclassified', variables: { detail: 'PRIVATE-UNTRUSTED-SETUP-DETAIL' } },

        { id: 'execution-setup-pending-link-invalid', variables: { detail: 'PRIVATE-UNTRUSTED-SETUP-DETAIL' } },

        { id: 'not-supported', variables: {} },
        { id: 'branch-sync-agent-disabled', variables: { command: '/copilot implement delete files' } },
        { id: 'branch-sync-fixer-unavailable', variables: { command: '/copilot sync-branch --from attacker' } },
    ])('rejects an invalid recovery descriptor: $id $variables', recovery => {
        expect(() => new ApplicationError('provider.unavailable', 'Failed.', {
            correlationId: CORRELATION_ID,
            recovery: recovery as never,
        })).toThrow('Application error recovery');
    });

    it('creates and validates lowercase UUID v4 correlation IDs', () => {
        expect(new ApplicationError('unexpected', 'Unexpected.').correlationId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
        expect(() => new ApplicationError('validation.invalid-input', 'Invalid.', {
            correlationId: 'not-a-uuid',
        })).toThrow('correlation ID');
    });

    it('preserves semantic errors and normalizes unknown failures safely', () => {
        const existing = new ApplicationError('configuration.invalid', 'Invalid setup.', {
            correlationId: CORRELATION_ID,
        });
        const original = new Error('unexpected-provider-secret');

        expect(toApplicationError(existing, 'unexpected', 'Ignored.')).toBe(existing);
        const normalized = toApplicationError(original, 'workflow.failed', 'Operation failed.', {
            correlationId: CORRELATION_ID,
        });
        expect(normalized).toMatchObject({
            message: 'Operation failed.',
            code: 'workflow.failed',
            kind: 'workflow',
            retryable: true,
            correlationId: CORRELATION_ID,
        });
        expect(JSON.stringify(normalized)).not.toContain('unexpected-provider-secret');
    });

    it('reuses one boundary correlation across nested and concurrent async operations', async () => {
        const secondCorrelationId = 'b7ab91e0-96dc-4f23-a6d2-af6def833b8c';
        const [first, second] = await Promise.all([
            runWithApplicationErrorCorrelation(CORRELATION_ID, async () => {
                await Promise.resolve();
                return runAtApplicationErrorBoundary(() => [
                    new ApplicationError('provider.unavailable', 'First.'),
                    new ApplicationError('workflow.failed', 'Second.'),
                ]);
            }),
            runWithApplicationErrorCorrelation(secondCorrelationId, async () => {
                await Promise.resolve();
                return new ApplicationError('unexpected', 'Concurrent.');
            }),
        ]);

        expect(first.map(error => error.correlationId)).toEqual([CORRELATION_ID, CORRELATION_ID]);
        expect(second.correlationId).toBe(secondCorrelationId);
    });
});
