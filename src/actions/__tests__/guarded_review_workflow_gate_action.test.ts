import * as github from '@actions/github';
import * as core from '@actions/core';
import { encodeBugbotDeferredStatusCardHandoff, type BugbotDeferredStatusCardHandoff } from '../../application/policies/bugbot_deferred_status_card_handoff_policy';
import { runGuardedReviewWorkflowGate } from '../guarded_review_workflow_gate_action';
import { renderApplicationErrorText } from '../../application/policies/application_error_presentation_policy';
import { resolveStaticApplicationErrorCatalog } from '../../application/policies/application_error_message_catalog';
import { DEFAULT_PULL_REQUEST_APPROVAL_POLICY } from '../../domain/pull_request_approval_policy';
import { verifyGuardedWorkflowSource } from '../../infrastructure/github/guarded_workflow_source_provenance';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn(), context: {
  eventName: 'pull_request', runId: 50, runAttempt: 1, repo: { owner: 'vypdev', repo: 'copilot' },
  serverUrl: 'https://github.com', payload: { repository: { id: 17 }, pull_request: {
    number: 42, draft: false, head: { sha: 'a'.repeat(40) }, base: { ref: 'develop', sha: 'b'.repeat(40), repo: { id: 17 } },
  } },
} }));
jest.mock('@actions/core', () => ({ summary: { addRaw: jest.fn().mockReturnThis(), write: jest.fn() } }));
jest.mock('../../infrastructure/github/guarded_workflow_source_provenance', () => ({
  ...jest.requireActual('../../infrastructure/github/guarded_workflow_source_provenance'),
  verifyGuardedWorkflowSource: jest.fn().mockResolvedValue(true),
}));

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const policy = 'c'.repeat(64);
const trustedSource = 'e'.repeat(40);
const handoff = (conclusion: 'success' | 'failure' | 'neutral' = 'success'): BugbotDeferredStatusCardHandoff => ({
  version: 1, repositoryId: 17, pullNumber: 42, sourceRunId: 50, sourceAttempt: 1,
  writerRunId: 60, writerTitle: `Bugbot status · PR 42 · ${'d'.repeat(64)}`,
  baseSha: base, baseRefSha: base, headSha: head, policyDigest: policy,
  evidence: { name: 'Copilot / Review', headSha: head, conclusion, title: 'Review complete', summary: 'Safe summary' },
});
const humanApproval = { id: 72, state: 'APPROVED', commit_id: head,
  user: { id: 24, login: 'reviewer', type: 'User' } };
const humanRule = { type: 'pull_request', parameters: {
  required_approving_review_count: 1, dismiss_stale_reviews_on_push: true,
} };
const strictRule = { type: 'required_status_checks', parameters: {
  strict_required_status_checks_policy: true,
  required_status_checks: [{ context: 'CI Check' }],
} };
const workflowRule = { type: 'workflows', parameters: { workflows: [{
  path: '.github/workflows/copilot_pull_request.yml', repository_id: 891781467,
  ref: 'refs/heads/master', sha: trustedSource,
}] } };
const approvalPolicy = (mode: 'off' | 'recommend' | 'guarded') => JSON.stringify({
  ...DEFAULT_PULL_REQUEST_APPROVAL_POLICY, mode,
  testChecks: [{ name: 'CI Check', sourceAppId: 123, workflowName: 'CI' }],
  producerAttested: true, coverage: { mode: 'check', checkName: 'CI Check' },
});

function client(conclusion: string = 'success') {
  const check = { id: 70, name: 'Copilot / Review', head_sha: head,
    external_id: `bugbot:42:${base}:${head}:${policy}:50:1`, app: { slug: 'github-actions' },
    details_url: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/1',
    status: 'completed', conclusion };
  return { request: jest.fn().mockResolvedValue({ data: [humanRule, strictRule, workflowRule] }),
    graphql: jest.fn().mockResolvedValue({ node: { databaseId: 50, file: {
      path: '.github/workflows/copilot_pull_request.yml', repositoryName: 'vypdev/copilot',
      repositoryFileUrl: `https://github.com/vypdev/copilot/blob/${trustedSource}/.github/workflows/copilot_pull_request.yml`,
    } } }), rest: {
    pulls: { get: jest.fn().mockResolvedValue({ data: { state: 'open', number: 42, draft: false,
      user: { id: 31, login: 'alice', type: 'User' }, base: { repo: { id: 17 }, ref: 'develop', sha: base }, head: { repo: { id: 17 }, sha: head },
    } }), listReviews: jest.fn().mockResolvedValue({ data: [] }) },
    users: { getByUsername: jest.fn().mockResolvedValue({ data: { id: 23, login: 'vypbot' } }) },
    repos: { getCollaboratorPermissionLevel: jest.fn().mockResolvedValue({ data: { permission: 'write' } }),
      getContent: jest.fn().mockImplementation(async () => ({ data: { type: 'file', encoding: 'base64',
        content: Buffer.from(JSON.stringify({ kind: 'guarded-human-roster', schemaVersion: 1,
          humanActorIds: (process.env.COPILOT_TRUSTED_HUMAN_IDS ?? '').split(',').map(Number) })).toString('base64'),
      } })),
    },
    actions: { getWorkflowRun: jest.fn().mockResolvedValue({ data: { id: 50, repository: { id: 17 },
      event: 'pull_request', path: '.github/workflows/copilot_pull_request.yml',
      run_attempt: 1, status: 'in_progress', node_id: 'WR_50',
    } }) },
    git: { getRef: jest.fn().mockResolvedValue({ data: { ref: 'refs/heads/develop', object: { type: 'commit', sha: base } } }) },
    checks: { listForRef: jest.fn().mockResolvedValue({ data: { total_count: 1, check_runs: [check] } }) },
  } };
}

