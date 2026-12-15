import { approvalEvidenceError } from '../../application/errors/approval_evidence_error';
import * as github from '@actions/github';
import * as core from '@actions/core';
import { getGithubActionInput } from '../github_action_input';
import { ObservePullRequestApprovalUseCase } from '../../application/usecases/pull_request_approval/observe_pull_request_approval_use_case';
import { runPullRequestApprovalAction } from '../pull_request_approval_action';

const mockCollaboratorPermission = jest.fn();
const mockExecute = jest.fn().mockResolvedValue({
  decision: { status: 'pending', code: 'check-missing', detail: 'Waiting.' }, publication: 'published',
});

jest.mock('@actions/github', () => ({
  context: {
    payload: { repository: { id: 17 } }, repo: { owner: 'owner', repo: 'repo' },
    eventName: 'workflow_dispatch', actor: 'maintainer',
  },
  getOctokit: jest.fn(),
}));
jest.mock('@actions/core', () => ({
  info: jest.fn(), summary: { addRaw: jest.fn(), write: jest.fn() },
}));
jest.mock('../github_action_input', () => ({ getGithubActionInput: jest.fn() }));
jest.mock('../../application/usecases/pull_request_approval/observe_pull_request_approval_use_case', () => ({
  ObservePullRequestApprovalUseCase: jest.fn(),
}));
jest.mock('../../data/repository/pull_request/pull_request_approval_repository', () => ({
  PullRequestApprovalRepository: jest.fn().mockImplementation(() => ({})),
}));

function context(): { payload: Record<string, unknown>; repo: { owner: string; repo: string }; eventName: string; actor: string } {
  return github.context as unknown as ReturnType<typeof context>;
}

