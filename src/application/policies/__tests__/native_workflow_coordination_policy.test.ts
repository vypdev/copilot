import { expectedNativeWorkflowGroup, hasNativeWorkflowCoordination } from '../native_workflow_coordination_policy';
import type { PreviousWorkflowRunsQuery } from '../../ports/workflow_run_ports';
import trustedAck from '../trusted_bugbot_ack_action.json';
import trustedGateSource from '../trusted_guarded_gate_source.json';
import { readFileSync } from 'node:fs';
import { JSON_SCHEMA, load } from 'js-yaml';

const group = 'copilot-pr-${{ github.repository }}-${{ github.event.pull_request.number }}-analysis';
const native = {
  workflowRef: 'org/repo/.github/workflows/custom.yml@refs/heads/main',
  workflowRevision: 'a'.repeat(40), jobId: 'review', eventName: 'pull_request', pullRequestNumber: 21,
};
const query: PreviousWorkflowRunsQuery = {
  owner: 'org', repository: 'repo', currentRunId: 200, workflowIdentifier: 'custom.yml', nativeCoordination: native,
};
const workflow = (concurrency: unknown = { group, 'cancel-in-progress': true }) => ({
  jobs: { review: { steps: [], concurrency } },
});

describe('native workflow coordination policy', () => {
  it.each(['.github/workflows', 'setup/workflows'])(
    'grants the guarded gate job-local Checks read in %s', directory => {
      const source = load(readFileSync(`${directory}/copilot_pull_request.yml`, 'utf8'),
        { schema: JSON_SCHEMA }) as { jobs: Record<string, { permissions?: Record<string, string> }> };
      expect(source.jobs['guarded-review-merge-gate'].permissions?.checks).toBe('read');
    },
  );

  it.each(['.github/workflows', 'setup/workflows'])(
    'recognizes only the installed guarded max queue in %s', directory => {
      const source = load(readFileSync(`${directory}/copilot_pull_request.yml`, 'utf8'),
        { schema: JSON_SCHEMA }) as { jobs: Record<string, unknown> };
      expect(hasNativeWorkflowCoordination(source, 'copilot-pull-requests', group)).toBe(true);
      const missingBotIdentity = JSON.parse(JSON.stringify(source)) as { jobs: Record<string, { steps: { env?: Record<string, string> }[] }> };
      const producer = missingBotIdentity.jobs['copilot-pull-requests'].steps.find(step => step.env?.COPILOT_BUGBOT_STATUS_CARD_ACK === 'deferred-v1');
      delete producer?.env?.COPILOT_BOT_LOGIN;
      expect(hasNativeWorkflowCoordination(missingBotIdentity, 'copilot-pull-requests', group)).toBe(false);
      const missingHumanRoster = JSON.parse(JSON.stringify(source)) as { jobs: Record<string, {
        steps: { env?: Record<string, string> }[] }> };
      delete missingHumanRoster.jobs['guarded-review-merge-gate'].steps[1].env?.COPILOT_TRUSTED_HUMAN_IDS;
      expect(hasNativeWorkflowCoordination(missingHumanRoster, 'copilot-pull-requests', group)).toBe(false);
      const missingApprovalMode = JSON.parse(JSON.stringify(source)) as { jobs: Record<string, {
        steps: { env?: Record<string, string> }[] }> };
      delete missingApprovalMode.jobs['guarded-review-merge-gate'].steps[1].env?.PR_APPROVAL_POLICY;
      expect(hasNativeWorkflowCoordination(missingApprovalMode, 'copilot-pull-requests', group)).toBe(false);
      const openRunSkipped = { ...source, jobs: { ...source.jobs, 'guarded-review-merge-gate': {
        ...source.jobs['guarded-review-merge-gate'] as Record<string, unknown>,
        if: "${{ always() && github.event.action != 'synchronize' }}",
      } } };
      expect(hasNativeWorkflowCoordination(openRunSkipped, 'copilot-pull-requests', group)).toBe(false);
      const missingGate = { ...source, jobs: { ...source.jobs } };
      delete missingGate.jobs['guarded-review-merge-gate'];
      expect(hasNativeWorkflowCoordination(missingGate, 'copilot-pull-requests', group)).toBe(false);
      const foreignGate = { ...source, jobs: { ...source.jobs, 'guarded-review-merge-gate': {
        ...source.jobs['guarded-review-merge-gate'] as Record<string, unknown>,
        steps: [{ uses: 'actions/checkout@v5', with: { repository: 'foreign/source' } }],
      } } };
      expect(hasNativeWorkflowCoordination(foreignGate, 'copilot-pull-requests', group)).toBe(false);
      const missingSteps = { ...source, jobs: { ...source.jobs, 'guarded-review-merge-gate': {
        ...source.jobs['guarded-review-merge-gate'] as Record<string, unknown>, steps: undefined,
      } } };
      expect(hasNativeWorkflowCoordination(missingSteps, 'copilot-pull-requests', group)).toBe(false);
    },
  );
  it('uses the official workflow commit in source and an immutable gate commit in consumer templates', () => {
    const read = (directory: string) => load(readFileSync(`${directory}/copilot_pull_request.yml`, 'utf8'),
      { schema: JSON_SCHEMA }) as { jobs: Record<string, { steps: { with?: { ref?: string } }[] }> };
    expect(read('.github/workflows').jobs['guarded-review-merge-gate'].steps[0].with?.ref)
      .toBe('${{ github.workflow_sha }}');
    expect(trustedGateSource.sha).toMatch(/^[a-f\d]{40}$/u);
    expect(read('setup/workflows').jobs['guarded-review-merge-gate'].steps[0].with?.ref)
      .toBe(trustedGateSource.sha);
  });
  it('rejects mutable or unreviewed guarded gate checkout refs', () => {
    const source = load(readFileSync('setup/workflows/copilot_pull_request.yml', 'utf8'),
      { schema: JSON_SCHEMA }) as { jobs: Record<string, { steps: { with?: { ref?: string } }[] }> };
    const checkout = source.jobs['guarded-review-merge-gate'].steps[0];
    for (const ref of ['v3', 'main', 'a'.repeat(40)]) {
      checkout.with = { ...checkout.with, ref };
      expect(hasNativeWorkflowCoordination(source, 'copilot-pull-requests', group)).toBe(false);
    }
  });
  const dependent = () => ({ jobs: {
    'copilot-pull-requests': { steps: [{ id: 'copilot', uses: './', env: {
      COPILOT_BUGBOT_STATUS_CARD_ACK: 'deferred-v1', COPILOT_BOT_LOGIN: '${{ vars.COPILOT_BOT_LOGIN }}',
    } }],
      outputs: { 'bugbot-status-card-handoff': '${{ steps.copilot.outputs.bugbot-status-card-handoff }}',
        'bugbot-status-card-head': '${{ steps.copilot.outputs.bugbot-status-card-head }}' },
      concurrency: { group, 'cancel-in-progress': true } },
    'acknowledge-bugbot-status-card': { needs: 'copilot-pull-requests', 'runs-on': 'ubuntu-latest',
      if: "${{ always() && needs.copilot-pull-requests.result != 'skipped' }}",
      permissions: { actions: 'read', checks: 'write', contents: 'read', 'pull-requests': 'read' },
      steps: [{ uses: trustedAck.action, with: { token: '${{ github.token }}' }, env: {
          COPILOT_BUGBOT_STATUS_CARD_ACK: 'read-v1',
          COPILOT_BUGBOT_STATUS_CARD_HANDOFF: '${{ needs.copilot-pull-requests.outputs.bugbot-status-card-handoff }}',
          COPILOT_BUGBOT_STATUS_CARD_HEAD: '${{ needs.copilot-pull-requests.outputs.bugbot-status-card-head }}',
          COPILOT_BUGBOT_SOURCE_JOB_RESULT: '${{ needs.copilot-pull-requests.result }}',
        } }],
    },
  } });

  it('recognizes only the exact dependent Check acknowledger beside the native PR lane', () => {
    const value = dependent();
    expect(hasNativeWorkflowCoordination(value, 'copilot-pull-requests', group)).toBe(true);
    value.jobs['acknowledge-bugbot-status-card'].steps[0].with.token = '${{ secrets.PAT }}';
    expect(hasNativeWorkflowCoordination(value, 'copilot-pull-requests', group)).toBe(false);
  });
  it('accepts reordered exact permissions but rejects an extra permission', () => {
    const value = dependent();
    value.jobs['acknowledge-bugbot-status-card'].permissions = {
      'pull-requests': 'read', contents: 'read', checks: 'write', actions: 'read',
    };
    expect(hasNativeWorkflowCoordination(value, 'copilot-pull-requests', group)).toBe(true);
    Object.assign(value.jobs['acknowledge-bugbot-status-card'].permissions, { deployments: 'write' });
    expect(hasNativeWorkflowCoordination(value, 'copilot-pull-requests', group)).toBe(false);
  });
  it('rejects PR-controlled and mutable acknowledgment actions', () => {
    expect(trustedAck.action).toMatch(/^vypdev\/copilot@[a-f\d]{40}$/u);
    for (const action of ['./', 'vypdev/copilot@v3']) {
      const value = dependent();
      value.jobs['acknowledge-bugbot-status-card'].steps[0].uses = action;
      expect(hasNativeWorkflowCoordination(value, 'copilot-pull-requests', group)).toBe(false);
    }
  });
  it('does not bypass the predecessor queue for a missing ACK step or handoff output', () => {
    const missingStep = dependent();
    missingStep.jobs['acknowledge-bugbot-status-card'].steps.pop();
    expect(hasNativeWorkflowCoordination(missingStep, 'copilot-pull-requests', group)).toBe(false);
    const missingOutput = dependent();
    missingOutput.jobs['copilot-pull-requests'].outputs['bugbot-status-card-handoff'] = 'unrelated';
    expect(hasNativeWorkflowCoordination(missingOutput, 'copilot-pull-requests', group)).toBe(false);
    const missingHead = dependent();
    missingHead.jobs['copilot-pull-requests'].outputs['bugbot-status-card-head'] = 'unrelated';
    expect(hasNativeWorkflowCoordination(missingHead, 'copilot-pull-requests', group)).toBe(false);
    const missingResult = dependent();
    missingResult.jobs['acknowledge-bugbot-status-card'].steps[0].env.COPILOT_BUGBOT_SOURCE_JOB_RESULT = 'unrelated';
    expect(hasNativeWorkflowCoordination(missingResult, 'copilot-pull-requests', group)).toBe(false);
  });
  it('does not infer a trusted producer when the native source has no step list', () => {
    const missingProducer = dependent();
    missingProducer.jobs['copilot-pull-requests'].steps = undefined as never;
    expect(hasNativeWorkflowCoordination(missingProducer, 'copilot-pull-requests', group)).toBe(false);
  });
  it('rejects a matrix that would run multiple Check acknowledgers for one handoff', () => {
    const fanout = dependent();
    Object.assign(fanout.jobs['acknowledge-bugbot-status-card'], { strategy: { matrix: { shard: [1, 2] } } });
    expect(hasNativeWorkflowCoordination(fanout, 'copilot-pull-requests', group)).toBe(false);
  });
  it.each([
    ['pull_request', undefined, 21, group],
    ['pull_request_review', undefined, 21, group.replace('analysis', 'review-state')],
    ['push', 'refs/heads/feature/work', undefined, 'copilot-push-${{ github.repository }}-${{ github.ref_name }}'],
  ])('recognizes the exact %s lane with valid resource identity', (eventName, ref, pullRequestNumber, expected) => {
    expect(expectedNativeWorkflowGroup({ ...query, nativeCoordination: { ...native, eventName, ref, pullRequestNumber } })).toBe(expected);
    expect(hasNativeWorkflowCoordination(workflow({ group: expected, 'cancel-in-progress': true }), 'review', expected)).toBe(true);
  });

  it.each([
    { nativeCoordination: undefined },
    { currentRunId: Number.NaN }, { currentRunId: 0 },
    { workflowIdentifier: '../custom.yml' }, { workflowIdentifier: undefined },
    { nativeCoordination: { ...native, workflowRef: 'elsewhere/repo/.github/workflows/custom.yml@main' } },
    { nativeCoordination: { ...native, workflowRef: 'org/repo/.github/workflows/custom.yml@' } },
    { nativeCoordination: { ...native, workflowRevision: 'main' } },
    { nativeCoordination: { ...native, jobId: '' } },
    { nativeCoordination: { ...native, pullRequestNumber: 0 } },
    { nativeCoordination: { ...native, pullRequestNumber: undefined } },
    { nativeCoordination: { ...native, pullRequestNumber: 1.5 } },
    { nativeCoordination: { ...native, eventName: 'issues' } },
    { nativeCoordination: { ...native, eventName: 'push', ref: 'refs/tags/v3' } },
    { nativeCoordination: { ...native, eventName: 'push', ref: undefined } },
    { nativeCoordination: { ...native, eventName: 'push', ref: 'refs/heads/', pullRequestNumber: undefined } },
  ])('retains the conservative queue for invalid or unrelated metadata %j', patch => {
    expect(expectedNativeWorkflowGroup({ ...query, ...patch })).toBeUndefined();
  });

  it.each([
    undefined, null, [], {}, { concurrency: {} }, { jobs: [] }, { jobs: { review: null } },
    { jobs: { review: { uses: 'org/repo/workflow.yml@v1', concurrency: { group, 'cancel-in-progress': true } } } },
    { ...workflow(), concurrency: 'outer' },
    { jobs: { ...workflow().jobs, other: { uses: 'org/repo/workflow.yml@v1' } } },
    workflow('custom'), workflow({ group: 'custom', 'cancel-in-progress': true }),
    workflow({ group, 'cancel-in-progress': false }),
    workflow({ group, 'cancel-in-progress': '${{ true }}' }),
    workflow({ group, 'cancel-in-progress': true, queue: 'max' }),
  ])('does not infer native protection from a custom or incomplete workflow %j', value => {
    expect(hasNativeWorkflowCoordination(value, 'review', group)).toBe(false);
  });

  it('accepts explicit single-pending native queue semantics', () => {
    expect(hasNativeWorkflowCoordination(workflow({ group, 'cancel-in-progress': true, queue: 'single' }), 'review', group)).toBe(true);
  });
});


