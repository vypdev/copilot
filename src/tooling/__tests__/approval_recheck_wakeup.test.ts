import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as yaml from 'js-yaml';
import { parseCopilotCommand } from '../../domain/copilot_command';

const { APPROVAL_RECHECK_WAKEUP_SCRIPT } = require('../../../scripts/generate-native-verification-workflows.cjs') as {
  APPROVAL_RECHECK_WAKEUP_SCRIPT: string;
};
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const repositoryId = 17;

function fixture(overrides: {
  body?: string; head?: string; base?: string; checkHead?: string; checkBase?: string;
  checkRun?: number; checkAttempt?: number; conclusion?: string; checkCount?: number;
  pullState?: string; headRepositoryId?: number; pullRequest?: boolean; inline?: boolean;
} = {}) {
  const dispatch = jest.fn().mockResolvedValue(undefined);
  const getPull = jest.fn().mockResolvedValue({ data: {
    number: 42, state: overrides.pullState ?? 'open',
    head: { sha: overrides.head ?? head, repo: { id: overrides.headRepositoryId ?? repositoryId } },
    base: { sha: overrides.base ?? base, repo: { id: repositoryId } },
  } });
  const checks = Array.from({ length: overrides.checkCount ?? 1 }, () => ({
    name: 'Copilot / Review', app: { slug: 'github-actions' },
    head_sha: overrides.checkHead ?? head, status: 'completed',
    conclusion: overrides.conclusion ?? 'success',
    external_id: `bugbot:42:${overrides.checkBase ?? base}:${overrides.checkHead ?? head}:default:${overrides.checkRun ?? 57}:${overrides.checkAttempt ?? 2}`,
  }));
  const paginate = jest.fn().mockResolvedValue(checks);
  const github = { rest: { pulls: { get: getPull }, checks: { listForRef: jest.fn() } }, paginate };
  const getOctokit = jest.fn().mockReturnValue({ rest: { actions: { createWorkflowDispatch: dispatch } } });
  const payload = { comment: { body: overrides.body ?? '/copilot recheck' },
    repository: { id: repositoryId, default_branch: 'master' },
    ...(overrides.inline
      ? { ...(overrides.pullRequest === false ? {} : { pull_request: { number: 42 } }) }
      : { issue: { number: 42, ...(overrides.pullRequest === false ? {} : { pull_request: {} }) } }),
  };
  const context = { payload, eventName: overrides.inline ? 'pull_request_review_comment' : 'issue_comment',
    repo: { owner: 'vypdev', repo: 'copilot' }, runId: 57 };
  const process = { env: { GITHUB_RUN_ATTEMPT: '2', COPILOT_APPROVAL_DISPATCH_TOKEN: 'synthetic-dispatch-token' } };
  const core = { info: jest.fn() };
  return { github, getOctokit, context, process, core, dispatch, getPull, paginate };
}

async function wake(input: ReturnType<typeof fixture>): Promise<void> {
  await new Function('github', 'getOctokit', 'context', 'process', 'core', `return (async () => { ${APPROVAL_RECHECK_WAKEUP_SCRIPT} })();`)(
    input.github, input.getOctokit, input.context, input.process, input.core,
  );
}

