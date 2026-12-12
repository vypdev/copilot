/** A publication failure that operators can distinguish without provider DTOs. */
export class BugbotStatusCardPublicationError extends Error {
    constructor(readonly reason: 'writer-queued') {
        super('The trusted Bugbot status card writer remained queued before publication acknowledgment.');
    }
}
