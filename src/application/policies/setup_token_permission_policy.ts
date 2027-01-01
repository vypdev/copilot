import type { SetupConfiguration, SetupRemoteConfiguration } from '../../domain/setup';
import { buildSetupRepositoryVariables } from './setup_configuration_plan';
import { buildSetupCredentialRequirements } from './setup_credential_requirement_policy';
import { planSetupOrganizationVariableReuse, buildSetupOrganizationReuseVariables } from './setup_organization_variable_reuse_policy';
import { setupNeedsInitialVersion, effectiveIssueWorkflowProfile } from './setup_issue_workflow_policy';
import {
    getSetupResourceStoragePolicy,
    requiresSetupOrganizationInventory,
    resolveSetupResourceTarget,
} from './setup_configuration_storage_policy';
import type {
    SetupTokenPermissionApplicability,
    SetupTokenPermissionLevel,
    SetupTokenPermissionProbe,
    SetupTokenPermissionRequirement,
    SetupTokenRole,
    SetupTokenPermissionScope,
} from '../../domain/setup_token_permissions';

interface PermissionInput {
    role: SetupTokenRole;
    scope: SetupTokenPermissionScope;
    permission: string;
    level: SetupTokenPermissionLevel;
    applicability?: SetupTokenPermissionApplicability;
    reason: string;
    condition?: string;
    probe: SetupTokenPermissionProbe;
    idSuffix?: 'read' | 'write';
}

const requirement = (input: PermissionInput): SetupTokenPermissionRequirement => {
    const { idSuffix, ...details } = input;
    return {
        id: `${input.role}.${input.scope}.${input.permission.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}${idSuffix ? `-${idSuffix}` : ''}`,
        applicability: 'required',
        ...details,
    };
};

/**
 * Bootstrap guidance is intentionally comprehensive because the final
 * interactive configuration does not exist before the setup PAT prompt.
 */
export function buildSetupPatPermissionRequirements(): SetupTokenPermissionRequirement[] {
    // Keep conditional read and write paths separate here: collapsing Actions
    // into one write row would hide the approval-only read requirement.
    return [
        requirement({ role: 'setup', scope: 'repository', permission: 'Metadata', level: 'read', reason: 'Resolve repository identity and visibility.', probe: 'metadata' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Contents', level: 'read', reason: 'Inspect installed workflows and repository files.', probe: 'contents' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Contents', level: 'write', idSuffix: 'write', applicability: 'conditional',
            condition: 'Initial tag or credential-health check enabled',
            reason: 'Create the initial tag or an isolated branch for the Actions permission check.', probe: 'contents' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Secrets', level: 'write', applicability: 'conditional', condition: 'Secret provisioning enabled', reason: 'Inspect and provision selected GitHub Actions Secrets.', probe: 'secrets' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Variables', level: 'write', applicability: 'conditional', condition: 'Variable provisioning enabled', reason: 'Inspect and provision selected GitHub Actions Variables.', probe: 'variables' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Issues', level: 'write', applicability: 'conditional', condition: 'Issue workflows enabled', reason: 'Provision labels and issue resources.', probe: 'issues' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Actions', level: 'write', applicability: 'conditional', condition: 'Credential health enabled', reason: 'Inspect and dispatch credential-health workflows.', probe: 'actions' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Actions', level: 'read', idSuffix: 'read', applicability: 'conditional', condition: 'Pull-request approval enabled', reason: 'Inspect CI workflow runs and jobs for exact producer identities.', probe: 'actions' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Checks', level: 'read', applicability: 'conditional', condition: 'Guarded pull-request approval enabled', reason: 'Discover exact CI check and producer identities for guarded approval.', probe: 'checks' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Administration', level: 'read', applicability: 'conditional', condition: 'Release, hotfix, or guarded approval enabled', reason: 'Inspect branch protection and rulesets.', probe: 'administration' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Workflows', level: 'write', applicability: 'conditional', condition: 'Temporary health workflow required', reason: 'Bootstrap a missing credential-health workflow.', probe: 'workflows' }),
        requirement({ role: 'setup', scope: 'organization', permission: 'Secrets', level: 'write', applicability: 'conditional', condition: 'Organization Secret storage selected', reason: 'Inspect and provision organization Actions Secrets.', probe: 'secrets' }),
        requirement({ role: 'setup', scope: 'organization', permission: 'Variables', level: 'write', applicability: 'conditional', condition: 'Organization Variable storage selected', reason: 'Inspect and provision organization Actions Variables.', probe: 'variables' }),
        requirement({ role: 'setup', scope: 'organization', permission: 'Issue Types', level: 'write', applicability: 'conditional', condition: 'Issue type automation enabled', reason: 'Provision and assign configured issue types.', probe: 'issue-types' }),
        requirement({ role: 'setup', scope: 'organization', permission: 'Projects', level: 'read', applicability: 'conditional', condition: 'Organization Projects selected', reason: 'Inspect selected Projects and their Status options; setup does not edit Project items.', probe: 'projects' }),
    ];
}

