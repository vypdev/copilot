import { isBoundApprovalReviewProducer } from '../approval_review_check_producer';

const head = 'a'.repeat(40), base = 'b'.repeat(40);
const identity = { pullNumber: 42, baseSha: base, headSha: head, policy: 'default', runId: 82, attempt: 1 };
const run = { id: 82, workflow_id: 31, run_attempt: 1,
  path: '.github/workflows/copilot_pull_request.yml', event: 'pull_request',
  head_sha: head, status: 'completed', conclusion: 'success',
  repository: { id: 27 }, head_repository: { id: 27 },
  pull_requests: [{ number: 42, head: { sha: head }, base: { sha: base } }] };
const installedWorkflow = { id: 31, path: run.path, state: 'active' };
const jobs = [{ name: 'Copilot - Pull Request', head_sha: head, run_attempt: 1,
  status: 'completed', conclusion: 'success' }];
const input = { identity, repositoryId: 27, pullNumber: 42, headSha: head, baseSha: base,
  run, installedWorkflow, jobs, matchingCheckCount: 1 };

describe('authenticated Review Check producer binding', () => {
  it('accepts the unique Check of the installed single-job PR run after its source job succeeds', () => {
    expect(isBoundApprovalReviewProducer(input)).toBe(true);
  });
  it('does not substitute a nonexistent acknowledgment job for the installed single-job PR source', () => {
    expect(isBoundApprovalReviewProducer({ ...input,
      jobs: [{ ...jobs[0], name: 'Acknowledge Bugbot status card' }] })).toBe(false);
  });
  it('uses the protected writer receipt when GitHub omits a comment run PR association', () => {
    const commentRun = { ...run, path: '.github/workflows/copilot_issue_comment.yml',
      event: 'issue_comment', pull_requests: [] };
    const comment = { ...input, run: commentRun,
      installedWorkflow: { ...installedWorkflow, path: commentRun.path },
      jobs: [{ ...jobs[0], name: 'copilot-issues / Acknowledge Bugbot status card' }] };
    expect(isBoundApprovalReviewProducer(comment)).toBe(false);
    expect(isBoundApprovalReviewProducer({ ...comment, trustedWriterReceiptVerified: true })).toBe(true);
    expect(isBoundApprovalReviewProducer({ ...comment, trustedWriterReceiptVerified: true,
      run: { ...commentRun, pull_requests: [{ number: 43, head: { sha: head }, base: { sha: base } }] } })).toBe(false);
  });
  it.each([
    [{ run: { ...run, workflow_id: 32 } }, 'foreign workflow'],
    [{ run: { ...run, path: undefined } }, 'missing workflow path'],
    [{ run: { ...run, run_attempt: 2 } }, 'other attempt'],
    [{ run: { ...run, pull_requests: [] } }, 'unassociated PR'],
    [{ run: { ...run, head_sha: base } }, 'other head'],
    [{ run: { ...run, conclusion: 'failure' } }, 'failed workflow despite a successful source job'],
    [{ run: { ...run, repository: { id: 28 } } }, 'other repository'],
    [{ installedWorkflow: { ...installedWorkflow, state: 'disabled_manually' } }, 'disabled installed workflow'],
    [{ jobs: [{ ...jobs[0], conclusion: 'failure' }] }, 'failed source job'],
    [{ jobs: [jobs[0], { ...jobs[0] }] }, 'ambiguous source job'],
    [{ matchingCheckCount: 2 }, 'ambiguous Check identity'],
  ])('rejects %s (%s)', (override, _label) => {
    expect(isBoundApprovalReviewProducer({ ...input, ...override })).toBe(false);
  });
});
