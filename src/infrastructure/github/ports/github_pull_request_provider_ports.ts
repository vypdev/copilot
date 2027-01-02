export interface GithubPullRequestChangesClient {
  paginate: {
    iterator(
      method: (
        parameters: Record<string, unknown>,
      ) => Promise<{ data: GithubPullRequestFile[] }>,
      parameters: Record<string, unknown>,
    ): AsyncIterable<{ data: GithubPullRequestFile[] }>;
  };
  rest: {
    pulls: {
      listFiles(
        parameters: Record<string, unknown>,
      ): Promise<{ data: GithubPullRequestFile[] }>;
      get(
        parameters: Record<string, unknown>,
      ): Promise<{ data: { head?: { sha?: string }; base?: { sha?: string; ref?: string }; changed_files?: number } }>;
    };
  };
}

export interface GithubPullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
  previous_filename?: string;
}

export interface GithubPullRequestLinkageResponse {
  repository?: {
    nameWithOwner?: string;
    pullRequest?: {
      number?: number;
      closingIssuesReferences?: {
        nodes: { number: number; repository: { nameWithOwner: string } }[];
        pageInfo: { hasNextPage: boolean; endCursor?: string | null };
      } | null;
    } | null;
  } | null;
}

export interface GithubPullRequestLifecycleClient {
  graphql?<T>(query: string, variables: Record<string, unknown>): Promise<T>;
  rest: {
    git?: {
      getRef(parameters: Record<string, unknown>): Promise<{ data: { ref?: string; object?: { sha?: string; type?: string } } }>;
    };
    pulls: {
      list(
        parameters: Record<string, unknown>,
      ): Promise<{ data: GithubPullRequestSummary[] }>;
      update(parameters: Record<string, unknown>): Promise<unknown>;
      get?(parameters: Record<string, unknown>): Promise<{ data: {
        number?: number;
        state?: string;
        draft?: boolean;
        changed_files?: number;
        body?: string | null;
        user?: { login?: string | null } | null;
        head?: {
          ref?: string | null;
          sha?: string | null;
          repo?: { name?: string | null; owner?: { login?: string | null } | null } | null;
        };
        base?: {
          sha?: string | null;
          ref?: string | null;
          repo?: {
            id?: number;
            name?: string | null;
            owner?: { login?: string | null } | null;
          } | null;
        };
      } }>;
    };
  };
}

export interface GithubPullRequestSummary {
  number: number;
  state?: string;
  draft?: boolean;
  changed_files?: number;
  body?: string | null;
  head?: {
    ref?: string | null;
    sha?: string | null;
    repo?: { name?: string | null; owner?: { login?: string | null } | null } | null;
  };
  base?: {
    sha?: string | null;
    ref?: string | null;
    repo?: {
      id?: number;
      name?: string | null;
      owner?: { login?: string | null } | null;
    } | null;
  };
}
