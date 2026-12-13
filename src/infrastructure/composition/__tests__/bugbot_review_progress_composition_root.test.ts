import * as core from '@actions/core';
import { githubBugbotReviewProgress } from '../../github/github_bugbot_review_progress_adapter';
import { createGithubBugbotReviewProgress } from '../bugbot_review_progress_composition_root';

jest.mock('@actions/core', () => ({ setOutput: jest.fn() }));
jest.mock('../../github/github_bugbot_review_progress_adapter', () => ({ githubBugbotReviewProgress: jest.fn() }));
jest.mock('../github_pull_request_client_factory', () => ({ createPullRequestLifecycleClient: jest.fn(() => ({})) }));

it('binds a published live Review Check to the selected head and acknowledgment marker', () => {
    jest.mocked(githubBugbotReviewProgress).mockReturnValue({ observe: jest.fn() });
    const port = createGithubBugbotReviewProgress(
        { owner: 'vypdev', repository: 'copilot', token: 'fixture-token', pullNumber: 1066 },
        { observeReview: jest.fn() } as never,
        { publish: jest.fn() } as never,
        { GITHUB_RUN_ID: '14', GITHUB_RUN_ATTEMPT: '2', GITHUB_REPOSITORY: 'vypdev/copilot',
            GITHUB_SERVER_URL: 'https://github.com' },
    );

    expect(port).toBeDefined();
    const recordSelectedHead = jest.mocked(githubBugbotReviewProgress).mock.calls[0][5];
    recordSelectedHead?.('a'.repeat(40));
    expect(core.setOutput).toHaveBeenCalledWith('bugbot-status-card-head', 'a'.repeat(40));
    expect(core.setOutput).toHaveBeenCalledWith('bugbot-review-started', 'true');
});
