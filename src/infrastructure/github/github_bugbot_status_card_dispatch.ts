import { getOctokit } from '@actions/github';
import type { BugbotStatusCardTerminalPort } from '../../application/ports/bugbot_reconciliation_ports';
import { BugbotStatusCardPublicationError } from '../../application/ports/bugbot_status_card_publication_error';
import type { BugbotReviewProgressObservation } from '../../application/ports/bugbot_review_progress_ports';
import { PullRequestLifecycleRepository } from '../../data/repository/pull_request/pull_request_lifecycle_repository';
import { canonicalGitObjectId } from '../../domain/git_object_id';
import { parsePositiveSafeInteger } from '../../domain/positive_integer_policy';
import { createPullRequestLifecycleClient } from '../composition/github_pull_request_client_factory';
import { encodeGithubBugbotStatusCardHandoff } from './github_bugbot_status_card_handoff';
import {
    bugbotStatusCardPath, readGithubBugbotStatusCardInstallation, statusCardGithubErrorStatus,
} from './github_bugbot_status_card_installation';

import { createGithubBugbotStatusCardAcknowledgment, statusCardUnacknowledged } from './github_bugbot_status_card_acknowledgment';

const unresolved = statusCardUnacknowledged;

export async function createGithubBugbotStatusCardDispatcher(binding: {
    owner: string; repository: string; repositoryId: unknown; defaultBranch: unknown;
    token: string; evidenceToken: string; event: string; policy: string;
}, environment: NodeJS.ProcessEnv = process.env) {
    const runId = parsePositiveSafeInteger(environment.GITHUB_RUN_ID);
    const attempt = parsePositiveSafeInteger(environment.GITHUB_RUN_ATTEMPT);
    const repositoryId = parsePositiveSafeInteger(binding.repositoryId);
    const ref = binding.defaultBranch;
    if (!runId || !attempt || !repositoryId || typeof ref !== 'string' || !ref
        || environment.GITHUB_REPOSITORY !== binding.owner + '/' + binding.repository
        || !['pull_request', 'pull_request_review', 'pull_request_review_comment', 'issue_comment', 'push'].includes(binding.event)) return undefined;
    const read = getOctokit(binding.evidenceToken);
    const write = getOctokit(binding.token);
    const scope = { owner: binding.owner, repo: binding.repository };
    const installation = await readGithubBugbotStatusCardInstallation(read, scope, ref);
    if (installation === 'absent') return undefined;
    const pullRequests = new PullRequestLifecycleRepository(createPullRequestLifecycleClient());
    const acknowledge = createGithubBugbotStatusCardAcknowledgment({ read, write, scope, ref, runId, attempt, repositoryId });
    let pendingTerminal: { readonly writerRunId: number; readonly title: string; readonly pullNumber: number;
        readonly baseSha: string; readonly baseRefSha: string; readonly headSha: string } | undefined;
    const deferTerminal = environment.COPILOT_BUGBOT_STATUS_CARD_ACK === 'deferred-v1';
    const dispatch = async (request: Parameters<typeof encodeGithubBugbotStatusCardHandoff>[0], sequence?: number,
        publicationUntil?: number) => {
        const inputs = encodeGithubBugbotStatusCardHandoff(request);
        if (installation !== 'installed' || !inputs) throw unresolved();
        return acknowledge(inputs, sequence, publicationUntil);
    };
    let progressWakeIssued = false;
    let progressWake: Promise<void> | undefined;
    const terminal: BugbotStatusCardTerminalPort = {
        async publish(input) {
            const source = await pullRequests.getBugbotSourceBoundPullRequestIdentity(binding.owner, binding.repository,
                input.pullRequestNumber, binding.token);
            const base = canonicalGitObjectId(source.baseSha);
            const baseRef = canonicalGitObjectId(source.baseRefSha);
            if (!base || !baseRef || base !== input.baseSha || baseRef !== (input.baseRefSha ?? input.baseSha)
                || source.state !== 'open' || source.baseRepository.id !== repositoryId
                || source.headRepositoryOwner !== binding.owner || source.headRepositoryName !== binding.repository
                || source.headSha !== input.headSha) throw new BugbotStatusCardPublicationError('source-unverified');
            // Inventory visibility, queued run metadata and the writer share one deadline.
            const until = Date.now() + 7 * 60_000;
            const effect = await dispatch({ kind: binding.event === 'pull_request' ? 'analysis-result' : 'state-refresh',
                runId, attempt, source: { repositoryId, pullNumber: source.number, base, baseRef, head: source.headSha, policy: binding.policy },
                verifiedBody: input.body }, undefined, deferTerminal ? undefined : until);
            if (deferTerminal) {
                pendingTerminal = { writerRunId: effect.id, title: effect.title, pullNumber: source.number,
                    baseSha: base, baseRefSha: baseRef, headSha: source.headSha };
                return 'pending';
            }
            // This deadline is only for acknowledging the short comment job.
            let writerQueued = false;
            while (Date.now() < until) {
                const observed = await read.rest.actions.getWorkflowRun({ ...scope, run_id: effect.id }).catch((error: unknown) => {
                    if (statusCardGithubErrorStatus(error) === 404) return undefined;
                    throw unresolved();
                });
                if (!observed) {
                    writerQueued = false;
                    await new Promise(resolve => setTimeout(resolve, 4_000));
                    continue;
                }
                const { data } = observed;
                if (data.id !== effect.id || data.run_attempt !== 1 || data.repository.id !== repositoryId || data.path !== bugbotStatusCardPath
                    || data.event !== 'workflow_dispatch' || data.head_branch !== ref) throw unresolved();
                writerQueued = ['queued', 'waiting', 'pending', 'requested'].includes(data.status ?? '');
                // GitHub may expose the accepted run before its dynamic title settles.
                // The exact correlation title is still required before acknowledging any write.
                if (data.display_title !== effect.title) {
                    if (!['queued', 'waiting', 'pending', 'requested', 'in_progress'].includes(data.status ?? '')) throw unresolved();
                    await new Promise(resolve => setTimeout(resolve, 4_000));
                    continue;
                }
                if (data.status === 'completed') {
                    if (data.conclusion !== 'success') throw unresolved();
                    const { data: jobs } = await read.rest.actions.listJobsForWorkflowRun({ ...scope, run_id: effect.id, per_page: 20, filter: 'latest' });
                    if (jobs.total_count === 1 && jobs.jobs.length === 1
                        && jobs.jobs[0].name === 'Publish Bugbot status card' && jobs.jobs[0].head_sha === data.head_sha
                        && jobs.jobs[0].conclusion === 'success' && jobs.jobs[0].steps?.some((step: { name: string; conclusion?: string | null }) =>
                            step.name === 'Publish canonical comment' && step.conclusion === 'success')) return 'published';
                    throw unresolved();
                }
                await new Promise(resolve => setTimeout(resolve, 4_000));
            }
            if (writerQueued) throw new BugbotStatusCardPublicationError('writer-queued');
            throw unresolved();
        },
    };
    return {
        terminal,
        pendingTerminal: () => pendingTerminal,
        async wake(observation: BugbotReviewProgressObservation) {
            if (installation !== 'installed' || !observation.baseSha) return;
            if (progressWake) return progressWake;
            if (progressWakeIssued) return;
            // The writer reads the latest native observation when it runs.
            // One progress job per attempt leaves the terminal job no progress
            // backlog even when self-hosted runner capacity is scarce.
            progressWakeIssued = true;
            const wake = dispatch({ kind: 'progress', runId, attempt, source: { repositoryId,
                pullNumber: observation.pullNumber, base: observation.baseSha,
                baseRef: observation.baseRefSha ?? observation.baseSha,
                head: observation.headSha, policy: binding.policy } }, observation.sequence).then(() => undefined);
            progressWake = wake;
            try { await wake; }
            finally { if (progressWake === wake) progressWake = undefined; }
        },
    };
}
