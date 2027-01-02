import { replyRequestBodyDigest } from '../../../../domain/reply_request_digest';
import type { ReplyRequestSnapshot } from '../../../ports/reply_request_read_ports';
import { RetireBranchSyncUseCase } from '../retire_branch_sync_use_case';
import type { Execution } from "../../../../data/model/execution";
import {
  buildAlignedBranchSyncComment,
  buildUnrelatedBranchSyncComment,
  buildRetiredBranchSyncComment,
  branchSyncPublicationIdentity,
  buildBranchSyncTransitionIntent,
  buildStaleBranchSyncComment,
} from "../../../policies/branch_sync_notification_policy";
import { ObserveBranchSyncUseCase } from "../observe_branch_sync_use_case";
import { projectBranchObservationContext } from '../../push_single_action_contexts';
import type { MessageCatalogResolutionPort } from '../../../ports/message_catalog_ports';
import { ENGLISH_BRANCH_SYNC_DEFINITION } from '../../../policies/branch_sync_message_catalog';
import { resolveStaticBranchSyncCatalog } from '../../../policies/branch_sync_message_catalog';
import { renderTransitionNotification } from '../../steps/common/transition_notification_workflow';
import { catalogPlaceholders, catalogPluralCategories, type CatalogMessage } from '../../../../domain/message_catalog';
import { ApplicationError } from '../../../errors/application_error';

const dependency = { issueNumber: 42, parentBranch: "develop", workingBranch: "feature/42" };
const messages = resolveStaticBranchSyncCatalog('en-US');

function staleBody(aheadBy = 1, behindBy = 2): string {
  return buildStaleBranchSyncComment({
    owner: 'org', repository: 'repo', dependency,
    comparison: { aheadBy, behindBy }, messages,
  });
}

function execution(overrides: Record<string, unknown> = {}) {
  return projectBranchObservationContext({
    owner: "org",
    repo: "repo",
    tokenUser: "vypbot",
    tokens: { token: "token" },
    locale: { repository: 'en-US', issue: 'en-US', pullRequest: 'en-US' },
    ai: { getAgentConfiguration: () => ({ provider: 'codex', model: 'planner-model' }) },
    commit: { branch: "develop" },
    inputs: { after: "abc" },
    ...overrides,
  } as unknown as Execution);
}

function setup(input: {
  behindBy?: number;
  comments?: Array<{ id: number; body: string | null; user?: { login?: string } }>;
  resolver?: MessageCatalogResolutionPort;
  removal?: 'removed' | 'compaction-required';
} = {}) {
  const dependencies = {
    listOpenDependencies: jest.fn().mockResolvedValue([dependency]),
    resolveTarget: jest.fn().mockImplementation(async (number: number) => ({ ...dependency, issueNumber: number, conversationNumber: number, workingBranch: `feature/${number}` })),
  };
  const comparisons = { compare: jest.fn().mockResolvedValue({ aheadBy: 1, behindBy: input.behindBy ?? 2 }) };
  const stored = [...(input.comments ?? [])];
  let nextId = Math.max(0, ...stored.map(comment => comment.id)) + 1;
  const notifications = {
    listIssueComments: jest.fn().mockImplementation(async () => stored.map(comment => ({ ...comment }))),
    addComment: jest.fn().mockImplementation(async (_issueNumber: number, body: string) => {
      stored.push({ id: nextId++, body, user: { login: 'vypbot' } });
    }),
    updateComment: jest.fn().mockImplementation(async (_issueNumber: number, commentId: number, body: string) => {
      const index = stored.findIndex(comment => comment.id === commentId);
      if (index >= 0) stored[index] = { ...stored[index], body };
    }),
    removeComment: jest.fn().mockImplementation(async (_issueNumber: number, commentId: number) => {
      if (input.removal === 'compaction-required') return 'compaction-required' as const;
      const index = stored.findIndex(comment => comment.id === commentId);
      if (index >= 0) stored.splice(index, 1);
      return 'removed' as const;
    }),
  };
  const nativeIssues = { readIssue: jest.fn().mockResolvedValue({ number: 42, state: 'open', reason: 'unknown', labels: [] }) };
  const freshness = { matches: jest.fn().mockImplementation(async (witness: ReplyRequestSnapshot) => {
    const card = stored.find(comment => comment.id === witness.commentId);
    return witness.target.kind === 'issue' && witness.target.number === 42 && card?.user?.login === witness.author
      && replyRequestBodyDigest(card?.body ?? '') === witness.bodyDigest;
  }) };
  return {
    freshness,
    nativeIssues,
    dependencies,
    comparisons,
    notifications,
    stored,
    useCase: new ObserveBranchSyncUseCase(dependencies, comparisons, notifications, input.resolver, nativeIssues,
      new RetireBranchSyncUseCase(nativeIssues, notifications, freshness), freshness),
  };
}

