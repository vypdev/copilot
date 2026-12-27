import fs from 'node:fs';
import { join } from 'node:path';
import { nativeSession, readNativeRecord, writeNativeRecord } from '../native_verification_protocol';
import { verificationCandidateIdentity } from '../native_verification_candidate';
import { stageNativeVerificationAction, cleanupNativeVerificationAction } from '../native_verification_staging';
import { nativeVerificationFixture } from './native_verification_fixture';

describe('native session provenance and filesystem contracts', () => {
    let f: ReturnType<typeof nativeVerificationFixture>;
    beforeEach(() => { f = nativeVerificationFixture(); });
    afterEach(() => { jest.restoreAllMocks(); f.cleanup(); });
    it('reads atomically published operation records and absent records', () => {
        writeNativeRecord(f.session, 'record.json', { value: 42 }); expect(readNativeRecord(f.session, 'record.json')).toEqual({ value: 42 });
        expect(readNativeRecord(f.session, 'absent.json')).toBeUndefined(); expect(nativeSession(f.session).pid).toBe(process.pid);
    });
    it.each(['run', 'attempt', 'job', 'workspace', 'pid', 'schemaVersion'])('rejects a session with mismatched %s', field => {
        const session = nativeSession(f.session); writeNativeRecord(f.session, 'session.json', { ...session, [field]: 'other' });
        expect(() => nativeSession(f.session)).toThrow('handoff-invalid');
    });
    it('rejects missing sessions', () => {
        fs.rmSync(join(f.session, 'session.json')); expect(() => nativeSession(f.session)).toThrow('handoff-invalid');
    });
    it('rejects arbitrary ticket roots before reading or cleaning them', () => {
        expect(() => nativeSession(f.root)).toThrow('handoff-invalid');
    });
    it('rejects writable operation directories on POSIX', () => {
        if (process.platform === 'win32') return;
        fs.chmodSync(f.session, 0o777); expect(() => nativeSession(f.session)).toThrow('handoff-invalid'); fs.chmodSync(f.session, 0o700);
    });
    it.each(['oversize', 'directory', 'hardlink', 'invalid-json'])('rejects %s records', kind => {
        const file = join(f.session, 'record.json');
        if (kind === 'directory') fs.mkdirSync(file);
        else if (kind === 'hardlink') { fs.writeFileSync(join(f.session, 'original'), '{}'); fs.linkSync(join(f.session, 'original'), file); }
        else fs.writeFileSync(file, kind === 'oversize' ? 'x'.repeat(16_385) : 'not json');
        expect(() => readNativeRecord(f.session, 'record.json')).toThrow('handoff-invalid');
    });
    it('rejects replaced records before consuming their content', () => {
        writeNativeRecord(f.session, 'record.json', {}); const original = fs.fstatSync;
        jest.spyOn(fs, 'fstatSync').mockImplementation(((fd: number, options: {bigint: true}) => ({ ...original(fd, options), ino: 0n })) as typeof fs.fstatSync);
        expect(() => readNativeRecord(f.session, 'record.json')).toThrow('handoff-invalid');
    });
    it('restores originals on explicit cancellation and makes cleanup idempotent', () => {
        fs.mkdirSync(f.action, { recursive: true }); fs.writeFileSync(join(f.action, 'action.yml'), 'original');
        stageNativeVerificationAction(f.setup as never, f.session); cleanupNativeVerificationAction(f.session, f.root); cleanupNativeVerificationAction(f.session, f.root);
        expect(fs.readFileSync(join(f.action, 'action.yml'), 'utf8')).toBe('original');
    });
    it('rejects a nonstandard Git metadata checkout', () => {
        fs.renameSync(join(f.root, '.git'), join(f.root, '.git-original')); fs.writeFileSync(join(f.root, '.git'), 'gitdir: elsewhere');
        expect(() => stageNativeVerificationAction(f.setup as never, f.session)).toThrow('native-workflow-required');
    });
    it('never overwrites a preexisting unowned staging directory', () => {
        fs.mkdirSync(f.staged); fs.writeFileSync(join(f.staged, 'action.yml'), 'unrelated');
        expect(() => stageNativeVerificationAction(f.setup as never, f.session)).toThrow('handoff-invalid');
        expect(fs.readFileSync(join(f.staged, 'action.yml'), 'utf8')).toBe('unrelated');
    });
    it('preserves an unowned broken staging link', () => {
        fs.symlinkSync(join(f.root, 'missing'), f.staged, process.platform === 'win32' ? 'junction' : 'dir');
        expect(() => stageNativeVerificationAction(f.setup as never, f.session)).toThrow('handoff-invalid');
        expect(fs.lstatSync(f.staged).isSymbolicLink()).toBe(true);
    });
    it('rejects malformed staging records without deleting unrelated content', () => {
        writeNativeRecord(f.session, 'staging.json', { target: '/other' });
        expect(() => cleanupNativeVerificationAction(f.session, f.root)).toThrow('handoff-invalid');
    });
    it('binds tracked contents, branch and staged content, not filesystem timestamps', async () => {
        const before = await verificationCandidateIdentity(f.root, f.runtime.environment);
        fs.utimesSync(join(f.root, 'manifest'), new Date(), new Date());
        expect(await verificationCandidateIdentity(f.root, f.runtime.environment)).toBe(before);
        f.git('checkout', '-b', 'other');
        const onOtherBranch = await verificationCandidateIdentity(f.root, f.runtime.environment);
        expect(onOtherBranch).not.toBe(before);
        fs.writeFileSync(join(f.root, 'manifest'), 'staged'); f.git('add', 'manifest');
        const staged = await verificationCandidateIdentity(f.root, f.runtime.environment);
        expect(staged).not.toBe(onOtherBranch);
        f.git('update-index', '--chmod=+x', 'manifest');
        expect(await verificationCandidateIdentity(f.root, f.runtime.environment)).not.toBe(staged);
    }, 30_000);
    it('streams a tracked diff larger than 16 MiB and still detects a byte change', async () => {
        const before = await verificationCandidateIdentity(f.root, f.runtime.environment);
        fs.writeFileSync(join(f.root, 'manifest'), Buffer.alloc(17 * 1024 * 1024, 0x61));
        const large = await verificationCandidateIdentity(f.root, f.runtime.environment);
        expect(large).not.toBe(before);
        expect(await verificationCandidateIdentity(f.root, f.runtime.environment)).toBe(large);
        fs.appendFileSync(join(f.root, 'manifest'), '!');
        expect(await verificationCandidateIdentity(f.root, f.runtime.environment)).not.toBe(large);
    }, 30_000);
    it('maps Git observation failure to a closed diagnostic without raw output', async () => {
        await expect(verificationCandidateIdentity(f.session, f.runtime.environment))
            .rejects.toThrow('candidate-changed');
    });
    it('rejects excessive publishable untracked files', async () => {
        for (let i = 0; i < 257; i++) fs.writeFileSync(join(f.root, `untracked-${i}`), 'x');
        await expect(verificationCandidateIdentity(f.root, f.runtime.environment)).rejects.toThrow('candidate-changed');
    });
    it('binds untracked file content and links without following the link', async () => {
        fs.writeFileSync(join(f.root, 'untracked'), 'one'); const before = await verificationCandidateIdentity(f.root, f.runtime.environment);
        fs.writeFileSync(join(f.root, 'untracked'), 'two');
        expect(await verificationCandidateIdentity(f.root, f.runtime.environment)).not.toBe(before);
    });
});