/**
 * Recomputes setup-PAT permissions after the operator has approved the final
 * configuration. Unlike the bootstrap catalog, every row is now required by a
 * selected setup operation or its read-only preflight.
 */
export function buildConfiguredSetupPatPermissionRequirements(
    configuration: Readonly<SetupConfiguration>,
    remote?: Readonly<SetupRemoteConfiguration>,
): SetupTokenPermissionRequirement[] {
    // Unknown is not evidence of a personal owner: keep possible organization
    // grants visible until the final audit can verify the actual owner type.
    return buildSetupPatRequirements(configuration,
        remote?.ownerType === 'Organization' || remote?.ownerType === 'Unknown', remote, undefined, true);
}

/** Existing shared bindings need read access; only reviewed repository differences need a writer. */
export function buildSetupOrganizationReusePermissionRequirements(configuration: Readonly<SetupConfiguration>,
    remote?: Readonly<SetupRemoteConfiguration>): SetupTokenPermissionRequirement[] {
    const hasVariableWrites = configuration.manageRepositoryVariables && (!remote
        || planSetupOrganizationVariableReuse(buildSetupOrganizationReuseVariables(configuration, remote), remote).repositoryWrites.length > 0);
    const local = { ...configuration, manageRepositorySecrets: false, manageRepositoryVariables: hasVariableWrites,
        storage: { ...configuration.storage, variables: { ...configuration.storage.variables,
            defaultScope: 'repository' as const, preserveExisting: false, overrides: {} } } };
    return normalizePermissionRequirements([
        ...buildSetupPatRequirements(local, true, remote),
        requirement({ role: 'setup', scope: 'organization', permission: 'Variables', level: 'read',
            reason: 'Inspect reusable organization configuration without changing its values.', probe: 'variables' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Variables', level: 'read',
            reason: 'Inspect effective repository overrides.', probe: 'variables' }),
        ...(configuration.manageRepositorySecrets ? [
            requirement({ role: 'setup', scope: 'repository', permission: 'Secrets', level: 'read',
                reason: 'Inspect existing Secret names without reading their values.', probe: 'secrets' }),
            requirement({ role: 'setup', scope: 'organization', permission: 'Secrets', level: 'read',
                reason: 'Inspect inherited Secret access without replacing existing bindings.', probe: 'secrets' }),
            requirement({ role: 'setup', scope: 'repository', permission: 'Actions', level: 'read',
                reason: 'Inspect existing trusted credential-health evidence.', probe: 'actions' }),
        ] : []),
    ]);
}