describe("ObserveBranchSyncUseCase", () => {
  it("creates one recommendation when an affected child is behind", async () => {
    const context = setup();
    const results = await context.useCase.invoke(execution());

    expect(context.comparisons.compare).toHaveBeenCalledWith("develop", "feature/42");
    expect(context.notifications.addComment).toHaveBeenCalledWith(
      42, expect.stringContaining('topic="branch-sync" target="issue:42"'),
    );
    expect(context.notifications.updateComment).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({ success: true, payload: { state: "stale", behindBy: 2 } });
  });

  it("updates the bot's current recommendation instead of creating notification spam", async () => {
    const context = setup({ comments: [{ id: 8, body: staleBody(0, 1), user: { login: "vypbot" } }] });
    await context.useCase.invoke(execution());

    expect(context.notifications.updateComment).toHaveBeenCalledWith(
      42, 8, expect.stringContaining('topic="branch-sync" target="issue:42"'),
    );
    expect(context.notifications.addComment).not.toHaveBeenCalled();
  });

  it('skips an unchanged stale-card update and creates no transition notification', async () => {
    const body = buildStaleBranchSyncComment({
      owner: 'org', repository: 'repo', dependency,
      comparison: { aheadBy: 1, behindBy: 2 },
      messages: resolveStaticBranchSyncCatalog('en-US'),
    });
    const context = setup({ comments: [{ id: 8, body, user: { login: 'vypbot' } }] });

    await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));

    expect(context.notifications.updateComment).not.toHaveBeenCalled();
    expect(context.notifications.addComment).not.toHaveBeenCalled();
  });

  it('updates a changed stale projection without creating another timeline notification', async () => {
    const body = buildStaleBranchSyncComment({
      owner: 'org', repository: 'repo', dependency,
      comparison: { aheadBy: 0, behindBy: 1 },
      messages: resolveStaticBranchSyncCatalog('en-US'),
    });
    const context = setup({ comments: [{ id: 8, body, user: { login: 'vypbot' } }] });

    await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));

    expect(context.notifications.updateComment).toHaveBeenCalledTimes(1);
    expect(context.notifications.addComment).not.toHaveBeenCalled();
  });

  it('publishes one short notification when an aligned card becomes stale', async () => {
    const aligned = buildAlignedBranchSyncComment(dependency, resolveStaticBranchSyncCatalog('en-US'));
    const context = setup({ comments: [{ id: 8, body: aligned, user: { login: 'vypbot' } }] });

    const results = await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));

    expect(context.notifications.updateComment).toHaveBeenCalledWith(42, 8, expect.stringContaining('topic="branch-sync" target="issue:42"'));
    expect(context.notifications.addComment).toHaveBeenCalledTimes(1);
    expect(context.notifications.addComment).toHaveBeenCalledWith(
      42,
      expect.stringContaining('[Open the current status](https://github.com/org/repo/issues/42#issuecomment-8)'),
    );
    expect(results[0]).toMatchObject({
      success: true,
      payload: { publicationTransition: { topic: 'branch-sync', target: 'issue:42', effect: 'created' } },
    });

    await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));
    expect(context.notifications.addComment).toHaveBeenCalledTimes(1);
    expect(context.notifications.updateComment).toHaveBeenCalledTimes(1);
  });

  it('updates aligned state without notifying when a trustworthy source head is unavailable', async () => {
    const aligned = buildAlignedBranchSyncComment(dependency, resolveStaticBranchSyncCatalog('en-US'));
    const context = setup({ comments: [{ id: 8, body: aligned, user: { login: 'vypbot' } }] });

    await context.useCase.invoke(execution());

    expect(context.notifications.updateComment).toHaveBeenCalledTimes(1);
    expect(context.notifications.addComment).not.toHaveBeenCalled();
  });

  it('reuses an exact transition and records compacted duplicate evidence', async () => {
    const messages = resolveStaticBranchSyncCatalog('en-US');
    const aligned = buildAlignedBranchSyncComment(dependency, messages);
    const intent = buildBranchSyncTransitionIntent(dependency, 'a'.repeat(40), 'en-US');
    const transition = renderTransitionNotification(intent, 'Existing notification.');
    const context = setup({
      comments: [
        { id: 8, body: aligned, user: { login: 'vypbot' } },
        { id: 9, body: transition, user: { login: 'vypbot' } },
        { id: 10, body: transition, user: { login: 'VYPBOT' } },
      ],
      removal: 'compaction-required',
    });

    const results = await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));

    expect(context.notifications.addComment).not.toHaveBeenCalled();
    expect(context.notifications.removeComment).toHaveBeenCalledWith(42, 10);
    expect(context.notifications.updateComment).toHaveBeenCalledWith(
      42, 10, expect.stringContaining('[View the original notification]'),
    );
    expect(results[0]).toMatchObject({
      success: true,
      payload: {
        publicationTransition: { effect: 'unchanged' },
        publicationCleanup: { compactedCommentIds: [10], compactedCount: 1 },
      },
    });
  });

  it('preserves the updated stale card and reports a publication-only failure', async () => {
    const aligned = buildAlignedBranchSyncComment(dependency, resolveStaticBranchSyncCatalog('en-US'));
    const context = setup({ comments: [{ id: 8, body: aligned, user: { login: 'vypbot' } }] });
    context.notifications.addComment.mockRejectedValueOnce(new Error('secret provider detail'));

    const first = await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));
    expect(first[0]).toMatchObject({
      success: false,
      payload: { state: 'stale', statusUpdated: true },
    });
    expect(first[0].steps[0]).toContain('status was updated');
    expect(JSON.stringify(first)).not.toContain('secret provider detail');

    const replay = await context.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));
    expect(replay[0]).toMatchObject({ success: true, payload: { state: 'stale' } });
    expect(context.notifications.addComment).toHaveBeenCalledTimes(1);
  });

  it("resolves the prior warning once the branch is aligned", async () => {
    const context = setup({
      behindBy: 0,
      comments: [{ id: 8, body: staleBody(), user: { login: "vypbot" } }],
    });
    const results = await context.useCase.invoke(execution({ commit: { branch: "feature/42" } }));

    expect(context.notifications.updateComment).toHaveBeenCalledWith(
      42, 8, expect.stringContaining('source="aligned:'),
    );
    expect(results[0]).toMatchObject({ payload: { state: "aligned" } });
  });

  it("reports an aligned branch without publishing when no stale warning exists", async () => {
    const context = setup({ behindBy: 0 });
    const results = await context.useCase.invoke(execution({ commit: { branch: "feature/42" } }));

    expect(context.notifications.addComment).not.toHaveBeenCalled();
    expect(context.notifications.updateComment).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({ success: true, payload: { state: "aligned", behindBy: 0 } });
  });

  it("does nothing for deleted pushes or unrelated branches", async () => {
    const deleted = setup();
    await expect(deleted.useCase.invoke(execution({ inputs: { after: "0".repeat(40) } }))).resolves.toEqual([]);
    expect(deleted.dependencies.listOpenDependencies).not.toHaveBeenCalled();

    const unrelated = setup();
    unrelated.dependencies.listOpenDependencies.mockResolvedValue([dependency]);
    await expect(unrelated.useCase.invoke(execution({ commit: { branch: "main" } }))).resolves.toEqual([]);
    expect(unrelated.comparisons.compare).not.toHaveBeenCalled();
  });

  it("isolates a provider failure into a sanitized result", async () => {
    const context = setup();
    context.comparisons.compare.mockRejectedValue(new Error("secret provider detail"));
    const results = await context.useCase.invoke(execution());

    expect(results[0]).toMatchObject({ success: false, executed: true });
    expect(results[0].steps[0]).toContain("issue #42");
    expect(JSON.stringify(results)).not.toContain("secret provider detail");
  });

  it('retains the classified comparison failure and does not publish an aligned card', async () => {
    const context = setup();
    context.comparisons.compare.mockRejectedValue(new ApplicationError('provider.not-found', 'Managed branch comparison failed.', {
      recovery: { id: 'branch-comparison-read-failed', variables: {
        operation: 'repos.compareCommits', reason: 'http-404', permission: 'contents-read',
      } },
    }));

    const [result] = await context.useCase.invoke(execution());

    expect(result).toMatchObject({ success: false, executed: true,
      errors: [{ code: 'provider.not-found', recovery: { id: 'branch-comparison-read-failed' } }],
      payload: { reconciliationComplete: false },
    });
    expect(context.notifications.addComment).not.toHaveBeenCalled();
    expect(context.notifications.updateComment).not.toHaveBeenCalled();
  });

  it('resolves one complete locale slice before publishing branch-sync copy', async () => {
    const frenchMessage = (message: CatalogMessage) => {
      const placeholders = [...new Set(catalogPlaceholders(message))].map(name => `{${name}}`).join(' ');
      const text = `Texte ${placeholders}`.trim();
      return typeof message === 'string'
        ? text
        : Object.fromEntries(catalogPluralCategories('fr-FR').map(category => [category, text]));
    };
    const resolve = jest.fn().mockResolvedValue({
      requestedLocale: 'fr-FR',
      resolvedLocale: 'fr-FR',
      source: 'dynamic',
      messages: Object.fromEntries(Object.entries(ENGLISH_BRANCH_SYNC_DEFINITION.messages)
        .map(([id, message]) => [id, id === 'branchSync.stale.heading'
          ? 'Synchronisation requise' : frenchMessage(message)])),
    });
    const context = setup({ resolver: { resolve } });

    await context.useCase.invoke(execution({ locale: { issue: 'fr-FR' } }));

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(context.notifications.addComment).toHaveBeenCalledWith(
      42,
      expect.stringContaining('## Synchronisation requise'),
    );
  });

  it("sanitizes a dependency-discovery failure at the observer boundary", async () => {
    const context = setup();
    context.dependencies.listOpenDependencies.mockRejectedValue(new Error("secret discovery detail"));

    const results = await context.useCase.invoke(execution());

    expect(context.comparisons.compare).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({ success: false, executed: true });
    expect(results[0].steps[0]).toBe("Unable to inspect branch synchronization safely.");
    expect(JSON.stringify(results)).not.toContain("secret discovery detail");
  });
});


