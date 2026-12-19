import { readBugbotProgressCheckObservation } from '../../../application/policies/bugbot_progress_check_observation_policy';
import { githubBugbotReviewProgress } from '../github_bugbot_review_progress_adapter';
import type { BugbotReviewProgressObservation } from '../../../application/ports/bugbot_review_progress_ports';
import { configureApplicationLogger, resetApplicationLogger } from '../../../application/ports/logging_ports';

const headSha = 'a'.repeat(40);
const baseSha = 'b'.repeat(40);
const runUrl = 'https://github.com/vypdev/copilot/actions/runs/14/attempts/2';
const observation: BugbotReviewProgressObservation = {
    stage: 'analyzing', headSha, baseSha, pullNumber: 951, elapsedMs: 8_000, observedAt: '2026-11-13T00:00:00.000Z', sequence: 1,
    partitions: { completed: 3, total: 105 }, frames: { ordinal: 1, total: 2 },
};
function fixture() {
    const publish = jest.fn().mockResolvedValue(undefined);
    const current = jest.fn().mockResolvedValue({ headSha, baseSha, baseRefSha: baseSha, state: 'open' });
    const check = jest.fn().mockResolvedValue(undefined);
    const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
        pullNumber: 951, expectedHead: headSha, expectedBase: baseSha, policy: 'c'.repeat(64) }, { publish }, current, check);
    return { port, publish, current, check };
}

it('binds initial preparation to the trusted live base before comparison pinning', async () => {
    const { port, current, check } = fixture();
    current.mockResolvedValue({ headSha, baseSha, baseRefSha: 'd'.repeat(40), state: 'open' });
    const preparing = { ...observation, stage: 'preparing' as const, partitions: undefined, frames: undefined };
    await port.observe(preparing, false, 'en');
    expect(check).toHaveBeenCalledTimes(1);
    const { summary, externalId } = check.mock.calls[0][0];
    expect(readBugbotProgressCheckObservation(summary, externalId)).toEqual({ ...preparing, baseRefSha: 'd'.repeat(40) });
});

it('binds a reopened PR to the authenticated current base when its event base is old', async () => {
    const publish = jest.fn().mockResolvedValue(undefined);
    const current = jest.fn().mockResolvedValue({ headSha, baseSha, baseRefSha: baseSha, state: 'open' });
    const check = jest.fn().mockResolvedValue(undefined);
    const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
        pullNumber: 951, expectedHead: headSha, allowSelectedBase: true }, { publish }, current, check);
    await port.observe({ ...observation, stage: 'preparing' }, false, 'en');
    expect(check).toHaveBeenCalledTimes(1);
    await port.observe({ ...observation, sequence: 2, baseSha: 'd'.repeat(40) }, false, 'en');
    expect(check).toHaveBeenCalledTimes(1);
});

it('explains a suppressed live Check when an event base no longer matches', async () => {
    const logInfo = jest.fn();
    configureApplicationLogger({ logInfo, logWarn: jest.fn(), logWarning: jest.fn(), logError: jest.fn(),
        logDebugInfo: jest.fn(), logDebugWarning: jest.fn(), logDebugError: jest.fn(), setGlobalLoggerDebug: jest.fn() });
    try {
        const publish = jest.fn().mockResolvedValue(undefined);
        const current = jest.fn().mockResolvedValue({ headSha, baseSha, baseRefSha: baseSha, state: 'open' });
        const check = jest.fn();
        const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
            pullNumber: 951, expectedHead: headSha, expectedBase: 'd'.repeat(40) }, { publish }, current, check);
        await port.observe({ ...observation, stage: 'preparing' }, false, 'en');
        expect(check).not.toHaveBeenCalled();
        expect(logInfo.mock.calls[0]?.[0]).toContain('PR base differs from the event');
    } finally { resetApplicationLogger(); }
});

it.each([
    { name: 'another PR', context: {}, progress: { pullNumber: 952 }, reason: 'PR number differs from the event' },
    { name: 'missing event head', context: { expectedHead: undefined }, progress: {}, reason: 'event head is missing' },
    { name: 'missing event base', context: { expectedBase: undefined }, progress: {}, reason: 'event base is missing' },
    { name: 'invalid comparison base', context: { expectedBase: undefined, allowSelectedBase: true },
        progress: { baseSha: undefined }, reason: 'PR base is invalid' },
    { name: 'completion without a live Check', context: {}, progress: { stage: 'finished' as const, outcome: 'completed' as const },
        reason: 'no live Check was established before completion' },
])('does not create a Review Check for $name', async ({ context, progress, reason }) => {
    const logInfo = jest.fn();
    configureApplicationLogger({ logInfo, logWarn: jest.fn(), logWarning: jest.fn(), logError: jest.fn(),
        logDebugInfo: jest.fn(), logDebugWarning: jest.fn(), logDebugError: jest.fn(), setGlobalLoggerDebug: jest.fn() });
    try {
        const publish = jest.fn().mockResolvedValue(undefined);
        const current = jest.fn();
        const check = jest.fn();
        const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
            pullNumber: 951, expectedHead: headSha, expectedBase: baseSha, ...context }, { publish }, current, check);
        await port.observe({ ...observation, ...progress }, false, 'en');
        expect(current).not.toHaveBeenCalled();
        expect(check).not.toHaveBeenCalled();
        expect(logInfo.mock.calls[0]?.[0]).toContain(reason);
        if (reason === 'PR number differs from the event') {
            await port.observe({ ...observation, ...progress, sequence: 2 }, false, 'en');
            expect(logInfo).toHaveBeenCalledTimes(1);
        }
    } finally { resetApplicationLogger(); }
});

