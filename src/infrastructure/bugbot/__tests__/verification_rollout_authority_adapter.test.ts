import { generateKeyPairSync, sign } from 'node:crypto';
import type { BugbotRolloutClaims } from '../../../domain/bugbot/verification_rollout_policy';
import { buildAgentTasksFromInputs } from '../../../actions/agent_input_builder';
import { readBugbotVerifierOverrides, resolveBugbotShadowConfiguration } from '../../../application/policies/bugbot_shadow_configuration_policy';
import { bugbotRolloutPolicyDigest, canonicalBugbotRolloutClaims } from '../verification_rollout_signature';
import { readBugbotRolloutAuthority, readTrustedBugbotProducerAuthority,
    type BugbotRolloutAdapterInput, type BugbotTrustedProducerAdapterInput } from '../verification_rollout_authority_adapter';

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const a = { provider: 'codex', modelProvider: 'openai', model: 'gpt-6-luna', effort: null } as const;
const workflowRef = 'vypdev/copilot/.github/workflows/copilot_pull_request_approval.yml@refs/heads/master';
const producerWorkflowRef = 'vypdev/copilot/.github/workflows/copilot_bugbot_verification_producer.yml@refs/heads/master';
const claims = (): BugbotRolloutClaims => {
    const policy: BugbotRolloutClaims = {
    version: 1, repositoryId: 123, observerWorkflowRef: workflowRef,
    observerWorkflowSha: 'a'.repeat(40), workflowId: 456, sourceAppId: 789,
    policyDigest: 'b'.repeat(64), generation: 2, mode: 'enforced', detector: a, verifier: a,
    };
    return { ...policy, policyDigest: bugbotRolloutPolicyDigest(policy) };
};

function envelope(policy: BugbotRolloutClaims, mutatePayload?: (payload: string) => string): string {
    const payload = (mutatePayload ?? (value => value))(canonicalBugbotRolloutClaims(policy));
    const encoded = Buffer.from(payload).toString('base64url');
    const signature = sign(null, Buffer.from(`v1.${encoded}`, 'ascii'), keys.privateKey).toString('base64url');
    return `v1.${encoded}.${signature}`;
}

function fixture(overrides: Partial<BugbotRolloutAdapterInput> = {}, policy = claims()): BugbotRolloutAdapterInput {
    const values: Record<string, string> = { 'bugbot-verification-mode': 'enforced' };
    const input = {
        eventName: 'workflow_run', ref: 'refs/heads/master', observerWorkflowRef: workflowRef,
        observerWorkflowSha: 'a'.repeat(40),
        repository: { id: 123, fullName: 'vypdev/copilot', defaultBranch: 'master' },
        producer: { workflowId: 456, checkSuiteId: 1001, headSha: 'a'.repeat(40) },
        environment: { BUGBOT_ROLLOUT_POLICY: envelope(policy), BUGBOT_ROLLOUT_MIN_GENERATION: '2',
            AGENT_ALLOWED_MODEL_PROVIDERS: 'openai', AGENT_ALLOWED_MODELS: 'openai/gpt-6-luna,openai/gpt-6-astra' },
        readInput: (key: string) => values[key] ?? '',
        readTrustedPublicKey: () => publicKey,
        readSourceAppId: async () => 789,
        resolveAuthenticatedProducer: async () => ({ workflowId: 456, checkSuiteId: 1001 }),
        ...overrides,
    };
    return { ...input, resolveEffectivePair: overrides.resolveEffectivePair ?? (() => {
        const tasks = buildAgentTasksFromInputs(input.readInput, input.environment);
        const detector = tasks.reviewer ?? tasks.findings;
        return { detector, verifier: resolveBugbotShadowConfiguration(detector,
            readBugbotVerifierOverrides(input.readInput, input.environment)) };
    }) };
}