describe('native terminal observation', () => {
  it('retires an existing warning for a closed issue without comparing or alerting', async () => {
    const f = setup({ comments: [{ id: 8, body: staleBody(), user: { login: 'vypbot' } }] });
    f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'closed', reason: 'completed', labels: ['100%'] });
    const [result] = await f.useCase.invoke(execution());
    expect(f.comparisons.compare).not.toHaveBeenCalled();
    expect(f.notifications.addComment).not.toHaveBeenCalled();
    expect(f.notifications.updateComment).toHaveBeenCalledWith(42, 8, expect.stringContaining('Issue closed'));
    expect(result).toMatchObject({ success: true, payload: { state: 'closed' } });
  });
  it('checks native closure before requesting an unsupported-locale catalog', async () => {
    const resolve = jest.fn().mockRejectedValue(new Error('No model should be reached for closed work'));
    const f = setup({ resolver: { resolve }, comments: [{ id: 8, body: staleBody(), user: { login: 'vypbot' } }] });
    f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'closed', reason: 'completed', labels: [] });
    const [result] = await f.useCase.invoke(execution({ locale: { issue: 'fr-FR' } }));
    expect(resolve).not.toHaveBeenCalled(); expect(f.comparisons.compare).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: true, payload: { state: 'closed' } });
    expect(f.stored[0].body).toContain('Issue closed');
  });
  it('retires without comparison if closure happens while resolving the open-work locale', async () => {
    const resolve = jest.fn().mockImplementation(async () => {
      f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'closed', reason: 'completed', labels: [] });
      return { requestedLocale: 'fr-FR', resolvedLocale: 'en-US', source: 'fallback' as const, messages: ENGLISH_BRANCH_SYNC_DEFINITION.messages };
    });
    const f = setup({ resolver: { resolve }, comments: [{ id: 8, body: staleBody(), user: { login: 'vypbot' } }] });
    const [result] = await f.useCase.invoke(execution({ locale: { issue: 'fr-FR' } }));
    expect(resolve).toHaveBeenCalledTimes(1); expect(f.comparisons.compare).not.toHaveBeenCalled();
    expect(f.notifications.addComment).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: true, payload: { state: 'closed' } });
  });
  it.each(['foreign-target', 'denied'])('withholds comparison if the post-localization native read is %s', async kind => {
    const resolve = jest.fn().mockImplementation(async () => {
      if (kind === 'denied') f.nativeIssues.readIssue.mockRejectedValue(new Error('private fresh issue diagnostic'));
      else f.nativeIssues.readIssue.mockResolvedValue({ number: 43, state: 'open', reason: 'unknown', labels: [] });
      return { requestedLocale: 'fr-FR', resolvedLocale: 'en-US', source: 'fallback' as const, messages: ENGLISH_BRANCH_SYNC_DEFINITION.messages };
    });
    const f = setup({ resolver: { resolve } });
    const [result] = await f.useCase.invoke(execution({ locale: { issue: 'fr-FR' } }));
    expect(result.success).toBe(false); expect(f.comparisons.compare).not.toHaveBeenCalled();
    expect(f.notifications.addComment).not.toHaveBeenCalled(); expect(JSON.stringify(result)).not.toContain('private fresh issue diagnostic');
  });
  it('shares one catalog request across multiple admitted open dependencies', async () => {
    const resolve = jest.fn().mockResolvedValue({ requestedLocale: 'fr-FR', resolvedLocale: 'en-US', source: 'fallback', messages: ENGLISH_BRANCH_SYNC_DEFINITION.messages });
    const f = setup({ resolver: { resolve } });
    f.dependencies.listOpenDependencies.mockResolvedValue([dependency, { ...dependency, issueNumber: 43, workingBranch: 'feature/43' }]);
    f.nativeIssues.readIssue.mockImplementation(async (number: number) => ({ number, state: 'open', reason: 'unknown', labels: [] }));
    const results = await f.useCase.invoke(execution({ locale: { issue: 'fr-FR' } }));
    expect(results).toHaveLength(2); expect(results.every(result => result.success)).toBe(true);
    expect(resolve).toHaveBeenCalledTimes(1); expect(f.comparisons.compare).toHaveBeenCalledTimes(2);
    expect(f.notifications.addComment).toHaveBeenCalledTimes(2);
  });
  it('does not create a warning when the issue closes during comparison', async () => {
    const f = setup();
    f.comparisons.compare.mockImplementation(async () => {
      f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'closed', reason: 'completed', labels: [] });
      return { aheadBy: 1, behindBy: 2 };
    });
    const [result] = await f.useCase.invoke(execution());
    expect(f.notifications.addComment).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
  });
  it('does not overwrite a retired card when closure happens during comment loading', async () => {
    const f = setup({ comments: [{ id: 8, body: staleBody(0, 1), user: { login: 'vypbot' } }] });
    f.notifications.listIssueComments.mockImplementation(async () => {
      f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'closed', reason: 'completed', labels: [] });
      return f.stored;
    });
    const [result] = await f.useCase.invoke(execution());
    expect(f.notifications.updateComment).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
  });
  it('fails closed on a denied native read without publishing provider diagnostics', async () => {
    const f = setup();
    f.nativeIssues.readIssue.mockRejectedValue(new Error('private native read'));
    const [result] = await f.useCase.invoke(execution());
    expect(result.success).toBe(false);
    expect(f.notifications.addComment).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private native read');
  });
});


