import { buildBugbotActionableReviewMarker, readBugbotActionableReviewMarker } from '../bugbot_actionable_review_marker_policy';

const native = { repositoryId: 19, pullNumber: 11, baseSha: 'a'.repeat(40), runId: 23, attempt: 2 };
const headSha = 'c'.repeat(40);
const marker = buildBugbotActionableReviewMarker(native, headSha, 2)!;

it('round trips a bounded completed actionable result bound to one native attempt', () => {
    expect(readBugbotActionableReviewMarker(`Review completed.\n\n${marker}`, native, headSha)).toBe(2);
    expect(buildBugbotActionableReviewMarker(native, headSha, 0)).toBeUndefined();
});

it.each([
    ['repository', { ...native, repositoryId: 20 }, headSha],
    ['pull request', { ...native, pullNumber: 12 }, headSha],
    ['base', { ...native, baseSha: 'b'.repeat(40) }, headSha],
    ['run', { ...native, runId: 24 }, headSha],
    ['attempt', { ...native, attempt: 3 }, headSha],
    ['head', native, 'd'.repeat(40)],
] as const)('rejects a marker from another %s', (_label, expected, head) => {
    expect(readBugbotActionableReviewMarker(marker, expected, head)).toBeUndefined();
});

it('rejects duplicate, malformed and extended markers', () => {
    expect(readBugbotActionableReviewMarker(marker + marker, native, headSha)).toBeUndefined();
    expect(readBugbotActionableReviewMarker(marker.replace(/-->$/u, 'x-->'), native, headSha)).toBeUndefined();
    const encoded = marker.match(/v1 ([A-Za-z0-9_-]+) -->/u)![1];
    const value = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<string, unknown>;
    const extra = Buffer.from(JSON.stringify({ ...value, approved: true })).toString('base64url');
    expect(readBugbotActionableReviewMarker(marker.replace(encoded, extra), native, headSha)).toBeUndefined();
    // Both strings pass the marker syntax; neither may authenticate a review.
    expect(readBugbotActionableReviewMarker(marker.replace(encoded, encoded + 'B'), native, headSha)).toBeUndefined();
    const invalidJson = Buffer.from('{').toString('base64url');
    expect(readBugbotActionableReviewMarker(marker.replace(encoded, invalidJson), native, headSha)).toBeUndefined();
});
