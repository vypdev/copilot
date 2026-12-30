import { buildApprovalDoctorChecks } from '../setup_approval_doctor_policy';
import { createDefaultSetupConfiguration } from '../setup_configuration_defaults';
import type { SetupRemoteConfiguration } from '../../../domain/setup';
import { resolveStaticSetupDoctorCatalog } from '../setup_doctor_message_catalog';

const configuration = createDefaultSetupConfiguration();
const remote = (value?: string): SetupRemoteConfiguration => ({
  ownerType: 'Organization', repositoryId: 1, repositoryVisibility: 'private',
  repositorySecrets: ['PAT'], repositorySecretsAccess: 'available', organizationSecrets: [],
  repositoryVariables: value === undefined ? [] : [{ name: 'PR_APPROVAL_POLICY', value },
    { name: 'COPILOT_BOT_LOGIN', value: 'vypbot' }, { name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }],
  repositoryVariablesAccess: 'available',
  organizationVariables: [],
  organizationAccess: 'available', organizationSecretsAccess: 'available', organizationVariablesAccess: 'available',
});
const guarded = JSON.stringify({ ...configuration.pullRequestApproval, mode: 'guarded', producerAttested: true,
  testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
  coverage: { mode: 'check', checkName: 'CI Check' },
});
const facts = {
  defaultBranchWorkflow: 'matching' as const,
  rules: [{ role: 'development' as const, branch: 'develop', readable: true, dismissesStaleReviews: true,
    approvalCheckCycle: false, reviewCheckRequired: false, reviewCheckPinnedToActions: false,
    guardedWorkflowRequired: true, guardedWorkflowPinnedToTrustedSource: true,
    staleApprovalRulePresent: true, strictUpToDate: true, rosterSnapshot: 'matching' as const }],
  missingWorkflowNames: [],
};