describe('terminal observation publication fences', () => {
  it('withholds a transition alert if closure follows the status-card update', async () => {
    const f = setup({ comments: [{ id: 8, body: buildAlignedBranchSyncComment(dependency, messages), user: { login: 'vypbot' } }] });
    f.notifications.updateComment.mockImplementation(async () => {
      f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'closed', reason: 'completed', labels: [] });
    });
    const [result] = await f.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));
    expect(f.notifications.updateComment).toHaveBeenCalledTimes(1);
    expect(f.notifications.addComment).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, payload: { statusUpdated: true } });
  });
  it('does not compare or publish for a foreign native issue identity', async () => {
    const f = setup(); f.nativeIssues.readIssue.mockResolvedValue({ number: 43, state: 'open', reason: 'unknown', labels: [] });
    const [result] = await f.useCase.invoke(execution());
    expect(result.success).toBe(false); expect(f.comparisons.compare).not.toHaveBeenCalled();
    expect(f.notifications.addComment).not.toHaveBeenCalled();
  });
});


describe('reopened synchronization card', () => {
  it.each([0, 2])('replaces terminal copy with a fresh open comparison (%s behind)', async behindBy => {
    const body = buildRetiredBranchSyncComment(branchSyncPublicationIdentity(dependency), messages);
    const f = setup({ behindBy, comments: [{ id: 8, body, user: { login: 'vypbot' } }] });
    f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'open', reason: 'reopened', labels: [] });
    const [result] = await f.useCase.invoke(execution({ inputs: { after: 'a'.repeat(40) } }));
    expect(f.notifications.updateComment).toHaveBeenCalledWith(42, 8, expect.stringContaining(behindBy ? 'Action required' : 'Branch synchronized'));
    expect(f.stored[0].body).not.toContain('Issue closed');
    expect(result).toMatchObject({ success: true, payload: { state: behindBy ? 'stale' : 'aligned' } });
  });
});


