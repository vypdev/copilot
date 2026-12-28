import { issueWorkflowDiagnostic } from '../../domain/issue_workflow_diagnostic';
import { closedIssueReconciliationError } from '../../application/errors/closed_issue_reconciliation_error';
import type { Execution } from '../../data/model/execution';
import { Ai } from '../../data/model/ai';
import { Result } from '../../data/model/result';
import { emitBugbotShadowSummary, finishBotAuthoredPullRequestReview, finishGithubAction } from '../github_action_completion';
import { ApplicationError } from '../../application/errors/application_error';
import * as core from '@actions/core';
import type { DeploymentOperationSnapshot } from '../../domain/deployment_operation';
import { ResolveMessageCatalogUseCase } from '../../application/usecases/localization/resolve_message_catalog_use_case';
import { PublishResultUseCase } from '../../application/usecases/steps/common/publish_resume_use_case';
import { readBugbotDeferredStatusCardHandoff } from '../../application/policies/bugbot_deferred_status_card_handoff_policy';

jest.mock('@actions/core', () => ({ setOutput: jest.fn(), setFailed: jest.fn() }));

const mockPublishInvoke = jest.fn();
const mockStoreInvoke = jest.fn();
const mockSummaryPublish = jest.fn();
const mockEvidencePublish = jest.fn();

jest.mock('../../application/usecases/steps/common/publish_resume_use_case', () => ({
    PublishResultUseCase: jest.fn().mockImplementation(() => ({ invoke: mockPublishInvoke })),
}));

jest.mock('../../application/usecases/steps/common/store_configuration_use_case', () => ({
    ...jest.requireActual('../../application/usecases/steps/common/store_configuration_use_case'),
    StoreConfigurationUseCase: jest.fn().mockImplementation(() => ({ invoke: mockStoreInvoke })),
}));

jest.mock('../../utils/logger', () => ({ logInfo: jest.fn() }));

const recommendationState = {
    issueDescriptionFingerprint: 'description-hash',
    recommendationFingerprint: 'recommendation-hash',
    implementationPlanLocale: 'en-US',
    implementationPlan: {
        steps: [
            { title: 'Define', details: ['Contract'] },
            { title: 'Implement', details: [] },
            { title: 'Verify', details: ['Tests'] },
        ],
        acceptance: 'All relevant checks pass.',
    },
};
const structuredRecommendationState = recommendationState;

function deploymentOperation(): DeploymentOperationSnapshot {
    return {
        stateVersion: 1,
        revision: 3,
        operationId: 'operation-12345678',
        locale: { repository: 'es-ES', issue: 'fr-FR', pullRequest: 'de-DE', issueOverride: 'fr-FR', pullRequestOverride: 'de-DE' },
        kind: 'release',
        version: '3.4.0',
        title: 'Release',
        changelog: 'Changes',
        phase: 'promotion_pr_pending',
        strategy: 'production-lineage',
        prMode: 'auto',
        selectedPrMode: 'auto-merge',
        backmergeMode: 'auto',
        hotfixActiveReleasePolicy: 'prefer-release',
        cleanup: 'all',
        issueCompletion: 'close',
        presentationMode: 'guided',
        diagrams: true,
        commentMode: 'update',
        sourceBranch: 'release/3.4.0',
        sourceSha: 'a'.repeat(40),
        originBranch: 'develop',
        originSha: 'b'.repeat(40),
        productionBranch: 'master',
        developmentBranch: 'develop',
        reconciliationTree: 'sync',
        promotionPullRequest: 40,
        tag: 'v3.4.0',
        publicationWorkflow: 'release_workflow.yml',
        publicationVerified: false,
        reconciliationTargets: [],
        lastFailure: null,
    };
}

function execution(): Execution {
    return {
        owner: 'test-owner',
        repo: 'test-repo',
        eventName: 'issues',
        currentConfiguration: { results: [] },
        isSingleAction: false,
        isIssue: true,
        isPullRequest: false,
        isPush: false,
        isBugfix: false,
        isFeature: false,
        isDocs: false,
        isChore: false,
        issueNumber: 11,
        issueNotBranched: false,
        issue: { number: 11 },
        pullRequest: { number: -1 },
        locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'en-US' },
        singleAction: { issue: -1, throwError: false },
        release: { active: false },
        hotfix: { active: false },
        debug: false,
        tokens: { token: 'product-pat' },
        ai: new Ai('', 'model', false, [], false, 'low', 20),
    } as unknown as Execution;
}

function singleActionExecution(isRecommendStepsAction = false, isPublishIssueCommentAction = false): Execution {
    return Object.assign(execution(), {
        isSingleAction: true,
        singleAction: {
            issue: 11,
            throwError: true,
            isRecommendStepsAction,
            isPublishIssueCommentAction,
        },
    }) as Execution;
}

