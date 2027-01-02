import { runGithubBugbotStatusCardWorkflow } from '../github_bugbot_status_card_workflow';
import { encodeGithubBugbotStatusCardHandoff, githubBugbotStatusCardOperation } from '../github_bugbot_status_card_handoff';
import { buildBugbotProgressCheckMarker } from '../../../application/policies/bugbot_progress_check_observation_policy';
import { buildBugbotActionableReviewMarker } from '../../../application/policies/bugbot_actionable_review_marker_policy';
import { buildBugbotReviewProjection } from '../../../domain/bugbot/review_projection';
import { renderBugbotStatusCard } from '../../../application/policies/bugbot_review_presentation_policy';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSON_SCHEMA, load } from 'js-yaml';

const mockApi = { rest: {
    repos: { get: jest.fn(), getContent: jest.fn() },
    users: { getAuthenticated: jest.fn() },
    actions: { getWorkflowRun: jest.fn(), listWorkflowRuns: jest.fn(), listJobsForWorkflowRun: jest.fn() },
    checks: { listForRef: jest.fn() },
} };
const mockCurrent = jest.fn();
const mockIssueComments = jest.fn();
const mockAdd = jest.fn();
const mockUpdate = jest.fn();
const mockPublishReceipt = jest.fn().mockResolvedValue(undefined);
const mockReadNativeReview = jest.fn();
jest.mock('@actions/github', () => ({ getOctokit: () => mockApi }));
jest.mock('../github_bugbot_status_card_observation', () => {
    const actual = jest.requireActual('../github_bugbot_status_card_observation');
    return { ...actual, readNativeBugbotStatusCardReview: (...args: unknown[]) => mockReadNativeReview(...args) };
});
jest.mock('../github_bugbot_status_card_review_receipt', () => ({
    publishGithubBugbotStatusCardReviewReceipt: (...args: unknown[]) => mockPublishReceipt(...args),
}));
jest.mock('../../../data/repository/pull_request/pull_request_lifecycle_repository', () => ({
    PullRequestLifecycleRepository: class { getBugbotSourceBoundPullRequestIdentity = mockCurrent; },
}));
jest.mock('../../composition/bugbot_composition_root', () => ({
    createBugbotCompositionRoot: () => ({
        scm: { context: { listIssueComments: mockIssueComments }, reconciliation: { presentation: {
            comments: { addComment: mockAdd, updateComment: mockUpdate },
        } } },
    }),
}));

const source = { repositoryId: 19, pullNumber: 11, base: 'a'.repeat(40), baseRef: 'b'.repeat(40),
    head: 'c'.repeat(40), policy: 'default' };
const trustedWorkflow = 'jobs:\n  copilot-pull-requests:\n    steps:\n      - id: copilot\n        uses: vypdev/copilot@v3\n';
const workflowFile = (content: string) => ({ type: 'file', encoding: 'base64',
    content: Buffer.from(content).toString('base64') });
const identity = { number: source.pullNumber, baseSha: source.base, baseRefSha: source.baseRef, baseRef: 'develop', headSha: source.head,
    baseRepository: { id: 19, owner: 'vypdev', name: 'copilot' },
    headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', state: 'open' };
const url = 'https://github.com/vypdev/copilot';
const runUrl = url + '/actions/runs/23/attempts/2';
const runRef = 'vypdev/copilot/.github/workflows/copilot_bugbot_status_card.yml@refs/heads/develop';
const run = {
    id: 23, run_attempt: 2, path: '.github/workflows/copilot_pull_request.yml', event: 'pull_request',
    head_sha: source.head,
    status: 'in_progress', created_at: '2026-11-18T04:20:00Z', repository: { id: 19 }, head_repository: { id: 19 },
    pull_requests: [{ number: 11, head: { sha: source.head, repo: { id: 19 } }, base: { sha: source.base, repo: { id: 19 } } }],
};
const nativeJobs = [
    { id: 41, name: 'Copilot - Pull Request', head_sha: source.head, run_attempt: 2,
        status: 'completed', conclusion: 'success' },
    { id: 42, name: 'Acknowledge Bugbot status card', head_sha: source.head, run_attempt: 2,
        status: 'in_progress', conclusion: null },
];
const guardedGateJob = { id: 43, name: 'Copilot / Guarded Merge Gate', head_sha: source.head,
    run_attempt: 2, status: 'queued', conclusion: null };
const externalId = ['bugbot', source.pullNumber, source.base, source.head, source.policy, 23, 2].join(':');
const summary = buildBugbotProgressCheckMarker({
    stage: 'analyzing', headSha: source.head, baseSha: source.base, baseRefSha: source.baseRef,
    pullNumber: source.pullNumber, elapsedMs: 250000, observedAt: '2026-11-18T04:25:00.000Z', sequence: 8,
    partitions: { completed: 18, total: 50 },
}, externalId);
const nativeReviewCheck = { id: 38, name: 'Copilot / Review', head_sha: source.head,
    external_id: externalId, details_url: runUrl, status: 'in_progress',
    app: { slug: 'github-actions' }, output: { summary } };
const actionableMarker = buildBugbotActionableReviewMarker({ repositoryId: source.repositoryId,
    pullNumber: source.pullNumber, baseSha: source.base, runId: 23, attempt: 2 }, source.head, 1)!;
const completedFindingCheck = { ...nativeReviewCheck, status: 'completed', conclusion: 'failure',
    output: { summary: actionableMarker } };
const oldBody = renderBugbotStatusCard(buildBugbotReviewProjection({
    pullRequestNumber: source.pullNumber, analyzedHeadSha: source.base, verifiedHeadSha: source.base,
    findings: [], coverage: { status: 'complete', sources: [] },
}), 'en-US', { pullRequestUrl: url + '/pull/11', commitUrl: url + '/commit/' + source.base });
const base = { owner: 'vypdev', repository: 'copilot', event: 'workflow_dispatch', ref: 'refs/heads/develop',
    workflowRef: runRef, actor: 'vypbot', token: 'test-writer', evidenceToken: 'test-reader', server: 'https://github.com',
    locale: 'en-US', policy: 'default', developmentBranch: 'develop' };
const progress = { source, runId: 23, attempt: 2, kind: 'progress' as const };
const verifiedBody = renderBugbotStatusCard(buildBugbotReviewProjection({
    pullRequestNumber: source.pullNumber, analyzedHeadSha: source.head, verifiedHeadSha: source.head,
    findings: [], coverage: { status: 'complete', sources: [] },
}), 'en-US', { pullRequestUrl: url + '/pull/11', commitUrl: url + '/commit/' + source.head });
const previousOrderedCard = () => {
    const previousSource = createHash('sha256').update([source.repositoryId, source.pullNumber,
        source.base, source.baseRef, source.head, source.policy, 22, 1].join(':')).digest('hex');
    return verifiedBody + '\n\n<!-- copilot-bugbot-card-terminal schema="2" source="'
        + previousSource + '" created="' + Date.parse('2026-11-18T04:15:00Z')
        + '" run="22" attempt="1" -->';
};
const terminal = { source, runId: 23, attempt: 2, kind: 'analysis-result' as const, verifiedBody };
const findingBody = renderBugbotStatusCard(buildBugbotReviewProjection({
    pullRequestNumber: source.pullNumber, analyzedHeadSha: source.head, verifiedHeadSha: source.head,
    findings: [{ id: 'public-synthetic-finding', state: 'open', title: 'Synthetic finding' }],
    coverage: { status: 'complete', sources: [] },
}), 'en-US', { pullRequestUrl: url + '/pull/11', commitUrl: url + '/commit/' + source.head });
const commentRun = { ...run, id: 24, run_attempt: 1, path: '.github/workflows/copilot_issue_comment.yml',
    event: 'issue_comment', head_branch: 'develop', head_sha: 'f'.repeat(40),
    status: 'completed', conclusion: 'success', pull_requests: [] };
const approvalRefreshJob = { id: 44, name: 'Refresh Approval after current-head recheck',
    head_sha: commentRun.head_sha, run_attempt: 1, status: 'queued', conclusion: null };
const commentExternalId = ['bugbot', source.pullNumber, source.base, source.head, source.policy, 24, 1].join(':');
const commentSummary = buildBugbotProgressCheckMarker({
    stage: 'analyzing', headSha: source.head, baseSha: source.base, baseRefSha: source.baseRef,
    pullNumber: source.pullNumber, elapsedMs: 250000, observedAt: '2026-11-18T04:25:00.000Z', sequence: 8,
    partitions: { completed: 18, total: 50 },
}, commentExternalId);
const commentCheck = { id: 39, name: 'Copilot / Review', head_sha: source.head,
    external_id: commentExternalId, details_url: url + '/actions/runs/24/attempts/1', status: 'in_progress',
    app: { slug: 'github-actions' }, output: { summary: commentSummary } };

function invoke(request: Parameters<typeof encodeGithubBugbotStatusCardHandoff>[0] = progress,
    overrides: Partial<typeof base> = {}) {
    const wire = encodeGithubBugbotStatusCardHandoff(request)!;
    return runGithubBugbotStatusCardWorkflow({ ...base, ...overrides, inputs: { pullNumber: wire.pull_number, work: wire.work, operation: githubBugbotStatusCardOperation(wire.work, request.kind === 'progress' ? 0 : undefined) } }, async () => {});
}

function configureCommentReview(checks: readonly unknown[], workflowRuns: readonly unknown[] = []) {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: commentRun });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: {
        total_count: workflowRuns.length, workflow_runs: workflowRuns,
    } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot', head_sha: commentRun.head_sha, run_attempt: 1 },
        { ...nativeJobs[1], name: 'copilot-issues / Acknowledge Bugbot status card',
            head_sha: commentRun.head_sha, run_attempt: 1 },
    ] } });
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: checks.length, check_runs: checks } });
}

