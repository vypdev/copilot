import { routeGuardedCommentReview } from '../guarded_comment_review_workflow';
import { ApplicationError } from '../../errors/application_error';

const head = 'a'.repeat(40);
const pull = { actor: 'maintainer', bugbot: { review: { target: { isPullRequest: true, pullRequestNumber: 42 },
  repository: { owner: 'o', name: 'r' }, trigger: { expectedHeadSha: head } } } } as never;
const issue = { actor: 'maintainer', bugbot: { review: { target: { isPullRequest: false } } } } as never;
const authorized = { isActorAllowedToModifyFiles: jest.fn().mockResolvedValue(true) } as never;

function options(mode: 'ordinary' | 'guarded' = 'guarded') {
  const port = { inspect: jest.fn().mockResolvedValue(mode),
    rerun: jest.fn().mockResolvedValue({ runUrl: 'https://github.com/o/r/actions/runs/50/attempts/2', gateObserved: true }) };
  return { port, value: { taskId: 'CommentAutomation', guardedReviewRecheckPort: port } as never };
}

describe('guarded PR comment review boundary', () => {
  beforeEach(() => jest.clearAllMocks());

  it('leaves issue review outside the PR workflow gate', async () => {
    const { port, value } = options();
    expect(await routeGuardedCommentReview(issue, value, { actorAuthorizationPort: authorized })).toBeUndefined();
    expect(port.inspect).not.toHaveBeenCalled();
  });

  it('fails closed when the PR policy inspector is missing', async () => {
    const result = await routeGuardedCommentReview(pull, { taskId: 'CommentAutomation' } as never, { actorAuthorizationPort: authorized });
    expect(result?.[0]).toMatchObject({ success: false, executed: false,
      errors: [expect.objectContaining({ code: 'configuration.unsupported' })] });
  });

  it('C115: turns an unreadable guarded policy into a specific failed result', async () => {
    const { port, value } = options();
    port.inspect.mockRejectedValue(new ApplicationError('workflow.invalid-event',
      'Guarded Review recheck stopped (rules-unavailable).'));
    const result = await routeGuardedCommentReview(pull, value, { afterMutation: true });
    expect(result?.[0]).toMatchObject({ success: false, executed: false,
      errors: [expect.objectContaining({ code: 'workflow.invalid-event' })] });
    expect(port.rerun).not.toHaveBeenCalled();
  });

  it('C115: keeps unexpected policy-read failures out of a direct comment Review', async () => {
    const { port, value } = options();
    port.inspect.mockRejectedValue(new Error('API unavailable'));
    const result = await routeGuardedCommentReview(pull, value, { actorAuthorizationPort: authorized });
    expect(result?.[0]).toMatchObject({ success: false, executed: false,
      errors: [expect.objectContaining({ code: 'provider.unavailable' })] });
    expect(port.rerun).not.toHaveBeenCalled();
  });

  it('preserves direct review for an ordinary PR after inspecting live policy', async () => {
    const { port, value } = options('ordinary');
    expect(await routeGuardedCommentReview(pull, value, { actorAuthorizationPort: authorized })).toBeUndefined();
    expect(port.inspect).toHaveBeenCalledWith({ owner: 'o', repository: 'r', pullNumber: 42, expectedHeadSha: head });
    expect(port.rerun).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'post-autofix review', request: { afterMutation: true }, code: 'workflow.invalid-event' },
    { name: 'comment overrides', request: { overrides: { effort: 'low' } }, code: 'configuration.unsupported' },
    { name: 'missing authorization port', request: {}, code: 'workflow.invalid-event' },
    { name: 'unauthorized author', request: { actorAuthorizationPort: { isActorAllowedToModifyFiles: jest.fn().mockResolvedValue(false) } }, code: 'workflow.invalid-event' },
  ])('blocks $name on a guarded PR before rerun or direct publication', async ({ request, code }) => {
    const { port, value } = options();
    const result = await routeGuardedCommentReview(pull, value, request as never);
    expect(result?.[0]).toMatchObject({ success: false, executed: false,
      errors: [expect.objectContaining({ code })] });
    expect(port.rerun).not.toHaveBeenCalled();
  });

  it.each([true, false])('reruns only the protected workflow and reports gateObserved=%s without claiming passage', async gateObserved => {
    const { port, value } = options();
    port.rerun.mockResolvedValue({ runUrl: 'https://github.com/o/r/actions/runs/50/attempts/2', gateObserved });
    const result = await routeGuardedCommentReview(pull, value, { actorAuthorizationPort: authorized });
    expect(port.rerun).toHaveBeenCalledWith({ owner: 'o', repository: 'r', pullNumber: 42, expectedHeadSha: head });
    expect(result?.[0]).toMatchObject({ success: true, executed: true });
    expect(result?.[0].steps.join(' ')).toContain('Wait for the current attempt');
  });

  it('C114: reports a fast successful gate as complete without a pending instruction', async () => {
    const { port, value } = options();
    port.rerun.mockResolvedValue({ runUrl: 'https://github.com/o/r/actions/runs/50/attempts/2',
      gateObserved: true, terminalGateConclusion: 'success' });
    const result = await routeGuardedCommentReview(pull, value, { actorAuthorizationPort: authorized });
    expect(result?.[0]).toMatchObject({ success: true, executed: true });
    expect(result?.[0].steps.join(' ')).toContain('completed successfully');
    expect(result?.[0].steps.join(' ')).not.toContain('Wait for the current attempt');
  });
});
