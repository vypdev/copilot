import { JSON_SCHEMA, load } from 'js-yaml';
import { readApprovalWorkflowFile } from '../../data/repository/pull_request/approval_review_executable_provenance';
import { GUARDED_REVIEW_WORKFLOW_PATH } from '../../domain/guarded_required_workflow';

function record(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : undefined;
}

/** GitHub's executed-file URL distinguishes the ruleset source from a PR file at the same path. */
export function verifyGuardedWorkflowRunSource(value: unknown, runId: number, sourceSha: string): boolean {
    const run = record(record(value)?.node);
    const file = record(run?.file);
    return Number.isSafeInteger(runId) && runId > 0 && /^[a-f0-9]{40}$/iu.test(sourceSha)
        && run?.databaseId === runId
        && file?.path === GUARDED_REVIEW_WORKFLOW_PATH
        && file?.repositoryName === 'vypdev/copilot'
        && file?.repositoryFileUrl === `https://github.com/vypdev/copilot/blob/${sourceSha}/${GUARDED_REVIEW_WORKFLOW_PATH}`;
}

/** Prove that the pinned source is on reviewed master and actually contains the terminal gate. */
export async function verifyGuardedWorkflowSource(
    sha: string,
    compare: (sha: string) => Promise<unknown>,
    readFile: (sha: string) => Promise<unknown>,
): Promise<boolean> {
    if (!/^[a-f0-9]{40}$/iu.test(sha)) return false;
    try {
        const relation = record(await compare(sha));
        if (relation?.status !== 'ahead' && relation?.status !== 'identical') return false;
        const bytes = readApprovalWorkflowFile(await readFile(sha));
        if (!bytes) return false;
        const workflow = record(load(bytes.toString('utf8'), { schema: JSON_SCHEMA }));
        const jobs = record(workflow?.jobs);
        const analysis = record(jobs?.['copilot-pull-requests']);
        const acknowledgment = record(jobs?.['acknowledge-bugbot-status-card']);
        const gate = record(jobs?.['guarded-review-merge-gate']);
        const concurrency = record(analysis?.concurrency);
        const steps = gate?.steps;
        const checkout = Array.isArray(steps) ? record(steps[0]) : undefined;
        const verifier = Array.isArray(steps) ? record(steps[1]) : undefined;
        const checkoutWith = record(checkout?.with);
        const verifierWith = record(verifier?.with);
        const verifierEnv = record(verifier?.env);
        const permissions = record(gate?.permissions);
        return record(workflow?.on)?.pull_request !== undefined
            && analysis !== undefined && acknowledgment !== undefined
            && concurrency !== undefined && concurrency['cancel-in-progress'] === undefined
            && concurrency.queue === 'max'
            && gate?.if === '${{ always() }}' && gate.name === 'Copilot / Guarded Merge Gate'
            && Array.isArray(gate.needs) && gate.needs.length === 2
            && gate.needs[0] === 'copilot-pull-requests' && gate.needs[1] === 'acknowledge-bugbot-status-card'
            && gate['runs-on'] === 'ubuntu-latest'
            && permissions?.actions === 'read' && permissions?.checks === 'read'
            && permissions?.contents === 'read' && permissions?.['pull-requests'] === 'read'
            && Array.isArray(steps) && steps.length === 2
            && checkout?.uses === 'actions/checkout@v5' && checkoutWith?.repository === 'vypdev/copilot'
            && checkoutWith?.ref === '${{ github.workflow_sha }}'
            && checkoutWith?.['persist-credentials'] === false
            && verifier?.uses === './.copilot-trusted-gate' && verifierWith?.token === '${{ github.token }}'
            && verifierEnv?.COPILOT_GUARDED_REVIEW_GATE === 'verify-v1'
            && verifierEnv?.COPILOT_GUARDED_ANALYSIS_JOB === '${{ needs.copilot-pull-requests.result }}'
            && verifierEnv?.COPILOT_GUARDED_ACK_JOB === '${{ needs.acknowledge-bugbot-status-card.result }}'
            && verifierEnv?.COPILOT_GUARDED_HANDOFF === '${{ needs.copilot-pull-requests.outputs.bugbot-status-card-handoff }}';
    } catch { return false; }
}
