import { isIssueDescriptionReadDiagnostic } from '../issue_description_read_diagnostic';

const facts = { operation: 'issues.get', reason: 'http-503', permission: 'issues-read' };

it.each([null, 'PRIVATE', [], { ...facts, reason: 503 },
    { ...facts, operation: 'issues.update' }, { ...facts, permission: 'contents-write' },
    { ...facts, reason: 'http-999' }, { ...facts, reason: 'http-503;PRIVATE' },
    { ...facts, reason: 'http-503\n' }, { ...facts, reason: 'http-503\r\n' }])(
    'rejects a non-diagnostic or untrusted description-read fact %#', value => {
        expect(isIssueDescriptionReadDiagnostic(value)).toBe(false);
    });

it.each(['http-100', 'http-503', 'http-599', 'transport-timeout', 'transport-reset',
    'transport-dns', 'transport-refused', 'no-http-status'])('accepts a closed cause %s', reason => {
    expect(isIssueDescriptionReadDiagnostic({ ...facts, reason })).toBe(true);
});
