export interface GuardedReviewRecheckTarget {
    readonly owner: string;
    readonly repository: string;
    readonly pullNumber: number;
    readonly expectedHeadSha?: string;
}

/** A guarded comment command reruns the actual protected PR workflow. */
export interface GuardedReviewRecheckPort {
    inspect(target: GuardedReviewRecheckTarget): Promise<'ordinary' | 'guarded'>;
    rerun(target: GuardedReviewRecheckTarget): Promise<{ readonly runUrl: string; readonly gateObserved: boolean }>;
}
