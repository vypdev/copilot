import type { SetupRemoteConfiguration } from '../../domain/setup';
import { parseGuardedHumanIds } from '../../domain/guarded_human_identity_policy';

/** A repository Variable overrides the organization Variable; unreadable inventory never falls back. */
export function inspectGuardedHumanIds(remote: SetupRemoteConfiguration | undefined): 'ready' | 'missing' | 'invalid' | 'unavailable' {
    if (!remote || remote.repositoryVariablesAccess !== 'available') return 'unavailable';
    const repositoryValue = remote.repositoryVariables.find(variable => variable.name === 'COPILOT_TRUSTED_HUMAN_IDS')?.value;
    if (repositoryValue !== undefined) return parseGuardedHumanIds(repositoryValue) ? 'ready' : 'invalid';
    if (remote.ownerType === 'Unknown') return 'unavailable';
    if (remote.ownerType === 'Organization') {
        if (remote.organizationVariablesAccess !== 'available') return 'unavailable';
        const organizationValue = remote.organizationVariables.find(variable => variable.name === 'COPILOT_TRUSTED_HUMAN_IDS')?.value;
        if (organizationValue !== undefined) return parseGuardedHumanIds(organizationValue) ? 'ready' : 'invalid';
    }
    return 'missing';
}
