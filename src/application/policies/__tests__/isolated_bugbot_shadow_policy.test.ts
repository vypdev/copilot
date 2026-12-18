import { admitIsolatedShadow, identifyIsolatedShadowStaleSides, projectIsolatedShadowOutcome, renderIsolatedShadowSummary,
    type IsolatedShadowAdmission } from '../isolated_bugbot_shadow_policy';
import type { BugbotPullRequestIdentity } from '../../../domain/bugbot/context';
import type { BugbotShadowVerificationReport } from '../../usecases/steps/commit/bugbot/observe_bugbot_shadow_verification';

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const workflow = 'c'.repeat(40);
const admission: IsolatedShadowAdmission = {
    owner: 'vypdev', repository: 'copilot', repositoryId: 7, repositoryPublic: true, canaryPullNumber: 42, defaultBranch: 'master',
    event: 'repository_dispatch', dispatchPayloadValid: true, ref: 'refs/heads/master',
    workflowRef: 'vypdev/copilot/.github/workflows/copilot_bugbot_isolated_shadow.yml@refs/heads/master',
    workflowSha: workflow, actorPermission: 'write', actorType: 'User', pullNumber: 42, headSha: head, baseSha: base, baseRef: 'develop',
};
const pull: BugbotPullRequestIdentity = {
    number: 42, state: 'open', draft: false, baseRepository: { owner: 'vypdev', name: 'copilot', id: 7 },
    headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', headRef: 'feature/canary', headSha: head,
    baseSha: base, baseRefSha: base, baseRef: 'develop',
};
const citation = { receipt: 'r', kind: 'git' as const, first: 1, last: 1, textSha256: 'd'.repeat(64) };
const candidate = { id: 'one', hypothesis: 'Synthetic claim', anchor: { path: 'example.ts', line: 1, end: 1 },
    repository: { owner: 'vypdev', name: 'copilot' }, pullRequest: 42, headSha: head, baseSha: base, allowBase: false };
const report = (...values: Array<'confirmed' | 'refuted' | 'inconclusive' | 'technical-failure' | 'unbound'>): BugbotShadowVerificationReport => ({
    resolvedModel: 'a', provider: 'codex',
    candidates: values.map((value, index) => ({ id: String(index), wallMs: 1, ordinaryPublication: 'individual' as const,
        candidate: value === 'unbound' ? undefined : candidate,
        ...(value === 'technical-failure' ? { status: 'technical-failure' as const, reason: 'verifier-unavailable' }
            : { status: 'verdict' as const, verdict: value === 'unbound' ? 'inconclusive' as const : value,
                reason: 'Synthetic', missing: value === 'inconclusive' ? 'evidence' : null,
                citations: value === 'unbound' ? [] : [citation], premises: [] }),
    })),
});

