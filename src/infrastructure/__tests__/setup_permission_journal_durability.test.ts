import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProbeJournalHandle, SetupPermissionProbeJournal } from '../setup_permission_probe_journal';

jest.mock('node:fs/promises', () => {
    const actual = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
    return { ...actual, open: jest.fn(actual.open) };
});
const actual = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
const refName = `copilot-permission-test-${'a'.repeat(32)}`;

function barrier() {
    let release!: () => void;
    const promise = new Promise<void>(resolve => { release = resolve; });
    return { promise, release };
}

function nextSyncBarrier() {
    const entered = barrier(), released = barrier(), observed = { closeCalled: false };
    jest.mocked(open).mockImplementationOnce(async (path, flags, mode) => {
        const file = await actual.open(path, flags, mode);
        const sync = file.sync.bind(file), close = file.close.bind(file);
        let pendingSync: Promise<void> | undefined;
        file.sync = () => {
            pendingSync = (async () => { entered.release(); await released.promise; await sync(); })();
            return pendingSync;
        };
        file.close = async () => {
            observed.closeCalled = true;
            // Record an early close attempt, but keep the controlled handle safe
            // during teardown if the production ordering regresses.
            if (pendingSync) await pendingSync;
            await close();
        };
        return file;
    });
    return { entered, released, observed };
}

describe('PAT journal real-file durability barriers', () => {
    let folder: string;
    beforeEach(async () => {
        jest.mocked(open).mockReset().mockImplementation(actual.open);
        folder = await mkdtemp(join(tmpdir(), 'copilot-pat-durability-'));
    });
    afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

    it('does not return a creation handle or close its file before the durable flush completes', async () => {
        const gate = nextSyncBarrier();
        let completed = false;
        const operation = new SetupPermissionProbeJournal(folder).begin({ owner: 'owner', repository: 'repo',
            scope: 'repository', probe: 'contents', name: refName }).then(handle => { completed = true; return handle; });
        try {
            expect(await Promise.race([gate.entered.promise.then(() => 'sync'), operation.then(() => 'completed')])).toBe('sync');
            expect(completed).toBe(false);
            expect(gate.observed.closeCalled).toBe(false);
            gate.released.release();
            await expect(operation).resolves.toBeInstanceOf(ProbeJournalHandle);
            expect(completed).toBe(true);
            expect(gate.observed.closeCalled).toBe(true);
            const names = await readdir(folder);
            expect(names).toHaveLength(1);
            expect(JSON.parse(await readFile(join(folder, names[0]), 'utf8'))).toEqual({ owner: 'owner', repository: 'repo',
                scope: 'repository', probe: 'contents', name: refName, version: 2, pid: process.pid });
        } finally { gate.released.release(); await operation.catch(() => undefined); }
    });

    it('keeps the previous recovery record until its replacement has completed its durable flush', async () => {
        const file = join(folder, `${'a'.repeat(32)}.json`);
        const entry = { owner: 'owner', repository: 'repo', scope: 'repository' as const, probe: 'contents' as const,
            name: refName, version: 2 as const, pid: process.pid };
        await writeFile(file, JSON.stringify(entry), { mode: 0o600 });
        const gate = nextSyncBarrier();
        let completed = false;
        const operation = new ProbeJournalHandle(file, entry).setReferenceSha('a'.repeat(40)).then(() => { completed = true; });
        try {
            expect(await Promise.race([gate.entered.promise.then(() => 'sync'), operation.then(() => 'completed')])).toBe('sync');
            expect(completed).toBe(false);
            expect(gate.observed.closeCalled).toBe(false);
            expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(entry);
            gate.released.release();
            await operation;
            expect(completed).toBe(true);
            expect(gate.observed.closeCalled).toBe(true);
            expect(await readdir(folder)).toEqual([`${'a'.repeat(32)}.json`]);
            expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ ...entry, referenceSha: 'a'.repeat(40) });
        } finally { gate.released.release(); await operation.catch(() => undefined); }
    });
});
