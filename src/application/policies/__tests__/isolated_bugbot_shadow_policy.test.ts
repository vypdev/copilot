import { admitIsolatedShadow, projectIsolatedShadowOutcome, renderIsolatedShadowSummary,
    type IsolatedShadowAdmission } from '../isolated_bugbot_shadow_policy';
import type { BugbotPullRequestIdentity } from '../../../domain/bugbot/context';
import type { BugbotShadowVerificationReport } from '../../usecases/steps/commit/bugbot/observe_bugbot_shadow_verification';

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const workflow = 'c'.repeat(40);
const admission: IsolatedShadowAdmission = {
    owner: 'vypdev', repository: 'copilot', repositoryId: 7, repositoryPublic: true, canaryPullNumber: 42, defaultBranch: 'master',
    event: 'workflow_dispatch', ref: 'refs/heads/master',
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
        ['private repository', { repositoryPublic: false }],
        ['wrong canary', { canaryPullNumber: 43 }],
    ])('rejects %s before model work', (_name, update) => {
        expect(admitIsolatedShadow({ ...admission, ...update }, pull)).toBe('rejected');
    });
    it.each([
        ['moved head', { headSha: base }],
        ['moved base', { baseSha: head }],
        ['closed PR', { state: 'closed' as const }],
        ['foreign fork', { headRepositoryOwner: 'other' }],
        ['wrong repo', { baseRepository: { owner: 'vypdev', name: 'other', id: 8 } }],
    ])('marks %s stale', (_name, update) => {
        expect(admitIsolatedShadow(admission, { ...pull, ...update })).toBe('stale');
    });
    it('separates zero candidates, complete confirmation and refutation', () => {
        expect(projectIsolatedShadowOutcome(0, undefined, true)).toMatchObject({ state: 'no-candidates', bInvoked: false });
        expect(projectIsolatedShadowOutcome(1, report('confirmed'), true)).toMatchObject({ state: 'complete', confirmed: 1, bInvoked: true });
        expect(projectIsolatedShadowOutcome(1, report('refuted'), true)).toMatchObject({ state: 'complete', refuted: 1, confirmed: 0 });
    });
    it('never promotes uncertainty, missing source, partial context or overflow to complete', () => {
        expect(projectIsolatedShadowOutcome(1, report('inconclusive'), true).state).toBe('incomplete');
        expect(projectIsolatedShadowOutcome(1, report('unbound'), true)).toMatchObject({ state: 'incomplete', bInvoked: false });
        expect(projectIsolatedShadowOutcome(1, report('confirmed'), false).state).toBe('incomplete');
        expect(projectIsolatedShadowOutcome(9, report(...Array(8).fill('confirmed')), true)).toMatchObject({ state: 'incomplete', overflow: 1 });
    });
    it('distinguishes technical failure and cancellation', () => {
        expect(projectIsolatedShadowOutcome(1, report('technical-failure'), true).state).toBe('technical-failure');
        expect(projectIsolatedShadowOutcome(1, report('confirmed'), true, true).state).toBe('canceled');
    });
    it('renders only escaped bounded identities and counts', () => {
        const summary = renderIsolatedShadowSummary(admission, projectIsolatedShadowOutcome(1, report('refuted'), true),
            { provider: 'codex', model: 'A<script>' }, { provider: 'codex', model: 'B' }, 'https://github.com/vypdev/copilot/actions/runs/1');
        expect(summary).toContain('refuted: 1');
        expect(summary).toContain('Mode: shadow; publication: dry-run; telemetry: off');
        expect(summary).not.toContain('<script>');
        expect(summary).not.toContain('Synthetic claim');
        expect(summary).not.toContain('example.ts');
    });
});