describe('approval doctor result policy', () => {
  it('reports absent policy as safely off without claiming readiness', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote() });
    expect(checks.find(check => check.id === 'approval.policy')?.status).toBe('warn');
    expect(checks.find(check => check.id === 'approval.overall')?.status).toBe('warn');
  });
  it('reports unreadable remote state as skipped', () => {
    const checks = buildApprovalDoctorChecks({ configuration });
    expect(checks.find(check => check.id === 'approval.policy')?.status).toBe('skipped');
  });
  it('does not claim a protected roster is installed when branch inspection is unavailable', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded) });
    expect(checks.find(check => check.id === 'approval.roster-snapshot')).toMatchObject({ status: 'skipped' });
  });
  it('fails closed on malformed policy', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote('{') });
    expect(checks.map(check => check.id)).toEqual(['approval.policy', 'approval.overall']);
    expect(checks[1].status).toBe('fail');
  });
  it('does not claim PAT write capability from read-only credential health', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts,
      workflow: { file: 'copilot_pull_request_approval.yml', destination: '.github/workflows/copilot_pull_request_approval.yml', status: 'unchanged' },
      botCredential: { id: 'credential.PAT', status: 'pass', summary: 'healthy', evidence: {}, blockedBy: [] },
    });
    expect(checks.map(check => check.id)).toEqual([
      'approval.policy', 'approval.workflow', 'approval.bot', 'approval.bot-login', 'approval.human-ids', 'approval.rules', 'approval.roster-snapshot', 'approval.stale-approval-rule',
      'approval.producers', 'approval.bugbot', 'approval.overall',
    ]);
    expect(checks.find(check => check.id === 'approval.bot')?.status).toBe('warn');
    expect(checks.find(check => check.id === 'approval.bot-login')).toMatchObject({
      status: 'warn', summary: expect.stringContaining('live identity'),
    });
    expect(checks.find(check => check.id === 'approval.overall')?.status).toBe('warn');
    expect(checks.find(check => check.id === 'approval.human-ids')?.status).toBe('warn');
    expect(checks.filter(check => !['approval.bot', 'approval.bot-login', 'approval.human-ids', 'approval.overall'].includes(check.id))
      .every(check => check.status === 'pass')).toBe(true);
  });
  it('identifies an unsafe branch rule and an approval-check dependency cycle', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded),
      facts: { ...facts, rules: [{ ...facts.rules[0], dismissesStaleReviews: false, approvalCheckCycle: true }] },
    });
    expect(checks.find(check => check.id === 'approval.rules')?.status).toBe('fail');
    expect(checks.find(check => check.id === 'approval.overall')?.blockedBy).toContain('approval.rules');
  });
  it('rejects a separate branch-protected Review when native guarded approval is enabled', () => {
    const separateReview = { ...facts, rules: [{ ...facts.rules[0], reviewCheckRequired: true }] };
    const guardedChecks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts: separateReview });
    expect(guardedChecks.find(check => check.id === 'approval.rules')?.status).toBe('fail');
    expect(guardedChecks.find(check => check.id === 'approval.rules')?.action).toContain('remove the separate Copilot / Review');
    const recommend = JSON.stringify({ ...JSON.parse(guarded), mode: 'recommend' });
    const recommendChecks = buildApprovalDoctorChecks({ configuration, remote: remote(recommend), facts: separateReview });
    expect(recommendChecks.find(check => check.id === 'approval.rules')?.status).toBe('pass');
  });
  it('uses the trusted workflow pin when Review is not separately required', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts });
    expect(checks.find(check => check.id === 'approval.rules')?.status).toBe('pass');
  });
  it('names the approval rule required to keep dismissal merge-blocking without claiming a human approved', () => {
    const unsafe = { ...facts, rules: [{ ...facts.rules[0], staleApprovalRulePresent: false }] };
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts: unsafe });
    expect(checks.find(check => check.id === 'approval.stale-approval-rule')).toMatchObject({
      status: 'fail', summary: expect.stringContaining('dismissed approval'),
      action: expect.stringContaining('at least one approving review'),
    });
    expect(checks.find(check => check.id === 'approval.overall')?.blockedBy).toContain('approval.stale-approval-rule');
  });
  it.each([{ ...facts, rules: [] }, { ...facts, rules: [{ ...facts.rules[0], readable: false }] }])('reports unavailable approval-rule evidence without claiming guarded readiness', unavailable => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts: unavailable });
    expect(checks.find(check => check.id === 'approval.stale-approval-rule')).toMatchObject({
      status: 'skipped', summary: expect.stringContaining('could not be verified'),
    });
    expect(checks.find(check => check.id === 'approval.stale-approval-rule')?.action).toContain('read access');
    expect(checks.find(check => check.id === 'approval.rules')?.action).toContain('read access');
    expect(checks.find(check => check.id === 'approval.overall')?.blockedBy).toContain('approval.stale-approval-rule');
  });
  it('describes a passing rule without claiming that a human has approved this PR', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts });
    const rule = checks.find(check => check.id === 'approval.stale-approval-rule');
    expect(rule).toMatchObject({ status: 'pass' });
    expect(rule?.summary).toContain('does not prove a human approval');
    expect(rule?.summary).toContain('fork and bot-authored PRs');
  });
  it('fails guarded readiness when the required trusted workflow is absent or unpinned', () => {
    for (const change of [{ guardedWorkflowRequired: false }, { guardedWorkflowPinnedToTrustedSource: false }]) {
      const current = { ...facts, rules: [{ ...facts.rules[0], ...change }] };
      const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded), facts: current });
      expect(checks.find(check => check.id === 'approval.rules')?.status).toBe('fail');
    }
  });
  it('names an unenforced up-to-date rule before guarded roster revocation', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded),
      facts: { ...facts, rules: [{ ...facts.rules[0], strictUpToDate: false }] } });
    expect(checks.find(check => check.id === 'approval.rules')).toMatchObject({ status: 'fail' });
    expect(checks.find(check => check.id === 'approval.rules')?.summary).toContain('up to date');
  });
  it('reports a known loose rule even when another target cannot be inspected', () => {
    const policy = JSON.stringify({ ...JSON.parse(guarded), targetRoles: ['development', 'main'] });
    const loose = { ...facts.rules[0], strictUpToDate: false };
    const unreadable = { ...facts.rules[0], role: 'main' as const, branch: 'master', readable: false };
    for (const rules of [[loose], [loose, unreadable]]) {
      const checks = buildApprovalDoctorChecks({ configuration, remote: remote(policy),
        facts: { ...facts, rules } });
      expect(checks.find(check => check.id === 'approval.rules')).toMatchObject({
        status: 'fail', summary: expect.stringContaining('up to date'),
        action: expect.stringContaining('strict up-to-date'),
      });
    }
  });
  it.each(['missing', 'invalid', 'mismatch', 'unavailable'] as const)(
    'reports a %s protected human roster snapshot', state => {
      const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded),
        facts: { ...facts, rules: [{ ...facts.rules[0], rosterSnapshot: state }] } });
      expect(checks.find(check => check.id === 'approval.roster-snapshot')?.status)
        .toBe(state === 'unavailable' ? 'skipped' : 'fail');
      expect(checks.find(check => check.id === 'approval.overall')?.blockedBy)
        .toContain('approval.roster-snapshot');
      const roster = checks.find(check => check.id === 'approval.roster-snapshot');
      if (state === 'unavailable') {
        expect(roster?.summary).toContain('develop');
        expect(roster?.action).toContain('Contents read permission and target branch access');
        expect(roster?.action).not.toContain('Commit');
      } else if (state === 'missing') {
        expect(roster?.summary).toContain('has no protected');
        expect(roster?.action).toContain('Commit');
      }
    });
  it('keeps a known broken roster snapshot failed regardless of unknown target order', () => {
    const policy = JSON.stringify({ ...JSON.parse(guarded), targetRoles: ['development', 'main'] });
    const missing = { ...facts.rules[0], rosterSnapshot: 'missing' as const };
    const unknown = { ...facts.rules[0], role: 'main' as const, branch: 'master', readable: false,
      rosterSnapshot: 'unavailable' as const };
    for (const rules of [[unknown, missing], [missing, unknown], [missing]]) {
      const checks = buildApprovalDoctorChecks({ configuration, remote: remote(policy),
        facts: { ...facts, rules } });
      expect(checks.find(check => check.id === 'approval.roster-snapshot')).toMatchObject({
        status: 'fail', summary: expect.stringContaining('develop'),
        action: expect.stringContaining('Commit'),
      });
    }
  });
  it('keeps a known missing stale-review rule failed when another target is unknown', () => {
    const policy = JSON.stringify({ ...JSON.parse(guarded), targetRoles: ['development', 'main'] });
    const missing = { ...facts.rules[0], staleApprovalRulePresent: false };
    const unknown = { ...facts.rules[0], role: 'main' as const, branch: 'master', readable: false };
    for (const rules of [[unknown, missing], [missing, unknown], [missing]]) {
      const checks = buildApprovalDoctorChecks({ configuration, remote: remote(policy),
        facts: { ...facts, rules } });
      expect(checks.find(check => check.id === 'approval.stale-approval-rule')).toMatchObject({ status: 'fail' });
    }
  });
  it('never treats a missing runtime PAT or producer as ready', () => {
    const checks = buildApprovalDoctorChecks({ configuration,
      remote: { ...remote(guarded), repositorySecrets: [] },
      facts: { ...facts, missingWorkflowNames: ['CI Check'] },
    });
    expect(checks.find(check => check.id === 'approval.bot')?.status).toBe('fail');
    expect(checks.find(check => check.id === 'approval.producers')?.status).toBe('fail');
  });
  it.each(['missing', 'invalid', 'unavailable'] as const)('reports a %s guarded bot login as a blocker', state => {
    const configured = remote(guarded);
    const candidate = state === 'unavailable' ? { ...configured, repositoryVariablesAccess: 'unavailable' as const }
      : { ...configured, repositoryVariables: configured.repositoryVariables.filter(variable => variable.name !== 'COPILOT_BOT_LOGIN')
        .concat(state === 'invalid' ? [{ name: 'COPILOT_BOT_LOGIN', value: 'bad_login' }] : []) };
    const checks = buildApprovalDoctorChecks({ configuration, remote: candidate, facts });
    expect(checks.find(check => check.id === 'approval.bot-login')?.status).toBe(state === 'unavailable' ? 'skipped' : 'fail');
    if (state === 'unavailable') expect(checks.find(check => check.id === 'approval.bot-login')?.action)
      .toContain('read access to GitHub Actions Variables');
    expect(checks.find(check => check.id === 'approval.overall')?.blockedBy).toContain('approval.bot-login');
  });
  it.each(['missing', 'invalid', 'unavailable'] as const)('reports a %s human ID roster without claiming readiness', state => {
    const configured = remote(guarded);
    const candidate = state === 'unavailable' ? { ...configured, repositoryVariablesAccess: 'unavailable' as const }
      : { ...configured, repositoryVariables: configured.repositoryVariables.filter(variable => variable.name !== 'COPILOT_TRUSTED_HUMAN_IDS')
        .concat(state === 'invalid' ? [{ name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,24' }] : []) };
    const checks = buildApprovalDoctorChecks({ configuration, remote: candidate, facts });
    expect(checks.find(check => check.id === 'approval.human-ids')?.status).toBe(state === 'unavailable' ? 'skipped' : 'fail');
    if (state === 'unavailable') expect(checks.find(check => check.id === 'approval.human-ids')?.action)
      .toContain('read access to GitHub Actions Variables');
    expect(checks.find(check => check.id === 'approval.overall')?.blockedBy).toContain('approval.human-ids');
  });
  it('keeps numeric reporter readiness unverified until a current PR artifact exists', () => {
    const numeric = JSON.stringify({ ...JSON.parse(guarded), coverage: {
      mode: 'numeric', checkName: 'CI Check', minDiffPercent: 80, artifactWorkflowName: 'CI Check', reporterAttested: true,
    } });
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(numeric), facts });
    expect(checks.find(check => check.id === 'approval.coverage')?.status).toBe('warn');
    expect(checks.find(check => check.id === 'approval.overall')?.status).not.toBe('pass');
  });
  it('renders approval diagnosis and actions in the selected Spanish catalog', () => {
    const checks = buildApprovalDoctorChecks({ configuration, remote: remote(guarded),
      facts: { ...facts, rules: [{ ...facts.rules[0], reviewCheckRequired: true }] },
      catalog: resolveStaticSetupDoctorCatalog('es-ES'),
    });
    expect(checks.find(check => check.id === 'approval.producers')?.summary).toContain('Los workflows productores');
    expect(checks.find(check => check.id === 'approval.bot')?.action).toContain('Comprueba que el PAT');
    expect(checks.find(check => check.id === 'approval.rules')?.action).toContain('Copilot / Review');
  });
});
