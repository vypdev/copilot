import { getOctokit } from '@actions/github';
import { buildBugbotProgressCheckMarker } from '../../../application/policies/bugbot_progress_check_observation_policy';
import { encodeBugbotDeferredStatusCardHandoff, type BugbotDeferredStatusCardHandoff } from '../../../application/policies/bugbot_deferred_status_card_handoff_policy';
import { readDeferredAcknowledgmentRuntime, runGithubBugbotDeferredStatusCardAcknowledgment, settleBugbotMissingDeferredHandoff,
    type DeferredStatusCardAcknowledgmentInput } from '../github_bugbot_deferred_status_card_acknowledgment';
import { createGithubBugbotVerificationArtifacts } from '../github_bugbot_verification_artifact';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn() }));
const publishArtifact = jest.fn();
jest.mock('../github_bugbot_verification_artifact', () => ({
    createGithubBugbotVerificationArtifacts: jest.fn(() => ({ publish: publishArtifact })),
}));

const base = 'b'.repeat(40);
const baseRef = 'c'.repeat(40);
const head = 'd'.repeat(40);
const writerTitle = `Bugbot status · PR 9 · ${'a'.repeat(64)}`;
const externalId = `bugbot:9:${base}:${head}:default:11:1`;
const runUrl = 'https://github.com/org/repo/actions/runs/11/attempts/1';
const trustedWorkflow = 'jobs:\n  copilot-pull-requests:\n    steps:\n      - id: copilot\n        uses: vypdev/copilot@v3\n';
const unpublishedWorkflow = trustedWorkflow.replace('@v3', '@v2');
const workflowFile = (content: string) => ({ data: { type: 'file', encoding: 'base64',
    content: Buffer.from(content).toString('base64') } });
const progress = buildBugbotProgressCheckMarker({
    stage: 'finished', outcome: 'no-findings', headSha: head, baseSha: base, baseRefSha: baseRef,
    pullNumber: 9, elapsedMs: 1, observedAt: '2026-12-13T00:00:00.000Z', sequence: 1,
}, externalId)!;
const handoff = (): BugbotDeferredStatusCardHandoff => ({
    version: 1, repositoryId: 7, pullNumber: 9, sourceRunId: 11, sourceAttempt: 1,
    writerRunId: 12, writerTitle, baseSha: base, baseRefSha: baseRef, headSha: head,
    policyDigest: 'default', evidence: { name: 'Copilot / Review', headSha: head, conclusion: 'success',
        title: 'Review complete', summary: 'Current review.' },
});
const input = (): DeferredStatusCardAcknowledgmentInput => ({ owner: 'org', repository: 'repo', repositoryId: 7,
    event: 'pull_request', runId: 11, attempt: 1, sourceJobResult: 'success',
    encoded: encodeBugbotDeferredStatusCardHandoff(handoff())!, token: 'github-token', serverUrl: 'https://github.com' });

function fixture() {
    const sourceRun = { id: 11, repository: { id: 7 }, run_attempt: 1, event: 'pull_request',
        path: '.github/workflows/copilot_pull_request.yml', status: 'in_progress' };
    const writer = { id: 12, repository: { id: 7 }, path: '.github/workflows/copilot_bugbot_status_card.yml',
        event: 'workflow_dispatch', head_branch: 'master', run_attempt: 1, display_title: writerTitle,
        status: 'completed', conclusion: 'success', head_sha: 'e'.repeat(40) };
    const pull = { state: 'open', base: { sha: base, ref: 'develop', repo: { id: 7 } },
        head: { sha: head, repo: { id: 7 } } };
    const check = { id: 31, name: 'Copilot / Review', head_sha: head, external_id: externalId,
        details_url: runUrl, status: 'in_progress', app: { slug: 'github-actions' }, output: { summary: progress } };
    const job = { id: 41, name: 'Publish Bugbot status card', head_sha: writer.head_sha,
        conclusion: 'success', steps: [{ name: 'Publish canonical comment', conclusion: 'success' }] };
    const api = { rest: {
        repos: { get: jest.fn().mockResolvedValue({ data: { id: 7, default_branch: 'master' } }),
            getContent: jest.fn().mockResolvedValue(workflowFile(trustedWorkflow)) },
        pulls: { get: jest.fn().mockImplementation(async () => ({ data: pull })) },
        git: { getRef: jest.fn().mockResolvedValue({ data: { ref: 'refs/heads/develop', object: { sha: baseRef, type: 'commit' } } }) },
        actions: { getWorkflowRun: jest.fn().mockImplementation(async ({ run_id }: { run_id: number }) =>
            ({ data: run_id === 11 ? sourceRun : writer })),
        listJobsForWorkflowRun: jest.fn().mockResolvedValue({ data: { total_count: 1, jobs: [job] } }) },
        checks: { listForRef: jest.fn().mockResolvedValue({ data: { total_count: 1, check_runs: [check] } }),
            update: jest.fn().mockResolvedValue({}) },
    } };
    (getOctokit as jest.Mock).mockReturnValue(api);
    return { api, sourceRun, writer, pull, check, job };
}