export function buildSetupBatchPatPermissionRequirements(configuration: Readonly<SetupConfiguration>,
    remote?: Readonly<SetupRemoteConfiguration>, grants: readonly { readonly kind: 'variable' | 'secret' }[] = []): SetupTokenPermissionRequirement[] {
    return normalizePermissionRequirements([
        requirement({ role: 'setup', scope: 'repository', permission: 'Contents', level: 'write',
            reason: 'Create the reviewed installation commit and installer-owned branch.', probe: 'contents' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Workflows', level: 'write',
            reason: 'Include reviewed workflow files in the installation PR.', probe: 'workflows' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Pull requests', level: 'write',
            reason: 'Create the reviewed installation PR without merging it.', probe: 'pull-requests' }),
        ...buildSetupOrganizationReusePermissionRequirements({ ...configuration, manageRepositorySecrets: true }, remote),
        ...(['secret', 'variable'] as const).filter(kind => grants.some(grant => grant.kind === kind)).map(kind => requirement({
            role: 'setup', scope: 'organization', permission: kind === 'secret' ? 'Secrets' : 'Variables', level: 'write',
            reason: 'Add only the reviewed repository access to an existing selected resource.', probe: kind === 'secret' ? 'secrets' : 'variables',
        })),
    ]);
}

/** Optional inventory grants are disclosed and prefilled, never mandatory for manual routing. */
export function withSetupRunnerDiscoveryPermissions(requirements: readonly SetupTokenPermissionRequirement[],
    configuration: Readonly<SetupConfiguration>, ownerKind: 'Organization' | 'User'): SetupTokenPermissionRequirement[] {
    const required = [...requirements];
    if (configuration.runners?.discover) {
        const discovery = [
            requirement({ role: 'setup', scope: 'repository', permission: 'Administration', level: 'read',
                applicability: 'conditional', condition: 'Optional runner discovery selected',
                reason: 'List existing repository self-hosted runners without changing access.', probe: 'administration' }),
            ...(ownerKind === 'Organization' ? [requirement({ role: 'setup', scope: 'organization', permission: 'Self-hosted runners', level: 'read',
                applicability: 'conditional', condition: 'Optional organization runner discovery selected',
                reason: 'List existing eligible runner groups and their runners; manual routing remains available without this grant.', probe: 'runner-groups' })] : []),
        ];
        required.push(...discovery.filter(candidate => !required.some(item => item.scope === candidate.scope && item.permission === candidate.permission)));
    }
    return required;
}

/** Local requirements plus disclosed health prerequisites for selected Secret management. */
export function buildSetupPatIntentPermissionRequirements(
    configuration: Readonly<SetupConfiguration>,
    ownerKind: 'Organization' | 'User',
    projectsWanted = configuration.projects.ids.trim().length > 0,
): SetupTokenPermissionRequirement[] {
    const required = withSetupRunnerDiscoveryPermissions(buildSetupPatRequirements(configuration, ownerKind === 'Organization', undefined, projectsWanted), configuration, ownerKind);
    if (!configuration.manageRepositorySecrets) return required;
    // Prefill these possible health-check grants without treating unknown remote
    // inventory/workflow state as permission to run their write probes now.
    const healthPrerequisites = [
        requirement({ role: 'setup', scope: 'repository', permission: 'Contents', level: 'write', idSuffix: 'write',
            applicability: 'conditional', condition: 'Credential health enabled',
            reason: 'Create an isolated branch for the Actions permission check.', probe: 'contents' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Actions', level: 'write', idSuffix: 'write',
            applicability: 'conditional', condition: 'Credential health enabled',
            reason: 'Dispatch credential-health checks for existing Secrets.', probe: 'actions' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Workflows', level: 'write',
            applicability: 'conditional', condition: 'Temporary health workflow required',
            reason: 'Temporarily install credential health when its workflow is not confirmed installed.', probe: 'workflows' }),
    ];
    return [...required, ...healthPrerequisites.filter(candidate => !required.some(item =>
        item.scope === candidate.scope && item.permission === candidate.permission && item.level === 'write'))];
}