it('passes the configured development branch through the trusted publisher workflow', () => {
    const parsed = load(readFileSync('.github/workflows/copilot_bugbot_status_card.yml', 'utf8'),
        { schema: JSON_SCHEMA }) as { jobs: { publish: { steps: { name?: string; with?: Record<string, string> }[] } } };
    const writer = parsed.jobs.publish.steps.find(step => step.name === 'Publish canonical comment');
    expect(writer?.with?.['development-branch']).toBe("${{ vars.DEVELOPMENT_BRANCH || 'develop' }}");
});

beforeEach(() => {
    jest.resetAllMocks();
    mockReadNativeReview.mockImplementation((...args: unknown[]) =>
        jest.requireActual('../github_bugbot_status_card_observation').readNativeBugbotStatusCardReview(...args));
    mockApi.rest.repos.get.mockResolvedValue({ data: { id: 19, default_branch: 'develop' } });
    mockApi.rest.repos.getContent.mockResolvedValue({ data: workflowFile(trustedWorkflow) });
    mockApi.rest.users.getAuthenticated.mockResolvedValue({ data: { login: 'vypbot' } });
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: run });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [run] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: nativeJobs } });
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [nativeReviewCheck] } });
    mockCurrent.mockResolvedValue(identity);
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' }, value: [{ id: 55, body: oldBody, user: { login: 'vypbot' } }] });
});

it('reads the authenticated native observation after admission and updates the canonical card', async () => {
    await expect(invoke()).resolves.toBe('updated');
    expect(mockApi.rest.repos.getContent).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot',
        path: '.github/workflows/copilot_pull_request.yml', ref: source.base });
    expect(mockApi.rest.repos.getContent).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot',
        path: '.github/workflows/copilot_pull_request.yml', ref: source.head });
    expect(mockApi.rest.repos.getContent).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot',
        path: '.github/workflows/copilot_pull_request.yml', ref: 'develop' });
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining('18/50 partitions validated'), { commitSha: source.head });
    expect(mockUpdate.mock.calls[0][2].endsWith(oldBody)).toBe(true);
    expect(mockAdd).not.toHaveBeenCalled();
});

it('accepts a configured development target only when its workflow matches trusted default', async () => {
    mockApi.rest.repos.get.mockResolvedValue({ data: { id: 19, default_branch: 'master' } });
    await expect(invoke(progress, { ref: 'refs/heads/master',
        workflowRef: 'vypdev/copilot/.github/workflows/copilot_bugbot_status_card.yml@refs/heads/master' }))
        .resolves.toBe('updated');
    expect(mockApi.rest.repos.getContent).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot',
        path: '.github/workflows/copilot_pull_request.yml', ref: 'master' });
});

