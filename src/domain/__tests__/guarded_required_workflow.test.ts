import { inspectGuardedRequiredWorkflow } from '../guarded_required_workflow';

const trusted = {
    path: '.github/workflows/copilot_pull_request.yml',
    ref: 'refs/heads/master',
    repository_id: 891781467,
    sha: 'a'.repeat(40),
};
const rule = (workflows: unknown) => ({ type: 'workflows', parameters: { workflows } });

describe('guarded required workflow rules', () => {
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
    ])('does not trust an absent, ambiguous, or candidate-owned rule', (rules, required) => {
        expect(inspectGuardedRequiredWorkflow(rules as unknown[])).toEqual({
            required, pinnedToTrustedSource: false,
        });
    });
});
