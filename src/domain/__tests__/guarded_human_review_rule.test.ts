import { hasGuardedHumanReviewRule } from '../guarded_human_review_rule';

const review = (count: unknown, dismissal: unknown = true) => ({
    type: 'pull_request', parameters: {
        required_approving_review_count: count,
        dismiss_stale_reviews_on_push: dismissal,
    },
});

describe('guarded human review rule', () => {
    it('requires an enforced approval and stale dismissal in an effective ruleset', () => {
        expect(hasGuardedHumanReviewRule([review(1)])).toBe(true);
        expect(hasGuardedHumanReviewRule([{ type: 'required_status_checks' }, review(2)])).toBe(true);
    });

    it.each([[], [review(0)], [review(1, false)], [review('1')],
        [review(11)], [{ type: 'pull_request', parameters: null }], [null], {}])('does not treat an unenforced or unreadable rule as protection: %j', rules => {
        expect(hasGuardedHumanReviewRule(rules)).toBe(false);
    });
});