export function buildSetupPatIntentUncertainty(configuration: Readonly<SetupConfiguration>, ownerKind: 'Organization' | 'User'): string[] {
    const unknown: string[] = [];
    if (configuration.manageRepositorySecrets) {
        unknown.push('Actions write, Contents write and Workflows write are prefilled for checking existing managed Secrets. GitHub inspection determines which checks the approved plan needs.');
    }
    if (ownerKind === 'Organization') {
        for (const kind of ['secrets', 'variables'] as const) {
            const managed = kind === 'secrets' ? configuration.manageRepositorySecrets : configuration.manageRepositoryVariables;
            if (managed && configuration.storage[kind].preserveExisting && configuration.storage[kind].defaultScope === 'repository') {
                unknown.push(`Inherited organization ${kind} may require organization ${kind === 'secrets' ? 'Secrets' : 'Variables'} write after inventory inspection.`);
            }
        }
    }
    return unknown;
}

/** Required grants newly introduced (or upgraded) after the provisional review. */
export function requiredSetupPatPermissionDelta(
    before: readonly SetupTokenPermissionRequirement[],
    after: readonly SetupTokenPermissionRequirement[],
): string[] {
    const previous = new Map(before.filter(item => item.applicability === 'required')
        .map(item => [`${item.scope}:${item.permission.toLowerCase()}`, item.level]));
    return after.filter(item => item.applicability === 'required'
        && (previous.get(`${item.scope}:${item.permission.toLowerCase()}`) === undefined
            || (previous.get(`${item.scope}:${item.permission.toLowerCase()}`) === 'read' && item.level === 'write')))
        .map(item => `${item.scope} ${item.permission} ${item.level}`);
}

