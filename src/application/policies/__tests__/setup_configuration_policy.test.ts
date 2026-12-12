import { ISSUE_WORKFLOW_KINDS, ISSUE_WORKFLOW_CATALOG } from '../../../domain/issue_workflow_profile';
import {
    buildSetupActionInputs,
    buildSetupCredentialRequirements,
    buildSetupPlan,
    canKeepExistingSetupResource,
    buildSetupRepositoryVariables,
    createDefaultSetupConfiguration,
    mergeSetupConfiguration,
    normalizeSetupConfigurationLocales,
    requiresSetupRepositoryInventory,
    requiresSetupOrganizationInventory,
    resolveSetupResourceTarget,
    shouldUpsertSetupResource,
    validateSetupManagedResourceInventory,
    validateSetupStorageAgainstRemote,
    validateSetupConfiguration,
} from '../setup_configuration_policy';
import type { SetupConfigurationOverrides } from '../setup_configuration_policy';
import { cloneSetupConfiguration } from '../setup_configuration_clone_policy';
import { buildAgentConfiguration } from '../agent_configuration_input_policy';
import { readBugbotVerificationMode, resolveBugbotShadowConfiguration } from '../bugbot_shadow_configuration_policy';

describe('setup configuration policy', () => {
    it('plans the producer and observer together with default approval off', () => {
        const configuration = createDefaultSetupConfiguration();
        expect(configuration.pullRequestApproval.mode).toBe('off');
        expect(buildSetupPlan(configuration).workflowFiles).toEqual(expect.arrayContaining([
            'copilot_bugbot_verification_producer.yml',
            'copilot_pull_request_approval.yml',
        ]));

        configuration.features = { ...configuration.features, pullRequests: false };
        const withoutPr = buildSetupPlan(configuration).workflowFiles;
        expect(withoutPr).not.toContain('copilot_bugbot_verification_producer.yml');
        expect(withoutPr).not.toContain('copilot_pull_request_approval.yml');
    });

    it('emits safe debug and dual-verification defaults with a concrete B tuple', () => {
        const configuration = createDefaultSetupConfiguration();
        const variables = Object.fromEntries(buildSetupRepositoryVariables(configuration).map(({ name, value }) => [name, value]));
        expect(variables).toMatchObject({ DEBUG: 'false', BUGBOT_VERIFICATION_MODE: 'disabled', BUGBOT_DRY_RUN: 'false',
            BUGBOT_VERIFIER_PROVIDER: 'codex', BUGBOT_VERIFIER_MODEL_PROVIDER: 'openai', BUGBOT_VERIFIER_MODEL: 'gpt-6-luna' });
        expect(variables).not.toHaveProperty('BUGBOT_VERIFIER_EFFORT');
        expect(buildSetupActionInputs(configuration)).toMatchObject({ debug: 'false', 'bugbot-verification-mode': 'disabled',
            'bugbot-verifier-provider': 'codex', 'bugbot-verifier-model-provider': 'openai', 'bugbot-verifier-model': 'gpt-6-luna' });
    });

    it('keeps distinct PR and Commit detectors while projecting one explicit default B tuple', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.agents.reviewer.model = 'gpt-6-astra';
        const variables = Object.fromEntries(buildSetupRepositoryVariables(configuration).map(({ name, value }) => [name, value]));
        const b = { provider: 'codex' as const, modelProvider: variables.BUGBOT_VERIFIER_MODEL_PROVIDER, model: variables.BUGBOT_VERIFIER_MODEL };
        const prDetector = buildAgentConfiguration(configuration.agents.reviewer, {});
        const commitDetector = buildAgentConfiguration(configuration.agents.findings, {});
        expect(resolveBugbotShadowConfiguration(prDetector, b).model).toBe('gpt-6-luna');
        expect(resolveBugbotShadowConfiguration(commitDetector, b).model).toBe('gpt-6-luna');
        expect(prDetector.model).toBe('gpt-6-astra');
        expect(commitDetector.model).toBe('gpt-6-luna');
    });

    it('adds an explicitly selected same-backend B model to the emitted allowlist', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), { ai: { bugbotVerifierModel: 'gpt-6-astra' } });
        const variables = Object.fromEntries(buildSetupRepositoryVariables(configuration).map(({ name, value }) => [name, value]));
        expect(validateSetupConfiguration(configuration)).toEqual([]);
        expect(variables.BUGBOT_VERIFIER_MODEL).toBe('gpt-6-astra');
        expect(variables.AGENT_ALLOWED_MODELS.split(',')).toEqual(expect.arrayContaining(['openai/gpt-6-luna', 'openai/gpt-6-astra']));
    });

    it('normalizes a case-only verifier backend override before resolving inherited model', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), { ai: { bugbotVerifierModelProvider: 'OPENAI' } });
        expect(validateSetupConfiguration(configuration)).toEqual([]);
        expect(buildSetupRepositoryVariables(configuration)).toEqual(expect.arrayContaining([
            { name: 'BUGBOT_VERIFIER_MODEL_PROVIDER', value: 'openai' },
            { name: 'BUGBOT_VERIFIER_MODEL', value: 'gpt-6-luna' },
        ]));
    });

    it('plans a cross-backend B with matching allowlists and provider credential alternatives', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), { ai: {
            bugbotVerificationMode: 'shadow', bugbotVerifierProvider: 'opencode',
            bugbotVerifierModelProvider: 'anthropic', bugbotVerifierModel: 'claude-3-7-sonnet',
        } });
        const variables = Object.fromEntries(buildSetupRepositoryVariables(configuration).map(({ name, value }) => [name, value]));
        expect(validateSetupConfiguration(configuration)).toEqual([]);
        expect(variables).toMatchObject({ BUGBOT_VERIFIER_PROVIDER: 'opencode', BUGBOT_VERIFIER_MODEL_PROVIDER: 'anthropic',
            BUGBOT_VERIFIER_MODEL: 'claude-3-7-sonnet', BUGBOT_VERIFICATION_MODE: 'shadow' });
        expect(variables.AGENT_ALLOWED_MODEL_PROVIDERS.split(',')).toContain('anthropic');
        expect(variables.AGENT_ALLOWED_MODELS.split(',')).toContain('anthropic/claude-3-7-sonnet');
        expect(buildSetupCredentialRequirements(configuration).map(item => item.name)).toEqual(expect.arrayContaining(['OPENCODE_API_KEY', 'ANTHROPIC_API_KEY']));
    });

    it.each([
        { bugbotVerifierProvider: 'unknown', bugbotVerifierModel: 'valid-model' },
        { bugbotVerifierModelProvider: 'anthropic', bugbotVerifierModel: 'valid-model' },
        { bugbotVerifierModel: 'bad model' },
        { bugbotVerifierEffort: 'ultra' },
        { bugbotVerifierProvider: 'cursor', bugbotVerifierModelProvider: 'cursor', bugbotVerifierModel: 'cursor-model', bugbotVerifierEffort: 'high' },
    ])('rejects invalid verifier selection before a setup plan can be applied: %j', ai => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), { ai });
        expect(validateSetupConfiguration(configuration).length).toBeGreaterThan(0);
        expect(() => buildSetupPlan(configuration)).toThrow();
    });

    it('rejects variable-only enforced mode and bypasses through raw action inputs', () => {
        expect(() => readBugbotVerificationMode(() => 'enforced')).toThrow('requires a qualified verification profile');
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), { actionInputs: { 'bugbot-verification-mode': 'enforced' } });
        expect(validateSetupConfiguration(configuration)).toContain('bugbot-verification-mode must be configured through setup fields, not actionInputs.');
    });
    it('clones legacy configurations without runner settings and restores independent safe defaults when merged', () => {
        const legacy = createDefaultSetupConfiguration(); delete legacy.runners;
        const cloned = cloneSetupConfiguration(legacy);
        expect(cloned.runners).toBeUndefined(); expect(cloned).toEqual(legacy);
        const merged = mergeSetupConfiguration(cloned);
        expect(merged.runners).toEqual({ mode: 'retain', profileId: '', group: '', labels: [], validation: 'hosted' });
        expect(legacy.runners).toBeUndefined();
        expect(mergeSetupConfiguration(cloned).runners?.labels).not.toBe(merged.runners?.labels);
    });
    it('builds a complete safe default plan', () => {
        const configuration = createDefaultSetupConfiguration();
        const plan = buildSetupPlan(configuration);

        expect(plan.workflowFiles).toHaveLength(15);
        expect(plan.issueTemplateFiles).toHaveLength(8);
        expect(plan.selectedFiles).toHaveLength(30);
        expect(plan.selectedFiles).toContain('AGENTS.md (managed pointer only)');
        expect(plan.variables).toEqual(expect.arrayContaining([
            { name: 'AGENT_PROVIDER', value: 'codex' },
            { name: 'AGENT_MODEL', value: 'gpt-6-luna' },
            { name: 'AGENT_ALLOWED_MODELS', value: 'openai/gpt-6-luna' },
            { name: 'MAIN_BRANCH', value: 'master' },
            { name: 'AI_IGNORE_FILES', value: 'build/*' },
            { name: 'BUGBOT_FAIL_ON_UNRESOLVED', value: 'false' },
            { name: 'MERGE_QUEUE_CHECK_ATTESTATIONS', value: '[]' },
        ]));
        expect(plan.mergeQueueReadiness).toEqual([]);
        expect(plan.variables.some(variable => variable.name === 'AGENT_PROVISIONING')).toBe(false);
        expect(buildSetupActionInputs(configuration)['bugbot-fail-on-unresolved']).toBe('false');
        expect(buildSetupActionInputs(configuration)['merge-queue-check-attestations']).toBe('[]');
        expect(plan.requiredSecrets).toEqual(['PAT']);
        expect(plan.warnings.length).toBeGreaterThan(0);
    });

    it('preserves live merge queue checks in the setup presentation plan', () => {
        const plan = buildSetupPlan(createDefaultSetupConfiguration(), [
            { id: 'github.merge-queue.production', status: 'pass', summary: 'Ready.', evidence: {}, blockedBy: [] },
        ]);
        expect(plan.mergeQueueReadiness).toEqual([
            { id: 'github.merge-queue.production', status: 'pass', summary: 'Ready.', evidence: {}, blockedBy: [] },
        ]);
    });

    it('canonicalizes valid BCP-47 casing while preserving empty override inheritance', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            repository: { repositoryLocale: 'pt-br', issueLocale: '', pullRequestLocale: 'zh-hant-tw' },
        });
        const normalized = normalizeSetupConfigurationLocales(configuration);

        expect(normalized.repository).toMatchObject({
            repositoryLocale: 'pt-BR', issueLocale: '', pullRequestLocale: 'zh-Hant-TW',
        });
        expect(buildSetupRepositoryVariables(configuration)).toEqual(expect.arrayContaining([
            { name: 'REPOSITORY_LOCALE', value: 'pt-BR' },
            { name: 'PULL_REQUESTS_LOCALE', value: 'zh-Hant-TW' },
        ]));
        expect(buildSetupRepositoryVariables(configuration).some(variable => variable.name === 'ISSUES_LOCALE')).toBe(false);
        expect(buildSetupActionInputs(configuration)).toMatchObject({
            'repository-locale': 'pt-BR', 'issues-locale': '', 'pull-requests-locale': 'zh-Hant-TW',
        });
    });

    it('derives operational warnings only from the current setup configuration', () => {
        const plan = buildSetupPlan(createDefaultSetupConfiguration());
        expect(plan.warnings).toContain('Release and hotfix workflows require the workflow PAT Secret and a writable token.');
    });

    it('removes optional files while retaining core setup resources', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            features: {
                release: false,
                hotfix: false,
                agentProvisioning: false,
                issueTemplates: false,
                pullRequestTemplate: false,
            },
        });
        const plan = buildSetupPlan(configuration);

        expect(plan.workflowFiles).toEqual(expect.arrayContaining([
            'copilot_issue.yml',
            'copilot_pull_request.yml',
            'copilot_bugbot_verification_producer.yml',
            'copilot_pull_request_review_state.yml',
            'copilot_pull_request_merge_queue.yml',
            'copilot_commit.yml',
            'copilot_branch_sync.yml',
        ]));
        expect(plan.workflowFiles).not.toContain('release_workflow.yml');
        expect(plan.selectedFiles).toHaveLength(17);
    });

    it('keeps inactivity closure opt-in and wires its threshold when enabled', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            features: { inactiveIssueClosure: true },
            repository: { inactivityThresholdHours: 72 },
        });
        const plan = buildSetupPlan(configuration);

        expect(plan.workflowFiles).toContain('copilot_close_inactive_issues.yml');
        expect(buildSetupRepositoryVariables(configuration)).toEqual(expect.arrayContaining([
            { name: 'INACTIVITY_THRESHOLD_HOURS', value: '72' },
        ]));
        expect(buildSetupActionInputs(configuration)['inactivity-threshold-hours']).toBe('72');
        expect(plan.warnings).toEqual(expect.arrayContaining([
            expect.stringContaining('Inactive issue closure is enabled'),
        ]));
    });

    it('supports independent agent runtime and model settings for every task', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: {
                planner: { provider: 'cursor', modelProvider: 'openai', model: 'gpt-5.6-luna' },
                reviewer: { provider: 'opencode', modelProvider: 'anthropic', model: 'claude-3-7-sonnet', effort: 'high' },
            },
        });
        const variables = buildSetupRepositoryVariables(configuration);

        expect(variables).toEqual(expect.arrayContaining([
            { name: 'PLANNER_PROVIDER', value: 'cursor' },
            { name: 'REVIEWER_PROVIDER', value: 'opencode' },
            { name: 'REVIEWER_MODEL_PROVIDER', value: 'anthropic' },
            { name: 'AGENT_ALLOWED_MODEL_PROVIDERS', value: 'openai,anthropic' },
        ]));
        expect(buildSetupActionInputs(configuration)).toMatchObject({
            'planner-provider': 'cursor',
            'reviewer-model': 'claude-3-7-sonnet',
            'ai-pull-request-description-mode': 'replace',
        });
        expect(buildSetupPlan(configuration).warnings).toEqual(expect.arrayContaining([
            expect.stringContaining('Cursor is an experimental runtime'),
        ]));
    });

    it('retains a configured previous model when it is explicitly allowlisted', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: { findings: { model: 'gpt-5.6-luna' } },
        });
        const variables = buildSetupRepositoryVariables(configuration);

        expect(variables).toEqual(expect.arrayContaining([
            { name: 'AGENT_MODEL', value: 'gpt-5.6-luna' },
            { name: 'AGENT_ALLOWED_MODELS', value: 'openai/gpt-6-luna,openai/gpt-5.6-luna' },
        ]));
    });

    it('derives runtime credentials without asking Cursor for an unused model-provider key', () => {
        const opencode = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: Object.fromEntries(['planner', 'findings', 'reviewer', 'fixer', 'tester'].map(task => [task, {
                provider: 'opencode', modelProvider: 'openai', model: 'gpt-5.6-luna',
        }])) as SetupConfigurationOverrides['agents'],
        });
        expect(buildSetupCredentialRequirements(opencode).map(requirement => requirement.name)).toEqual([
            'PAT', 'OPENCODE_API_KEY', 'OPENAI_API_KEY',
        ]);

        const cursor = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: Object.fromEntries(['planner', 'findings', 'reviewer', 'fixer', 'tester'].map(task => [task, {
                provider: 'cursor', modelProvider: 'cursor', model: 'composer-1',
        }])) as SetupConfigurationOverrides['agents'],
        });
        expect(buildSetupCredentialRequirements(cursor).map(requirement => requirement.name)).toEqual(['PAT', 'CURSOR_API_KEY']);
    });

    it.each([
        { modelProvider: 'local', expected: ['PAT'] },
        { modelProvider: '', expected: ['PAT', 'OPENCODE_API_KEY'] },
    ])('does not invent a model-provider credential for a local or empty provider ($modelProvider)', ({ modelProvider, expected }) => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: Object.fromEntries(['planner', 'findings', 'reviewer', 'fixer', 'tester'].map(task => [task, {
                provider: 'opencode', modelProvider, model: 'local-model',
            }])) as SetupConfigurationOverrides['agents'],
        });

        expect(buildSetupCredentialRequirements(configuration).map(requirement => requirement.name)).toEqual(expected);
    });

    it('does not request credentials for agent roles whose workflows are disabled', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            features: {
                issues: false,
                pullRequests: false,
                commits: false,
                issueComments: false,
                pullRequestComments: false,
                release: false,
                hotfix: false,
            },
        });

        expect(buildSetupCredentialRequirements(configuration).map(requirement => requirement.name)).toEqual(['PAT']);
    });

    it('models the Codex API key as optional when runner authentication is available', () => {
        const requirements = buildSetupCredentialRequirements(createDefaultSetupConfiguration());
        const apiKey = requirements.find(requirement => requirement.name === 'CODEX_API_KEY');

        expect(requirements.map(requirement => requirement.name)).toEqual(['PAT', 'CODEX_API_KEY']);
        expect(apiKey?.alternativeGroups).toEqual(expect.arrayContaining(['agent:codex:openai']));
        expect(apiKey?.runnerAuthenticationGroups).toEqual(expect.arrayContaining(['agent:codex:openai']));
    });

    it('does not let Codex runner authentication satisfy an OpenCode credential group', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: {
                reviewer: { provider: 'opencode', modelProvider: 'openai', model: 'gpt-5.6-luna' },
            },
        });
        const plan = buildSetupPlan(configuration);
        const openAi = plan.credentialRequirements.find(requirement => requirement.name === 'OPENAI_API_KEY');

        expect(openAi?.alternativeGroups).toEqual(['agent:opencode:openai']);
        expect(openAi?.runnerAuthenticationGroups).toBeUndefined();
        expect(plan.requiredSecrets).toEqual(expect.arrayContaining(['OPENCODE_API_KEY', 'OPENAI_API_KEY']));
        expect(plan.requiredSecrets).not.toContain('CODEX_API_KEY');
    });

    it('marks custom provider credentials as intentionally unverifiable', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            agents: {
                findings: { provider: 'opencode', modelProvider: 'my-company', model: 'internal-model' },
            },
        });

        expect(buildSetupCredentialRequirements(configuration).find(requirement => requirement.name === 'MY_COMPANY_API_KEY')).toMatchObject({
            validation: 'unverifiable',
        });
    });

    it('rejects invalid operational and agent values', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.repository.desiredReviewersCount = 16;
        configuration.repository.inactivityThresholdHours = 0;
        configuration.repository.mainBranch = 'main branch';
        configuration.ai.bugbotCommentLimit = 0;
        configuration.agents.planner.model = 'unsafe model';

        expect(validateSetupConfiguration(configuration)).toEqual(expect.arrayContaining([
            'Desired reviewers must be between 0 and 15.',
            'The main branch must be non-empty and contain no whitespace.',
            'Bugbot comment limit must be between 1 and 100.',
            'Inactivity threshold must be between 1 and 8760 hours.',
            'Model provider and model for planner cannot contain whitespace.',
        ]));
    });

    it('validates and persists the PR description policy', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            ai: { pullRequestDescriptionMode: 'append' },
        });

        expect(validateSetupConfiguration(configuration)).toEqual([]);
        expect(buildSetupRepositoryVariables(configuration)).toEqual(expect.arrayContaining([
            { name: 'AI_PULL_REQUEST_DESCRIPTION_MODE', value: 'append' },
        ]));
        expect(buildSetupActionInputs(configuration)['ai-pull-request-description-mode']).toBe('append');
    });

    it('requires Action-managed branches for the SDD gate and release or hotfix workflows', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.repository.issueManagedBranches = false;
        configuration.repository.preBranchSdd = true;
        expect(validateSetupConfiguration(configuration)).toEqual(expect.arrayContaining([
            'pre-branch-sdd requires issue-managed-branches.',
            'release and hotfix issue workflows require issue-managed-branches.',
        ]));
    });

    it('persists the two bounded issue branch settings without a launcher input', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.repository.preBranchSdd = true;
        expect(validateSetupConfiguration(configuration)).toEqual([]);
        expect(buildSetupActionInputs(configuration)).toMatchObject({
            'issue-managed-branches': 'true',
            'pre-branch-sdd': 'true',
        });
        expect(buildSetupActionInputs(configuration)).not.toHaveProperty('branch-management-always');
        expect(buildSetupActionInputs(configuration)).not.toHaveProperty('branch-management-launcher-label');
    });

    it('keeps independent repository/organization storage policies and mixed overrides', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            storage: {
                secrets: { defaultScope: 'organization', organizationVisibility: 'private' },
                variables: { overrides: { AGENT_PROVIDER: 'repository' } },
            },
        });
        const remote = {
            ownerType: 'Organization' as const,
            repositoryId: 42,
            repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'available' as const,
            organizationSecrets: ['PAT'],
            repositoryVariables: [], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [{ name: 'AGENT_PROVIDER', value: 'codex' }],
            organizationAccess: 'available' as const,
            organizationSecretsAccess: 'available' as const,
            organizationVariablesAccess: 'available' as const,
        };

        expect(resolveSetupResourceTarget(configuration, 'secret', 'PAT', remote)).toEqual({
            scope: 'organization', organizationVisibility: 'private', repositoryId: 42,
        });
        expect(resolveSetupResourceTarget(configuration, 'variable', 'AGENT_PROVIDER', remote).scope).toBe('repository');
        expect(shouldUpsertSetupResource(configuration, 'secret', 'PAT', remote)).toBe(true);
        expect(shouldUpsertSetupResource(configuration, 'variable', 'AGENT_PROVIDER', remote)).toBe(true);
        expect(validateSetupStorageAgainstRemote(configuration, remote)).toEqual([]);
    });

    it('preserves an inherited organization resource unless an override is explicit', () => {
        const configuration = createDefaultSetupConfiguration();
        const remote = {
            ownerType: 'Organization' as const,
            repositoryId: 42,
            repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'available' as const,
            organizationSecrets: [],
            repositoryVariables: [], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [{ name: 'AGENT_PROVIDER', value: 'codex' }],
            organizationAccess: 'available' as const,
            organizationSecretsAccess: 'available' as const,
            organizationVariablesAccess: 'available' as const,
        };

        expect(shouldUpsertSetupResource(configuration, 'variable', 'AGENT_PROVIDER', remote)).toBe(false);
        const override = mergeSetupConfiguration(configuration, { storage: { variables: { overrides: { AGENT_PROVIDER: 'repository' } } } });
        expect(shouldUpsertSetupResource(override, 'variable', 'AGENT_PROVIDER', remote)).toBe(true);
    });

    it('keeps an existing credential only when preservation retains its effective scope', () => {
        const base = {
            defaultScope: 'repository' as const,
            organizationVisibility: 'selected' as const,
            preserveExisting: true,
            overrides: {},
        };

        expect(canKeepExistingSetupResource('secret', undefined, 'OPENAI_API_KEY', 'organization')).toBe(true);
        expect(canKeepExistingSetupResource('secret', base, 'OPENAI_API_KEY', 'organization')).toBe(true);
        expect(canKeepExistingSetupResource('secret', { ...base, preserveExisting: false }, 'OPENAI_API_KEY', 'organization')).toBe(false);
        expect(canKeepExistingSetupResource('secret', {
            ...base,
            overrides: { OPENAI_API_KEY: 'repository' },
        }, 'OPENAI_API_KEY', 'organization')).toBe(false);
        expect(canKeepExistingSetupResource('secret', {
            ...base,
            overrides: { OPENAI_API_KEY: 'organization' },
        }, 'OPENAI_API_KEY', 'organization')).toBe(true);
        expect(canKeepExistingSetupResource('secret', base, 'OPENAI_API_KEY', undefined)).toBe(false);
    });

    it('preserves a Variable named PAT while requiring a replacement for the bot Secret', () => {
        const policy = { defaultScope: 'repository' as const, organizationVisibility: 'selected' as const,
            preserveExisting: true, overrides: {} };
        expect(canKeepExistingSetupResource('variable', policy, 'PAT', 'organization')).toBe(true);
        expect(canKeepExistingSetupResource('secret', policy, 'PAT', 'organization')).toBe(false);
        expect(canKeepExistingSetupResource('variable', { ...policy, preserveExisting: false }, 'PAT', 'organization')).toBe(false);
        expect(canKeepExistingSetupResource('variable', { ...policy, overrides: { PAT: 'repository' } }, 'PAT', 'organization')).toBe(false);
    });

    it('keeps replacement credentials on the effective repository scope unless scope is explicitly overridden', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            storage: { secrets: { defaultScope: 'organization' } },
        });
        const remote = {
            ownerType: 'Organization' as const,
            repositoryId: 42,
            repositoryVisibility: 'private' as const,
            repositorySecrets: ['OPENAI_API_KEY'], repositorySecretsAccess: 'available' as const,
            organizationSecrets: [], repositoryVariables: [], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [],
            organizationAccess: 'available' as const, organizationSecretsAccess: 'available' as const,
            organizationVariablesAccess: 'available' as const,
        };

        expect(resolveSetupResourceTarget(configuration, 'secret', 'OPENAI_API_KEY', remote).scope).toBe('repository');
        const explicit = mergeSetupConfiguration(configuration, { storage: { secrets: { overrides: { OPENAI_API_KEY: 'organization' } } } });
        expect(resolveSetupResourceTarget(explicit, 'secret', 'OPENAI_API_KEY', remote).scope).toBe('organization');
    });

    it('rejects organization storage for personal repositories or unavailable organization permissions', () => {
        const configuration = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            storage: { variables: { defaultScope: 'organization' } },
        });
        const personalRemote = {
            ownerType: 'User' as const,
            repositoryId: 42,
            repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'available' as const,
            organizationSecrets: [], repositoryVariables: [], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [],
            organizationAccess: 'not_applicable' as const,
            organizationSecretsAccess: 'not_applicable' as const,
            organizationVariablesAccess: 'not_applicable' as const,
        };
        expect(validateSetupStorageAgainstRemote(configuration, personalRemote)).toEqual([
            'Organization-level variable storage is only available for organization-owned repositories.',
        ]);

        const unavailableRemote = { ...personalRemote, ownerType: 'Organization' as const, organizationVariablesAccess: 'unavailable' as const };
        expect(validateSetupStorageAgainstRemote(configuration, unavailableRemote)).toEqual([
            'The setup PAT cannot inspect organization variables for this repository. Organization variable permissions are required.',
        ]);
    });

    it('rejects unavailable managed repository inventory after the final permission audit', () => {
        const configuration = createDefaultSetupConfiguration();
        const remote = {
            ownerType: 'User' as const, repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'unknown' as const,
            organizationSecrets: [], repositoryVariables: [], repositoryVariablesAccess: 'unavailable' as const,
            organizationVariables: [], organizationAccess: 'not_applicable' as const,
            organizationSecretsAccess: 'not_applicable' as const, organizationVariablesAccess: 'not_applicable' as const,
        };

        const resources = { secrets: ['PAT'], variables: ['AGENT_PROVIDER'] };
        expect(validateSetupManagedResourceInventory(configuration, remote, resources)).toEqual([
            expect.stringContaining('Repository Secret inventory is unknown'),
            expect.stringContaining('Repository Variable inventory is unavailable'),
        ]);
        configuration.manageRepositorySecrets = false;
        configuration.manageRepositoryVariables = false;
        expect(validateSetupManagedResourceInventory(configuration, remote, resources)).toEqual([]);
    });

    it('requires repository inventory for every selected name to rule out organization shadowing', () => {
        expect(requiresSetupRepositoryInventory([])).toBe(false);
        expect(requiresSetupRepositoryInventory(['PAT'])).toBe(true);
        expect(requiresSetupRepositoryInventory(['PAT', 'OPENAI_API_KEY'])).toBe(true);
    });

    it('requires organization inventory only for selected scopes or preservation discovery', () => {
        const configuration = createDefaultSetupConfiguration();
        const policy = configuration.storage.secrets;

        policy.defaultScope = 'repository';
        policy.preserveExisting = false;
        expect(requiresSetupOrganizationInventory(policy, ['OPENAI_API_KEY'])).toBe(false);

        policy.preserveExisting = true;
        expect(requiresSetupOrganizationInventory(policy, ['OPENAI_API_KEY'])).toBe(true);
        expect(requiresSetupOrganizationInventory(policy, ['OPENAI_API_KEY'], ['OPENAI_API_KEY'])).toBe(false);

        policy.defaultScope = 'organization';
        expect(requiresSetupOrganizationInventory(policy, ['OPENAI_API_KEY'], ['OPENAI_API_KEY'])).toBe(false);

        policy.overrides.OPENAI_API_KEY = 'repository';
        expect(requiresSetupOrganizationInventory(policy, ['OPENAI_API_KEY'])).toBe(false);

        policy.overrides.CODEX_API_KEY = 'organization';
        expect(requiresSetupOrganizationInventory(policy, ['OPENAI_API_KEY', 'CODEX_API_KEY'])).toBe(true);
    });

    it('blocks unavailable repository inventory even when every selected resource is organization-only', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.storage.secrets.defaultScope = 'organization';
        configuration.storage.secrets.preserveExisting = false;
        configuration.storage.variables.overrides.AGENT_PROVIDER = 'organization';
        configuration.storage.variables.preserveExisting = true;
        const remote = {
            ownerType: 'Organization' as const, repositoryId: 42, repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'unavailable' as const,
            organizationSecrets: [], repositoryVariables: [], repositoryVariablesAccess: 'unknown' as const,
            organizationVariables: [], organizationAccess: 'available' as const,
            organizationSecretsAccess: 'available' as const, organizationVariablesAccess: 'available' as const,
        };

        expect(validateSetupManagedResourceInventory(configuration, remote, {
            secrets: ['PAT'],
            variables: ['AGENT_PROVIDER'],
        })).toEqual([
            expect.stringContaining('Repository Secret inventory is unavailable'),
            expect.stringContaining('Repository Variable inventory is unknown'),
        ]);
    });

    it('blocks known repository values that shadow selected organization targets', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.storage.secrets.defaultScope = 'organization';
        configuration.storage.secrets.preserveExisting = false;
        configuration.storage.variables.defaultScope = 'organization';
        configuration.storage.variables.preserveExisting = false;
        const remote = {
            ownerType: 'Organization' as const, repositoryId: 42, repositoryVisibility: 'private' as const,
            repositorySecrets: ['PAT'], repositorySecretsAccess: 'available' as const,
            organizationSecrets: [], repositoryVariables: [{ name: 'AGENT_MODEL', value: 'old' }], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [], organizationAccess: 'available' as const,
            organizationSecretsAccess: 'available' as const, organizationVariablesAccess: 'available' as const,
        };

        expect(validateSetupManagedResourceInventory(configuration, remote, {
            secrets: ['PAT'], variables: ['AGENT_MODEL'],
        })).toEqual([
            expect.stringContaining('Repository Secret PAT shadows'),
            expect.stringContaining('Repository Variable AGENT_MODEL shadows'),
        ]);
    });

    it('rejects unavailable organization inventory needed to preserve repository-default resources', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.storage.secrets.defaultScope = 'repository';
        configuration.storage.secrets.preserveExisting = true;
        configuration.storage.variables.defaultScope = 'repository';
        configuration.storage.variables.preserveExisting = true;
        const remote = {
            ownerType: 'Organization' as const, repositoryId: 42, repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'available' as const,
            organizationSecrets: [], repositoryVariables: [{ name: 'EXISTING_REPOSITORY_VARIABLE', value: 'kept' }], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [], organizationAccess: 'unavailable' as const,
            organizationSecretsAccess: 'unavailable' as const, organizationVariablesAccess: 'unknown' as const,
        };

        expect(validateSetupManagedResourceInventory(configuration, remote, {
            secrets: ['OPENAI_API_KEY'],
            variables: ['AGENT_PROVIDER'],
        })).toEqual([
            expect.stringContaining('Organization Secret inventory is unavailable'),
            expect.stringContaining('Organization Variable inventory is unknown'),
        ]);
    });

    it('validates storage policy values and selected access requirements', () => {
        const invalid = createDefaultSetupConfiguration() as any;
        invalid.storage.secrets.defaultScope = 'tenant';
        invalid.storage.variables.organizationVisibility = 'team';
        invalid.storage.variables.preserveExisting = 'yes';
        invalid.storage.variables.overrides = { 'bad-name': 'tenant' };

        expect(validateSetupConfiguration(invalid)).toEqual(expect.arrayContaining([
            'secrets default scope must be repository or organization.',
            'variables organization visibility must be all, private, or selected.',
            'variables preserveExisting must be a boolean.',
            'variables override name bad-name must be an uppercase GitHub Actions name.',
            'variables override bad-name must use repository or organization.',
        ]));

        const selected = mergeSetupConfiguration(createDefaultSetupConfiguration(), {
            storage: { variables: { defaultScope: 'organization', organizationVisibility: 'selected' } },
        });
        const remote = {
            ownerType: 'Organization' as const, repositoryVisibility: 'private' as const,
            repositorySecrets: [], repositorySecretsAccess: 'available' as const,
            organizationSecrets: [], repositoryVariables: [], repositoryVariablesAccess: 'available' as const,
            organizationVariables: [],
            organizationAccess: 'available' as const, organizationSecretsAccess: 'available' as const,
            organizationVariablesAccess: 'available' as const,
        };
        expect(validateSetupStorageAgainstRemote(selected, remote)).toEqual([
            'The repository ID is required for selected organization variable access.',
        ]);
    });

    it('rejects opaque Project IDs and invalid Status option names before Apply', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.projects.ids = 'PVT_example';
        expect(validateSetupConfiguration(configuration)).toContain(
            'Project IDs must be a comma-separated list of 1–10 distinct positive Project URL numbers; PVT_ node IDs are not accepted.',
        );
        configuration.projects.ids = '2';
        configuration.projects.issueCreatedColumn = 'Invalid\nStatus';
        expect(validateSetupConfiguration(configuration)).toContain(
            'Project issueCreatedColumn must name one existing single-line Status option (1–100 characters).',
        );
    });

    it('adds warnings for organization storage, projects, and Cursor readiness', () => {
        const configuration = createDefaultSetupConfiguration();
        configuration.features.release = false;
        configuration.features.hotfix = false;
        configuration.projects.ids = 'PVT_example';
        configuration.storage.variables.defaultScope = 'organization';
        configuration.agents.findings.provider = 'cursor';

        expect(buildSetupPlan(configuration).warnings).toEqual(expect.arrayContaining([
            expect.stringContaining('Selected Project numbers'),
            expect.stringContaining('Action installs the official CLI when the default executable is absent'),
            expect.stringContaining('Organization-level'),
        ]));
    });
});

