import { isBotPullRequestAnalysisEvent, isConfiguredBotPullRequestActor } from '../bot_pull_request_analysis_policy';

const event = (overrides: Record<string, unknown> = {}) => ({
  eventName: 'pull_request', action: 'opened', actor: 'copilot-bot', tokenUser: 'Copilot-Bot', repositoryId: 17,
  pullRequest: { number: 42, state: 'open', user: { login: 'copilot-bot' }, head: { repo: { id: 17 } } },
  ...overrides,
});

describe('PAT-authored pull-request analysis admission', () => {
  it.each(['opened', 'reopened', 'synchronize'])('allows only analysis for a same-repo %s event', action => {
    expect(isBotPullRequestAnalysisEvent(event({ action }))).toBe(true);
  });
  it.each(['ready_for_review', 'edited', 'closed', 'labeled', 'submitted'])('keeps %s loop-guarded', action => {
    expect(isBotPullRequestAnalysisEvent(event({ action }))).toBe(false);
  });
  it('admits a bot-triggered synchronize on a human-authored same-repo PR', () => {
    expect(isBotPullRequestAnalysisEvent(event({ action: 'synchronize', pullRequest: {
      number: 42, state: 'open', user: { login: 'alice' }, head: { repo: { id: 17 } },
    } }))).toBe(true);
  });
  it('routes a configured bot to analysis when the PAT belongs to another account', () => {
    expect(isBotPullRequestAnalysisEvent(event({
      actor: 'configured-bot', tokenUser: 'pat-owner', configuredBotLogin: 'Configured-Bot',
    }))).toBe(true);
    expect(isBotPullRequestAnalysisEvent(event({
      actor: 'configured-bot', tokenUser: 'pat-owner', configuredBotLogin: ' configured-bot ',
    }))).toBe(false);
    expect(isBotPullRequestAnalysisEvent(event({
      actor: 'unrelated-user', tokenUser: 'pat-owner', configuredBotLogin: 'configured-bot',
    }))).toBe(false);
    expect(isBotPullRequestAnalysisEvent(event({
      actor: 'configured-bot', tokenUser: 'pat-owner', configuredBotLogin: 'configured-bot',
      pullRequest: { number: 42, state: 'open', user: { login: 'alice' }, head: { repo: { id: 18 } } },
    }))).toBe(false);
  });
  it('recognizes only an exact configured bot actor for PR lifecycle exclusion', () => {
    expect(isConfiguredBotPullRequestActor({ eventName: 'pull_request', actor: 'Configured-Bot',
      configuredBotLogin: 'configured-bot' })).toBe(true);
    expect(isConfiguredBotPullRequestActor({ eventName: 'pull_request_review', actor: 'Configured-Bot',
      configuredBotLogin: 'configured-bot' })).toBe(true);
    expect(isConfiguredBotPullRequestActor({ eventName: 'pull_request_review_comment', actor: 'Configured-Bot',
      configuredBotLogin: 'configured-bot' })).toBe(false);
    expect(isConfiguredBotPullRequestActor({ eventName: 'issues', actor: 'configured-bot',
      configuredBotLogin: 'configured-bot' })).toBe(false);
    expect(isConfiguredBotPullRequestActor({ eventName: 'pull_request', actor: 'configured-bot',
      configuredBotLogin: 'invalid_login' })).toBe(false);
    expect(isConfiguredBotPullRequestActor({ eventName: 'pull_request', actor: 'configured-bot' })).toBe(false);
    expect(isConfiguredBotPullRequestActor({ eventName: 'pull_request', actor: 'alice',
      configuredBotLogin: 'configured-bot' })).toBe(false);
  });
  it('rejects fork, unrelated actor, malformed author or target, and review event', () => {
    expect(isBotPullRequestAnalysisEvent(event({ pullRequest: {
      number: 42, state: 'open', user: { login: 'copilot-bot' }, head: { repo: { id: 18 } },
    } }))).toBe(false);
    expect(isBotPullRequestAnalysisEvent(event({ pullRequest: {
      number: 42, state: 'open', user: {}, head: { repo: { id: 17 } },
    } }))).toBe(false);
    expect(isBotPullRequestAnalysisEvent(event({ actor: 'alice' }))).toBe(false);
    expect(isBotPullRequestAnalysisEvent(event({ pullRequest: null }))).toBe(false);
    expect(isBotPullRequestAnalysisEvent(event({ eventName: 'pull_request_review' }))).toBe(false);
  });
});