function buildSetupPatRequirements(
    configuration: Readonly<SetupConfiguration>,
    organization: boolean,
    remote?: Readonly<SetupRemoteConfiguration>,
    projectsWanted = configuration.projects.ids.trim().length > 0,
    includeBotActionsFixture = false,
): SetupTokenPermissionRequirement[] {
    const repositorySecretNames = buildSetupCredentialRequirements(configuration)
        .map(credential => credential.name);
    const repositoryVariableNames = buildSetupRepositoryVariables(configuration)
        .map(variable => variable.name);
    const secretScopes = configuration.manageRepositorySecrets
        ? selectedResourceScopes(configuration, 'secret', repositorySecretNames, remote)
        : new Set<SetupTokenPermissionScope>();
    const variableScopes = configuration.manageRepositoryVariables
        ? selectedResourceScopes(configuration, 'variable', repositoryVariableNames, remote)
        : new Set<SetupTokenPermissionScope>();
    const enabledIssueWorkflowKinds = effectiveIssueWorkflowProfile(configuration).enabled;
    const enabledIssueWorkflows = enabledIssueWorkflowKinds.length > 0;
    const releaseOrHotfix = configuration.features.release
        || configuration.features.hotfix
        || enabledIssueWorkflowKinds.some(kind => kind === 'release' || kind === 'hotfix');
    const guardedApproval = configuration.pullRequestApproval.mode === 'guarded';
    const approvalEnabled = configuration.pullRequestApproval.mode !== 'off';
    const hasExistingCredential = repositorySecretNames.filter(name => name !== 'PAT').some(name =>
        remote?.repositorySecrets.includes(name) || remote?.organizationSecrets.includes(name),
    );
    const needsCredentialHealth = configuration.manageRepositorySecrets && hasExistingCredential;
    const needsBotActionsFixture = includeBotActionsFixture && configuration.manageRepositorySecrets && releaseOrHotfix;
    const needsActionsFixture = needsCredentialHealth || needsBotActionsFixture;
    const needsCredentialHealthBootstrap = needsCredentialHealth
        && remote?.credentialHealthWorkflow === 'missing';

    return normalizePermissionRequirements([
        requirement({ role: 'setup', scope: 'repository', permission: 'Metadata', level: 'read', reason: 'Resolve repository identity and visibility.', probe: 'metadata' }),
        requirement({ role: 'setup', scope: 'repository', permission: 'Contents', level: 'read', reason: 'Inspect installed workflows and repository files.', probe: 'contents' }),
        ...(setupNeedsInitialVersion(configuration) || needsActionsFixture ? [requirement({
            role: 'setup', scope: 'repository', permission: 'Contents', level: 'write',
            reason: setupNeedsInitialVersion(configuration) && needsActionsFixture
                ? 'Create the initial tag and an isolated branch for the Actions permission check.'
                : setupNeedsInitialVersion(configuration)
                    ? 'Create the initial repository tag when no version tag exists.'
                    : 'Create an isolated branch for the Actions permission check.', probe: 'contents',
        })] : []),
        ...(secretScopes.has('repository') ? [requirement({
            role: 'setup', scope: 'repository', permission: 'Secrets', level: 'write',
            reason: 'Inspect and provision selected repository Actions Secrets.', probe: 'secrets',
        })] : []),
        ...(variableScopes.has('repository') ? [requirement({
            role: 'setup', scope: 'repository', permission: 'Variables', level: 'write',
            reason: 'Inspect and provision selected repository Actions Variables.', probe: 'variables',
        })] : []),
        ...(enabledIssueWorkflows ? [requirement({
            role: 'setup', scope: 'repository', permission: 'Issues', level: 'write',
            reason: 'Provision labels for the selected issue workflows.', probe: 'issues',
        })] : []),
        ...(needsActionsFixture ? [requirement({
            role: 'setup', scope: 'repository', permission: 'Actions', level: 'write',
            reason: needsBotActionsFixture
                ? 'Prepare and clean isolated Actions checks for the bot PAT and any existing credentials.'
                : 'Dispatch credential-health checks for existing Secrets.', probe: 'actions',
        })] : []),
        ...(approvalEnabled ? [
            requirement({ role: 'setup', scope: 'repository', permission: 'Actions', level: 'read', reason: 'Inspect CI workflow runs and jobs for approval evidence.', probe: 'actions' }),
        ] : []),
        // Recommendation installs can use explicitly selected producer tuples
        // while discovery remains unverified. Fine-grained operator PATs cannot
        // call the Checks API; guarded setup and the runtime bot still need it.
        ...(guardedApproval ? [
            requirement({ role: 'setup', scope: 'repository', permission: 'Checks', level: 'read', reason: 'Discover exact CI check and producer identities for guarded approval.', probe: 'checks' }),
        ] : []),
        ...(needsCredentialHealthBootstrap || needsBotActionsFixture ? [
            requirement({ role: 'setup', scope: 'repository', permission: 'Workflows', level: 'write',
                reason: needsBotActionsFixture ? 'Prepare a verified no-job workflow for the bot Actions check.'
                    : 'Temporarily install credential health when its workflow is not confirmed installed.', probe: 'workflows' }),
        ] : []),
        ...(releaseOrHotfix || guardedApproval ? [requirement({
            role: 'setup', scope: 'repository', permission: 'Administration', level: 'read',
            reason: 'Inspect branch protection and effective rulesets.', probe: 'administration',
        })] : []),
        ...(organization && secretScopes.has('organization') ? [requirement({
            role: 'setup', scope: 'organization', permission: 'Secrets', level: 'write',
            reason: 'Inspect and provision selected organization Actions Secrets.', probe: 'secrets',
        })] : []),
        ...(organization && variableScopes.has('organization') ? [requirement({
            role: 'setup', scope: 'organization', permission: 'Variables', level: 'write',
            reason: 'Inspect and provision selected organization Actions Variables.', probe: 'variables',
        })] : []),
        ...(organization && enabledIssueWorkflows ? [requirement({
            role: 'setup', scope: 'organization', permission: 'Issue Types', level: 'write',
            reason: 'Provision native issue types for the selected workflows.', probe: 'issue-types',
        })] : []),
        ...(organization && projectsWanted ? [requirement({
            role: 'setup', scope: 'organization', permission: 'Projects', level: 'read',
            reason: 'Inspect selected Projects and their Status options; setup does not edit Project items.', probe: 'projects',
        })] : []),
    ]);
}