describe('explicit consumer form mappings',()=>{
  const mapping={bugfix:{'copilot Version':'VaultStadio Version'}};
  it('retains mappings through setup merging and runtime variable rendering',()=>{const value=mergeSetupConfiguration(createDefaultSetupConfiguration(),{issueWorkflows:{enabled:['bugfix'],fieldMappings:mapping}});expect(validateSetupConfiguration(value)).toEqual([]);expect(JSON.parse(buildSetupActionInputs(value)['issue-workflow-profile'])).toMatchObject({schemaVersion:2,fieldMappings:mapping});});
  it('copies nested mappings when cloning a reviewed configuration',()=>{const value=createDefaultSetupConfiguration();value.issueWorkflows.fieldMappings=mapping;const clone=cloneSetupConfiguration(value);expect(clone.issueWorkflows.fieldMappings).toEqual(mapping);expect(clone.issueWorkflows.fieldMappings?.bugfix).not.toBe(mapping.bugfix);});
  it('isolates merged mapping values from caller mutations',()=>{const value=mergeSetupConfiguration(createDefaultSetupConfiguration(),{issueWorkflows:{enabled:['bugfix'],fieldMappings:mapping}});expect(value.issueWorkflows.fieldMappings?.bugfix).not.toBe(mapping.bugfix);});
  it('rejects a mapping for a disabled kind without enabling it',()=>{const value=createDefaultSetupConfiguration();value.issueWorkflows={enabled:['help'],fieldMappings:mapping};expect(validateSetupConfiguration(value).join(' ')).toContain('enabled');});
  it('rejects a profile whose combined mapped labels exceed the existing byte budget',()=>{const value=createDefaultSetupConfiguration();value.issueWorkflows.fieldMappings={bugfix:{'copilot Version':'x'.repeat(129)}};expect(validateSetupConfiguration(value).join(' ')).toContain('128');});
  it('keeps an unmapped setup on the compatible version-one runtime profile',()=>expect(JSON.parse(buildSetupActionInputs(createDefaultSetupConfiguration())['issue-workflow-profile']).schemaVersion).toBe(1));
});

it('retains and isolates existing mappings when merging unrelated overrides',()=>{const config=createDefaultSetupConfiguration();config.issueWorkflows.fieldMappings={bugfix:{'copilot Version':'VaultStadio Version'}};const merged=mergeSetupConfiguration(config,{repository:{repositoryLocale:'es-ES'}});expect(merged.issueWorkflows.fieldMappings).toEqual(config.issueWorkflows.fieldMappings);expect(merged.issueWorkflows.fieldMappings).not.toBe(config.issueWorkflows.fieldMappings);});
it('blocks a complete profile that exceeds 4096 bytes despite valid individual targets',()=>{const config=createDefaultSetupConfiguration();config.issueWorkflows.fieldMappings=Object.fromEntries(ISSUE_WORKFLOW_KINDS.map(kind=>[kind,Object.fromEntries(ISSUE_WORKFLOW_CATALOG[kind].requiredHeadings.map((heading,index)=>[heading,'\\'.repeat(127)+index]))]));expect(validateSetupConfiguration(config)).toContain('Issue workflow profile must not exceed 4096 bytes.');});
