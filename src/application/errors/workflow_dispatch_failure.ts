import { ApplicationError, type ApplicationErrorCode } from './application_error';

const TRANSIENT_NETWORK_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND']);

/** Reduces an untrusted provider failure to a safe, actionable dispatch result. */
export function workflowDispatchFailure(cause: unknown): ApplicationError {
    if (cause instanceof ApplicationError) {
        if (!cause.retryable) return cause;
        return new ApplicationError(cause.code,
            'Deployment workflow dispatch was not confirmed. Inspect the workflow run list before requesting another attempt.',
            { cause, retryable: false, recovery: cause.recovery });
    }
    const status = httpStatus(cause);
    const rateLimited = status === 429 || (status === 403
        && (headerValue(cause, 'x-ratelimit-remaining') === '0' || headerValue(cause, 'retry-after') !== undefined));
    const code: ApplicationErrorCode = rateLimited ? 'provider.rate-limited'
        : status === 401 ? 'authorization.credential-invalid'
        : status === 403 ? 'authorization.denied'
        : status === 404 ? 'provider.not-found'
        : status === 409 ? 'provider.conflict'
        : status === 400 || status === 422 ? 'provider.contract-invalid'
        : status === 408 || (status !== undefined && status >= 500) ? 'provider.unavailable'
        : status !== undefined && status >= 400 ? 'unexpected'
        : TRANSIENT_NETWORK_CODES.has(networkCode(cause) ?? '') ? 'provider.unavailable'
        : 'unexpected';
    const message = status === undefined
        ? 'Deployment workflow dispatch failed without a classified HTTP response.'
        : `Deployment workflow dispatch failed (HTTP ${status}).`;
    // A lost response can follow an accepted dispatch. Preserve the provider
    // category, but never advertise an automatic replay of this side effect.
    return new ApplicationError(code, message, { cause, retryable: false });
}

function httpStatus(cause: unknown): number | undefined {
    if (!cause || typeof cause !== 'object') return undefined;
    const error = cause as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
    const value = [error.status, error.statusCode, error.response?.status]
        .find(candidate => Number.isInteger(candidate) && Number(candidate) >= 100 && Number(candidate) <= 599);
    return typeof value === 'number' ? value : undefined;
}

function networkCode(cause: unknown): string | undefined {
    if (!cause || typeof cause !== 'object') return undefined;
    const code = (cause as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
}

function headerValue(cause: unknown, name: string): string | undefined {
    // Called only after an HTTP 403 was read from the provider error object.
    const error = cause as { headers?: unknown; response?: { headers?: unknown } };
    const headers = error.response?.headers ?? error.headers;
    if (!headers || typeof headers !== 'object') return undefined;
    if ('get' in headers && typeof headers.get === 'function') {
        const value = headers.get(name);
        return value === undefined || value === null ? undefined : String(value);
    }
    const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name);
    return entry?.[1] === undefined || entry?.[1] === null ? undefined : String(entry[1]);
}
