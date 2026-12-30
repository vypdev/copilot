import * as github from '@actions/github';
import { GithubSetupApprovalReadinessAdapter } from '../setup_approval_readiness_adapter';
import { createDefaultSetupConfiguration } from '../../application/policies/setup_configuration_defaults';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { approvalStaleReviewCases } from './fixtures/approval_stale_review_cases';
import { renderApprovalObserverWorkflow } from '../../domain/setup_approval_workflow';

jest.mock('@actions/github', () => ({ getOctokit: jest.fn() }));

const configuration = {
  ...createDefaultSetupConfiguration(),
  pullRequestApproval: {
    ...createDefaultSetupConfiguration().pullRequestApproval,
    mode: 'guarded' as const,
    producerAttested: true,
    testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
    coverage: { mode: 'check' as const, checkName: 'CI Check' },
  },
};

function client() {
  return {
    request: jest.fn().mockResolvedValue({ data: [
      { type: 'pull_request', parameters: { dismiss_stale_reviews_on_push: true,
        required_approving_review_count: 1 } },
      { type: 'required_status_checks', parameters: { required_status_checks: [
        { context: 'Copilot / Review', integration_id: 15368 },
      ] } },
    ] }),
    rest: {
      repos: {
        getBranchProtection: jest.fn().mockRejectedValue({ status: 404 }),
        get: jest.fn().mockResolvedValue({ data: { default_branch: 'main' } }),
        compareCommits: jest.fn().mockResolvedValue({ data: { status: 'ahead' } }),
        getContent: jest.fn().mockImplementation(async ({ path }: { path: string }) => {
          if (path === '') return { data: [{ type: 'file', path: 'README.md' }] };
          throw { status: 404 };
        }),
      },
      actions: { listRepoWorkflows: jest.fn() },
    },
    paginate: jest.fn().mockResolvedValue([
      { name: 'Copilot - Pull Request', state: 'active' },
      { name: 'CI Check', state: 'active' },
    ]),
  };
}