it.each([
    ['changed workflow', trustedWorkflow + '# PR-controlled change\n'],
    ['local Action', trustedWorkflow.replace('vypdev/copilot@v3', './')],
] as const)('rejects a native PR status-card source with %s', async (_label, headWorkflow) => {
    mockApi.rest.repos.getContent.mockImplementation(({ ref }: { ref: string }) => Promise.resolve({
        data: workflowFile(ref === source.head ? headWorkflow : trustedWorkflow),
    }));
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        publicReason: expect.stringContaining('Its native run cannot attest itself'),
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a native review targeting an author-controlled same-repository base', async () => {
    mockCurrent.mockResolvedValue({ ...identity, baseRef: 'feature/attacker-base' });
    await expect(invoke(terminal)).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockApi.rest.repos.getContent).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects equal PR-controlled workflows that differ from the authoritative default', async () => {
    const attackerWorkflow = trustedWorkflow + '      - run: echo untrusted\n';
    mockApi.rest.repos.getContent.mockImplementation(({ ref }: { ref: string }) => Promise.resolve({
        data: workflowFile(ref === 'develop' ? trustedWorkflow : attackerWorkflow),
    }));
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: expect.stringContaining('target branch Review workflow differs'),
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects equal workflows without a published Copilot Action using the specific source diagnostic', async () => {
    const untrustedWorkflow = trustedWorkflow.replace('vypdev/copilot@v3', './');
    mockApi.rest.repos.getContent.mockResolvedValue({ data: workflowFile(untrustedWorkflow) });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        publicReason: expect.stringContaining('does not select exactly one published Copilot Action step'),
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('fails closed when the authoritative default workflow cannot be read', async () => {
    const original = mockApi.rest.repos.getContent.getMockImplementation()!;
    mockApi.rest.repos.getContent.mockImplementation(async (params: { ref: string }) => {
        if (params.ref === 'develop') throw new Error('fixture authority unavailable');
        return original(params);
    });
    await expect(invoke(terminal)).rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('distinguishes malformed workflow content from a candidate workflow migration', async () => {
    mockApi.rest.repos.getContent.mockResolvedValueOnce({ data: { type: 'symlink' } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        publicReason: expect.stringContaining('incomplete or invalid'),
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('keeps the native card unchanged when workflow content cannot be independently read', async () => {
    mockApi.rest.repos.getContent.mockRejectedValue(new Error('fixture API unavailable'));
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The native PR workflow content is unavailable for executable verification.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('uses the exact run endpoint when the run inventory still reports a queued state', async () => {
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1,
        workflow_runs: [{ ...run, status: 'queued' }] } });
    await expect(invoke()).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('retries a terminal run temporarily absent from the complete native inventory', async () => {
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValueOnce({ data: { total_count: 0, workflow_runs: [] } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(4);
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(verifiedBody), { commitSha: source.head });
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it('keeps the protected terminal writer failed when its exact Check receipt cannot be uploaded', async () => {
    mockPublishReceipt.mockRejectedValueOnce(new Error('upload unavailable'));
    await expect(invoke(terminal)).rejects.toThrow('upload unavailable');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('fails a published terminal handoff when the observed Review Check has no receipt ID', async () => {
    mockReadNativeReview.mockReturnValue({ state: 'active', runId: 23, attempt: 2,
        runUrl, checkDetails: summary });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-receipt-unavailable',
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('attests the exact comment recheck Check when no native PR run is active', async () => {
    configureCommentReview([commentCheck]);
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('rejects an issue-comment source that did not run on the trusted default branch', async () => {
    configureCommentReview([commentCheck]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun, head_branch: 'feature/pr' } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects an issue-comment source without a canonical workflow revision before reading Checks', async () => {
    configureCommentReview([commentCheck]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun, head_sha: undefined } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The issue-comment source did not run from the trusted default branch.',
    });
    expect(mockApi.rest.checks.listForRef).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('explains a missing exact recheck Check for optional comment progress', async () => {
    configureCommentReview([]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'in_progress', conclusion: null } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact current recheck Review Check or progress marker is unavailable.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('preserves a completed native review card when the comment recheck has no exact Check', async () => {
    configureCommentReview([], [{ ...run, status: 'completed', conclusion: 'success' }]);
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact current recheck Review Check is unavailable for terminal publication.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['.github/workflows/copilot_issue_comment.yml', 'issue_comment', 'copilot-issues'],
] as const)('preserves the card when a %s recheck has no matching PR run or exact Check', async (path, event, prefix) => {
    configureCommentReview([{ ...commentCheck, external_id: commentExternalId + ':other' }]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun, path, event } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: `${prefix} / Copilot`, head_sha: commentRun.head_sha, run_attempt: 1 },
        { ...nativeJobs[1], name: `${prefix} / Acknowledge Bugbot status card`,
            head_sha: commentRun.head_sha, run_attempt: 1 },
    ] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact current recheck Review Check is unavailable for terminal publication.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('binds the comment Check while preserving active native PR progress', async () => {
    configureCommentReview([nativeReviewCheck, commentCheck], [run]);
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockUpdate.mock.calls[0][2]).toContain('18/50 partitions validated');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('binds the comment Check after a managed PR workflow is skipped', async () => {
    const skipped = { ...run, status: 'completed', conclusion: 'skipped' };
    configureCommentReview([nativeReviewCheck, commentCheck], [skipped]);
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('waits for the recheck Check instead of borrowing a failed native Check receipt', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    configureCommentReview([nativeReviewCheck], [failed]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('binds a delayed recheck Check after a failed native Check on the same head', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    configureCommentReview([nativeReviewCheck, commentCheck], [failed]);
    mockApi.rest.checks.listForRef.mockResolvedValueOnce({ data: {
        total_count: 1, check_runs: [nativeReviewCheck],
    } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockApi.rest.checks.listForRef.mock.calls.length).toBeGreaterThan(1);
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
    expect(mockPublishReceipt).not.toHaveBeenCalledWith(source, 24, 1, 38);
});

it('uses only the trusted-default comment source for a workflow-changing PR migration review', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    configureCommentReview([nativeReviewCheck, commentCheck], [failed]);
    mockApi.rest.repos.getContent.mockImplementation(({ ref }: { ref: string }) => Promise.resolve({
        data: workflowFile(ref === source.head ? trustedWorkflow + '# candidate workflow change\n' : trustedWorkflow),
    }));

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockApi.rest.repos.getContent).not.toHaveBeenCalled();
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
    expect(mockPublishReceipt).not.toHaveBeenCalledWith(source, 24, 1, 38);
});

it('publishes the exact recheck after a failed native ACK left a finished clean analysis marker', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    const terminalSummary = buildBugbotProgressCheckMarker({
        stage: 'finished', outcome: 'no-findings', headSha: source.head, baseSha: source.base,
        baseRefSha: source.baseRef, pullNumber: source.pullNumber, elapsedMs: 250000,
        observedAt: '2026-11-18T04:25:00.000Z', sequence: 8,
    }, externalId);
    const failedNativeCheck = { ...nativeReviewCheck, status: 'completed',
        output: { summary: terminalSummary } };
    configureCommentReview([failedNativeCheck, commentCheck], [failed]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55,
        expect.stringContaining('copilot-bugbot-card-terminal schema="2"'), { commitSha: source.head });
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
    expect(mockPublishReceipt).not.toHaveBeenCalledWith(source, 24, 1, 38);
});

it('projects an active recheck progress Check instead of a failed earlier native terminal Check', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    const finishedSummary = buildBugbotProgressCheckMarker({
        stage: 'finished', outcome: 'completed', headSha: source.head, baseSha: source.base,
        baseRefSha: source.baseRef, pullNumber: source.pullNumber, elapsedMs: 250000,
        observedAt: '2026-11-18T04:25:00.000Z', sequence: 9,
    }, externalId);
    const oldNativeCheck = { ...nativeReviewCheck, status: 'completed', conclusion: 'failure',
        output: { text: finishedSummary } };
    configureCommentReview([oldNativeCheck, commentCheck], [failed]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'in_progress', conclusion: null } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55,
        expect.stringContaining('18/50 partitions validated'), { commitSha: source.head });
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('projects exact recheck progress without requiring a previous native PR run', async () => {
    configureCommentReview([commentCheck]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'in_progress', conclusion: null } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55,
        expect.stringContaining('18/50 partitions validated'), { commitSha: source.head });
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('does not borrow native progress when the exact recheck Check is foreign', async () => {
    configureCommentReview([nativeReviewCheck, { ...commentCheck, external_id: commentExternalId + ':other' }], [run]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'in_progress', conclusion: null } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact current recheck Review Check or progress marker is unavailable.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('treats a completed recheck progress wake as obsolete without reading an old native Check', async () => {
    configureCommentReview([nativeReviewCheck, commentCheck], [run]);
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('treats a recheck that completes after writer admission as obsolete without publishing', async () => {
    configureCommentReview([commentCheck]);
    const active = { ...commentRun, status: 'in_progress', conclusion: null };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValueOnce({ data: active })
        .mockResolvedValue({ data: commentRun });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('treats a clean terminal recheck Check as obsolete optional progress', async () => {
    const finishedSummary = buildBugbotProgressCheckMarker({
        stage: 'finished', outcome: 'no-findings', headSha: source.head, baseSha: source.base,
        baseRefSha: source.baseRef, pullNumber: source.pullNumber, elapsedMs: 250000,
        observedAt: '2026-11-18T04:25:00.000Z', sequence: 9,
    }, commentExternalId);
    configureCommentReview([{ ...commentCheck, output: { summary: finishedSummary } }]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'in_progress', conclusion: null } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('treats recheck progress as obsolete when a newer native review has started', async () => {
    configureCommentReview([commentCheck], [{ ...run, id: 25, created_at: '2026-11-18T04:30:00Z' }]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'in_progress', conclusion: null } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('replaces an older ordered terminal with a later exact-head recheck after native failure', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    configureCommentReview([nativeReviewCheck, commentCheck], [failed]);
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: previousOrderedCard(), user: { login: 'vypbot' } }] });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    const body = mockUpdate.mock.calls[0]?.[2] as string;
    expect(body).toContain('created="' + Date.parse(commentRun.created_at) + '" run="24" attempt="1"');
    expect(body).not.toContain('run="22" attempt="1"');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('orders a completed recheck without a matching native run by its own authenticated source', async () => {
    configureCommentReview([commentCheck], []);
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: previousOrderedCard(), user: { login: 'vypbot' } }] });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockUpdate.mock.calls[0]?.[2]).toContain('created="' + Date.parse(commentRun.created_at)
        + '" run="24" attempt="1"');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('orders a completed recheck after a skipped native run by its own authenticated source', async () => {
    configureCommentReview([commentCheck], [{ ...run, status: 'completed', conclusion: 'skipped' }]);
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: previousOrderedCard(), user: { login: 'vypbot' } }] });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockUpdate.mock.calls[0]?.[2]).toContain('created="' + Date.parse(commentRun.created_at)
        + '" run="24" attempt="1"');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('does not replace a newer ordered terminal with an older comment recheck', async () => {
    configureCommentReview([commentCheck], []);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: {
        ...commentRun, created_at: '2026-11-18T04:10:00Z',
    } });
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: previousOrderedCard(), user: { login: 'vypbot' } }] });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a completed comment recheck with invalid run creation time before changing the card', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    configureCommentReview([nativeReviewCheck, commentCheck], [failed]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun, created_at: 'invalid' } });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects an invalid comment creation time without relying on native run ordering', async () => {
    configureCommentReview([commentCheck], []);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun, created_at: 'invalid' } });
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: previousOrderedCard(), user: { login: 'vypbot' } }] });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('does not publish a finished-native recheck without its own exact live Check', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    const terminalSummary = buildBugbotProgressCheckMarker({
        stage: 'finished', outcome: 'no-findings', headSha: source.head, baseSha: source.base,
        baseRefSha: source.baseRef, pullNumber: source.pullNumber, elapsedMs: 250000,
        observedAt: '2026-11-18T04:25:00.000Z', sequence: 8,
    }, externalId);
    const failedNativeCheck = { ...nativeReviewCheck, status: 'completed',
        output: { summary: terminalSummary } };
    configureCommentReview([failedNativeCheck], [failed]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a forged recheck Check after a failed native publication', async () => {
    const failed = { ...run, status: 'completed', conclusion: 'failure' };
    configureCommentReview([nativeReviewCheck,
        { ...commentCheck, external_id: commentExternalId + ':forged' }], [failed]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['failed', 'failure'],
    ['successful', 'success'],
    ['active', null],
])('rejects a recheck superseded by a newer %s native review', async (_state, conclusion) => {
    const newer = { ...run, status: conclusion === null ? 'in_progress' : 'completed', conclusion,
        created_at: '2026-11-18T04:21:00Z' };
    configureCommentReview([nativeReviewCheck, commentCheck], [newer]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
            message: 'A newer native review superseded this comment recheck.' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('preserves a successful native card without borrowing its Check for a comment source', async () => {
    const completed = { ...run, status: 'completed', conclusion: 'success' };
    configureCommentReview([nativeReviewCheck], [completed]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('does not assign an active native Check to a comment-only card refresh', async () => {
    configureCommentReview([nativeReviewCheck], [run]);

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('waits for the exact run when only an older matching run is visible', async () => {
    const previous = { ...run, id: 22, created_at: '2026-11-18T04:18:00Z' };
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValueOnce({ data: {
        total_count: 1, workflow_runs: [previous],
    } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(4);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('explains a persistent gap behind an older visible run without publishing', async () => {
    const previous = { ...run, id: 22, created_at: '2026-11-18T04:18:00Z' };
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: {
        total_count: 1, workflow_runs: [previous],
    } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact native review run is not yet visible in the complete run inventory.',
    });
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('gives each required terminal guard a fresh bounded visibility budget', async () => {
    const missing = { data: { total_count: 0, workflow_runs: [] } };
    const visible = { data: { total_count: 1, workflow_runs: [run] } };
    for (const result of [missing, missing, missing, visible,
        missing, missing, missing, visible,
        missing, missing, missing, visible]) {
        mockApi.rest.actions.listWorkflowRuns.mockResolvedValueOnce(result);
    }
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(12);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('uses the bounded production wait for a temporarily invisible terminal run', async () => {
    jest.useFakeTimers();
    try {
        mockApi.rest.actions.listWorkflowRuns.mockResolvedValueOnce({ data: { total_count: 0, workflow_runs: [] } });
        const wire = encodeGithubBugbotStatusCardHandoff(terminal)!;
        const publication = runGithubBugbotStatusCardWorkflow({ ...base,
            inputs: { pullNumber: wire.pull_number, work: wire.work,
                operation: githubBugbotStatusCardOperation(wire.work) } });
        await jest.runAllTimersAsync();
        await expect(publication).resolves.toBe('updated');
        expect(mockUpdate).toHaveBeenCalledTimes(1);
    } finally {
        jest.useRealTimers();
    }
});

it('rejects a terminal run still absent after the bounded visibility window with a specific cause', async () => {
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact native review run is not yet visible in the complete run inventory.',
    });
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('does not retry or publish a superseded terminal run', async () => {
    const later = { ...run, id: 24, created_at: '2026-11-18T04:22:00Z' };
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 2, workflow_runs: [run, later] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'A newer native review run superseded this status card handoff.',
    });
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('rejects a mismatched native source identity before inspecting comments', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, run_attempt: 3 } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The source workflow run identity does not match the authorized status card handoff.',
    });
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('keeps terminal publication when the run projection completes but its exact acknowledgment is active', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledWith(expect.objectContaining({
        run_id: 23, filter: 'latest', page: 1,
    }));
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(verifiedBody), { commitSha: source.head });
});

it('keeps terminal publication when the run projection is queued but its exact acknowledgment is active', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'queued', conclusion: null } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it.each([
    ['.github/workflows/copilot_issue_comment.yml', 'issue_comment', 'copilot-issues'],
] as const)('bridges a completed %s run only with its exact active dependent acknowledgment', async (path, event, prefix) => {
    const workflowHead = 'f'.repeat(40);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, path, event,
        head_branch: 'develop', head_sha: workflowHead, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: `${prefix} / Copilot`, head_sha: workflowHead },
        { ...nativeJobs[1], name: `${prefix} / Acknowledge Bugbot status card`, head_sha: workflowHead },
    ] } });

    await expect(invoke({ ...terminal, kind: 'state-refresh' })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(verifiedBody), { commitSha: source.head });
});

it('publishes a successful issue-comment Review with its exact optional Approval refresh job', async () => {
    configureCommentReview([commentCheck]);
    const jobs = (await mockApi.rest.actions.listJobsForWorkflowRun()).data.jobs;
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: {
        total_count: 3, jobs: [...jobs, approvalRefreshJob],
    } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('publishes a failed actionable issue-comment Review when Approval refresh is skipped', async () => {
    configureFailedCommentReview();
    const jobs = (await mockApi.rest.actions.listJobsForWorkflowRun()).data.jobs;
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: {
        total_count: 3, jobs: [...jobs, { ...approvalRefreshJob, status: 'completed', conclusion: 'skipped' }],
    } });
    await expect(invoke({ ...terminal, kind: 'state-refresh', runId: 24, attempt: 1,
        verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

function configureFailedCommentReview(checkOverride: Record<string, unknown> = {},
    producerOverride: Record<string, unknown> = {}, acknowledgmentOverride: Record<string, unknown> = {}) {
    const failedCheck = { ...commentCheck, status: 'completed', conclusion: 'failure',
        output: { summary: buildBugbotActionableReviewMarker({ repositoryId: source.repositoryId,
            pullNumber: source.pullNumber, baseSha: source.base, runId: 24, attempt: 1 }, source.head, 1)! },
        ...checkOverride };
    configureCommentReview([failedCheck]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'completed', conclusion: 'failure' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot', head_sha: commentRun.head_sha,
            run_attempt: 1, conclusion: 'failure', ...producerOverride },
        { ...nativeJobs[1], name: 'copilot-issues / Acknowledge Bugbot status card',
            head_sha: commentRun.head_sha, run_attempt: 1, ...acknowledgmentOverride },
    ] } });
}

it('publishes a blocked card for an exact actionable issue-comment Review failure', async () => {
    configureFailedCommentReview();
    await expect(invoke({ ...terminal, kind: 'state-refresh', runId: 24, attempt: 1,
        verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(findingBody), { commitSha: source.head });
    expect(mockUpdate.mock.calls[0][2]).toContain('copilot-bugbot-card-terminal schema="2"');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('rejects an actionable issue-comment Review without authenticated run order', async () => {
    configureFailedCommentReview();
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...commentRun,
        status: 'completed', conclusion: 'failure', created_at: '' } });
    await expect(invoke({ ...terminal, kind: 'state-refresh', runId: 24, attempt: 1,
        verifiedBody: findingBody })).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
        message: 'The issue-comment source run has no valid creation time for terminal ordering.' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['missing marker', { output: { summary: '' } }],
    ['foreign Check identity', { external_id: commentExternalId + ':other' }],
    ['foreign Check app', { app: { slug: 'other-app' } }],
    ['uncompleted Check', { status: 'in_progress' }],
])('does not publish a failed issue-comment Review with %s', async (_label, checkOverride) => {
    configureFailedCommentReview(checkOverride);
    await expect(invoke({ ...terminal, kind: 'state-refresh', runId: 24, attempt: 1,
        verifiedBody: findingBody })).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
        message: 'The failed issue-comment Review has no authenticated completed actionable Check for this attempt.' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['successful producer', { conclusion: 'success' }, {}],
    ['foreign producer job', { name: 'other / Copilot' }, {}],
    ['foreign producer revision', { head_sha: source.head }, {}],
    ['ended acknowledgment', {}, { status: 'completed', conclusion: 'success' }],
    ['foreign acknowledgment attempt', {}, { run_attempt: 2 }],
])('does not publish a failed issue-comment Review with %s', async (_label, producer, acknowledgment) => {
    configureFailedCommentReview({}, producer, acknowledgment);
    await expect(invoke({ ...terminal, kind: 'state-refresh', runId: 24, attempt: 1,
        verifiedBody: findingBody })).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects an actionable issue-comment Review superseded by a newer native run', async () => {
    configureFailedCommentReview();
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [
        { ...run, created_at: '2026-11-18T04:26:00Z' },
    ] } });
    await expect(invoke({ ...terminal, kind: 'state-refresh', runId: 24, attempt: 1,
        verifiedBody: findingBody })).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
        message: 'A newer native review superseded this comment recheck.' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects comment jobs whose SHA does not match their source workflow revision', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run,
        path: '.github/workflows/copilot_issue_comment.yml', event: 'issue_comment',
        head_branch: 'develop', head_sha: 'f'.repeat(40), status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot' },
        { ...nativeJobs[1], name: 'copilot-issues / Acknowledge Bugbot status card' },
    ] } });

    await expect(invoke({ ...terminal, kind: 'state-refresh' })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The native producer or acknowledgment job does not match this successful source attempt.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('rejects a completed comment workflow with a foreign producer job', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run,
        path: '.github/workflows/copilot_issue_comment.yml', event: 'issue_comment',
        head_branch: 'develop', head_sha: 'f'.repeat(40), status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });
    await expect(invoke({ ...terminal, kind: 'state-refresh' })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The issue-comment source contains an unrecognized native job.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('rejects a completed failed source without accepting an active-job projection', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'failure' } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The failed native Review has no authenticated completed actionable Check for this attempt.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).not.toHaveBeenCalled();
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(1);
    expect(mockIssueComments).not.toHaveBeenCalled();
});

function configureFailedActionableReview() {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'failure' } });
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [completedFindingCheck] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], conclusion: 'failure' }, nativeJobs[1],
    ] } });
}

it('publishes the failed actionable Review with its exact failed producer and active ACK', async () => {
    configureFailedActionableReview();
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(findingBody), { commitSha: source.head });
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it('preserves a failed actionable Review when the declared guarded gate is also listed', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 3, jobs: [
        nativeJobs[1], guardedGateJob, { ...nativeJobs[0], conclusion: 'failure' },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(findingBody), { commitSha: source.head });
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it('publishes a completed actionable Check while GitHub still projects its run as active', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: run });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it('rejects a failed actionable Check contradicted by a successful native run', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The native run outcome contradicts the completed actionable Review Check.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('waits for the ACK after the exact failed actionable producer finishes', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 1, jobs: [
        { ...nativeJobs[0], conclusion: 'failure' },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it('waits for an unsettled failed producer before its actionable ACK is active', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], status: 'queued', conclusion: null },
        { ...nativeJobs[1], status: 'queued' },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it('waits for an unsettled failed producer when the guarded gate appears before the ACK', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], status: 'in_progress', conclusion: null }, guardedGateJob,
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
});

it('fails closed after the bounded wait if the exact producer never settles', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], status: 'completed', conclusion: null }, nativeJobs[1],
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The native producer job has not settled for this Review Check.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a queued producer with a contradictory terminal conclusion without retrying', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], status: 'queued', conclusion: 'failure' }, nativeJobs[1],
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('retries a producer-only failed actionable inventory through the full visibility budget', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 1, jobs: [
        { ...nativeJobs[0], conclusion: 'failure' },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The completed actionable Review has no visible dependent acknowledgment job for this handoff.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['foreign name', { ...nativeJobs[0], name: 'Other producer', conclusion: 'failure' }],
    ['foreign head', { ...nativeJobs[0], head_sha: 'd'.repeat(40), conclusion: 'failure' }],
    ['foreign attempt', { ...nativeJobs[0], run_attempt: 3, conclusion: 'failure' }],
    ['contradictory conclusion', { ...nativeJobs[0], conclusion: 'success' }],
] as const)('rejects a complete producer-only inventory with %s immediately', async (_label, producer) => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 1, jobs: [producer] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a completed finding from an earlier attempt of the same native run', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1,
        workflow_runs: [{ ...run, run_attempt: 3 }] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The native Review attempt changed before the actionable result was published.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it.each([
    ['completed ACK', { ...nativeJobs[1], status: 'completed', conclusion: 'success' }],
    ['foreign ACK attempt', { ...nativeJobs[1], run_attempt: 3 }],
] as const)('rejects a failed actionable Review with a %s', async (_label, ack) => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], conclusion: 'failure' }, ack,
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['technical failure', 'Provider failed without completed finding evidence'],
    ['missing marker', ''],
] as const)('keeps a failed %s source blocked without the exact actionable marker', async (_label, checkSummary) => {
    configureFailedActionableReview();
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [
        { ...completedFindingCheck, output: { summary: checkSummary } },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a finding marker bound to a different attempt', async () => {
    configureFailedActionableReview();
    const wrongAttempt = buildBugbotActionableReviewMarker({ repositoryId: source.repositoryId,
        pullNumber: source.pullNumber, baseSha: source.base, runId: 23, attempt: 3 }, source.head, 1)!;
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [
        { ...completedFindingCheck, output: { summary: wrongAttempt } },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects failed actionable evidence when the trusted workflow bytes changed', async () => {
    configureFailedActionableReview();
    mockApi.rest.repos.getContent.mockResolvedValueOnce({ data: workflowFile('jobs: {}') });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('does not treat a successful producer as the source of a failed actionable Check', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: nativeJobs } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects the old failed handoff after a newer native attempt supersedes it', async () => {
    configureFailedActionableReview();
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 2, workflow_runs: [
        run, { ...run, id: 24, run_attempt: 1, created_at: '2026-11-18T04:30:00Z' },
    ] } });
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('allows a later clean current-head recheck to replace a failed findings card', async () => {
    configureFailedActionableReview();
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('updated');
    const failedCard = mockUpdate.mock.calls[0][2] as string;
    expect(failedCard).toContain(findingBody);
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: failedCard, user: { login: 'vypbot' } }] });
    configureCommentReview([completedFindingCheck, commentCheck],
        [{ ...run, status: 'completed', conclusion: 'failure' }]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: {
        ...commentRun, created_at: '2026-11-18T04:30:00Z',
    } });

    // The writer must publish before its dependent ACK ends.
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenLastCalledWith(11, 55, expect.stringContaining(verifiedBody),
        { commitSha: source.head });
    expect(mockPublishReceipt).toHaveBeenNthCalledWith(1, source, 23, 2, 38);
    expect(mockPublishReceipt).toHaveBeenNthCalledWith(2, source, 24, 1, 39);

    const cleanCard = mockUpdate.mock.calls[1][2] as string;
    expect(cleanCard).not.toContain(findingBody);
    expect(cleanCard).toContain('created="' + Date.parse('2026-11-18T04:30:00Z')
        + '" run="24" attempt="1"');

    // Completion is observed through the Approval repository after the ACK ends.
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' },
        value: [{ id: 55, body: cleanCard, user: { login: 'vypbot' } }] });
    configureFailedActionableReview();
    await expect(invoke({ ...terminal, verifiedBody: findingBody })).resolves.toBe('obsolete');
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockPublishReceipt).toHaveBeenCalledTimes(2);
});

