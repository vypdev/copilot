import { PendingPullRequestLinkError } from '../../domain/pull_request_issue_link_state';
import { ApplicationError, toApplicationError } from './application_error';

/** Preserve known setup failures and classify the closed pending-link conflict. */
export function classifySetupExecutionFailure(cause: unknown): ApplicationError {
    if (cause instanceof PendingPullRequestLinkError) {
        return new ApplicationError('configuration.invalid',
            'Pending pull-request linkage is inconsistent with the admitted execution state.', {
                cause,
                recovery: { id: 'execution-setup-pending-link-invalid', variables: {} },
            });
    }
    return toApplicationError(cause, 'unexpected',
        'Execution setup failed before the requested action could run. The cause was not classified.', {
            recovery: { id: 'execution-setup-unclassified', variables: {} },
        });
}
