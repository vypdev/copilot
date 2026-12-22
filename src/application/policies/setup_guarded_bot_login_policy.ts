import type { SetupRemoteConfiguration } from '../../domain/setup';
import { isValidGithubLogin } from '../../domain/github_user_policy';

/** Resolve the effective Variable without exposing its value in setup or doctor output. */
export function inspectGuardedBotLogin(remote: SetupRemoteConfiguration | undefined): 'ready' | 'missing' | 'invalid' | 'unavailable' {
    if (!remote || remote.repositoryVariablesAccess !== 'available') return 'unavailable';
    const repositoryValue = remote.repositoryVariables.find(variable => variable.name === 'COPILOT_BOT_LOGIN')?.value;
    if (repositoryValue !== undefined) return isValidGithubLogin(repositoryValue) ? 'ready' : 'invalid';
    if (remote.ownerType === 'Unknown') return 'unavailable';
    if (remote.ownerType === 'Organization') {
        if (remote.organizationVariablesAccess !== 'available') return 'unavailable';
        const organizationValue = remote.organizationVariables.find(variable => variable.name === 'COPILOT_BOT_LOGIN')?.value;
        if (organizationValue !== undefined) return isValidGithubLogin(organizationValue) ? 'ready' : 'invalid';
    }
    return 'missing';
}
