import { BUGBOT_RECEIPT_COUNT_KEYS } from '../../../domain/bugbot/verification_receipt';
import type { ApprovalBugbotFact } from '../../../domain/pull_request_approval';
import type { BugbotVerificationArtifact } from '../../../domain/bugbot/verification_artifact';

/** Supplied by trusted runtime configuration. Rollback also requires a receipt. */
export type ApprovalBugbotVerificationPolicy =
    | { readonly mode: 'disabled' | 'shadow'; readonly requireReceipt: false }
    | { readonly mode: 'disabled' | 'shadow' | 'enforced'; readonly requireReceipt: true;
        readonly generation: number; readonly policyDigest: string;
        readonly workflowId: number; readonly sourceAppId: number };

export interface ApprovalBugbotVerificationRun {
    readonly id: number;
    readonly workflow_id?: number;
    readonly head_sha: string;
    /** Authenticated PR source revision carried by a trusted default-branch producer. */
    readonly source_head_sha?: string;
    readonly check_suite_id?: number;
    readonly run_attempt: number;
    readonly status: string;
    readonly conclusion: string | null;
    readonly pull_requests?: readonly { readonly number: number }[];
}

export interface ApprovalBugbotVerificationCheck {
    readonly id: number;
    readonly name: string;
    readonly app?: { readonly id?: number; readonly slug?: string } | null;
    readonly head_sha: string;
    readonly conclusion: string | null;
    readonly status: string;
    readonly external_id?: string | null;
    readonly check_suite?: { readonly id: number } | null;
    readonly output?: { readonly summary?: string | null };
}

interface ApprovalVerificationScope {
    readonly repositoryId: number;
    readonly pullNumber: number;
    readonly headSha: string;
    readonly baseSha: string;
    readonly testedMergeSha?: string;
}

const marker = /<!-- copilot-bugbot-verification:v1 ([^\r\n]{1,4096}) -->/gu;
const receiptKeys = ['version', 'repositoryId', 'pullNumber', 'headSha', 'baseSha', 'policyDigest', 'generation',
    'mode', 'runId', 'attempt', 'coverage', 'verification', 'publication', 'outcome', 'findingStates'];

export function selectApprovalBugbotVerificationRun(
    policy: Extract<ApprovalBugbotVerificationPolicy, { requireReceipt: true }>,
    scope: ApprovalVerificationScope,
    runs: readonly ApprovalBugbotVerificationRun[],
): ApprovalBugbotVerificationRun | undefined {
    const ordered = runs.filter(run => run.workflow_id === policy.workflowId
        && (run.source_head_sha === scope.headSha
            && /^[a-f0-9]{40}$/u.test(run.head_sha)
            && run.head_sha !== scope.headSha && run.head_sha !== scope.testedMergeSha
            || policy.mode !== 'enforced' && run.source_head_sha === undefined
                && (run.head_sha === scope.headSha || run.head_sha === scope.testedMergeSha))
        && (!Array.isArray(run.pull_requests) || run.pull_requests.length === 0
            || run.pull_requests.some(pr => pr?.number === scope.pullNumber)))
        .sort((left, right) => right.id - left.id || right.run_attempt - left.run_attempt);
    const latest = ordered[0];
    if (!latest || !positive(latest.id) || !positive(latest.run_attempt) || !positive(latest.check_suite_id)
        || !latest.pull_requests?.some(pr => pr?.number === scope.pullNumber)
        || latest.status !== 'completed' || latest.conclusion !== 'success'
        || (ordered[1]?.id === latest.id && ordered[1].run_attempt === latest.run_attempt)) return undefined;

    return latest;
}

export function readApprovalBugbotVerification(
    policy: Extract<ApprovalBugbotVerificationPolicy, { requireReceipt: true }>,
    scope: ApprovalVerificationScope,
    runs: readonly ApprovalBugbotVerificationRun[],
    checks: readonly ApprovalBugbotVerificationCheck[],
    artifact?: BugbotVerificationArtifact,
): ApprovalBugbotFact | undefined {
    if (!positive(policy.generation) || !positive(policy.workflowId) || !positive(policy.sourceAppId)
        || !/^[a-f0-9]{64}$/u.test(policy.policyDigest)) return undefined;
    const latest = selectApprovalBugbotVerificationRun(policy, scope, runs);
    if (!latest || !artifact || artifact.runId !== latest.id || artifact.attempt !== latest.run_attempt) return undefined;

    const facts = checks.flatMap(check => {
        if (check.id !== artifact.checkRunId || check.name !== 'Copilot / Review' || check.app?.id !== policy.sourceAppId
            || check.head_sha !== scope.headSha
            || check.status !== 'completed') return [];
        const summary = check.output?.summary;
        if (typeof summary !== 'string' || summary.length > 65_536) return [];
        const matches = [...summary.matchAll(marker)];
        if (matches.length !== 1 || matches[0][0] !== artifact.receipt) return [];
        const fact = parseReceipt(matches[0][1], scope, policy, latest, check.conclusion, check.id);
        return fact ? [fact] : [];
    });
    return facts.length === 1 ? facts[0] : undefined;
}

function parseReceipt(
    json: string,
    scope: ApprovalVerificationScope,
    policy: Extract<ApprovalBugbotVerificationPolicy, { requireReceipt: true }>,
    run: ApprovalBugbotVerificationRun,
    checkConclusion: string | null,
    checkRunId: number,
): ApprovalBugbotFact | undefined {
    let receipt: unknown;
    try { receipt = JSON.parse(json); } catch { return undefined; }
    if (!isRecord(receipt) || !exactKeys(receipt, receiptKeys) || receipt.version !== 1
        || receipt.repositoryId !== scope.repositoryId || receipt.pullNumber !== scope.pullNumber
        || receipt.headSha !== scope.headSha || receipt.baseSha !== scope.baseSha
        || receipt.policyDigest !== policy.policyDigest || receipt.generation !== policy.generation
        || receipt.mode !== policy.mode || receipt.runId !== run.id || receipt.attempt !== run.run_attempt
        || receipt.coverage !== 'complete' || receipt.verification !== 'complete'
        || receipt.publication !== 'verified' || receipt.outcome !== 'complete'
        || checkConclusion !== 'success') return undefined;
    const state = receipt.findingStates;
    if (!isRecord(state) || !exactKeys(state, BUGBOT_RECEIPT_COUNT_KEYS) || !BUGBOT_RECEIPT_COUNT_KEYS.every(key => Number.isSafeInteger(state[key]) && (state[key] as number) >= 0)) return undefined;
    return {
        headSha: scope.headSha, outcome: 'complete', coverage: 'complete',
        verificationReceipt: { runId: run.id, attempt: run.run_attempt, checkRunId,
            generation: policy.generation, policyDigest: policy.policyDigest },
        open: state.open as number, reopened: state.reopened as number, dismissed: state.dismissed as number,
        verificationRequired: state.verificationRequired as number, unknown: state.unknown as number,
    };
}

function positive(value: number | undefined): boolean {
    return value !== undefined && Number.isSafeInteger(value) && value > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function exactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
    const actual = Object.keys(record);
    return actual.length === keys.length && keys.every(key => actual.includes(key));
}
