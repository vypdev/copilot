import { Result } from '../../../data/model/result';
import {
  branchPreparationOutcome,
  projectIssueWorkflowStepContexts,
} from '../issue_workflow_context';
import {
  projectPullRequestDescriptionContext,
  projectLinkPullRequestIssueContext,
  projectPullRequestWorkflowStepContexts,
} from '../pull_request_workflow_context';

const agentConfiguration = {
  provider: 'codex' as const,
  modelProvider: 'openai',
  model: 'gpt-5.6-luna',
  effort: 'low',
};

function issueSource() {
  const projects = [{
    id: 'PVT_1', title: 'Delivery', type: 'organization', owner: 'acme',
    url: '', publicUrl: 'https://github.com/orgs/acme/projects/1', number: 1,
  }];
  return {
    owner: 'acme', repo: 'demo', issueNumber: 42, isIssue: true, isPullRequest: false,
    eventName: 'issues', tokenUser: 'copilot-bot', managementBranch: 'feature',
    locale: { issue: 'en-US' },
    issue: {
      number: 42, title: 'Ship context boundary', body: 'Body', creator: 'alice',
      opened: true, labeled: true, labelAdded: 'deploy', desiredAssigneesCount: 10,
    },
    pullRequest: { number: -1, creator: '', desiredAssigneesCount: 0 },
    labels: {
      isMandatoryBranchedLabel: false, isQuestion: false, isHelp: false,
      isHotfix: false, isRelease: false, isDocs: false, isDocumentation: false,
      isChore: false, isMaintenance: false, isBugfix: false, isBug: false,
      isFeature: true, isEnhancement: false, priorityLabelOnIssue: 'priority: high',
      priorityLabelOnIssueProcessable: true, priorityHigh: 'priority: high',
      priorityMedium: 'priority: medium', priorityLow: 'priority: low',
      feature: 'feature', bugfix: 'bugfix', deploy: 'deploy',
    },
    issueTypes: issueTypes(),
    branches: {
      main: 'main', defaultBranch: 'main', development: 'develop', featureTree: 'feature',
      bugfixTree: 'bugfix', docsTree: 'docs', choreTree: 'chore', hotfixTree: 'hotfix',
    },
    previousConfiguration: { branchType: 'bugfix' },
    currentConfiguration: { parentBranch: 'develop' },
    release: { active: false }, hotfix: { active: false },
    commitPrefixBuilder: '', workflows: { release: 'release.yml', hotfix: 'hotfix.yml' },
    project: { getProjects: () => projects, getProjectColumnIssueInProgress: () => 'In progress' },
    ai: { getAgentConfiguration: () => agentConfiguration },
    inputs: { action: 'opened' }, tokens: { token: 'secret-value' },
    projects,
  };
}

function pullRequestSource() {
  const base = issueSource();
  return {
    isIssue: false, isPullRequest: true, eventName: 'pull_request', issueNumber: 42,
    issue: { number: 42, creator: 'alice', desiredAssigneesCount: 1 },
    pullRequest: {
      number: 84, body: 'Human body', head: 'feature/42-context', base: 'develop',
      creator: 'bob', desiredAssigneesCount: 1, desiredReviewersCount: 15,
    },
    branches: { defaultBranch: 'main' },
    locale: { pullRequest: 'en-US' },
    labels: {
      sizeLabels: ['size: S', 'size: M'], priorityLabelOnIssue: 'priority: medium',
      priorityLabelOnIssueProcessable: true, priorityHigh: 'priority: high',
      priorityMedium: 'priority: medium', priorityLow: 'priority: low',
    },
    project: base.project,
    ai: {
      getPullRequestDescriptionMode: () => 'append' as const,
      getAiMembersOnly: () => true,
      getAgentConfiguration: () => agentConfiguration,
    },
    tokens: { token: 'secret-value' },
  };
}

