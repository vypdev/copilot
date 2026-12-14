import { decideDeferredWriterRun } from '../bugbot_deferred_status_card_transition_policy';

describe('deferred status card transition policy', () => {
    it.each([
        ['queued', null, true, false, 'wait'],
        ['in_progress', null, true, true, 'writer-queued'],
        ['completed', 'success', true, true, 'inspect-job'],
        ['completed', 'failure', true, false, 'writer-failed'],
        ['completed', 'success', false, false, 'writer-mismatched'],
        ['unknown', null, true, false, 'writer-mismatched'],
        [undefined, null, true, false, 'writer-mismatched'],
    ] as const)('maps %s/%s to %s only after exact confirmation', (status, conclusion, titleMatches, deadlineReached, expected) => {
        expect(decideDeferredWriterRun({ status, conclusion, titleMatches, deadlineReached })).toBe(expected);
    });
});
