import { JSON_SCHEMA, load } from 'js-yaml';
import { readApprovalWorkflowFile } from '../../data/repository/pull_request/approval_review_executable_provenance';
import { GUARDED_REVIEW_WORKFLOW_PATH, GUARDED_WORKFLOW_SHA_EXPRESSION,
    isImmutableGuardedGateCheckoutRef } from '../../domain/guarded_required_workflow';
import { GUARDED_PR_ANALYSIS_GROUP, hasNativeWorkflowCoordination } from '../../application/policies/native_workflow_coordination_policy';

export const GUARDED_WORKFLOW_RUN_FILE_QUERY = `query($id: ID!) {
  node(id: $id) {
    ... on WorkflowRun { databaseId file { path repositoryName repositoryFileUrl } }
  }
}`;

function record(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : undefined;
}

function continuesAfterFailure(job: unknown): boolean {
    const definition = record(job);
    const unsafe = (value: unknown) => value !== undefined && value !== false;
    return unsafe(definition?.['continue-on-error'])
        || Array.isArray(definition?.steps) && definition.steps.some(step => unsafe(record(step)?.['continue-on-error']));
}

/** GitHub's executed-file URL distinguishes the ruleset source from a PR file at the same path. */
export function verifyGuardedWorkflowRunSource(value: unknown, runId: number, sourceSha: string,
    trustedServerUrl: unknown): boolean {
    if (typeof trustedServerUrl !== 'string') return false;
    let serverOrigin: string;
    try {
        const url = new URL(trustedServerUrl);
        if (url.protocol !== 'https:' || !url.hostname || url.username || url.password
            || url.pathname !== '/' || url.search || url.hash) return false;
        serverOrigin = url.origin;
    } catch { return false; }
    const run = record(record(value)?.node);
    const file = record(run?.file);
    return Number.isSafeInteger(runId) && runId > 0 && /^[a-f0-9]{40}$/iu.test(sourceSha)
        && run?.databaseId === runId
        && file?.path === GUARDED_REVIEW_WORKFLOW_PATH
        && file?.repositoryName === 'vypdev/copilot'
        && file?.repositoryFileUrl === `${serverOrigin}/vypdev/copilot/blob/${sourceSha}/${GUARDED_REVIEW_WORKFLOW_PATH}`;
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
        const triggers = record(workflow?.on);
        const pullRequest = record(triggers?.pull_request);
        const types = pullRequest?.types;
        const valid = triggers !== undefined && Object.keys(triggers).length === 1
            && Array.isArray(types) && types.length === 4
            && new Set(types).size === 4
            && ['opened', 'reopened', 'closed', 'synchronize'].every(type => types.includes(type))
            && jobs !== undefined && Object.keys(jobs).length === 3
            && !Object.values(jobs).some(continuesAfterFailure);
        if (!valid) return false;
        // A consumer template checks out a separate immutable gate commit. It must also
        // be on reviewed master; verifying only the required workflow's source is insufficient.
        const gate = record(jobs?.['guarded-review-merge-gate']);
        const steps = gate?.steps as unknown[];
        const ref = record(record(steps[0])?.with)?.ref;
        if (!isImmutableGuardedGateCheckoutRef(ref)) return false;
        if (!hasNativeWorkflowCoordination(workflow, 'copilot-pull-requests', GUARDED_PR_ANALYSIS_GROUP)) return false;
        if (ref !== GUARDED_WORKFLOW_SHA_EXPRESSION) {
            const gateRelation = record(await compare(ref));
            if (gateRelation?.status !== 'ahead' && gateRelation?.status !== 'identical') return false;
        }
        return true;
    } catch { return false; }
}