describe('native issue lifecycle serialization', () => {
  const issueGroup = 'copilot-issue-${{ github.repository }}-${{ github.event.issue.number }}';
  const issueQuery = { ...query, nativeCoordination: { ...native, eventName: 'issues', issueNumber: 21 } };
  const definition = { concurrency: { group: issueGroup, 'cancel-in-progress': false, queue: 'max' }, jobs: {
    admission: { steps: [] }, work: { steps: [], needs: 'admission' },
  } };
  it('recognizes outer per-issue coordination covering admission and work before runner acquisition', () => {
    expect(expectedNativeWorkflowGroup(issueQuery)).toBe(issueGroup);
    expect(hasNativeWorkflowCoordination(definition, 'work', issueGroup)).toBe(true);
  });
  it.each([0, -1, 1.5, undefined, Number.MAX_SAFE_INTEGER + 1])('retains the conservative fence for invalid native issue %s', issueNumber => {
    expect(expectedNativeWorkflowGroup({ ...issueQuery, nativeCoordination: { ...issueQuery.nativeCoordination, issueNumber } })).toBeUndefined();
  });
  it.each([
    { ...definition, concurrency: { ...definition.concurrency, queue: 'single' } },
    { ...definition, concurrency: { ...definition.concurrency, 'cancel-in-progress': true } },
    { ...definition, concurrency: { ...definition.concurrency, group: 'global' } },
    { ...definition, jobs: { work: { uses: 'org/repo/callee.yml@v3' } } },
    { ...definition, jobs: { work: { steps: [], concurrency: { group: 'nested' } } } },
    { ...definition, jobs: {} },
  ])('never substitutes a canceling, replacing, reusable or unrelated contract %j', workflow => {
    expect(hasNativeWorkflowCoordination(workflow, 'work', issueGroup)).toBe(false);
  });
});
