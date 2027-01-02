import type { BoundBugbotContextReadPorts } from '../../../../../ports/bugbot_context_ports';
import { buildMarker } from '../../../../../policies/bugbot_finding_marker_policy';
import type {
  BugbotContextSource,
  BugbotPullRequestIdentity,
  BugbotSourceCoverage,
} from '../../../../../../domain/bugbot/context';
import {
  loadBugbotContext,
  preflightBugbotContext,
} from '../load_bugbot_context_use_case';
import type { BugbotContextRequest } from '../bugbot_context_request';

jest.mock('../../../../../../utils/logger', () => ({ logDebugInfo: jest.fn() }));

const sha = 'a'.repeat(40);
const identity: BugbotPullRequestIdentity = {
  number: 50,
  state: 'open',
  draft: false,
  baseRepository: { owner: 'acme', name: 'repo', id: 7 },
  headRepositoryOwner: 'acme',
  headRef: 'feature/42',
  headSha: sha,
};

function coverage(
  source: BugbotContextSource,
  items: number = 0,
  overrides: Partial<BugbotSourceCoverage> = {},
): BugbotSourceCoverage {
  return {
    source,
    status: 'complete',
    pagesFetched: items > 0 ? 1 : 0,
    itemsFetched: items,
    itemsRetained: items,
    omittedItems: 0,
    truncatedItems: 0,
    limitReached: false,
    ...overrides,
  };
}

function request(
  target: Partial<BugbotContextRequest['target']> = {},
): BugbotContextRequest {
  return {
    target: {
      repository: { owner: 'acme', name: 'repo', id: 7 },
      triggerKind: 'pull_request',
      issueNumber: 42,
      headOwner: 'acme',
      headRef: 'feature/42',
      expectedHeadSha: sha,
      pullRequestSelection: { kind: 'event', number: 50 },
      ...target,
    },
    trustedAuthorLogin: 'bugbot',
    ignorePatterns: [],
    organizationRules: [],
  };
}

