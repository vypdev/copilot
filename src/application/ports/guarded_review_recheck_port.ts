export interface GuardedReviewRecheckTarget {
    readonly owner: string;
    readonly repository: string;
    readonly pullNumber: number;
    readonly expectedHeadSha?: string;
}

export interface GuardedReviewRecheckReceipt {
    readonly runUrl: string;
    readonly gateObserved: boolean;
    /** A fast terminal success is distinct from an accepted attempt whose gate is pending. */
    readonly terminalGateConclusion?: 'success';
}

/** A guarded comment command reruns the actual protected PR workflow. */
export interface GuardedReviewRecheckPort {
    inspect(target: GuardedReviewRecheckTarget): Promise<'ordinary' | 'guarded'>;
    rerun(target: GuardedReviewRecheckTarget): Promise<GuardedReviewRecheckReceipt>;
}