it('keeps an already aligned reopened card unchanged', async () => {
  const body = buildAlignedBranchSyncComment(dependency, messages);
  const f = setup({ behindBy: 0, comments: [{ id: 8, body, user: { login: 'vypbot' } }] });
  f.nativeIssues.readIssue.mockResolvedValue({ number: 42, state: 'open', reason: 'reopened', labels: [] });
  await f.useCase.invoke(execution());
  expect(f.notifications.updateComment).not.toHaveBeenCalled(); expect(f.notifications.addComment).not.toHaveBeenCalled();
});


describe('observer relationship freshness (#723)', () => {
  it('withholds comparisons and writes when discovery no longer matches current configuration', async () => {
    const f=setup(); f.dependencies.resolveTarget.mockResolvedValue({...dependency,conversationNumber:42,workingBranch:'replacement'});
    const [result]=await f.useCase.invoke(execution());
    expect(result.success).toBe(false); expect(f.comparisons.compare).not.toHaveBeenCalled(); expect(f.notifications.addComment).not.toHaveBeenCalled();
  });
  it('withholds a stale-card creation after a relationship changes during comparison', async () => {
    const f=setup(); f.comparisons.compare.mockImplementationOnce(async()=>{
      f.dependencies.resolveTarget.mockResolvedValue(undefined); return {aheadBy:1,behindBy:2};
    });
    const [result]=await f.useCase.invoke(execution());
    expect(result.success).toBe(false); expect(f.notifications.addComment).not.toHaveBeenCalled();
  });
  it('retires an unrelated aligned card while retaining current branch drift', async () => {
    const body=buildAlignedBranchSyncComment({...dependency,workingBranch:'feature/80'},messages);
    const f=setup({comments:[{id:8,body,user:{login:'vypbot'}}]});
    const [result]=await f.useCase.invoke(execution());
    expect(result).toMatchObject({success:true,payload:{state:'stale',retiredCards:1}});
    expect(f.notifications.addComment).toHaveBeenCalledTimes(1);
    expect(f.stored.find(value=>value.id===8)?.body).toContain('Previous branch advisory retired');
    expect(f.comparisons.compare).toHaveBeenCalledWith('develop','feature/42');
  });
  it('retires old actionable guidance without creating an aligned card from scratch', async () => {
    const body=buildStaleBranchSyncComment({owner:'org',repository:'repo',dependency:{...dependency,workingBranch:'feature/74'},comparison:{aheadBy:6,behindBy:7},messages});
    const f=setup({behindBy:0,comments:[{id:8,body,user:{login:'vypbot'}}]});
    const [result]=await f.useCase.invoke(execution());
    expect(result).toMatchObject({success:true,payload:{state:'aligned',retiredCards:1}});
    expect(f.notifications.addComment).not.toHaveBeenCalled(); expect(f.stored[0].body).not.toContain('/copilot sync-branch');
  });
  it('reports partial historical effects when a later current-card publication fails', async () => {
    const body=buildAlignedBranchSyncComment({...dependency,workingBranch:'feature/80'},messages);
    const f=setup({comments:[{id:8,body,user:{login:'vypbot'}}]}); f.notifications.addComment.mockRejectedValueOnce(new Error('provider failed'));
    const [result]=await f.useCase.invoke(execution());
    expect(result).toMatchObject({success:false,payload:{retiredCards:1,reconciliationComplete:false}});
    expect(f.stored[0].body).toContain('Previous branch advisory retired');
  });
  it('fails closed when live relationship identity, parent, or conversation is unavailable', async () => {
    for (const target of [undefined,{...dependency,conversationNumber:41},{...dependency,conversationNumber:42,issueNumber:41},{...dependency,conversationNumber:42,parentBranch:'main'}]) {
      const f=setup(); f.dependencies.resolveTarget.mockResolvedValue(target);
      const [result]=await f.useCase.invoke(execution()); expect(result.success).toBe(false); expect(f.notifications.addComment).not.toHaveBeenCalled();
    }
  });
});