export function buildWorkflowPatPermissionRequirements(
    configuration: Readonly<SetupConfiguration>,
    remote?: Readonly<SetupRemoteConfiguration>,
): SetupTokenPermissionRequirement[] {
    const issues = configuration.features.issues !== false;
    const pullRequests = configuration.features.pullRequests !== false;
    const commits = configuration.features.commits !== false;
    const issueComments = configuration.features.issueComments !== false;
    const pullRequestComments = configuration.features.pullRequestComments !== false;
    const enabledIssueWorkflows = effectiveIssueWorkflowProfile(configuration).enabled;
    const releaseOrHotfix = configuration.features.release
        || configuration.features.hotfix
        || enabledIssueWorkflows.some(kind => kind === 'release' || kind === 'hotfix');
    // Comment commands inspect the live approval policy and effective branch rules even
    // when setup currently selects `off`: the organization can enable guarded approval
    // without reinstalling the comment workflows or rotating their runtime credential.
    const commentReviewRoute = issueComments || pullRequestComments;
    // Recommendation runs read the same evidence and publish a PR assessment.
    // Only the runtime policy decides whether a native approval may be submitted.
    const approvalEnabled = configuration.pullRequestApproval.mode !== 'off';
    const organization = remote?.ownerType === 'Organization';
    const organizationMembers = organization && requiresWorkflowOrganizationMembers(configuration);
    const hasProjects = (issues || pullRequests) && configuration.projects.ids.trim().length > 0;
    const issueTypes = enabledIssueWorkflows.length > 0;
    const writesContents = (issues && configuration.repository.issueManagedBranches)
        || issueComments || pullRequestComments || releaseOrHotfix;
    const writesIssues = issues || issueComments || commits
        || configuration.features.inactiveIssueClosure === true || releaseOrHotfix;
    const writesPullRequests = pullRequests || pullRequestComments || commits
        || issueComments || approvalEnabled || releaseOrHotfix;
    const hasRuntimeRoute = issues || pullRequests || commits || issueComments
        || pullRequestComments || releaseOrHotfix
        || configuration.features.inactiveIssueClosure === true || approvalEnabled;
    // Runtime reads the repository policy first, then the organization policy
    // on a repository 404. The storage choice at setup is not a runtime fence:
    // a repository variable may be removed after installation. Keep the PAT
    // able to read that fallback whenever an organization route reads policy.
    const organizationVariables = organization && (approvalEnabled || commentReviewRoute);

    return normalizePermissionRequirements([
        requirement({ role: 'workflow', scope: 'repository', permission: 'Metadata', level: 'read', reason: 'Resolve repository and collaborator metadata.', probe: 'metadata' }),
        ...(hasRuntimeRoute ? [requirement({ role: 'workflow', scope: 'repository', permission: 'Actions', level: releaseOrHotfix || commentReviewRoute ? 'write' : 'read', reason: releaseOrHotfix
            ? 'Dispatch selected release or hotfix workflows and check previous runs.'
            : commentReviewRoute ? 'Rerun the trusted required PR workflow for guarded comment rechecks and check previous runs.'
                : 'Check previous workflow runs before executing an enabled route.', probe: 'actions' })] : []),
        ...(hasRuntimeRoute && !writesContents ? [requirement({ role: 'workflow', scope: 'repository', permission: 'Contents', level: 'read', reason: 'Read repository branches, commits, and files for enabled runtime routes.', probe: 'contents' })] : []),
        ...(writesContents ? [requirement({ role: 'workflow', scope: 'repository', permission: 'Contents', level: 'write', reason: 'Create managed branches, edit files, or merge selected release/hotfix changes.', probe: 'contents' })] : []),
        ...(writesIssues ? [requirement({ role: 'workflow', scope: 'repository', permission: 'Issues', level: 'write', reason: 'Manage selected issue lifecycles, comments, and progress.', probe: 'issues' })] : []),
        ...(writesPullRequests ? [requirement({ role: 'workflow', scope: 'repository', permission: 'Pull requests', level: 'write', reason: 'Manage selected pull request workflows, reviews, or autofix.', probe: 'pull-requests' })] : []),
        // A comment route can activate guarded approval from the live organization
        // policy. Its observer also reads classic branch protection through the
        // credential-bound PAT, even when setup currently selects `off`.
        ...(releaseOrHotfix || approvalEnabled || commentReviewRoute ? [requirement({
            role: 'workflow', scope: 'repository', permission: 'Administration', level: 'read',
            reason: 'Inspect branch protection and effective rulesets.', probe: 'administration',
        })] : []),
        // Check Runs reads use the job-local GITHUB_TOKEN: GitHub does not admit
        // fine-grained PATs on listForRef even when its Checks permission is named.
        ...(approvalEnabled || commentReviewRoute ? [requirement({ role: 'workflow', scope: 'repository', permission: 'Variables', level: 'read', reason: 'Load the PR approval assessment policy.', probe: 'variables' })] : []),
        ...(organizationMembers ? [requirement({ role: 'workflow', scope: 'organization', permission: 'Members', level: 'read', reason: 'Select or authorize organization members for enabled workflows.', probe: 'members' })] : []),
        ...(organization && issueTypes ? [requirement({ role: 'workflow', scope: 'organization', permission: 'Issue Types', level: 'write', reason: 'Assign configured organization issue types.', probe: 'issue-types' })] : []),
        ...(organization && hasProjects ? [requirement({ role: 'workflow', scope: 'organization', permission: 'Projects', level: 'write', reason: 'Update selected organization Projects.', probe: 'projects' })] : []),
        ...(organizationVariables ? [requirement({ role: 'workflow', scope: 'organization', permission: 'Variables', level: 'read', reason: 'Load the organization-scoped approval policy.', probe: 'variables' })] : []),
    ]);
}

