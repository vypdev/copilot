import { guardedRequiredApprovalCount, hasGuardedStaleApprovalRule } from '../guarded_stale_approval_rule';

const review = (count: unknown, dismissal: unknown = true) => ({
    type: 'pull_request', parameters: {
        required_approving_review_count: count,
        dismiss_stale_reviews_on_push: dismissal,
    },
});

describe('guarded stale approval rule', () => {
    it('requires an enforced approval and stale dismissal in an effective ruleset', () => {
        expect(hasGuardedStaleApprovalRule([review(1)])).toBe(true);
        expect(hasGuardedStaleApprovalRule([{ type: 'required_status_checks' }, review(2)])).toBe(true);
        expect(guardedRequiredApprovalCount([review(1), review(2)])).toBe(2);
    });

    it.each([[], [review(0)], [review(1, false)], [review('1')],
        [review(11)], [{ type: 'pull_request', parameters: null }],
        [review(1), review(1, false)], [review(1), review(0)], [null], {}])('does not treat an unenforced or unreadable rule as protection: %j', rules => {
        expect(hasGuardedStaleApprovalRule(rules)).toBe(false);
        expect(guardedRequiredApprovalCount(rules)).toBeUndefined();
    });
});