function producerFixture(overrides: Partial<BugbotTrustedProducerAdapterInput> = {}): BugbotTrustedProducerAdapterInput {
    const observer = fixture();
    return {
        eventName: 'workflow_run', ref: 'refs/heads/master', workflowRef: producerWorkflowRef,
        workflowSha: 'a'.repeat(40), repository: observer.repository,
        nativeRunId: 100, nativeAttempt: 1, environment: observer.environment,
        readInput: observer.readInput, readTrustedPublicKey: () => publicKey,
        resolveEffectivePair: observer.resolveEffectivePair,
        readNativeRun: async () => ({ id: 100, attempt: 1, workflowId: 456, checkSuiteId: 1001,
            headRepositoryId: 123, headSha: 'a'.repeat(40), event: 'workflow_run' }),
        readSourceAppId: async () => 789,
        ...overrides,
    };
}

describe('installed Bugbot rollout authority adapter', () => {
    it('admits only a signed policy bound to the authenticated observer and producer (C01)', async () => {
        await expect(readBugbotRolloutAuthority(fixture())).resolves.toEqual({
            mode: 'enforced', policyDigest: claims().policyDigest, generation: 2, workflowId: 456, sourceAppId: 789,
        });
    });

    it('rejects a missing policy before any source App or model call (C02)', async () => {
        const readSourceAppId = jest.fn(async () => 789);
        const input = fixture({ environment: {}, readSourceAppId });
        await expect(readBugbotRolloutAuthority(input)).rejects.toThrow(/unavailable/);
        expect(readSourceAppId).not.toHaveBeenCalled();
    });

    it('rejects a forged signature and an unpinned verification key (C02)', async () => {
        const valid = fixture();
        const signed = valid.environment.BUGBOT_ROLLOUT_POLICY!;
        const forged = signed.slice(0, -1) + (signed.slice(-1) === 'A' ? 'B' : 'A');
        await expect(readBugbotRolloutAuthority(fixture({ environment: { ...valid.environment,
            BUGBOT_ROLLOUT_POLICY: forged } }))).rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture({ readTrustedPublicKey: () => 'invalid' }))).rejects.toThrow(/unavailable/);
    });

    it('rejects a validly signed noncanonical or self-inconsistent policy', async () => {
        const valid = claims();
        const noncanonical = envelope(valid, payload => payload.replace('"version":1,', '"version":1,"version":1,'));
        const wrongDigest = envelope({ ...valid, policyDigest: 'f'.repeat(64) });
        for (const signed of [noncanonical, wrongDigest]) {
            await expect(readBugbotRolloutAuthority(fixture({ environment: { ...fixture().environment,
                BUGBOT_ROLLOUT_POLICY: signed } }))).rejects.toThrow(/unavailable/);
        }
    });

    it('rejects foreign repository, workflow, and App identities (C02)', async () => {
        await expect(readBugbotRolloutAuthority(fixture({ repository: { id: 124,
            fullName: 'vypdev/other', defaultBranch: 'master' } }))).rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture({ resolveAuthenticatedProducer: async () => ({
            workflowId: 457, checkSuiteId: 1001 }) }))).rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture({ readSourceAppId: async () => 790 }))).rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture({ readSourceAppId: async () => {
            throw new Error('untrusted provider response');
        } }))).rejects.toThrow('Trusted Bugbot rollout authority is unavailable or does not match this workflow.');
    });

    it('rejects a CI wakeup even when another producer run succeeded', async () => {
        const resolveAuthenticatedProducer = jest.fn(async () => ({ workflowId: 456, checkSuiteId: 2002 }));
        const readSourceAppId = jest.fn(async (id: number) => id === 2002 ? 789 : undefined);
        await expect(readBugbotRolloutAuthority(fixture({ producer: { workflowId: 999, checkSuiteId: 1001, headSha: 'a'.repeat(40) },
            resolveAuthenticatedProducer, readSourceAppId }))).rejects.toThrow(/unavailable/);
        expect(resolveAuthenticatedProducer).toHaveBeenCalledWith(456);
        expect(readSourceAppId).not.toHaveBeenCalled();
        await expect(readBugbotRolloutAuthority(fixture({ producer: { workflowId: 999, checkSuiteId: 1001, headSha: 'a'.repeat(40) },
            resolveAuthenticatedProducer: async () => undefined }))).rejects.toThrow(/unavailable/);
    });

    it('rejects a failed or stale direct Bugbot wakeup instead of reusing an older successful producer', async () => {
        await expect(readBugbotRolloutAuthority(fixture({ resolveAuthenticatedProducer: async () => undefined })))
            .rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture({ producer: { workflowId: 456, checkSuiteId: 2002, headSha: 'a'.repeat(40) } })))
            .rejects.toThrow(/unavailable/);
    });

    it('retains independently selected effective A and B identities for a second project (C03)', async () => {
        const other = { ...claims(), repositoryId: 124, observerWorkflowRef:
            'vypdev/other/.github/workflows/copilot_pull_request_approval.yml@refs/heads/main',
        observerWorkflowSha: 'c'.repeat(40), detector: { ...a, model: 'gpt-6-astra' }, verifier: a };
        const values: Record<string, string> = { 'bugbot-verification-mode': 'enforced',
            'reviewer-model': 'gpt-6-astra', 'bugbot-verifier-model': 'gpt-6-luna' };
        const signedOther = { ...other, policyDigest: bugbotRolloutPolicyDigest(other) };
        const input = fixture({ repository: { id: 124, fullName: 'vypdev/other', defaultBranch: 'main' },
            ref: 'refs/heads/main', observerWorkflowRef: other.observerWorkflowRef,
            observerWorkflowSha: other.observerWorkflowSha,
            producer: { workflowId: 456, checkSuiteId: 1001, headSha: other.observerWorkflowSha },
            environment: { ...fixture().environment, BUGBOT_ROLLOUT_POLICY: envelope(signedOther) },
            readInput: key => values[key] ?? '' }, signedOther);
        await expect(readBugbotRolloutAuthority(input)).resolves.toMatchObject({ generation: 2, workflowId: 456 });
    });

    it('rejects unsupported verifier routes and allowlist violations before source dispatch (C04)', async () => {
        const values = { 'bugbot-verification-mode': 'enforced', 'bugbot-verifier-provider': 'cursor',
            'bugbot-verifier-model': 'any', 'bugbot-verifier-effort': 'high' };
        const readSourceAppId = jest.fn(async () => 789);
        await expect(readBugbotRolloutAuthority(fixture({ readInput: key => values[key as keyof typeof values] ?? '',
            readSourceAppId }))).rejects.toThrow(/unavailable/);
    });

    it('does not mint authority from PR-head workflows or ordinary inputs (C05)', async () => {
        await expect(readBugbotRolloutAuthority(fixture({ eventName: 'pull_request', ref: 'refs/pull/42/merge' })))
            .rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture({ observerWorkflowRef:
            'vypdev/copilot/.github/workflows/copilot_pull_request.yml@refs/heads/master' })))
            .rejects.toThrow(/unavailable/);
    });

    it('rejects an older policy generation while allowing repeated current observations (C08)', async () => {
        await expect(readBugbotRolloutAuthority(fixture({ environment: { ...fixture().environment,
            BUGBOT_ROLLOUT_MIN_GENERATION: '3' } }))).rejects.toThrow(/unavailable/);
        await expect(readBugbotRolloutAuthority(fixture())).resolves.toMatchObject({ generation: 2 });
        await expect(readBugbotRolloutAuthority(fixture())).resolves.toMatchObject({ generation: 2 });
    });

    it('keeps failure output bounded and free of policy/model content (C09)', async () => {
        const input = fixture({ environment: { BUGBOT_ROLLOUT_POLICY: 'private-envelope',
            BUGBOT_ROLLOUT_MIN_GENERATION: '2' } });
        await expect(readBugbotRolloutAuthority(input)).rejects.toThrow(
            'Trusted Bugbot rollout authority is unavailable or does not match this workflow.');
    });

    it('is read-only and skips the signed source entirely while production is disabled (C10)', async () => {
        const readTrustedPublicKey = jest.fn(() => publicKey);
        const readSourceAppId = jest.fn(async () => 789);
        await expect(readBugbotRolloutAuthority(fixture({ readInput: () => 'disabled',
            readTrustedPublicKey, readSourceAppId }))).resolves.toBeUndefined();
        expect(readTrustedPublicKey).not.toHaveBeenCalled();
        expect(readSourceAppId).not.toHaveBeenCalled();
    });
});