describe('isolated shadow admission and bounded outcome', () => {
    it('accepts a pinned open same-repository PR and authorized actor', () => {
        expect(admitIsolatedShadow(admission, pull)).toBe('accepted');
        expect(admitIsolatedShadow({ ...admission, actorPermission: 'maintain' }, pull)).toBe('accepted');
        expect(admitIsolatedShadow({ ...admission, actorPermission: 'admin' }, pull)).toBe('accepted');
    });
    it.each([
        ['wrong ref', { ref: 'refs/heads/develop' }],
        ['wrong workflow', { workflowRef: 'vypdev/copilot/.github/workflows/other.yml@refs/heads/master' }],
        ['read actor', { actorPermission: 'read' }],
        ['bot actor', { actorType: 'Bot' }],
        ['bad SHA', { headSha: 'oops' }],
        ['wrong event', { event: 'pull_request' }],
        ['branch-selectable dispatch', { event: 'workflow_dispatch' }],
        ['malformed dispatch payload', { dispatchPayloadValid: false }],
        ['private repository', { repositoryPublic: false }],
        ['wrong canary', { canaryPullNumber: 43 }],
    ])('rejects %s before model work', (_name, update) => {
        expect(admitIsolatedShadow({ ...admission, ...update }, pull)).toBe('rejected');
    });
    it.each([
        ['moved head', { headSha: base }, ['head']],
        ['moved base', { baseSha: head }, ['base']],
        ['moved base ref', { baseRefSha: head }, ['base-ref']],
        ['closed PR', { state: 'closed' as const }, ['target']],
        ['foreign fork', { headRepositoryOwner: 'other' }, ['target']],
        ['wrong repo', { baseRepository: { owner: 'vypdev', name: 'other', id: 8 } }, ['target']],
    ])('marks %s stale without copying live values', (_name, update, expected) => {
        const changed = { ...pull, ...update };
        expect(admitIsolatedShadow(admission, changed)).toBe('stale');
        expect(identifyIsolatedShadowStaleSides(admission, changed)).toEqual(expected);
    });
    it('reports every changed identity using only closed labels', () => {
        const changed = { ...pull, headSha: 'd'.repeat(40), baseRefSha: 'e'.repeat(40) };
        const sides = identifyIsolatedShadowStaleSides(admission, changed);
        expect(sides).toEqual(['head', 'base-ref']);
        const summary = renderIsolatedShadowSummary(admission, { ...projectIsolatedShadowOutcome(0, undefined, false),
            state: 'stale', phase: 'admission', staleSides: sides }, { provider: 'codex', model: 'A' },
        { provider: 'codex', model: 'B' }, 'https://github.com/vypdev/copilot/actions/runs/1');
        expect(summary).toContain('Stale identity: head, base-ref.');
        expect(summary).not.toContain(changed.headSha);
        expect(summary).not.toContain(changed.baseRefSha);
    });
    it('separates zero candidates, complete confirmation and refutation', () => {
        expect(projectIsolatedShadowOutcome(0, undefined, true)).toMatchObject({ state: 'no-candidates', bInvoked: false });
        expect(projectIsolatedShadowOutcome(1, report('confirmed'), true)).toMatchObject({ state: 'complete', confirmed: 1, bInvoked: true });
        expect(projectIsolatedShadowOutcome(1, report('refuted'), true)).toMatchObject({ state: 'complete', refuted: 1, confirmed: 0 });
    });
    it('never promotes uncertainty, missing source, partial context or overflow to complete', () => {
        expect(projectIsolatedShadowOutcome(1, report('inconclusive'), true).state).toBe('incomplete');
        expect(projectIsolatedShadowOutcome(1, report('unbound'), true)).toMatchObject({ state: 'incomplete', inconclusive: 0, bInvoked: false });
        expect(projectIsolatedShadowOutcome(1, report('confirmed'), false).state).toBe('incomplete');
        expect(projectIsolatedShadowOutcome(9, report(...Array(8).fill('confirmed')), true)).toMatchObject({ state: 'incomplete', overflow: 1 });
        const duplicate = report('confirmed', 'refuted');
        expect(projectIsolatedShadowOutcome(2, { ...duplicate, candidates: [
            duplicate.candidates[0], { ...duplicate.candidates[1], id: duplicate.candidates[0].id },
        ] }, true).state).toBe('incomplete');
        const unboundVerdict = report('refuted');
        expect(projectIsolatedShadowOutcome(1, { ...unboundVerdict, candidates: [
            { ...unboundVerdict.candidates[0], candidate: undefined },
        ] }, true)).toMatchObject({ state: 'incomplete', refuted: 0, inconclusive: 0, bInvoked: false,
            observations: [{ number: 1, verdict: 'unbound', citations: 0 }] });
    });
    it('does not count missing evidence as a B inconclusive verdict in the summary', () => {
        const outcome = projectIsolatedShadowOutcome(2, report('inconclusive', 'unbound'), true);
        expect(outcome).toMatchObject({ state: 'incomplete', inconclusive: 1, verified: 2 });
        const summary = renderIsolatedShadowSummary(admission, outcome,
            { provider: 'codex', model: 'A' }, { provider: 'codex', model: 'B' },
            'https://github.com/vypdev/copilot/actions/runs/1');
        expect(summary).toContain('inconclusive: 1;');
        expect(summary).toContain('Candidate 2: unbound; citations: 0.');
    });
    it('distinguishes technical failure and cancellation', () => {
        expect(projectIsolatedShadowOutcome(1, report('technical-failure'), true).state).toBe('technical-failure');
        expect(projectIsolatedShadowOutcome(1, report('confirmed'), true, true).state).toBe('canceled');
        const interrupted = { ...projectIsolatedShadowOutcome(1, undefined, false, true), bInvoked: 'unknown' as const };
        const summary = renderIsolatedShadowSummary(admission, interrupted, { provider: 'codex', model: 'A' },
            { provider: 'codex', model: 'B' }, 'https://github.com/vypdev/copilot/actions/runs/1');
        expect(summary).toContain('B invoked: unknown');
    });
    it('records a B invocation only when a provider turn reached its invocation boundary', () => {
        const technical = report('technical-failure');
        const first = technical.candidates[0];
        const investigation = { operation: 'fixture', providerInvoked: false, turnDurationsMs: [1], closureRepairs: 0,
            contextRestarts: 0, turns: [{ failure: 'provider-runtime-unavailable' }], evidence: [] };
        expect(projectIsolatedShadowOutcome(1, { ...technical, candidates: [{ ...first, investigation }] }, true))
            .toMatchObject({ state: 'technical-failure', bInvoked: false });
        expect(projectIsolatedShadowOutcome(1, { ...technical, candidates: [{ ...first,
            investigation: { ...investigation, providerInvoked: true } }] }, true))
            .toMatchObject({ state: 'technical-failure', bInvoked: true });
    });
    it('renders only escaped bounded identities and counts', () => {
        const summary = renderIsolatedShadowSummary(admission, projectIsolatedShadowOutcome(1, report('refuted'), true),
            { provider: 'codex', model: 'A<script>' }, { provider: 'codex', model: 'B' }, 'https://github.com/vypdev/copilot/actions/runs/1');
        expect(summary).toContain('refuted: 1');
        expect(summary).toContain('Candidate 1: refuted; citations: 1.');
        expect(summary).toContain('Mode: shadow; publication: dry-run; telemetry: off');
        expect(summary).not.toContain('<script>');
        expect(summary).not.toContain('Synthetic claim');
        expect(summary).not.toContain('example.ts');
        expect(summary).not.toContain('Synthetic');
    });
    it('bounds per-candidate evidence labels without copying candidate identities or model prose', () => {
        const outcome = projectIsolatedShadowOutcome(9, report(...Array(9).fill('confirmed')), true);
        expect(outcome.observations).toHaveLength(8);
        expect(outcome.observations[0]).toEqual({ number: 1, verdict: 'confirmed', citations: 1 });
        const summary = renderIsolatedShadowSummary(admission, outcome,
            { provider: 'codex', model: 'A' }, { provider: 'codex', model: 'B' },
            'https://github.com/vypdev/copilot/actions/runs/1');
        expect(summary).toContain('Candidate 8: confirmed; citations: 1.');
        expect(summary).not.toContain('Candidate 9:');
        expect(summary).not.toContain('Synthetic claim');
    });
});
