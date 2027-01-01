import { createDefaultSetupConfiguration } from '../setup_configuration_policy';
import {
    buildConfiguredSetupPatPermissionRequirements,
    buildSetupPatPermissionRequirements,
    buildWorkflowPatPermissionRequirements,
    normalizePermissionRequirements,
    requiredSetupPatPermissionDelta,
} from '../setup_token_permission_policy';
import type { SetupRemoteConfiguration } from '../../../domain/setup';
import type { SetupTokenPermissionRequirement } from '../../../domain/setup_token_permissions';
import { buildSetupPatCreationUrl } from '../setup_pat_creation_url_policy';

const organization: SetupRemoteConfiguration = {
    ownerType: 'Organization', repositoryId: 42, repositoryVisibility: 'private',
    repositorySecrets: [], repositorySecretsAccess: 'available', organizationSecrets: [],
    repositoryVariables: [], repositoryVariablesAccess: 'available', organizationVariables: [],
    organizationAccess: 'available', organizationSecretsAccess: 'available', organizationVariablesAccess: 'available',
};

describe('approval configuration to guided bot PAT link', () => {
    const cases = [
        ['recommend', 'repository'], ['guarded', 'repository'],
        ['recommend', 'organization-override'], ['guarded', 'organization-override'],
        ['recommend', 'preserved-organization'], ['guarded', 'preserved-organization'],
        ['recommend', 'repository-shadow'], ['off', 'organization-override'],
    ] as const;
    it.each(cases)('prefills repository and fallback organization Variables reads for %s with %s storage', (mode, storage) => {
        const configuration = disabledRuntimeConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode };
        const remote = { ...organization };
        if (storage === 'organization-override') {
            configuration.storage.variables.overrides.PR_APPROVAL_POLICY = 'organization';
        } else if (storage === 'preserved-organization') {
            remote.organizationVariables = [{ name: 'PR_APPROVAL_POLICY', value: '{}' }];
        } else if (storage === 'repository-shadow') {
            configuration.storage.variables.defaultScope = 'organization';
            remote.repositoryVariables = [{ name: 'PR_APPROVAL_POLICY', value: '{}' }];
            remote.organizationVariables = [{ name: 'PR_APPROVAL_POLICY', value: '{}' }];
        }
        const url = new URL(buildSetupPatCreationUrl({
            role: 'workflow', owner: 'vypdev', repository: 'copilot', expiresIn: 90,
            requirements: buildWorkflowPatPermissionRequirements(configuration, remote),
        }));
        expect(url.searchParams.getAll('actions_variables')).toEqual(mode === 'off' ? [] : ['read']);
        expect(url.searchParams.getAll('organization_actions_variables')).toEqual(mode === 'off' ? [] : ['read']);
        expect(url.searchParams.get('secrets')).toBeNull();
        expect(url.searchParams.get('organization_secrets')).toBeNull();
        expect(url.searchParams.get('name')).toBe('Copilot bot copilot');
    });
});

function disabledRuntimeConfiguration() {
    const configuration = createDefaultSetupConfiguration();
    for (const feature of Object.keys(configuration.features)) configuration.features[feature] = false;
    configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'off' };
    return configuration;
}

