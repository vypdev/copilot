import { SetupDoctorUseCase } from '../doctor_use_case';
import {
  buildSetupCredentialRequirements,
  buildSetupRepositoryVariables,
  createDefaultSetupConfiguration,
} from '../../../policies/setup_configuration_policy';
import type { SetupConfiguration, SetupRemoteConfiguration } from '../../../../domain/setup';
import type { CatalogMessage } from '../../../../domain/message_catalog';
import { ResolveMessageCatalogUseCase } from '../../localization/resolve_message_catalog_use_case';
import { ENGLISH_SETUP_DOCTOR_DEFINITION } from '../../../policies/setup_doctor_message_catalog';

function completeRemote(configuration: SetupConfiguration): SetupRemoteConfiguration {
  return {
    ownerType: 'Organization',
    repositoryId: 42,
    repositoryVisibility: 'private',
    repositorySecrets: buildSetupCredentialRequirements(configuration).map((requirement) => requirement.name),
    repositorySecretsAccess: 'available',
    organizationSecrets: [],
    repositoryVariables: buildSetupRepositoryVariables(configuration),
    repositoryVariablesAccess: 'available',
    organizationVariables: [],
    organizationAccess: 'available',
    organizationSecretsAccess: 'available',
    organizationVariablesAccess: 'available',
  };
}

function dependencies(configuration: SetupConfiguration, overrides: Record<string, unknown> = {}) {
  const required = buildSetupCredentialRequirements(configuration);
  return {
    validation: { validateSetupPat: jest.fn().mockResolvedValue({ name: 'SETUP_PAT', status: 'valid', message: 'Valid.' }) },
    workspace: { isRepositoryRoot: jest.fn(() => true), compareWorkflows: jest.fn(() => []) },
    remoteConfiguration: { inspect: jest.fn().mockResolvedValue(completeRemote(configuration)) },
    remoteHealth: {
      validateExisting: jest.fn().mockResolvedValue(required.map((requirement) => ({
        name: requirement.name,
        status: 'valid',
        message: 'Healthy.',
      }))),
    },
    mergeQueueReadiness: { inspect: jest.fn().mockResolvedValue([]) },
    ...overrides,
  };
}