describe('guarded Review terminal job', () => {
  const old = { ...process.env };
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'success';
    process.env.COPILOT_GUARDED_ACK_JOB = 'success';
    process.env.COPILOT_GUARDED_HANDOFF = encodeBugbotDeferredStatusCardHandoff(handoff());
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    process.env.COPILOT_TRUSTED_HUMAN_IDS = '24,25,31';
    process.env.PR_APPROVAL_POLICY = approvalPolicy('guarded');
  });
  afterAll(() => { process.env = old; });

  it('allows a verified human-authored PR without human approval so native bot approval remains possible', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.checks.listForRef).toHaveBeenCalledWith(expect.objectContaining({ ref: head,
      check_name: 'Copilot / Review' }));
    expect(core.summary.write).toHaveBeenCalled();
    expect(api.rest.pulls.listReviews).not.toHaveBeenCalled();
    expect(api.rest.users.getByUsername).toHaveBeenCalledWith({ username: 'vypbot' });
    expect(verifyGuardedWorkflowSource).toHaveBeenCalledWith(trustedSource,
      expect.any(Function), expect.any(Function));
    expect(api.graphql).toHaveBeenCalledWith(expect.stringContaining('WorkflowRun'), { id: 'WR_50' });
  });

  it('blocks a trusted-human author when stale-review dismissal is absent', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.request.mockResolvedValue({ data: [strictRule, workflowRule] });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.human-approval-rule-missing');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it.each([
    ['conflicting review rules', [humanRule, { ...humanRule, parameters: {
      ...humanRule.parameters, dismiss_stale_reviews_on_push: false,
    } }, strictRule, workflowRule], 'human-approval-rule-missing'],
    ['malformed inventory', [humanRule, strictRule, workflowRule, null], 'human-approval-rule-unverified'],
  ])('blocks a trusted-human author with %s', async (_label, rules, reason) => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.request.mockResolvedValue({ data: rules });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow(`guarded-review-gate.${reason}`);
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', [humanRule, strictRule], 'trusted-workflow-rule-missing'],
    ['wrong repository', [humanRule, strictRule, { ...workflowRule, parameters: { workflows: [
      { ...workflowRule.parameters.workflows[0], repository_id: 999 },
    ] } }], 'trusted-workflow-rule-unpinned'],
    ['wrong ref', [humanRule, strictRule, { ...workflowRule, parameters: { workflows: [
      { ...workflowRule.parameters.workflows[0], ref: 'refs/heads/develop' },
    ] } }], 'trusted-workflow-rule-unpinned'],
    ['malformed inventory', [humanRule, strictRule, null], 'trusted-workflow-rule-unverified'],
  ])('blocks a %s guarded source rule', async (_label, rules, reason) => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.request.mockResolvedValueOnce({ data: [humanRule, strictRule] })
      .mockResolvedValueOnce({ data: [humanRule, strictRule] })
      .mockResolvedValueOnce({ data: rules });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow(`guarded-review-gate.${reason}`);
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('blocks an unreadable guarded source rule', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.request.mockResolvedValueOnce({ data: [humanRule, strictRule] })
      .mockResolvedValueOnce({ data: [humanRule, strictRule] })
      .mockRejectedValueOnce(new Error('unavailable'));
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.trusted-workflow-rule-unverified');
  });

  it('blocks a valid rule whose run file comes from a different source revision', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.graphql.mockResolvedValue({ node: { databaseId: 50, file: {
      path: '.github/workflows/copilot_pull_request.yml', repositoryName: 'vypdev/copilot',
      repositoryFileUrl: `https://github.com/vypdev/copilot/blob/${'f'.repeat(40)}/.github/workflows/copilot_pull_request.yml`,
    } } });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.trusted-workflow-run-unverified');
  });

  it('accepts a source-bound executed workflow file from the trusted Enterprise origin', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const context = github.context as { serverUrl: string };
    const previous = context.serverUrl;
    const enterprise = 'https://ghe.example.test';
    context.serverUrl = enterprise;
    api.graphql.mockResolvedValue({ node: { databaseId: 50, file: {
      path: '.github/workflows/copilot_pull_request.yml', repositoryName: 'vypdev/copilot',
      repositoryFileUrl: `${enterprise}/vypdev/copilot/blob/${trustedSource}/.github/workflows/copilot_pull_request.yml`,
    } } });
    const checks = (await api.rest.checks.listForRef()).data.check_runs;
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [
      { ...checks[0], details_url: `${enterprise}/vypdev/copilot/actions/runs/50/attempts/1` },
    ] } });
    try {
      await runGuardedReviewWorkflowGate('job-token');
      expect(api.rest.checks.listForRef).toHaveBeenCalled();
    } finally { context.serverUrl = previous; }
  });

  it('blocks a pinned source whose reviewed code cannot be verified', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    (verifyGuardedWorkflowSource as jest.Mock).mockResolvedValueOnce(false);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.trusted-workflow-source-unverified');
  });

  it.each(['off', 'recommend'] as const)('verifies Review in %s without requiring guarded identities', async mode => {
    process.env.PR_APPROVAL_POLICY = approvalPolicy(mode);
    delete process.env.COPILOT_BOT_LOGIN;
    delete process.env.COPILOT_TRUSTED_HUMAN_IDS;
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.checks.listForRef).toHaveBeenCalled();
    expect(api.rest.users.getByUsername).not.toHaveBeenCalled();
    expect(api.rest.pulls.listReviews).not.toHaveBeenCalled();
    expect(api.rest.repos.getContent).not.toHaveBeenCalled();
  });

  it('does not pass a failed Review in explicit off mode', async () => {
    process.env.PR_APPROVAL_POLICY = approvalPolicy('off');
    delete process.env.COPILOT_BOT_LOGIN;
    delete process.env.COPILOT_TRUSTED_HUMAN_IDS;
    const api = client('failure'); (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.review-inconclusive');
    expect(api.rest.checks.listForRef).toHaveBeenCalled();
    expect(core.summary.write).not.toHaveBeenCalled();
  });

  it('does not infer off mode from an absent approval policy Variable', async () => {
    delete process.env.PR_APPROVAL_POLICY;
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.approval-policy-unverified');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it.each(['', '{invalid'])('blocks a missing or invalid approval policy with a specific configuration reason', async raw => {
    process.env.PR_APPROVAL_POLICY = raw;
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.approval-policy-unverified');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('C1304: binds guarded author trust to the current protected base revision', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.repos.getContent).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot',
      path: '.copilot/guarded-human-roster.json', ref: base });
  });

  it('C1304: blocks a Variable that does not match the protected roster snapshot', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', encoding: 'base64',
      content: Buffer.from(JSON.stringify({ kind: 'guarded-human-roster', schemaVersion: 1,
        humanActorIds: [24] })).toString('base64') } });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.roster-snapshot-mismatch');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('C1304: blocks a missing snapshot without silently trusting the Variable', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.repos.getContent.mockRejectedValue({ status: 404 });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.roster-snapshot-missing');
  });

  it('C1304: names an invalid protected roster snapshot', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', encoding: 'base64',
      content: Buffer.from('{invalid').toString('base64') } });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.roster-snapshot-invalid');
  });

  it.each([[], { type: 'dir' }, { type: 'file', encoding: 'utf8' },
    { type: 'file', encoding: 'base64' },
    { type: 'file', encoding: 'base64', content: 24 },
    { type: 'file', encoding: 'base64', content: 'a'.repeat(8193) }].map(file => [file]))(
    'C1304: rejects an invalid GitHub Contents response shape: %j', async file => {
      const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
      api.rest.repos.getContent.mockResolvedValue({ data: file });
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.roster-snapshot-invalid');
    });

  it('C1304: names unavailable Contents read access', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.repos.getContent.mockRejectedValue({ status: 403 });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.roster-snapshot-unavailable');
  });

  it('C1304: blocks guarded approval when base updates do not make old checks stale', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.request.mockResolvedValue({ data: [humanRule] });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.roster-base-rule-missing');
    expect(api.rest.repos.getContent).not.toHaveBeenCalled();
  });

  it('C1304: names unavailable rule inventory before trusting a protected roster', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.request.mockResolvedValueOnce({ data: [humanRule, strictRule, workflowRule] })
      .mockRejectedValueOnce({ status: 403 });
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.roster-base-rule-unverified');
    expect(api.rest.repos.getContent).not.toHaveBeenCalled();
  });

  it('blocks a skipped non-guarded Review without requiring the human roster', async () => {
    process.env.PR_APPROVAL_POLICY = approvalPolicy('off');
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    delete process.env.COPILOT_TRUSTED_HUMAN_IDS;
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.review-inconclusive');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('C1302: treats an unlisted PAT-backed User as automation requiring a trusted human decision', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull,
      user: { id: 99, login: 'other-automation', type: 'User' } } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toMatchObject({
        code: 'workflow.guarded-review-gate-blocked',
        message: expect.stringContaining('guarded-review-gate.human-review-required'),
        recovery: { id: 'guarded-review-human-required', variables: {} },
      });
    expect(api.rest.pulls.listReviews).toHaveBeenCalled();
  });

  it.each([undefined, '', '24,24', '24,23,31'])(
    'C1302: blocks an absent, invalid or bot-contaminated trusted human list: %s', async ids => {
      if (ids === undefined) delete process.env.COPILOT_TRUSTED_HUMAN_IDS;
      else process.env.COPILOT_TRUSTED_HUMAN_IDS = ids;
      const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.human-roster-unverified');
      expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
    });

  it('C1302: a User reviewer outside the attested human list cannot authorize a bot PR', async () => {
    process.env.COPILOT_TRUSTED_HUMAN_IDS = '25,31';
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull,
      user: { id: 23, login: 'vypbot', type: 'User' } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.human-review-required');
  });

  it('C1302: a second PAT-backed User outside the protected human roster needs a human decision', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull,
      user: { id: 99, login: 'other-automation', type: 'User' } } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.human-review-required');
    expect(api.rest.pulls.listReviews).toHaveBeenCalled();
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it.each(['missing', 'invalid', 'unavailable'] as const)(
    'C116: blocks a same-repository PR when the bot identity is %s', async condition => {
      const api = client();
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull,
        user: { id: 23, login: 'vypbot', type: 'User' },
      } });
      if (condition === 'missing') delete process.env.COPILOT_BOT_LOGIN;
      if (condition === 'invalid') process.env.COPILOT_BOT_LOGIN = ' invalid ';
      if (condition === 'unavailable') api.rest.users.getByUsername.mockRejectedValue(new Error('unavailable'));
      (github.getOctokit as jest.Mock).mockReturnValue(api);
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.bot-identity-unverified');
      expect(api.rest.pulls.listReviews).not.toHaveBeenCalled();
      expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
    });

  it('C116: cannot infer a human exemption when the configured bot is unknown', async () => {
    delete process.env.COPILOT_BOT_LOGIN;
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.bot-identity-unverified');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('rejects a ready-for-review event before reading an unrequired Review', async () => {
    const event = github.context.payload as { action?: string };
    event.action = 'ready_for_review';
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.unsupported-activity');
      expect(github.getOctokit).not.toHaveBeenCalled();
    } finally { delete event.action; }
  });

  it.each([
    ['no human approval', [], 'write', 'human-review-required'],
    ['stale human approval', [{ ...humanApproval, commit_id: 'c'.repeat(40) }], 'write', 'human-review-required'],
    ['read-only reviewer', [humanApproval], 'read', 'human-review-required'],
    ['unlisted writer', [{ ...humanApproval, user: { id: 26, login: 'other-writer', type: 'User' } }], 'write', 'human-review-required'],
    ['dismissed approval', [{ ...humanApproval, state: 'DISMISSED' }], 'write', 'human-review-required'],
    ['permission unavailable', [humanApproval], 'error', 'human-permission-unverified'],
  ])('blocks a same-repository bot PR with %s despite a clean Review',
    async (_label, reviews, permission, reason) => {
      process.env.COPILOT_BOT_LOGIN = 'vypbot';
      const api = client();
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 23, login: 'vypbot', type: 'User' } } });
      api.rest.pulls.listReviews.mockResolvedValue({ data: reviews });
      if (permission === 'error') api.rest.repos.getCollaboratorPermissionLevel.mockRejectedValue(new Error('denied'));
      else api.rest.repos.getCollaboratorPermissionLevel.mockResolvedValue({ data: { permission } });
      (github.getOctokit as jest.Mock).mockReturnValue(api);
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow(`guarded-review-gate.${reason}`);
      expect(core.summary.write).not.toHaveBeenCalled();
    });

  it('accepts a same-repository bot PR only with an authenticated current-head human writer approval', async () => {
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 23, login: 'vypbot', type: 'User' } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalledWith({
      owner: 'vypdev', repo: 'copilot', username: 'reviewer',
    });
    expect(core.summary.write).toHaveBeenCalled();
  });

  it.each([
    ['no required approval', [{ ...humanRule, parameters: { ...humanRule.parameters,
      required_approving_review_count: 0 } }], 'human-approval-rule-missing'],
    ['unreadable rule', null, 'human-approval-rule-unverified'],
  ])('blocks a bot PR with a human approval when the branch has %s', async (_label, rules, reason) => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 23, login: 'vypbot', type: 'User' } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    if (rules) api.request.mockResolvedValue({ data: rules });
    else api.request.mockRejectedValue(new Error('unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow(`guarded-review-gate.${reason}`);
    expect(api.rest.repos.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
    expect(core.summary.write).not.toHaveBeenCalled();
  });

  it('does not reinstate an older approval returned after a later changes request', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 23, login: 'vypbot', type: 'User' } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [
      { ...humanApproval, id: 73, state: 'CHANGES_REQUESTED' }, humanApproval,
    ] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.human-review-required');
    expect(api.rest.repos.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
  });

  it('reads the next review page before accepting a current-head human approval', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 23, login: 'vypbot', type: 'User' } } });
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      ...humanApproval, id: 1000 + index, state: 'COMMENTED',
      user: { id: 1000 + index, login: `reviewer-${index}`, type: 'User' },
    }));
    api.rest.pulls.listReviews.mockResolvedValueOnce({ data: firstPage })
      .mockResolvedValue({ data: [humanApproval] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.pulls.listReviews).toHaveBeenCalledTimes(2);
    expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalledWith({
      owner: 'vypdev', repo: 'copilot', username: 'reviewer',
    });
  });

  it('rejects a same-repository PR with no authenticated author identity', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: undefined } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.author-unverified');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it.each([
    ['missing login', { id: 31, type: 'User' }],
    ['missing type', { id: 31, login: 'alice' }],
    ['unrecognized type', { id: 31, login: 'alice', type: 'Organization' }],
  ])('rejects a same-repository PR with %s', async (_label, author) => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: author } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.author-unverified');
    expect(api.rest.users.getByUsername).not.toHaveBeenCalled();
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('rejects inconsistent author and configured bot IDs before accepting a bot PR', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull,
      user: { id: 31, login: 'vypbot', type: 'User' },
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.bot-identity-unverified');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('requires a human decision for a GitHub App bot author distinct from the configured PAT bot', async () => {
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 55, type: 'Bot', login: 'automation[bot]' } } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.human-review-required');
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalled();
  });

  it.each(['missing-identity', 'incomplete-history', 'active-bot-approval'] as const)(
    'fails closed for a bot PR with %s', async condition => {
      process.env.COPILOT_BOT_LOGIN = 'vypbot';
      const api = client();
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: { id: 23, login: 'vypbot', type: 'User' } } });
      if (condition === 'missing-identity') api.rest.pulls.get.mockResolvedValue({ data: {
        ...pull, user: { id: 23, login: 'vypbot', type: 'Bot' },
      } });
      api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
      if (condition === 'missing-identity') delete process.env.COPILOT_BOT_LOGIN;
      if (condition === 'incomplete-history') api.rest.pulls.listReviews.mockRejectedValue(new Error('unavailable'));
      if (condition === 'active-bot-approval') api.rest.pulls.listReviews.mockResolvedValue({ data: [
        humanApproval, { id: 73, state: 'APPROVED', commit_id: head, user: { id: 23, login: 'vypbot', type: 'Bot' } },
      ] });
      (github.getOctokit as jest.Mock).mockReturnValue(api);
      const reason = condition === 'missing-identity' ? 'bot-identity-unverified'
        : condition === 'incomplete-history' ? 'review-history-incomplete' : 'prior-bot-approval';
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow(`guarded-review-gate.${reason}`);
      expect(core.summary.write).not.toHaveBeenCalled();
    });

  it.each([
    ['the live PR is still draft', false, true],
    ['the event opened a draft that became ready at the same head', true, false],
  ])('does not authorize a gate from %s', async (_label, eventDraft, liveDraft) => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, draft: liveDraft } });
    const event = github.context.payload.pull_request as unknown as { draft: boolean };
    event.draft = eventDraft;
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.draft-unverified');
      expect(core.summary.write).not.toHaveBeenCalled();
    } finally { event.draft = false; }
  });

  it('accepts GitHub’s source-ref suffix on the required workflow run path', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockClear().mockResolvedValue({ data: {
      ...run, path: '.github/workflows/copilot_pull_request.yml@refs/heads/master',
    } });
    await runGuardedReviewWorkflowGate('job-token');
    expect(api.rest.checks.listForRef).toHaveBeenCalled();
  });

  it('rejects another workflow even when its run path carries a source-ref suffix', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockClear().mockResolvedValue({ data: {
      ...run, path: '.github/workflows/other.yml@refs/heads/master',
    } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.source-stale');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it.each([
    ['skipped analysis', 'COPILOT_GUARDED_ANALYSIS_JOB', 'skipped', 'analysis-incomplete'],
    ['missing writer', 'COPILOT_GUARDED_ACK_JOB', 'skipped', 'writer-unconfirmed'],
  ])('blocks %s before reading provider state', async (_label, key, value, reason) => {
    process.env[key] = value;
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow(`guarded-review-gate.${reason}`);
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toMatchObject({
      code: 'workflow.guarded-review-gate-blocked', retryable: false,
    });
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('blocks a neutral result even if the native Check is later altered', async () => {
    process.env.COPILOT_GUARDED_HANDOFF = encodeBugbotDeferredStatusCardHandoff(handoff('neutral'));
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.review-inconclusive');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('lets a verified fork with a current-head maintainer approval use the human decision path', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [
      { ...humanApproval, id: 71, user: { id: 25, login: 'other-reviewer', type: 'User' } },
      humanApproval,
    ] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await runGuardedReviewWorkflowGate('job-token');
      expect(core.summary.write).toHaveBeenCalled();
      expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', username: 'reviewer' });
      expect(api.graphql).toHaveBeenCalledWith(expect.stringContaining('WorkflowRun'), { id: 'WR_50' });
      expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it('blocks a fork with human approval when its required workflow source is absent', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    api.request.mockResolvedValueOnce({ data: [humanRule, strictRule] })
      .mockResolvedValueOnce({ data: [humanRule, strictRule] })
      .mockResolvedValueOnce({ data: [humanRule, strictRule] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.trusted-workflow-rule-missing');
      expect(core.summary.write).not.toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it('C1302: a fork review by an unlisted User cannot satisfy the human-decision path', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_TRUSTED_HUMAN_IDS = '31';
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.human-review-required');
    } finally { delete event.head.repo; }
  });

  it.each([undefined, '23,31'])(
    'C1302: a fork gate rejects an absent or bot-contaminated human roster: %s', async ids => {
      process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
      process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
      if (ids === undefined) delete process.env.COPILOT_TRUSTED_HUMAN_IDS;
      else process.env.COPILOT_TRUSTED_HUMAN_IDS = ids;
      const api = client();
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
      const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
      event.head.repo = { id: 18 };
      (github.getOctokit as jest.Mock).mockReturnValue(api);
      try {
        await expect(runGuardedReviewWorkflowGate('job-token'))
          .rejects.toThrow('guarded-review-gate.human-roster-unverified');
      } finally { delete event.head.repo; }
    });

  it('blocks a fork with an approved human when the effective rule requires zero approvals', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    api.request.mockResolvedValue({ data: [{ ...humanRule, parameters: {
      ...humanRule.parameters, required_approving_review_count: 0,
    } }] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.human-approval-rule-missing');
      expect(core.summary.write).not.toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it('finds an eligible fork approval after sixteen newer read-only reviewers', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const readOnlyReviewers = Array.from({ length: 16 }, (_, index) => ({ ...humanApproval, id: 73 + index,
      user: { id: 100 + index, login: `reader-${index + 1}`, type: 'User' } }));
    process.env.COPILOT_TRUSTED_HUMAN_IDS = [24, 25, 31, ...readOnlyReviewers.map(review => review.user.id)].join(',');
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval, ...readOnlyReviewers] });
    api.rest.repos.getCollaboratorPermissionLevel.mockImplementation(({ username }: { username: string }) =>
      Promise.resolve({ data: { permission: username === 'reviewer' ? 'write' : 'read' } }));
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await runGuardedReviewWorkflowGate('job-token');
      expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalledTimes(17);
      expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenNthCalledWith(1,
        { owner: 'vypdev', repo: 'copilot', username: 'reader-16' });
      expect(api.rest.repos.getCollaboratorPermissionLevel).toHaveBeenNthCalledWith(17,
        { owner: 'vypdev', repo: 'copilot', username: 'reviewer' });
      expect(core.summary.write).toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it.each([
    ['the live fork remains draft', false, true],
    ['the draft fork became ready without a new required attempt', true, false],
  ])('does not authorize a fork from %s', async (_label, eventDraft, liveDraft) => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, draft: liveDraft,
      head: { ...pull.head, repo: { id: 18 } } } });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } }; draft: boolean };
    event.head.repo = { id: 18 }; event.draft = eventDraft;
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.draft-unverified');
    } finally { delete event.head.repo; event.draft = false; }
  });

  it.each([
    ['no human review', [], 'write'],
    ['stale human review', [{ ...humanApproval, commit_id: 'c'.repeat(40) }], 'write'],
    ['read-only reviewer', [humanApproval], 'read'],
    ['dismissed human review', [{ ...humanApproval, state: 'DISMISSED' }], 'write'],
    ['later changes request from the same reviewer', [humanApproval,
      { ...humanApproval, id: 73, state: 'CHANGES_REQUESTED' }], 'write'],
    ['PR author approval', [{ ...humanApproval, user: { ...humanApproval.user, id: 31 } }], 'write'],
  ])('blocks a fork with %s even when branch rules require approval', async (_label, reviews, permission) => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: reviews });
    api.rest.repos.getCollaboratorPermissionLevel.mockResolvedValue({ data: { permission } });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.human-review-required');
      expect(core.summary.write).not.toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it('does not treat an unreadable human permission as approval', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [humanApproval] });
    api.rest.repos.getCollaboratorPermissionLevel.mockRejectedValue(new Error('unavailable'));
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.human-permission-unverified');
    } finally { delete event.head.repo; }
  });

  it.each([
    ['one approval for a two-approval rule', [humanApproval], false],
    ['two current writer approvals including a non-roster collaborator', [
      humanApproval, { id: 73, state: 'APPROVED', commit_id: head,
        user: { id: 26, login: 'other-reviewer', type: 'User' } },
    ], true],
    ['a dismissed second approval', [
      humanApproval, { id: 73, state: 'DISMISSED', commit_id: head,
        user: { id: 26, login: 'other-reviewer', type: 'User' } },
    ], false],
  ])('checks the effective approval count for a fork: %s', async (_label, reviews, allowed) => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: reviews });
    api.request.mockResolvedValue({ data: [{ ...humanRule, parameters: {
      ...humanRule.parameters, required_approving_review_count: 2,
    } }, strictRule, workflowRule] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      if (allowed) {
        await runGuardedReviewWorkflowGate('job-token');
        expect(core.summary.write).toHaveBeenCalled();
      } else {
        await expect(runGuardedReviewWorkflowGate('job-token'))
          .rejects.toThrow('guarded-review-gate.human-review-required');
      }
    } finally { delete event.head.repo; }
  });

  it('blocks a fork with an older still-APPROVED bot review even when analysis is skipped', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [{ id: 70, state: 'APPROVED',
      commit_id: 'c'.repeat(40), user: { id: 23 } }] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.prior-bot-approval');
    } finally { delete event.head.repo; }
  });

  it('permits a dismissed older bot review through the fork human-decision path', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [{ id: 70, state: 'DISMISSED',
      commit_id: 'c'.repeat(40), user: { id: 23 } }, humanApproval] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await runGuardedReviewWorkflowGate('job-token');
      expect(core.summary.write).toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it('still blocks a separate active bot approval when another bot review was dismissed', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.pulls.listReviews.mockResolvedValue({ data: [
      { id: 69, state: 'DISMISSED', commit_id: 'c'.repeat(40), user: { id: 23 } },
      { id: 70, state: 'APPROVED', commit_id: 'c'.repeat(40), user: { id: 23 } },
    ] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.prior-bot-approval');
    } finally { delete event.head.repo; }
  });

  it('does not trust a forged bot approval marker in an untrusted reviewer\'s body', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull,
      user: { id: 23, login: 'vypbot', type: 'User' }, head: { ...pull.head, repo: { id: 18 } } } });
    const forged = { id: 71, state: 'APPROVED', commit_id: head, user: { id: 26 },
      body: `<!-- copilot:guarded-approval:v1 head="${head}" -->` };
    api.rest.pulls.listReviews.mockResolvedValue({ data: [forged] });
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token'))
        .rejects.toThrow('guarded-review-gate.human-review-required');
      expect(core.summary.write).not.toHaveBeenCalled();
      api.rest.pulls.listReviews.mockResolvedValue({ data: [forged, humanApproval] });
      await runGuardedReviewWorkflowGate('job-token');
      expect(core.summary.write).toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it.each([
    ['missing bot identity', () => { delete process.env.COPILOT_BOT_LOGIN; }, 'bot-identity-unverified'],
    ['padded bot identity', () => { process.env.COPILOT_BOT_LOGIN = ' vypbot '; }, 'bot-identity-unverified'],
    ['unavailable source metadata', (api: ReturnType<typeof client>) => {
      api.rest.actions.getWorkflowRun.mockRejectedValue(new Error('unavailable'));
    }, 'source-stale'],
    ['unavailable bot identity', (api: ReturnType<typeof client>) => {
      api.rest.users.getByUsername.mockRejectedValue(new Error('unavailable'));
    }, 'bot-identity-unverified'],
    ['bot login mismatch', (api: ReturnType<typeof client>) => {
      api.rest.users.getByUsername.mockResolvedValue({ data: { id: 23, login: 'other-bot' } });
    }, 'bot-identity-unverified'],
    ['bot identity without a valid id', (api: ReturnType<typeof client>) => {
      api.rest.users.getByUsername.mockResolvedValue({ data: { id: 0, login: 'vypbot' } });
    }, 'bot-identity-unverified'],
    ['unavailable review history', (api: ReturnType<typeof client>) => {
      api.rest.pulls.listReviews.mockRejectedValue(new Error('denied'));
    }, 'review-history-incomplete'],
    ['malformed review history', (api: ReturnType<typeof client>) => {
      api.rest.pulls.listReviews.mockResolvedValue({ data: [{ state: 'APPROVED', user: { id: 23 } }] });
    }, 'review-history-incomplete'],
    ['oversized review page', (api: ReturnType<typeof client>) => {
      api.rest.pulls.listReviews.mockResolvedValue({ data: Array.from({ length: 101 }, () => humanApproval) });
    }, 'review-history-incomplete'],
    ['missing fork author identity', async (api: ReturnType<typeof client>) => {
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull, user: undefined } });
    }, 'fork-unverified'],
    ['changed base ref', (api: ReturnType<typeof client>) => {
      api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/develop',
        object: { type: 'commit', sha: 'e'.repeat(40) } } });
    }, 'source-stale'],
    ['retargeted base branch at the same commit', async (api: ReturnType<typeof client>) => {
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull, base: { ...pull.base, ref: 'release' } } });
      api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/release',
        object: { type: 'commit', sha: base } } });
    }, 'source-stale'],
    ['changed live head', async (api: ReturnType<typeof client>) => {
      const pull = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, sha: 'e'.repeat(40) } } });
    }, 'source-stale'],
  ])('fails a fork exception for %s', async (_label, arrange, reason) => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    await arrange(api);
    const event = github.context.payload.pull_request as unknown as { head: { repo?: { id: number } } };
    event.head.repo = { id: 18 };
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow(`guarded-review-gate.${reason}`);
      expect(core.summary.write).not.toHaveBeenCalled();
    } finally { delete event.head.repo; }
  });

  it('does not treat a skipped same-repository analysis as a fork exception', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'skipped';
    process.env.COPILOT_GUARDED_ACK_JOB = 'skipped';
    process.env.COPILOT_BOT_LOGIN = 'vypbot';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.fork-unverified');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('names a missing handoff before reading GitHub', async () => {
    delete process.env.COPILOT_GUARDED_HANDOFF;
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.handoff-missing');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('distinguishes a malformed handoff from an absent one', async () => {
    process.env.COPILOT_GUARDED_HANDOFF = 'malformed';
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.handoff-invalid');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('reports the failed analysis before its missing handoff', async () => {
    process.env.COPILOT_GUARDED_ANALYSIS_JOB = 'failure';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    await expect(runGuardedReviewWorkflowGate('job-token'))
      .rejects.toThrow('guarded-review-gate.analysis-incomplete');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('fails the closed event with a named reason even when no handoff was produced', async () => {
    const payload = github.context.payload as { action?: string };
    payload.action = 'closed';
    delete process.env.COPILOT_GUARDED_HANDOFF;
    try {
      await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.pull-closed');
      expect(github.getOctokit).not.toHaveBeenCalled();
    } finally { delete payload.action; }
  });

  it('presents the blocked gate with a specific English and Spanish recovery', async () => {
    delete process.env.COPILOT_GUARDED_HANDOFF;
    const failure = await runGuardedReviewWorkflowGate('job-token').catch(error => error);
    expect(renderApplicationErrorText(failure, resolveStaticApplicationErrorCatalog('en-US').message))
      .toContain('The required Bugbot Review gate rejected');
    expect(renderApplicationErrorText(failure, resolveStaticApplicationErrorCatalog('es-ES').message))
      .toContain('El gate obligatorio de Bugbot bloqueó el merge');
    expect(failure.message).toContain('guarded-review-gate.handoff-missing');
    expect(failure.message).toContain('emitted no Review handoff');
  });

  it('blocks when the workflow omits both source-job results', async () => {
    delete process.env.COPILOT_GUARDED_ANALYSIS_JOB;
    delete process.env.COPILOT_GUARDED_ACK_JOB;
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.analysis-incomplete');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it.each([
    ['head', { headSha: 'e'.repeat(40) }],
    ['base', { baseSha: 'e'.repeat(40) }],
    ['attempt', { sourceAttempt: 2 }],
  ])('rejects an event that disagrees with the %s in the protected handoff', async (_label, change) => {
    process.env.COPILOT_GUARDED_HANDOFF = encodeBugbotDeferredStatusCardHandoff({ ...handoff(), ...change,
      evidence: { ...handoff().evidence, headSha: 'headSha' in change ? change.headSha : head } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.source-stale');
    expect(github.getOctokit).not.toHaveBeenCalled();
  });

  it('rejects a stale base ref before considering the native Review Check', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/develop',
      object: { type: 'commit', sha: 'e'.repeat(40) } } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.source-stale');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('rejects a retargeted PR base branch even when both refs point to the same commit', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, base: { ...pull.base, ref: 'release' } } });
    api.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/release',
      object: { type: 'commit', sha: base } } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.source-stale');
    expect(api.rest.git.getRef).not.toHaveBeenCalled();
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('names an in-flight PR that closed before the gate could authorize it', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockClear().mockResolvedValue({ data: { ...pull, state: 'closed' } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.pull-closed');
    expect(api.rest.git.getRef).not.toHaveBeenCalled();
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
  });

  it('rejects a Check with a forged run URL, despite matching native identity fields', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const check = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1,
      check_runs: [{ ...check, details_url: 'https://github.com/vypdev/copilot/actions/runs/99/attempts/1' }],
    } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.review-unverified');
  });

  it('rejects an incomplete native Check inventory', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [] } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.review-unverified');
  });

  it('blocks an obsolete source run and an ambiguous native Check', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    api.rest.actions.getWorkflowRun.mockResolvedValueOnce({ data: { id: 50, repository: { id: 17 },
      event: 'pull_request', path: '.github/workflows/copilot_pull_request.yml',
      run_attempt: 1, status: 'completed',
    } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.source-stale');
    const duplicate = client(); (github.getOctokit as jest.Mock).mockReturnValue(duplicate);
    const check = (await duplicate.rest.checks.listForRef()).data.check_runs[0];
    duplicate.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2,
      check_runs: [check, { ...check, id: 71 }] } });
    await expect(runGuardedReviewWorkflowGate('job-token')).rejects.toThrow('guarded-review-gate.review-unverified');
  });
});