it('rejects a source whose run status is absent before reading job evidence', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: null } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The source workflow run is no longer active for this status card handoff.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).not.toHaveBeenCalled();
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('waits for the dependent acknowledgment to enter its active state', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 2, jobs: [
        nativeJobs[0], { ...nativeJobs[1], status: 'queued' },
    ] } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
});

it('waits when the producer appears before its dependent acknowledgment job', async () => {
    configureCommentReview([commentCheck]);
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 1, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot', head_sha: commentRun.head_sha, run_attempt: 1 },
    ] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('waits when Approval refresh appears before the issue-comment acknowledgment', async () => {
    configureCommentReview([commentCheck]);
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot', head_sha: commentRun.head_sha, run_attempt: 1 },
        approvalRefreshJob,
    ] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
});

it.each([
    ['unrecognized job', [{ ...approvalRefreshJob, name: 'unexpected job' }], 'unrecognized native job'],
    ['duplicate refresh', [approvalRefreshJob, { ...approvalRefreshJob, id: 45 }], 'appears more than once'],
    ['foreign refresh head', [{ ...approvalRefreshJob, head_sha: source.head }], 'another head or attempt'],
    ['foreign refresh attempt', [{ ...approvalRefreshJob, run_attempt: 2 }], 'another head or attempt'],
])('rejects an issue-comment inventory with %s', async (_label, optionalJobs, diagnostic) => {
    configureCommentReview([commentCheck]);
    const jobs = (await mockApi.rest.actions.listJobsForWorkflowRun()).data.jobs;
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: {
        total_count: jobs.length + optionalJobs.length, jobs: [...jobs, ...optionalJobs],
    } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody }))
        .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
            message: expect.stringContaining(diagnostic) });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each(['completed', 'in_progress'])(
    'rejects a terminal acknowledgment immediately while its producer is %s but unsettled', async producerStatus => {
        jest.useFakeTimers();
        try {
            mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
            mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
                { ...nativeJobs[0], status: producerStatus, conclusion: null },
                { ...nativeJobs[1], status: 'completed', conclusion: 'failure' },
            ] } });
            const rejection = expect(invoke(terminal)).rejects.toMatchObject({
                code: 'workflow.status-card-source-unverified',
                message: 'The native acknowledgment job has already ended before this status card publication.',
            });
            await jest.runAllTimersAsync();
            await rejection;
            expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(1);
            expect(mockUpdate).not.toHaveBeenCalled();
        } finally {
            jest.useRealTimers();
        }
    },
);