beforeEach(() => { jest.clearAllMocks(); publishArtifact.mockResolvedValue(undefined); });

describe('deferred status card acknowledgment', () => {
    it('concludes the original Check only after the exact successful writer job and step', async () => {
        const f = fixture();
        await runGithubBugbotDeferredStatusCardAcknowledgment(input());
        expect(f.api.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(1);
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31,
            status: 'completed', conclusion: 'success', output: expect.objectContaining({ text: progress }) }));
        expect(publishArtifact).not.toHaveBeenCalled();
        expect(f.api.rest.repos.getContent).not.toHaveBeenCalled();
    });

    it('keeps the Check pending while the writer is queued', async () => {
        const f = fixture();
        const queued = { ...f.writer, status: 'queued', conclusion: null };
        f.api.rest.actions.getWorkflowRun.mockImplementationOnce(async () => ({ data: f.sourceRun }))
            .mockImplementationOnce(async () => ({ data: queued }))
            .mockImplementationOnce(async () => ({ data: f.writer }));
        const pause = jest.fn().mockImplementation(async () => {
            expect(f.api.rest.checks.update).not.toHaveBeenCalled();
            expect(publishArtifact).not.toHaveBeenCalled();
        });
        await runGithubBugbotDeferredStatusCardAcknowledgment(input(), () => 0, pause);
        expect(pause).toHaveBeenCalledTimes(1);
        expect(f.api.rest.checks.update).toHaveBeenCalledTimes(1);
    });

    it('uses the bounded real polling timer without concluding during a queued writer', async () => {
        jest.useFakeTimers();
        try {
            const f = fixture();
            const queued = { ...f.writer, status: 'queued', conclusion: null };
            f.api.rest.actions.getWorkflowRun.mockImplementationOnce(async () => ({ data: f.sourceRun }))
                .mockImplementationOnce(async () => ({ data: queued }))
                .mockImplementationOnce(async () => ({ data: f.writer }));
            const pending = runGithubBugbotDeferredStatusCardAcknowledgment(input());
            await jest.advanceTimersByTimeAsync(15_000);
            await pending;
            expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
        } finally {
            jest.useRealTimers();
        }
    });

    it('waits for accepted writer run visibility without another dispatch', async () => {
        const f = fixture();
        f.api.rest.actions.getWorkflowRun.mockImplementationOnce(async () => ({ data: f.sourceRun }))
            .mockImplementationOnce(async () => { throw { status: 404 }; })
            .mockImplementationOnce(async () => ({ data: f.writer }));
        const pause = jest.fn().mockResolvedValue(undefined);
        await runGithubBugbotDeferredStatusCardAcknowledgment(input(), () => 0, pause);
        expect(pause).toHaveBeenCalledTimes(1);
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
    });

    it('waits for the completed writer job listing to become visible', async () => {
        const f = fixture();
        f.api.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 0, jobs: [] } });
        const pause = jest.fn().mockResolvedValue(undefined);
        await runGithubBugbotDeferredStatusCardAcknowledgment(input(), () => 0, pause);
        expect(pause).toHaveBeenCalledTimes(1);
        expect(f.api.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(2);
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
    });

    it('fails the original Check when the writer remains queued beyond the finite safety bound', async () => {
        const f = fixture();
        Object.assign(f.writer, { status: 'queued', conclusion: null });
        let time = 0;
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input(), () => time,
            async () => { time += 91 * 60_000; })).rejects.toMatchObject({ code: 'workflow.status-card-writer-queued' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
    });

    it('accepts the authenticated issue-comment recheck route on the same PR head', async () => {
        const f = fixture();
        f.sourceRun.event = 'issue_comment';
        f.sourceRun.path = '.github/workflows/copilot_issue_comment.yml';
        await runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), event: 'issue_comment' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
    });

    it('accepts the authenticated review-comment route on the same PR head', async () => {
        const f = fixture();
        f.sourceRun.event = 'pull_request_review_comment';
        f.sourceRun.path = '.github/workflows/copilot_pull_request_comment.yml';
        await runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), event: 'pull_request_review_comment' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
    });

    it('reconciles the original producer Check when only the acknowledgment job is rerun', async () => {
        const f = fixture();
        f.sourceRun.run_attempt = 2;
        await runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), attempt: 2 });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({
            check_run_id: 31, conclusion: 'success',
        }));
    });

    it('fails the original Check if the analysis job did not succeed', async () => {
        const f = fixture();
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), sourceJobResult: 'failure' }))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
        expect(f.api.rest.actions.listJobsForWorkflowRun).not.toHaveBeenCalled();
    });

    it.each([
        ['target branch differs from default', (ref: string) => ref === base ? unpublishedWorkflow : trustedWorkflow,
            'target branch Review workflow differs'],
        ['candidate changes protected workflow', (ref: string) => ref === head ? unpublishedWorkflow : trustedWorkflow,
            'PR changes the protected Review workflow'],
        ['published Action is unavailable', () => unpublishedWorkflow,
            'does not select exactly one published Copilot Action step'],
    ])('names the observed native source predicate when the writer fails: %s', async (_label, content, message) => {
        const f = fixture();
        f.writer.conclusion = 'failure';
        f.api.rest.repos.getContent.mockImplementation(async ({ ref }: { ref: string }) => workflowFile(content(ref)));
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input())).rejects.toMatchObject({
            code: 'workflow.status-card-source-unverified', message: expect.stringContaining(message),
        });
        expect(f.api.rest.repos.getContent).toHaveBeenCalledTimes(3);
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure',
            output: expect.objectContaining({ summary: expect.stringContaining(message) }) }));
        expect(publishArtifact).not.toHaveBeenCalled();
    });

    it('links the exact failed writer when workflow files cannot be observed', async () => {
        const f = fixture();
        f.writer.conclusion = 'failure';
        f.api.rest.repos.getContent.mockRejectedValue(new Error('read unavailable'));
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input())).rejects.toMatchObject({
            code: 'workflow.status-card-publication-failed',
            message: expect.stringContaining('/actions/runs/12/attempts/1'),
        });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
        expect(publishArtifact).not.toHaveBeenCalled();
    });

    it('does not infer a source mismatch from an invalid workflow file response', async () => {
        const f = fixture();
        f.writer.conclusion = 'failure';
        f.api.rest.repos.getContent.mockResolvedValue({ data: { type: 'dir', content: trustedWorkflow } });
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input())).rejects.toMatchObject({
            code: 'workflow.status-card-publication-failed',
            message: expect.stringContaining('/actions/runs/12/attempts/1'),
        });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
        expect(publishArtifact).not.toHaveBeenCalled();
    });

    it('links a failed comment-source writer without classifying native PR workflow bytes', async () => {
        const f = fixture();
        f.writer.conclusion = 'failure';
        f.sourceRun.event = 'issue_comment';
        f.sourceRun.path = '.github/workflows/copilot_issue_comment.yml';
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), event: 'issue_comment' }))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed',
                message: expect.stringContaining('/actions/runs/12/attempts/1') });
        expect(f.api.rest.repos.getContent).not.toHaveBeenCalled();
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
        expect(publishArtifact).not.toHaveBeenCalled();
    });

    it('does not diagnose a failed writer from a PR comparison that moved afterward', async () => {
        const f = fixture();
        f.writer.conclusion = 'failure';
        f.api.rest.pulls.get.mockResolvedValueOnce({ data: f.pull }).mockResolvedValueOnce({ data: {
            ...f.pull, head: { ...f.pull.head, sha: 'e'.repeat(40) },
        } });
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input())).rejects.toMatchObject({
            code: 'workflow.status-card-source-unverified', message: expect.stringContaining('base or head changed'),
        });
        expect(f.api.rest.repos.getContent).not.toHaveBeenCalled();
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'neutral' }));
        expect(publishArtifact).not.toHaveBeenCalled();
    });

    it.each([
        ['writer failure', (f: ReturnType<typeof fixture>) => { f.writer.conclusion = 'failure'; }],
        ['foreign writer repository', (f: ReturnType<typeof fixture>) => { f.writer.repository.id = 8; }],
        ['missing publication step', (f: ReturnType<typeof fixture>) => { f.job.steps = []; }],
        ['stale PR head', (f: ReturnType<typeof fixture>) => { f.pull.head.sha = 'e'.repeat(40); }],
        ['foreign source run', (f: ReturnType<typeof fixture>) => { f.sourceRun.repository.id = 8; }],
        ['closed PR', (f: ReturnType<typeof fixture>) => { f.pull.state = 'closed'; }],
        ['foreign PR base', (f: ReturnType<typeof fixture>) => { f.pull.base.repo.id = 8; }],
        ['foreign PR head', (f: ReturnType<typeof fixture>) => { f.pull.head.repo.id = 8; }],
        ['invalid base ref', (f: ReturnType<typeof fixture>) => {
            f.api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/elsewhere', object: { sha: baseRef, type: 'commit' } } });
        }],
        ['noncommit base ref', (f: ReturnType<typeof fixture>) => {
            f.api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/develop', object: { sha: baseRef, type: 'tag' } } });
        }],
        ['stale base ref', (f: ReturnType<typeof fixture>) => {
            f.api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/develop', object: { sha: 'e'.repeat(40), type: 'commit' } } });
        }],
        ['settled Review Check', (f: ReturnType<typeof fixture>) => { f.check.status = 'completed'; }],
        ['wrong Review Check identity', (f: ReturnType<typeof fixture>) => { f.check.external_id = 'unrelated'; }],
        ['wrong Review Check app', (f: ReturnType<typeof fixture>) => { f.check.app.slug = 'other'; }],
        ['wrong Review Check run', (f: ReturnType<typeof fixture>) => { f.check.details_url = 'https://github.com/elsewhere'; }],
        ['wrong source attempt', (f: ReturnType<typeof fixture>) => { f.sourceRun.run_attempt = 2; }],
        ['wrong source route', (f: ReturnType<typeof fixture>) => { f.sourceRun.path = 'unrelated.yml'; }],
        ['completed source run', (f: ReturnType<typeof fixture>) => { f.sourceRun.status = 'completed'; }],
        ['wrong writer title', (f: ReturnType<typeof fixture>) => { f.writer.display_title = 'unrelated'; }],
        ['missing writer state', (f: ReturnType<typeof fixture>) => { Object.assign(f.writer, { status: null, conclusion: null }); }],
        ['wrong writer route', (f: ReturnType<typeof fixture>) => { f.writer.path = 'unrelated.yml'; }],
        ['wrong writer attempt', (f: ReturnType<typeof fixture>) => { f.writer.run_attempt = 2; }],
        ['wrong writer branch', (f: ReturnType<typeof fixture>) => { f.writer.head_branch = 'develop'; }],
        ['wrong writer job name', (f: ReturnType<typeof fixture>) => { f.job.name = 'unrelated'; }],
        ['wrong writer job head', (f: ReturnType<typeof fixture>) => { f.job.head_sha = head; }],
        ['failed writer job', (f: ReturnType<typeof fixture>) => { f.job.conclusion = 'failure'; }],
    ])('fails closed for %s', async (_name, mutate) => {
        const f = fixture();
        mutate(f);
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input())).rejects.toBeDefined();
        expect(f.api.rest.checks.update.mock.calls.some(([request]) => request.conclusion === 'success')).toBe(false);
        expect(publishArtifact).not.toHaveBeenCalled();
    });

    it('uploads a same-run verification artifact before completing the Check', async () => {
        const f = fixture();
        const value = handoff();
        const verification = { runId: 11, attempt: 1, receipt: '<!-- copilot-bugbot-verification:v1 receipt -->' };
        const withReceipt = { ...value, evidence: { ...value.evidence,
            summary: `Current review.\n\n${verification.receipt}`, verification } };
        const request = { ...input(), encoded: encodeBugbotDeferredStatusCardHandoff(withReceipt)! };
        publishArtifact.mockImplementation(async () => {
            expect(f.api.rest.checks.update).not.toHaveBeenCalled();
        });
        await runGithubBugbotDeferredStatusCardAcknowledgment(request);
        expect(publishArtifact).toHaveBeenCalledWith(31, withReceipt.evidence.verification);
        expect(createGithubBugbotVerificationArtifacts).toHaveBeenCalledWith();
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
    });

    it('fails and settles the Check when an acknowledgment-only rerun cannot qualify the original verification receipt', async () => {
        const f = fixture();
        f.sourceRun.run_attempt = 2;
        const value = handoff();
        const verification = { runId: 11, attempt: 1, receipt: '<!-- copilot-bugbot-verification:v1 receipt -->' };
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), attempt: 2,
            encoded: encodeBugbotDeferredStatusCardHandoff({ ...value, evidence: { ...value.evidence,
                summary: `Current review.\n\n${verification.receipt}`, verification } })! }))
            .rejects.toMatchObject({ code: 'workflow.status-card-verification-receipt-stale',
                message: expect.stringContaining('Rerun the complete Review workflow') });
        expect(createGithubBugbotVerificationArtifacts).not.toHaveBeenCalled();
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({
            check_run_id: 31, conclusion: 'failure',
        }));
    });

    it('fails and leaves no success Check if artifact publication fails', async () => {
        const f = fixture();
        const value = handoff();
        const verification = { runId: 11, attempt: 1, receipt: '<!-- copilot-bugbot-verification:v1 receipt -->' };
        const withReceipt = { ...value, evidence: { ...value.evidence,
            summary: `Current review.\n\n${verification.receipt}`, verification } };
        publishArtifact.mockRejectedValue(new Error('artifact unavailable'));
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(),
            encoded: encodeBugbotDeferredStatusCardHandoff(withReceipt)! })).rejects.toBeDefined();
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
    });

    it('closes a live same-attempt Check when the job handoff is missing', async () => {
        const f = fixture();
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff(request, 9)).rejects.toMatchObject({
            code: 'workflow.status-card-publication-failed',
        });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({
            check_run_id: 31, conclusion: 'failure',
        }));
    });

    it('settles the source Check after the PR head advances before handoff recovery', async () => {
        const f = fixture();
        f.pull.head.sha = 'e'.repeat(40);
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff(request, 9, head)).rejects.toMatchObject({
            code: 'workflow.status-card-publication-failed',
        });
        expect(f.api.rest.checks.listForRef).toHaveBeenCalledWith(expect.objectContaining({ ref: head }));
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31 }));
    });

    it('uses the producer head and attempt after an acknowledgment-only rerun with no handoff', async () => {
        const f = fixture();
        f.pull.head.sha = 'e'.repeat(40);
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff({ ...request, attempt: 2, sourceHead: head }, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31 }));
    });

    it('settles the original comment Review Check using its head captured before interrupted analysis', async () => {
        const f = fixture();
        f.pull.head.sha = 'e'.repeat(40);
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff({ ...request, event: 'issue_comment', sourceHead: head }, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(f.api.rest.checks.listForRef).toHaveBeenCalledWith(expect.objectContaining({ ref: head }));
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31 }));
    });

    it('prefers the selected review head over a stale review-comment webhook head', async () => {
        const f = fixture();
        f.pull.head.sha = head;
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff({ ...request,
            event: 'pull_request_review_comment', sourceHead: head }, 9, 'e'.repeat(40)))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(f.api.rest.checks.listForRef).toHaveBeenCalledWith(expect.objectContaining({ ref: head }));
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31 }));
    });

    it('settles a missing-handoff Review Check with SHA-256 base and head object IDs', async () => {
        const f = fixture();
        const base256 = 'b'.repeat(64);
        const head256 = 'd'.repeat(64);
        f.pull.base.sha = base256;
        f.pull.head.sha = head256;
        f.check.head_sha = head256;
        f.check.external_id = `bugbot:9:${base256}:${head256}:default:11:1`;
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff({ ...request, sourceHead: head256 }, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(f.api.rest.checks.listForRef).toHaveBeenCalledWith(expect.objectContaining({ ref: head256 }));
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31 }));
    });

    it('does not create a failure Check for a comment without live review evidence', async () => {
        const f = fixture();
        f.api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 0, check_runs: [] } });
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff(request, 9)).resolves.toBeUndefined();
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });

    it.each([
        { repositoryId: 8 }, { runId: 13 }, { attempt: 0 }, { event: 'pull_request_review' },
        { serverUrl: 'http://github.com' }, { encoded: 'invalid' },
    ])('rejects invalid handoff runtime identity %j before any provider call', async patch => {
        fixture();
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment({ ...input(), ...patch }))
            .rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(getOctokit).not.toHaveBeenCalled();
    });

    it('reports a provider failure while reading the writer without authorizing the Check', async () => {
        const f = fixture();
        f.api.rest.actions.getWorkflowRun.mockImplementation(async ({ run_id }: { run_id: number }) => {
            if (run_id === 11) return { data: f.sourceRun };
            throw { status: 503 };
        });
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input()))
            .rejects.toMatchObject({ code: 'provider.unavailable' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
    });

    it('reports a provider failure while reading the exact writer job without authorizing the Check', async () => {
        const f = fixture();
        f.api.rest.actions.listJobsForWorkflowRun.mockRejectedValue({ status: 503 });
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input()))
            .rejects.toMatchObject({ code: 'provider.unavailable' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
        expect(f.api.rest.checks.update).not.toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'success' }));
    });

    it('bounds writer visibility and job visibility independently', async () => {
        const f = fixture();
        f.api.rest.actions.getWorkflowRun.mockImplementation(async ({ run_id }: { run_id: number }) => {
            if (run_id === 11) return { data: f.sourceRun };
            throw { status: 404 };
        });
        let time = 0;
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input(), () => time,
            async () => { time += 91 * 60_000; })).rejects.toMatchObject({ code: 'workflow.status-card-writer-queued' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));

        jest.clearAllMocks();
        const g = fixture();
        g.api.rest.actions.listJobsForWorkflowRun.mockRejectedValue({ status: 404 });
        time = 0;
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input(), () => time,
            async () => { time += 3 * 60_000; })).rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(g.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ conclusion: 'failure' }));
    });

    it('reads the exact job handoff runtime and rejects incomplete values', () => {
        expect(readDeferredAcknowledgmentRuntime({ GITHUB_RUN_ID: '11', GITHUB_RUN_ATTEMPT: '1',
            COPILOT_BUGBOT_STATUS_CARD_HANDOFF: '', COPILOT_BUGBOT_SOURCE_JOB_RESULT: 'success',
            GITHUB_SERVER_URL: 'https://github.com' })).toEqual({ runId: 11, attempt: 1,
            encoded: '', sourceJobResult: 'success', serverUrl: 'https://github.com' });
        expect(readDeferredAcknowledgmentRuntime({ GITHUB_RUN_ID: '11', GITHUB_RUN_ATTEMPT: '2',
            COPILOT_BUGBOT_STATUS_CARD_HANDOFF: '', COPILOT_BUGBOT_STATUS_CARD_HEAD: head,
            COPILOT_BUGBOT_SOURCE_JOB_RESULT: 'success', GITHUB_SERVER_URL: 'https://github.com' }))
            .toMatchObject({ runId: 11, attempt: 2, sourceHead: head });
        expect(readDeferredAcknowledgmentRuntime({ GITHUB_RUN_ID: 'no', GITHUB_RUN_ATTEMPT: '1',
            COPILOT_BUGBOT_STATUS_CARD_HANDOFF: '', COPILOT_BUGBOT_SOURCE_JOB_RESULT: 'success',
            GITHUB_SERVER_URL: 'https://github.com' })).toBeUndefined();
        expect(readDeferredAcknowledgmentRuntime({ GITHUB_RUN_ID: '11', GITHUB_RUN_ATTEMPT: '1' })).toBeUndefined();
    });

    it('fails the original Check when its exact progress marker is absent', async () => {
        const f = fixture();
        f.check.output.summary = 'not a progress marker';
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input()))
            .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({
            conclusion: 'failure', output: expect.not.objectContaining({ text: expect.anything() }),
        }));
    });

    it('rejects an incomplete Review Check inventory before writer inspection', async () => {
        const f = fixture();
        f.api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [] } });
        await expect(runGithubBugbotDeferredStatusCardAcknowledgment(input()))
            .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
        expect(f.api.rest.actions.listJobsForWorkflowRun).not.toHaveBeenCalled();
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });

    it('does not inspect a missing handoff without a PR number or for a foreign PR', async () => {
        const f = fixture();
        const { encoded: _encoded, ...request } = input();
        await settleBugbotMissingDeferredHandoff(request, undefined);
        expect(getOctokit).not.toHaveBeenCalled();
        f.pull.base.repo.id = 8;
        await settleBugbotMissingDeferredHandoff(request, 9);
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });

    it('fails closed for an invalid current PR head or incomplete Check inventory after lost handoff', async () => {
        const f = fixture();
        const { encoded: _encoded, ...request } = input();
        f.pull.head.sha = 'not-a-sha';
        await expect(settleBugbotMissingDeferredHandoff(request, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
        f.pull.head.sha = head;
        f.api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [] } });
        await expect(settleBugbotMissingDeferredHandoff(request, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });

    it('does not settle a missing handoff when the captured source head is malformed', async () => {
        const f = fixture();
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff({ ...request, sourceHead: 'not-a-sha' }, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
        expect(f.api.rest.checks.listForRef).not.toHaveBeenCalled();
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });

    it('does not settle a Check whose external identity cannot be authenticated', async () => {
        const f = fixture();
        f.check.external_id = 'unrelated-review';
        const { encoded: _encoded, ...request } = input();
        await expect(settleBugbotMissingDeferredHandoff(request, 9)).resolves.toBeUndefined();
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });

    it('accepts the exact GitHub Check details URL and rejects duplicate same-attempt Checks', async () => {
        const f = fixture();
        const { encoded: _encoded, ...request } = input();
        f.check.details_url = 'https://github.com/org/repo/runs/31';
        await expect(settleBugbotMissingDeferredHandoff(request, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-publication-failed' });
        expect(f.api.rest.checks.update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 31 }));
        f.api.rest.checks.update.mockClear();
        f.api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2,
            check_runs: [f.check, { ...f.check, id: 32, details_url: 'https://github.com/org/repo/runs/32' }] } });
        await expect(settleBugbotMissingDeferredHandoff(request, 9))
            .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
        expect(f.api.rest.checks.update).not.toHaveBeenCalled();
    });
});
