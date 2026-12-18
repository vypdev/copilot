import { IsolatedShadowPilotPhaseError, runIsolatedShadowPilot } from '../run_isolated_shadow_pilot_use_case';
import { PullRequestReviewOperationError } from '../../../../../ports/pull_request_review_errors';
import { loadBugbotContext } from '../load_bugbot_context_use_case';
import { analyzeBugbotRevision } from '../analyze_bugbot_revision_use_case';
import { observeBugbotShadowVerification } from '../observe_bugbot_shadow_verification';
import { hasNewerBugbotRevision } from '../bugbot_review_freshness';
import { BugbotReviewCompletenessError } from '../../../../../../domain/bugbot/framed_review';
import type { IsolatedShadowAdmission } from '../../../../../policies/isolated_bugbot_shadow_policy';

jest.mock('../load_bugbot_context_use_case', () => ({
    ...jest.requireActual('../load_bugbot_context_use_case'), loadBugbotContext: jest.fn(),
}));
jest.mock('../analyze_bugbot_revision_use_case', () => ({ analyzeBugbotRevision: jest.fn() }));
jest.mock('../observe_bugbot_shadow_verification', () => ({ observeBugbotShadowVerification: jest.fn() }));
jest.mock('../bugbot_review_freshness', () => ({ hasNewerBugbotRevision: jest.fn() }));

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const admission: IsolatedShadowAdmission = {
    owner: 'vypdev', repository: 'copilot', repositoryId: 7, repositoryPublic: true, canaryPullNumber: 42, defaultBranch: 'master',
    event: 'repository_dispatch', dispatchPayloadValid: true, ref: 'refs/heads/master',
    workflowRef: 'vypdev/copilot/.github/workflows/copilot_bugbot_isolated_shadow.yml@refs/heads/master',
    workflowSha: 'c'.repeat(40), actorPermission: 'write', actorType: 'User', pullNumber: 42, headSha: head, baseSha: base, baseRef: 'develop',
};
const pull = { number: 42, state: 'open', draft: false, baseRepository: { owner: 'vypdev', name: 'copilot', id: 7 },
    headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', headRef: 'feature/canary', headSha: head,
    baseSha: base, baseRefSha: base, baseRef: 'develop' };
const finding = (index: number) => ({ id: `test-${index}`, title: `Synthetic ${index}`, description: 'Synthetic',
    file: 'example.ts', line: index + 1, severity: 'low' });
const detector = { provider: 'codex', modelProvider: 'openai', model: 'model-a', effort: 'medium' };
const verifier = { provider: 'codex', modelProvider: 'openai', model: 'model-b', effort: 'high' };
const context = { canonicalPullRequest: pull, coverage: { status: 'complete' }, prContext: { prHeadSha: head } };
const ports = () => ({
    context: { getSourceBoundPullRequest: jest.fn().mockResolvedValue(pull), getPullRequest: jest.fn().mockResolvedValue(pull) },
    source: {}, detector: {}, verifier: {},
});

beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(loadBugbotContext).mockResolvedValue(context as never);
    jest.mocked(hasNewerBugbotRevision).mockResolvedValue(false);
    jest.mocked(observeBugbotShadowVerification).mockResolvedValue({ resolvedModel: 'model-a', provider: 'codex',
        candidates: [{ id: 'one', ordinaryPublication: 'individual', wallMs: 1,
            candidate: { id: 'one' }, status: 'verdict', verdict: 'refuted', reason: 'Synthetic', missing: null,
            citations: [{ receipt: 'r' }], premises: [] }] } as never);
});