describe('SetupDoctorUseCase', () => {
  it('passes the effective human IDs to protected roster inspection without exposing them in the report', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'guarded',
      producerAttested: true, testChecks: [{ name: 'CI Check', sourceAppId: 15368, workflowName: 'CI Check' }],
      coverage: { mode: 'check', checkName: 'CI Check' } };
    const installed = completeRemote(configuration);
    const remote = { ...installed, repositoryVariables: [...installed.repositoryVariables,
      { name: 'COPILOT_TRUSTED_HUMAN_IDS', value: '24,31' }] };
    const approvalReadiness = { inspect: jest.fn().mockResolvedValue({ defaultBranchWorkflow: 'missing',
      rules: [], missingWorkflowNames: [] }) };
    const deps = dependencies(configuration, { approvalReadiness,
      remoteConfiguration: { inspect: jest.fn().mockResolvedValue(remote) } });
    const { report } = await new SetupDoctorUseCase(deps).execute(request(configuration));
    expect(approvalReadiness.inspect).toHaveBeenCalledWith('owner', 'repo', 'token',
      expect.objectContaining({ pullRequestApproval: expect.objectContaining({ mode: 'guarded' }) }), new Set([24, 31]));
    expect(JSON.stringify(report)).not.toContain('24,31');
  });
  it.each(['valid', 'invalid'] as const)('reports an invalid B profile without crashing when PAT is %s', async patStatus => {
    const installed = createDefaultSetupConfiguration();
    const configuration = createDefaultSetupConfiguration();
    Object.assign(configuration.ai, { bugbotVerifierProvider: 'unsupported', bugbotVerifierModel: 'candidate-model' });
    const deps = dependencies(installed);
    const validation = { validateSetupPat: jest.fn().mockResolvedValue({ name: 'SETUP_PAT', status: patStatus, message: 'Checked.' }) };
    const { report } = await new SetupDoctorUseCase({ ...deps, validation }).execute(request(configuration));
    expect(report.checks).toContainEqual(expect.objectContaining({ id: 'configuration.valid', status: 'fail' }));
    expect(JSON.stringify(report)).not.toContain('candidate-model');
  });

  it('reports verifier variable, allowlist and credential drift without exposing values', async () => {
    const configuration = createDefaultSetupConfiguration();
    Object.assign(configuration.ai, { bugbotVerificationMode: 'shadow', bugbotVerifierProvider: 'opencode',
      bugbotVerifierModelProvider: 'anthropic', bugbotVerifierModel: 'claude-3-7-sonnet' });
    const installed = completeRemote(configuration);
    const remote = { ...installed,
      repositoryVariables: installed.repositoryVariables.filter(variable => variable.name !== 'BUGBOT_VERIFIER_MODEL')
        .map(variable => variable.name === 'AGENT_ALLOWED_MODELS' ? { ...variable, value: 'openai/gpt-6-luna' } : variable),
      repositorySecrets: installed.repositorySecrets.filter(name => !['OPENCODE_API_KEY', 'ANTHROPIC_API_KEY'].includes(name)),
    };
    const deps = dependencies(configuration, { remoteConfiguration: { inspect: jest.fn().mockResolvedValue(remote) } });
    const { report } = await new SetupDoctorUseCase(deps).execute(request(configuration));
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'github.variables.bugbot-verifier-model', status: 'fail' }),
      expect.objectContaining({ id: 'github.variables.agent-allowed-models', status: 'fail' }),
      expect.objectContaining({ id: 'credential.agent-opencode-anthropic', status: 'fail' }),
    ]));
    expect(JSON.stringify(report)).not.toContain('claude-3-7-sonnet');
  });
  it.each(['pass', 'blocked', 'unavailable', 'absent', 'throws'] as const)('reports local SDD prerequisites as %s without claiming framework support', async state => {
    const configuration = createDefaultSetupConfiguration();
    configuration.repository.preBranchSdd = true;
    configuration.repository.issueManagedBranches = true;
    const deps = dependencies(configuration);
    const workspace = { ...deps.workspace, ...(state === 'absent' ? {} : {
      inspectSddPrerequisites: () => {
        if (state === 'throws') throw new Error('private filesystem detail');
        return state;
      },
    }) };
    const { report } = await new SetupDoctorUseCase({ ...deps, workspace }).execute(request(configuration));
    const check = report.checks.find(check => check.id === 'workspace.sdd-prerequisites');
    expect(check?.status).toBe(state === 'pass' ? 'pass' : state === 'blocked' ? 'fail' : 'warn');
    if (state === 'pass') expect(check?.summary).toContain('execution remain unverified');
    else expect(check?.action).toContain('specs/catalog.json');
    expect(JSON.stringify(check)).not.toContain('private filesystem detail');
  });

  it('keeps the disabled SDD gate opt-in and avoids inspecting its prerequisites', async () => {
    const configuration = createDefaultSetupConfiguration();
    const deps = dependencies(configuration);
    const inspectSddPrerequisites = jest.fn(() => 'blocked' as const);
    const { report } = await new SetupDoctorUseCase({ ...deps, workspace: { ...deps.workspace, inspectSddPrerequisites } }).execute(request(configuration));
    expect(inspectSddPrerequisites).not.toHaveBeenCalled();
    expect(report.checks.some(check => check.id === 'workspace.sdd-prerequisites')).toBe(false);
  });

  it('localizes SDD recovery paths in Spanish without exposing adapter diagnostics', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.repository.preBranchSdd = true;
    configuration.repository.issueManagedBranches = true;
    configuration.repository.repositoryLocale = 'es-ES';
    const deps = dependencies(configuration);
    const { report } = await new SetupDoctorUseCase({ ...deps, workspace: { ...deps.workspace, inspectSddPrerequisites: () => 'blocked' } }).execute(request(configuration));
    expect(report.checks.find(check => check.id === 'workspace.sdd-prerequisites')).toMatchObject({
      status: 'fail', summary: expect.stringContaining('no está preparado'),
      action: expect.stringContaining('specs/_template.md'),
    });
  });
  it('continues local diagnosis and skips every remote dependant after PAT failure', async () => {
    const configuration = createDefaultSetupConfiguration();
    const deps = dependencies(configuration, {
      validation: { validateSetupPat: jest.fn().mockResolvedValue({ name: 'SETUP_PAT', status: 'invalid', message: 'Rejected.' }) },
      workspace: {
        isRepositoryRoot: jest.fn(() => true),
        compareWorkflows: jest.fn(() => [
          { file: 'release.yml', destination: '.github/workflows/release.yml', status: 'changed' },
        ]),
      },
    });
    const { report } = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(report.healthy).toBe(false);
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'workflow.github-workflows-release-yml', status: 'fail' }),
      expect.objectContaining({ id: 'credentials.setup-pat', status: 'fail' }),
      expect.objectContaining({
        id: 'github.resource-scopes',
        status: 'skipped',
        blockedBy: ['credentials.setup-pat'],
      }),
    ]));
    expect(deps.remoteConfiguration.inspect).not.toHaveBeenCalled();
  });

  it('returns an ordered healthy report when all required facts match', async () => {
    const configuration = createDefaultSetupConfiguration();
    const { report } = await new SetupDoctorUseCase(dependencies(configuration)).execute(request(configuration));

    expect(report.healthy).toBe(true);
    expect(report.checks.slice(0, 5).map((check) => check.id)).toEqual([
      'configuration.valid',
      'locale.repository',
      'locale.issue',
      'locale.pull-request',
      'workspace.repository-root',
    ]);
    expect(report.totals.fail).toBe(0);
  });

  it('read-only mode never dispatches credential-health Actions and marks Secret values unverified', async () => {
    const configuration = createDefaultSetupConfiguration();
    const deps = dependencies(configuration);
    const { report } = await new SetupDoctorUseCase(deps).execute({ ...request(configuration), readOnly: true });
    expect(deps.remoteHealth.validateExisting).not.toHaveBeenCalled();
    expect(deps.remoteConfiguration.inspect).toHaveBeenCalledTimes(1);
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'credential.pat', status: 'warn', evidence: expect.objectContaining({ present: true }) }),
    ]));
  });

  it('uses repository locale for the whole report and reuses its catalog in merge readiness', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.repository.repositoryLocale = 'es-ES';
    configuration.repository.issueLocale = 'en-US';
    const deps = dependencies(configuration);

    const diagnosis = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(diagnosis.catalog).toMatchObject({ locale: 'es-ES', resolutionSource: 'exact' });
    expect(diagnosis.report.checks.find((check) => check.id === 'configuration.valid')?.summary)
      .toBe('La configuración de setup es válida.');
    expect(deps.mergeQueueReadiness.inspect).toHaveBeenCalledWith(expect.objectContaining({
      catalog: diagnosis.catalog,
    }));
  });

  it('resolves an arbitrary repository locale once and returns the same dynamic catalog', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.repository.repositoryLocale = 'fr-FR';
    const messages = Object.fromEntries(Object.entries(ENGLISH_SETUP_DOCTOR_DEFINITION.messages)
      .map(([id, message]) => [id, `FR ${message as string}`])) as Record<string, CatalogMessage>;
    const query = jest.fn().mockResolvedValue({ targetLocale: 'fr-FR', messages });
    const deps = dependencies(configuration, {
      catalogResolver: new ResolveMessageCatalogUseCase({ query }),
    });

    const diagnosis = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(diagnosis.catalog).toMatchObject({ locale: 'fr-FR', resolutionSource: 'dynamic' });
    expect(diagnosis.report.checks.find((check) => check.id === 'configuration.valid')?.summary)
      .toBe('FR Setup configuration is valid.');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('reports the actual atomic English fallback when dynamic catalog validation fails', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.repository.repositoryLocale = 'fr-FR';
    const messages = Object.fromEntries(Object.entries(ENGLISH_SETUP_DOCTOR_DEFINITION.messages)
      .map(([id, message]) => [id, `FR ${message as string}`])) as Record<string, CatalogMessage>;
    delete messages['doctor.title'];
    const query = jest.fn().mockResolvedValue({ targetLocale: 'fr-FR', messages });

    const diagnosis = await new SetupDoctorUseCase(dependencies(configuration, {
      catalogResolver: new ResolveMessageCatalogUseCase({ query }),
    })).execute(request(configuration));

    expect(diagnosis.catalog).toMatchObject({
      requestedLocale: 'fr-FR',
      locale: 'en-US',
      resolutionSource: 'fallback',
      fallbackReason: 'dynamic-response-invalid',
    });
    expect(diagnosis.report.checks.filter((check) => check.id.startsWith('locale.')))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'locale.repository', status: 'warn', evidence: expect.objectContaining({ catalogSource: 'fallback' }) }),
        expect.objectContaining({ id: 'locale.issue', status: 'warn', evidence: expect.objectContaining({ catalogSource: 'fallback' }) }),
        expect.objectContaining({ id: 'locale.pull-request', status: 'warn', evidence: expect.objectContaining({ catalogSource: 'fallback' }) }),
      ]));
    const productCopy = diagnosis.report.checks.flatMap((check) => [check.summary, check.action ?? '']);
    expect(productCopy.some((message) => message.startsWith('FR '))).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('uses the English catalog when the configured repository locale is invalid', async () => {
    const configuration = createDefaultSetupConfiguration();
    const deps = dependencies(configuration);
    configuration.repository.repositoryLocale = 'x-private';

    const diagnosis = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(diagnosis.catalog).toMatchObject({ locale: 'en-US', resolutionSource: 'exact' });
    expect(diagnosis.report.checks.find((check) => check.id === 'locale.profile'))
      .toEqual(expect.objectContaining({ status: 'skipped', blockedBy: ['configuration.valid'] }));
    expect(diagnosis.report.checks.find((check) => check.id === 'github.variables'))
      .toEqual(expect.objectContaining({ status: 'skipped', blockedBy: ['configuration.valid'] }));
    expect(diagnosis.report.checks.find((check) => check.id === 'configuration.valid')?.summary)
      .toMatch(/^Setup configuration has \d+ validation error/);
  });

  it('preserves an independent merge-queue result when resource inspection fails', async () => {
    const configuration = createDefaultSetupConfiguration();
    const queueCheck = {
      id: 'github.merge-queue.production',
      status: 'pass' as const,
      summary: 'Ready.',
      evidence: {},
      blockedBy: [],
    };
    const deps = dependencies(configuration, {
      remoteConfiguration: { inspect: jest.fn().mockRejectedValue(new Error('forbidden')) },
      mergeQueueReadiness: { inspect: jest.fn().mockResolvedValue([queueCheck]) },
    });
    const { report } = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(report.checks).toEqual(expect.arrayContaining([
      queueCheck,
      expect.objectContaining({ id: 'github.resource-scopes', status: 'warn' }),
      expect.objectContaining({ id: 'github.variables', status: 'skipped' }),
    ]));
  });

  it('maps a merge-queue provider failure to one check without hiding resource checks', async () => {
    const configuration = createDefaultSetupConfiguration();
    const deps = dependencies(configuration, {
      mergeQueueReadiness: { inspect: jest.fn().mockRejectedValue(new Error('provider details')) },
    });
    const { report } = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(report.checks.find((check) => check.id === 'github.merge-queue')).toEqual(expect.objectContaining({
      status: 'fail',
      summary: 'Merge-queue readiness could not be inspected.',
    }));
    expect(report.checks.some((check) => check.id.startsWith('github.variables.'))).toBe(true);
  });

  it('fails required organization access', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.storage.variables.defaultScope = 'organization';
    const unavailable = {
      ...completeRemote(configuration),
      organizationAccess: 'unavailable' as const,
      organizationVariablesAccess: 'unavailable' as const,
    };
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      remoteConfiguration: { inspect: jest.fn().mockResolvedValue(unavailable) },
    })).execute(request(configuration));

    expect(report.checks.find((check) => check.id === 'github.resource-scopes')?.status).toBe('fail');
    expect(report.healthy).toBe(false);
  });

  it('reports unavailable health as warnings rather than passes', async () => {
    const configuration = createDefaultSetupConfiguration();
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      remoteHealth: { validateExisting: jest.fn().mockRejectedValue(new Error('unavailable')) },
    })).execute(request(configuration));

    const credentials = report.checks.filter((check) => check.id.startsWith('credential.'));
    expect(credentials.some((check) => check.status === 'warn')).toBe(true);
    expect(credentials.every((check) => check.status !== 'pass')).toBe(true);
  });

  it('reports unchanged workflow comparisons as passing facts', async () => {
    const configuration = createDefaultSetupConfiguration();
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      workspace: {
        isRepositoryRoot: jest.fn(() => true),
        compareWorkflows: jest.fn(() => [
          { file: 'issue.yml', destination: '.github/workflows/issue.yml', status: 'unchanged' },
        ]),
      },
    })).execute(request(configuration));

    expect(report.checks.find((check) => check.id === 'workflow.github-workflows-issue-yml'))
      .toEqual(expect.objectContaining({ status: 'pass', summary: 'Matches the installed setup template.' }));
  });

  it('keeps declared report order when remote probes resolve out of order', async () => {
    const configuration = createDefaultSetupConfiguration();
    let releaseRemote!: (value: SetupRemoteConfiguration) => void;
    let releaseQueue!: (value: never[]) => void;
    const remotePromise = new Promise<SetupRemoteConfiguration>((resolve) => { releaseRemote = resolve; });
    const queuePromise = new Promise<never[]>((resolve) => { releaseQueue = resolve; });
    const deps = dependencies(configuration, {
      remoteConfiguration: { inspect: jest.fn(() => remotePromise) },
      mergeQueueReadiness: { inspect: jest.fn(() => queuePromise) },
    });
    const pending = new SetupDoctorUseCase(deps).execute(request(configuration));
    releaseQueue([]);
    releaseRemote(completeRemote(configuration));
    const { report } = await pending;

    expect(report.checks.findIndex((check) => check.id === 'github.resource-scopes'))
      .toBeLessThan(report.checks.findIndex((check) => check.id.startsWith('github.variables.')));
  });

  it('keeps independent root and PAT checks when configuration is invalid', async () => {
    const configuration = createDefaultSetupConfiguration();
    configuration.repository.mainBranch = '';
    const deps = dependencies(configuration);
    const { report } = await new SetupDoctorUseCase(deps).execute(request(configuration));

    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'configuration.valid', status: 'fail' }),
      expect.objectContaining({ id: 'workflow.comparison', status: 'skipped', blockedBy: ['configuration.valid'] }),
      expect.objectContaining({ id: 'credentials.setup-pat', status: 'pass' }),
      expect.objectContaining({ id: 'github.merge-queue', status: 'skipped', blockedBy: ['configuration.valid'] }),
    ]));
    expect(deps.workspace.compareWorkflows).not.toHaveBeenCalled();
    expect(deps.remoteConfiguration.inspect).toHaveBeenCalled();
  });

  it('maps local probe exceptions and non-root workspaces to bounded failures', async () => {
    const configuration = createDefaultSetupConfiguration();
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      workspace: {
        isRepositoryRoot: jest.fn(() => false),
        compareWorkflows: jest.fn(() => { throw new Error('/private/path'); }),
      },
    })).execute(request(configuration));

    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'workspace.repository-root', status: 'fail' }),
      expect.objectContaining({ id: 'workflow.comparison', status: 'fail', summary: 'Managed workflows could not be compared.' }),
    ]));

    const { report: thrownRoot } = await new SetupDoctorUseCase(dependencies(configuration, {
      workspace: {
        isRepositoryRoot: jest.fn(() => { throw new Error('private'); }),
        compareWorkflows: jest.fn(() => []),
      },
    })).execute(request(configuration));
    expect(thrownRoot.checks.find((check) => check.id === 'workspace.repository-root')?.status).toBe('fail');
  });

  it('maps a thrown PAT validation to a safe failure', async () => {
    const configuration = createDefaultSetupConfiguration();
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      validation: { validateSetupPat: jest.fn().mockRejectedValue(new Error('github_pat_private')) },
    })).execute(request(configuration));

    expect(report.checks.find((check) => check.id === 'credentials.setup-pat')).toEqual(expect.objectContaining({
      status: 'fail',
      summary: 'The setup PAT could not be validated.',
    }));
    expect(JSON.stringify(report)).not.toContain('github_pat_private');
  });

  it('distinguishes missing, mismatched, and intentionally preserved variables', async () => {
    const configuration = createDefaultSetupConfiguration();
    const expected = buildSetupRepositoryVariables(configuration);
    const repositoryVariables = expected
      .filter((variable) => !['AGENT_PROVIDER', 'AGENT_MODEL'].includes(variable.name))
      .map((variable) => variable.name === 'MAIN_BRANCH' ? { ...variable, value: 'wrong' } : variable);
    const remote = {
      ...completeRemote(configuration),
      repositoryVariables,
      organizationVariables: [{ name: 'AGENT_PROVIDER', value: 'different' }],
    };
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      remoteConfiguration: { inspect: jest.fn().mockResolvedValue(remote) },
    })).execute(request(configuration));

    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'github.variables.agent-provider', status: 'warn' }),
      expect.objectContaining({ id: 'github.variables.agent-model', status: 'fail', summary: 'Variable is missing.' }),
      expect.objectContaining({ id: 'github.variables.main-branch', status: 'fail' }),
    ]));
  });

  it('does not invoke credential health when no required Secret is present', async () => {
    const configuration = createDefaultSetupConfiguration();
    for (const task of Object.values(configuration.agents)) task.provider = 'cursor';
    const remoteHealth = { validateExisting: jest.fn() };
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      remoteConfiguration: {
        inspect: jest.fn().mockResolvedValue({ ...completeRemote(configuration), repositorySecrets: [] }),
      },
      remoteHealth,
    })).execute(request(configuration));

    expect(remoteHealth.validateExisting).not.toHaveBeenCalled();
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'credential.pat', status: 'fail' }),
      expect.objectContaining({ id: 'credential.cursor-api-key', status: 'fail' }),
    ]));
  });

  it('fails every invalid alternative and a group with no allowed runner authentication', async () => {
    const configuration = createDefaultSetupConfiguration();
    for (const task of Object.values(configuration.agents)) task.provider = 'opencode';
    const requirements = buildSetupCredentialRequirements(configuration);
    const { report } = await new SetupDoctorUseCase(dependencies(configuration, {
      remoteConfiguration: { inspect: jest.fn().mockResolvedValue(completeRemote(configuration)) },
      remoteHealth: {
        validateExisting: jest.fn().mockResolvedValue(requirements.map((requirement) => ({
          name: requirement.name,
          status: 'invalid',
          message: 'Invalid github_pat_private credential from provider.',
        }))),
      },
    })).execute(request(configuration));

    expect(report.checks.find((check) => check.id.startsWith('credential.agent-opencode-'))).toEqual(expect.objectContaining({
      status: 'fail',
      summary: 'Every available alternative credential is invalid.',
    }));
    expect(JSON.stringify(report)).not.toContain('github_pat_private');
    expect(JSON.stringify(report)).not.toContain('from provider');
  });
});