function ports(
  overrides: Partial<BoundBugbotContextReadPorts> = {},
): BoundBugbotContextReadPorts {
  return {
    getPullRequestReviewCommentBody: jest.fn().mockResolvedValue(null),
    getPullRequest: jest.fn().mockResolvedValue(identity),
    findOpenPullRequestsByExactHead: jest.fn().mockResolvedValue([identity]),
    listIssueComments: jest.fn().mockResolvedValue({
      value: [],
      coverage: coverage('issue-comments'),
    }),
    listPullRequestReviewComments: jest.fn().mockResolvedValue({
      value: [],
      coverage: coverage('pull-request-comments'),
    }),
    listPullRequestReviews: jest.fn().mockResolvedValue({
      value: [],
      coverage: coverage('pull-request-reviews'),
    }),
    listPullRequestReviewThreadStates: jest.fn().mockResolvedValue({
      value: {},
      coverage: coverage('review-threads'),
    }),
    getReviewDiffSnapshot: jest.fn().mockResolvedValue({
      value: {
        changes: [{
          filename: 'src/example.ts',
          status: 'modified',
          additions: 1,
          deletions: 0,
          patch: '@@ -1 +1 @@\n+fixed',
        }],
        filesWithFirstDiffLine: [{ path: 'src/example.ts', firstLine: 1 }],
        filesWithDiffLocations: [{ path: 'src/example.ts', locations: [{ line: 1, side: 'RIGHT' }] }],
      },
      coverage: coverage('diff', 1),
    }),
    getPullRequestHeadSha: jest.fn().mockResolvedValue(sha),
    loadRules: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe('loadBugbotContext', () => {
  it('verifies an event PR and loads details only for that canonical identity', async () => {
    const reader = ports();
    const context = await loadBugbotContext(request(), reader);

    expect(context.canonicalPullRequest).toEqual(identity);
    expect(context.selectionReason).toBe('event');
    expect(context.prContext?.prHeadSha).toBe(sha);
    expect(reader.getPullRequest).toHaveBeenCalledWith(50);
    expect(reader.findOpenPullRequestsByExactHead).not.toHaveBeenCalled();
    expect(reader.listPullRequestReviewComments).toHaveBeenCalledWith(50);
    expect(reader.listPullRequestReviews).toHaveBeenCalledWith(50);
    expect(reader.listPullRequestReviewThreadStates).toHaveBeenCalledWith(50);
    expect(reader.getReviewDiffSnapshot).toHaveBeenCalledWith(50, sha);
  });

  it('retains a trusted review-summary-only finding for resolution without an inline thread', async () => {
    const findingId = 'src/example.ts:1:summary-only';
    const body = `Original review finding.\n${buildMarker(findingId, false, 'fp-11111111', 'sf-11111111')}`;
    const reader = ports({
      listPullRequestReviews: jest.fn().mockResolvedValue({
        value: [{ identity: '77', authorLogin: 'bugbot', body }],
        coverage: coverage('pull-request-reviews', 1),
      }),
    });

    const context = await loadBugbotContext(request(), reader);

    expect(context.existingByFindingId[findingId]?.reviewSummary).toMatchObject({
      reviewIdentity: '77', pullRequestNumber: 50, resolved: false,
    });
    expect(context.previousFindingsBlock).toContain(findingId);
    expect(context.eligibleResolutionIds.has(findingId)).toBe(true);
    expect(context.coverage.sources).toContainEqual(coverage('pull-request-reviews', 1));
  });

  it('excludes an untrusted review-summary marker from previous findings', async () => {
    const findingId = 'src/example.ts:1:untrusted-summary';
    const reader = ports({
      listPullRequestReviews: jest.fn().mockResolvedValue({
        value: [{ identity: '78', authorLogin: 'outside-user', body: buildMarker(findingId, false, 'fp-22222222', 'sf-22222222') }],
        coverage: coverage('pull-request-reviews', 1),
      }),
    });

    const context = await loadBugbotContext(request(), reader);
    expect(context.existingByFindingId[findingId]).toBeUndefined();
    expect(context.previousFindingsBlock).not.toContain(findingId);
  });

  it('fails context loading when the Review-summary provider read fails', async () => {
    const reader = ports({ listPullRequestReviews: jest.fn().mockRejectedValue(new Error('review read unavailable')) });
    await expect(loadBugbotContext(request(), reader)).rejects.toThrow('review read unavailable');
  });

  it('loads the exact issue_comment PR using its verified provider head identity', async () => {
    const providerIdentity = {
      ...identity,
      headRepositoryOwner: 'fork-owner',
      headRef: 'feature/current',
      headSha: 'f'.repeat(40),
    };
    const reader = ports({
      getPullRequest: jest.fn().mockResolvedValue(providerIdentity),
    });

    const context = await loadBugbotContext(request({
      triggerKind: 'issue_comment',
      headOwner: 'acme',
      headRef: '',
      expectedHeadSha: undefined,
    }), reader);

    expect(context.canonicalPullRequest).toEqual(providerIdentity);
    expect(context.prContext?.prHeadSha).toBe('f'.repeat(40));
    expect(reader.getPullRequest).toHaveBeenCalledWith(50);
    expect(reader.findOpenPullRequestsByExactHead).not.toHaveBeenCalled();
    expect(reader.getReviewDiffSnapshot).toHaveBeenCalledWith(50, providerIdentity.headSha);
  });

  it('loads PR rules using its provider-verified head rather than the comment workflow checkout', async () => {
    const reader = ports({ loadRules: jest.fn().mockResolvedValue([
      { source: '.copilot/BUGBOT.learned.md', scope: 'learned', content: 'Verified branch rule' },
    ]) });
    const context = await loadBugbotContext(request({ triggerKind: 'issue_comment', expectedHeadSha: undefined }), reader);
    expect(reader.loadRules).toHaveBeenCalledWith(['src/example.ts'], sha);
    expect(context.reviewRuleSources).toEqual(['learned:.copilot/BUGBOT.learned.md']);
    expect(context.reviewRulesBlock).toContain('Verified branch rule');
  });

  it('selects one exact-head PR when no event candidate exists', async () => {
    const reader = ports();
    const context = await loadBugbotContext(
      request({ pullRequestSelection: { kind: 'exact-head', required: false } }),
      reader,
    );

    expect(context.selectionReason).toBe('exact-head');
    expect(reader.findOpenPullRequestsByExactHead).toHaveBeenCalledWith('acme', 'feature/42');
    expect(reader.getPullRequest).not.toHaveBeenCalled();
  });

  it('rejects ambiguous exact-head selection before any detail read', async () => {
    const reader = ports({
      findOpenPullRequestsByExactHead: jest.fn().mockResolvedValue([
        identity,
        { ...identity, number: 51 },
      ]),
    });

    await expect(loadBugbotContext(
      request({ pullRequestSelection: { kind: 'exact-head', required: false } }),
      reader,
    )).rejects.toMatchObject({ code: 'provider.conflict' });
    expect(reader.listIssueComments).not.toHaveBeenCalled();
    expect(reader.getReviewDiffSnapshot).not.toHaveBeenCalled();
  });

  it('rejects a stale event identity without falling back to head search', async () => {
    const reader = ports({
      getPullRequest: jest.fn().mockResolvedValue({ ...identity, headSha: 'b'.repeat(40) }),
    });

    await expect(loadBugbotContext(request(), reader)).rejects.toMatchObject({ code: 'workflow.stale' });
    expect(reader.findOpenPullRequestsByExactHead).not.toHaveBeenCalled();
    expect(reader.listIssueComments).not.toHaveBeenCalled();
  });

  it('rejects a PR-required target when the exact query has no match', async () => {
    const reader = ports({ findOpenPullRequestsByExactHead: jest.fn().mockResolvedValue([]) });
    await expect(loadBugbotContext(
      request({ pullRequestSelection: { kind: 'exact-head', required: true } }),
      reader,
    )).rejects.toMatchObject({ code: 'workflow.stale' });
  });

  it('rejects a malformed event PR before any identity lookup or head fallback', async () => {
    const reader = ports();

    await expect(loadBugbotContext(
      request({ pullRequestSelection: { kind: 'event' } }),
      reader,
    )).rejects.toMatchObject({ code: 'workflow.stale' });

    expect(reader.getPullRequest).not.toHaveBeenCalled();
    expect(reader.findOpenPullRequestsByExactHead).not.toHaveBeenCalled();
    expect(reader.listIssueComments).not.toHaveBeenCalled();
  });

  it('loads issue-only context without invoking any PR detail port', async () => {
    const reader = ports({
      listIssueComments: jest.fn().mockResolvedValue({
        value: [{ id: 1, body: 'Human context', user: { login: 'alice' } }],
        coverage: coverage('issue-comments', 1),
      }),
    });
    const context = await loadBugbotContext(request({
      triggerKind: 'issue_comment',
      headRef: '',
      expectedHeadSha: undefined,
      pullRequestSelection: { kind: 'exact-head', required: false },
    }), reader);

    expect(context.canonicalPullRequest).toBeNull();
    expect(context.reviewConversationBlock).toContain('Human context');
    expect(reader.findOpenPullRequestsByExactHead).not.toHaveBeenCalled();
    expect(reader.listPullRequestReviewComments).not.toHaveBeenCalled();
    expect(reader.listPullRequestReviewThreadStates).not.toHaveBeenCalled();
    expect(reader.getReviewDiffSnapshot).not.toHaveBeenCalled();
  });

  it('aborts the context load when a required provider surface fails', async () => {
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockRejectedValue(new Error('provider unavailable')),
    });
    await expect(loadBugbotContext(request(), reader)).rejects.toThrow('provider unavailable');
    expect(reader.loadRules).not.toHaveBeenCalled();
  });

  it('never runs more than two independent detail reads concurrently', async () => {
    let active = 0;
    let maximum = 0;
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const bounded = async <T>(value: T, source: BugbotContextSource) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await gate;
      active -= 1;
      return { value, coverage: coverage(source) };
    };
    const reader = ports({
      listIssueComments: jest.fn(() => bounded([], 'issue-comments')),
      listPullRequestReviewComments: jest.fn(() => bounded([], 'pull-request-comments')),
      listPullRequestReviewThreadStates: jest.fn(() => bounded({}, 'review-threads')),
      getReviewDiffSnapshot: jest.fn(() => bounded({
        changes: [],
        filesWithFirstDiffLine: [],
        filesWithDiffLocations: [],
      }, 'diff')),
    });
    const contextRequest = request();
    const preflight = await preflightBugbotContext(contextRequest, reader);
    const pending = loadBugbotContext(contextRequest, reader, preflight);
    await Promise.resolve();
    await Promise.resolve();
    expect(maximum).toBe(2);
    release();
    await pending;
    expect(maximum).toBe(2);
  });

  it('propagates fixed-limit reads as partial coverage without treating them as failures', async () => {
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockResolvedValue({
        value: { changes: [], filesWithFirstDiffLine: [], filesWithDiffLocations: [] },
        coverage: coverage('diff', 1_000, {
          status: 'partial',
          pagesFetched: 10,
          limitReached: true,
          providerLimitReached: true,
        }),
      }),
    });
    const context = await loadBugbotContext(request(), reader);
    expect(context.coverage.status).toBe('partial');
    expect(context.coverage.sources).toContainEqual(expect.objectContaining({
      source: 'diff',
      status: 'partial',
      limitReached: true,
      providerLimitReached: true,
    }));
  });

  it('turns prompt-sized diff overflow into complete lossless partitions', async () => {
    const changes = Array.from({ length: 8 }, (_, index) => ({
      filename: `src/file-${index}.ts`,
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch: `${index}`.repeat(12_000),
    }));
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockResolvedValue({
        value: { changes, filesWithFirstDiffLine: [], filesWithDiffLocations: [] },
        coverage: coverage('diff', changes.length),
      }),
    });

    const loaded = await loadBugbotContext(request(), reader);
    const diffCoverage = loaded.coverage.sources.find((source) => source.source === 'diff');

    expect(loaded.reviewDiffPartitions?.length).toBeGreaterThan(1);
    expect(loaded.reviewDiffFileCount).toBe(8);
    expect(loaded.reviewDiffFragmentCount).toBe(8);
    expect(diffCoverage).toEqual(expect.objectContaining({
      status: 'complete',
      itemsFetched: 8,
      itemsRetained: 8,
      omittedItems: 0,
      truncatedItems: 0,
      limitReached: false,
    }));
    expect(loaded.coverage.status).toBe('complete');
  });

  it('assigns all 1,090 provider paths at the selected head', async () => {
    const changes = Array.from({ length: 1_090 }, (_, index) => ({
      filename: index === 1_089 ? 'src/reference.ts' : `assets/${index}.png`,
      status: 'added',
      additions: index === 1_089 ? 1 : 0,
      deletions: 0,
      patch: index === 1_089 ? '@@ -0 +1 @@\n+export const reference = true;' : '',
    }));
    const getReviewDiffSnapshot = jest.fn().mockResolvedValue({
      value: { changes, filesWithFirstDiffLine: [], filesWithDiffLocations: [] },
      coverage: coverage('diff', changes.length, { pagesFetched: 11 }),
    });
    const loaded = await loadBugbotContext(request(), ports({ getReviewDiffSnapshot }));

    expect(getReviewDiffSnapshot).toHaveBeenCalledWith(50, sha);
    expect(loaded.coverage.status).toBe('complete');
    expect(loaded.reviewDiffFileCount).toBe(changes.length);
    expect(loaded.reviewDiffPartitions?.flatMap(partition => partition.files)).toEqual(changes.map(file => file.filename));
    expect(loaded.reviewDiffPartitions?.every(partition => partition.headSha === sha)).toBe(true);
  });

  it('fails before model analysis when the exhaustive plan exceeds the execution ceiling', async () => {
    const changes = Array.from({ length: 65 }, (_, index) => ({
      filename: `src/oversized/file-${index}.ts`,
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch: String(index % 10).repeat(62_000),
    }));
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockResolvedValue({
        value: { changes, filesWithFirstDiffLine: [], filesWithDiffLocations: [] },
        coverage: coverage('diff', changes.length),
      }),
    });

    await expect(loadBugbotContext(request(), reader)).rejects.toMatchObject({
      name: 'BugbotReviewCompletenessError',
      facts: { resource: 'capability', observed: 1, limit: 0 },
    });
    expect(reader.loadRules).not.toHaveBeenCalled();
  });

  it('fails before rules or model analysis for oversized raw input even when a small plan could be normalized', async () => {
    const changes = [{ filename: 'src/huge.ts', status: 'modified', additions: 1, deletions: 0,
      patch: '\r'.repeat(4_096_001) }];
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockResolvedValue({
        value: { changes, filesWithFirstDiffLine: [], filesWithDiffLocations: [] },
        coverage: coverage('diff', changes.length),
      }),
    });

    await expect(loadBugbotContext(request(), reader)).rejects.toMatchObject({
      name: 'BugbotReviewCompletenessError',
      facts: { resource: 'capability', observed: 1, limit: 0 },
    });
    expect(reader.loadRules).not.toHaveBeenCalled();
  });

  it('reports malformed UTF-16 provider input without misleading split-PR guidance', async () => {
    const changes = [{ filename: 'src/malformed.ts', status: 'modified', additions: 1, deletions: 0,
      patch: '+\uD83D' }];
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockResolvedValue({
        value: { changes, filesWithFirstDiffLine: [], filesWithDiffLocations: [] },
        coverage: coverage('diff', changes.length),
      }),
    });

    await expect(loadBugbotContext(request(), reader)).rejects.toMatchObject({
      name: 'BugbotReviewCompletenessError',
      facts: { resource: 'source', observed: 1, limit: 0 },
    });
    expect(reader.loadRules).not.toHaveBeenCalled();
  });

  it('propagates an unexpected diff planning error without reclassifying it as a size limit', async () => {
    const corruptChange = {
      filename: 'src/corrupt.ts',
      status: 'modified',
      additions: 1,
      deletions: 0,
      get patch(): string {
        throw new Error('corrupt provider patch');
      },
    };
    const reader = ports({
      getReviewDiffSnapshot: jest.fn().mockResolvedValue({
        value: {
          changes: [corruptChange],
          filesWithFirstDiffLine: [],
          filesWithDiffLocations: [],
        },
        coverage: coverage('diff', 1),
      }),
    });

    await expect(loadBugbotContext(request(), reader)).rejects.toThrow('corrupt provider patch');
    expect(reader.loadRules).not.toHaveBeenCalled();
  });

  it('makes only retained previous findings eligible for resolution', async () => {
    const issueComments = Array.from({ length: 101 }, (_, index) => ({
      id: index + 1,
      body: `Finding ${index}\n${buildMarker(
        `finding-${index}`,
        false,
        `fp-${String(index).padStart(8, '0')}`,
        `sf-${String(index).padStart(8, '0')}`,
      )}`,
      user: { login: 'bugbot' },
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }));
    const reader = ports({
      listIssueComments: jest.fn().mockResolvedValue({
        value: issueComments,
        coverage: coverage('issue-comments', issueComments.length),
      }),
    });
    const context = await loadBugbotContext(request(), reader);

    expect(context.eligibleResolutionIds.size).toBe(100);
    expect(context.eligibleResolutionIds.has('finding-0')).toBe(false);
    expect(context.eligibleResolutionIds.has('finding-100')).toBe(true);
    expect(context.coverage.status).toBe('partial');
    expect(context.previousFindingsBlock).toContain('older finding was omitted');
  });
});


