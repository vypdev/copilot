import { canonicalGitObjectId } from '../../domain/git_object_id';
import type { BugbotPullRequestIdentity } from '../../domain/bugbot/context';
import type { BugbotShadowVerificationReport } from '../usecases/steps/commit/bugbot/observe_bugbot_shadow_verification';

export const ISOLATED_SHADOW_CANDIDATE_LIMIT = 8;

export interface IsolatedShadowAdmission {
    readonly owner: string;
    readonly repository: string;
    readonly repositoryId: number;
    readonly repositoryPublic: boolean;
    readonly canaryPullNumber: number;
    readonly defaultBranch: string;
    readonly event: string;
    readonly ref: string;
    readonly workflowRef: string;
    readonly workflowSha: string;
    readonly actorPermission: string;
    readonly actorType: string;
    readonly pullNumber: number;
    readonly headSha: string;
    readonly baseSha: string;
    readonly baseRef: string;
}

export type IsolatedShadowState = 'no-candidates' | 'complete' | 'incomplete' | 'technical-failure' | 'stale' | 'canceled';
export interface IsolatedShadowOutcome {
    readonly state: IsolatedShadowState;
    readonly phase: string;
    readonly candidates: number;
    readonly verified: number;
    readonly confirmed: number;
    readonly refuted: number;
    readonly inconclusive: number;
    readonly technical: number;
    readonly overflow: number;
    readonly bInvoked: boolean;
}

/** No model work is authorized until all caller, workflow and PR identities agree. */
export function admitIsolatedShadow(input: IsolatedShadowAdmission, pull: BugbotPullRequestIdentity): 'accepted' | 'rejected' | 'stale' {
    const head = canonicalGitObjectId(input.headSha);
    const base = canonicalGitObjectId(input.baseSha);
    const workflow = canonicalGitObjectId(input.workflowSha);
    if (!Number.isSafeInteger(input.repositoryId) || input.repositoryId < 1
        || input.repositoryPublic !== true
        || !Number.isSafeInteger(input.canaryPullNumber) || input.canaryPullNumber < 1
        || input.pullNumber !== input.canaryPullNumber
        || !Number.isSafeInteger(input.pullNumber) || input.pullNumber < 1
        || !head || !base || !workflow || !/^[A-Za-z0-9._/-]{1,200}$/u.test(input.baseRef)
        || !/^[A-Za-z0-9._-]+$/u.test(input.owner) || !/^[A-Za-z0-9._-]+$/u.test(input.repository)
        || !/^[A-Za-z0-9._/-]{1,200}$/u.test(input.defaultBranch)
        || input.event !== 'workflow_dispatch'
        || input.ref !== `refs/heads/${input.defaultBranch}`
        || input.workflowRef !== `${input.owner}/${input.repository}/.github/workflows/copilot_bugbot_isolated_shadow.yml@refs/heads/${input.defaultBranch}`
        || input.actorType !== 'User'
        || !['write', 'maintain', 'admin'].includes(input.actorPermission)) return 'rejected';
    if (pull.number !== input.pullNumber || pull.state !== 'open'
        || pull.baseRepository.owner !== input.owner || pull.baseRepository.name !== input.repository
        || pull.baseRepository.id !== input.repositoryId
        || pull.headRepositoryOwner !== input.owner || pull.headRepositoryName !== input.repository
        || canonicalGitObjectId(pull.headSha) !== head || canonicalGitObjectId(pull.baseSha) !== base
        || pull.baseRef !== input.baseRef || !canonicalGitObjectId(pull.baseRefSha)) return 'stale';
    return 'accepted';
}

/** Bounded projection: raw findings, source, citations and provider prose never cross into the Job Summary. */
export function projectIsolatedShadowOutcome(candidateCount: number, report: BugbotShadowVerificationReport | undefined,
    coverageComplete: boolean, canceled = false): IsolatedShadowOutcome {
    const observations = report?.candidates ?? [];
    const confirmed = observations.filter(item => item.status === 'verdict' && item.verdict === 'confirmed' && item.citations.length > 0).length;
    const refuted = observations.filter(item => item.status === 'verdict' && item.verdict === 'refuted' && item.citations.length > 0).length;
    const inconclusive = observations.filter(item => item.status === 'verdict' && item.verdict === 'inconclusive').length;
    const technical = observations.filter(item => item.status === 'technical-failure').length;
    const unbound = observations.length - confirmed - refuted - inconclusive - technical;
    const overflow = Math.max(0, candidateCount - ISOLATED_SHADOW_CANDIDATE_LIMIT);
    const state: IsolatedShadowState = canceled ? 'canceled'
        : candidateCount === 0 && coverageComplete ? 'no-candidates'
        : technical > 0 ? 'technical-failure'
        : !coverageComplete || overflow > 0 || inconclusive > 0 || unbound > 0 || observations.length !== Math.min(candidateCount, ISOLATED_SHADOW_CANDIDATE_LIMIT)
            ? 'incomplete' : 'complete';
    return { state, phase: canceled ? 'cancellation' : state === 'technical-failure' || state === 'incomplete' ? 'verification' : 'completed',
        candidates: candidateCount, verified: observations.length, confirmed, refuted,
        inconclusive: inconclusive + unbound, technical, overflow, bInvoked: observations.some(item => item.candidate !== undefined
            && (item.status === 'verdict' || (item.investigation?.turns.length ?? 0) > 0)) };
}

export function renderIsolatedShadowSummary(input: IsolatedShadowAdmission, outcome: IsolatedShadowOutcome,
    detector: { provider: string; modelProvider?: string; model: string; effort?: string },
    verifier: { provider: string; modelProvider?: string; model: string; effort?: string }, runUrl: string): string {
    const safe = (value: string): string => value.replace(/[^A-Za-z0-9._/+:-]/gu, '').slice(0, 100);
    const identity = (agent: typeof detector) => [agent.provider, agent.modelProvider ?? 'default', agent.model, agent.effort ?? 'default'].map(safe).join(' / ');
    const next = outcome.state === 'complete' ? 'Inspect this public canary run at the pinned revisions.'
        : outcome.state === 'no-candidates' ? 'B was not invoked. Choose a public canary that produces a candidate.'
        : outcome.state === 'stale' ? 'Dispatch again with the current PR head and base.'
        : outcome.state === 'canceled' ? 'Start a new bounded run if needed.'
        : 'Inspect the named phase and correct the prerequisite before a new dispatch.';
    return `# Isolated Bugbot shadow pilot\n\nStatus: **${outcome.state}**. Phase: ${safe(outcome.phase)}. Mode: shadow; publication: dry-run; telemetry: off.\n\n`
        + `Repository: ${safe(input.owner)}/${safe(input.repository)}. PR: #${input.pullNumber}. `
        + `Head: \`${safe(input.headSha)}\`. Base: \`${safe(input.baseSha)}\` (\`${safe(input.baseRef)}\`). `
        + `Workflow SHA: \`${safe(input.workflowSha)}\`.\n\nA: ${identity(detector)}. B: ${identity(verifier)}.\n\n`
        + `Candidates: ${outcome.candidates}; B invoked: ${outcome.bInvoked ? 'yes' : 'no'}; `
        + `confirmed: ${outcome.confirmed}; refuted: ${outcome.refuted}; inconclusive: ${outcome.inconclusive}; `
        + `technical: ${outcome.technical}; overflow: ${outcome.overflow}.\n\n${next}\n\n`
        + `[Workflow run](${runUrl.replace(/[^A-Za-z0-9._:/-]/gu, '')})\n\nNo PR finding, check, review, comment, approval, receipt or artifact was published by this pilot.\n`;
}