it('fails closed when the dependent acknowledgment already failed', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        nativeJobs[0], { ...nativeJobs[1], status: 'completed', conclusion: 'failure' },
    ] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The native acknowledgment job has already ended before this status card publication.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('rejects a contradictory queued acknowledgment with a failure conclusion', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        nativeJobs[0], { ...nativeJobs[1], status: 'queued', conclusion: 'failure' },
    ] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The native acknowledgment job is not yet active for this status card publication.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('fails closed when the projected dependent job belongs to another SHA or attempt', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        nativeJobs[0], { ...nativeJobs[1], head_sha: 'd'.repeat(40), run_attempt: 3 },
    ] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The native producer or acknowledgment job does not match this successful source attempt.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('publishes the terminal card and exact receipt for the staged completed one-job PR workflow', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 1, jobs: [nativeJobs[0]] } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('waits for the staged one-job producer conclusion after its Review Check completes', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValueOnce({ data: { total_count: 1, jobs: [
        { ...nativeJobs[0], status: 'pending', conclusion: null },
    ] } }).mockResolvedValue({ data: { total_count: 1, jobs: [nativeJobs[0]] } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(4);
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
});

it.each([
    ['gate before acknowledgment', [nativeJobs[0], guardedGateJob, nativeJobs[1]]],
    ['gate before producer', [guardedGateJob, nativeJobs[0], nativeJobs[1]]],
] as const)('publishes an exact native handoff with the declared guarded gate: %s', async (_label, jobs) => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 3, jobs } });
    await expect(invoke(terminal)).resolves.toBe('updated');
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 23, 2, 38);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('waits for the native acknowledgment even when the guarded gate is already listed', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: {
        total_count: 2, jobs: [nativeJobs[0], guardedGateJob],
    } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The successful native producer has no visible dependent acknowledgment job for this handoff.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it.each([
    ['foreign job', { ...guardedGateJob, name: 'Unrelated protected job' }],
    ['wrong head', { ...guardedGateJob, head_sha: 'd'.repeat(40) }],
    ['wrong attempt', { ...guardedGateJob, run_attempt: 3 }],
] as const)('rejects a native inventory with a %s beside the producer and acknowledgment', async (_label, job) => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: {
        total_count: 3, jobs: [nativeJobs[0], nativeJobs[1], job],
    } });
    await expect(invoke(terminal)).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a duplicate guarded gate in the native inventory', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: {
        total_count: 4, jobs: [nativeJobs[0], nativeJobs[1], guardedGateJob, { ...guardedGateJob, id: 44 }],
    } });
    await expect(invoke(terminal)).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('keeps waiting when a completed comment workflow has only its producer job', async () => {
    configureCommentReview([commentCheck]);
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 1, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot', head_sha: commentRun.head_sha, run_attempt: 1 },
    ] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The successful native producer has no visible dependent acknowledgment job for this handoff.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it.each([
    ['wrong name', { ...nativeJobs[0], name: 'Acknowledge Bugbot status card' }],
    ['wrong head', { ...nativeJobs[0], head_sha: 'd'.repeat(40) }],
    ['wrong attempt', { ...nativeJobs[0], run_attempt: 3 }],
    ['failed producer', { ...nativeJobs[0], conclusion: 'failure' }],
] as const)('rejects a completed one-job PR run with %s', async (_label, job) => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 1, jobs: [job] } });
    await expect(invoke(terminal)).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified' });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('reports an incomplete job listing as observation unavailable without publishing', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, status: 'completed', conclusion: 'success' } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [nativeJobs[0]] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The native producer and acknowledgment jobs are not yet visible together.',
    });
    expect(mockApi.rest.actions.listJobsForWorkflowRun).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('does not publish a terminal card without the exact live Review Check', async () => {
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 0, check_runs: [] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact live Review Check or its progress marker is unavailable for terminal publication.',
    });
    expect(mockApi.rest.checks.listForRef).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('explains an incomplete native Review Check inventory after the bounded terminal wait', async () => {
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [
        { id: 38, name: 'Copilot / Review', head_sha: source.head, external_id: externalId,
            details_url: runUrl, status: 'in_progress', app: { slug: 'github-actions' }, output: { summary } },
    ] } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The native Review Check inventory is incomplete.',
    });
    expect(mockApi.rest.checks.listForRef).toHaveBeenCalledTimes(8);
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('rejects a terminal analysis result from a non-native source workflow', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run,
        path: '.github/workflows/copilot_issue_comment.yml', event: 'issue_comment',
        head_branch: 'develop', head_sha: 'f'.repeat(40) } });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'A terminal analysis result requires the native pull-request workflow.',
    });
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(1);
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('stops a terminal visibility retry when the PR head changes', async () => {
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });
    mockCurrent.mockResolvedValueOnce({
        number: source.pullNumber, baseSha: source.base, baseRefSha: source.baseRef, baseRef: 'develop', headSha: source.head,
        baseRepository: { id: 19 }, headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', state: 'open',
    });
    mockCurrent.mockResolvedValue({
        number: source.pullNumber, baseSha: source.base, baseRefSha: source.baseRef, baseRef: 'develop', headSha: 'd'.repeat(40),
        baseRepository: { id: 19 }, headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', state: 'open',
    });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The pull request base or head changed while awaiting the native review observation.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('stops a terminal visibility retry when the PR is retargeted with unchanged SHAs', async () => {
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 0, workflow_runs: [] } });
    mockCurrent.mockResolvedValueOnce(identity).mockResolvedValue({ ...identity, baseRef: 'other-target' });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The pull request base or head changed while awaiting the native review observation.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('names a changed PR source before reading native run or comment inventories', async () => {
    mockCurrent.mockResolvedValue({
        number: source.pullNumber, baseSha: source.base, baseRefSha: source.baseRef, baseRef: 'develop', headSha: 'd'.repeat(40),
        baseRepository: { id: 19 }, headRepositoryOwner: 'vypdev', headRepositoryName: 'copilot', state: 'open',
    });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The PR source is no longer open with the authorized base, target, and head.',
    });
    expect(mockApi.rest.actions.getWorkflowRun).not.toHaveBeenCalled();
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('marks a changed-head optional progress wake obsolete without reading or writing review evidence', async () => {
    mockCurrent.mockResolvedValue({ ...identity, headSha: 'd'.repeat(40) });
    await expect(invoke()).resolves.toBe('obsolete');
    expect(mockApi.rest.actions.getWorkflowRun).toHaveBeenCalledTimes(1);
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('marks a closed PR optional progress wake obsolete without reading or writing review evidence', async () => {
    mockCurrent.mockResolvedValue({ ...identity, state: 'closed' });
    await expect(invoke()).resolves.toBe('obsolete');
    expect(mockApi.rest.actions.getWorkflowRun).toHaveBeenCalledTimes(1);
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['wrong run', { ...run, id: run.id + 1 }],
    ['wrong attempt', { ...run, run_attempt: run.run_attempt + 1 }],
    ['wrong workflow', { ...run, path: '.github/workflows/copilot_commit.yml', event: 'push' }],
])('rejects a stale optional progress wake with a %s source', async (_label, origin) => {
    mockCurrent.mockResolvedValue({ ...identity, state: 'closed' });
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: origin });
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
        message: 'The source workflow run identity does not match the authorized status card handoff.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('fails closed when the source run cannot be read before classifying stale progress', async () => {
    mockCurrent.mockResolvedValue({ ...identity, state: 'closed' });
    mockApi.rest.actions.getWorkflowRun.mockRejectedValue(new Error('untrusted upstream response'));
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable',
        message: 'The source workflow run could not be read before classifying optional progress as obsolete.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('marks a progress wake obsolete when the PR head changes after admission but before the card read', async () => {
    mockCurrent.mockResolvedValueOnce(identity).mockResolvedValue({ ...identity, headSha: 'd'.repeat(40) });
    await expect(invoke()).resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('fails closed for a foreign PR owner even when optional progress would otherwise be stale', async () => {
    mockCurrent.mockResolvedValue({ ...identity, headRepositoryOwner: 'foreign' });
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
        message: 'The PR repository, number, or head ownership does not match the authorized status card handoff.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('explains an incomplete PR comparison instead of calling optional progress obsolete', async () => {
    mockCurrent.mockResolvedValue({ ...identity, baseRefSha: null });
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable',
        message: 'The current PR comparison identity is incomplete.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('rejects a wrong native run or attempt in optional progress with a specific source diagnostic', async () => {
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: { ...run, run_attempt: 3 } });
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
        message: 'The source workflow run identity does not match the authorized status card handoff.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('rejects an untrusted workflow ref before observing private PR evidence', async () => {
    await expect(invoke(progress, { workflowRef: runRef.replace('@refs/heads/develop', '@refs/heads/other') }))
        .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
            message: 'The status card dispatch event, workflow identity, or encoded handoff is invalid.' });
    expect(mockApi.rest.repos.get).not.toHaveBeenCalled();
    expect(mockIssueComments).not.toHaveBeenCalled();
});