it('bugbot-analysis-and-autofix-C11 loads the complete report once without false partial conversation coverage', async () => {
  const body = '## Codecov report\n'.padEnd(5959, 'x');
  const reader = ports({ listIssueComments: jest.fn().mockResolvedValue({ value: [{ id: 7, body,
    user: { login: 'codecov-commenter' }, isAutomatedAuthor: false }], coverage: coverage('issue-comments', 1) }) });
  const result = await loadBugbotContext(request(), reader);
  expect(result.coverage.status).toBe('complete');
  expect(result.coverage.sources.find(source => source.source === 'human-conversation')).toMatchObject({
    status: 'complete', itemsFetched: 1, itemsRetained: 1, omittedItems: 0, truncatedItems: 0, limitReached: false,
  });
  expect(result.reviewConversationBlock).toContain('Discussion fragment 2/2');
  expect(result.reviewConversationBlock).not.toContain('[untrusted content truncated]');
});
it('bugbot-analysis-and-autofix-C12 keeps mixed-source accounting and real partial context independently of complete diff analysis', async () => {
  const reader = ports({ listIssueComments: jest.fn().mockResolvedValue({ value: [
    { id: 1, body: 'report'.repeat(1000), user: { login: 'codecov-commenter' }, isAutomatedAuthor: false },
    { id: 2, body: 'bot'.repeat(10000), user: { login: 'bugbot' } },
    { id: 3, body: 'bot'.repeat(10000), user: { login: 'scanner' }, isAutomatedAuthor: true },
    { id: 4, body: 'human'.repeat(10000), user: { login: 'reviewer' } },
  ], coverage: coverage('issue-comments', 4) }) });
  const result = await loadBugbotContext(request(), reader);
  expect(result.coverage.status).toBe('partial');
  expect(result.coverage.sources.find(source => source.source === 'diff')?.status).toBe('complete');
  expect(result.coverage.sources.find(source => source.source === 'human-conversation')).toMatchObject({
    status: 'partial', itemsRetained: 2, truncatedItems: 1, truncatedItemIds: ['issue:4'], limitReached: true,
  });
});
it('bugbot-analysis-and-autofix-C13 never repairs incomplete diff evidence by fully retaining conversation', async () => {
  const reader = ports(); const snapshot = await reader.getReviewDiffSnapshot(50);
  reader.getReviewDiffSnapshot = jest.fn().mockResolvedValue({ ...snapshot,
    coverage: coverage('diff', 1, { status: 'partial', omittedItems: 1, limitReached: true }) });
  reader.listIssueComments = jest.fn().mockResolvedValue({ value: [{ id: 7, body: 'report'.repeat(1000) }], coverage: coverage('issue-comments', 1) });
  const result = await loadBugbotContext(request(), reader);
  expect(result.coverage.status).toBe('partial');
  expect(result.coverage.sources.find(source => source.source === 'diff')?.status).toBe('partial');
  expect(result.coverage.sources.find(source => source.source === 'human-conversation')).toMatchObject({ status: 'complete', truncatedItems: 0 });
});

