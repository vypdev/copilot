import { readFileSync } from 'node:fs';
import { classifyPullRequestReviewExecutable, hasTrustedPullRequestReviewExecutable,
    readApprovalWorkflowFile } from '../approval_review_executable_provenance';

const workflow = (uses: string) => Buffer.from(`jobs:\n  copilot-pull-requests:\n    steps:\n      - id: copilot\n        uses: ${uses}\n`);

describe('guarded Review executable provenance', () => {
    it.each(['vypdev/copilot@v3', `vypdev/copilot@${'a'.repeat(40)}`])('accepts identical base/head workflow content with a publisher-owned Action reference (%s)', action => {
        const bytes = workflow(action);
        expect(hasTrustedPullRequestReviewExecutable(bytes, bytes, bytes)).toBe(true);
    });

    it.each(['./', './.github/actions/copilot', 'other/copilot@v3', 'vypdev/copilot@feature', '${{ vars.ACTION }}'])('rejects a candidate-controlled or unrecognized Action reference (%s)', action => {
        const bytes = workflow(action);
        expect(hasTrustedPullRequestReviewExecutable(bytes, bytes, bytes)).toBe(false);
    });

    it('rejects a head workflow changed from the trusted base, including a changed checkout step', () => {
        const base = workflow('vypdev/copilot@v3');
        expect(classifyPullRequestReviewExecutable(base, workflow('./'), base)).toBe('head-changes-workflow');
        expect(hasTrustedPullRequestReviewExecutable(base, workflow('./'), base)).toBe(false);
        expect(hasTrustedPullRequestReviewExecutable(base, Buffer.concat([base, Buffer.from('# altered\n')]), base)).toBe(false);
    });

    it('rejects equal PR-controlled workflows with extra executable steps absent from the trusted default', () => {
        const authoritative = workflow('vypdev/copilot@v3');
        const candidate = Buffer.concat([authoritative, Buffer.from('      - run: echo untrusted\n')]);
        expect(classifyPullRequestReviewExecutable(candidate, candidate, authoritative)).toBe('base-differs-from-default');
        expect(hasTrustedPullRequestReviewExecutable(candidate, candidate, authoritative)).toBe(false);
    });

    it('distinguishes an untrusted published-action selection from a workflow migration', () => {
        const bytes = workflow('./');
        expect(classifyPullRequestReviewExecutable(bytes, bytes, bytes)).toBe('published-action-unverified');
    });

    it.each([
        'null',
        'jobs: {}',
        'jobs:\n  copilot-pull-requests: {}\n',
        'jobs:\n  copilot-pull-requests:\n    steps: []\n',
        'jobs:\n  copilot-pull-requests:\n    steps:\n      - id: copilot\n        uses: vypdev/copilot@v3\n      - id: copilot\n        uses: vypdev/copilot@v3\n',
        'jobs: [invalid]',
        'jobs: [',
    ])('rejects missing, duplicate and malformed producer steps', source => {
        const bytes = Buffer.from(source);
        expect(hasTrustedPullRequestReviewExecutable(bytes, bytes, bytes)).toBe(false);
    });

    it('accepts only a bounded canonical GitHub file response', () => {
        const bytes = workflow('vypdev/copilot@v3');
        const content = bytes.toString('base64');
        expect(readApprovalWorkflowFile({ type: 'file', encoding: 'base64', content })).toEqual(bytes);
        expect(readApprovalWorkflowFile([{ type: 'file', encoding: 'base64', content }])).toBeUndefined();
        expect(readApprovalWorkflowFile({ type: 'file', encoding: 'base64', content: `${content}bad` })).toBeUndefined();
        expect(readApprovalWorkflowFile({ type: 'file', encoding: 'base64', content: 'a'.repeat(600000) })).toBeUndefined();
        expect(readApprovalWorkflowFile({ type: 'symlink', encoding: 'base64', content })).toBeUndefined();
    });

    it.each(['.github/workflows/copilot_pull_request.yml', 'setup/workflows/copilot_pull_request.yml'])('keeps the installed Review producer on the same trust boundary (%s)', path => {
        const bytes = readFileSync(path);
        expect(hasTrustedPullRequestReviewExecutable(bytes, bytes, bytes)).toBe(true);
    });
});