describe('P2-E issue and pull-request context projections', () => {
  it('passes the authenticated automation login to description ownership without exposing its token', () => {
    const source = { ...pullRequestSource(), tokenUser: 'vypbot' };
    const context = projectPullRequestDescriptionContext(source);
    expect(context.botLogin).toBe('vypbot');
    expect(JSON.stringify(context)).not.toContain('secret-value');
    expect(projectPullRequestDescriptionContext(pullRequestSource()).botLogin).toBeUndefined();
  });
  it('projects configured release and hotfix branch trees for deployment PR provenance', () => {
    const source = { ...pullRequestSource(), branches: { defaultBranch: 'main', releaseTree: 'ship', hotfixTree: 'patch' } };
    expect(projectPullRequestDescriptionContext(source).deploymentBranchTrees).toEqual({ release: 'ship', hotfix: 'patch' });
  });
  it('uses the native base instead of an unverified stale PR parent', () => {
    const source = { ...pullRequestSource(), currentConfiguration: { parentBranch: 'main' } };
    expect(projectLinkPullRequestIssueContext(source).originalBaseBranch).toBe('develop');
    expect(projectPullRequestDescriptionContext(source).pullRequest.baseBranch).toBe('develop');
  });
  it('retains the independently verified admitted parent after a legacy marker was lost', () => {
    const source = { ...pullRequestSource(), pullRequestParentBranch: 'develop',
      currentConfiguration: { parentBranch: 'main' } };
    source.pullRequest.base = 'main';
    expect(projectLinkPullRequestIssueContext(source).originalBaseBranch).toBe('develop');
    expect(projectPullRequestDescriptionContext(source).pullRequest.baseBranch).toBe('develop');
  });
  it('leaves an unknown conversation base to the fresh native read', () => {
    const source = { ...pullRequestSource(), currentConfiguration: { parentBranch: 'main' } };
    source.eventName = 'issue_comment'; source.pullRequest.base = '';
    expect(projectLinkPullRequestIssueContext(source).originalBaseBranch).toBe('');
    expect(projectPullRequestDescriptionContext(source).pullRequest.baseBranch).toBe('');
  });
  it('projects immutable issue step requests without credential authority', () => {
    const source = issueSource();
    const contexts = projectIssueWorkflowStepContexts(source as never);

    expect(contexts.assignment).toEqual({
      target: 'issue', number: 42, desiredAssigneesCount: 10, creator: 'alice',
    });
    expect(contexts.prepareBranches.repositoryWebUrl).toBe('https://github.com/acme/demo');
    expect(contexts.issueType.issueType).toEqual({ name: 'Feature', description: 'Feature issue', color: 'GREEN' });
    expect(contexts.answerHelp).toMatchObject({ issueNumber: 42, locale: 'en-US' });
    expect(contexts.answerHelp).not.toHaveProperty('newIssue');
    expect(contexts.answerHelp).not.toHaveProperty('tokenUser');
    expectDataOnly(contexts);
    expect(Object.isFrozen(contexts)).toBe(true);
    expect(Object.isFrozen(contexts.prepareBranches.branches.managedTypes)).toBe(true);
  });

  it('copies nested arrays, projects and agent configuration once', () => {
    const source = issueSource();
    const contexts = projectIssueWorkflowStepContexts(source as never);
    source.projects[0].title = 'Mutated';
    source.labels.priorityLabelOnIssue = 'priority: low';
    agentConfiguration.model = 'mutated';

    expect(contexts.priority.projects[0].title).toBe('Delivery');
    expect(contexts.priority.priority.currentLabel).toBe('priority: high');
    expect(contexts.answerHelp.agentConfiguration.model).toBe('gpt-5.6-luna');
    agentConfiguration.model = 'gpt-5.6-luna';
  });

  it('normalizes absent optional issue text and falls back to the canonical project URL', () => {
    const source = issueSource();
    Object.assign(source.issue, { title: undefined, body: undefined });
    source.projects[0].publicUrl = '';
    source.projects[0].url = 'https://github.com/orgs/acme/projects/1';

    const contexts = projectIssueWorkflowStepContexts(source as never);

    expect(contexts.prepareBranches.issueTitle).toBe('');
    expect(contexts.removeObsoleteBranches.issueTitle).toBe('');
    expect(contexts.answerHelp.description).toBe('');
    expect(contexts.priority.projects[0].url).toBe('https://github.com/orgs/acme/projects/1');
  });

  it.each([
    ['hotfix', { isHotfix: true }],
    ['release', { isRelease: true }],
    ['documentation', { isDocs: true }],
    ['maintenance', { isChore: true }],
    ['bug', { isBug: true }],
    ['help', { isHelp: true }],
    ['question', { isQuestion: true }],
    ['task', { isFeature: false }],
  ] as const)('selects the %s issue type from route facts', (expected, flags) => {
    const source = issueSource();
    Object.assign(source.labels, {
      isHotfix: false, isRelease: false, isDocs: false, isDocumentation: false,
      isChore: false, isMaintenance: false, isBugfix: false, isBug: false,
      isFeature: false, isEnhancement: false, isHelp: false, isQuestion: false,
      ...flags,
    });
    expect(projectIssueWorkflowStepContexts(source as never).issueType.issueType.name.toLowerCase()).toBe(expected);
  });

  it('projects distinct immutable PR requests and preserves configured maxima', () => {
    const source = pullRequestSource();
    const contexts = projectPullRequestWorkflowStepContexts(source);
    source.labels.sizeLabels[0] = 'mutated';

    expect(contexts.reviewers).toEqual({ pullRequestNumber: 84, desiredReviewersCount: 15, creator: 'bob' });
    expect(contexts.assignment).toEqual({
      target: 'pull request', number: 84, desiredAssigneesCount: 1, creator: 'bob',
    });
    expect(contexts.linkIssue).toMatchObject({ issueNumber: 42, originalBaseBranch: 'develop', defaultBranch: 'main' });
    const pending = { ...source, pullRequest: { ...source.pullRequest, base: 'main',
      headSha: 'a'.repeat(40), headRepository: 'owner/repo',
      body: 'Human\n\nResolves #42\n\n<!-- copilot:pr-issue-link:v1;pr=84;issue=42;base=develop;state=pending -->' } };
    expect(projectPullRequestWorkflowStepContexts(pending).linkIssue).toMatchObject({ originalBaseBranch: 'develop',
      expectedHeadSha: 'a'.repeat(40), expectedHeadRepository: 'owner/repo', expectedHeadRef: source.pullRequest.head });
    expect(projectLinkPullRequestIssueContext({ ...source, tokenUser: 'vypbot',
      branches: { ...source.branches, releaseTree: 'release', hotfixTree: 'hotfix' } })).toMatchObject({
      botLogin: 'vypbot', deploymentBranchTrees: { release: 'release', hotfix: 'hotfix' },
    });
    expect(projectPullRequestDescriptionContext(pending).pullRequest.baseBranch).toBe('develop');
    expect(projectPullRequestWorkflowStepContexts({ ...source, pullRequestParentBranch: 'release/2.0', currentConfiguration: { parentBranch: 'release/2.0' } }).linkIssue.originalBaseBranch).toBe('release/2.0');
    expect(contexts.syncLabels.sizeLabels).toEqual(['size: S', 'size: M']);
    expect(contexts.description).toMatchObject({ mode: 'append', membersOnly: true });
    expectDataOnly(contexts);
  });

  it('uses the issue conversation number for explicit PR descriptions when the event has no PR payload number', () => {
    const source = pullRequestSource();
    source.eventName = 'issue_comment';
    source.pullRequest.number = -1;
    expect(projectPullRequestDescriptionContext(source).pullRequest.number).toBe(42);
    source.pullRequest.body = undefined as never;
    expect(projectPullRequestDescriptionContext(source).pullRequest.body).toBe('');
    expect(projectPullRequestWorkflowStepContexts(source).linkIssue.originalBaseBranch).toBe('develop');
    source.pullRequest.head = '';
    expect(projectLinkPullRequestIssueContext({ ...source, currentConfiguration: { workingBranch: 'feature/42-resolved' } }).expectedHeadRef).toBe('feature/42-resolved');
  });

  it('freezes explicit configured Project Size mappings and copied Project references', () => {
    const source = pullRequestSource();
    Object.assign(source.labels, { sizeXxl: 'largest', sizeXl: 'huge', sizeL: 'large', sizeM: 'medium', sizeS: 'small', sizeXs: 'tiny' });
    const context = projectPullRequestWorkflowStepContexts(source).syncLabels;
    Object.assign(source.labels, { sizeXxl: 'changed' });
    expect(context.projectSizeByLabel).toEqual({ largest: 'XL', huge: 'XL', large: 'L', medium: 'M', small: 'S', tiny: 'XS' });
    expect(Object.isFrozen(context.projectSizeByLabel)).toBe(true);
    expect(Object.isFrozen(context.projects)).toBe(true);
    expect(context.projects).toHaveLength(1);
    expectDataOnly(context);
  });

  it('does not infer Project Size mappings from empty or missing configured category names', () => {
    const source = pullRequestSource();
    Object.assign(source.labels, { sizeXxl: '', sizeXl: undefined });
    expect(projectPullRequestWorkflowStepContexts(source).syncLabels.projectSizeByLabel).toEqual({});
  });

  it('freezes branch outcomes and copies both results and patches', () => {
    const input = [new Result({ id: 'branch', success: true })];
    const patch = { parentBranch: 'develop' };
    const outcome = branchPreparationOutcome(input, patch);
    input.push(new Result({ id: 'late' }));
    patch.parentBranch = 'mutated';
    expect(outcome.results).toHaveLength(1);
    expect(outcome.configurationPatch.parentBranch).toBe('develop');
    expect(Object.isFrozen(outcome.results)).toBe(true);
    expect(Object.isFrozen(outcome.configurationPatch)).toBe(true);
  });
});