describe('isolated shadow pilot orchestration', () => {
    it('never invokes A or B when the requested head is stale', async () => {
        const bindings = ports();
        bindings.context.getSourceBoundPullRequest.mockResolvedValueOnce({ ...pull, headSha: base });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, bindings as never);
        expect(result).toMatchObject({ state: 'stale', staleSides: ['head'] });
        expect(analyzeBugbotRevision).not.toHaveBeenCalled();
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('reports zero attributable A findings without calling B', async () => {
        jest.mocked(analyzeBugbotRevision).mockResolvedValue({ activeFindings: [], toPublish: [], overflowCount: 0,
            resolvedFindingIds: new Set() } as never);
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'no-candidates', bInvoked: false });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('limits B to eight A candidates and marks the ninth as incomplete', async () => {
        const findings = Array.from({ length: 9 }, (_, index) => finding(index));
        jest.mocked(analyzeBugbotRevision).mockResolvedValue({ activeFindings: findings, toPublish: findings,
            overflowCount: 1, resolvedFindingIds: new Set(['historical']) } as never);
        jest.mocked(observeBugbotShadowVerification).mockImplementation(async (_operation, _context, prepared) => ({
            resolvedModel: 'model-a', provider: 'codex', candidates: prepared.activeFindings!.map(item => ({
                id: item.id, ordinaryPublication: 'individual' as const, wallMs: 1,
                candidate: { id: item.id }, status: 'verdict' as const, verdict: 'refuted' as const,
                reason: 'Synthetic', missing: null, citations: [{ receipt: 'r' }], premises: [],
            })),
        }) as never);
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'incomplete', candidates: 9, verified: 8, overflow: 1 });
        const prepared = jest.mocked(observeBugbotShadowVerification).mock.calls[0][2];
        expect(prepared.activeFindings).toHaveLength(8);
        expect(prepared.resolvedFindingIds.size).toBe(0);
    });
    it('returns canceled before any provider or source read', async () => {
        const bindings = ports();
        const controller = new AbortController(); controller.abort();
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never,
            bindings as never, controller.signal);
        expect(result.state).toBe('canceled');
        expect(bindings.context.getSourceBoundPullRequest).not.toHaveBeenCalled();
    });
    it('reports cancellation during a source read instead of a technical phase error', async () => {
        const bindings = ports();
        const controller = new AbortController();
        bindings.context.getSourceBoundPullRequest.mockImplementationOnce(async () => {
            controller.abort();
            throw new Error('Synthetic abort');
        });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never,
            bindings as never, controller.signal);
        expect(result).toMatchObject({ state: 'canceled', candidates: 0 });
        expect(analyzeBugbotRevision).not.toHaveBeenCalled();
    });
    it('preserves the candidate count when B aborts during verification', async () => {
        const controller = new AbortController();
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(observeBugbotShadowVerification).mockImplementationOnce(async () => {
            controller.abort();
            throw new Error('Synthetic abort');
        });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never, controller.signal);
        expect(result).toMatchObject({ state: 'canceled', candidates: 1, bInvoked: 'unknown' });
    });
    it('preserves known A candidates when cancellation arrives during the post-detection freshness read', async () => {
        const controller = new AbortController();
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false)
            .mockImplementationOnce(async () => { controller.abort(); return false; });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never, controller.signal);
        expect(result).toMatchObject({ state: 'canceled', candidates: 1, bInvoked: false });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('does not complete when cancellation arrives during the final freshness read', async () => {
        const controller = new AbortController();
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false).mockResolvedValueOnce(false)
            .mockImplementationOnce(async () => { controller.abort(); return false; });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never, controller.signal);
        expect(result).toMatchObject({ state: 'canceled', candidates: 1 });
    });
    it('retains completed B evidence when the final freshness read fails during cancellation', async () => {
        const controller = new AbortController();
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false).mockResolvedValueOnce(false)
            .mockImplementationOnce(async () => { controller.abort(); throw new Error('Synthetic final read failure'); });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never, controller.signal);
        expect(result).toMatchObject({ state: 'canceled', candidates: 1, verified: 1, refuted: 1, bInvoked: true });
    });
    it('rejects an unauthorized actor before detector use', async () => {
        await expect(runIsolatedShadowPilot({ ...admission, actorPermission: 'read' }, detector as never,
            verifier as never, ports() as never)).rejects.toMatchObject({ code: 'validation.invalid-input' });
        expect(analyzeBugbotRevision).not.toHaveBeenCalled();
    });
    it('names a source-bound read failure at admission', async () => {
        const bindings = ports();
        bindings.context.getSourceBoundPullRequest.mockRejectedValueOnce(new PullRequestReviewOperationError('get-source-bound-pr'));
        await expect(runIsolatedShadowPilot(admission, detector as never, verifier as never,
            bindings as never)).rejects.toMatchObject({ phase: 'admission', reason: 'provider-get-source-bound-pr' });
        expect(analyzeBugbotRevision).not.toHaveBeenCalled();
    });
    it('names a context loading failure without pretending A ran', async () => {
        jest.mocked(loadBugbotContext).mockRejectedValueOnce(new Error('Synthetic context failure'));
        await expect(runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never)).rejects.toBeInstanceOf(IsolatedShadowPilotPhaseError);
        expect(analyzeBugbotRevision).not.toHaveBeenCalled();
    });
    it('marks source movement after context and before A as stale', async () => {
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(true);
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'stale', phase: 'context', staleSides: ['source'] });
        expect(analyzeBugbotRevision).not.toHaveBeenCalled();
    });
    it('names invalid A output instead of treating it as no candidates', async () => {
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce(undefined);
        await expect(runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never)).rejects.toMatchObject({ code: 'agent.failed' });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('completes an attributable B refutation with no overflow', async () => {
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'complete', refuted: 1, bInvoked: true });
    });
    it('names a B adapter failure without a clean result', async () => {
        const progress = jest.fn();
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(observeBugbotShadowVerification).mockRejectedValueOnce(new Error('Synthetic verifier failure'));
        await expect(runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never, undefined, progress)).rejects.toMatchObject({ phase: 'verification', reason: 'unavailable' });
        expect(progress).toHaveBeenLastCalledWith({ candidates: 1, verified: 0, bInvoked: 'unknown' });
    });
    it('retains completed B progress when the final freshness read fails', async () => {
        const progress = jest.fn();
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false).mockResolvedValueOnce(false)
            .mockRejectedValueOnce(new Error('Synthetic final freshness failure'));
        await expect(runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never, undefined, progress)).rejects.toThrow('Synthetic final freshness failure');
        expect(progress).toHaveBeenLastCalledWith({ candidates: 1, verified: 1, bInvoked: true });
    });
    it('marks movement after A as stale before B', async () => {
        jest.mocked(analyzeBugbotRevision).mockResolvedValueOnce({ activeFindings: [finding(0)],
            toPublish: [finding(0)], overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'stale', phase: 'detection', staleSides: ['source'], candidates: 1 });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('reports framed A identity failure as stale when the live head moved during analysis', async () => {
        const bindings = ports();
        bindings.context.getSourceBoundPullRequest.mockResolvedValueOnce(pull).mockResolvedValueOnce({ ...pull, headSha: base });
        jest.mocked(analyzeBugbotRevision).mockRejectedValueOnce(new BugbotReviewCompletenessError('identity'));
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, bindings as never);
        expect(result).toMatchObject({ state: 'stale', phase: 'detection', staleSides: ['head'], candidates: 0 });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('retains the framed freshness observation when a second source read has the same PR identity', async () => {
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        jest.mocked(analyzeBugbotRevision).mockImplementationOnce(async (_operation, _context, dependencies) => {
            expect(await dependencies.isSourceCurrent?.()).toBe(false);
            throw new BugbotReviewCompletenessError('identity');
        });
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'stale', phase: 'detection', staleSides: ['source'], candidates: 0 });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('keeps a framed A identity failure technical when the live source has not moved', async () => {
        jest.mocked(analyzeBugbotRevision).mockRejectedValueOnce(new BugbotReviewCompletenessError('identity'));
        await expect(runIsolatedShadowPilot(admission, detector as never, verifier as never,
            ports() as never)).rejects.toMatchObject({ phase: 'detection', reason: 'evidence-identity' });
        expect(observeBugbotShadowVerification).not.toHaveBeenCalled();
    });
    it('does not turn a moved source after B into a complete verdict', async () => {
        jest.mocked(analyzeBugbotRevision).mockResolvedValue({ activeFindings: [finding(0)], toPublish: [finding(0)],
            overflowCount: 0, resolvedFindingIds: new Set() } as never);
        jest.mocked(hasNewerBugbotRevision).mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const result = await runIsolatedShadowPilot(admission, detector as never, verifier as never, ports() as never);
        expect(result).toMatchObject({ state: 'stale', phase: 'verification', staleSides: ['source'] });
    });
});
