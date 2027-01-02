import * as github from '@actions/github';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GithubGuardedReviewRecheckAdapter } from '../github_guarded_review_recheck_adapter';
import { DEFAULT_PULL_REQUEST_APPROVAL_POLICY } from '../../../domain/pull_request_approval_policy';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn(),
  context: { serverUrl: 'https://github.com', apiUrl: 'https://api.github.com' },
}));

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const sourceSha = 'd'.repeat(40);
const policy = JSON.stringify({ ...DEFAULT_PULL_REQUEST_APPROVAL_POLICY,
  mode: 'guarded', producerAttested: true,
  testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
  coverage: { mode: 'check', checkName: 'CI Check' },
});
const target = { owner: 'vypdev', repository: 'copilot', pullNumber: 42, expectedHeadSha: head };
const source = readFileSync(join(process.cwd(), '.github/workflows/copilot_pull_request.yml'), 'utf8');

function client() {
  const review = { id: 90, name: 'Copilot / Review', app: { slug: 'github-actions' },
    head_sha: head, status: 'completed', conclusion: 'success',
    external_id: `bugbot:42:${base}:${head}:default:50:1` };
  const gate = { id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
    run_attempt: 1, status: 'completed', conclusion: 'success' };
  const run = { id: 50, repository: { id: 17 }, head_repository: { id: 17 },
    node_id: 'workflow-run-50',
    event: 'pull_request', path: '.github/workflows/copilot_pull_request.yml',
    head_sha: head, head_branch: 'feature/42-example', run_attempt: 1,
    status: 'completed', conclusion: 'success', created_at: new Date().toISOString(),
    pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } }] };
  return { graphql: jest.fn().mockResolvedValue({ node: { databaseId: 50, file: {
    path: '.github/workflows/copilot_pull_request.yml', repositoryName: 'vypdev/copilot',
    repositoryFileUrl: `https://github.com/vypdev/copilot/blob/${sourceSha}/.github/workflows/copilot_pull_request.yml`,
  } } }), request: jest.fn().mockResolvedValue({ data: [
    { type: 'workflows', parameters: { workflows: [{ path: '.github/workflows/copilot_pull_request.yml',
      repository_id: 891781467, ref: 'refs/heads/master', sha: sourceSha }] } },
  ] }), rest: {
    actions: {
      getRepoVariable: jest.fn().mockResolvedValue({ data: { value: policy } }),
      getOrgVariable: jest.fn(),
      getWorkflowRun: jest.fn().mockResolvedValueOnce({ data: run }).mockResolvedValue({ data: {
        ...run, run_attempt: 2, status: 'in_progress', conclusion: null,
      } }),
      getJobForWorkflowRun: jest.fn().mockResolvedValue({ data: { ...gate, run_id: 50 } }),
      listJobsForWorkflowRunAttempt: jest.fn().mockImplementation(async ({ attempt_number }: { attempt_number: number }) => ({ data: {
        total_count: 1, jobs: attempt_number === 1 ? [gate] : [{ ...gate, id: 92, run_attempt: 2,
          status: 'queued', conclusion: null }],
      } })),
      reRunWorkflow: jest.fn().mockResolvedValue({ status: 201 }),
    },
    pulls: { get: jest.fn().mockResolvedValue({ data: { state: 'open', number: 42,
      head: { sha: head, ref: 'feature/42-example', repo: { id: 17 } },
      base: { sha: base, ref: 'develop', repo: { id: 17 } },
    } }) },
    repos: { compareCommits: jest.fn().mockResolvedValue({ data: { status: 'ahead' } }),
      getContent: jest.fn().mockResolvedValue({ data: { type: 'file', encoding: 'base64',
        content: Buffer.from(source).toString('base64') } }),
    },
    checks: { listForRef: jest.fn().mockResolvedValue({ data: { total_count: 1, check_runs: [review] } }) },
  } };
}

function recommend(api: ReturnType<typeof client>) {
  api.rest.actions.getRepoVariable.mockResolvedValue({ data: { value: JSON.stringify({
    ...JSON.parse(policy), mode: 'recommend',
  }) } });
}

async function forkClient() {
  const api = client();
  const pull = (await api.rest.pulls.get()).data;
  api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
  const associated = { number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } };
  api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
    id: 9001, name: 'Copilot / Guarded Merge Gate', head_sha: head,
    app: { slug: 'github-actions' }, status: 'completed',
    details_url: 'https://github.com/vypdev/copilot/actions/runs/50/job/91',
    pull_requests: [associated],
  }] } });
  api.rest.actions.getJobForWorkflowRun.mockResolvedValue({ data: {
    id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
    run_attempt: 1, status: 'completed', run_id: 50,
    check_run_url: 'https://api.github.com/repos/vypdev/copilot/check-runs/9001',
  } });
  const originalRun = (await api.rest.actions.getWorkflowRun()).data;
  const run = { ...originalRun, head_repository: { id: 18 }, pull_requests: [associated] };
  api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: run })
    .mockResolvedValue({ data: { ...run, run_attempt: 2, status: 'in_progress' } });
  return { api, run };
}