describe('setup token permission policy', () => {
    it('preserves required applicability and strongest access when a duplicate weaker row follows', () => {
        const read = buildSetupPatPermissionRequirements().find(row => row.permission === 'Contents' && row.level === 'read')!;
        const write = { ...read, level: 'write' as const };
        expect(normalizePermissionRequirements([write, read, write])).toEqual([write]);
    });
    it('reports only newly required or upgraded grants after guided review', () => {
        const baseline = buildSetupPatPermissionRequirements();
        const metadata = baseline.find(item => item.permission === 'Metadata')!;
        const contents = baseline.find(item => item.permission === 'Contents')!;
        const secrets = baseline.find(item => item.permission === 'Secrets' && item.scope === 'repository')!;
        const final = [metadata, { ...contents, permission: 'contents', level: 'write' as const },
            { ...secrets, applicability: 'required' as const }];
        expect(requiredSetupPatPermissionDelta([metadata, contents, secrets], final)).toEqual([
            'repository contents write', 'repository Secrets write',
        ]);
        expect(requiredSetupPatPermissionDelta(final, [metadata, contents, secrets])).toEqual([]);
    });

    it('describes the complete setup PAT permission catalog before the prompt', () => {
        const requirements = buildSetupPatPermissionRequirements();
        expect(new Set(requirements.map(item => item.id)).size).toBe(requirements.length);
        expect(requirements.filter(item => item.permission === 'Contents').map(item => item.id)).toEqual([
            'setup.repository.contents', 'setup.repository.contents-write',
        ]);
        expect(requirements.filter(item => item.permission === 'Actions').map(item => item.id)).toEqual([
            'setup.repository.actions', 'setup.repository.actions-read',
        ]);
        expect(requirements.map(item => `${item.scope}:${item.permission}:${item.level}`)).toEqual([
            'repository:Metadata:read', 'repository:Contents:read', 'repository:Contents:write', 'repository:Secrets:write',
            'repository:Variables:write', 'repository:Issues:write', 'repository:Actions:write', 'repository:Actions:read',
            'repository:Checks:read',
            'repository:Administration:read', 'repository:Workflows:write',
            'organization:Secrets:write', 'organization:Variables:write',
            'organization:Issue Types:write', 'organization:Projects:read',
        ]);
    });

    it('marks bootstrap repository inspection permissions as required', () => {
        const requirements = buildSetupPatPermissionRequirements();
        expect(requirements.filter(item => item.applicability === 'required').map(item => item.permission)).toEqual([
            'Metadata', 'Contents',
        ]);
    });

    it('keeps feature-dependent setup grants conditional with visible conditions', () => {
        const administration = buildSetupPatPermissionRequirements().find(item => item.permission === 'Administration');
        expect(administration).toMatchObject({ applicability: 'conditional', condition: expect.stringContaining('Release') });
        const approvalRead = buildSetupPatPermissionRequirements().find(item => item.permission === 'Actions' && item.level === 'read');
        expect(approvalRead).toMatchObject({ applicability: 'conditional', condition: 'Pull-request approval enabled' });
    });

    it('recomputes only repository setup mutations selected by the approved configuration', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.createInitialTag = false;
        configuration.manageRepositorySecrets = false;
        configuration.issueWorkflows.enabled = [];
        configuration.features.release = false;
        configuration.features.hotfix = false;
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'off' };

        expect(buildConfiguredSetupPatPermissionRequirements(configuration, {
            ...organization,
            ownerType: 'User',
        }).map(item => `${item.scope}:${item.permission}:${item.level}`)).toEqual([
            'repository:Metadata:read',
            'repository:Contents:read',
            'repository:Variables:write',
        ]);
    });

    it('keeps possible organization grants visible when remote owner type is unknown', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.projects.ids = 'PVT_example';
        configuration.storage.secrets.defaultScope = 'organization';
        const unknown = buildConfiguredSetupPatPermissionRequirements(configuration, {
            ...organization, ownerType: 'Unknown',
        }).map(item => `${item.scope}:${item.permission}:${item.level}`);
        expect(unknown).toEqual(expect.arrayContaining([
            'organization:Secrets:write', 'organization:Issue Types:write', 'organization:Projects:read',
        ]));
        const personal = buildConfiguredSetupPatPermissionRequirements(configuration, {
            ...organization, ownerType: 'User',
        });
        expect(personal.some(item => item.scope === 'organization')).toBe(false);
    });

    it('omits stale disabled issue workflows from the configured setup PAT plan', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.manageRepositorySecrets = false;
        configuration.manageRepositoryVariables = false;
        configuration.createInitialTag = false;
        configuration.features.release = false;
        configuration.features.hotfix = false;
        configuration.issueWorkflows.enabled = ['release'];

        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration);

        expect(permissions.map(item => item.permission)).toEqual(['Metadata', 'Contents']);

        configuration.features.release = true;
        expect(buildConfiguredSetupPatPermissionRequirements(configuration)
            .map(item => item.permission)).toEqual(['Metadata', 'Contents', 'Issues', 'Administration']);

        configuration.issueWorkflows.enabled = ['hotfix'];
        configuration.features.release = false;
        configuration.features.hotfix = true;
        expect(buildConfiguredSetupPatPermissionRequirements(configuration)
            .some(item => item.permission === 'Administration')).toBe(true);
    });

    it('does not require issue setup permissions for selections left behind after disabling issues', () => {
        const configuration = disabledRuntimeConfiguration();
        configuration.manageRepositorySecrets = false;
        configuration.manageRepositoryVariables = false;
        configuration.createInitialTag = false;
        configuration.issueWorkflows.enabled = ['feature', 'release'];

        const setupPermissions = buildConfiguredSetupPatPermissionRequirements(configuration, organization);
        const workflowPermissions = buildWorkflowPatPermissionRequirements(configuration, organization);

        expect(setupPermissions.map(item => item.permission)).toEqual(['Metadata', 'Contents']);
        expect(workflowPermissions.map(item => item.permission)).toEqual(['Metadata']);
    });

    it('does not request health write grants only to inspect an existing bot PAT that must be supplied again', () => {
        const configuration = createDefaultSetupConfiguration(); configuration.createInitialTag = false;
        configuration.features.release = false; configuration.features.hotfix = false; configuration.issueWorkflows.enabled = ['feature'];
        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, {
            ...organization, repositorySecrets: ['PAT'], credentialHealthWorkflow: 'missing',
        }).map(item => `${item.permission}:${item.level}`);
        expect(permissions).not.toContain('Actions:write');
        expect(permissions).not.toContain('Contents:write');
        expect(permissions).not.toContain('Workflows:write');
    });

    it('detects repository credential health and selected organization Projects in the final setup plan', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.release = false; configuration.features.hotfix = false; configuration.issueWorkflows.enabled = ['feature'];
        configuration.projects.ids = 'PVT_kwDOExample';
        const configuredRemote = {
            ...organization,
            repositorySecrets: ['CODEX_API_KEY'],
            credentialHealthWorkflow: 'missing' as const,
        };

        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, configuredRemote)
            .map(item => `${item.scope}:${item.permission}:${item.level}`);

        expect(permissions).toEqual(expect.arrayContaining([
            'repository:Actions:write',
            'repository:Workflows:write',
            'organization:Projects:read',
        ]));
    });

    it('omits bootstrap-only workflow writes when credential health is already installed', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.release = false; configuration.features.hotfix = false; configuration.issueWorkflows.enabled = ['feature'];
        configuration.createInitialTag = false;
        const configuredRemote = {
            ...organization,
            repositorySecrets: ['CODEX_API_KEY'],
            credentialHealthWorkflow: 'installed' as const,
        };

        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, configuredRemote)
            .map(item => `${item.permission}:${item.level}`);

        expect(permissions).toContain('Actions:write');
        expect(permissions).toContain('Contents:write');
        expect(permissions).not.toContain('Workflows:write');
    });

    it.each(['unavailable', 'unknown'] as const)('never requests bootstrap mutation grants for %s workflow status', state => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.release = false; configuration.features.hotfix = false; configuration.issueWorkflows.enabled = ['feature'];
        configuration.createInitialTag = false;
        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, {
            ...organization, repositorySecrets: ['CODEX_API_KEY'], credentialHealthWorkflow: state,
        }).map(item => `${item.permission}:${item.level}`);
        expect(permissions).toContain('Actions:write');
        expect(permissions).toContain('Contents:write');
        expect(permissions).not.toContain('Workflows:write');
    });

    it('discloses setup Actions fixture grants for release/hotfix bot verification even without existing credentials', () => {
        const configuration = createDefaultSetupConfiguration(); configuration.createInitialTag = false;
        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, organization);
        expect(permissions.map(item => `${item.permission}:${item.level}`)).toEqual(expect.arrayContaining([
            'Contents:write', 'Actions:write', 'Workflows:write',
        ]));
        expect(permissions.find(item => item.permission === 'Workflows')?.reason).toContain('bot Actions check');
        expect(buildWorkflowPatPermissionRequirements(configuration, organization).some(item => item.permission === 'Workflows')).toBe(false);
    });
    it('omits bot verification setup grants when Secret management is disabled', () => {
        const configuration = createDefaultSetupConfiguration(); configuration.createInitialTag = false;
        configuration.manageRepositorySecrets = false;
        expect(buildConfiguredSetupPatPermissionRequirements(configuration, organization)
            .map(item => `${item.permission}:${item.level}`)).not.toEqual(expect.arrayContaining(['Contents:write', 'Actions:write', 'Workflows:write']));
    });

    it('retains repository inventory grants for organization storage shadow checks', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.storage.secrets.defaultScope = 'organization';
        configuration.storage.secrets.preserveExisting = false;
        configuration.storage.variables.defaultScope = 'organization';
        configuration.storage.variables.preserveExisting = false;
        const configuredRemote = {
            ...organization,
            organizationSecrets: ['CODEX_API_KEY'],
            credentialHealthWorkflow: 'missing' as const,
        };

        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, configuredRemote)
            .map(item => `${item.scope}:${item.permission}:${item.level}`);

        expect(permissions).toEqual(expect.arrayContaining([
            'repository:Actions:write',
            'repository:Contents:write',
            'repository:Workflows:write',
            'repository:Secrets:write',
            'repository:Variables:write',
            'organization:Secrets:write',
            'organization:Variables:write',
            'organization:Issue Types:write',
        ]));
    });

    it('retains repository inventory grants when organization defaults preserve existing resources', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.storage.secrets.defaultScope = 'organization';
        configuration.storage.variables.defaultScope = 'organization';

        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, organization)
            .map(item => `${item.scope}:${item.permission}:${item.level}`);

        expect(permissions).toEqual(expect.arrayContaining([
            'repository:Secrets:write',
            'repository:Variables:write',
            'organization:Secrets:write',
            'organization:Variables:write',
        ]));
    });

    it('includes organization inventory grants when repository defaults preserve existing resources', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.storage.secrets.defaultScope = 'repository';
        configuration.storage.variables.defaultScope = 'repository';
        const configuredRemote = {
            ...organization,
            repositoryVariables: [{ name: 'EXISTING_REPOSITORY_VARIABLE', value: 'kept' }],
        };

        const permissions = buildConfiguredSetupPatPermissionRequirements(configuration, configuredRemote)
            .map(item => `${item.scope}:${item.permission}:${item.level}`);

        expect(permissions).toEqual(expect.arrayContaining([
            'repository:Secrets:write',
            'repository:Variables:write',
            'organization:Secrets:write',
            'organization:Variables:write',
        ]));
    });

    it('keeps only Actions read for queue safety without a dispatch capability', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.issueComments = false;
        configuration.features.pullRequestComments = false;
        configuration.features.release = false;
        configuration.features.hotfix = false;
        configuration.issueWorkflows.enabled = ['help'];
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'off' };
        configuration.projects.ids = '';
        expect(buildWorkflowPatPermissionRequirements(configuration).map(item => item.permission)).toEqual([
            'Metadata', 'Actions', 'Contents', 'Issues', 'Pull requests',
        ]);
        expect(buildWorkflowPatPermissionRequirements(configuration)
            .find(item => item.permission === 'Actions')?.level).toBe('read');
    });

    it('keeps only Metadata when all runtime routes are disabled despite stale issue and project selections', () => {
        const configuration = disabledRuntimeConfiguration();
        configuration.projects.ids = 'PVT_kwDOExample';
        expect(buildWorkflowPatPermissionRequirements(configuration, organization)
            .map(item => `${item.scope}:${item.permission}:${item.level}`)).toEqual([
            'repository:Metadata:read',
        ]);
    });

    it.each([
        ['managed issues', 'issues', ['Metadata', 'Actions', 'Contents', 'Issues']],
        ['issue comments', 'issueComments', ['Metadata', 'Actions', 'Contents', 'Issues', 'Pull requests', 'Administration', 'Variables']],
        ['pull requests', 'pullRequests', ['Metadata', 'Actions', 'Contents', 'Pull requests']],
        ['PR comments', 'pullRequestComments', ['Metadata', 'Actions', 'Contents', 'Pull requests', 'Administration', 'Variables']],
        ['commit progress and Bugbot', 'commits', ['Metadata', 'Actions', 'Contents', 'Issues', 'Pull requests']],
        ['release dispatch', 'release', ['Metadata', 'Actions', 'Contents', 'Issues', 'Pull requests', 'Administration']],
        ['inactive issue closure', 'inactiveIssueClosure', ['Metadata', 'Actions', 'Contents', 'Issues']],
    ] as const)('projects only the writes consumed by %s', (_label, feature, expected) => {
        const configuration = disabledRuntimeConfiguration();
        configuration.issueWorkflows.enabled = ['help'];
        configuration.features[feature] = true;
        const requirements = buildWorkflowPatPermissionRequirements(configuration);
        expect(requirements.map(item => item.permission)).toEqual(expected);
        expect(requirements.find(item => item.permission === 'Actions')?.level)
            .toBe(['release', 'issueComments', 'pullRequestComments'].includes(feature) ? 'write' : 'read');
    });

    it('does not require Contents write for issue automation with managed branches disabled', () => {
        const configuration = disabledRuntimeConfiguration();
        configuration.features.issues = true;
        configuration.repository.issueManagedBranches = false;
        configuration.issueWorkflows.enabled = ['help'];
        expect(buildWorkflowPatPermissionRequirements(configuration).map(item => item.permission)).toEqual([
            'Metadata', 'Actions', 'Contents', 'Issues',
        ]);
    });

    it.each(['issueComments', 'pullRequestComments'] as const)(
        'retains Contents write for %s because authorized comments can commit autofix or user-request edits',
        feature => {
            const configuration = disabledRuntimeConfiguration();
            configuration.repository.issueManagedBranches = false;
            configuration.features[feature] = true;
            const requirements = buildWorkflowPatPermissionRequirements(configuration);
            expect(requirements).toEqual(expect.arrayContaining([
                expect.objectContaining({ permission: 'Contents', level: 'write' }),
            ]));
            expect(requirements.find(item => item.permission === 'Actions')?.level).toBe('write');
        },
    );

    it.each(['issueComments', 'pullRequestComments'] as const)(
        'requires organization Variables read for %s policy fallback with repository storage and approval off', feature => {
            const configuration = disabledRuntimeConfiguration();
            configuration.features[feature] = true;
            configuration.storage.variables.defaultScope = 'repository';
            const requirements = buildWorkflowPatPermissionRequirements(configuration, organization);
            expect(requirements).toEqual(expect.arrayContaining([
                expect.objectContaining({ scope: 'repository', permission: 'Variables', level: 'read' }),
                expect.objectContaining({ scope: 'organization', permission: 'Variables', level: 'read' }),
            ]));
        },
    );

    it('does not request Variables reads when no approval or comment route is installed', () => {
        const requirements = buildWorkflowPatPermissionRequirements(disabledRuntimeConfiguration(), organization);
        expect(requirements.some(item => item.permission === 'Variables')).toBe(false);
    });

    it('retains shared write grants when one of several consuming routes is disabled', () => {
        const configuration = disabledRuntimeConfiguration();
        configuration.features.issueComments = true;
        configuration.features.pullRequestComments = true;
        configuration.features.issueComments = false;
        expect(buildWorkflowPatPermissionRequirements(configuration).map(item => item.permission)).toEqual([
            'Metadata', 'Actions', 'Contents', 'Pull requests', 'Administration', 'Variables',
        ]);
    });

    it.each(['guarded', 'recommend'] as const)('adds %s assessment permissions without unrelated Actions, Contents, or Issues writes', mode => {
        const configuration = disabledRuntimeConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode };
        const requirements = buildWorkflowPatPermissionRequirements(configuration);
        expect(requirements.map(item => item.permission)).toEqual([
            'Metadata', 'Actions', 'Contents', 'Pull requests', 'Administration', 'Variables',
        ]);
        expect(requirements.filter(item => item.level === 'write').map(item => item.permission)).toEqual(['Pull requests']);
    });

    it('requires Actions write for either PR comment route even before guarded mode is enabled', () => {
        const configuration = disabledRuntimeConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'guarded' };
        configuration.features.pullRequestComments = true;
        const actions = () => buildWorkflowPatPermissionRequirements(configuration)
            .find(item => item.permission === 'Actions')?.level;
        expect(actions()).toBe('write');
        configuration.features.pullRequestComments = false;
        expect(actions()).toBe('read');
        configuration.features.issueComments = true;
        expect(actions()).toBe('write');
        configuration.features.issueComments = false;
        expect(actions()).toBe('read');
        configuration.features.pullRequestComments = true;
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'recommend' };
        expect(actions()).toBe('write');
        configuration.features.pullRequestComments = false;
        configuration.features.issueComments = true;
        expect(actions()).toBe('write');
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'off' };
        expect(actions()).toBe('write');
    });

    it('adds Administration read for release or hotfix automation', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode: 'off' };
        const requirement = buildWorkflowPatPermissionRequirements(configuration)
            .find(item => item.permission === 'Administration');
        expect(requirement).toMatchObject({ level: 'read', scope: 'repository' });
    });

    it('derives Administration read from enabled hotfix automation but not a disabled issue selection', () => {
        const hotfixConfiguration = createDefaultSetupConfiguration();
        hotfixConfiguration.features.release = false;
        hotfixConfiguration.features.hotfix = true;
        hotfixConfiguration.issueWorkflows.enabled = ['help'];
        hotfixConfiguration.pullRequestApproval = { ...hotfixConfiguration.pullRequestApproval, mode: 'off' };
        expect(buildWorkflowPatPermissionRequirements(hotfixConfiguration)
            .some(item => item.permission === 'Administration')).toBe(true);

        const issueConfiguration = createDefaultSetupConfiguration();
        issueConfiguration.features.release = false;
        issueConfiguration.features.hotfix = false;
        issueConfiguration.issueWorkflows.enabled = ['hotfix'];
        issueConfiguration.pullRequestApproval = { ...issueConfiguration.pullRequestApproval, mode: 'off' };
        issueConfiguration.features.issueComments = false;
        issueConfiguration.features.pullRequestComments = false;
        expect(buildWorkflowPatPermissionRequirements(issueConfiguration)
            .some(item => item.permission === 'Administration')).toBe(false);
    });

    it.each(['guarded', 'recommend'] as const)('requires workflow PAT Variables read without a workflow PAT Checks grant for %s assessment', mode => {
        const configuration = createDefaultSetupConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode };
        const permissions = buildWorkflowPatPermissionRequirements(configuration).map(item => `${item.permission}:${item.level}`);
        expect(permissions).toEqual(expect.arrayContaining(['Variables:read']));
        expect(permissions).not.toContain('Checks:read');
    });

    it.each(['guarded', 'recommend'] as const)('adds %s organization permissions only for selected organization capabilities', mode => {
        const configuration = createDefaultSetupConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode };
        configuration.projects.ids = '2';
        configuration.storage.variables.defaultScope = 'organization';
        const organizationPermissions = buildWorkflowPatPermissionRequirements(configuration, organization)
            .filter(item => item.scope === 'organization')
            .map(item => `${item.permission}:${item.level}`);
        expect(organizationPermissions).toEqual([
            'Members:read', 'Issue Types:write', 'Projects:write', 'Variables:read',
        ]);
    });

    it('omits Members read when every membership-consuming workflow is disabled', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.issues = false;
        configuration.features.pullRequests = false;
        configuration.features.commits = false;
        configuration.features.issueComments = false;
        configuration.features.pullRequestComments = false;
        configuration.repository.desiredAssigneesCount = 0;
        configuration.repository.desiredReviewersCount = 0;
        configuration.issueWorkflows.enabled = [];
        configuration.ai.membersOnly = false;

        expect(buildWorkflowPatPermissionRequirements(configuration, organization))
            .not.toEqual(expect.arrayContaining([
                expect.objectContaining({ scope: 'organization', permission: 'Members' }),
            ]));
    });

    it.each([
        ['automatic issue assignees', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.issues = true;
            configuration.repository.desiredAssigneesCount = 1;
        }],
        ['automatic PR assignees', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.pullRequests = true;
            configuration.repository.desiredAssigneesCount = 1;
        }],
        ['automatic PR reviewers', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.pullRequests = true;
            configuration.repository.desiredReviewersCount = 1;
        }],
        ['release issue authorization', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.issues = true;
            configuration.issueWorkflows.enabled = ['release'];
        }],
        ['members-only commit automation', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.commits = true;
            configuration.ai.membersOnly = true;
        }],
        ['members-only issue comment automation', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.issueComments = true;
            configuration.ai.membersOnly = true;
        }],
        ['members-only PR comment automation', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.features.pullRequestComments = true;
            configuration.ai.membersOnly = true;
        }],
        ['members-only standalone single actions', (configuration: ReturnType<typeof createDefaultSetupConfiguration>) => {
            configuration.ai.membersOnly = true;
        }],
    ] as const)('adds Members read for %s', (_label, enableCapability) => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.issues = false;
        configuration.features.pullRequests = false;
        configuration.features.commits = false;
        configuration.features.issueComments = false;
        configuration.features.pullRequestComments = false;
        configuration.repository.desiredAssigneesCount = 0;
        configuration.repository.desiredReviewersCount = 0;
        configuration.issueWorkflows.enabled = [];
        configuration.ai.membersOnly = false;
        enableCapability(configuration);

        expect(buildWorkflowPatPermissionRequirements(configuration, organization))
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ scope: 'organization', permission: 'Members', level: 'read' }),
            ]));
    });

    it.each([
        ['issue comments', 'issueComments'],
        ['pull request comments', 'pullRequestComments'],
    ] as const)('does not require Members read for %s without members-only authorization', (_label, feature) => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.issues = false;
        configuration.features.pullRequests = false;
        configuration.features.commits = false;
        configuration.features.issueComments = false;
        configuration.features.pullRequestComments = false;
        configuration.features[feature] = true;
        configuration.repository.desiredAssigneesCount = 0;
        configuration.repository.desiredReviewersCount = 0;
        configuration.issueWorkflows.enabled = [];
        configuration.ai.membersOnly = false;

        expect(buildWorkflowPatPermissionRequirements(configuration, organization))
            .not.toEqual(expect.arrayContaining([
                expect.objectContaining({ scope: 'organization', permission: 'Members' }),
            ]));
    });

    it.each(['guarded', 'recommend'] as const)('uses a per-variable scope override for %s assessment', mode => {
        const configuration = createDefaultSetupConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode };
        configuration.storage.variables.defaultScope = 'repository';
        configuration.storage.variables.overrides.PR_APPROVAL_POLICY = 'organization';
        expect(buildWorkflowPatPermissionRequirements(configuration, organization)).toEqual(expect.arrayContaining([
            expect.objectContaining({ scope: 'organization', permission: 'Variables', level: 'read' }),
        ]));
    });

    it.each(['issueComments', 'pullRequestComments'] as const)(
        'requires live policy and rules reads for %s even when setup approval is off', feature => {
            const configuration = disabledRuntimeConfiguration();
            configuration.features[feature] = true;
            configuration.storage.variables.defaultScope = 'repository';
            configuration.storage.variables.overrides.PR_APPROVAL_POLICY = 'organization';
            const requirements = buildWorkflowPatPermissionRequirements(configuration, organization);
            expect(requirements).toEqual(expect.arrayContaining([
                expect.objectContaining({ scope: 'repository', permission: 'Actions', level: 'write' }),
                expect.objectContaining({ scope: 'repository', permission: 'Administration', level: 'read' }),
                expect.objectContaining({ scope: 'repository', permission: 'Variables', level: 'read' }),
                expect.objectContaining({ scope: 'organization', permission: 'Variables', level: 'read' }),
            ]));
            expect(requirements.some(item => item.permission === 'Checks')).toBe(false);
        },
    );

    it.each(['guarded', 'recommend'] as const)('uses the preserved organization scope of an existing %s assessment variable', mode => {
        const configuration = createDefaultSetupConfiguration();
        configuration.pullRequestApproval = { ...configuration.pullRequestApproval, mode };
        configuration.storage.variables.defaultScope = 'repository';
        configuration.storage.variables.preserveExisting = true;
        const configuredRemote = {
            ...organization,
            organizationVariables: [{ name: 'PR_APPROVAL_POLICY', value: '{}' }],
        };

        expect(buildWorkflowPatPermissionRequirements(configuration, configuredRemote)).toEqual(expect.arrayContaining([
            expect.objectContaining({ scope: 'organization', permission: 'Variables', level: 'read' }),
        ]));
    });

    it('omits organization permissions when the repository owner is a user', () => {
        const configuration = createDefaultSetupConfiguration();
        const personal = { ...organization, ownerType: 'User' as const };
        expect(buildWorkflowPatPermissionRequirements(configuration, personal)
            .some(item => item.scope === 'organization')).toBe(false);
    });

    it('deduplicates permissions at the strongest level while preserving stable order', () => {
        const read: SetupTokenPermissionRequirement = {
            id: 'workflow.repository.variables', role: 'workflow', scope: 'repository', permission: 'Variables',
            level: 'read', applicability: 'conditional', condition: 'condition', reason: 'read', probe: 'variables',
        };
        const write: SetupTokenPermissionRequirement = {
            ...read, id: 'workflow.repository.variables-write', level: 'write', applicability: 'required', reason: 'write',
        };
        expect(normalizePermissionRequirements([read, write])).toEqual([write]);
    });

    it('promotes equal-level conditional requirements to required', () => {
        const conditional: SetupTokenPermissionRequirement = {
            id: 'setup.repository.contents', role: 'setup', scope: 'repository', permission: 'Contents',
            level: 'read', applicability: 'conditional', condition: 'later', reason: 'conditional', probe: 'contents',
        };
        const required = { ...conditional, id: 'setup.repository.contents-required', applicability: 'required' as const };

        expect(normalizePermissionRequirements([conditional, required])).toEqual([{
            ...conditional,
            applicability: 'required',
            condition: undefined,
        }]);
    });
});
