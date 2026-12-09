import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SetupBatchOperation } from '../../domain/setup_batch';
import { SetupBatchJournalAdapter } from '../setup_batch_journal_adapter';

jest.mock('node:fs/promises', () => {
  const actual = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
  return { ...actual, open: jest.fn(actual.open) };
});
const actual = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
const id = 'a67c8e40-93be-43ed-a7ed-e07378c7e773';
const previous: SetupBatchOperation = { schemaVersion: 1, operationId: id, organization: 'acme', targets: [{ repositoryId: 7,
  repository: 'repo', defaultBranch: 'master', baseSha: 'a'.repeat(40), planDigest: 'b'.repeat(64), status: 'ready', effects: [] }] };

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
      // Keep the real handle safe during teardown even if ordering regresses.
      if (pendingSync) await pendingSync;
      await close();
    };
    return file;
  });
  return { entered, released, observed };
}

describe('batch journal real-file durability barriers', () => {
  let folder: string;
  beforeEach(async () => {
    jest.mocked(open).mockReset().mockImplementation(actual.open);
    folder = await mkdtemp(join(tmpdir(), 'copilot-batch-durability-'));
  });
  afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

  it.each(['creation', 'replacement'] as const)('waits for the actual durable flush before closing or publishing a %s', async kind => {
    const path = join(folder, `${id}.json`);
    if (kind === 'replacement') await writeFile(path, JSON.stringify(previous), { mode: 0o600, flag: 'wx' });
    const replacement: SetupBatchOperation = { ...previous, targets: [{ ...previous.targets[0], status: 'partial' }] };
    const journal = new SetupBatchJournalAdapter(folder), gate = nextSyncBarrier();
    let completed = false;
    const operation = journal.save(replacement).then(() => { completed = true; });
    try {
      expect(await Promise.race([gate.entered.promise.then(() => 'sync'), operation.then(() => 'completed')])).toBe('sync');
      expect(completed).toBe(false);
      expect(gate.observed.closeCalled).toBe(false);
      expect(await journal.load(id)).toEqual(kind === 'replacement' ? previous : undefined);
      gate.released.release();
      await operation;
      expect(completed).toBe(true);
      expect(gate.observed.closeCalled).toBe(true);
      expect(await readdir(folder)).toEqual([`${id}.json`]);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(replacement);
    } finally { gate.released.release(); await operation.catch(() => undefined); }
  });
});
