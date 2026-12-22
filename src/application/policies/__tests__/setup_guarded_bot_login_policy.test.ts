import { inspectGuardedBotLogin } from '../setup_guarded_bot_login_policy';
import type { SetupRemoteConfiguration } from '../../../domain/setup';

const remote = (changes: Partial<SetupRemoteConfiguration> = {}): SetupRemoteConfiguration => ({
  ownerType: 'Organization', repositoryVisibility: 'private', repositorySecrets: [],
  repositorySecretsAccess: 'available', organizationSecrets: [], organizationSecretsAccess: 'available',
  repositoryVariables: [], repositoryVariablesAccess: 'available', organizationVariables: [],
  organizationVariablesAccess: 'available', organizationAccess: 'available', ...changes,
});

describe('guarded bot login setup prerequisite', () => {
  it('resolves repository override before organization value', () => {
    expect(inspectGuardedBotLogin(remote({ repositoryVariables: [{ name: 'COPILOT_BOT_LOGIN', value: 'bad_login' }],
      organizationVariables: [{ name: 'COPILOT_BOT_LOGIN', value: 'vypbot' }] }))).toBe('invalid');
  });
  it('accepts a valid organization fallback when repository inventory is readable', () => {
    expect(inspectGuardedBotLogin(remote({ organizationVariables: [{ name: 'COPILOT_BOT_LOGIN', value: 'vypbot' }] }))).toBe('ready');
  });
  it('rejects an invalid organization fallback when no repository override exists', () => {
    expect(inspectGuardedBotLogin(remote({ organizationVariables: [{ name: 'COPILOT_BOT_LOGIN', value: 'bad_login' }] }))).toBe('invalid');
    expect(inspectGuardedBotLogin(remote({ organizationVariables: [{ name: 'COPILOT_BOT_LOGIN', value: ' vypbot ' }] }))).toBe('invalid');
  });
  it('does not consult organization variables for a personal repository', () => {
    expect(inspectGuardedBotLogin(remote({ ownerType: 'User', organizationVariables: [
      { name: 'COPILOT_BOT_LOGIN', value: 'vypbot' },
    ] }))).toBe('missing');
  });
  it('does not call an absent override missing when owner type is unknown', () => {
    expect(inspectGuardedBotLogin(remote({ ownerType: 'Unknown' }))).toBe('unavailable');
    expect(inspectGuardedBotLogin(remote({ ownerType: 'Unknown', repositoryVariables: [
      { name: 'COPILOT_BOT_LOGIN', value: 'vypbot' },
    ] }))).toBe('ready');
  });
  it('does not trust an organization fallback when the repository override is unreadable', () => {
    expect(inspectGuardedBotLogin(remote({ repositoryVariablesAccess: 'unavailable',
      organizationVariables: [{ name: 'COPILOT_BOT_LOGIN', value: 'vypbot' }] }))).toBe('unavailable');
  });
  it('distinguishes missing from unreadable organization inventory', () => {
    expect(inspectGuardedBotLogin(remote())).toBe('missing');
    expect(inspectGuardedBotLogin(remote({ organizationVariablesAccess: 'unavailable' }))).toBe('unavailable');
  });
});