function issueTypes(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of ['task', 'bug', 'feature', 'documentation', 'maintenance', 'hotfix', 'release', 'question', 'help']) {
    values[name] = name[0].toUpperCase() + name.slice(1);
    values[`${name}Description`] = `${values[name]} issue`;
    values[`${name}Color`] = name === 'feature' ? 'GREEN' : 'BLUE';
  }
  return values;
}

function expectDataOnly(value: unknown): void {
  const visit = (entry: unknown, key = ''): void => {
    expect(typeof entry).not.toBe('function');
    expect(['token', 'tokens', 'credential', 'credentials']).not.toContain(key.toLowerCase());
    if (Array.isArray(entry)) entry.forEach((item) => visit(item));
    else if (entry && typeof entry === 'object') Object.entries(entry).forEach(([childKey, child]) => visit(child, childKey));
  };
  visit(value);
  expect(JSON.stringify(value)).not.toContain('secret-value');
}


it('retires issue cards using the issue locale independently of PR presentation', () => {
  const source = { ...pullRequestSource(), locale: { issue: 'es-ES', pullRequest: 'en-US' } };
  const context = projectPullRequestWorkflowStepContexts(source).retireBranchSync;
  source.locale.issue = 'en-US';
  expect(context.locale).toBe('es-ES'); expect(context.issueNumber).toBe(42);
});


it('projects the admitted native issue body and explicit profile into deployment context',()=>{
  const source=issueSource();const profile={schemaVersion:2 as const,enabled:['release' as const],fieldMappings:{release:{Changelog:'Release notes'}}};
  const projected=projectIssueWorkflowStepContexts({...source,issue:{...source.issue,liveBody:'### Release notes\nNative changes'},issueWorkflowProfile:profile} as never);
  expect(projected.deployAdded.issue.body).toBe('### Release notes\nNative changes');expect(projected.deployAdded.issueWorkflowProfile).toBe(profile);expect(source.issue.body).toBe('Body');
});
