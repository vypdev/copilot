import { JSON_SCHEMA, load } from 'js-yaml';

const MAX_WORKFLOW_BYTES = 256 * 1024;
const TRUSTED_ACTION = /^vypdev\/copilot@(?:v3|[a-f0-9]{40})$/u;

interface WorkflowFile {
    readonly type?: string;
    readonly encoding?: string;
    readonly content?: string;
}

/** GitHub file responses are data. Reject partial, oversized or noncanonical encodings. */
export function readApprovalWorkflowFile(value: unknown): Buffer | undefined {
    if (!value || Array.isArray(value) || typeof value !== 'object') return undefined;
    const file = value as WorkflowFile;
    if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.content !== 'string'
        || file.content.length > MAX_WORKFLOW_BYTES * 2) return undefined;
    const encoded = file.content.replace(/\s/gu, '');
    const bytes = Buffer.from(encoded, 'base64');
    return bytes.length <= MAX_WORKFLOW_BYTES && bytes.toString('base64') === encoded ? bytes : undefined;
}

/** A PR may supply review data, but its base and head cannot establish executable trust. */
export function hasTrustedPullRequestReviewExecutable(base: Buffer, head: Buffer, authoritative: Buffer): boolean {
    if (!base.equals(head) || !base.equals(authoritative)) return false;
    try {
        const workflow: unknown = load(base.toString('utf8'), { schema: JSON_SCHEMA });
        if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow)) return false;
        const jobs = (workflow as Record<string, unknown>).jobs;
        if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs)) return false;
        const producer = (jobs as Record<string, unknown>)['copilot-pull-requests'];
        if (!producer || typeof producer !== 'object' || Array.isArray(producer)) return false;
        const steps = (producer as Record<string, unknown>).steps;
        if (!Array.isArray(steps)) return false;
        const actionSteps = steps.filter(step => step && typeof step === 'object' && !Array.isArray(step)
            && (step as Record<string, unknown>).id === 'copilot');
        return actionSteps.length === 1 && TRUSTED_ACTION.test((actionSteps[0] as Record<string, unknown>).uses as string);
    } catch { return false; }
}