it('reports ambiguous canonical cards separately from native run visibility', async () => {
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' }, value: [
        { id: 55, body: oldBody, user: { login: 'vypbot' } },
        { id: 56, body: oldBody, user: { login: 'vypbot' } },
    ] });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-publication-failed',
        message: 'Multiple bot-owned canonical status cards require reconciliation before publication.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('classifies a canonical-card-only currentness change as publication failure', async () => {
    mockIssueComments.mockResolvedValueOnce({ coverage: { status: 'complete' }, value: [
        { id: 55, body: oldBody, user: { login: 'vypbot' } },
    ] });
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' }, value: [
        { id: 55, body: oldBody + '\nUpdated', user: { login: 'vypbot' } },
    ] });
    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-publication-failed',
        message: 'The PR, review, or canonical card changed before the final status card write.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('does not acknowledge an unchanged terminal card after a head change during observation', async () => {
    await expect(invoke(terminal)).resolves.toBe('updated');
    const canonical = mockUpdate.mock.calls[0][2] as string;
    mockUpdate.mockClear();
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' }, value: [
        { id: 55, body: canonical, user: { login: 'vypbot' } },
    ] });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValueOnce({ data: { total_count: 0, workflow_runs: [] } });
    for (let read = 0; read < 4; read += 1) mockCurrent.mockResolvedValueOnce(identity);
    mockCurrent.mockResolvedValue({ ...identity, headSha: 'd'.repeat(40) });

    await expect(invoke(terminal)).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The PR, review, or canonical card changed before the final status card write.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('creates the first verified terminal card only after the current Check is observed', async () => {
    mockIssueComments.mockResolvedValue({ coverage: { status: 'complete' }, value: [] });
    await expect(invoke(terminal)).resolves.toBe('created');
    expect(mockAdd).toHaveBeenCalledWith(11, expect.stringContaining(verifiedBody), { commitSha: source.head });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('binds the exact run and check after collecting multiple native pages', async () => {
    const otherRuns = Array.from({ length: 100 }, (_, index) => ({ ...run, id: 1000 + index, pull_requests: [] }));
    const exactCheck = { id: 38, name: 'Copilot / Review', head_sha: source.head, external_id: externalId,
        details_url: runUrl, status: 'in_progress', app: { slug: 'github-actions' }, output: { summary } };
    const otherChecks = Array.from({ length: 100 }, (_, index) =>
        ({ ...exactCheck, id: 1000 + index, external_id: `other-${index}` }));
    mockApi.rest.actions.listWorkflowRuns.mockImplementation(async ({ page }) => ({
        data: { total_count: 101, workflow_runs: page === 1 ? otherRuns : [run] },
    }));
    mockApi.rest.checks.listForRef.mockImplementation(async ({ page }) => ({
        data: { total_count: 101, check_runs: page === 1 ? otherChecks : [exactCheck] },
    }));

    await expect(invoke()).resolves.toBe('updated');
    expect(mockApi.rest.actions.listWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
    expect(mockApi.rest.checks.listForRef).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
    expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it('refuses inconsistent or overlapping native pages before publishing', async () => {
    const runs = Array.from({ length: 100 }, (_, index) => ({ ...run, id: 1000 + index, pull_requests: [] }));
    mockApi.rest.actions.listWorkflowRuns.mockImplementation(async ({ page }) => ({
        data: { total_count: 101, workflow_runs: page === 1 ? runs : [runs[0]] },
    }));
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable',
        message: 'The native review run inventory is incomplete.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('explains an incomplete native Review Check inventory for optional progress', async () => {
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: {
        total_count: 2, check_runs: [nativeReviewCheck],
    } });
    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable',
        message: 'The native Review Check inventory is incomplete.' });
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('declines a prior run when a native attempt for the same comparison was queued later', async () => {
    const later = { ...run, id: 24, run_attempt: 1, created_at: '2026-11-18T04:22:00Z' };
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 2, workflow_runs: [run, later] } });
    await expect(invoke()).resolves.toBe('obsolete');
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('treats a completed successful native review as obsolete optional progress without a card or receipt', async () => {
    const completed = { ...run, status: 'completed', conclusion: 'success' };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: completed });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [completed] } });
    await expect(invoke()).resolves.toBe('obsolete');
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('declines a non-bot dispatch and a different policy before touching the conversation', async () => {
    await expect(invoke(progress, { actor: 'maintainer' })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified', message: expect.stringContaining('trusted writer actor'),
    });
    await expect(invoke(progress, { policy: 'f'.repeat(64) })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified', message: expect.stringContaining('policy'),
    });
    expect(mockIssueComments).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('never creates a status card when the provider cannot attest complete conversation coverage', async () => {
    mockIssueComments.mockResolvedValue({ coverage: { status: 'partial' }, value: [] });

    await expect(invoke()).rejects.toMatchObject({ code: 'workflow.status-card-observation-unavailable',
        message: 'The complete PR comment inventory is unavailable.' });
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
});

