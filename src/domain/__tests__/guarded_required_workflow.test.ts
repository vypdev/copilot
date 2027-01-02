import { GUARDED_WORKFLOW_SHA_EXPRESSION, inspectGuardedRequiredWorkflow,
    isImmutableGuardedGateCheckoutRef } from '../guarded_required_workflow';

const trusted = {
    path: '.github/workflows/copilot_pull_request.yml',
    ref: 'refs/heads/master',
    repository_id: 891781467,
    sha: 'a'.repeat(40),
};
const rule = (workflows: unknown) => ({ type: 'workflows', parameters: { workflows } });

describe('guarded required workflow rules', () => {
    it('accepts only immutable checkout identities for a guarded gate', () => {
        expect(isImmutableGuardedGateCheckoutRef(GUARDED_WORKFLOW_SHA_EXPRESSION)).toBe(true);
        expect(isImmutableGuardedGateCheckoutRef('a'.repeat(40))).toBe(true);
        for (const ref of ['v3', 'main', 'refs/heads/master', 'a'.repeat(12), 'a'.repeat(64),
            '0'.repeat(40), ` ${'a'.repeat(40)}`, '${{ github.head_ref }}', undefined]) {
            expect(isImmutableGuardedGateCheckoutRef(ref)).toBe(false);
        }
    });
    it('recognizes one immutable trusted source in effective branch rules', () => {
        expect(inspectGuardedRequiredWorkflow([rule([trusted])])).toEqual({
            required: true, pinnedToTrustedSource: true, sourceSha: 'a'.repeat(40),
        });
    });

    it('ignores a separate valid workflow whose filename contains spaces', () => {
        expect(inspectGuardedRequiredWorkflow([rule([trusted, {
            ...trusted, path: '.github/workflows/Other Required Workflow.yaml',
        }])])).toEqual({ required: true, pinnedToTrustedSource: true, sourceSha: 'a'.repeat(40) });
    });

    it.each([
        [[], false],
        [[rule([{ ...trusted, path: '.github/workflows/other.yml' }])], false],
        [[rule([trusted, trusted])], true],
        [[rule([{ ...trusted, ref: 'refs/heads/feature/candidate' }])], true],
        [[rule([{ ...trusted, repository_id: 1 }])], true],
        [[rule([{ ...trusted, sha: 'not-a-commit' }])], true],
        [[rule('invalid')], true],
        [[rule([])], true],
        [[rule([{}])], true],
        [[rule([{ path: 42 }])], true],
        [[rule([{ ...trusted, path: 42 }])], true],
        [[rule([{ ...trusted, path: '.github/workflows/other.yml' }, {}])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/../other.yml' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other\nname.yml' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other\u0085name.yml' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other\u2028name.yml' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other\u2029name.yml' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other.yml\n' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other.yml\r' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other.yml\u2028' }])], true],
        [[rule([trusted, { ...trusted, path: '.github/workflows/other.yml\u2029' }])], true],
        [[rule([{ ...trusted, path: '.github/workflows/copilot_pull_request.yml\n' }])], true],
    ])('does not trust an absent, ambiguous, or candidate-owned rule', (rules, required) => {
        expect(inspectGuardedRequiredWorkflow(rules as unknown[])).toEqual({
            required, pinnedToTrustedSource: false,
        });
    });
});
