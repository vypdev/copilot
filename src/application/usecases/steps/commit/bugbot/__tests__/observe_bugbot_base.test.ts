import { observeBugbotShadowVerification } from '../observe_bugbot_shadow_verification';
import { prepareBugbotFindings } from '../prepare_bugbot_findings';
import { BugbotCandidateTrace } from '../bugbot_candidate_trace';
import type { BugbotReviewOperationContext } from '../bugbot_review_operation_context';
import type { BugbotContext } from '../types';
import { DEFAULT_BUGBOT_REVIEW_CONFIGURATION } from '../../../../../../domain/bugbot/review_configuration';

it.each(['live-target', 'left-merge-base', 'legacy-comparison'])('pins base evidence by its purpose: %s', async mode => {
    const comparison = 'a'.repeat(40), live = 'b'.repeat(40), head = 'c'.repeat(40), merge = 'd'.repeat(40);
    const side = mode === 'left-merge-base' ? 'LEFT' : 'RIGHT';
    const finding = { id: 'base-case', title: 'A regression loses the previous value', description: 'A reachable route.',
        file: 'src/value.ts', line: 14 };
    const prepared = prepareBugbotFindings({ findings: [finding] }, [], 'low', 10)!;
    const operation = { analysis: { agentConfiguration: { provider: 'codex', model: 'fixture' },
        reviewConfiguration: { ...DEFAULT_BUGBOT_REVIEW_CONFIGURATION, publicationMode: 'dry-run' } },
        repository: { owner: 'fixture', name: 'repo' }, trigger: { kind: 'pull_request' },
    } as unknown as BugbotReviewOperationContext;
    const context = { canonicalPullRequest: { number: 1, headSha: head, baseSha: comparison,
        ...(mode === 'legacy-comparison' ? {} : { baseRefSha: live }), baseRepository: operation.repository },
        prContext: { prHeadSha: head, pathToDiffLocations: { [finding.file]: [{ line: 14, side }] } },
        unresolvedFindingsWithBody: [],
        ...(mode === 'left-merge-base' ? { reviewFramedSource: { identity: { baseSha: live, mergeBaseSha: merge } } } : {}),
    } as unknown as BugbotContext;
    const verify = jest.fn().mockResolvedValue({ status: 'technical-failure', reason: 'fixture' });
    await observeBugbotShadowVerification(operation, context, prepared, { verify }, new BugbotCandidateTrace(), 0);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0][0].candidate).toMatchObject({ headSha: head, allowBase: true,
        baseSha: mode === 'left-merge-base' ? merge : mode === 'live-target' ? live : comparison,
        anchor: { path: finding.file, line: 14, side } });
});

const head = 'c'.repeat(40);
const base = 'a'.repeat(40);
const file = 'src/value.ts';
const finding = { id: 'replacement', title: 'The current value regresses', description: 'A reachable route.', file, line: 14 };

function shadowFixture(locations: Array<{ line: number; side: 'LEFT' | 'RIGHT' }>, options: {
    staleHead?: boolean; historical?: boolean;
} = {}) {
    const operation = { analysis: { agentConfiguration: { provider: 'codex', model: 'fixture' },
        reviewConfiguration: { ...DEFAULT_BUGBOT_REVIEW_CONFIGURATION, publicationMode: 'dry-run' } },
        repository: { owner: 'fixture', name: 'repo' }, trigger: { kind: 'pull_request' },
    } as unknown as BugbotReviewOperationContext;
    const context = { canonicalPullRequest: { number: 1, headSha: head, baseSha: base, baseRepository: operation.repository },
        prContext: { prHeadSha: options.staleHead ? 'd'.repeat(40) : head,
            pathToDiffLocations: { [file]: locations } },
        unresolvedFindingsWithBody: options.historical
            ? [{ id: 'prior', fullBody: '## Prior finding', anchor: { path: file, line: 14 } }] : [],
    } as unknown as BugbotContext;
    const prepared = prepareBugbotFindings(options.historical
        ? { findings: [], resolved_findings: [{ id: 'prior', resolution: 'fixed' }] }
        : { findings: [finding] }, [], 'low', 10)!;
    const verify = jest.fn().mockResolvedValue({ status: 'verdict', verdict: 'inconclusive',
        reason: 'fixture', missing: 'fixture', citations: [], premises: [] });
    const run = () => observeBugbotShadowVerification(operation, context, prepared, { verify }, new BugbotCandidateTrace(), 0);
    return { verify, run };
}

it.each([
    { locations: [{ line: 14, side: 'LEFT' }, { line: 14, side: 'RIGHT' }] },
    { locations: [{ line: 14, side: 'RIGHT' }, { line: 14, side: 'LEFT' }] },
] as Array<{ locations: Array<{ line: number; side: 'LEFT' | 'RIGHT' }> }>)(
    'pins an ordinary replacement on the current head regardless of diff location order: %j', async ({ locations }) => {
        const { run, verify } = shadowFixture(locations);
        await run();
        expect(verify).toHaveBeenCalledTimes(1);
        const candidate = verify.mock.calls[0][0].candidate;
        expect(candidate).toMatchObject({ headSha: head,
            anchor: { path: file, line: 14, end: 14, side: 'RIGHT' } });
        expect(Object.isFrozen(candidate)).toBe(true);
        expect(Object.isFrozen(candidate.anchor)).toBe(true);
    },
);

it('retains the exact LEFT anchor for a deleted-only ordinary finding', async () => {
    const { run, verify } = shadowFixture([{ line: 14, side: 'LEFT' }]);
    await run();
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0][0].candidate).toMatchObject({ allowBase: true,
        anchor: { path: file, line: 14, side: 'LEFT' } });
});

it.each([
    { locations: [{ line: 15, side: 'RIGHT' as const }], staleHead: false },
    { locations: [{ line: 14, side: 'RIGHT' as const }], staleHead: true },
])('leaves an ungrounded or stale current-head finding inconclusive: %j', async ({ locations, staleHead }) => {
    const { run, verify } = shadowFixture(locations, { staleHead });
    const report = await run();
    expect(verify).not.toHaveBeenCalled();
    expect(report.candidates).toMatchObject([{ status: 'verdict', verdict: 'inconclusive' }]);
    expect(report.candidates[0].candidate).toBeUndefined();
});

it('keeps a historical same-line resolution inconclusive instead of applying current-head RIGHT preference', async () => {
    const { run, verify } = shadowFixture([{ line: 14, side: 'LEFT' }, { line: 14, side: 'RIGHT' }],
        { historical: true });
    const report = await run();
    expect(verify).not.toHaveBeenCalled();
    expect(report.candidates).toMatchObject([{ status: 'verdict', verdict: 'inconclusive',
        ordinaryPublication: 'resolution' }]);
});

it('retains historical LEFT-only base comparison', async () => {
    const { run, verify } = shadowFixture([{ line: 14, side: 'LEFT' }], { historical: true });
    await run();
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0][0].candidate).toMatchObject({ allowBase: true,
        anchor: { path: file, line: 14, side: 'LEFT' } });
});
