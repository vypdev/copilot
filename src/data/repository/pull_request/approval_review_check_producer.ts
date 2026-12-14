import type { ApprovalReviewCheckIdentity } from '../../../domain/pull_request_approval';

export interface ApprovalReviewProducerRun {
    readonly id: number;
    readonly workflow_id?: number;
    readonly run_attempt?: number;
    readonly path?: string;
    readonly event?: string;
    readonly head_sha: string;
    readonly head_branch?: string | null;
    readonly status: string | null;
    readonly conclusion: string | null;
    readonly repository?: { readonly id?: number } | null;
    readonly head_repository?: { readonly id?: number } | null;
    readonly pull_requests?: readonly {
        readonly number: number;
        readonly head?: { readonly sha?: string };
        readonly base?: { readonly sha?: string };
    }[] | null;
}

export interface ApprovalInstalledReviewWorkflow {
    readonly id: number;
    readonly path: string;
    readonly state: string;
}

export interface ApprovalReviewProducerJob {
    readonly name?: string | null;
    readonly status?: string;
    readonly conclusion?: string | null;
    readonly head_sha?: string;
    readonly run_attempt?: number;
}

const producers = new Map([
    ['.github/workflows/copilot_pull_request.yml', {
        event: 'pull_request', acknowledgment: 'Acknowledge Bugbot status card',
    }],
    ['.github/workflows/copilot_issue_comment.yml', {
        event: 'issue_comment', acknowledgment: 'copilot-issues / Acknowledge Bugbot status card',
    }],
    ['.github/workflows/copilot_pull_request_comment.yml', {
        event: 'pull_request_review_comment', acknowledgment: 'copilot-pull-requests / Acknowledge Bugbot status card',
    }],
]);

/** Authenticated provider facts; a syntactically valid Check external ID is never sufficient. */
export function isBoundApprovalReviewProducer(input: {
    readonly identity: ApprovalReviewCheckIdentity;
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly headSha: string;
    readonly baseSha: string;
    readonly run: ApprovalReviewProducerRun;
    readonly installedWorkflow: ApprovalInstalledReviewWorkflow;
    readonly jobs: readonly ApprovalReviewProducerJob[];
    readonly matchingCheckCount: number;
    /** A protected writer receipt can supply the PR binding omitted by comment-run API projections. */
    readonly trustedWriterReceiptVerified?: boolean;
}): boolean {
    const { identity, repositoryId, pullNumber, headSha, baseSha, run, installedWorkflow, jobs } = input;
    const producer = producers.get(run.path ?? '');
    if (!producer || installedWorkflow.state !== 'active' || installedWorkflow.path !== run.path
        || !Number.isSafeInteger(run.workflow_id) || run.workflow_id! <= 0
        || installedWorkflow.id !== run.workflow_id || run.id !== identity.runId
        || run.run_attempt !== identity.attempt || run.event !== producer.event
        || run.repository?.id !== repositoryId || run.head_repository?.id !== repositoryId
        || run.status !== 'completed' || run.conclusion !== 'success'
        || input.matchingCheckCount !== 1) return false;
    const associated = run.pull_requests?.some(pull => pull.number === pullNumber
        && pull.head?.sha === headSha && pull.base?.sha === baseSha) === true;
    const commentAssociationFromWriter = run.event !== 'pull_request' && input.trustedWriterReceiptVerified === true
        && (run.pull_requests === undefined || run.pull_requests === null || run.pull_requests.length === 0);
    if ((!associated && !commentAssociationFromWriter)
        || (run.event === 'pull_request' && run.head_sha !== headSha)) return false;
    const matchingJobs = jobs.filter(job => job.name === producer.acknowledgment
        && job.run_attempt === identity.attempt && job.head_sha === run.head_sha);
    return matchingJobs.length === 1 && matchingJobs[0].status === 'completed'
        && matchingJobs[0].conclusion === 'success';
}
