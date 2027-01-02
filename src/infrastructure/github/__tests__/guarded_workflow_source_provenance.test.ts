import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyGuardedWorkflowRunSource, verifyGuardedWorkflowSource } from '../guarded_workflow_source_provenance';
import trustedGateSource from '../../../application/policies/trusted_guarded_gate_source.json';

const source = readFileSync(join(process.cwd(), '.github/workflows/copilot_pull_request.yml'), 'utf8');
const file = (text: string) => ({ type: 'file', encoding: 'base64', content: Buffer.from(text).toString('base64') });
const sha = 'a'.repeat(40);
const workflowFile = { path: '.github/workflows/copilot_pull_request.yml', repositoryName: 'vypdev/copilot',
    repositoryFileUrl: `https://github.com/vypdev/copilot/blob/${sha}/.github/workflows/copilot_pull_request.yml` };
const verifyRun = (value: unknown, runId: number, revision: string, serverUrl = 'https://github.com') =>
    verifyGuardedWorkflowRunSource(value, runId, revision, serverUrl);

describe('guarded workflow source provenance', () => {
    it('binds a rerun to the executed ruleset file, not a PR-controlled file at the same path', () => {
        const run = { node: { databaseId: 50, file: workflowFile } };
        expect(verifyRun(run, 50, sha)).toBe(true);
        expect(verifyRun({ node: { databaseId: 50, file: {
            ...workflowFile, repositoryFileUrl: workflowFile.repositoryFileUrl.replace(sha, 'b'.repeat(40)),
        } } }, 50, sha)).toBe(false);
        expect(verifyRun({ node: { databaseId: 51, file: workflowFile } }, 50, sha)).toBe(false);
        expect(verifyRun({ node: { databaseId: 50, file: {
            ...workflowFile, repositoryName: 'foreign/copilot',
        } } }, 50, sha)).toBe(false);
        expect(verifyRun({ node: { databaseId: 50, file: {
            ...workflowFile, path: '.github/workflows/other.yml',
        } } }, 50, sha)).toBe(false);
        expect(verifyRun({ node: null }, 50, sha)).toBe(false);
        expect(verifyRun(run, 0, sha)).toBe(false);
        expect(verifyRun(run, 50, 'invalid')).toBe(false);
    });
    it('binds Enterprise executed-file URLs to the trusted installation origin', () => {
        const enterprise = 'https://ghe.example.test';
        const run = { node: { databaseId: 50, file: { ...workflowFile,
            repositoryFileUrl: `${enterprise}/vypdev/copilot/blob/${sha}/.github/workflows/copilot_pull_request.yml`,
        } } };
        expect(verifyRun(run, 50, sha, enterprise)).toBe(true);
        expect(verifyRun(run, 50, sha)).toBe(false);
        expect(verifyRun({ node: { databaseId: 50, file: workflowFile } }, 50, sha, enterprise)).toBe(false);
        expect(verifyRun(run, 50, sha, `${enterprise}/other`)).toBe(false);
        expect(verifyRun(run, 50, sha, 'http://ghe.example.test')).toBe(false);
        expect(verifyRun(run, 50, sha, 'https://user@ghe.example.test')).toBe(false);
    });
    it('requires an ancestor of master with the actual terminal gate', async () => {
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(source))).toBe(true);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'diverged' }), async () => file(source))).toBe(false);
    });

    it('1284 source pin: rejects a candidate gate commit until it is on reviewed master', async () => {
        const consumer = source.replace('ref: ${{ github.workflow_sha }}', `ref: ${trustedGateSource.sha}`);
        expect(consumer).not.toBe(source);
        const compare = jest.fn(async (revision: string) => ({ status: revision === sha ? 'ahead' : 'behind' }));
        expect(await verifyGuardedWorkflowSource(sha, compare, async () => file(consumer))).toBe(false);
        expect(compare).toHaveBeenCalledWith(trustedGateSource.sha);
        compare.mockImplementation(async () => ({ status: 'ahead' }));
        expect(await verifyGuardedWorkflowSource(sha, compare, async () => file(consumer))).toBe(true);
    });

    it.each([
        source.replace('opened, reopened, closed, synchronize', 'opened, reopened, closed, ready_for_review'),
        source.replace('opened, reopened, closed, synchronize', 'opened, reopened, closed, synchronize, ready_for_review'),
        source.replace('  pull_request:\n', '  workflow_dispatch:\n  pull_request:\n'),
    ])('rejects a pinned source with unsupported PR triggers', async weakened => {
        expect(weakened).not.toBe(source);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(weakened))).toBe(false);
    });

    it('rejects a trusted revision whose workflow lacks the gate', async () => {
        const older = source.replace("if: ${{ always() && github.event.action != 'closed' }}", 'if: ${{ false }}');
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'identical' }), async () => file(older))).toBe(false);
    });

    it('rejects a pinned workflow whose gate checkout can move through a release tag', async () => {
        const mutable = source.replace('repository: vypdev/copilot\n          ref: ${{ github.workflow_sha }}',
            'repository: vypdev/copilot\n          ref: v3');
        expect(mutable).not.toBe(source);
        const compare = jest.fn(async () => ({ status: 'ahead' }));
        expect(await verifyGuardedWorkflowSource(sha, compare,
            async () => file(mutable))).toBe(false);
        expect(compare).toHaveBeenCalledTimes(1);
        expect(compare).toHaveBeenCalledWith(sha);
    });

    it('trusts only the closed-event skip, never a skip for an open PR activity', async () => {
        const skipped = source.replace("if: ${{ always() && github.event.action != 'closed' }}",
            "if: ${{ always() && github.event.action != 'synchronize' }}");
        expect(skipped).not.toBe(source);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(skipped))).toBe(false);
    });

    it.each([
        ['gate job', source.replace('  guarded-review-merge-gate:\n', '  guarded-review-merge-gate:\n    continue-on-error: true\n')],
        ['gate verifier step', source.replace('        uses: ./.copilot-trusted-gate\n',
            '        uses: ./.copilot-trusted-gate\n        continue-on-error: true\n')],
        ['acknowledgment job', source.replace('  acknowledge-bugbot-status-card:\n',
            '  acknowledge-bugbot-status-card:\n    continue-on-error: true\n')],
    ])('rejects continue-on-error in the %s of the protected source', async (_label, weakened) => {
        expect(weakened).not.toBe(source);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(weakened))).toBe(false);
    });

    it.each([
        ['gate job', source.replace('  guarded-review-merge-gate:\n', '  guarded-review-merge-gate:\n    continue-on-error: false\n')],
        ['gate verifier step', source.replace('        uses: ./.copilot-trusted-gate\n',
            '        uses: ./.copilot-trusted-gate\n        continue-on-error: false\n')],
        ['acknowledgment job', source.replace('  acknowledge-bugbot-status-card:\n',
            '  acknowledge-bugbot-status-card:\n    continue-on-error: false\n')],
    ])('accepts a literal disabled continuation in the %s', async (_label, safe) => {
        expect(safe).not.toBe(source);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(safe))).toBe(true);
    });

    it('rejects a required workflow that declares cancel-in-progress even as false', async () => {
        const cancel = source.replace('      queue: max', '      cancel-in-progress: false\n      queue: max');
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(cancel))).toBe(false);
    });

    it('rejects malformed or unavailable source evidence', async () => {
        expect(await verifyGuardedWorkflowSource('invalid', async () => ({ status: 'ahead' }), async () => file(source))).toBe(false);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => ({ type: 'dir' }))).toBe(false);
        expect(await verifyGuardedWorkflowSource(sha, async () => { throw new Error('denied'); }, async () => file(source))).toBe(false);
    });
});