describe('accepted current-head recheck approval wakeup', () => {
  it('dispatches once after the exact successful current-head Review from this run', async () => {
    const input = fixture();
    await wake(input);
    expect(input.dispatch).toHaveBeenCalledTimes(1);
    expect(input.dispatch).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot',
      workflow_id: 'copilot_pull_request_approval.yml', ref: 'master', inputs: { pr: '42' } });
    expect(input.getOctokit).toHaveBeenCalledTimes(1);
    expect(input.getOctokit).toHaveBeenCalledWith('synthetic-dispatch-token');
    expect(input.getPull).toHaveBeenCalledTimes(1);
    expect(input.paginate).toHaveBeenCalledWith(input.github.rest.checks.listForRef,
      expect.objectContaining({ ref: head, check_name: 'Copilot / Review', filter: 'all' }));
  });

  it('dispatches once after an inline PR review comment rechecks the exact head', async () => {
    const input = fixture({ inline: true });
    await wake(input);
    expect(input.dispatch).toHaveBeenCalledTimes(1);
    expect(input.getPull).toHaveBeenCalledWith({ owner: 'vypdev', repo: 'copilot', pull_number: 42 });
  });

  it.each([
    { inline: true, pullRequest: false },
    { inline: true, headRepositoryId: 99 },
    { inline: true, checkRun: 58 },
    { inline: true, conclusion: 'failure' },
  ])('does not wake Approval from invalid inline evidence: %j', async overrides => {
    const input = fixture(overrides);
    await wake(input);
    expect(input.dispatch).not.toHaveBeenCalled();
  });

  it.each(['.github/workflows', 'setup/workflows'])('binds the inline recheck wakeup in %s', directory => {
    const workflow = yaml.load(readFileSync(join(__dirname, '..', '..', '..', directory,
      'copilot_pull_request_comment.yml'), 'utf8')) as Record<string, any>;
    const job = workflow.jobs['refresh-approval-after-recheck'];
    expect(job.needs).toBe('copilot-pull-requests');
    expect(job.if).toContain("needs.copilot-pull-requests.result == 'success'");
    expect(job.if).toContain('github.event.pull_request');
    expect(job.steps[0].with.script).toBe(APPROVAL_RECHECK_WAKEUP_SCRIPT);
  });

  it.each(['/copilot  recheck', '\t/copilot\nrecheck'])(
    'accepts a recheck command with parser-supported whitespace: %j', async body => {
      const input = fixture({ body });
      await wake(input);
      expect(input.dispatch).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the workflow prefilter broad enough for every accepted recheck spelling', () => {
    const workflow = yaml.load(readFileSync(join(__dirname, '..', '..', '..',
      'setup/workflows/copilot_issue_comment.yml'), 'utf8')) as Record<string, any>;
    const condition = String(workflow.jobs['refresh-approval-after-recheck'].if);
    const needle = /contains\(github\.event\.comment\.body, '([^']+)'\)/u.exec(condition)?.[1];
    expect(needle).toBe('/copilot');
    for (const body of ['/copilot recheck', '/copilot  recheck', '\t/copilot\nrecheck']) {
      const parsed = parseCopilotCommand(body);
      expect(parsed.kind).toBe('command');
      if (parsed.kind === 'command') expect(parsed.command.name).toBe('recheck');
      expect(body.toLowerCase().includes(needle!)).toBe(true);
    }
  });

  it('names observer setup recovery without exposing a provider error if dispatch fails', async () => {
    const input = fixture();
    input.dispatch.mockRejectedValue(new Error('private provider response'));
    let message = '';
    try { await wake(input); } catch (error) { message = String(error); }
    expect(message).toContain('approval-recheck-observer-dispatch-unavailable');
    expect(message).not.toContain('private provider response');
    expect(input.dispatch).toHaveBeenCalledTimes(1);
  });

  it('fails with named recovery when the PAT dispatch token is absent, without using the read client', async () => {
    const input = fixture();
    input.process.env.COPILOT_APPROVAL_DISPATCH_TOKEN = '';
    await expect(wake(input)).rejects.toThrow('approval-recheck-observer-dispatch-unavailable');
    expect(input.getPull).toHaveBeenCalledTimes(1);
    expect(input.getOctokit).not.toHaveBeenCalled();
    expect(input.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    { body: 'Please quote /copilot recheck in the docs' },
    { body: '/copilot status' },
    { pullRequest: false },
    { pullState: 'closed' },
    { headRepositoryId: 99 },
    { head: 'c'.repeat(40) },
    { base: 'c'.repeat(40) },
    { checkRun: 58 },
    { checkAttempt: 1 },
    { conclusion: 'failure' },
    { checkCount: 0 },
    { checkCount: 2 },
  ])('does not wake Approval for invalid or stale evidence: %j', async overrides => {
    const input = fixture(overrides);
    await wake(input);
    expect(input.dispatch).not.toHaveBeenCalled();
    expect(input.getOctokit).not.toHaveBeenCalled();
  });

  it.each(['.github/workflows', 'setup/workflows'])('keeps the source and installed workflow bounded in %s', directory => {
    const workflow = yaml.load(readFileSync(join(__dirname, '..', '..', '..', directory,
      'copilot_issue_comment.yml'), 'utf8')) as Record<string, any>;
    const job = workflow.jobs['refresh-approval-after-recheck'];
    expect(job.needs).toBe('copilot-issues');
    expect(job.if).toContain("vars.BUGBOT_VERIFICATION_MODE != 'enforced'");
    expect(job.if).toContain("needs.copilot-issues.result == 'success'");
    expect(job.if).toContain("contains(github.event.comment.body, '/copilot')");
    expect(job.permissions).toEqual({ actions: 'read', checks: 'read', contents: 'read', 'pull-requests': 'read' });
    expect(job.steps).toHaveLength(1);
    expect(job.steps[0].with['github-token']).toBe('${{ github.token }}');
    expect(job.steps[0].env).toEqual({ COPILOT_APPROVAL_DISPATCH_TOKEN: '${{ secrets.PAT }}' });
    expect(job.steps[0].with.script).toBe(APPROVAL_RECHECK_WAKEUP_SCRIPT);
  });
});
