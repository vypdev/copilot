import type { PreviousWorkflowRunsQuery } from '../ports/workflow_run_ports';
import trustedAck from './trusted_bugbot_ack_action.json';
import trustedGateSource from './trusted_guarded_gate_source.json';

const ISSUE_GROUP = 'copilot-issue-${{ github.repository }}-${{ github.event.issue.number }}';
const PUSH_GROUP = 'copilot-push-${{ github.repository }}-${{ github.ref_name }}';
const PR_GROUP = 'copilot-pr-${{ github.repository }}-${{ github.event.pull_request.number }}';
export const GUARDED_PR_ANALYSIS_GROUP = `${PR_GROUP}-analysis`;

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
    if (native.eventName === 'pull_request') return GUARDED_PR_ANALYSIS_GROUP;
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
    // The dependent acknowledgment and guarded terminal gate must be exact;
    // neither holds the review runner or replaces its per-PR native queue.
    const guarded = jobId === 'copilot-pull-requests' && expectedGroup.endsWith('-analysis')
        && jobs !== undefined && Object.keys(jobs).length === 3
        && hasDependentStatusCardAcknowledgment(jobs, jobId, job)
        && hasNativeGuardedMergeGate(jobs);
    const directJobs = jobs !== undefined && (Object.keys(jobs).length === 1
        || jobId === 'copilot-pull-requests' && expectedGroup.endsWith('-analysis') && Object.keys(jobs).length === 2
            && hasDependentStatusCardAcknowledgment(jobs, jobId, job)) || guarded;
    return definition?.concurrency === undefined && directJobs
        && Array.isArray(job?.steps)
        && job?.uses === undefined && concurrency?.group === expectedGroup
        && (guarded
            ? concurrency?.['cancel-in-progress'] === undefined && concurrency.queue === 'max'
            : concurrency?.['cancel-in-progress'] === true
                && (concurrency.queue === undefined || concurrency.queue === 'single'));
}

function hasNativeGuardedMergeGate(jobs: Record<string, unknown>): boolean {
    const gate = record(jobs['guarded-review-merge-gate']);
    const steps = gate?.steps;
    const checkout = Array.isArray(steps) ? record(steps[0]) : undefined;
    const verifier = Array.isArray(steps) ? record(steps[1]) : undefined;
    const source = record(checkout?.with);
    const input = record(verifier?.with);
    const environment = record(verifier?.env);
    const permissions = record(gate?.permissions);
    // The collaborator-permission endpoint needs Metadata read, which GITHUB_TOKEN grants implicitly;
    // workflow permissions have no administration key. See GitHub's REST collaborators documentation.
    const expectedPermissions = { actions: 'read', checks: 'read', contents: 'read', 'pull-requests': 'read' };
    return gate?.name === 'Copilot / Guarded Merge Gate'
        && keysWithoutDisabledContinuation(gate) === 'if,name,needs,permissions,runs-on,steps,timeout-minutes'
        && gate.if === "${{ always() && github.event.action != 'closed' }}" && gate['runs-on'] === 'ubuntu-latest'
        && gate['timeout-minutes'] === 10
        && Array.isArray(gate.needs) && gate.needs.length === 2
        && gate.needs[0] === 'copilot-pull-requests' && gate.needs[1] === 'acknowledge-bugbot-status-card'
        && gate.concurrency === undefined && gate.strategy === undefined && gate.uses === undefined
        && permissions !== undefined && Object.keys(permissions).length === 4
        && Object.entries(expectedPermissions).every(([key, value]) => permissions[key] === value)
        && Array.isArray(steps) && steps.length === 2
        && keysWithoutDisabledContinuation(checkout) === 'name,uses,with'
        && keysWithoutDisabledContinuation(verifier) === 'env,name,uses,with'
        && checkout?.uses === 'actions/checkout@v5' && source?.repository === 'vypdev/copilot'
        && source !== undefined && Object.keys(source).length === 4
        && (source?.ref === '${{ github.workflow_sha }}' || source?.ref === trustedGateSource.sha)
        && source?.['persist-credentials'] === false
        && source?.path === '.copilot-trusted-gate'
        && verifier?.uses === './.copilot-trusted-gate' && input?.token === '${{ github.token }}'
        && input !== undefined && Object.keys(input).length === 1
        && environment !== undefined && Object.keys(environment).length === 7
        && environment?.COPILOT_GUARDED_REVIEW_GATE === 'verify-v1'
        && environment?.COPILOT_GUARDED_ANALYSIS_JOB === '${{ needs.copilot-pull-requests.result }}'
        && environment?.COPILOT_GUARDED_ACK_JOB === '${{ needs.acknowledge-bugbot-status-card.result }}'
        && environment?.COPILOT_GUARDED_HANDOFF === '${{ needs.copilot-pull-requests.outputs.bugbot-status-card-handoff }}'
        && environment?.COPILOT_BOT_LOGIN === '${{ vars.COPILOT_BOT_LOGIN }}'
        && environment?.COPILOT_TRUSTED_HUMAN_IDS === '${{ vars.COPILOT_TRUSTED_HUMAN_IDS }}'
        && environment?.PR_APPROVAL_POLICY === '${{ vars.PR_APPROVAL_POLICY }}';
}

function keysWithoutDisabledContinuation(value: Record<string, unknown> | undefined): string | undefined {
    if (!value || value['continue-on-error'] !== undefined && value['continue-on-error'] !== false) return undefined;
    return Object.keys(value).filter(key => key !== 'continue-on-error').sort().join(',');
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
        && ack.concurrency === undefined && ack.strategy === undefined && ack.uses === undefined
        && permissions !== undefined
        && Object.keys(permissions).length === Object.keys(expectedPermissions).length
        && Object.entries(expectedPermissions).every(([key, value]) => permissions[key] === value)
        && (action === './' || action === 'vypdev/copilot@v3')
        && record(producer?.env)?.COPILOT_BUGBOT_STATUS_CARD_ACK === 'deferred-v1'
        && record(producer?.env)?.COPILOT_BOT_LOGIN === '${{ vars.COPILOT_BOT_LOGIN }}'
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
