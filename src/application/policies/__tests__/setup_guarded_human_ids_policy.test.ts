import { inspectGuardedHumanIds } from '../setup_guarded_human_ids_policy';
import type { SetupRemoteConfiguration } from '../../../domain/setup';

const remote = (changes: Partial<SetupRemoteConfiguration> = {}): SetupRemoteConfiguration => ({
  ownerType: 'Organization', repositoryVisibility: 'private', repositorySecrets: [],
  repositorySecretsAccess: 'available', organizationSecrets: [], organizationSecretsAccess: 'available',
  repositoryVariables: [], repositoryVariablesAccess: 'available', organizationVariables: [],
  organizationVariablesAccess: 'available', organizationAccess: 'available', ...changes,
});

describe('guarded human account ID setup prerequisite', () => {
  it('does not claim readiness without a remote inventory', () => {
    expect(inspectGuardedHumanIds(undefined)).toBe('unavailable');
  });
  it('uses the repository override before an organization value', () => {
    expect(inspectGuardedHumanIds(remote({ repositoryVariables: [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,24' }],
      organizationVariables: [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }] }))).toBe('invalid');
    expect(inspectGuardedHumanIds(remote({ repositoryVariables: [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }],
      organizationVariables: [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,24' }] }))).toBe('ready');
  });
  it('accepts a valid organization fallback when repository inventory is readable', () => {
    expect(inspectGuardedHumanIds(remote({ organizationVariables: [
      { name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }] }))).toBe('ready');
    expect(inspectGuardedHumanIds(remote({ organizationVariables: [
      { name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,24' }] }))).toBe('invalid');
  });
  it('does not trust an organization fallback if the repository inventory is unreadable', () => {
    expect(inspectGuardedHumanIds(remote({ repositoryVariablesAccess: 'unavailable',
      organizationVariables: [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }] }))).toBe('unavailable');
  });
  it('distinguishes a missing value from unreadable organization inventory', () => {
    expect(inspectGuardedHumanIds(remote())).toBe('missing');
    expect(inspectGuardedHumanIds(remote({ organizationVariablesAccess: 'unavailable' }))).toBe('unavailable');
  });
  it('does not use organization values for personal or unknown owners', () => {
    const organizationVariables = [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }];
    expect(inspectGuardedHumanIds(remote({ ownerType: 'User', organizationVariables }))).toBe('missing');
    expect(inspectGuardedHumanIds(remote({ ownerType: 'Unknown', organizationVariables }))).toBe('unavailable');
  });
});