function request(configuration: SetupConfiguration) {
  return { owner: 'owner', repository: 'repo', setupToken: 'token', configuration };
}


it('includes exact local form drift and recovery in read-only doctor results',async()=>{
  const configuration=createDefaultSetupConfiguration();const deps=dependencies(configuration);const inspectIssueForms=jest.fn(()=>[{id:'issue-form.bugfix',status:'fail' as const,summary:'Missing heading VaultStadio Version. Review issueWorkflows.fieldMappings.',path:'.github/ISSUE_TEMPLATE/bug_report.yml',missing:false}]);
  const {report}=await new SetupDoctorUseCase({...deps,workspace:{...deps.workspace,inspectIssueForms}}).execute({...request(configuration),readOnly:true});expect(report.checks).toContainEqual(expect.objectContaining({id:'issue-form.bugfix',status:'fail',summary:expect.stringContaining('VaultStadio Version')}));expect(inspectIssueForms).toHaveBeenCalledWith(configuration);expect(deps.remoteHealth.validateExisting).not.toHaveBeenCalled();
});
it('does not inspect forms through an invalid configured mapping',async()=>{
  const configuration=createDefaultSetupConfiguration();const deps=dependencies(configuration);configuration.issueWorkflows={enabled:['help'],fieldMappings:{bugfix:{'copilot Version':'Version'}}};const inspectIssueForms=jest.fn(()=>[]);
  const {report}=await new SetupDoctorUseCase({...deps,workspace:{...deps.workspace,inspectIssueForms}}).execute({...request(configuration),readOnly:true});expect(inspectIssueForms).not.toHaveBeenCalled();expect(report.checks.find(check=>check.id==='configuration.valid')?.status).toBe('fail');
});

it('includes matching form evidence as a pass without an unnecessary repair action',async()=>{const config=createDefaultSetupConfiguration();const deps=dependencies(config);const {report}=await new SetupDoctorUseCase({...deps,workspace:{...deps.workspace,inspectIssueForms:()=>[{id:'issue-form.bugfix',status:'pass',summary:'Matches.',path:'.github/ISSUE_TEMPLATE/bug_report.yml',missing:false}]}}).execute({...request(config),readOnly:true});expect(report.checks).toContainEqual(expect.objectContaining({id:'issue-form.bugfix',status:'pass',summary:'Matches.'}));});
