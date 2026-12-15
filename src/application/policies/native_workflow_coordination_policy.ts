import type { PreviousWorkflowRunsQuery } from '../ports/workflow_run_ports';
import trustedAck from './trusted_bugbot_ack_action.json';

const ISSUE_GROUP = 'copilot-issue-${{ github.repository }}-${{ github.event.issue.number }}';
const PUSH_GROUP = 'copilot-push-${{ github.repository }}-${{ github.ref_name }}';
const PR_GROUP = 'copilot-pr-${{ github.repository }}-${{ github.event.pull_request.number }}';

/** Closed recognition of the installed contract, without evaluating expressions. */
export function expectedNativeWorkflowGroup(query: PreviousWorkflowRunsQuery): string | undefined {
    const native = query.nativeCoordination;
    if (!native || !Number.isSafeInteger(query.currentRunId) || query.currentRunId <= 0
        || !/^[\w.-]+\.ya?ml$/u.test(query.workflowIdentifier ?? '')
        || !native.workflowRef.startsWith(`${query.owner}/${query.repository}/.github/workflows/${query.workflowIdentifier}@`)
        || native.workflowRef.endsWith('@')
        || !/^[a-f\d]{40}$/iu.test(native.workflowRevision)
        || !/^[a-zA-Z_][\w-]*$/u.test(native.jobId)) return undefined;

    if (native.eventName === 'push' && native.ref?.startsWith('refs/heads/')
        && native.ref.length > 'refs/heads/'.length) return PUSH_GROUP;
    if (native.eventName === 'issues') return typeof native.issueNumber === 'number'
        && Number.isSafeInteger(native.issueNumber) && native.issueNumber > 0 ? ISSUE_GROUP : undefined;
    const pullRequestNumber = native.pullRequestNumber;
    if (typeof pullRequestNumber !== 'number' || !Number.isSafeInteger(pullRequestNumber) || pullRequestNumber <= 0) return undefined;
    if (native.eventName === 'pull_request') return `${PR_GROUP}-analysis`;
    if (native.eventName === 'pull_request_review') return `${PR_GROUP}-review-state`;
    return undefined;
}

export function hasNativeWorkflowCoordination(workflow: unknown, jobId: string, expectedGroup: string): boolean {
    const definition = record(workflow);
    const jobs = record(definition?.jobs);
    const job = record(jobs?.[jobId]);
    const concurrency = record(job?.concurrency);
    if (expectedGroup === ISSUE_GROUP) {
        const outer = record(definition?.concurrency);
        return Array.isArray(job?.steps) && job?.uses === undefined && job?.concurrency === undefined
            && outer?.group === ISSUE_GROUP && outer?.['cancel-in-progress'] === false && outer?.queue === 'max';
    }
    // Custom/reusable/workflow-level contracts retain conservative polling.
    // The only permitted second job is the exact dependent, credential-free
    // status-card acknowledger; it cannot hold the review runner or replace
    // the source job's per-PR native concurrency.
    const directJobs = jobs !== undefined && (Object.keys(jobs).length === 1
        || jobId === 'copilot-pull-requests' && expectedGroup.endsWith('-analysis') && Object.keys(jobs).length === 2
            && hasDependentStatusCardAcknowledgment(jobs, jobId, job));
    return definition?.concurrency === undefined && directJobs
        && Array.isArray(job?.steps)
        && job?.uses === undefined && concurrency?.group === expectedGroup
        && concurrency?.['cancel-in-progress'] === true
        && (concurrency.queue === undefined || concurrency.queue === 'single');
}

function hasDependentStatusCardAcknowledgment(jobs: Record<string, unknown>, jobId: string,
    source: Record<string, unknown> | undefined): boolean {
    const ack = record(jobs['acknowledge-bugbot-status-card']);
    const steps = ack?.steps;
    if (!source || !ack || !Array.isArray(steps) || steps.length !== 1) return false;
    const output = record(source.outputs);
    const permissions = record(ack.permissions);
    const expectedPermissions = { actions: 'read', checks: 'write', contents: 'read', 'pull-requests': 'read' };
    const producer = Array.isArray(source.steps) ? source.steps.map(record).find(step => step?.id === 'copilot') : undefined;
    const action = producer?.uses;
    const acknowledge = record(steps[0]);
    const environment = record(acknowledge?.env);
    return output?.['bugbot-status-card-handoff'] === '${{ steps.copilot.outputs.bugbot-status-card-handoff }}'
        && output?.['bugbot-status-card-head'] === '${{ steps.copilot.outputs.bugbot-status-card-head }}'
        && ack.needs === jobId && ack['runs-on'] === 'ubuntu-latest'
        && ack.if === "${{ always() && needs.copilot-pull-requests.result != 'skipped' }}"
        && ack.concurrency === undefined && ack.uses === undefined
        && permissions !== undefined
        && Object.keys(permissions).length === Object.keys(expectedPermissions).length
        && Object.entries(expectedPermissions).every(([key, value]) => permissions[key] === value)
        && (action === './' || action === 'vypdev/copilot@v3')
        && (record(producer?.env)?.COPILOT_BUGBOT_STATUS_CARD_ACK
            ?? record(source.env)?.COPILOT_BUGBOT_STATUS_CARD_ACK) === 'deferred-v1'
        && acknowledge?.uses === trustedAck.action
        && record(acknowledge?.with)?.token === '${{ github.token }}'
        && environment?.COPILOT_BUGBOT_STATUS_CARD_ACK === 'read-v1'
        && environment?.COPILOT_BUGBOT_STATUS_CARD_HANDOFF === '${{ needs.copilot-pull-requests.outputs.bugbot-status-card-handoff }}'
        && environment?.COPILOT_BUGBOT_STATUS_CARD_HEAD === '${{ needs.copilot-pull-requests.outputs.bugbot-status-card-head }}'
        && environment?.COPILOT_BUGBOT_SOURCE_JOB_RESULT === '${{ needs.copilot-pull-requests.result }}';
}

function record(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : undefined;
}