describe('finishGithubAction', () => {
    const originalEvidenceToken = process.env.COPILOT_EVIDENCE_TOKEN;

    beforeEach(() => {
        jest.clearAllMocks();
        mockPublishInvoke.mockResolvedValue(undefined);
        mockStoreInvoke.mockResolvedValue(undefined);
        mockSummaryPublish.mockResolvedValue(undefined);
        mockEvidencePublish.mockResolvedValue(undefined);
        delete process.env.COPILOT_EVIDENCE_TOKEN;
    });

    afterAll(() => {
        if (originalEvidenceToken === undefined) delete process.env.COPILOT_EVIDENCE_TOKEN;
        else process.env.COPILOT_EVIDENCE_TOKEN = originalEvidenceToken;
    });

    it('commits a pending recommendation state after successful publication', async () => {
        const action = execution();
        const results = [new Result({
            id: 'RecommendStepsUseCase',
            success: true,
            executed: true,
            steps: ['Recommendation'],
            payload: { recommendationState },
        })];

        await finishGithubAction(action, results, {} as never, {} as never);

        expect(action.currentConfiguration.recommendationState).toEqual(recommendationState);
        expect(mockStoreInvoke).toHaveBeenCalledWith(expect.objectContaining({
            issueNumber: 11,
            currentConfiguration: expect.objectContaining({ recommendationState }),
        }));
    });

    it('stages the exact pending writer and public Review evidence without completing the Check', async () => {
        const previous = [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT];
        process.env.GITHUB_RUN_ID = '11';
        process.env.GITHUB_RUN_ATTEMPT = '1';
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const authority = { mode: 'enforced' as const, generation: 1, policyDigest: 'e'.repeat(64),
            workflowId: 42, sourceAppId: 15368 };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'reopened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: 'f'.repeat(40) } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates(),
            bugbotVerificationPublication: { authority, repositoryId: 7, pullNumber: 9, headSha: head,
                baseSha: pending.baseSha, coverage: 'complete', verification: 'complete',
                publication: 'verified', outcome: 'complete', findingStates: {
                    open: 0, reopened: 0, dismissed: 0, verificationRequired: 0, unknown: 0, fixed: 0, obsolete: 0,
                } } } });
        const retire = jest.fn();
        const deferReview = jest.fn().mockImplementation(async () => {
            expect(core.setOutput).toHaveBeenCalledWith('bugbot-status-card-head', head);
        });
        try {
            await finishGithubAction(action, [result], {} as never, {} as never,
                { publish: mockEvidencePublish, retireLiveReviews: retire, deferReview }, undefined, undefined, undefined, authority, pending);
            const encoded = (core.setOutput as jest.Mock).mock.calls.find(([key]) => key === 'bugbot-status-card-handoff')?.[1];
            expect(readBugbotDeferredStatusCardHandoff(encoded)).toMatchObject({
                repositoryId: 7, pullNumber: 9, sourceRunId: 11, writerRunId: 12, headSha: head,
                evidence: { name: 'Copilot / Review', conclusion: 'success',
                    verification: { receipt: expect.stringContaining(`"baseSha":"${pending.baseSha}"`) } },
            });
            expect(mockEvidencePublish).not.toHaveBeenCalled();
            expect(deferReview).toHaveBeenCalledWith(head, 'test-owner', 'test-repo', 'product-pat',
                'https://github.com/test-owner/test-repo/actions/runs/12');
            expect(retire).not.toHaveBeenCalled();
            expect(core.setFailed).not.toHaveBeenCalled();
        } finally {
            if (previous[0] === undefined) delete process.env.GITHUB_RUN_ID;
            else process.env.GITHUB_RUN_ID = previous[0];
            if (previous[1] === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
            else process.env.GITHUB_RUN_ATTEMPT = previous[1];
        }
    });

    it('fails closed when a pending writer has no Review Check evidence to acknowledge', async () => {
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'synchronize' },
            inputs: { repository: { id: 7 }, pull_request: { base: { sha: pending.baseSha } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });

        await expect(finishGithubAction(action, [result], {} as never, {} as never,
            { publish: mockEvidencePublish, deferReview: jest.fn() },
            undefined, undefined, undefined, undefined, pending))
            .rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect((core.setOutput as jest.Mock).mock.calls.some(([key]) => key === 'bugbot-status-card-handoff')).toBe(false);
    });

    it('fails a complete pending handoff when no Check evidence port is installed', async () => {
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'synchronize' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: pending.baseSha } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });
        await expect(finishGithubAction(action, [result], {} as never, {} as never,
            undefined, undefined, undefined, undefined, undefined, pending))
            .rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(core.setOutput).not.toHaveBeenCalledWith('bugbot-status-card-handoff', expect.anything());
    });

    it('stages a bot-authored PR review without generic publication or an approval receipt', async () => {
        const previous = [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT];
        process.env.GITHUB_RUN_ID = '11'; process.env.GITHUB_RUN_ATTEMPT = '1';
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'es-ES' },
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: pending.baseSha } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });
        const deferReview = jest.fn();
        try {
            await finishBotAuthoredPullRequestReview(action, [result],
                { publish: mockEvidencePublish, deferReview }, pending);
            const encoded = (core.setOutput as jest.Mock).mock.calls.find(([key]) => key === 'bugbot-status-card-handoff')?.[1];
            expect(readBugbotDeferredStatusCardHandoff(encoded)).toMatchObject({
                pullNumber: 9, headSha: head, evidence: {
                    name: 'Copilot / Review', conclusion: 'success',
                    title: 'Copilot terminó correctamente',
                    summary: 'Copilot analizó esta solicitud de cambio activada por el bot. Esta ejecución de revisión no envía una aprobación nativa.',
                },
            });
            expect(deferReview).toHaveBeenCalledTimes(1);
            expect(mockEvidencePublish).not.toHaveBeenCalled();
            expect(mockPublishInvoke).not.toHaveBeenCalled();
            expect(mockStoreInvoke).not.toHaveBeenCalled();
            expect(encoded).not.toContain('copilot-bugbot-verification');
        } finally {
            if (previous[0] === undefined) delete process.env.GITHUB_RUN_ID;
            else process.env.GITHUB_RUN_ID = previous[0];
            if (previous[1] === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
            else process.env.GITHUB_RUN_ATTEMPT = previous[1];
        }
    });

    it('rejects a bot-authored pending result without its exact deferred handoff', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });

        await expect(finishBotAuthoredPullRequestReview(action, [result], { publish: mockEvidencePublish }))
            .rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect(core.setOutput).not.toHaveBeenCalled();
    });

    it('rejects a bot-authored pending handoff when its Review Check cannot be projected', async () => {
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { base: { sha: pending.baseSha } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });
        await expect(finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, deferReview: jest.fn() }, pending))
            .rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('publishes the terminal Review Check directly when a bot-authored PR needs no status card handoff', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 1,
                configuredEffort: 'smart', headSha: head }, findingStates: completeFindingStates() } });

        await finishBotAuthoredPullRequestReview(action, [result], { publish: mockEvidencePublish });
        expect(mockEvidencePublish).toHaveBeenCalledWith(expect.objectContaining({
            name: 'Copilot / Review', conclusion: 'success', headSha: head,
        }), 'test-owner', 'test-repo', 'product-pat');
        expect(core.setOutput).not.toHaveBeenCalled();
        expect(mockPublishInvoke).not.toHaveBeenCalled();
    });

    it('keeps a successful bot-authored analysis when its optional Check write is unconfirmed', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 1,
                configuredEffort: 'smart', headSha: head }, findingStates: completeFindingStates() } });
        const retireLiveReviews = jest.fn().mockResolvedValue(undefined);
        mockEvidencePublish.mockRejectedValueOnce(new Error('Fixture Check response lost.'));

        const diagnostic = await finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, retireLiveReviews });
        expect(diagnostic).toContain('operation=checks.create');
        expect(diagnostic).toContain('error=unexpected');
        expect(diagnostic).not.toContain('Fixture Check response lost.');
        expect(retireLiveReviews).toHaveBeenCalledWith('test-owner', 'test-repo', 'product-pat', 'failure');
        expect(core.setFailed).not.toHaveBeenCalled();
    });

    it('uses the dedicated Check token and retains the diagnostic when optional Check retirement fails', async () => {
        const head = 'd'.repeat(40);
        process.env.COPILOT_EVIDENCE_TOKEN = 'fixture-dedicated-token';
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 1,
                configuredEffort: 'smart', headSha: head }, findingStates: completeFindingStates() } });
        mockEvidencePublish.mockRejectedValueOnce(new Error('Fixture Check response lost.'));
        const retireLiveReviews = jest.fn().mockRejectedValue(new Error('Fixture retirement unavailable.'));
        const diagnostic = await finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, retireLiveReviews });
        expect(diagnostic).toContain('dedicated-evidence-token');
        expect(mockEvidencePublish).toHaveBeenCalledWith(expect.objectContaining({ name: 'Copilot / Review' }),
            'test-owner', 'test-repo', 'fixture-dedicated-token');
        expect(retireLiveReviews).toHaveBeenCalledWith('test-owner', 'test-repo', 'fixture-dedicated-token', 'failure');
        expect(core.setFailed).not.toHaveBeenCalled();
    });

    it('does not publish a Check for a successful bot-authored dry-run', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { dryRun: true, bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 1,
                configuredEffort: 'smart', headSha: head }, findingStates: completeFindingStates() } });
        await expect(finishBotAuthoredPullRequestReview(action, [result], { publish: mockEvidencePublish }))
            .resolves.toBeUndefined();
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('does not publish a Check when bot-authored dry-run analysis fails', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const failure = new ApplicationError('workflow.failed', 'Fixture dry-run analysis failure.');
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: false, executed: true,
            errors: [failure], payload: { dryRun: true, bugbotTelemetry: { schemaVersion: 1,
                outcome: 'failed', elapsedMs: 1, configuredEffort: 'smart', headSha: head } } });
        const retireLiveReviews = jest.fn();

        await expect(finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, retireLiveReviews })).rejects.toBe(failure);
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect(retireLiveReviews).not.toHaveBeenCalled();
    });

    it.each([
        [false, false, false], [true, false, false],
        [false, true, false], [true, true, true],
    ])('fails a bot-authored review with findings when deferred=%s, Check write fails=%s, retirement fails=%s',
        async (deferred, checkWriteFails, retirementFails) => {
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: pending.baseSha } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { ...(deferred ? { statusCardOperation: 'pending' } : {}),
                bugbotTelemetry: { schemaVersion: 1, outcome: 'completed', elapsedMs: 1,
                    configuredEffort: 'smart', headSha: head }, findingStates: completeFindingStates({ open: 1 }) } });
        const deferReview = jest.fn();
        const retireLiveReviews = retirementFails
            ? jest.fn().mockRejectedValue(new Error('fixture retirement fault'))
            : jest.fn().mockResolvedValue(undefined);
        if (checkWriteFails) mockEvidencePublish.mockRejectedValueOnce(new Error('fixture Check write fault'));
        await expect(finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, deferReview, retireLiveReviews }, deferred ? pending : undefined))
            .rejects.toMatchObject({ code: 'workflow.actionable-findings' });
        expect(mockEvidencePublish).toHaveBeenCalledWith(expect.objectContaining({
            name: 'Copilot / Review', conclusion: 'failure', headSha: head,
        }), 'test-owner', 'test-repo', 'product-pat');
        expect(core.setFailed).not.toHaveBeenCalled();
        expect(deferReview).not.toHaveBeenCalled();
        if (checkWriteFails) expect(retireLiveReviews).toHaveBeenCalledWith('test-owner', 'test-repo', 'product-pat', 'failure');
        else expect(retireLiveReviews).not.toHaveBeenCalled();
        expect((core.setOutput as jest.Mock).mock.calls.some(([key]) => key === 'bugbot-status-card-handoff')).toBe(false);
    });

    it('fails closed without a Review Check projection when a bot-authored finding has no head', async () => {
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
            pullRequest: { number: 9, action: 'opened' }, inputs: { repository: { id: 7 }, pull_request: {} } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'completed', elapsedMs: 1,
                configuredEffort: 'smart', headSha: 'd'.repeat(40) },
            findingStates: completeFindingStates({ open: 1 }) } });

        await expect(finishBotAuthoredPullRequestReview(action, [result], { publish: mockEvidencePublish }))
            .rejects.toMatchObject({ code: 'workflow.actionable-findings' });
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect(core.setFailed).not.toHaveBeenCalled();
    });

    it('keeps a bot-authored partial review blocked without claiming completion', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'partial', elapsedMs: 1,
                configuredEffort: 'smart', headSha: head }, findingStates: completeFindingStates({ open: 1 }) } });
        await expect(finishBotAuthoredPullRequestReview(action, [result], { publish: mockEvidencePublish }))
            .rejects.toMatchObject({ code: 'workflow.review-incomplete' });
        expect(mockEvidencePublish).toHaveBeenCalledWith(expect.objectContaining({
            name: 'Copilot / Review', conclusion: 'failure', headSha: head,
        }), 'test-owner', 'test-repo', 'product-pat');
    });

    it('retires a live Review Check when failed bot-authored analysis has no terminal projection', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const failure = new ApplicationError('workflow.failed', 'Fixture review failure.');
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: false, executed: true,
            errors: [failure] });
        const retireLiveReviews = jest.fn().mockResolvedValue(undefined);

        await expect(finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, retireLiveReviews })).rejects.toBe(failure);
        expect(retireLiveReviews).toHaveBeenCalledWith('test-owner', 'test-repo', 'product-pat', 'failure');
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('preserves the original bot-authored failure when retiring its unprojectable Check also fails', async () => {
        const failure = new ApplicationError('workflow.failed', 'Fixture review failure.');
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' }, inputs: { repository: { id: 7 }, pull_request: {} } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: false, executed: true,
            errors: [failure] });
        const retireLiveReviews = jest.fn().mockRejectedValue(new Error('Fixture Check API failure.'));

        await expect(finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish, retireLiveReviews })).rejects.toBe(failure);
        expect(retireLiveReviews).toHaveBeenCalledWith('test-owner', 'test-repo', 'product-pat', 'failure');
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('publishes a failure Check before rejecting a failed bot-authored analysis', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'opened' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head } } } });
        const failure = new ApplicationError('workflow.failed', 'Fixture review failure.');
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: false, executed: true,
            errors: [failure], payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'failed',
                elapsedMs: 1, configuredEffort: 'smart', headSha: head } } });

        await expect(finishBotAuthoredPullRequestReview(action, [result],
            { publish: mockEvidencePublish })).rejects.toBe(failure);
        expect(mockEvidencePublish).toHaveBeenCalledWith(expect.objectContaining({
            name: 'Copilot / Review', conclusion: 'failure', headSha: head,
        }), 'test-owner', 'test-repo', 'product-pat');
        expect((core.setOutput as jest.Mock).mock.calls.some(([key]) => key === 'bugbot-status-card-handoff')).toBe(false);
    });

    it('does not expose a handoff if the pending Check update fails', async () => {
        const previous = [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT];
        process.env.GITHUB_RUN_ID = '11'; process.env.GITHUB_RUN_ATTEMPT = '1';
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'synchronize' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: 'b'.repeat(40) } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        try {
            await expect(finishGithubAction(action, [result], {} as never, {} as never,
                { publish: mockEvidencePublish, deferReview: jest.fn().mockRejectedValue(new Error('unavailable')) },
                undefined, undefined, undefined, undefined, pending)).rejects.toMatchObject({
                code: 'workflow.status-card-publication-failed',
            });
            expect((core.setOutput as jest.Mock).mock.calls.some(([key]) => key === 'bugbot-status-card-handoff')).toBe(false);
            expect(core.setOutput).toHaveBeenCalledWith('bugbot-status-card-head', head);
            expect(mockEvidencePublish).not.toHaveBeenCalled();
        } finally {
            if (previous[0] === undefined) delete process.env.GITHUB_RUN_ID;
            else process.env.GITHUB_RUN_ID = previous[0];
            if (previous[1] === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
            else process.env.GITHUB_RUN_ATTEMPT = previous[1];
        }
    });

    it('rejects a pending Bugbot result without its exact terminal writer identity', async () => {
        const head = 'd'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'synchronize' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: 'b'.repeat(40) } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });

        await expect(finishGithubAction(action, [result], {} as never, {} as never,
            { publish: mockEvidencePublish })).rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect(core.setOutput).not.toHaveBeenCalledWith('bugbot-status-card-handoff', expect.anything());
    });

    it('rejects a terminal writer identity if no Review evidence can be staged', async () => {
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: 'd'.repeat(40) };

        await expect(finishGithubAction(execution(), [], {} as never, {} as never,
            { publish: mockEvidencePublish }, undefined, undefined, undefined, undefined, pending))
            .rejects.toMatchObject({ code: 'provider.contract-invalid' });
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect(core.setOutput).not.toHaveBeenCalledWith('bugbot-status-card-handoff', expect.anything());
    });

    it.each([
        ['invalid source run', 'invalid', { publish: mockEvidencePublish, deferReview: jest.fn() }],
        ['missing pending Check capability', '11', { publish: mockEvidencePublish }],
    ])('does not expose a handoff for %s', async (_case, runId, evidence) => {
        const previous = [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT];
        process.env.GITHUB_RUN_ID = runId;
        process.env.GITHUB_RUN_ATTEMPT = '1';
        const head = 'd'.repeat(40);
        const pending = { writerRunId: 12, title: `Bugbot status · PR 9 · ${'a'.repeat(64)}`,
            pullNumber: 9, baseSha: 'b'.repeat(40), baseRefSha: 'c'.repeat(40), headSha: head };
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 9, action: 'synchronize' },
            inputs: { repository: { id: 7 }, pull_request: { head: { sha: head }, base: { sha: pending.baseSha } } } });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { statusCardOperation: 'pending', bugbotTelemetry: { schemaVersion: 1,
                outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart', headSha: head },
            findingStates: completeFindingStates() } });
        try {
            await expect(finishGithubAction(action, [result], {} as never, {} as never,
                evidence, undefined, undefined, undefined, undefined, pending))
                .rejects.toMatchObject({ code: 'provider.contract-invalid' });
            expect(core.setOutput).not.toHaveBeenCalledWith('bugbot-status-card-handoff', expect.anything());
            expect(mockEvidencePublish).not.toHaveBeenCalled();
        } finally {
            if (previous[0] === undefined) delete process.env.GITHUB_RUN_ID;
            else process.env.GITHUB_RUN_ID = previous[0];
            if (previous[1] === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
            else process.env.GITHUB_RUN_ATTEMPT = previous[1];
        }
    });

    it('deep-restores a structured recommendation state before committing it', async () => {
        const action = execution();
        const mutableState = structuredClone(structuredRecommendationState);
        const results = [new Result({
            id: 'RecommendStepsUseCase',
            success: true,
            executed: true,
            payload: { recommendationState: mutableState },
        })];

        await finishGithubAction(action, results, {} as never, {} as never);
        mutableState.implementationPlan.steps[0].details[0] = 'mutated';

        expect(action.currentConfiguration.recommendationState).toEqual(structuredRecommendationState);
        expect(Object.isFrozen(action.currentConfiguration.recommendationState)).toBe(true);
        expect(Object.isFrozen(action.currentConfiguration.recommendationState?.implementationPlan?.steps[0].details)).toBe(true);
    });

    it('does not commit a pending recommendation state when publication fails', async () => {
        mockPublishInvoke.mockImplementation(async () => (
            new Result({
                id: 'PublishResultUseCase',
                success: false,
                executed: true,
            })
        ));
        const action = execution();
        const results = [new Result({
            id: 'RecommendStepsUseCase',
            success: true,
            executed: true,
            steps: ['Recommendation'],
            payload: { recommendationState },
        })];

        await finishGithubAction(action, results, {} as never, {} as never);

        expect(action.currentConfiguration.recommendationState).toBeUndefined();
    });

    it('passes the source query to publication and records stale suppression in the Job Summary', async () => {
        const sourceQuery = { getBranchHeadSha: jest.fn() };
        mockPublishInvoke.mockResolvedValue(new Result({
            id: 'PublishResultUseCase', success: true, executed: false,
            payload: { publicationOutcome: {
                reason: 'stale-source', branch: 'feature/11-work', sourceHeadSha: 'a'.repeat(40),
            } },
        }));

        await finishGithubAction(
            execution(),
            [],
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
            undefined,
            sourceQuery,
        );

        expect(PublishResultUseCase).toHaveBeenCalledWith(expect.anything(), undefined, sourceQuery, undefined);
        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining(
            '| Source freshness | Stale result suppressed; branch HEAD changed during the run |',
        ));
    });

    it('does not persist configuration for a non-stateful single action', async () => {
        const action = singleActionExecution();

        await finishGithubAction(action, [], {} as never, {} as never);

        expect(mockStoreInvoke).not.toHaveBeenCalled();
    });

    it('routes a Think answer through the shared correlated publication boundary', async () => {
        const action = Object.assign(execution(), {
            eventName: 'issue_comment',
            tokenUser: 'vypbot',
            inputs: { action: 'created', comment: { id: 42 } },
        });
        const answer = new Result({
            id: 'ThinkUseCase', success: true, executed: true,
            payload: { publication: {
                kind: 'direct-answer', answer: 'Use the documented setting.',
                translation: {
                    translatedText: 'use the setting',
                    originalText: 'usa el ajuste',
                    sourceLocale: 'es-ES',
                    targetLocale: 'en-US',
                },
            } },
        });

        await finishGithubAction(action, [answer], {} as never, {} as never);

        expect(mockPublishInvoke).toHaveBeenCalledWith(expect.objectContaining({
            target: { kind: 'issue', number: 11 },
            requestCorrelationId: 'comment:42',
            results: [expect.objectContaining({
                id: 'ThinkUseCase',
                payload: expect.objectContaining({ publication: expect.objectContaining({
                    kind: 'direct-answer',
                    answer: 'Use the documented setting.',
                    translation: expect.objectContaining({ sourceLocale: 'es-ES' }),
                }) }),
            })],
        }));
    });

    it('persists configuration for the recommendation single action', async () => {
        const action = singleActionExecution(true);

        await finishGithubAction(action, [], {} as never, {} as never);

        expect(mockStoreInvoke).toHaveBeenCalledWith(expect.objectContaining({ issueNumber: 11 }));
    });

    it('does not publish a second result comment for the issue-comment single action', async () => {
        const action = singleActionExecution(false, true);

        await finishGithubAction(action, [new Result({
            id: 'PublishIssueCommentUseCase',
            success: true,
            executed: true,
        })], {} as never, {} as never);

        expect(mockPublishInvoke).not.toHaveBeenCalled();
        expect(mockStoreInvoke).not.toHaveBeenCalled();
    });

    it('keeps every publication and persistence side effect disabled for a dry run', async () => {
        const action = Object.assign(execution(), {
            owner: 'test-owner',
            repo: 'test-repo',
            eventName: 'pull_request',
            inputs: { pull_request: { head: { sha: 'abc1234' } } },
            tokens: { token: 'product-pat' },
        });
        const results = [new Result({
            id: 'BranchSyncUseCase',
            success: true,
            executed: true,
            payload: { dryRun: true },
        })];

        await finishGithubAction(action, results, {} as never, {} as never, { publish: mockEvidencePublish });

        expect(mockPublishInvoke).not.toHaveBeenCalled();
        expect(mockStoreInvoke).not.toHaveBeenCalled();
        expect(mockEvidencePublish).not.toHaveBeenCalled();
        expect(core.setFailed).not.toHaveBeenCalled();
    });

    it.each([
        { fails: false, server: 'https://git.example.com', attempt: '2', token: 'check-token', hasRun: true },
        { fails: true, server: 'https://git.example.com', attempt: '2', token: 'check-token', hasRun: true },
        { fails: false, server: 'http://git.example.com', attempt: 'invalid', token: undefined, hasRun: false },
    ])('isolates optional check retirement and validates attempt-bound links (%j)', async ({ fails, server, attempt, token, hasRun }) => {
        const keys = ['GITHUB_SERVER_URL', 'GITHUB_REPOSITORY', 'GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'COPILOT_EVIDENCE_TOKEN'] as const;
        const previous = keys.map(key => process.env[key]);
        try {
            process.env.GITHUB_SERVER_URL = server;
            process.env.GITHUB_REPOSITORY = 'test-owner/test-repo';
            process.env.GITHUB_RUN_ID = '123';
            process.env.GITHUB_RUN_ATTEMPT = attempt;
            if (token === undefined) delete process.env.COPILOT_EVIDENCE_TOKEN;
            else process.env.COPILOT_EVIDENCE_TOKEN = token;
            const retire = fails ? jest.fn().mockRejectedValue(new Error('optional check unavailable')) : jest.fn().mockResolvedValue(undefined);
            await expect(finishGithubAction(execution(), [], {} as never, {} as never,
                { publish: mockEvidencePublish, retireLiveReviews: retire })).resolves.toBeUndefined();
            expect(retire).toHaveBeenCalledWith('test-owner', 'test-repo', token ?? 'product-pat');
            expect(mockPublishInvoke).toHaveBeenCalledWith(expect.objectContaining({ progressLinks: hasRun ? {
                repositoryUrl: 'https://git.example.com/test-owner/test-repo',
                runUrl: 'https://git.example.com/test-owner/test-repo/actions/runs/123/attempts/2',
            } : { repositoryUrl: 'https://github.com/test-owner/test-repo' } }));
            expect(core.setFailed).not.toHaveBeenCalled();
        } finally {
            keys.forEach((key, index) => {
                const value = previous[index];
                if (value === undefined) delete process.env[key];
                else process.env[key] = value;
            });
        }
    });

    it('publishes the summary only through the explicitly provided output port', async () => {
        const action = Object.assign(execution(), {
            owner: 'test-owner',
            repo: 'test-repo',
            eventName: 'issues',
        });
        const results = [new Result({
            id: 'RecommendStepsUseCase',
            success: true,
            executed: true,
            steps: ['Recommendation'],
        })];

        await finishGithubAction(action, results, {} as never, {} as never, undefined, { publish: mockSummaryPublish });

        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining('test-owner/test-repo'));
    });

    it('uses one repository-locale section in a localized generic summary', async () => {
        const action = Object.assign(execution(), {
            locale: { repository: 'es-ES', issue: 'es-ES', pullRequest: 'es-ES' },
        });
        const resolver = new ResolveMessageCatalogUseCase();

        await finishGithubAction(
            action,
            [new Result({ id: 'MetadataUseCase', success: true, executed: true, steps: ['Updated labels.'] })],
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
            resolver,
        );

        const summary = mockSummaryPublish.mock.calls[0][0] as string;
        expect(summary).toContain('# Ejecución de Copilot');
        expect(summary).toContain('| Estado | ✅ Correcto |');
        expect(summary).toContain('| Resultados | Completado: 1 · Fallido: 0 · Omitido: 0 |');
        expect(summary).not.toContain('## Detalles del fallo');
        expect(summary).toContain('| Locale del repositorio | `es-ES` |');
        expect(summary.match(/## Localización/gu)).toHaveLength(1);
        expect(summary).not.toContain('MetadataUseCase');
        expect(summary).not.toContain('Updated labels.');
        expect(summary).not.toContain('## Localization');
    });

    it('uses the durable repository locale for deployment summaries without replaying internal steps', async () => {
        const action = Object.assign(singleActionExecution(), {
            singleAction: {
                ...singleActionExecution().singleAction,
                issue: 11,
                isDeploymentOrchestrationAction: true,
            },
            currentConfiguration: { results: [], deploymentOrchestration: deploymentOperation() },
        }) as Execution;
        const resolver = new ResolveMessageCatalogUseCase();
        const resolve = jest.spyOn(resolver, 'resolve');
        const results = [new Result({
            id: 'DeploymentOrchestrationUseCase',
            success: true,
            executed: true,
            steps: ['Created promotion PR #40'],
        })];

        await finishGithubAction(
            action,
            results,
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
            resolver,
        );

        const summary = mockSummaryPublish.mock.calls[0][0] as string;
        expect(summary).toContain('# ⏳ Orquestación del despliegue');
        expect(summary).not.toContain('Created promotion PR #40');
        expect(summary).toContain('## Localización');
        expect(summary).toContain('| Propiedad | Valor |');
        expect(summary).toContain('| Locale del repositorio | `es-ES` |');
        expect(summary).not.toContain('## Localization');
        expect(summary).toContain('`es-ES -> es-ES (exact');
        expect(resolve).toHaveBeenCalledTimes(1);
        expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ targetLocale: 'es-ES' }));
        expect(mockPublishInvoke).not.toHaveBeenCalled();
    });

    it('reports a simultaneous deployment presentation failure beside the primary semantic error', async () => {
        const action = Object.assign(singleActionExecution(), {
            singleAction: { ...singleActionExecution().singleAction, issue: 11, isDeploymentOrchestrationAction: true },
            currentConfiguration: { results: [], deploymentOrchestration: deploymentOperation() },
        }) as Execution;
        const primary = new ApplicationError('workflow.invalid-event', 'Reviewed source differs from the prepared source');
        const presentation = new ApplicationError('workflow.deployment-presentation-failed', 'PRIVATE_DETAIL_SHOULD_NOT_APPEAR');

        await finishGithubAction(action, [new Result({ id: 'DeploymentOrchestrationUseCase', success: false,
            executed: true, errors: [primary, presentation] })], {} as never, {} as never,
        undefined, { publish: mockSummaryPublish });

        const failure = jest.mocked(core.setFailed).mock.calls.at(-1)?.[0] as string;
        expect(failure).toContain('Impacto:');
        expect(failure).toContain('workflow.invalid-event');
        expect(failure).toContain('workflow.deployment-presentation-failed');
        expect(failure).toContain('el panel puede mostrar una revisión anterior');
        expect(failure).not.toContain('PRIVATE_DETAIL_SHOULD_NOT_APPEAR');
        expect(mockSummaryPublish).toHaveBeenCalledTimes(1);
    });

    it('does not imply a deployment presentation failure when only the semantic action failed', async () => {
        const action = Object.assign(singleActionExecution(), {
            singleAction: { ...singleActionExecution().singleAction, issue: 11, isDeploymentOrchestrationAction: true },
            currentConfiguration: { results: [], deploymentOrchestration: deploymentOperation() },
        }) as Execution;
        await finishGithubAction(action, [new Result({ id: 'DeploymentOrchestrationUseCase', success: false,
            executed: true, errors: [new ApplicationError('workflow.invalid-event', 'Reviewed source differs')] })],
        {} as never, {} as never, undefined, { publish: mockSummaryPublish });

        expect(jest.mocked(core.setFailed).mock.calls.at(-1)?.[0]).not.toContain('workflow.deployment-presentation-failed');
    });

    it('reports pending native completion in the deployment summary while retaining completed functional state', async () => {
        const base = deploymentOperation(); const productionSha = 'c'.repeat(40);
        const operation = { ...base, phase: 'completed', productionSha, publicationVerified: true,
            publicationReceipt: { tag: base.tag, productionSha, operationId: base.operationId,
                releaseUrl: 'https://github.com/vypdev/copilot/releases/tag/v3.4.0' } };
        const action = Object.assign(singleActionExecution(), { owner: 'vypdev', repo: 'copilot',
            singleAction: { ...singleActionExecution().singleAction, issue: 11, isDeploymentOrchestrationAction: true },
            currentConfiguration: { results: [], deploymentOrchestration: operation } }) as Execution;
        await finishGithubAction(action, [new Result({ id: 'DeploymentOrchestrationUseCase', success: false, executed: true,
            errors: [new ApplicationError('provider.unavailable', 'Native issue projection remains unverified')],
            payload: { deployment: { operationId: base.operationId, phase: 'completed', issueCompletionVerified: false } } })],
        {} as never, {} as never, undefined, { publish: mockSummaryPublish });
        const summary = mockSummaryPublish.mock.calls[0][0] as string;
        expect(summary).toContain('# ❌'); expect(summary).not.toContain('# ✅');
        expect(summary.replace(/\u200b/gu, '')).toContain('v3.4.0@ccccccc'); expect(operation.phase).toBe('completed');
        expect(operation.publicationVerified).toBe(true);
    });

    it('links the published package from the first-party deployment summary', async () => {
        const base = deploymentOperation();
        const productionSha = 'c'.repeat(40);
        const action = Object.assign(singleActionExecution(), {
            owner: 'vypdev',
            repo: 'copilot',
            singleAction: {
                ...singleActionExecution().singleAction,
                issue: 11,
                isDeploymentOrchestrationAction: true,
            },
            currentConfiguration: {
                results: [],
                deploymentOrchestration: {
                    ...base,
                    phase: 'published',
                    productionSha,
                    publicationVerified: true,
                    publicationReceipt: {
                        tag: base.tag,
                        productionSha,
                        operationId: base.operationId,
                        releaseUrl: 'https://github.com/vypdev/copilot/releases/tag/v3.4.0',
                    },
                },
            },
        }) as Execution;

        await finishGithubAction(
            action,
            [new Result({ id: 'DeploymentOrchestrationUseCase', success: true, executed: true })],
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
        );

        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining(
            'https://www.npmjs.com/package/%40vypdev%2Fcopilot/v/3.4.0',
        ));
    });

    it('uses the locale snapshot captured by the deployment operation', async () => {
        const operation = deploymentOperation();
        const action = Object.assign(singleActionExecution(), {
            locale: { repository: 'es-ES', issue: 'es-ES', pullRequest: 'es-ES' },
            singleAction: {
                ...singleActionExecution().singleAction,
                issue: 11,
                isDeploymentOrchestrationAction: true,
            },
            currentConfiguration: { results: [], deploymentOrchestration: operation },
        }) as Execution;

        await finishGithubAction(
            action,
            [new Result({ id: 'DeploymentOrchestrationUseCase', success: true, executed: true })],
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
        );

        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining('# ⏳ Orquestación del despliegue'));
    });

    it('preserves the previous publication when verification rejects the batch', async () => {
        const action = Object.assign(execution(), { eventName: 'pull_request',
            inputs: { pull_request: { head: { sha: 'a'.repeat(40) } } } });
        const retire = jest.fn().mockResolvedValue(undefined);
        await finishGithubAction(action, [new Result({ id: 'DetectPotentialProblemsUseCase', executed: true, success: false,
            payload: { bugbotPublicationBlocked: true },
        })], {} as never, {} as never, { publish: mockEvidencePublish, retireLiveReviews: retire }, { publish: mockSummaryPublish });
        expect(retire).toHaveBeenCalledWith('test-owner', 'test-repo', expect.any(String), 'failure');
        expect(mockPublishInvoke).not.toHaveBeenCalled();
        expect(mockStoreInvoke).not.toHaveBeenCalled();
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('keeps a configured dry-run with no finding result free of GitHub writes', async () => {
        const action = execution();
        jest.spyOn(action.ai, 'getBugbotReviewConfiguration').mockReturnValue({
            ...action.ai.getBugbotReviewConfiguration(), publicationMode: 'dry-run',
        });
        await finishGithubAction(action, [], {} as never, {} as never, { publish: mockEvidencePublish }, { publish: mockSummaryPublish });
        expect(mockPublishInvoke).not.toHaveBeenCalled();
        expect(mockStoreInvoke).not.toHaveBeenCalled();
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('binds the publication receipt to the native Action run and pull-request comparison', async () => {
        const headSha = 'a'.repeat(40), baseSha = 'b'.repeat(40);
        const action = Object.assign(execution(), { eventName: 'pull_request', isIssue: false, isPullRequest: true,
            pullRequest: { number: 11 },
            inputs: { repository: { id: 17 }, pull_request: { head: { sha: headSha }, base: { sha: baseSha } } },
        });
        const runId = process.env.GITHUB_RUN_ID, attempt = process.env.GITHUB_RUN_ATTEMPT;
        process.env.GITHUB_RUN_ID = '102';
        process.env.GITHUB_RUN_ATTEMPT = '3';
        try {
            await finishGithubAction(action, [new Result({ id: 'DetectPotentialProblemsUseCase', executed: true, success: true,
                payload: {
                    bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 12,
                        configuredEffort: 'smart', headSha }, findingStates: completeFindingStates(),
                    bugbotVerificationPublication: {
                        authority: { mode: 'enforced', generation: 1, policyDigest: 'e'.repeat(64), workflowId: 42, sourceAppId: 15368 },
                        repositoryId: 17, pullNumber: 11, headSha, baseSha,
                        coverage: 'complete', verification: 'complete', publication: 'verified', outcome: 'complete',
                        findingStates: { open: 0, reopened: 0, dismissed: 0, verificationRequired: 0, unknown: 0, fixed: 0, obsolete: 0 },
                    },
                },
            })], {} as never, {} as never, { publish: mockEvidencePublish });
            expect(mockEvidencePublish).toHaveBeenCalledWith(expect.objectContaining({
                summary: expect.stringContaining('"runId":102,"attempt":3'),
            }), expect.any(String), expect.any(String), expect.any(String));
        } finally {
            if (runId === undefined) delete process.env.GITHUB_RUN_ID;
            else process.env.GITHUB_RUN_ID = runId;
            if (attempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
            else process.env.GITHUB_RUN_ATTEMPT = attempt;
        }
    });

    it('uses the short-lived evidence token only for the native Check Run', async () => {
        process.env.COPILOT_EVIDENCE_TOKEN = 'github-actions-token';
        const action = Object.assign(execution(), {
            owner: 'test-owner',
            repo: 'test-repo',
            eventName: 'pull_request',
            inputs: { pull_request: { head: { sha: 'abc1234' } } },
            tokens: { token: 'product-pat' },
        });
        const results = [new Result({
            id: 'DetectPotentialProblemsUseCase',
            success: true,
            executed: true,
            steps: ['Review completed'],
            payload: {
                bugbotTelemetry: {
                    schemaVersion: 1,
                    outcome: 'no-findings',
                    elapsedMs: 12,
                    configuredEffort: 'smart',
                    headSha: 'abc1234',
                },
                findingStates: completeFindingStates(),
            },
        })];

        await finishGithubAction(
            action,
            results,
            {} as never,
            {} as never,
            { publish: mockEvidencePublish },
        );

        expect(mockEvidencePublish).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Copilot / Review', headSha: 'abc1234' }),
            'test-owner',
            'test-repo',
            'github-actions-token',
        );
    });

    it.each(['issue_comment', 'pull_request_review_comment'])('publishes verified comment review evidence for %s using the step token', async (eventName) => {
        process.env.COPILOT_EVIDENCE_TOKEN = 'github-actions-token';
        const verifiedHead = 'a'.repeat(40);
        const action = Object.assign(execution(), { eventName, isIssue: false, isPullRequest: true,
            pullRequest: { number: 11 },
            inputs: eventName === 'issue_comment' ? {} : { pull_request: { head: { sha: 'b'.repeat(40) } } },
        });
        await finishGithubAction(action, [new Result({ id: 'review', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 12,
                configuredEffort: 'smart', headSha: verifiedHead }, findingStates: completeFindingStates() },
        })], {} as never, {} as never, { publish: mockEvidencePublish });
        expect(mockEvidencePublish).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Copilot / Review', headSha: verifiedHead, conclusion: 'success' }),
            'test-owner', 'test-repo', 'github-actions-token',
        );
    });

    it('renders a PR Check title and summary in the pull-request locale while the Job Summary stays in the repository locale', async () => {
        const action = Object.assign(execution(), {
            eventName: 'pull_request',
            isIssue: false,
            isPullRequest: true,
            pullRequest: { number: 12, action: 'synchronize' },
            locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'es-ES' },
            inputs: { pull_request: { head: { sha: 'abc1234' } } },
        });
        const results = [new Result({
            id: 'DetectPotentialProblemsUseCase',
            success: true,
            executed: true,
            payload: {
                bugbotTelemetry: {
                    schemaVersion: 1,
                    outcome: 'no-findings',
                    elapsedMs: 12,
                    configuredEffort: 'smart',
                    headSha: 'abc1234',
                },
                findingStates: completeFindingStates(),
            },
        })];

        await finishGithubAction(
            action,
            results,
            {} as never,
            {} as never,
            { publish: mockEvidencePublish },
            { publish: mockSummaryPublish },
            new ResolveMessageCatalogUseCase(),
        );

        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining('# Copilot execution'));
        expect(mockEvidencePublish).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Copilot / Review',
                title: 'Copilot terminó correctamente',
                summary: expect.stringContaining('# Ejecución de Copilot'),
            }),
            'test-owner',
            'test-repo',
            'product-pat',
        );
        const evidence = mockEvidencePublish.mock.calls[0][0];
        expect(evidence.summary).not.toContain('# Copilot execution');
    });

    it('uses the repository locale for a push Check without changing its stable name', async () => {
        const previousSha = process.env.GITHUB_SHA;
        process.env.GITHUB_SHA = 'push-sha';
        const action = Object.assign(execution(), {
            eventName: 'push',
            isIssue: false,
            isPullRequest: false,
            isPush: true,
            locale: { repository: 'es-ES', issue: 'en-US', pullRequest: 'en-US' },
        });
        try {
            await finishGithubAction(
                action,
                [new Result({ id: 'VerifyUseCase', success: true, executed: true })],
                {} as never,
                {} as never,
                { publish: mockEvidencePublish },
                { publish: mockSummaryPublish },
                new ResolveMessageCatalogUseCase(),
            );
        } finally {
            if (previousSha === undefined) delete process.env.GITHUB_SHA;
            else process.env.GITHUB_SHA = previousSha;
        }

        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining('# Ejecución de Copilot'));
        expect(mockEvidencePublish).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Copilot / Verification',
                headSha: 'push-sha',
                title: 'Copilot terminó correctamente',
                summary: expect.stringContaining('# Ejecución de Copilot'),
            }),
            'test-owner',
            'test-repo',
            'product-pat',
        );
    });

    it('uses the required execution locale for push completion without conversation targets', async () => {
        const previousSha = process.env.GITHUB_SHA;
        process.env.GITHUB_SHA = 'push-sha';
        const action = Object.assign(execution(), {
            eventName: 'push',
            isIssue: false,
            isPullRequest: false,
            isPush: true,
        });
        try {
            await finishGithubAction(
                action,
                [new Result({ id: 'VerifyUseCase', success: true, executed: true })],
                {} as never,
                {} as never,
                { publish: mockEvidencePublish },
                { publish: mockSummaryPublish },
            );
        } finally {
            if (previousSha === undefined) delete process.env.GITHUB_SHA;
            else process.env.GITHUB_SHA = previousSha;
        }

        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining('# Copilot execution'));
        expect(mockEvidencePublish).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Copilot / Verification',
                headSha: 'push-sha',
                title: 'Copilot completed successfully',
                summary: expect.stringContaining('# Copilot execution'),
            }),
            'test-owner',
            'test-repo',
            'product-pat',
        );
    });

    it('keeps optional summary and Check provider failures non-blocking', async () => {
        mockSummaryPublish.mockRejectedValueOnce(new Error('summary unavailable'));
        mockEvidencePublish.mockRejectedValueOnce(new Error('checks unavailable'));
        const action = Object.assign(execution(), {
            eventName: 'pull_request',
            isIssue: false,
            isPullRequest: true,
            pullRequest: { number: 12, action: 'synchronize' },
            inputs: { pull_request: { head: { sha: 'abc1234' } } },
        });
        const results = [new Result({
            id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: {
                bugbotTelemetry: {
                    schemaVersion: 1, outcome: 'no-findings', elapsedMs: 12,
                    configuredEffort: 'smart', headSha: 'abc1234',
                },
                findingStates: completeFindingStates(),
            },
        })];

        await expect(finishGithubAction(
            action,
            results,
            {} as never,
            {} as never,
            { publish: mockEvidencePublish },
            { publish: mockSummaryPublish },
        )).resolves.toBeUndefined();

        expect(mockSummaryPublish).toHaveBeenCalledTimes(2);
        expect(mockSummaryPublish.mock.calls[1][0]).toContain('operation=checks.create');
        expect(mockSummaryPublish.mock.calls[1][0]).toContain('underlying cause is not established');
        expect(mockEvidencePublish).toHaveBeenCalledTimes(1);
        expect(core.setFailed).not.toHaveBeenCalled();
    });

    it('keeps a required size reconciliation failure distinct from optional Check publication failure', async () => {
        mockEvidencePublish.mockRejectedValueOnce(new Error('checks unavailable'));
        const action = Object.assign(execution(), {
            eventName: 'push', isIssue: false, isPullRequest: false, isPush: true,
            pullRequest: { number: 99, action: 'synchronize' },
            inputs: { pull_request: { head: { sha: 'a'.repeat(40) } } },
        });
        const error = new ApplicationError('authorization.denied', 'Size reconciliation stopped before completion.', {
            recovery: { id: 'change-size-reconciliation-failed', variables: {
                operation: 'pr-project-size', issueNumber: 42, targetNumber: 99, projectIndex: 1,
                verifiedOperations: 7, pendingProjectSizes: 0, providerStatus: 'http-403', providerReference: 'ABCD:1234',
            } },
        });
        const results = [new Result({ id: 'CheckChangesIssueSizeUseCase', success: false, executed: true, errors: [error] })];
        await finishGithubAction(action, results, {} as never, {} as never,
            { publish: mockEvidencePublish }, { publish: mockSummaryPublish });
        expect(mockEvidencePublish).toHaveBeenCalledTimes(1);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('pr-project-size'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining(error.correlationId));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('authorization.denied'));
        expect(results[0].errors[0]).toBe(error);
        expect(results[0].success).toBe(false);
    });

    it('retains a classified branch comparison failure when optional Check publication also fails', async () => {
        mockEvidencePublish.mockRejectedValueOnce(new Error('checks unavailable'));
        const action = Object.assign(execution(), {
            eventName: 'push', isIssue: false, isPullRequest: false, isPush: true,
            pullRequest: { number: 99, action: 'synchronize' },
            inputs: { pull_request: { head: { sha: 'a'.repeat(40) } } },
        });
        const error = new ApplicationError('provider.not-found', 'Managed branch comparison failed.', {
            recovery: { id: 'branch-comparison-read-failed', variables: {
                operation: 'repos.compareCommits', reason: 'http-404', permission: 'contents-read',
            } },
        });
        const results = [new Result({ id: 'ObserveBranchSyncUseCase', success: false, executed: true, errors: [error] })];

        await finishGithubAction(action, results, {} as never, {} as never,
            { publish: mockEvidencePublish }, { publish: mockSummaryPublish });

        expect(mockEvidencePublish).toHaveBeenCalledTimes(1);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('http-404'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining(error.correlationId));
        expect(results[0].errors[0]).toBe(error);
        expect(results[0].success).toBe(false);
    });

    it('keeps metadata-only PR completion out of the stable Review Check', async () => {
        const action = Object.assign(execution(), {
            owner: 'test-owner',
            repo: 'test-repo',
            eventName: 'pull_request',
            isIssue: false,
            isPullRequest: true,
            pullRequest: { number: 12, action: 'edited' },
            inputs: { pull_request: { head: { sha: 'abc1234' } } },
        });
        const results = [new Result({
            id: 'UpdateTitleUseCase',
            success: true,
            executed: true,
            steps: ['Title normalized'],
        })];

        await finishGithubAction(
            action,
            results,
            {} as never,
            {} as never,
            { publish: mockEvidencePublish },
            { publish: mockSummaryPublish },
        );

        const summary = mockSummaryPublish.mock.calls[0][0] as string;
        expect(summary).toContain('| Results | Succeeded: 1 · Failed: 0 · Skipped: 0 |');
        expect(summary).not.toContain('UpdateTitleUseCase');
        expect(summary).not.toContain('Title normalized');
        expect(mockPublishInvoke).toHaveBeenCalledWith(expect.objectContaining({ locale: 'en-US' }));
        expect(mockEvidencePublish).not.toHaveBeenCalled();
    });

    it('keeps metadata-only failures visible without adding a generic PR comment', async () => {
        const action = Object.assign(execution(), {
            eventName: 'pull_request',
            isIssue: false,
            isPullRequest: true,
            pullRequest: { number: 12, action: 'edited' },
        });
        const failure = new Result({
            id: 'UpdateTitleUseCase',
            success: false,
            executed: true,
            errors: [new ApplicationError('provider.unavailable', 'Title normalization failed.')],
        });

        await finishGithubAction(
            action,
            [failure],
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
        );

        expect(mockPublishInvoke).toHaveBeenCalledWith(expect.objectContaining({ locale: 'en-US' }));
        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining('`provider.unavailable`'));
        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.not.stringContaining('Title normalization failed.'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: provider.unavailable'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Action: Retry when the provider is available.'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Title normalization failed.'));
    });

    it('fails the action for unresolved findings only when the generic policy is enabled', async () => {
        const findingResult = new Result({
            id: 'DetectPotentialProblemsUseCase',
            success: true,
            executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'completed', elapsedMs: 1, configuredEffort: 'smart' },
                findingStates: completeFindingStates({ open: 2, reopened: 1 }) },
        });
        const nonBlocking = Object.assign(execution(), {
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: false }),
        });
        await finishGithubAction(nonBlocking, [findingResult], {} as never, {} as never);
        expect(core.setFailed).not.toHaveBeenCalled();

        const blocking = Object.assign(execution(), {
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
        });
        await finishGithubAction(blocking, [findingResult], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.actionable-findings'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Action: Inspect and correct or resolve the findings'));
    });

    it('retains the execution-failure code when analysis failed before a completed finding result', async () => {
        const blocking = Object.assign(execution(), {
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
        });
        const failed = new Result({ id: 'DetectPotentialProblemsUseCase', success: false, executed: true,
            errors: [new ApplicationError('workflow.failed', 'Safe fixture execution failure.')] });
        await finishGithubAction(blocking, [failed], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.failed'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('workflow.actionable-findings'));
    });

    it.each(['partial', 'superseded', 'failed'])('does not claim completion for a %s review with actionable findings', async (outcome) => {
        const blocking = Object.assign(execution(), {
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
        });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome, elapsedMs: 1, configuredEffort: 'smart' },
                findingStates: completeFindingStates({ open: 1 }) } });
        await finishGithubAction(blocking, [result], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.review-incomplete'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('workflow.actionable-findings'));
    });

    it('does not infer a completed review from finding counts without outcome telemetry', async () => {
        const blocking = Object.assign(execution(), {
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
        });
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { findingStates: completeFindingStates({ open: 1 }) } });
        await finishGithubAction(blocking, [result], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.review-incomplete'));
    });

    it('rejects no-findings telemetry that conflicts with actionable finding counts', async () => {
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'no-findings', elapsedMs: 1, configuredEffort: 'smart' },
                findingStates: completeFindingStates({ open: 1 }) } });
        await finishGithubAction(execution(), [result], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: provider.contract-invalid'));
    });


    it('accepts freshly verified duplicate completion without a workflow failure', async () => {
        await finishGithubAction(execution(), [new Result({ id: 'ReconcileClosedIssueMetadataUseCase', success: true,
            executed: false, payload: { issueCompletion: { nativeClosed: true, reconciled: true, outcome: 'already-converged' } } })], {} as never, {} as never);
        expect(core.setFailed).not.toHaveBeenCalled();
    });
    it('retains independent cleanup failure even when completion metadata already converged', async () => {
        const error = closedIssueReconciliationError(new ApplicationError('workflow.stale', 'SECRET'), {
            resultId: 'RetireProgressUseCase', phase: 'card-verification', state: 'closed', reason: 'completed', changed: 1, remaining: 1 });
        await finishGithubAction(execution(), [new Result({ id: 'ReconcileClosedIssueMetadataUseCase', success: true, executed: false }),
            new Result({ id: 'RetireProgressUseCase', success: false, executed: true, errors: [error] })], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('RetireProgressUseCase, phase card-verification'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Confirmed changes: 1'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('SECRET'));
    });
    it('fails every workflow that reports an application error', async () => {
        const failed = new Result({
            id: 'AgentBackedFeature',
            success: false,
            executed: true,
            errors: [new ApplicationError('agent.failed', 'Agent execution failed.')],
        });

        await finishGithubAction(execution(), [failed], {} as never, {} as never);

        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: agent.failed'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Action: Inspect the sanitized agent status'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Agent execution failed.'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringMatching(/Reference: [0-9a-f-]{36}/));
    });

    it('reports pending Bugbot review blocks without claiming a provider outage', async () => {
        const failed = new Result({
            id: 'DetectPotentialProblemsUseCase',
            success: false,
            executed: true,
            errors: [new ApplicationError('workflow.presentation-pending', 'Review summaries remain pending.', {
                recovery: {
                    id: 'bugbot-review-blocks-pending',
                    variables: { pendingCount: 21 },
                },
            })],
        });

        await finishGithubAction(execution(), [failed], {} as never, {} as never);

        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.presentation-pending'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('21 historical review status blocks remain pending'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('provider.unavailable'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Retry when the provider is available'));
    });

    it('renders the complete failure atomically in the repository locale', async () => {
        const action = Object.assign(execution(), {
            locale: { repository: 'es-MX', issue: 'es-MX', pullRequest: 'es-MX' },
        });
        const failed = new Result({
            id: 'AgentBackedFeature',
            success: false,
            executed: true,
            errors: [new ApplicationError('provider.rate-limited', 'English provider message.')],
        });

        await finishGithubAction(action, [failed], {} as never, {} as never);

        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Impacto: El proveedor limitó temporalmente la operación.'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Código de error: provider.rate-limited'));
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Reintentable: Sí'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('English provider message.'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Impact:'));
    });

    it('preserves operation-specific recovery context in the same catalog locale', async () => {
        const action = Object.assign(execution(), {
            locale: { repository: 'es-ES', issue: 'es-ES', pullRequest: 'es-ES' },
        });
        const failed = new Result({
            id: 'PrepareManagedBranchUseCase',
            success: false,
            executed: true,
            errors: [new ApplicationError('provider.unavailable', 'Producer message.', {
                recovery: {
                    id: 'managed-branch-enrichment-failed',
                    variables: { branchName: 'feature/42-localized-errors' },
                },
            })],
        });

        await finishGithubAction(
            action,
            [failed],
            {} as never,
            {} as never,
            undefined,
            { publish: mockSummaryPublish },
        );

        const expected = 'Se conservaron la rama feature/42-localized-errors y su parche de configuración.';
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining(expected));
        expect(mockSummaryPublish).toHaveBeenCalledWith(expect.stringContaining(expected));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('Producer message.'));
        expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('El proveedor no estaba disponible'));
    });

    it('always fails unknown finding state and applies the configured policy to verification-required', async () => {
        const resultWith = (findingStates: Record<string, number>) => new Result({
            id: 'DetectPotentialProblemsUseCase', success: true, executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 1, outcome: 'completed', elapsedMs: 1, configuredEffort: 'smart' },
                findingStates },
        });
        await finishGithubAction(execution(), [resultWith(completeFindingStates({ unknown: 1 }))], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: provider.contract-invalid'));

        jest.mocked(core.setFailed).mockClear();
        const blocking = Object.assign(execution(), {
            ai: new Ai('', 'model', false, [], false, 'low', 20, [], undefined, undefined, { failOnUnresolved: true }),
        });
        await finishGithubAction(blocking, [resultWith(completeFindingStates({ 'verification-required': 2 }))], {} as never, {} as never);
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: workflow.actionable-findings'));
    });

    it('fails closed when owned finding-state evidence is malformed', async () => {
        const malformed = new Result({
            id: 'DetectPotentialProblemsUseCase',
            success: true,
            executed: true,
            payload: { findingStates: { open: 0 } },
        });

        await finishGithubAction(execution(), [malformed], {} as never, {} as never);

        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: provider.contract-invalid'));
    });

    it('fails closed when review telemetry requires but omits finding-state evidence', async () => {
        const missing = new Result({
            id: 'DetectPotentialProblemsUseCase',
            success: true,
            executed: true,
            payload: {
                bugbotTelemetry: {
                    schemaVersion: 1,
                    outcome: 'no-findings',
                    elapsedMs: 10,
                    configuredEffort: 'smart',
                    headSha: 'abc1234',
                },
            },
        });

        await finishGithubAction(execution(), [missing], {} as never, {} as never);

        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: provider.contract-invalid'));
    });

    it('fails closed when valid review state coexists with malformed telemetry', async () => {
        const valid = new Result({
            id: 'valid',
            success: true,
            executed: true,
            payload: {
                bugbotTelemetry: {
                    schemaVersion: 1,
                    outcome: 'completed',
                    elapsedMs: 10,
                    configuredEffort: 'smart',
                    headSha: 'abc1234',
                },
                findingStates: completeFindingStates(),
            },
        });
        const malformed = new Result({
            id: 'malformed',
            success: true,
            executed: true,
            payload: { bugbotTelemetry: { schemaVersion: 2, outcome: 'completed', elapsedMs: 10 } },
        });

        await finishGithubAction(execution(), [valid, malformed], {} as never, {} as never);

        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Error code: provider.contract-invalid'));
    });
});

