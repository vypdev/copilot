/** A publication failure that operators can distinguish without provider DTOs. */
export class BugbotStatusCardPublicationError extends Error {
    constructor(readonly reason: 'writer-queued' | 'source-unverified') {
        super(reason === 'writer-queued'
            ? 'The trusted Bugbot status card writer remained queued before publication acknowledgment.'
            : 'The Bugbot status card source could not be verified against the current pull request and target branch.');
    }
}