it.each(['identity', 'source'])('rejects framed %s mismatches before rules or reviewer execution', async stage => {
    const current: BugbotPullRequestIdentity = { ...identity, baseSha: sha, baseRefSha: sha, baseRef: 'develop', headRepositoryName: 'repo', changedFileCount: 1 };
    const changes = [{ filename: 'huge.ts', status: 'modified', additions: 1, deletions: 1, patch: 'x'.repeat(4096001) }];
    const reader = ports({ getPullRequest: async () => current,
        getSourceBoundPullRequest: async () => stage === 'identity' ? { ...current, baseSha: 'b'.repeat(40) } : current,
        getReviewDiffSnapshot: async () => ({ value: { changes, filesWithFirstDiffLine: [], filesWithDiffLocations: [] }, coverage: coverage('diff', 1) }) });
    const source = { readCompleteSource: jest.fn(async () => ({ identity: { owner: 'foreign', repository: 'repo', pullRequestNumber: 50,
        baseRef: 'develop', baseSha: sha, headOwner: 'acme', headRepository: 'repo', headRef: 'feature/42', headSha: sha, mergeBaseSha: sha }, changes: [], complete: true })) };
    await expect(loadBugbotContext(request(), reader, undefined, source)).rejects.toMatchObject({ facts: { resource: 'identity' } });
    expect(reader.loadRules).not.toHaveBeenCalled();
    if (stage === 'identity') expect(source.readCompleteSource).not.toHaveBeenCalled();
});
