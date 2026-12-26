import { Result } from '../../data/model/result';
import { ApplicationError, toApplicationError } from '../errors/application_error';
import type { BoundActorAuthorizationPort } from '../ports/actor_authorization_ports';
import type { CommentAutomationContext } from './comment_automation_context';
import type { CommentAutomationOptions } from './comment_automation_contracts';

/** A comment must not publish a Review outside the required workflow when its PR is guarded. */
export async function routeGuardedCommentReview(
    param: CommentAutomationContext,
    options: CommentAutomationOptions,
    request: { readonly actorAuthorizationPort?: BoundActorAuthorizationPort;
        readonly overrides?: object; readonly afterMutation?: boolean },
): Promise<Result[] | undefined> {
    if (!param.bugbot.review.target.isPullRequest) return undefined;
    const port = options.guardedReviewRecheckPort;
    if (!port) return [blocked(options.taskId, 'configuration.unsupported',
        'PR comment Review requires a guarded-policy inspector; no Review was published.')];
    const target = { owner: param.bugbot.review.repository.owner,
        repository: param.bugbot.review.repository.name,
        pullNumber: param.bugbot.review.target.pullRequestNumber,
        expectedHeadSha: param.bugbot.review.trigger.expectedHeadSha };
    let mode: 'ordinary' | 'guarded';
    try { mode = await port.inspect(target); }
    catch (error) {
        return [new Result({ id: `${options.taskId}.GuardedReview`, success: false, executed: false,
            errors: [toApplicationError(error, 'provider.unavailable',
                'Guarded Review policy inspection could not complete. No comment Review was published; inspect the protected PR workflow and retry on the current head.')],
        })];
    }
    if (mode !== 'guarded') return undefined;
    if (request.afterMutation) return [blocked(options.taskId, 'workflow.invalid-event',
        'Guarded autofix did not publish an immediate comment Review. Request a fresh protected PR workflow attempt on the current head; the autofix outcome and findings remain as recorded.')];
    if (request.overrides && Object.keys(request.overrides).length > 0) {
        return [blocked(options.taskId, 'configuration.unsupported',
            'Guarded Review reruns use the installed project configuration; remove comment-level review overrides.')];
    }
    if (!request.actorAuthorizationPort
        || !await request.actorAuthorizationPort.isActorAllowedToModifyFiles(param.actor)) {
        return [blocked(options.taskId, 'workflow.invalid-event',
            'Guarded Review reruns require repository write permission for the comment author.')];
    }
    const gate = await port.rerun(target);
    const completed = gate.terminalGateConclusion === 'success';
    return [new Result({ id: `${options.taskId}.GuardedReview`, success: true, executed: true,
        steps: [
            completed
                ? `The required protected PR workflow rerun and its gate completed successfully on this PR head: ${gate.runUrl}`
                : gate.gateObserved
                ? `The required protected PR workflow rerun and its pending gate were observed on this PR head: ${gate.runUrl}`
                : `The protected PR workflow rerun was accepted on this PR head; its gate has not yet been observed: ${gate.runUrl}`,
            completed
                ? 'Inspect the current attempt and its exact Review Check before making a merge decision.'
                : 'Wait for the current attempt and check its terminal gate result before treating the recheck as complete.',
        ],
    })];
}

function blocked(taskId: string, code: 'configuration.unsupported' | 'workflow.invalid-event', message: string): Result {
    return new Result({ id: `${taskId}.GuardedReview`, success: false, executed: false,
        errors: [new ApplicationError(code, message)] });
}