describe('trusted default-branch Bugbot producer admission', () => {
    it('admits a native run only with the signed repository, workflow, App and pair', async () => {
        await expect(readTrustedBugbotProducerAuthority(producerFixture())).resolves.toEqual({
            mode: 'enforced', policyDigest: claims().policyDigest, generation: 2, workflowId: 456, sourceAppId: 789,
        });
    });

    it('rejects PR-head code, foreign repositories and stale default-branch revisions', async () => {
        const valid = producerFixture();
        for (const change of [
            { workflowRef: 'vypdev/copilot/.github/workflows/copilot_pull_request.yml@refs/heads/master' },
            { workflowSha: 'c'.repeat(40) },
            { ref: 'refs/pull/42/merge' },
            { repository: { id: 124, fullName: 'vypdev/copilot', defaultBranch: 'master' } },
            { readNativeRun: async () => ({ id: 100, attempt: 1, workflowId: 456, checkSuiteId: 1001,
                headRepositoryId: 999, headSha: 'a'.repeat(40), event: 'workflow_run' }) },
        ]) await expect(readTrustedBugbotProducerAuthority({ ...valid, ...change })).rejects.toThrow(/unavailable/);
    });

    it('rejects wrong native run, attempt, workflow, App and unsupported model before dispatch', async () => {
        const valid = producerFixture();
        const run = await valid.readNativeRun();
        for (const change of [
            { nativeRunId: 101 }, { nativeAttempt: 2 },
            { readNativeRun: async () => ({ ...run!, workflowId: 457 }) },
            { readSourceAppId: async () => 790 },
            { resolveEffectivePair: () => ({ detector: { provider: 'codex', modelProvider: 'openai', model: 'other' } as never,
                verifier: { provider: 'codex', modelProvider: 'openai', model: 'gpt-6-luna' } as never }) },
        ]) await expect(readTrustedBugbotProducerAuthority({ ...valid, ...change })).rejects.toThrow(/unavailable/);
    });

    it('reads no signing material or GitHub run while disabled', async () => {
        const readTrustedPublicKey = jest.fn(() => publicKey);
        const readNativeRun = jest.fn(producerFixture().readNativeRun);
        await expect(readTrustedBugbotProducerAuthority(producerFixture({ readInput: () => 'disabled',
            readTrustedPublicKey, readNativeRun }))).rejects.toThrow(/unavailable/);
        expect(readTrustedPublicKey).not.toHaveBeenCalled();
        expect(readNativeRun).not.toHaveBeenCalled();
    });

    it('rejects missing policy, invalid generation, and a non-workflow wakeup before native reads', async () => {
        const valid = producerFixture();
        const readNativeRun = jest.fn(valid.readNativeRun);
        for (const change of [
            { environment: { ...valid.environment, BUGBOT_ROLLOUT_POLICY: '' } },
            { environment: { ...valid.environment, BUGBOT_ROLLOUT_MIN_GENERATION: '0' } },
            { eventName: 'pull_request' },
        ]) await expect(readTrustedBugbotProducerAuthority({ ...valid, readNativeRun, ...change }))
            .rejects.toThrow('Trusted Bugbot producer authority is unavailable');
        expect(readNativeRun).not.toHaveBeenCalled();
    });

    it('rejects invalid key material, native-read failures, and unavailable source App identity', async () => {
        const valid = producerFixture();
        for (const change of [
            { readTrustedPublicKey: () => 'invalid key' },
            { readNativeRun: async () => undefined },
            { readNativeRun: async () => { throw new Error('untrusted native failure'); } },
            { readSourceAppId: async () => undefined },
            { readSourceAppId: async () => { throw new Error('untrusted source failure'); } },
            { resolveEffectivePair: () => { throw new Error('unsupported model input'); } },
        ]) await expect(readTrustedBugbotProducerAuthority({ ...valid, ...change }))
            .rejects.toThrow('Trusted Bugbot producer authority is unavailable');
    });
});