describe('trusted PR approval Action route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    context().payload = { repository: { id: 17 } };
    context().eventName = 'workflow_dispatch';
    context().actor = 'maintainer';
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) => name === 'pr-approval-pr-number' ? '42' : '');
    (ObservePullRequestApprovalUseCase as jest.Mock).mockImplementation(() => ({ execute: mockExecute }));
    (core.summary.addRaw as jest.Mock).mockReturnValue(core.summary);
    (core.summary.write as jest.Mock).mockResolvedValue(undefined);
    mockCollaboratorPermission.mockResolvedValue({ data: { permission: 'write' } });
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: { repos: {
      getCollaboratorPermissionLevel: mockCollaboratorPermission,
    } } });
    mockExecute.mockResolvedValue({ decision: { status: 'pending', code: 'check-missing', detail: 'Waiting.' }, publication: 'published' });
  });

  it('requires an immutable repository ID in the event payload', async () => {
    context().payload = {};
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('bound repository ID');
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('requires a positive manual PR number and repository write permission', async () => {
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) => name === 'pr-approval-pr-number' ? '0' : '');
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('positive PR number');
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) => name === 'pr-approval-pr-number' ? '42' : '');
    const octokit = github.getOctokit('pat');
    mockCollaboratorPermission.mockResolvedValue({ data: { permission: 'read' } });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('repository write permission');
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('keeps shadow out of approval policy and fails closed for an enforcement request', async () => {
    let mode = 'shadow';
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) =>
      name === 'pr-approval-pr-number' ? '42' : name === 'bugbot-verification-mode' ? mode : '');
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).toHaveBeenCalledTimes(1);
    mode = 'enforced';
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('qualified verification profile');
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it('rechecks one authorized manual PR', async () => {
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).toHaveBeenCalledWith({ owner: 'owner', repository: 'repo', repositoryId: 17, pullNumber: 42 });
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });

  it('writes the recovery summary and fails when assessment publication is lost', async () => {
    mockExecute.mockResolvedValue({
      decision: { status: 'already-approved', code: 'approved', detail: 'Approved.' },
      reviewId: 19,
      publication: 'failed',
    });
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('PR(s) 42');
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });

  it('fails closed when a review post has an unknown result', async () => {
    mockExecute.mockResolvedValue({
      decision: { status: 'pending', code: 'publication-unknown', detail: 'Unknown.' },
      publication: 'published',
    });
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('PR(s) 42');
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });
  it.each(['compensation-policy-changed', 'compensation-policy-unavailable',
    'compensation-evidence-unavailable', 'compensation-superseded'])(
    'fails the observer run without publishing an assessment when %s', async code => {
      mockExecute.mockResolvedValue({
        decision: { status: 'pending', code, detail: 'An earlier approval may remain active.' },
        evidence: { headSha: 'a'.repeat(40), baseSha: 'b'.repeat(40), checks: [] },
        mode: 'guarded', publication: 'not-applicable',
      });
      await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('PR(s) 42');
      const summary = (core.summary.addRaw as jest.Mock).mock.calls.map(call => call[0]).join('');
      const plainSummary = summary.split('\\').join('');
      expect(plainSummary).toContain(code);
      expect(summary).toContain('native reviews');
      expect(plainSummary).toContain('not-applicable');
      expect(core.summary.write).toHaveBeenCalledTimes(1);
    });
  it.each(['policy-unavailable', 'invalid-policy'])('fails with actionable safe recovery for %s before evidence exists', async code => {
    mockExecute.mockResolvedValue({
      decision: { status: 'blocked', code, detail: 'private provider diagnostic' },
      publication: 'not-applicable',
    });
    await expect(runPullRequestApprovalAction('pat')).rejects.toThrow('PR(s) 42');
    const summary = (core.summary.addRaw as jest.Mock).mock.calls.map(call => call[0]).join('');
    expect(summary).toContain(code);
    expect(summary).toContain(code === 'policy-unavailable' ? 'runtime PAT can read Actions Variables' : 'correct PR_APPROVAL_POLICY');
    expect(summary).toContain('Existing PRs and reviews are unchanged');
    expect(summary).not.toContain('private');
    expect(core.summary.write).toHaveBeenCalledTimes(1);
  });

  it('uses one unambiguous workflow_run PR association as a wakeup', async () => {
    context().eventName = 'workflow_run';
    context().payload = { repository: { id: 17 }, action: 'completed', workflow_run: {
      head_repository: { id: 17 }, pull_requests: [{ number: 42 }], head_sha: 'a'.repeat(40),
    } };
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it.each(['normal', 'provider-failure', 'dry-run'])('recovers the abandoned presentation check independently of approval (%s)', async mode => {
    const head = 'a'.repeat(40);
    const base = 'b'.repeat(40);
    const restoration = process.env.COPILOT_APPROVAL_CHECK_TOKEN;
    process.env.COPILOT_APPROVAL_CHECK_TOKEN = 'check-token';
    context().eventName = 'workflow_run';
    context().payload = { repository: { id: 17 }, action: 'completed', workflow_run: {
      id: 14, run_attempt: 2, status: 'completed', conclusion: 'failure', event: 'pull_request',
      path: '.github/workflows/copilot_pull_request.yml', repository: { id: 17 }, head_repository: { id: 17 },
      pull_requests: [{ number: 42, head: { sha: head, repo: { id: 17 } }, base: { sha: base, repo: { id: 17 } } }],
    } };
    const listForRef = jest.fn().mockResolvedValue({ data: { total_count: 1, check_runs: [{
      id: 55, name: 'Copilot / Review', status: 'in_progress', head_sha: head, app: { slug: 'github-actions' },
      external_id: `bugbot:42:${base}:${head}:default:14:2`, output: { summary: 'Last observed at 37/109 partitions' },
    }] } });
    const update = mode === 'provider-failure' ? jest.fn().mockRejectedValue(new Error('optional write failed')) : jest.fn();
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: { checks: { listForRef, update } } });
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) => name === 'bugbot-dry-run' && mode === 'dry-run' ? 'true' : '');
    try {
      await runPullRequestApprovalAction('pat');
      expect(mockExecute).toHaveBeenCalledWith({ owner: 'owner', repository: 'repo', repositoryId: 17, pullNumber: 42 });
      if (mode === 'dry-run') {
        expect(listForRef).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
      } else {
        expect(github.getOctokit).toHaveBeenCalledWith('check-token');
        expect(update).toHaveBeenCalledWith(expect.objectContaining({ check_run_id: 55, status: 'completed', conclusion: 'failure' }));
        if (mode === 'provider-failure') expect(core.info).toHaveBeenCalledWith(expect.stringContaining('could not be closed'));
      }
    } finally {
      if (restoration === undefined) delete process.env.COPILOT_APPROVAL_CHECK_TOKEN;
      else process.env.COPILOT_APPROVAL_CHECK_TOKEN = restoration;
    }
  });

  it('skips an ambiguous or foreign workflow_run association', async () => {
    context().eventName = 'workflow_run';
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) =>
      name === 'bugbot-verification-mode' ? 'enforced' : '');
    context().payload = { repository: { id: 17 }, action: 'completed', workflow_run: {
      head_repository: { id: 17 }, pull_requests: [{ number: 42 }, { number: 43 }], head_sha: 'a'.repeat(40),
    } };
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).not.toHaveBeenCalled();
    context().payload = { repository: { id: 17 }, action: 'completed', workflow_run: {
      head_repository: { id: 18 }, pull_requests: [{ number: 42 }], head_sha: 'a'.repeat(40),
    } };
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('resolves an unassociated pull_request CI wakeup by its test-merge SHA', async () => {
    const mergeSha = 'c'.repeat(40);
    context().eventName = 'workflow_run';
    context().payload = { repository: { id: 17 }, action: 'completed', workflow_run: {
      head_repository: { id: 17 }, pull_requests: [], head_sha: mergeSha,
    } };
    (github.getOctokit as jest.Mock).mockReturnValue({ paginate: { iterator: jest.fn(async function* () {
      yield { data: [{ number: 42, head: { sha: 'a'.repeat(40), repo: { id: 17 } }, merge_commit_sha: mergeSha }] };
    }) }, rest: { pulls: { list: jest.fn() } } });
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).toHaveBeenCalledWith(expect.objectContaining({ pullNumber: 42 }));
  });

  it('resolves a branch-qualified trusted producer wakeup by its PR source SHA', async () => {
    const sourceSha = 'a'.repeat(40);
    context().eventName = 'workflow_run';
    context().payload = { repository: { id: 17, default_branch: 'master' }, action: 'completed', workflow_run: {
      path: '.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/master',
      display_title: `Copilot verification · ${sourceSha}`,
      head_repository: { id: 17 }, pull_requests: [], head_sha: 'd'.repeat(40),
    } };
    (github.getOctokit as jest.Mock).mockReturnValue({ paginate: { iterator: jest.fn(async function* () {
      yield { data: [{ number: 42, head: { sha: sourceSha, repo: { id: 17 } } }] };
    }) }, rest: { pulls: { list: jest.fn() } } });
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).toHaveBeenCalledWith(expect.objectContaining({ pullNumber: 42 }));
  });

  it('rejects a producer wakeup without a valid source revision even if GitHub associates one PR', async () => {
    context().eventName = 'workflow_run';
    context().payload = { repository: { id: 17, default_branch: 'master' }, action: 'completed', workflow_run: {
      path: '.github/workflows/copilot_bugbot_verification_producer.yml',
      display_title: 'Copilot verification · invalid',
      head_repository: { id: 17 }, pull_requests: [{ number: 42 }], head_sha: 'd'.repeat(40),
    } };
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('stops an unassociated wakeup after the bounded open-PR scan', async () => {
    context().eventName = 'workflow_run';
    context().payload = { repository: { id: 17 }, action: 'completed', workflow_run: {
      head_repository: { id: 17 }, pull_requests: [], head_sha: 'a'.repeat(40),
    } };
    (github.getOctokit as jest.Mock).mockReturnValue({ paginate: { iterator: jest.fn(async function* () {
      yield { data: Array.from({ length: 3001 }, (_, index) => ({ number: index + 100,
        head: { sha: 'b'.repeat(40), repo: { id: 17 } } })) };
    }) }, rest: { pulls: { list: jest.fn() } } });
    await runPullRequestApprovalAction('pat');
    expect(mockExecute).not.toHaveBeenCalled();
  });
});


