import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyGuardedWorkflowSource } from '../guarded_workflow_source_provenance';

const source = readFileSync(join(process.cwd(), '.github/workflows/copilot_pull_request.yml'), 'utf8');
const file = (text: string) => ({ type: 'file', encoding: 'base64', content: Buffer.from(text).toString('base64') });
const sha = 'a'.repeat(40);

describe('guarded workflow source provenance', () => {
    it('requires an ancestor of master with the actual terminal gate', async () => {
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'ahead' }), async () => file(source))).toBe(true);
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'diverged' }), async () => file(source))).toBe(false);
    });

    it('rejects a trusted revision whose workflow lacks the gate', async () => {
        const older = source.replace('if: ${{ always() }}', 'if: ${{ false }}');
        expect(await verifyGuardedWorkflowSource(sha, async () => ({ status: 'identical' }), async () => file(older))).toBe(false);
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
