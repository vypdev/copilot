import { renderSddOwnershipInstructions, resolveRetainedSddMergeQuestion } from '../sdd_ownership_prompt_policy';
import type { SddPlan } from '../../../domain/pre_branch_sdd';

const plan: SddPlan = { action: 'update', path: 'specs/payments.md', capabilityId: 'payments',
  reason: 'Existing owner', questions: [] };
const linked = { kind: 'linked-owner' as const, plan, branchName: 'feature/42-change',
  sourceSha: 'b'.repeat(40), parentBranch: 'develop', firstCommitSha: 'a'.repeat(40) };

it('explains that a verified retained SDD branch, not its historical parent, is the revision source', () => {
  const prompt = renderSddOwnershipInstructions(linked);
  expect(prompt).toContain('feature/42-change');
  expect(prompt).toContain('b'.repeat(40));
  expect(prompt).toContain('a'.repeat(40));
  expect(prompt).toContain('historical parent');
  expect(prompt).toContain('not a prerequisite for drafting or publishing a revision');
});

it('discards only the false first-SDD merge prerequisite after a verified first publication', () => {
  const falseMerge = { ...plan, questions: [{ id: 'Q1', owner: 'maintainer' as const,
    text: 'Can the prerequisite merge containing the first Action-verified SDD be completed on the selected base before branch readiness?' }] };
  expect(resolveRetainedSddMergeQuestion(falseMerge, linked).questions).toEqual([]);
  const spanish = { ...plan, questions: [{ id: 'Q1', owner: 'maintainer' as const,
    text: '¿Debe fusionarse el primer SDD de esta incidencia en la rama base antes de revisar la rama?' }] };
  expect(resolveRetainedSddMergeQuestion(spanish, linked).questions).toEqual([]);
  expect(resolveRetainedSddMergeQuestion(falseMerge, { ...linked, firstCommitSha: undefined }).questions).toHaveLength(1);
  const releaseQuestion = { ...plan, questions: [{ id: 'Q1', owner: 'maintainer' as const,
    text: 'Should the first SDD be merged before the production release?' }] };
  expect(resolveRetainedSddMergeQuestion(releaseQuestion, linked).questions).toHaveLength(1);
  const mixed = { ...falseMerge, questions: [...falseMerge.questions, { id: 'Q2', owner: 'maintainer' as const,
    text: 'What public canary should be selected?' }] };
  expect(resolveRetainedSddMergeQuestion(mixed, linked).questions).toHaveLength(2);
});

it('retains a merge question about a different issue even if it mentions a first SDD', () => {
  const external = { ...plan, questions: [{ id: 'Q1', owner: 'maintainer' as const,
    text: 'Has the first Action-verified SDD of issue 12 been merged into the selected base before branch readiness?' }] };
  expect(resolveRetainedSddMergeQuestion(external, linked).questions).toEqual(external.questions);
});