it('restores an aligned current pair whose historical card was retired under another relationship', async () => {
  const body=buildUnrelatedBranchSyncComment(branchSyncPublicationIdentity(dependency),{...dependency,workingBranch:'replacement'},messages);
  const f=setup({behindBy:0,comments:[{id:8,body,user:{login:'vypbot'}}]});
  const [result]=await f.useCase.invoke(execution());
  expect(result.success).toBe(true); expect(f.stored[0].body).toContain('Branch synchronized');
});
it('reactivates a retired pair as stale without claiming an aligned-to-stale transition', async () => {
  const body=buildUnrelatedBranchSyncComment(branchSyncPublicationIdentity(dependency),{...dependency,workingBranch:'replacement'},messages);
  const f=setup({comments:[{id:8,body,user:{login:'vypbot'}}]});
  const [result]=await f.useCase.invoke(execution({inputs:{after:'a'.repeat(40)}}));
  expect(result.success).toBe(true); expect(f.stored[0].body).toContain('Action required'); expect(f.notifications.addComment).not.toHaveBeenCalled();
});


it('rejects notification mutations bound to another issue before reaching the provider', async () => {
  const f=setup();
  const scoped=(f.useCase as unknown as {openNotifications(value:typeof dependency):typeof f.notifications}).openNotifications(dependency);
  await expect(scoped.updateComment(43,8,'wrong issue')).rejects.toMatchObject({code:'workflow.stale'});
  expect(f.notifications.updateComment).not.toHaveBeenCalled();
});