function requiresWorkflowOrganizationMembers(configuration: Readonly<SetupConfiguration>): boolean {
    const issues = configuration.features.issues !== false;
    const pullRequests = configuration.features.pullRequests !== false;
    const automaticAssignees = configuration.repository.desiredAssigneesCount > 0
        && (issues || pullRequests);
    const automaticReviewers = configuration.repository.desiredReviewersCount > 0
        && pullRequests;
    const protectedIssueAuthorization = effectiveIssueWorkflowProfile(configuration).enabled
        .some(kind => kind === 'release' || kind === 'hotfix');
    // Agent-backed single actions remain available when event routes are disabled.
    const membersOnlyAuthorization = configuration.ai.membersOnly;
    return automaticAssignees
        || automaticReviewers
        || protectedIssueAuthorization
        || membersOnlyAuthorization;
}

export function normalizePermissionRequirements(
    requirements: readonly SetupTokenPermissionRequirement[],
): SetupTokenPermissionRequirement[] {
    const strongest = new Map<string, SetupTokenPermissionRequirement>();
    for (const candidate of requirements) {
        const key = `${candidate.role}:${candidate.scope}:${candidate.permission.toLowerCase()}`;
        const current = strongest.get(key);
        if (!current || levelRank(candidate.level) > levelRank(current.level)) {
            strongest.set(key, candidate);
        } else if (current.applicability === 'conditional' && candidate.applicability === 'required') {
            strongest.set(key, { ...current, applicability: 'required', condition: undefined });
        }
    }
    return [...strongest.values()];
}

function selectedResourceScopes(
    configuration: Readonly<SetupConfiguration>,
    kind: 'secret' | 'variable',
    names: readonly string[],
    remote?: Readonly<SetupRemoteConfiguration>,
): Set<SetupTokenPermissionScope> {
    const scopes = new Set(names.map(name => resolveSetupResourceTarget(
        configuration,
        kind,
        name,
        remote,
    ).scope));
    // Managed plans always contain core Variables or PAT credentials, so repository
    // inventory is required to detect shadows even with an organization-only target.
    scopes.add('repository');
    if (remote?.ownerType === 'Organization' && requiresSetupOrganizationInventory(
        getSetupResourceStoragePolicy(configuration, kind),
        names,
        kind === 'secret'
            ? remote.repositorySecrets
            : remote.repositoryVariables.map(variable => variable.name),
        kind,
    )) {
        scopes.add('organization');
    }
    return scopes;
}

function levelRank(level: SetupTokenPermissionLevel): number {
    return level === 'write' ? 2 : 1;
}
