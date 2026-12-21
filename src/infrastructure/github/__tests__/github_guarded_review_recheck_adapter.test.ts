import * as github from '@actions/github';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GithubGuardedReviewRecheckAdapter } from '../github_guarded_review_recheck_adapter';
import { DEFAULT_PULL_REQUEST_APPROVAL_POLICY } from '../../../domain/pull_request_approval_policy';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn() }));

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
    event: 'pull_request', path: '.github/workflows/copilot_pull_request.yml',
    head_sha: head, head_branch: 'feature/42-example', run_attempt: 1,
    status: 'completed', conclusion: 'success', created_at: new Date().toISOString() };
  return { request: jest.fn().mockResolvedValue({ data: [
    { type: 'workflows', parameters: { workflows: [{ path: '.github/workflows/copilot_pull_request.yml',
      repository_id: 891781467, ref: 'refs/heads/master', sha: sourceSha }] } },
  ] }), rest: {
    actions: {
      getRepoVariable: jest.fn().mockResolvedValue({ data: { value: policy } }),
      getOrgVariable: jest.fn(),
      getWorkflowRun: jest.fn().mockResolvedValueOnce({ data: run }).mockResolvedValue({ data: {
        ...run, run_attempt: 2, status: 'in_progress', conclusion: null,
      } }),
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

describe('guarded Review comment rerun', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reruns the exact completed PR workflow and observes a pending gate on the next attempt', async () => {
    const api = client(); (github.getOctokit as jest.Mock).mockReturnValue(api);
    const adapter = new GithubGuardedReviewRecheckAdapter('pat');
    expect(await adapter.inspect(target)).toBe('guarded');
    expect(await adapter.rerun(target)).toEqual({ runUrl: 'https://github.com/vypdev/copilot/actions/runs/50/attempts/2' });
    expect(api.rest.actions.reRunWorkflow).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', run_id: 50 });
  });

  it('keeps recommendation mode on the ordinary comment Review path when no required workflow exists', async () => {
    const api = client(); api.rest.actions.getRepoVariable.mockResolvedValue({ data: { value: JSON.stringify({
      ...JSON.parse(policy), mode: 'recommend',
    }) } });
    api.request.mockResolvedValue({ data: [] });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    expect(await new GithubGuardedReviewRecheckAdapter('pat').inspect(target)).toBe('ordinary');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('does not start a model call when the required source cannot be proved', async () => {
    const api = client(); api.rest.repos.compareCommits.mockResolvedValue({ data: { status: 'diverged' } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(new GithubGuardedReviewRecheckAdapter('pat').rerun(target))
      .rejects.toThrow('required-workflow-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });

  it('does not rerun an unrelated later Review on the same head', async () => {
    const api = client(); api.rest.checks.listForRef.mockResolvedValue({ data: { total_count: 1,
      check_runs: [{ id: 91, name: 'Copilot / Review', app: { slug: 'github-actions' },
        head_sha: head, status: 'completed', conclusion: 'success',
        external_id: `bugbot:42:${base}:${head}:default:51:1` }],
    } });
    api.rest.actions.getWorkflowRun.mockResolvedValue({ data: { id: 51, repository: { id: 17 },
      head_repository: { id: 17 }, event: 'issue_comment',
      path: '.github/workflows/copilot_issue_comment.yml', head_sha: head,
      head_branch: 'feature/42-example', run_attempt: 1, status: 'completed',
      created_at: new Date().toISOString(),
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(api);
    await expect(new GithubGuardedReviewRecheckAdapter('pat').rerun(target))
      .rejects.toThrow('source-run-unverified');
    expect(api.rest.actions.reRunWorkflow).not.toHaveBeenCalled();
  });
});
