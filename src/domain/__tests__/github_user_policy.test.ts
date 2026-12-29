import { githubUsersMatch, isValidGithubLogin } from '../github_user_policy';

describe('githubUsersMatch', () => {
    it('matches GitHub logins without case sensitivity', () => {
        expect(githubUsersMatch('Copilot-Bot', 'copilot-bot')).toBe(true);
    });

    it('does not match different or empty logins', () => {
        expect(githubUsersMatch('developer', 'copilot-bot')).toBe(false);
        expect(githubUsersMatch('', '')).toBe(false);
    });
});

describe('isValidGithubLogin', () => {
    it('accepts single-hyphen segments and the documented length boundary', () => {
        expect(isValidGithubLogin('vypbot')).toBe(true);
        expect(isValidGithubLogin('bot-x')).toBe(true);
        expect(isValidGithubLogin('a'.repeat(39))).toBe(true);
    });

    it.each(['bot--x', '-bot', 'bot-', 'bot_x', 'a'.repeat(40), '', ' vypbot ', 'vypbot\n'])('rejects a username GitHub cannot create: %s', value => {
        expect(isValidGithubLogin(value)).toBe(false);
    });

    it.each([10, 13, 0x2028, 0x2029])('rejects a final line terminator at code point %s', codePoint => {
        expect(isValidGithubLogin(`vypbot${String.fromCodePoint(codePoint)}`)).toBe(false);
    });

    it('rejects Unicode characters that fold to ASCII under a case-insensitive regex', () => {
        expect(isValidGithubLogin('bot-K')).toBe(false);
        expect(isValidGithubLogin('ſervice')).toBe(false);
        expect(isValidGithubLogin('Bot-X')).toBe(true);
    });
});
