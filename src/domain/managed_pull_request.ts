import type { DeploymentOperationSnapshot, ManagedPullRequestPhase } from "./deployment_operation";
import { githubUsersMatch } from './github_user_policy';

export interface ManagedPullRequestIdentity {
  readonly operationId: string;
  readonly phase: ManagedPullRequestPhase;
  readonly issue: number;
}

/** Native PR facts and the independently authenticated automation principal. */
export interface ManagedPullRequestNativeSource {
  readonly authorLogin?: string;
  readonly botLogin?: string;
  readonly repository: string;
  readonly headRepository: string;
  readonly headRef: string;
  readonly headSha: string;
  readonly baseRef: string;
  readonly releaseTree?: string;
  readonly hotfixTree?: string;
}

const MANAGED_PULL_REQUEST_PATTERN = /<!-- copilot-deployment operation-id="([A-Za-z0-9._-]+)" phase="(promotion|reconciliation)" issue="([1-9][0-9]*)" -->/;

export function buildManagedPullRequestMarker(identity: ManagedPullRequestIdentity): string {
  if (!isSafeOperationId(identity.operationId) || !Number.isSafeInteger(identity.issue) || identity.issue < 1) {
    throw new Error("Managed pull request identity is invalid.");
  }
  return `<!-- copilot-deployment operation-id="${identity.operationId}" phase="${identity.phase}" issue="${identity.issue}" -->`;
}

export function parseManagedPullRequestMarker(body: string | null | undefined): ManagedPullRequestIdentity | undefined {
  const match = MANAGED_PULL_REQUEST_PATTERN.exec(body ?? "");
  if (!match) return undefined;
  const issue = Number(match[3]);
  if (!Number.isSafeInteger(issue) || issue < 1 || !isSafeOperationId(match[1])) return undefined;
  return { operationId: match[1], phase: match[2] as ManagedPullRequestPhase, issue };
}

/** Fail closed when a deployment marker is malformed or repeated in a PR body. */
export function classifyManagedPullRequestMarker(body: string | null | undefined):
  | { readonly kind: "absent" }
  | { readonly kind: "valid"; readonly identity: ManagedPullRequestIdentity }
  | { readonly kind: "invalid" } {
  const markerCount = (body ?? "").match(/<!--\s*copilot-deployment(?=\s|-->|$)/giu)?.length ?? 0;
  if (markerCount === 0) return { kind: "absent" };
  if (markerCount !== 1) return { kind: "invalid" };
  const identity = parseManagedPullRequestMarker(body);
  return identity ? { kind: "valid", identity } : { kind: "invalid" };
}

export function isSafeOperationId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/.test(value);
}

/** A marker is only a claim; the current durable operation must record this exact PR. */
export function isManagedPullRequestOwnedByOperation(
  marker: ManagedPullRequestIdentity,
  pullRequestNumber: number,
  operation: DeploymentOperationSnapshot,
): boolean {
  if (!Number.isSafeInteger(pullRequestNumber) || pullRequestNumber < 1
      || marker.issue === pullRequestNumber || marker.operationId !== operation.operationId) return false;
  if (marker.phase === 'promotion') return operation.promotionPullRequest === pullRequestNumber;
  return operation.reconciliationTargets.filter(target => target.pullRequest === pullRequestNumber).length === 1;
}

/** An editable launcher snapshot cannot by itself attest who created the PR. */
export function matchesManagedPullRequestNativeSource(
  marker: ManagedPullRequestIdentity,
  pullRequestNumber: number,
  operation: DeploymentOperationSnapshot,
  source: ManagedPullRequestNativeSource,
): boolean {
  if (!githubUsersMatch(source.authorLogin ?? '', source.botLogin ?? '')
      || !source.repository || source.headRepository.toLowerCase() !== source.repository.toLowerCase()) return false;
  if (marker.phase === 'promotion') {
    // The branch was frozen in the durable operation. Current tree settings
    // may change while this managed PR is in flight.
    const versionSuffix = `/${operation.version}`;
    return operation.promotionPullRequest === pullRequestNumber
      && source.headRef === operation.sourceBranch && source.baseRef === operation.productionBranch
      && operation.sourceBranch.length > versionSuffix.length
      && operation.sourceBranch.endsWith(versionSuffix)
      && Boolean(source.headSha) && source.headSha.toLowerCase() === operation.sourceSha.toLowerCase();
  }
  const targets = operation.reconciliationTargets.filter(target => target.pullRequest === pullRequestNumber);
  if (targets.length !== 1) return false;
  const target = targets[0];
  const expectedHeadSha = target.syncBranch ? target.syncSha : target.sourceSha;
  if (!expectedHeadSha || !source.headSha) return false;
  return source.headRef === (target.syncBranch ?? target.sourceBranch)
    && source.baseRef === target.targetBranch
    && source.headSha.toLowerCase() === expectedHeadSha.toLowerCase();
}