it('does not replace an explicitly pinned preparation ref with a different live ref', async () => {
    const { port, current, check } = fixture();
    current.mockResolvedValue({ headSha, baseSha, baseRefSha: 'd'.repeat(40), state: 'open' });
    await port.observe({ ...observation, stage: 'preparing', baseRefSha: baseSha }, false, 'en');
    expect(check).not.toHaveBeenCalled();
});

it('does not invent the live ref for initial preparation when the reader cannot prove it', async () => {
    const { port, current, check } = fixture();
    current.mockResolvedValue({ headSha, baseSha, baseRefSha: undefined, state: 'open' });
    await port.observe({ ...observation, stage: 'preparing' }, false, 'en');
    expect(check).not.toHaveBeenCalled();
});

it('publishes a content-free progress observation with comparison, attempt, and policy binding', async () => {
    const { port, check, current } = fixture();
    await port.observe(observation, false, 'es-ES');
    expect(current).toHaveBeenCalledWith(951);
    expect(check).toHaveBeenCalledWith(expect.objectContaining({ headSha, runUrl, title: 'Analizando el diff',
        summary: expect.stringContaining('3/105 particiones validadas'),
        externalId: `bugbot:951:${baseSha}:${headSha}:${'c'.repeat(64)}:14:2` }));
    const { summary, externalId } = check.mock.calls[0][0];
    expect(readBugbotProgressCheckObservation(summary, externalId)).toEqual(observation);
});

it('binds a comment review to the selected current head, even when the earlier workflow capture differs', async () => {
    const publish = jest.fn().mockResolvedValue(undefined);
    const current = jest.fn().mockResolvedValue({ headSha, baseSha, baseRefSha: baseSha, state: 'open' });
    const check = jest.fn().mockResolvedValue(undefined);
    const recordSelectedHead = jest.fn();
    const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
        pullNumber: 951, allowSelectedHead: true }, { publish }, current, check, undefined, recordSelectedHead);
    await port.observe({ ...observation, stage: 'preparing' }, false, 'en');
    await port.observe({ ...observation, sequence: 2 }, false, 'en');
    expect(check).toHaveBeenCalledTimes(2);
    expect(recordSelectedHead).toHaveBeenCalledWith(headSha);
    expect(check.mock.calls[0][0].externalId).toContain(`:${baseSha}:${headSha}:`);
    await port.observe({ ...observation, sequence: 3, headSha: 'd'.repeat(40) }, false, 'en');
    expect(check).toHaveBeenCalledTimes(2);
});

it('records recovery identity before a Check create whose response may be lost', async () => {
    const publish = jest.fn().mockResolvedValue(undefined);
    const current = jest.fn().mockResolvedValue({ headSha, baseSha, baseRefSha: baseSha, state: 'open' });
    const check = jest.fn().mockRejectedValue(new Error('check unavailable'));
    const recordSelectedHead = jest.fn();
    const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
        pullNumber: 951, allowSelectedHead: true }, { publish }, current, check, undefined, recordSelectedHead);
    await expect(port.observe({ ...observation, stage: 'preparing' }, false, 'en')).rejects.toThrow('check unavailable');
    expect(recordSelectedHead).toHaveBeenCalledWith(headSha);
    expect(recordSelectedHead.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[0]);
});

it('requires a current authenticated PR identity before selecting a comment head', async () => {
    const publish = jest.fn().mockResolvedValue(undefined);
    const current = jest.fn().mockResolvedValue({ headSha: 'd'.repeat(40), baseSha, baseRefSha: baseSha, state: 'open' });
    const check = jest.fn().mockResolvedValue(undefined);
    const port = githubBugbotReviewProgress({ runId: 14, attempt: 2, runUrl,
        pullNumber: 951, allowSelectedHead: true }, { publish }, current, check);
    await port.observe({ ...observation, stage: 'preparing' }, false, 'en');
    expect(check).not.toHaveBeenCalled();
});

it('keeps the readable check when a typed observation is unavailable', async () => {
    const { port, check } = fixture();
    await port.observe({ ...observation, observedAt: 'unavailable' }, false, 'en');
    expect(check.mock.calls[0][0].summary).not.toContain('copilot-bugbot-progress');
    expect(check.mock.calls[0][0].summary).toContain('3/105 partitions validated');
});

it.each([
    { headSha: 'c'.repeat(40) },
    { baseSha: 'c'.repeat(40) },
    { baseRefSha: 'c'.repeat(40) },
    { state: 'closed' },
])('does not write a stale review observation (%j)', async replacement => {
    const { port, check, current } = fixture();
    current.mockResolvedValue({ headSha, baseSha, baseRefSha: baseSha, state: 'open', ...replacement });
    await port.observe(observation, false, 'en');
    expect(check).not.toHaveBeenCalled();
});

it('keeps dry-run progress in the Job Summary without provider calls', async () => {
    const { port, check, publish, current } = fixture();
    await port.observe(observation, true, 'en');
    await port.observe({ ...observation, sequence: 2, stage: 'finished', outcome: 'dry-run' }, true, 'en');
    expect(check).not.toHaveBeenCalled();
    expect(current).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith(expect.stringContaining('Dry-run completed'));
});

it('ignores delayed or duplicate updates within the same attempt', async () => {
    const { port, check } = fixture();
    await port.observe({ ...observation, sequence: 4 }, false, 'en');
    await port.observe(observation, false, 'en');
    await port.observe({ ...observation, sequence: 4 }, false, 'en');
    expect(check).toHaveBeenCalledTimes(1);
});