describe('causal Action evidence failures', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    context().payload = { repository: { id: 17 } }; context().eventName = 'workflow_dispatch';
    (getGithubActionInput as jest.Mock).mockImplementation((name: string) => name === 'pr-approval-pr-number' ? '42' : '');
    (ObservePullRequestApprovalUseCase as jest.Mock).mockImplementation(() => ({ execute: mockExecute }));
    (core.summary.addRaw as jest.Mock).mockReturnValue(core.summary);
    (github.getOctokit as jest.Mock).mockReturnValue({ rest: { repos: { getCollaboratorPermissionLevel: jest.fn().mockResolvedValue({ data: { permission: 'write' } }) } } });
  });
it.each(['http-403', 'http-503'] as const)('preserves %s operation, retryability and correlation through the Action boundary', async reason => {
  const failure = approvalEvidenceError('jobs', reason);
  mockExecute.mockResolvedValue({ failure, decision: { status: 'blocked', code: 'evidence-unavailable', detail: 'SECRET' }, publication: 'not-applicable' });
  await expect(runPullRequestApprovalAction('pat')).rejects.toBe(failure);
  const summary = (core.summary.addRaw as jest.Mock).mock.calls.map(call => call[0]).join('');
  expect(summary).toContain(`jobs (${reason})`); expect(summary).toContain('actions-read');
  expect(summary).toContain(failure.correlationId); expect(summary).not.toContain('SECRET');
  expect(core.summary.write).toHaveBeenCalled();
});

});
