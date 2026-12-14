import { IssueContentRepository } from "../issue_content_repository";
import { OctokitIssueContentClientAdapter } from "../../../../infrastructure/github/octokit_issue_adapters";
import { renderApplicationErrorText } from '../../../../application/policies/application_error_presentation_policy';
import { resolveStaticApplicationErrorCatalog } from '../../../../application/policies/application_error_message_catalog';
import { logError } from '../../../../utils/logger';

jest.mock('../../../../utils/logger', () => ({
    logError: jest.fn(),
    logDebugInfo: jest.fn(),
}));

const mockUpdate = jest.fn();
const mockGet = jest.fn();
const mockCreateComment = jest.fn();
const mockUpdateComment = jest.fn();
const mockDeleteComment = jest.fn();
const mockIterator = jest.fn();

jest.mock('@actions/github', () => ({
    getOctokit: () => ({
        rest: {
            issues: {
                update: mockUpdate,
                get: mockGet,
                createComment: mockCreateComment,
                updateComment: mockUpdateComment,
                deleteComment: mockDeleteComment,
                listComments: jest.fn(),
            },
        },
        paginate: { iterator: mockIterator },
    }),
}));

describe('IssueContentRepository', () => {
    const repository = new IssueContentRepository(new OctokitIssueContentClientAdapter());

    beforeEach(() => jest.clearAllMocks());

    it('updates and reads issue descriptions', async () => {
        mockUpdate.mockResolvedValue(undefined);
        mockGet.mockResolvedValue({ data: { body: 'body' } });

        await repository.updateDescription('owner', 'repo', 7, 'new body', 'token');
        const body = await repository.getDescription('owner', 'repo', 7, 'token');

        expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ body: 'new body' }));
        expect(body).toBe('body');
    });

    it('reads the strict issue description contract', async () => {
        mockGet.mockResolvedValue({ data: { body: null } });
        await expect(repository.getIssueDescription('owner', 'repo', 7, 'token')).resolves.toBe('');
    });

    it('preserves issue access failures instead of presenting them as an empty description', async () => {
        mockGet.mockRejectedValue(new Error('Not Found'));

        const error = await repository.getDescription('owner', 'repo', 7, 'token').catch(cause => cause);
        expect(error).toMatchObject({
            code: 'provider.unavailable', retryable: true,
            recovery: { id: 'issue-description-read-failed', variables: {
                operation: 'issues.get', reason: 'no-http-status', permission: 'issues-read',
            } },
        });
        const english = renderApplicationErrorText(error, resolveStaticApplicationErrorCatalog('en-US').message);
        const spanish = renderApplicationErrorText(error, resolveStaticApplicationErrorCatalog('es-ES').message);
        expect(english).toContain('Use the correlation ID to investigate before retrying.');
        expect(spanish).toContain('Usa el ID de correlación para investigar antes de reintentarlo.');
        for (const text of [english, spanish]) {
            expect(text).toContain('no-http-status');
            expect(text).not.toContain('Not Found');
        }
        expect(logError).not.toHaveBeenCalled();
    });

    it.each([
        [401, 'authorization.credential-invalid', false],
        [403, 'authorization.denied', false],
        [404, 'provider.not-found', false],
        [409, 'provider.conflict', true],
        [412, 'provider.conflict', true],
        [400, 'provider.contract-invalid', false],
        [422, 'provider.contract-invalid', false],
        [429, 'provider.rate-limited', true],
        [503, 'provider.unavailable', true],
    ])('maps description-read HTTP %s to %s without exposing provider text', async (status, code, retryable) => {
        mockGet.mockRejectedValue({ status, message: 'PRIVATE-PROVIDER-BODY' });
        const error = await repository.getDescription('owner', 'repo', 7, 'token').catch(error => error);
        expect(error).toMatchObject({ code, retryable, recovery: { id: 'issue-description-read-failed', variables: {
            operation: 'issues.get', reason: `http-${status}`, permission: 'issues-read',
        } } });
        expect(JSON.stringify(error)).not.toContain('PRIVATE-PROVIDER-BODY');
        expect(renderApplicationErrorText(error)).not.toContain('PRIVATE-PROVIDER-BODY');
        expect(logError).not.toHaveBeenCalled();
        expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('renders the failed operation, safe HTTP cause, permission and current-head recovery in both locales', async () => {
        mockGet.mockRejectedValue({ status: 503, message: 'PRIVATE-PROVIDER-BODY',
            response: { data: { body: 'PRIVATE-DESCRIPTION' } } });
        const error = await repository.getDescription('owner', 'repo', 7, 'token').catch(cause => cause);
        for (const locale of ['en-US', 'es-ES'] as const) {
            const text = renderApplicationErrorText(error, resolveStaticApplicationErrorCatalog(locale).message);
            expect(text).toContain('issues.get');
            expect(text).toContain('http-503');
            expect(text).toContain('issues-read');
            expect(text).toContain('/copilot recheck');
            expect(text).not.toMatch(/PRIVATE-PROVIDER-BODY|PRIVATE-DESCRIPTION/);
        }
    });

    it.each([
        ['ETIMEDOUT', 'transport-timeout'],
        ['ESOCKETTIMEDOUT', 'transport-timeout'],
        ['UND_ERR_CONNECT_TIMEOUT', 'transport-timeout'],
        ['ECONNRESET', 'transport-reset'],
        ['ENOTFOUND', 'transport-dns'],
        ['EAI_AGAIN', 'transport-dns'],
        ['ECONNREFUSED', 'transport-refused'],
        ['UNKNOWN_PRIVATE_CODE', 'no-http-status'],
    ])('reports only an allowlisted safe transport cause for %s', async (transportCode, reason) => {
        mockGet.mockRejectedValue({ code: transportCode, message: 'PRIVATE-PROVIDER-BODY' });
        const error = await repository.getDescription('owner', 'repo', 7, 'token').catch(cause => cause);
        expect(error).toMatchObject({ code: 'provider.unavailable', retryable: true,
            recovery: { id: 'issue-description-read-failed', variables: {
                operation: 'issues.get', reason, permission: 'issues-read',
            } } });
        expect(JSON.stringify(error)).not.toContain('PRIVATE');
    });

    it.each([99, 600, 999, 1.5, Number.NaN])('does not trust an out-of-range provider status %s', async status => {
        mockGet.mockRejectedValue({ status, message: 'PRIVATE-PROVIDER-BODY' });
        const error = await repository.getDescription('owner', 'repo', 7, 'token').catch(cause => cause);
        expect(error.recovery?.variables.reason).toBe('no-http-status');
        expect(JSON.stringify(error)).not.toContain('PRIVATE');
    });

    it('preserves rate-limit semantics for a 403 description read', async () => {
        mockGet.mockRejectedValue({ status: 403, response: { headers: { 'x-ratelimit-remaining': '0' } } });
        await expect(repository.getDescription('owner', 'repo', 7, 'token')).rejects.toMatchObject({
            code: 'provider.rate-limited', retryable: true,
        });
    });

    it('guides a 401 description read toward credential repair in both supported locales', async () => {
        mockGet.mockRejectedValue({ status: 401, message: 'PRIVATE-PROVIDER-BODY' });
        const error = await repository.getDescription('owner', 'repo', 7, 'token').catch(cause => cause);
        const english = renderApplicationErrorText(error, resolveStaticApplicationErrorCatalog('en-US').message);
        const spanish = renderApplicationErrorText(error, resolveStaticApplicationErrorCatalog('es-ES').message);

        expect(english).toContain('Action: Replace or configure the required credential and retry.');
        expect(spanish).toContain('Acción: Sustituye o configura la credencial necesaria y reinténtalo.');
        expect(english).not.toContain('PRIVATE-PROVIDER-BODY');
        expect(spanish).not.toContain('PRIVATE-PROVIDER-BODY');
    });

    it('publishes exactly the semantic body without a visible branding footer', async () => {
        mockCreateComment.mockResolvedValue(undefined);
        mockUpdateComment.mockResolvedValue(undefined);

        await repository.addComment('owner', 'repo', 7, 'comment', 'token');
        await repository.updateComment('owner', 'repo', 7, 12, 'updated', 'token');

        expect(mockCreateComment).toHaveBeenCalledWith(expect.objectContaining({ issue_number: 7, body: 'comment' }));
        expect(mockUpdateComment).toHaveBeenCalledWith(expect.objectContaining({ comment_id: 12, body: 'updated' }));
    });

    it.each(['', '   ', '\n<!-- copilot metadata -->\n'])('does not publish an empty comment body: %j', async (comment) => {
        await repository.addComment('owner', 'repo', 7, comment, 'token');
        await repository.updateComment('owner', 'repo', 7, 12, comment, 'token');

        expect(mockCreateComment).not.toHaveBeenCalled();
        expect(mockUpdateComment).not.toHaveBeenCalled();
    });

    it('removes an exact duplicate comment', async () => {
        mockDeleteComment.mockResolvedValue(undefined);

        await expect(repository.removeComment('owner', 'repo', 7, 12, 'token')).resolves.toBe('removed');

        expect(mockDeleteComment).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo', comment_id: 12 });
    });

    it('treats an already-absent duplicate as removed', async () => {
        mockDeleteComment.mockRejectedValue({ status: 404 });

        await expect(repository.removeComment('owner', 'repo', 7, 12, 'token')).resolves.toBe('removed');
    });

    it('requests compact fallback only when deletion is forbidden', async () => {
        mockDeleteComment.mockRejectedValue({ status: 403, message: 'Resource not accessible by integration' });

        await expect(repository.removeComment('owner', 'repo', 7, 12, 'token'))
            .resolves.toBe('compaction-required');
    });

    it('keeps the compact fallback for a generic forbidden deletion response', async () => {
        mockDeleteComment.mockRejectedValue({ status: 403, message: 'Forbidden' });

        await expect(repository.removeComment('owner', 'repo', 7, 12, 'token'))
            .resolves.toBe('compaction-required');
    });

    it('propagates transient duplicate-removal failures', async () => {
        mockDeleteComment.mockRejectedValue({ status: 503, message: 'unavailable' });

        await expect(repository.removeComment('owner', 'repo', 7, 12, 'token'))
            .rejects.toMatchObject({ status: 503 });
    });

    it('propagates rate-limit responses instead of disguising them as permission fallbacks', async () => {
        mockDeleteComment.mockRejectedValue({
            status: 403,
            message: 'Forbidden',
            response: { headers: { 'x-ratelimit-remaining': '0' } },
        });

        await expect(repository.removeComment('owner', 'repo', 7, 12, 'token'))
            .rejects.toMatchObject({ status: 403 });
    });

    it('aggregates paginated comments', async () => {
        mockIterator.mockReturnValue((async function* () {
            yield { data: [{ id: 1, body: 'first', user: { login: 'one' } }] };
            yield { data: [{ id: 2, body: null, user: null }] };
        })());

        await expect(repository.listIssueComments('owner', 'repo', 7, 'token')).resolves.toEqual([
            { id: 1, body: 'first', user: { login: 'one' } },
            { id: 2, body: null, user: null },
        ]);
    });
});
