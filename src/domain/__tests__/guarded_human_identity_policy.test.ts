import { parseGuardedHumanIds } from '../guarded_human_identity_policy';

describe('guarded human identity policy', () => {
  it('accepts a bounded, explicit set of stable GitHub user IDs', () => {
    expect([...parseGuardedHumanIds('24, 31')!]).toEqual([24, 31]);
  });

  it.each([undefined, '', '0', '-1', '01', '24,', ',24', '24,24', '24,abc',
    '9007199254740992', '1'.repeat(4097), Array.from({ length: 101 }, (_, i) => i + 1).join(',')])(
    'fails closed on absent, malformed, duplicate or unbounded IDs: %s', value => {
      expect(parseGuardedHumanIds(value)).toBeUndefined();
    });
});