function completeFindingStates(overrides: Record<string, number> = {}): Record<string, number> {
    return {
        open: 0,
        reopened: 0,
        fixed: 0,
        obsolete: 0,
        dismissed: 0,
        'verification-required': 0,
        unknown: 0,
        ...overrides,
    };
}


describe('admission recovery stays in the immutable run summary (#725)',()=>{
    beforeEach(()=>{jest.clearAllMocks();mockSummaryPublish.mockResolvedValue(undefined);mockStoreInvoke.mockResolvedValue(undefined);mockPublishInvoke.mockResolvedValue(undefined);});
    function blocked(locale='en-US', fields=['VaultStadio Version']) {
        const action=execution();action.issueWorkflowRuntimeMode='block';Object.assign(action,{locale:{...action.locale,repository:locale}});
        const error=new ApplicationError('configuration.invalid','private source value',{recovery:{id:'issue-workflow-admission-blocked',variables:issueWorkflowDiagnostic({status:'invalid',kind:'bugfix',missingHeadings:fields})!}});
        return {action, result:new Result({id:'IssueWorkflowAdmission',success:false,executed:false,errors:[error]})};
    }
    async function finish(value:ReturnType<typeof blocked>,resolver?:never) {await finishGithubAction(value.action,[value.result],{} as never,{} as never,undefined,{publish:mockSummaryPublish},resolver);return mockSummaryPublish.mock.calls.at(-1)?.[0] as string;}
    it('names the exact configured missing field in the Job Summary',async()=>expect(await finish(blocked())).toContain('VaultStadio Version'));
    it('does not persist a minimal configuration after rejected admission',async()=>{await finish(blocked());expect(mockStoreInvoke).not.toHaveBeenCalled();});
    it('does not publish a diagnostic conversation card or reply',async()=>{await finish(blocked());expect(mockPublishInvoke).not.toHaveBeenCalled();});
    it('1268 review: names a stopped deploy in the Job Summary without writing an admission comment',async()=>{
      const value=blocked();
      const message='Deployment was not dispatched: Branch preparation did not complete. Repair branch preparation and rerun.';
      const deploy=new Result({id:'DeployAddedUseCase',success:false,executed:true,
        steps:[message],errors:[new ApplicationError('workflow.failed',message,
          {recovery:{id:'deploy-dispatch-branch-preparation-blocked',variables:{}}})]});
      await finishGithubAction(value.action,[value.result,deploy],{} as never,{} as never,undefined,{publish:mockSummaryPublish});
      const summary=mockSummaryPublish.mock.calls.at(-1)?.[0] as string;
      expect(summary).toContain('Deployment was not dispatched');
      expect(summary).toContain('branch preparation did not complete');
      expect(mockPublishInvoke).not.toHaveBeenCalled();
      expect(mockStoreInvoke).not.toHaveBeenCalled();
      const spanish=blocked('es-ES');
      await finishGithubAction(spanish.action,[spanish.result,deploy],{} as never,{} as never,undefined,{publish:mockSummaryPublish});
      expect(mockSummaryPublish.mock.calls.at(-1)?.[0]).toContain('No se lanzó el despliegue porque no terminó la preparación de la rama');
    });
    it('does not call the planner to localize a blocked diagnostic',async()=>{for(const durable of [false,true]){const value=blocked('fr-FR');if(durable){Object.assign(value.action.singleAction,{isDeploymentOrchestrationAction:true});value.action.currentConfiguration.deploymentOrchestration=deploymentOperation();}jest.spyOn(value.action.ai,'getAgentConfiguration').mockImplementation(()=>{throw Error('planner must not start');});await finish(value);expect(value.action.ai.getAgentConfiguration).not.toHaveBeenCalled();}});
    it('does not consult the dynamic catalog resolver before admission',async()=>{const resolver={resolve:jest.fn(()=>{throw Error('no translation');})};await finish(blocked('fr-FR'),resolver as never);expect(resolver.resolve).not.toHaveBeenCalled();});
    it('renders a complete Spanish diagnostic from the bundled catalog',async()=>{const text=await finish(blocked('es-ES'));expect(text).toContain('VaultStadio Version');expect(text).toContain('No se inició ninguna rama');});
    it('uses complete English fallback for a non-bundled locale',async()=>expect(await finish(blocked('ja-JP'))).toContain('Correct the exact headings'));
    it('does not expose issue body or provider prose through the new diagnostic',async()=>expect(await finish(blocked())).not.toContain('private source value'));
    it('keeps mapped heading Markdown and mentions inert in the summary',async()=>{const text=await finish(blocked('en-US',['<script>|`@team']));expect(text).not.toContain('<script>');expect(text).not.toContain('@team');expect(text).toContain('&#64;team');});
    it('retains the original error even when summary publication fails',async()=>{mockSummaryPublish.mockRejectedValueOnce(new Error('private summary failure'));await finish(blocked());expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('VaultStadio Version'));expect(core.setFailed).not.toHaveBeenCalledWith(expect.stringContaining('private summary failure'));});
    it('keeps admission failure non-retryable until its fields are repaired',async()=>{await finish(blocked());expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Retryable: No'));});
    it('leaves previous configuration unchanged on repeated rejected events',async()=>{const value=blocked();value.action.currentConfiguration.workingBranch='bugfix/42-owned';await finish(value);await finish(value);expect(value.action.currentConfiguration.workingBranch).toBe('bugfix/42-owned');expect(mockStoreInvoke).not.toHaveBeenCalled();expect(mockPublishInvoke).not.toHaveBeenCalled();});
    it('also keeps passive no-op admission free of conversation and config writes',async()=>{const value=blocked();value.action.issueWorkflowRuntimeMode='noop';value.result=new Result({id:'IssueWorkflowAdmission',success:true,executed:false});await finish(value);expect(mockStoreInvoke).not.toHaveBeenCalled();expect(mockPublishInvoke).not.toHaveBeenCalled();expect(core.setFailed).not.toHaveBeenCalled();});
    it('returns repaired admitted executions to normal publication and persistence',async()=>{const value=blocked();value.action.issueWorkflowRuntimeMode='execute';value.result=new Result({id:'repaired',success:true,executed:true});await finish(value);expect(mockPublishInvoke).toHaveBeenCalledTimes(1);expect(mockStoreInvoke).toHaveBeenCalledTimes(1);expect(core.setFailed).not.toHaveBeenCalled();});
});


describe('installed Bugbot shadow diagnostics', () => {
    it('exports a simulation receipt and counts without exporting private evidence or approval authority', () => {
        jest.mocked(core.setOutput).mockClear();
        const report = new Result({ id: 'DetectPotentialProblemsUseCase', success: true });
        report.payload = { bugbotShadowVerification: {
            resolvedModel: 'gpt-6-luna', provider: 'codex', detectorEffort: 'xhigh',
            verifier: { model: 'gpt-6.1-sol', provider: 'codex', effort: 'xhigh' },
            publicationSimulation: { status: 'invalid' },
            candidates: [{ status: 'verdict', verdict: 'confirmed', reason: 'private claim', citations: ['private receipt'] },
                { status: 'technical-failure', reason: 'private failure' }],
        } };
        expect(emitBugbotShadowSummary([report])).toContain('1 confirmed, 0 refuted, 0 inconclusive, 1 technical failure(s)');
        const value = jest.mocked(core.setOutput).mock.calls.find(([key]) => key === 'bugbot-shadow-summary')?.[1] as string;
        expect(core.setOutput).toHaveBeenCalledWith('bugbot-verification-summary', value);
        expect(core.setOutput).toHaveBeenCalledWith('bugbot-shadow-summary', expect.any(String));
        expect(JSON.parse(value)).toEqual([expect.objectContaining({ confirmed: 1, technicalFailures: 1,
            approvalReceipt: { mode: 'shadow', publication: 'simulated', approvalEligible: false, verification: 'invalid' },
            verifier: { model: 'gpt-6.1-sol', provider: 'codex', effort: 'xhigh' } })]);
        expect(value).not.toContain('private');
    });
    it('reports an enforced projection without labeling it shadow or inventing a simulated approval receipt', () => {
        jest.mocked(core.setOutput).mockClear();
        const result = new Result({ id: 'DetectPotentialProblemsUseCase', success: true });
        result.payload = { bugbotShadowVerification: {
            resolvedModel: 'detector', provider: 'codex', verifier: { model: 'verifier', provider: 'opencode' },
            publicationSimulation: { status: 'incomplete' },
            candidates: [{ status: 'verdict', verdict: 'refuted', reason: 'private claim' },
                { status: 'verdict', verdict: 'inconclusive', missing: 'private source' }],
        } };
        const summary = emitBugbotShadowSummary([result], 'enforced');
        expect(summary).toContain('### Bugbot verification');
        expect(summary).toContain('1 refuted, 1 inconclusive');
        expect(summary).toContain('review remains incomplete');
        expect(summary).not.toContain('shadow');
        expect(core.setOutput).not.toHaveBeenCalledWith('bugbot-shadow-summary', expect.anything());
        const value = jest.mocked(core.setOutput).mock.calls.find(([key]) => key === 'bugbot-verification-summary')?.[1] as string;
        expect(JSON.parse(value)).toEqual([expect.objectContaining({ verificationMode: 'enforced',
            verifiedProjection: 'incomplete', refuted: 1, inconclusive: 1 })]);
        expect(value).not.toContain('approvalReceipt');
        expect(value).not.toContain('private');
    });
});