describe('GitHub approval readiness inspection', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(approvalStaleReviewCases)('inspects stale review dismissal: $name', async ({ rules, classic, readable = true, dismissesStaleReviews }) => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: rules });
    if (classic !== undefined) octokit.rest.repos.getBranchProtection.mockResolvedValue({ data: classic });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ readable, dismissesStaleReviews });
  });

  it('finds safe branch rules and active declared producer workflows without mutating GitHub', async () => {
    const octokit = client();
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts).toEqual({
      defaultBranchWorkflow: 'missing',
      rules: [{ role: 'development', branch: configuration.repository.developmentBranch,
        readable: true, dismissesStaleReviews: true, approvalCheckCycle: false,
        reviewCheckRequired: true, reviewCheckPinnedToActions: true,
        guardedWorkflowRequired: false, guardedWorkflowPinnedToTrustedSource: false,
        staleApprovalRulePresent: true, strictUpToDate: false, rosterSnapshot: 'missing' }],
      missingWorkflowNames: [],
    });
    expect(octokit.rest.repos.getContent).toHaveBeenCalledWith(expect.objectContaining({ ref: 'main' }));
  });

  it('C1304: compares the protected target-branch roster with the effective Variable', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [{ type: 'required_status_checks', parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: 'CI Check' }],
    } }] });
    octokit.rest.repos.getContent.mockImplementation(async ({ path, ref }: { path: string; ref: string }) => {
      if (path !== '.copilot/guarded-human-roster.json') throw { status: 404 };
      expect(ref).toBe(configuration.repository.developmentBranch);
      return { data: { type: 'file', encoding: 'base64', content: Buffer.from(JSON.stringify({
        kind: 'guarded-human-roster', schemaVersion: 1, humanActorIds: [24, 31],
      })).toString('base64') } };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const adapter = new GithubSetupApprovalReadinessAdapter();
    expect((await adapter.inspect('owner', 'repo', 'setup-pat', configuration, new Set([31, 24]))).rules[0])
      .toMatchObject({ strictUpToDate: true, rosterSnapshot: 'matching' });
    expect((await adapter.inspect('owner', 'repo', 'setup-pat', configuration, new Set([24]))).rules[0])
      .toMatchObject({ strictUpToDate: true, rosterSnapshot: 'mismatch' });
    expect((await adapter.inspect('owner', 'repo', 'setup-pat', configuration)).rules[0])
      .toMatchObject({ strictUpToDate: true, rosterSnapshot: 'unavailable' });
  });

  it('C1304: distinguishes missing from invalid protected roster content', async () => {
    const octokit = client(); (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const adapter = new GithubSetupApprovalReadinessAdapter();
    expect((await adapter.inspect('owner', 'repo', 'setup-pat', configuration, new Set([24]))).rules[0].rosterSnapshot)
      .toBe('missing');
    octokit.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', encoding: 'base64',
      content: Buffer.from('{invalid').toString('base64') } });
    expect((await adapter.inspect('owner', 'repo', 'setup-pat', configuration, new Set([24]))).rules[0].rosterSnapshot)
      .toBe('invalid');
  });

  it('accepts a readable empty root directory as evidence that the roster is missing', async () => {
    const octokit = client();
    octokit.rest.repos.getContent.mockImplementation(async ({ path }: { path: string }) => {
      if (path === '') return { data: [] };
      throw { status: 404 };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect(
      'owner', 'repo', 'setup-pat', configuration, new Set([24]),
    );
    expect(facts.rules[0]).toMatchObject({ readable: true, rosterSnapshot: 'missing' });
  });

  it('accepts supported root Contents entry types', async () => {
    const octokit = client();
    octokit.rest.repos.getContent.mockImplementation(async ({ path }: { path: string }) => {
      if (path === '') return { data: [
        { type: 'dir', path: '.github' }, { type: 'symlink', path: 'link' },
        { type: 'submodule', path: 'dependency' },
      ] };
      throw { status: 404 };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect(
      'owner', 'repo', 'setup-pat', configuration, new Set([24]),
    );
    expect(facts.rules[0]).toMatchObject({ readable: true, rosterSnapshot: 'missing' });
  });

  it.each([
    ['hidden repository or branch', { status: 404 }],
    ['denied Contents read', { status: 403 }],
    ['failed Contents request', new Error('network unavailable')],
  ])('does not call a roster missing when root Contents is %s', async (_label, rootError) => {
    const octokit = client();
    octokit.rest.repos.getContent.mockImplementation(async ({ path }: { path: string }) => {
      throw path === '' ? rootError : { status: 404 };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect(
      'owner', 'repo', 'setup-pat', configuration, new Set([24]),
    );
    expect(facts.rules[0]).toMatchObject({ readable: true, rosterSnapshot: 'unavailable' });
    expect(octokit.rest.repos.getContent).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo',
      path: '', ref: configuration.repository.developmentBranch });
  });

  it.each([
    ['missing path', [{ type: 'file' }]],
    ['unknown entry type', [{ type: 'unknown', path: 'README.md' }]],
    ['empty entry path', [{ type: 'file', path: '' }]],
  ])('does not call a roster missing when root Contents has a %s', async (_label, data) => {
    const octokit = client();
    octokit.rest.repos.getContent.mockImplementation(async ({ path }: { path: string }) => {
      if (path === '') return { data };
      throw { status: 404 };
    });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect(
      'owner', 'repo', 'setup-pat', configuration, new Set([24]),
    );
    expect(facts.rules[0]).toMatchObject({ readable: true, rosterSnapshot: 'unavailable' });
  });

  it.each(['off', 'recommend'] as const)('does not request the protected human roster in %s mode', async mode => {
    const octokit = client(); (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', {
      ...configuration, pullRequestApproval: { ...configuration.pullRequestApproval, mode },
    });
    expect(facts.rules[0].rosterSnapshot).toBe('not-applicable');
    expect(octokit.rest.repos.getContent).not.toHaveBeenCalledWith(expect.objectContaining({
      path: '.copilot/guarded-human-roster.json',
    }));
    expect(octokit.rest.repos.getContent).not.toHaveBeenCalledWith(expect.objectContaining({ path: '' }));
  });

  it('recognizes the exact organization-required guarded workflow source', async () => {
    const octokit = client();
    octokit.rest.repos.compareCommits = jest.fn().mockResolvedValue({ data: { status: 'ahead' } });
    octokit.rest.repos.getContent.mockImplementation(async ({ path }: { path: string }) => {
      if (path !== '.github/workflows/copilot_pull_request.yml') throw { status: 404 };
      return { data: { type: 'file', encoding: 'base64', content: Buffer.from(readFileSync(join(process.cwd(), path), 'utf8')).toString('base64') } };
    });
    octokit.request.mockResolvedValue({ data: [
      { type: 'pull_request', parameters: { dismiss_stale_reviews_on_push: true } },
      { type: 'required_status_checks', parameters: { required_status_checks: [
        { context: 'Copilot / Review', integration_id: 15368 },
      ] } },
      { type: 'workflows', parameters: { workflows: [{
        path: '.github/workflows/copilot_pull_request.yml',
        ref: 'refs/heads/master', repository_id: 891781467, sha: 'a'.repeat(40),
      }] } },
    ] });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ guardedWorkflowRequired: true,
      guardedWorkflowPinnedToTrustedSource: true });
  });

  it('detects a self-required approval Check and disabled CI producer', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [
      { type: 'pull_request', parameters: { dismiss_stale_reviews_on_push: true } },
      { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Copilot / Approval' }] } },
    ] });
    octokit.paginate.mockResolvedValue([
      { name: 'Copilot - Pull Request', state: 'active' },
      { name: 'CI Check', state: 'disabled_manually' },
    ]);
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0].approvalCheckCycle).toBe(true);
    expect(facts.rules[0].reviewCheckRequired).toBe(false);
    expect(facts.missingWorkflowNames).toEqual(['CI Check']);
  });

  it('reports the missing Review requirement independently of stale dismissal', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [
      { type: 'pull_request', parameters: { dismiss_stale_reviews_on_push: true } },
    ] });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ readable: true, dismissesStaleReviews: true,
      approvalCheckCycle: false, reviewCheckRequired: false, reviewCheckPinnedToActions: false });
  });

  it('recognizes a classic protected Review Check without a ruleset check', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [] });
    octokit.rest.repos.getBranchProtection.mockResolvedValue({ data: {
      required_pull_request_reviews: { dismiss_stale_reviews: true },
      required_status_checks: { checks: [{ context: 'Copilot / Review', app_id: 15368 }] },
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ readable: true, dismissesStaleReviews: true,
      approvalCheckCycle: false, reviewCheckRequired: true, reviewCheckPinnedToActions: true });
  });

  it('reports an unpinned Review requirement as unsafe for native approval', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [
      { type: 'pull_request', parameters: { dismiss_stale_reviews_on_push: true } },
      { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Copilot / Review' }] } },
    ] });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ reviewCheckRequired: true, reviewCheckPinnedToActions: false });
  });

  it('treats denied rule inspection as unreadable instead of assuming a safe branch', async () => {
    const octokit = client();
    octokit.request.mockRejectedValue({ status: 403 });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ readable: false, dismissesStaleReviews: false });
  });

  it('does not accept ruleset evidence when classic protection inspection is denied', async () => {
    const octokit = client();
    octokit.rest.repos.getBranchProtection.mockRejectedValue({ status: 403 });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ readable: false, dismissesStaleReviews: false });
  });

  it('inspects the main target and detects a classic self-required approval check', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [
      { type: 'pull_request', parameters: { dismiss_stale_reviews_on_push: true } },
    ] });
    octokit.rest.repos.getBranchProtection.mockResolvedValue({ data: {
      required_pull_request_reviews: { dismiss_stale_reviews: true },
      required_status_checks: { checks: [{ context: 'Copilot / Approval' }] },
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', {
      ...configuration, pullRequestApproval: { ...configuration.pullRequestApproval, targetRoles: ['main'] },
    });
    expect(facts.rules).toEqual([{ role: 'main', branch: configuration.repository.mainBranch,
      readable: true, dismissesStaleReviews: true, approvalCheckCycle: true,
      reviewCheckRequired: false, reviewCheckPinnedToActions: false,
      guardedWorkflowRequired: false, guardedWorkflowPinnedToTrustedSource: false,
      staleApprovalRulePresent: false, strictUpToDate: false, rosterSnapshot: 'missing' }]);
  });

  it('does not present classic-only approval as proven to the protected gate', async () => {
    const octokit = client();
    octokit.request.mockResolvedValue({ data: [] });
    octokit.rest.repos.getBranchProtection.mockResolvedValue({ data: {
      required_pull_request_reviews: { required_approving_review_count: 1, dismiss_stale_reviews: true },
    } });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.rules[0]).toMatchObject({ readable: true, dismissesStaleReviews: true,
      staleApprovalRulePresent: false });
  });

  it('retains independent branch evidence when workflow inspection is unavailable', async () => {
    const octokit = client();
    octokit.paginate.mockRejectedValue(new Error('offline'));
    octokit.rest.repos.getContent.mockRejectedValue('offline');
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts).toMatchObject({ defaultBranchWorkflow: 'unavailable',
      missingWorkflowNames: ['Copilot - Pull Request', 'CI Check'], rules: [{ readable: true, dismissesStaleReviews: true }] });
  });

  it.each([[], { type: 'dir' }, { type: 'file' }])('rejects an observer response without file contents: %j', async data => {
    const octokit = client();
    octokit.rest.repos.getContent.mockResolvedValue({ data });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const facts = await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration);
    expect(facts.defaultBranchWorkflow).toBe('drift');
  });

  it('compares the distributed observer with the configured workflow instead of accepting drift', async () => {
    const octokit = client();
    const source = readFileSync(join(__dirname, '..', '..', '..', 'setup', 'workflows', 'copilot_pull_request_approval.yml'), 'utf8');
    const expected = renderApprovalObserverWorkflow(source, configuration.pullRequestApproval);
    octokit.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', content: Buffer.from(expected).toString('base64') } });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    expect((await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration)).defaultBranchWorkflow).toBe('matching');
    octokit.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', content: Buffer.from(`${expected}\n# drift`).toString('base64') } });
    expect((await new GithubSetupApprovalReadinessAdapter().inspect('owner', 'repo', 'setup-pat', configuration)).defaultBranchWorkflow).toBe('drift');
  });

  it('accepts only the exact trusted local-action observer in the source repository', async () => {
    const octokit = client();
    const source = readFileSync(join(__dirname, '..', '..', '..', 'setup', 'source-workflows', 'copilot_pull_request_approval.yml'), 'utf8');
    octokit.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', content: Buffer.from(source).toString('base64') } });
    (github.getOctokit as jest.Mock).mockReturnValue(octokit);
    const matching = await new GithubSetupApprovalReadinessAdapter().inspect('vypdev', 'copilot', 'setup-pat', configuration);
    expect(matching.defaultBranchWorkflow).toBe('matching');
    octokit.rest.repos.getContent.mockResolvedValue({ data: { type: 'file', content: Buffer.from(source.replace('persist-credentials: false', 'persist-credentials: true')).toString('base64') } });
    const drifted = await new GithubSetupApprovalReadinessAdapter().inspect('vypdev', 'copilot', 'setup-pat', configuration);
    expect(drifted.defaultBranchWorkflow).toBe('drift');
  });
});