it('preserves active native progress when an independent authorized recheck refreshes the verified card', async () => {
    const recheck = { ...run, id: 24, run_attempt: 1, path: '.github/workflows/copilot_issue_comment.yml',
        event: 'issue_comment', head_branch: 'develop', head_sha: 'f'.repeat(40) };
    configureCommentReview([nativeReviewCheck, commentCheck], [run]);
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    const verifiedBody = renderBugbotStatusCard(buildBugbotReviewProjection({
        pullRequestNumber: source.pullNumber, analyzedHeadSha: source.head, verifiedHeadSha: source.head,
        findings: [], coverage: { status: 'complete', sources: [] },
    }), 'en-US', { pullRequestUrl: url + '/pull/11', commitUrl: url + '/commit/' + source.head });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockUpdate.mock.calls[0][2]).toContain('18/50 partitions validated');
    expect(mockUpdate.mock.calls[0][2].endsWith(verifiedBody)).toBe(true);
});

it('rejects a review-comment recheck even with an exact-looking Check after the native PR workflow skips', async () => {
    const skipped = { ...run, status: 'completed', conclusion: 'skipped' };
    const recheck = { ...commentRun, path: '.github/workflows/copilot_pull_request_comment.yml',
        event: 'pull_request_review_comment' };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [skipped] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: 'copilot-pull-requests / Copilot', head_sha: recheck.head_sha, run_attempt: 1 },
        { ...nativeJobs[1], name: 'copilot-pull-requests / Acknowledge Bugbot status card',
            head_sha: recheck.head_sha, run_attempt: 1 },
    ] } });
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [commentCheck] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects an active review-comment status refresh before reading a forged Check', async () => {
    const recheck = { ...commentRun, path: '.github/workflows/copilot_pull_request_comment.yml',
        event: 'pull_request_review_comment', status: 'in_progress', conclusion: null };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockApi.rest.checks.listForRef).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects review-comment progress without reading a forged Check or writing the card', async () => {
    const recheck = { ...commentRun, path: '.github/workflows/copilot_pull_request_comment.yml',
        event: 'pull_request_review_comment', status: 'in_progress', conclusion: null };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'progress' })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The source workflow cannot attest a trusted status card producer executable.',
    });
    expect(mockApi.rest.checks.listForRef).not.toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['.github/workflows/copilot_pull_request_review_state.yml', 'pull_request_review'],
    ['.github/workflows/copilot_commit.yml', 'push'],
] as const)('rejects a PR-controlled %s status-card refresh', async (path, event) => {
    const untrusted = { ...run, id: 24, run_attempt: 1, path, event, head_sha: 'f'.repeat(40) };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: untrusted });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it.each([
    ['.github/workflows/copilot_issue_comment.yml', 'issue_comment', 'copilot-issues'],
] as const)('accepts a current %s recheck after a managed branch sync skips the PR workflow', async (path, event, prefix) => {
    const skipped = { ...run, status: 'completed', conclusion: 'skipped' };
    const recheck = { ...run, id: 24, run_attempt: 1,
        path, event, head_branch: 'develop', head_sha: 'f'.repeat(40), pull_requests: [],
        status: 'completed', conclusion: 'success' };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [skipped] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: `${prefix} / Copilot`, head_sha: recheck.head_sha, run_attempt: 1 },
        { ...nativeJobs[1], name: `${prefix} / Acknowledge Bugbot status card`, head_sha: recheck.head_sha, run_attempt: 1 },
    ] } });
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [commentCheck] } });
    const verifiedBody = renderBugbotStatusCard(buildBugbotReviewProjection({
        pullRequestNumber: source.pullNumber, analyzedHeadSha: source.head, verifiedHeadSha: source.head,
        findings: [], coverage: { status: 'complete', sources: [] },
    }), 'en-US', { pullRequestUrl: url + '/pull/11', commitUrl: url + '/commit/' + source.head });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).resolves.toBe('updated');
    expect(mockUpdate).toHaveBeenCalledWith(11, 55, expect.stringContaining(verifiedBody), { commitSha: source.head });
    expect(mockPublishReceipt).toHaveBeenCalledWith(source, 24, 1, 39);
});

