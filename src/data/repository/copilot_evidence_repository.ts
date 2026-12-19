import { CopilotEvidencePublicationError } from '../../application/ports/copilot_evidence_error';
import { copilotEvidenceProviderFailure } from './github/copilot_evidence_provider_failure';
import { readBugbotProgressCheckObservation } from '../../application/policies/bugbot_progress_check_observation_policy';
import type { CopilotEvidence, CopilotEvidencePort, CopilotLiveReviewCheck, CopilotVerificationArtifactPort } from '../../application/ports/copilot_evidence_ports';
import type { GithubClientPort } from '../../infrastructure/github/ports/github_client_provider_port';
import type { GithubChecksClient } from '../../infrastructure/github/ports/github_checks_provider_ports';

/** Native Check Runs with a closed, credential-free failure boundary. */
export class CopilotEvidenceRepository implements CopilotEvidencePort {
    private readonly live = new Map<string, { id: number; externalId: string; progress?: string }>();
    private readonly attempted = new Set<string>();
    private readonly liveScope = (owner: string, repo: string, head: string) => `${owner}/${repo}:${head}`;
    constructor(private readonly client: GithubClientPort<GithubChecksClient>,
        private readonly verificationArtifacts?: CopilotVerificationArtifactPort) {}

    async observeReview(check: CopilotLiveReviewCheck, owner: string, repo: string, token: string): Promise<void> {
        const checks = this.client.getClient(token).rest.checks;
        if (!checks.update) return;
        const key = this.liveScope(owner, repo, check.headSha);
        const existing = this.live.get(key);
        const output = { title: check.title, summary: check.summary };
        const progress = readBugbotProgressCheckObservation(check.summary, check.externalId) ? check.summary : undefined;
        if (existing !== undefined) {
            if (existing.externalId === check.externalId) {
                await checks.update({ owner, repo, check_run_id: existing.id, output });
                if (progress) existing.progress = progress;
            }
            return;
        }
        if (this.attempted.has(check.externalId)) return;
        this.attempted.add(check.externalId);
        const response = await checks.create({ owner, repo, name: 'Copilot / Review', head_sha: check.headSha,
            status: 'in_progress', external_id: check.externalId, details_url: check.runUrl, output });
        if (!Number.isSafeInteger(response?.data?.id) || response.data.id <= 0) throw new CopilotEvidencePublicationError('provider.contract-invalid');
        this.live.set(key, { id: response.data.id, externalId: check.externalId, progress });
    }

    async retireLiveReviews(owner: string, repo: string, token: string, conclusion: 'neutral' | 'failure' = 'neutral'): Promise<void> {
        if (!this.live.size) return;
        const checks = this.client.getClient(token).rest.checks;
        for (const [key, check] of this.live) {
            if (!key.startsWith(`${owner}/${repo}:`)) continue;
            await checks.update?.({ owner, repo, check_run_id: check.id, status: 'completed', conclusion });
            this.live.delete(key);
        }
    }

    async deferReview(headSha: string, owner: string, repository: string, token: string, writerRunUrl: string): Promise<void> {
        const existing = this.live.get(this.liveScope(owner, repository, headSha));
        if (!existing?.progress || !/^https:\/\/[^\s]+\/actions\/runs\/[1-9]\d*$/u.test(writerRunUrl)) {
            throw new CopilotEvidencePublicationError('provider.contract-invalid');
        }
        const checks = this.client.getClient(token).rest.checks;
        if (!checks.update) throw new CopilotEvidencePublicationError('provider.contract-invalid');
        await checks.update({ owner, repo: repository, check_run_id: existing.id,
            output: { title: 'Bugbot status publication pending',
                summary: `Analysis complete. The [trusted status writer](${writerRunUrl}) is publishing this head. Approval awaits its exact result.`,
                text: existing.progress } });
    }

    async publish(evidence: CopilotEvidence, owner: string, repository: string, token: string): Promise<void> {
        try {
            const checks = this.client.getClient(token).rest.checks;
            const key = this.liveScope(owner, repository, evidence.headSha);
            const existing = evidence.name === 'Copilot / Review' ? this.live.get(key) : undefined;
            if (existing !== undefined && checks.update) {
                await checks.update({ owner, repo: repository, check_run_id: existing.id, status: 'completed',
                    conclusion: evidence.conclusion, output: { title: evidence.title, summary: evidence.summary,
                        ...(existing.progress ? { text: existing.progress } : {}) } });
                this.live.delete(key);
                await this.publishVerificationArtifact(existing.id, evidence);
                return;
            }
            const response = await checks.create({
                owner,
                repo: repository,
                name: evidence.name,
                head_sha: evidence.headSha,
                status: 'completed',
                conclusion: evidence.conclusion,
                output: { title: evidence.title, summary: evidence.summary },
            });
            if (!Number.isSafeInteger(response?.data?.id) || response.data.id <= 0) {
                throw new CopilotEvidencePublicationError('provider.contract-invalid');
            }
            await this.publishVerificationArtifact(response.data.id, evidence);
        } catch (error) {
            throw copilotEvidenceProviderFailure(error, token);
        }
    }

    private async publishVerificationArtifact(checkRunId: number, evidence: CopilotEvidence): Promise<void> {
        if (!evidence.verification) return;
        if (!this.verificationArtifacts) throw new CopilotEvidencePublicationError('provider.contract-invalid');
        await this.verificationArtifacts.publish(checkRunId, evidence.verification);
    }
}
