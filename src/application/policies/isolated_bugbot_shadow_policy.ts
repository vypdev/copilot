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
    readonly dispatchPayloadValid: boolean;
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
export type IsolatedShadowStaleSide = 'target' | 'head' | 'base' | 'base-ref' | 'source';
export interface IsolatedShadowOutcome {
    readonly state: IsolatedShadowState;
    readonly phase: string;
    readonly staleSides?: readonly IsolatedShadowStaleSide[];
    readonly candidates: number;
    readonly verified: number;
    readonly confirmed: number;
    readonly refuted: number;
    readonly inconclusive: number;
    readonly technical: number;
    readonly overflow: number;
    readonly bInvoked: boolean | 'unknown';
    readonly observations: readonly { readonly number: number; readonly verdict: 'confirmed' | 'refuted' | 'inconclusive' | 'technical-failure' | 'unbound'; readonly citations: number }[];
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
        || input.event !== 'repository_dispatch' || input.dispatchPayloadValid !== true
        || input.ref !== `refs/heads/${input.defaultBranch}`
        || input.workflowRef !== `${input.owner}/${input.repository}/.github/workflows/copilot_bugbot_isolated_shadow.yml@refs/heads/${input.defaultBranch}`
        || input.actorType !== 'User'
        || !['write', 'maintain', 'admin'].includes(input.actorPermission)) return 'rejected';
    if (identifyIsolatedShadowStaleSides(input, pull).length > 0) return 'stale';
    return 'accepted';
}

/** Closed labels identify drift without copying live PR values into the public summary. */
export function identifyIsolatedShadowStaleSides(input: IsolatedShadowAdmission, pull: BugbotPullRequestIdentity): readonly IsolatedShadowStaleSide[] {
    const sides: IsolatedShadowStaleSide[] = [];
    if (pull.number !== input.pullNumber || pull.state !== 'open'
        || pull.baseRepository.owner !== input.owner || pull.baseRepository.name !== input.repository
        || pull.baseRepository.id !== input.repositoryId
        || pull.headRepositoryOwner !== input.owner || pull.headRepositoryName !== input.repository) sides.push('target');
    if (canonicalGitObjectId(pull.headSha) !== canonicalGitObjectId(input.headSha)) sides.push('head');
    if (canonicalGitObjectId(pull.baseSha) !== canonicalGitObjectId(input.baseSha)) sides.push('base');
    if (pull.baseRef !== input.baseRef
        || canonicalGitObjectId(pull.baseRefSha) !== canonicalGitObjectId(input.baseSha)) sides.push('base-ref');
    return sides;
}

/** Bounded projection: raw findings, source, citations and provider prose never cross into the Job Summary. */
export function projectIsolatedShadowOutcome(candidateCount: number, report: BugbotShadowVerificationReport | undefined,
    coverageComplete: boolean, canceled = false): IsolatedShadowOutcome {
    const observations = report?.candidates ?? [];
    const confirmed = observations.filter(item => item.candidate && item.status === 'verdict' && item.verdict === 'confirmed' && item.citations.length > 0).length;
    const refuted = observations.filter(item => item.candidate && item.status === 'verdict' && item.verdict === 'refuted' && item.citations.length > 0).length;
    const inconclusive = observations.filter(item => item.candidate && item.status === 'verdict' && item.verdict === 'inconclusive').length;
    const technical = observations.filter(item => item.status === 'technical-failure').length;
    const unbound = observations.length - confirmed - refuted - inconclusive - technical;
    const overflow = Math.max(0, candidateCount - ISOLATED_SHADOW_CANDIDATE_LIMIT);
    const boundedObservations = observations.slice(0, ISOLATED_SHADOW_CANDIDATE_LIMIT).map((item, index) => ({
        number: index + 1,
        verdict: item.status === 'technical-failure' ? 'technical-failure' as const
            : !item.candidate ? 'unbound' as const
                : item.verdict === 'confirmed' || item.verdict === 'refuted'
                    ? item.citations.length > 0 ? item.verdict : 'inconclusive' as const
                    : 'inconclusive' as const,
        citations: item.candidate && item.status === 'verdict' ? Math.min(item.citations.length, 99) : 0,
    }));
    const state: IsolatedShadowState = canceled ? 'canceled'
        : candidateCount === 0 && coverageComplete ? 'no-candidates'
        : technical > 0 ? 'technical-failure'
        : !coverageComplete || overflow > 0 || inconclusive > 0 || unbound > 0
            || new Set(observations.map(item => item.id)).size !== observations.length
            || observations.length !== Math.min(candidateCount, ISOLATED_SHADOW_CANDIDATE_LIMIT)
            ? 'incomplete' : 'complete';
    return { state, phase: canceled ? 'cancellation' : state === 'technical-failure' || state === 'incomplete' ? 'verification' : 'completed',
        candidates: candidateCount, verified: observations.length, confirmed, refuted,
        inconclusive: inconclusive + unbound, technical, overflow, observations: boundedObservations, bInvoked: observations.some(item => item.candidate !== undefined
            && (item.status === 'verdict' || item.investigation?.providerInvoked === true)) };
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
        + `Candidates: ${outcome.candidates}; B invoked: ${outcome.bInvoked === 'unknown' ? 'unknown' : outcome.bInvoked ? 'yes' : 'no'}; `
        + `confirmed: ${outcome.confirmed}; refuted: ${outcome.refuted}; inconclusive: ${outcome.inconclusive}; `
        + `technical: ${outcome.technical}; overflow: ${outcome.overflow}; B observations: ${outcome.verified}.\n\n`
        + (outcome.observations.length ? `Bounded B observations (ordinal within this run; no source or model prose):\n`
            + outcome.observations.map(item => `- Candidate ${item.number}: ${item.verdict}; citations: ${item.citations}.`).join('\n') + `\n\n` : '')
        + `${outcome.state === 'stale' ? `Stale identity: ${outcome.staleSides?.join(', ') || 'source'}. ` : ''}${next}\n\n`
        + `[Workflow run](${runUrl.replace(/[^A-Za-z0-9._:/-]/gu, '')})\n\nNo PR finding, check, review, comment, approval, receipt or artifact was published by this pilot.\n`;
}