it('rejects a review-comment recheck whose native event does not match its workflow', async () => {
    const skipped = { ...run, status: 'completed', conclusion: 'skipped' };
    const recheck = { ...commentRun, path: '.github/workflows/copilot_pull_request_comment.yml', event: 'issue_comment' };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [skipped] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The source workflow run identity does not match the authorized status card handoff.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('rejects a review-comment recheck when the PR head changed before the status card write', async () => {
    const recheck = { ...commentRun, path: '.github/workflows/copilot_pull_request_comment.yml',
        event: 'pull_request_review_comment' };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    mockCurrent.mockResolvedValue({ ...identity, headSha: 'd'.repeat(40) });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The PR source is no longer open with the authorized base, target, and head.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('keeps a skipped-PR recheck pending without its exact live Review Check', async () => {
    const skipped = { ...run, status: 'completed', conclusion: 'skipped' };
    const recheck = commentRun;
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: recheck });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [skipped] } });
    mockApi.rest.actions.listJobsForWorkflowRun.mockResolvedValue({ data: { total_count: 2, jobs: [
        { ...nativeJobs[0], name: 'copilot-issues / Copilot', head_sha: recheck.head_sha, run_attempt: 1 },
        { ...nativeJobs[1], name: 'copilot-issues / Acknowledge Bugbot status card',
            head_sha: recheck.head_sha, run_attempt: 1 },
    ] } });
    mockApi.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1,
        check_runs: [{ ...commentCheck, external_id: commentExternalId + ':other' }] } });
    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-observation-unavailable',
        message: 'The exact current recheck Review Check is unavailable for terminal publication.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPublishReceipt).not.toHaveBeenCalled();
});

it('does not treat a skipped PR workflow as a recheck from another source workflow', async () => {
    const skipped = { ...run, status: 'completed', conclusion: 'skipped' };
    const commit = { ...run, id: 24, run_attempt: 1,
        path: '.github/workflows/copilot_commit.yml', event: 'push' };
    mockApi.rest.actions.getWorkflowRun.mockResolvedValue({ data: commit });
    mockApi.rest.actions.listWorkflowRuns.mockResolvedValue({ data: { total_count: 1, workflow_runs: [skipped] } });
    const verifiedBody = renderBugbotStatusCard(buildBugbotReviewProjection({
        pullRequestNumber: source.pullNumber, analyzedHeadSha: source.head, verifiedHeadSha: source.head,
        findings: [], coverage: { status: 'complete', sources: [] },
    }), 'en-US', { pullRequestUrl: url + '/pull/11', commitUrl: url + '/commit/' + source.head });

    await expect(invoke({ source, runId: 24, attempt: 1, kind: 'state-refresh', verifiedBody })).rejects.toMatchObject({
        code: 'workflow.status-card-source-unverified',
        message: 'The source workflow cannot attest a trusted status card producer executable.',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
});

it.each([undefined, 'f'.repeat(64)])('refuses a missing or forged operation correlation before provider reads (%s)', async operation => {
    const wire = encodeGithubBugbotStatusCardHandoff(progress)!;
    await expect(runGithubBugbotStatusCardWorkflow({ ...base, inputs: { pullNumber: wire.pull_number, work: wire.work, operation } }))
        .rejects.toMatchObject({ code: 'workflow.status-card-source-unverified',
            message: 'The status card dispatch event, workflow identity, or encoded handoff is invalid.' });
    expect(mockApi.rest.repos.get).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();
});
