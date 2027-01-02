/** The workflow source is pinned by an organization ruleset, never by PR content. */
export const GUARDED_REVIEW_WORKFLOW_PATH = '.github/workflows/copilot_pull_request.yml';
export const GUARDED_REVIEW_SOURCE_REPOSITORY_ID = 891781467;
export const GUARDED_REVIEW_SOURCE_REF = 'refs/heads/master';
export const GUARDED_WORKFLOW_SHA_EXPRESSION = '${{ github.workflow_sha }}';

/** A gate checkout must name the executed workflow commit or a complete immutable commit ID. */
export function isImmutableGuardedGateCheckoutRef(value: unknown): value is string {
    return value === GUARDED_WORKFLOW_SHA_EXPRESSION
        || typeof value === 'string' && /^[a-f0-9]{40}$/iu.test(value) && !/^0+$/u.test(value);
}

export interface GuardedRequiredWorkflowRule {
    readonly required: boolean;
    readonly pinnedToTrustedSource: boolean;
    readonly sourceSha?: string;
}

function record(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : undefined;
}

function directWorkflowPath(path: string): boolean {
    const match = /^\.github\/workflows\/([^/]+)\.ya?ml$/iu.exec(path);
    if (!match || match[0] !== path) return false;
    return [...match[1]].every(character => {
        const code = character.codePointAt(0);
        return code !== undefined && code >= 32 && (code < 127 || code > 159)
            && code !== 0x2028 && code !== 0x2029;
    });
}

/** Fail closed on ambiguous or malformed entries for the protected workflow path. */
export function inspectGuardedRequiredWorkflow(rules: readonly unknown[]): GuardedRequiredWorkflowRule {
    const entries = rules.filter(rule => record(rule)?.type === 'workflows')
        .flatMap(rule => {
            const workflows = record(record(rule)?.parameters)?.workflows;
            return Array.isArray(workflows) && workflows.length > 0 ? workflows : [undefined];
        })
        .map(record)
        .filter(entry => entry?.path === GUARDED_REVIEW_WORKFLOW_PATH
            || typeof entry?.path !== 'string'
            || !directWorkflowPath(entry.path));
    if (entries.length === 0) return { required: false, pinnedToTrustedSource: false };
    const pinnedToTrustedSource = entries.length === 1
        && entries[0]?.path === GUARDED_REVIEW_WORKFLOW_PATH
        && entries[0]?.repository_id === GUARDED_REVIEW_SOURCE_REPOSITORY_ID
        && entries[0]?.ref === GUARDED_REVIEW_SOURCE_REF
        && typeof entries[0]?.sha === 'string'
        && /^[a-f0-9]{40}$/iu.test(entries[0].sha);
    return {
        required: true,
        pinnedToTrustedSource,
        ...(pinnedToTrustedSource ? { sourceSha: entries[0]!.sha as string } : {}),
    };
}
