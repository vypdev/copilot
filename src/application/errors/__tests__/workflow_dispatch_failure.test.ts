import { workflowDispatchFailure } from '../workflow_dispatch_failure';
import { ApplicationError } from '../application_error';

describe('workflowDispatchFailure', () => {
    it.each([
        [401, 'authorization.credential-invalid'],
        [403, 'authorization.denied'],
        [404, 'provider.not-found'],
        [408, 'provider.unavailable'],
        [409, 'provider.conflict'],
        [422, 'provider.contract-invalid'],
        [429, 'provider.rate-limited'],
        [503, 'provider.unavailable'],
        [400, 'provider.contract-invalid'],
        [418, 'unexpected'],
    ] as const)('classifies HTTP %s without provider response content', (status, code) => {
        const error = workflowDispatchFailure({ status, response: { data: { message: 'PRIVATE_TOKEN_RESPONSE' } } });
        expect(error.code).toBe(code);
        expect(error.retryable).toBe(false);
        expect(error.message).toContain(`HTTP ${status}`);
        expect(JSON.stringify(error)).not.toContain('PRIVATE_TOKEN_RESPONSE');
    });

    it('recognizes a 403 rate limit with a plain header object', () => {
        expect(workflowDispatchFailure({ response: { status: 403, headers: { 'X-RateLimit-Remaining': '0' } } }).code)
            .toBe('provider.rate-limited');
    });

    it('does not claim that HTTP 404 proves a missing workflow rather than restricted visibility', () => {
        const error = workflowDispatchFailure({ status: 404 });
        expect(error.code).toBe('provider.not-found');
        expect(error.impact).toContain('not visible to this credential');
        expect(error.action).toContain('credential access');
    });

    it('recognizes a 403 rate limit with a Headers-like provider object', () => {
        expect(workflowDispatchFailure({ statusCode: 403, headers: { get: (name: string) => name === 'x-ratelimit-remaining' ? '0' : null } }).code)
            .toBe('provider.rate-limited');
        expect(workflowDispatchFailure({ status: 403, headers: { get: () => undefined } }).code)
            .toBe('authorization.denied');
    });

    it('recognizes a 403 retry-after hint without exposing its value', () => {
        const error = workflowDispatchFailure({ response: { status: 403, headers: { 'Retry-After': '60' } } });
        expect(error.code).toBe('provider.rate-limited');
        expect(JSON.stringify(error)).not.toContain('Retry-After');
    });

    it('recognizes a transient network failure without assuming an HTTP status', () => {
        const error = workflowDispatchFailure({ code: 'ECONNRESET' });
        expect(error.code).toBe('provider.unavailable');
        expect(error.retryable).toBe(false);
    });

    it('preserves an existing semantic failure without broadening retryability', () => {
        const prior = workflowDispatchFailure({ status: 401 });
        expect(workflowDispatchFailure(prior)).toBe(prior);
        expect(prior.retryable).toBe(false);
    });

    it('does not replay an already classified transient dispatch error', () => {
        const prior = new ApplicationError('provider.unavailable', 'Private provider message');
        const error = workflowDispatchFailure(prior);
        expect(prior.retryable).toBe(true);
        expect(error.code).toBe('provider.unavailable');
        expect(error.retryable).toBe(false);
        expect(error.message).toContain('Inspect the workflow run list');
        expect(JSON.stringify(error)).not.toContain('Private provider message');
    });

    it('never serializes a nested provider body or credential-bearing headers', () => {
        const error = workflowDispatchFailure({
            response: { status: 422, headers: { authorization: 'PRIVATE_TOKEN' }, data: { message: 'PRIVATE_PROVIDER_BODY' } },
        });
        expect(JSON.stringify(error)).not.toContain('PRIVATE_TOKEN');
        expect(JSON.stringify(error)).not.toContain('PRIVATE_PROVIDER_BODY');
    });

    it('does not present an unclassified error as a known provider outage', () => {
        const error = workflowDispatchFailure(new Error('PRIVATE_PROVIDER_MESSAGE'));
        expect(error.code).toBe('unexpected');
        expect(JSON.stringify(error)).not.toContain('PRIVATE_PROVIDER_MESSAGE');
        expect(workflowDispatchFailure(null).code).toBe('unexpected');
        expect(workflowDispatchFailure({ status: 200 }).code).toBe('unexpected');
    });
});
