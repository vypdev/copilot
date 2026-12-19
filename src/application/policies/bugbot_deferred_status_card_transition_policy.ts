export type DeferredWriterDecision = 'wait' | 'inspect-job' | 'writer-failed' | 'writer-mismatched' | 'writer-queued';

/** A pending Check cannot become terminal success until an exact writer job is inspected. */
export function decideDeferredWriterRun(input: {
    readonly status: string | null | undefined;
    readonly conclusion: string | null | undefined;
    readonly titleMatches: boolean;
    readonly deadlineReached: boolean;
}): DeferredWriterDecision {
    if (input.status === 'completed') {
        if (!input.titleMatches) return 'writer-mismatched';
        return input.conclusion === 'success' ? 'inspect-job' : 'writer-failed';
    }
    if (!['queued', 'waiting', 'pending', 'requested', 'in_progress'].includes(input.status ?? '')) {
        return 'writer-mismatched';
    }
    return input.deadlineReached ? 'writer-queued' : 'wait';
}
