import type { ApplicationErrorCode } from '../../model/application_error';
import type { GithubReadFailureReason } from '../../../domain/github_read_failure_reason';

export interface GithubErrorShape {
    status?: number;
    message?: string;
    response?: unknown;
}

export const getGithubErrorStatus = (error: unknown): number | undefined => {
    if (typeof error !== "object" || error === null) return undefined;
    const status = (error as GithubErrorShape).status;
    return typeof status === "number" ? status : undefined;
};

export const isGithubNotFound = (error: unknown): boolean => getGithubErrorStatus(error) === 404;

/** Reduces an untrusted description-read exception to an HTTP status or allowlisted transport cause. */
export function githubReadFailureReason(error: unknown): GithubReadFailureReason {
    const status = getGithubErrorStatus(error);
    if (status !== undefined && Number.isSafeInteger(status) && status >= 100 && status <= 599) {
        return `http-${status}`;
    }
    const code = readRecord(error)?.code;
    if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'transport-timeout';
    if (code === 'ECONNRESET') return 'transport-reset';
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'transport-dns';
    if (code === 'ECONNREFUSED') return 'transport-refused';
    return 'no-http-status';
}

/** Compatibility alias for the existing issue-description adapter. */
export const githubIssueDescriptionReadReason = githubReadFailureReason;

/** Classifies failed GitHub API calls without copying untrusted provider text. */
export function githubApiErrorCode(error: unknown): ApplicationErrorCode {
    const status = getGithubErrorStatus(error);
    if (status === 401) return 'authorization.credential-invalid';
    if (isGithubRateLimited(error)) return 'provider.rate-limited';
    if (status === 403) return 'authorization.denied';
    if (status === 404) return 'provider.not-found';
    if (status === 409 || status === 412) return 'provider.conflict';
    if (status === 400 || status === 422) return 'provider.contract-invalid';
    return 'provider.unavailable';
}

/** Compatibility name for existing metadata-read adapters. */
export const githubReadErrorCode = githubApiErrorCode;

export const isGithubRateLimited = (error: unknown): boolean => {
    const status = getGithubErrorStatus(error);
    if (status === 429) return true;
    if (status !== 403) return false;
    const record = readRecord(error);
    const response = readRecord(record?.response);
    const headers = readRecord(response?.headers);
    const message = readRecord(response?.data)?.message ?? record?.message;
    return readHeader(headers, 'retry-after') !== undefined
        || readHeader(headers, 'x-ratelimit-remaining') === '0'
        || (typeof message === 'string' && /rate limit|secondary rate|abuse limit|too many requests/i.test(message));
};

export const isGithubPermissionDenied = (error: unknown): boolean => {
    if (getGithubErrorStatus(error) !== 403) return false;
    const errorRecord = readRecord(error);
    const headers = readRecord(readRecord(errorRecord?.response)?.headers);
    if (readHeader(headers, 'retry-after') !== undefined) return false;
    if (readHeader(headers, 'x-ratelimit-remaining') === '0') return false;
    if (readHeader(headers, 'x-github-sso') !== undefined) return false;
    const message = errorRecord?.message;
    if (typeof message !== 'string') return false;
    const normalized = message.trim().toLowerCase();
    return normalized === 'forbidden'
        || normalized.includes('resource not accessible by integration')
        || normalized.includes('resource not accessible by personal access token')
        || normalized.includes('permission')
        || normalized.includes('not permitted')
        || normalized.includes('not allowed')
        || normalized.includes('must have admin rights');
};

export const isGithubAlreadyExists = (error: unknown): boolean => {
    if (getGithubErrorStatus(error) !== 422) return false;
    return hasAlreadyExistsValidationCode(error) || hasAlreadyExistsMessage(error);
};

function hasAlreadyExistsValidationCode(error: unknown): boolean {
    const responseData = readRecord(readRecord(error)?.response)?.data;
    const validationErrors = readRecord(responseData)?.errors;
    return Array.isArray(validationErrors)
        && validationErrors.some((validationError) => readRecord(validationError)?.code === "already_exists");
}

function hasAlreadyExistsMessage(error: unknown): boolean {
    const message = readRecord(error)?.message;
    if (typeof message !== "string") return false;
    const normalized = message.toLowerCase();
    return normalized.includes("already exists") || normalized.includes("already_exists");
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : undefined;
}

function readHeader(headers: Record<string, unknown> | undefined, expected: string): string | undefined {
    if (!headers) return undefined;
    const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === expected);
    const value = key ? headers[key] : undefined;
    return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}