function createAdapter(token: string, pause?: (ms: number) => Promise<void>,
  branches?: { readonly mainBranch: string; readonly developmentBranch: string }) {
  return new GithubGuardedReviewRecheckAdapter(token, pause, branches, 'checks-token');
}

describe('guarded Review comment rerun', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reruns the exact completed PR workflow and observes a pending gate on the next attempt', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const adapter = createAdapter('pat');
    expect(await adapter.inspect(target)).toBe('guarded');
    expect(await adapter.rerun(target)).toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true });
    expect(api.graphql).toHaveBeenCalledWith(expect.stringContaining('WorkflowRun'), { id: 'workflow-run-50' });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', run_id: 50 });
  });

  it('rejects a public-host executed workflow file on an Enterprise installation before dispatch', async () => {
    const context = github.context as { serverUrl: string; apiUrl: string };
    const previous = { serverUrl: context.serverUrl, apiUrl: context.apiUrl };
    const enterprise = 'https://ghe.example.test';
    context.serverUrl = enterprise;
    context.apiUrl = `${enterprise}/api/v3`;
    try {
      const mismatched = client(); (github.getOctokit as jest.Mock).mockReturnValue(mismatched);
      await expect(createAdapter('pat').rerun(target)).rejects.toThrow('source-run-unverified');
      expect(mismatched.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
    } finally { Object.assign(context, previous); }
  });

  it('reruns a source-bound executed workflow file from the trusted Enterprise origin', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const context = github.context as { serverUrl: string; apiUrl: string };
    const previous = { serverUrl: context.serverUrl, apiUrl: context.apiUrl };
    const enterprise = 'https://ghe.example.test';
    context.serverUrl = enterprise;
    context.apiUrl = `${enterprise}/api/v3`;
    try {
      const current = (await api.graphql()).node;
      api.graphql.mockResolvedValue({ node: { ...current, file: { ...current.file,
        repositoryFileUrl: `${enterprise}/vypdev/copilot/blob/${sourceSha}/.github/workflows/copilot_pull_request.yml`,
      } } });
      await expect(createAdapter('pat').rerun(target)).resolves.toEqual({
        runUrl: `${enterprise}/vypdev/copilot/actions/runs/50/attempts/2`, gateObserved: true,
      });
      expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
    } finally { Object.assign(context, previous); }
  });

  it('reads native Checks with the job token while using the workflow PAT for the rerun', async () => {
    const pat = client();
    const checks = client();
    (github.getOctokit as jest.Mock).mockImplementation((token: string) =>
      token === 'pat' ? pat : token === 'checks-token' ? checks : undefined);
    await createAdapter('pat').rerun(target);
    expect(checks.rest.checks.listForRef).toHaveBeenCalled();
    expect(pat.rest.checks.listForRef).not.toHaveBeenCalled();
    expect(pat.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
    expect(checks.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', []],
    ['another PR', [{ number: 99, head: { sha: head }, base: { sha: base, ref: 'develop' } }]],
    ['stale base', [{ number: 42, head: { sha: head }, base: { sha: 'c'.repeat(40), ref: 'develop' } }]],
  ])('does not rerun a same-repository workflow with %s PR association', async (_label, association) => {
    const api = client();
    const original = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset()
      .mockResolvedValueOnce({ data: { ...original, pull_requests: association } })
      .mockResolvedValue({ data: { ...original, run_attempt: 2, status: 'in_progress' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    const rerun = createAdapter('pat').rerun(target);
    await expect(rerun).rejects.toThrow('source-run-association-unverified');
    await expect(rerun).rejects.toThrow('start a fresh Review');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('blocks guarded rechecks without the job-local Checks credential', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(new GithubGuardedReviewRecheckAdapter('pat').rerun(target))
      .rejects.toThrow('check-token-unavailable');
    expect(api.rest.checks.listForRef).not.toHaveBeenCalled();
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('names an unavailable initial PR revision before any recheck dispatch', async () => {
    const api = client();
    api.rest.pulls.get.mockRejectedValue(new Error('unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-revision-unavailable');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each(['head', 'base', 'base branch'] as const)(
    'does not dispatch a guarded recheck after the PR %s changes during provenance reads', async changedPart => {
      const api = client();
      const initial = (await api.rest.pulls.get()).data;
      const changed = changedPart === 'head'
        ? { ...initial, head: { ...initial.head, sha: 'c'.repeat(40) } }
        : changedPart === 'base'
          ? { ...initial, base: { ...initial.base, sha: 'c'.repeat(40) } }
          : { ...initial, base: { ...initial.base, ref: 'release' } };
      api.rest.pulls.get.mockReset().mockResolvedValueOnce({ data: initial })
        .mockResolvedValue({ data: changed });
      (github.getOctokit as jest.Mock).mockReturnValue(api);
      await expect(createAdapter('pat').rerun(target))
        .rejects.toThrow('source-stale');
      expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
    });

  it('does not report a successful recheck after the PR changes during dispatch', async () => {
    const api = client();
    const initial = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockReset().mockResolvedValueOnce({ data: initial })
      .mockResolvedValueOnce({ data: initial })
      .mockResolvedValue({ data: { ...initial, head: { ...initial.head, sha: 'c'.repeat(40) } } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-stale');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it.each(['before', 'after'] as const)(
    'names an unavailable PR revision %s dispatch without claiming a successful recheck', async phase => {
      const api = client();
      const initial = (await api.rest.pulls.get()).data;
      api.rest.pulls.get.mockReset().mockResolvedValueOnce({ data: initial });
      if (phase === 'after') api.rest.pulls.get.mockResolvedValueOnce({ data: initial });
      api.rest.pulls.get.mockRejectedValue(new Error('unavailable'));
      (github.getOctokit as jest.Mock).mockReturnValue(api);
      await expect(createAdapter('pat').rerun(target))
        .rejects.toThrow('source-revision-unavailable');
      expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(phase === 'after' ? 1 : 0);
    });

  it('rejects a new gate attempt whose workflow run moved to a different head', async () => {
    const api = client();
    const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: run })
      .mockResolvedValue({ data: { ...run, run_attempt: 2, status: 'in_progress',
        head_sha: 'c'.repeat(40) } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it('reruns an associated fork gate when the source run omits PR association and has no Review Check', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: {
      ...run, head_repository: { id: 18 }, pull_requests: undefined,
    } }).mockResolvedValue({ data: { ...run, head_repository: { id: 18 },
      pull_requests: undefined, run_attempt: 2, status: 'in_progress' } });
    const gateCheck = { id: 9001, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed',
      details_url: 'https://github.com/vypdev/copilot/actions/runs/50/job/91',
      pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } }] };
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [gateCheck] } });
    api.rest.actions.getJobForWorkflowRun.mockResolvedValue({ data: {
      id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      run_attempt: 1, status: 'completed', run_id: 50,
      check_run_url: 'https://api.github.com/repos/vypdev/copilot/check-runs/9001',
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    const adapter = createAdapter('pat');
    expect(await adapter.inspect(target)).toBe('guarded');
    expect(await adapter.rerun(target))
      .toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true });
    expect(api.rest.actions.getJobForWorkflowRun).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', job_id: 91 });
  });

  it('accepts a fork gate whose web and API job links use the configured Enterprise hosts', async () => {
    const { api } = await forkClient();
    const server = 'https://ghe.example.test';
    const apiServer = 'https://ghe.example.test/api/v3';
    const context = github.context as { serverUrl: string; apiUrl: string };
    const previous = { serverUrl: context.serverUrl, apiUrl: context.apiUrl };
    context.serverUrl = server;
    context.apiUrl = apiServer;
    const check = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      ...check, details_url: server + '/vypdev/copilot/actions/runs/50/job/91',
    }] } });
    const job = (await api.rest.actions.getJobForWorkflowRun()).data;
    api.rest.actions.getJobForWorkflowRun.mockResolvedValue({ data: {
      ...job, check_run_url: apiServer + '/repos/vypdev/copilot/check-runs/9001',
    } });
    const executed = (await api.graphql()).node;
    api.graphql.mockResolvedValue({ node: { ...executed, file: { ...executed.file,
      repositoryFileUrl: `${server}/vypdev/copilot/blob/${sourceSha}/.github/workflows/copilot_pull_request.yml`,
    } } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(createAdapter('pat').rerun(target)).resolves.toEqual({
        runUrl: server + '/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true,
      });
    } finally { Object.assign(context, previous); }
  });

  it('rejects a fork gate link on a host other than the configured Enterprise host', async () => {
    const { api } = await forkClient();
    const context = github.context as { serverUrl: string; apiUrl: string };
    const previous = { serverUrl: context.serverUrl, apiUrl: context.apiUrl };
    context.serverUrl = 'https://ghe.example.test';
    context.apiUrl = 'https://ghe.example.test/api/v3';
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(createAdapter('pat').rerun(target)).rejects.toThrow('fork-gate-job-unverified');
      expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
    } finally { Object.assign(context, previous); }
  });

  it('rejects a fork job whose reverse Check URL points to the wrong API host', async () => {
    const { api } = await forkClient();
    const context = github.context as { serverUrl: string; apiUrl: string };
    const previous = { serverUrl: context.serverUrl, apiUrl: context.apiUrl };
    context.serverUrl = 'https://ghe.example.test';
    context.apiUrl = 'https://ghe.example.test/api/v3';
    const check = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      ...check, details_url: context.serverUrl + '/vypdev/copilot/actions/runs/50/job/91',
    }] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    try {
      await expect(createAdapter('pat').rerun(target)).rejects.toThrow('fork-gate-job-unverified');
      expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
    } finally { Object.assign(context, previous); }
  });

  it.each([
    ['unavailable gate Check inventory', (api: ReturnType<typeof client>) => {
      api.rest.checks.listForRef.mockRejectedValue(new Error('unavailable'));
    }, 'fork-gate-inventory-unavailable'],
    ['unavailable gate job', (api: ReturnType<typeof client>) => {
      api.rest.actions.getJobForWorkflowRun.mockRejectedValue(new Error('unavailable'));
    }, 'fork-gate-job-unverified'],
  ])('blocks a fork recheck with %s', async (_label, arrange, reason) => {
    const { api } = await forkClient();
    arrange(api);
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow(reason);
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    ['another PR', { number: 99, head: { sha: head }, base: { sha: base, ref: 'develop' } }],
    ['another head', { number: 42, head: { sha: 'c'.repeat(40) }, base: { sha: base, ref: 'develop' } }],
    ['another base commit', { number: 42, head: { sha: head }, base: { sha: 'c'.repeat(40), ref: 'develop' } }],
    ['another base branch', { number: 42, head: { sha: head }, base: { sha: base, ref: 'release' } }],
  ])('rejects a fork source run associated with %s', async (_label, association) => {
    const { api, run } = await forkClient();
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValue({ data: {
      ...run, pull_requests: [association],
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-association-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('blocks a fork gate Check without the target PR association', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed', pull_requests: [],
    }] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('fork-gate-association-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('blocks a fork gate Check bound to an older base commit', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed',
      pull_requests: [{ number: 42, head: { sha: head },
        base: { sha: 'c'.repeat(40), ref: 'develop' } }],
    }] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('fork-gate-association-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('does not fall back to an older associated gate when the newest fork gate has stale evidence', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    const check = { name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed',
      pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } }] };
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [
      { ...check, id: 91 }, { ...check, id: 92, pull_requests: [{ number: 42, head: { sha: head },
        base: { sha: 'c'.repeat(40), ref: 'develop' } }] },
    ] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('fork-gate-association-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('selects the latest gate associated with this fork PR even if another PR shares the head', async () => {
    const { api } = await forkClient();
    const original = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [original, {
      ...original, id: 9002, pull_requests: [{ number: 99, head: { sha: head },
        base: { sha: base, ref: 'develop' } }],
    }] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .resolves.toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it('rejects a fork gate run whose head repository differs from the PR', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed',
      details_url: 'https://github.com/vypdev/copilot/actions/runs/50/job/91',
      pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } }],
    }] } });
    api.rest.actions.getJobForWorkflowRun.mockResolvedValue({ data: {
      id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      run_attempt: 1, status: 'completed', run_id: 50,
      check_run_url: 'https://api.github.com/repos/vypdev/copilot/check-runs/91',
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('rejects a fork gate Check that does not map to the reported Actions job', async () => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      id: 9001, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed',
      details_url: 'https://github.com/vypdev/copilot/actions/runs/50/job/91',
      pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } }],
    }] } });
    api.rest.actions.getJobForWorkflowRun.mockResolvedValue({ data: {
      id: 92, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      status: 'completed', run_id: 50, run_attempt: 1,
      check_run_url: 'https://api.github.com/repos/vypdev/copilot/check-runs/9001',
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('fork-gate-job-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    ['https://github.com/other/copilot/actions/runs/50/job/91',
      'https://api.github.com/repos/vypdev/copilot/check-runs/9001'],
    ['https://github.com/vypdev/copilot/actions/runs/50/job/91',
      'https://api.github.com/repos/vypdev/copilot/check-runs/9002'],
  ])('rejects a fork gate whose job link and reverse Check association disagree', async (detailsUrl, checkRunUrl) => {
    const api = client();
    const pull = (await api.rest.pulls.get()).data;
    api.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { id: 18 } } } });
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [{
      id: 9001, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      app: { slug: 'github-actions' }, status: 'completed', details_url: detailsUrl,
      pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base, ref: 'develop' } }],
    }] } });
    api.rest.actions.getJobForWorkflowRun.mockResolvedValue({ data: {
      id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
      run_attempt: 1, status: 'completed', run_id: 50, check_run_url: checkRunUrl,
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('fork-gate-job-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('names the missing Actions write grant when GitHub denies the guarded rerun', async () => {
    const api = client();
    api.rest.actions.reRunWorkflow.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('Actions write');
  });

  it('reports an uncertain rerun response without claiming the workflow started', async () => {
    const api = client();
    api.rest.actions.reRunWorkflow.mockRejectedValue(Object.assign(new Error('unavailable'), { status: 502 }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('could not confirm the workflow rerun request');
  });

  it('accepts a source workflow path qualified by its trusted ref', async () => {
    const api = client();
    const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: {
      ...run, path: '.github/workflows/copilot_pull_request.yml@refs/heads/master',
    } }).mockResolvedValue({ data: { ...run, run_attempt: 2, status: 'in_progress' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await createAdapter('pat').rerun(target))
      .toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true });
  });

  it('rejects a different source workflow even with a trusted ref suffix', async () => {
    const api = client();
    const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValue({ data: {
      ...run, path: '.github/workflows/other.yml@refs/heads/master',
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('keeps recommendation mode on the ordinary comment Review path when no required workflow exists', async () => {
    const api = client(); api.rest.actions.getRepoVariable.mockResolvedValue({ data: { value: JSON.stringify({
      ...JSON.parse(policy), mode: 'recommend',
    }) } });
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await createAdapter('pat').inspect(target)).toBe('ordinary');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('inspects effective branch rules for a comment Review even while approval is off', async () => {
    const api = client(); api.rest.actions.getRepoVariable.mockResolvedValue({ data: { value: JSON.stringify({
      ...JSON.parse(policy), mode: 'off',
    }) } });
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await createAdapter('pat').inspect(target)).toBe('ordinary');
    expect(api.request).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/rules/branches/{branch}',
      expect.objectContaining({ branch: 'develop' }));
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('uses the ordinary Review path when guarded policy has no required workflow on the PR base', async () => {
    const api = client();
    api.rest.pulls.get.mockResolvedValue({ data: { state: 'open', base: { ref: 'topic' } } });
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await createAdapter('pat').inspect(target)).toBe('ordinary');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('blocks a guarded target whose effective branch rule lost the required workflow', async () => {
    const api = client();
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').inspect(target))
      .rejects.toThrow('required-workflow-missing');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('uses configured branch names when deciding whether a missing rule is guarded', async () => {
    const api = client();
    api.rest.pulls.get.mockResolvedValue({ data: { state: 'open', base: { ref: 'integration' } } });
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    const adapter = createAdapter('pat', undefined, {
      mainBranch: 'main', developmentBranch: 'integration',
    });
    await expect(adapter.inspect(target)).rejects.toThrow('required-workflow-missing');
  });

  it('blocks a missing required workflow on a guarded main branch', async () => {
    const api = client();
    api.rest.actions.getRepoVariable.mockResolvedValue({ data: { value: JSON.stringify({
      ...JSON.parse(policy), targetRoles: ['main'],
    }) } });
    api.rest.pulls.get.mockResolvedValue({ data: { state: 'open', base: { ref: 'master' } } });
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').inspect(target))
      .rejects.toThrow('required-workflow-missing');
  });

  it('does not send an ordinary comment Review when a workflow rule contains a malformed entry', async () => {
    const api = client(); recommend(api);
    api.request.mockResolvedValue({ data: [{ type: 'workflows', parameters: { workflows: [{}] } }] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    const adapter = createAdapter('pat');
    expect(await adapter.inspect(target)).toBe('guarded');
    await expect(adapter.rerun(target)).rejects.toThrow('required-workflow-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('does not start a model call when the required source cannot be proved', async () => {
    const api = client(); api.rest.repos.compareCommits.mockResolvedValue({ data: { status: 'diverged' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('required-workflow-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    ['issue_comment', '.github/workflows/copilot_issue_comment.yml'],
    ['pull_request_review_comment', '.github/workflows/copilot_pull_request_comment.yml'],
  ])('does not rerun a %s Review alone on the same head', async (event, path) => {
    const api = client(); api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1,
      check_runs: [{ id: 91, name: 'Copilot / Review', app: { slug: 'github-actions' },
        head_sha: head, status: 'completed', conclusion: 'success',
        external_id: `bugbot:42:${base}:${head}:default:51:1` }],
    } });
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValue({ data: { id: 51, repository: { id: 17 },
      head_repository: { id: 17 }, event, path, head_sha: head,
      head_branch: 'feature/42-example', run_attempt: 1, status: 'completed',
      created_at: new Date().toISOString(),
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('review-source-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    ['issue_comment', '.github/workflows/copilot_issue_comment.yml'],
    ['pull_request_review_comment', '.github/workflows/copilot_pull_request_comment.yml'],
  ])('selects the native PR Review behind a newer %s Review', async (event, path) => {
    const api = client();
    const nativeCheck = (await api.rest.checks.listForRef()).data.check_runs[0];
    const nativeRun = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [
      { ...nativeCheck, id: 91, external_id: `bugbot:42:${base}:${head}:default:51:1` },
      nativeCheck,
    ] } });
    api.rest.actions.getWorkflowRun.mockReset().mockImplementation(async ({ run_id }: { run_id: number }) => ({ data:
      run_id === 51 ? { ...nativeRun, id: 51, event, path }
        : { ...nativeRun, run_attempt: api.rest.actions.reRunWorkflow.mock.calls.length > 0 ? 2 : 1,
          status: api.rest.actions.reRunWorkflow.mock.calls.length > 0 ? 'in_progress' : 'completed' },
    }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).resolves.toEqual({
      runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true,
    });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledWith(expect.objectContaining({ run_id: 50 }));
  });

  it('ignores a newer foreign-App Check before selecting the native PR Review', async () => {
    const api = client();
    const nativeCheck = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [
      { ...nativeCheck, id: 91, app: { slug: 'untrusted-app' } }, nativeCheck,
    ] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).resolves.toMatchObject({ gateObserved: true });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledWith(expect.objectContaining({ run_id: 50 }));
  });

  it('does not use a foreign-App Check as the only Review source', async () => {
    const api = client();
    const nativeCheck = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1, check_runs: [
      { ...nativeCheck, app: { slug: 'untrusted-app' } },
    ] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow('review-source-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('does not fall back to an older native Review when the newest native source is invalid', async () => {
    const api = client();
    const nativeCheck = (await api.rest.checks.listForRef()).data.check_runs[0];
    const nativeRun = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [
      { ...nativeCheck, id: 91, external_id: `bugbot:42:${base}:${head}:default:51:1` },
      nativeCheck,
    ] } });
    api.rest.actions.getWorkflowRun.mockReset().mockImplementation(async ({ run_id }: { run_id: number }) => ({ data:
      run_id === 51 ? { ...nativeRun, id: 51, path: '.github/workflows/copilot_issue_comment.yml' }
        : nativeRun,
    }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.getWorkflowRun).toHaveBeenCalledTimes(1);
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  async function expectNativeReviewBehindManyCommentChecks(mixed: boolean): Promise<void> {
    const api = client();
    const observedCommentEvents = new Set<string>();
    const nativeCheck = (await api.rest.checks.listForRef()).data.check_runs[0];
    const nativeRun = (await api.rest.actions.getWorkflowRun()).data;
    const commentChecks = Array.from({ length: 51 }, (_, index) => ({ ...nativeCheck,
      id: 91 + index, external_id: `bugbot:42:${base}:${head}:default:${51 + index}:1`,
    }));
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 52,
      check_runs: [nativeCheck, ...commentChecks],
    } });
    api.rest.actions.getWorkflowRun.mockReset().mockImplementation(async ({ run_id }: { run_id: number }) => {
      if (run_id === 50) return { data: { ...nativeRun,
        run_attempt: api.rest.actions.reRunWorkflow.mock.calls.length > 0 ? 2 : 1,
        status: api.rest.actions.reRunWorkflow.mock.calls.length > 0 ? 'in_progress' : 'completed',
      } };
      const event = mixed && run_id % 2 === 0 ? 'pull_request_review_comment' : 'issue_comment';
      observedCommentEvents.add(event);
      return { data: { ...nativeRun, id: run_id, event,
        path: event === 'issue_comment'
          ? '.github/workflows/copilot_issue_comment.yml'
          : '.github/workflows/copilot_pull_request_comment.yml',
      } };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).resolves.toMatchObject({ gateObserved: true });
    expect(api.rest.actions.getWorkflowRun).toHaveBeenCalledWith(expect.objectContaining({ run_id: 50 }));
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledWith(expect.objectContaining({ run_id: 50 }));
    expect(observedCommentEvents).toEqual(new Set(mixed
      ? ['issue_comment', 'pull_request_review_comment'] : ['issue_comment']));
  }

  it('finds the native PR source behind 51 newer issue-comment Checks', async () => {
    await expectNativeReviewBehindManyCommentChecks(false);
  });

  it('finds the native PR source behind 51 mixed issue and inline-review comment Checks', async () => {
    await expectNativeReviewBehindManyCommentChecks(true);
  });

  it('rejects a PR-controlled workflow with the trusted path and job names', async () => {
    const api = client();
    api.graphql.mockResolvedValue({ node: { databaseId: 50, file: {
      path: '.github/workflows/copilot_pull_request.yml', repositoryName: 'vypdev/copilot',
      repositoryFileUrl: `https://github.com/vypdev/copilot/blob/${head}/.github/workflows/copilot_pull_request.yml`,
    } } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('fails closed when executed-file provenance is unavailable', async () => {
    const api = client(); api.graphql.mockRejectedValue(new Error('GraphQL unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('distinguishes unavailable policy, closed PR and unreadable branch rules during inspection', async () => {
    const policyUnavailable = client();
    policyUnavailable.rest.actions.getRepoVariable.mockRejectedValue(new Error('unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(policyUnavailable);
    await expect(createAdapter('pat').inspect(target)).rejects.toThrow('policy-unavailable');

    const closed = client(); recommend(closed);
    closed.rest.pulls.get.mockResolvedValue({ data: { state: 'closed', base: { ref: 'develop' } } });
    (github.getOctokit as jest.Mock).mockReturnValue(closed);
    await expect(createAdapter('pat').inspect(target)).rejects.toThrow('pull-not-open');

    const unreadable = client(); recommend(unreadable); unreadable.request.mockRejectedValue(new Error('unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(unreadable);
    await expect(createAdapter('pat').inspect(target)).rejects.toThrow('rules-unavailable');

    const malformed = client(); recommend(malformed); malformed.request.mockResolvedValue({ data: {} });
    (github.getOctokit as jest.Mock).mockReturnValue(malformed);
    await expect(createAdapter('pat').inspect(target)).rejects.toThrow('rules-unavailable');
  });

  it('recognizes a required gate even when approval policy remains recommend', async () => {
    const api = client(); recommend(api);
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await createAdapter('pat').inspect(target)).toBe('guarded');
  });

  it('rejects stale PR heads and unreadable or absent rules before selecting a Review', async () => {
    const stale = client(); (github.getOctokit as jest.Mock).mockReturnValue(stale);
    await expect(createAdapter('pat').rerun({ ...target, expectedHeadSha: base }))
      .rejects.toThrow('source-stale');

    const unreadable = client(); unreadable.request.mockRejectedValue(new Error('unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(unreadable);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow('rules-unavailable');

    const malformed = client(); malformed.request.mockResolvedValue({ data: {} });
    (github.getOctokit as jest.Mock).mockReturnValue(malformed);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow('rules-unavailable');

    const absent = client(); absent.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(absent);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('required-workflow-unverified');
  });

  it('rejects incomplete or missing Review inventory and an absent terminal gate', async () => {
    const incomplete = client(); incomplete.rest.checks.listForRef.mockResolvedValue({ data: {
      total_count: 1, check_runs: [],
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(incomplete);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('review-inventory-incomplete');

    const missing = client(); missing.rest.checks.listForRef.mockResolvedValue({ data: {
      total_count: 0, check_runs: [],
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(missing);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('review-source-unverified');

    const noGate = client(); noGate.rest.actions.listJobsForWorkflowRunAttempt.mockResolvedValue({ data: {
      total_count: 0, jobs: [],
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(noGate);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-gate-unverified');
    expect(noGate.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('reports an active rerun with a gate still unobserved, without claiming gate success', async () => {
    const api = client();
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => ({ data: {
      total_count: attempt_number === 1 ? 1 : 0,
      jobs: attempt_number === 1 ? [{ id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
        run_attempt: 1, status: 'completed', conclusion: 'success' }] : [],
    } }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .resolves.toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: false });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it.each(['requested', 'waiting', 'pending', 'queued'])('reports %s as an accepted attempt while the gate is not yet listed', async status => {
    const api = client();
    const initial = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: initial })
      .mockResolvedValue({ data: { ...initial, run_attempt: 2, status } });
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => ({ data: {
      total_count: attempt_number === 1 ? 1 : 0,
      jobs: attempt_number === 1 ? [{ id: 91, name: 'Copilot / Guarded Merge Gate', head_sha: head,
        run_attempt: 1, status: 'completed' }] : [],
    } }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).resolves.toMatchObject({ gateObserved: false });
  });

  it('returns a completed successful gate as a terminal receipt', async () => {
    const api = client();
    const initial = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: initial })
      .mockResolvedValue({ data: { ...initial, run_attempt: 2, status: 'in_progress' } });
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => ({ data: {
      total_count: 1, jobs: [{ id: attempt_number === 1 ? 91 : 92, name: 'Copilot / Guarded Merge Gate',
        head_sha: head, run_attempt: attempt_number, status: 'completed', conclusion: 'success' }],
    } }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).resolves.toMatchObject({
      gateObserved: true, terminalGateConclusion: 'success',
    });
  });

  it.each([
    ['foreign head', (job: { head_sha: string; run_attempt: number }) => [{ ...job, head_sha: 'c'.repeat(40) }]],
    ['wrong attempt', (job: { head_sha: string; run_attempt: number }) => [{ ...job, run_attempt: 3 }]],
    ['duplicate gate', (job: { head_sha: string; run_attempt: number }) => [job, { ...job, id: 93 }]],
  ])('refuses a %s in the new-attempt gate inventory', async (_case, makeJobs) => {
    const api = client();
    const sourceGate = (await api.rest.actions.listJobsForWorkflowRunAttempt({ attempt_number: 1 } as never)).data.jobs[0];
    const newGate = { ...sourceGate, id: 92, run_attempt: 2, status: 'queued' };
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => {
      const jobs = attempt_number === 1 ? [sourceGate] : makeJobs(newGate);
      return { data: { total_count: jobs.length, jobs } };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target)).rejects.toThrow('source-gate-unverified');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it('selects the latest Review after sorting multiple same-head checks', async () => {
    const api = client();
    const latest = (await api.rest.checks.listForRef()).data.check_runs[0];
    api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 2, check_runs: [
      { ...latest, id: 89, external_id: `bugbot:42:${base}:${head}:default:49:1` }, latest,
    ] } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await createAdapter('pat').rerun(target))
      .toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2', gateObserved: true });
  });

  it('rejects a run without an immutable GraphQL node identity', async () => {
    const api = client(); const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValue({ data: { ...run, node_id: '' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-unverified');
    expect(api.graphql).not.toHaveBeenCalled();
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('rejects incomplete source-job inventory before making a rerun request', async () => {
    const api = client(); api.rest.actions.listJobsForWorkflowRunAttempt.mockResolvedValue({ data: {
      total_count: 1, jobs: [],
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat').rerun(target))
      .rejects.toThrow('source-gate-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it.each(['success', 'failure'])(
    'reports a quickly completed new attempt with a %s terminal gate', async conclusion => {
    const api = client(); const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: run }).mockResolvedValue({ data: {
      ...run, run_attempt: 2, status: 'completed',
    } });
    const sourceGate = (await api.rest.actions.listJobsForWorkflowRunAttempt({ attempt_number: 1 } as never)).data.jobs[0];
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => ({ data: {
      total_count: 1, jobs: attempt_number === 1 ? [sourceGate] : [{ ...sourceGate,
        id: 92, run_attempt: 2, status: 'completed', conclusion }],
    } }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    const receipt = createAdapter('pat', async () => undefined).rerun(target);
    if (conclusion === 'success') {
      await expect(receipt).resolves.toMatchObject({ gateObserved: true, terminalGateConclusion: 'success' });
    } else {
      await expect(receipt).rejects.toThrow(`gate concluded ${conclusion}`);
    }
  });

  it.each([
    ['missing gate', undefined, 'new-gate-missing'],
    ['stale queued gate', 'queued', 'new-gate-inventory-unavailable'],
    ['terminal gate without a conclusion', 'completed', 'new-gate-inventory-unavailable'],
  ] as const)('does not report a completed attempt with %s as pending', async (_case, status, reason) => {
    const api = client(); const run = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: run }).mockResolvedValue({ data: {
      ...run, run_attempt: 2, status: 'completed',
    } });
    const sourceGate = (await api.rest.actions.listJobsForWorkflowRunAttempt({ attempt_number: 1 } as never)).data.jobs[0];
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => ({ data: {
      total_count: attempt_number === 1 ? 1 : status === undefined ? 0 : 1,
      jobs: attempt_number === 1 ? [sourceGate] : status === undefined ? [] : [{ ...sourceGate,
        id: 92, run_attempt: 2, status, conclusion: null }],
    } }));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target)).rejects.toThrow(reason);
  });

  it.each(['in_progress', 'completed'])(
    'does not accept an unreadable new gate inventory while the attempt is %s', async status => {
    const api = client(); const sourceGate = (await api.rest.actions.listJobsForWorkflowRunAttempt({
      attempt_number: 1,
    } as never)).data.jobs[0];
    if (status === 'completed') {
      const run = (await api.rest.actions.getWorkflowRun()).data;
      api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: run }).mockResolvedValue({ data: {
        ...run, run_attempt: 2, status,
      } });
    }
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => {
      if (attempt_number === 2) throw new Error('job inventory unavailable');
      return { data: { total_count: 1, jobs: [sourceGate] } };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .rejects.toThrow('new-gate-inventory-unavailable');
  });

  it('waits for a transiently unavailable new-attempt job inventory', async () => {
    const api = client();
    const sourceGate = (await api.rest.actions.listJobsForWorkflowRunAttempt({
      attempt_number: 1,
    } as never)).data.jobs[0];
    let reads = 0;
    api.rest.actions.listJobsForWorkflowRunAttempt.mockImplementation(async ({ attempt_number }: { attempt_number: number }) => {
      if (attempt_number === 2 && reads++ === 0) throw new Error('not ready');
      return { data: { total_count: 1, jobs: attempt_number === 1 ? [sourceGate] : [{
        ...sourceGate, id: 92, run_attempt: 2, status: 'queued',
      }] } };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .resolves.toMatchObject({ gateObserved: true });
    expect(reads).toBe(2);
  });

  it('distinguishes a rerun request that never appears from an unreadable gate', async () => {
    const api = client(); const original = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValue({ data: original });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .rejects.toThrow('new-attempt-not-observed');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, 'unknown'])(
    'reports a new attempt with unreadable status %s without claiming it is absent', async status => {
    const api = client(); const original = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: original })
      .mockResolvedValue({ data: { ...original, run_attempt: 2, status } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .rejects.toThrow('new-attempt-status-unavailable');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it('reports a later attempt that superseded the requested rerun', async () => {
    const api = client(); const original = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: original })
      .mockResolvedValue({ data: { ...original, run_attempt: 3, status: 'queued' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .rejects.toThrow('new-attempt-superseded');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it('recovers when the first workflow-run poll fails after GitHub accepts the rerun', async () => {
    const api = client(); const original = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: original })
      .mockRejectedValueOnce(new Error('transient read failure'))
      .mockResolvedValue({ data: { ...original, run_attempt: 2, status: 'queued' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .resolves.toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2',
        gateObserved: true });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });

  it('retains the accepted attempt URL when every workflow-run poll is unreadable', async () => {
    const api = client(); const original = (await api.rest.actions.getWorkflowRun()).data;
    api.rest.actions.getWorkflowRun.mockReset().mockResolvedValueOnce({ data: original })
      .mockRejectedValue(new Error('read unavailable'));
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(createAdapter('pat', async () => undefined).rerun(target))
      .rejects.toThrow('https://github.com/vypdev/copilot/actions/runs/50/attempts/2');
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledTimes(1);
  });
});
