import { encodeBugbotDeferredStatusCardHandoff, readBugbotDeferredStatusCardHandoff,
    type BugbotDeferredStatusCardHandoff } from '../bugbot_deferred_status_card_handoff_policy';

const source = (): BugbotDeferredStatusCardHandoff => ({
    version: 1, repositoryId: 7, pullNumber: 9, sourceRunId: 11, sourceAttempt: 1,
    writerRunId: 12, writerTitle: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
    baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: 'd'.repeat(40),
    policyDigest: 'default',
    evidence: { name: 'Copilot / Review', headSha: 'd'.repeat(40), conclusion: 'success',
        title: 'Review complete', summary: 'Current review.' },
});
type MutableHandoff = Record<string, unknown> & { evidence: Record<string, unknown> };

describe('deferred status card handoff policy', () => {
    it('round trips a bounded public Check projection', () => {
        const value = source();
        const encoded = encodeBugbotDeferredStatusCardHandoff(value);
        expect(encoded).toBeDefined();
        expect(readBugbotDeferredStatusCardHandoff(encoded)).toEqual(value);
    });

    it.each([
        ['missing repository identity', (value: MutableHandoff) => { delete value.repositoryId; }],
        ['foreign writer title', (value: MutableHandoff) => { value.writerTitle = `Bugbot status · PR 10 · ${'a'.repeat(64)}`; }],
        ['foreign Check head', (value: MutableHandoff) => { value.evidence.headSha = 'e'.repeat(40); }],
        ['foreign Check name', (value: MutableHandoff) => { value.evidence.name = 'Copilot / Plan'; }],
        ['invalid policy digest', (value: MutableHandoff) => { value.policyDigest = 'foreign'; }],
        ['extra private payload', (value: MutableHandoff) => { value.privateModelResponse = 'not allowed'; }],
        ['foreign receipt attempt', (value: MutableHandoff) => { value.evidence.verification = { runId: 13, attempt: 1, receipt: 'receipt' }; }],
        ['oversized Check summary', (value: MutableHandoff) => { value.evidence.summary = 'x'.repeat(25_001); }],
    ] as const)('rejects %s', (_name, mutate) => {
        const value = source() as unknown as MutableHandoff;
        mutate(value);
        expect(encodeBugbotDeferredStatusCardHandoff(value as unknown as BugbotDeferredStatusCardHandoff)).toBeUndefined();
    });

    it('rejects malformed, noncanonical and oversized encodings', () => {
        const encoded = encodeBugbotDeferredStatusCardHandoff(source())!;
        expect(readBugbotDeferredStatusCardHandoff('')).toBeUndefined();
        expect(readBugbotDeferredStatusCardHandoff(encoded + '=')).toBeUndefined();
        expect(readBugbotDeferredStatusCardHandoff('A')).toBeUndefined();
        expect(readBugbotDeferredStatusCardHandoff(Buffer.from('not-json').toString('base64url'))).toBeUndefined();
        expect(readBugbotDeferredStatusCardHandoff(Buffer.from('{}').toString('base64url'))).toBeUndefined();
        expect(readBugbotDeferredStatusCardHandoff('x'.repeat(48_001))).toBeUndefined();
    });
});
