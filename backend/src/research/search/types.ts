export interface SearchQuery {
  text: string;
  partNumber: string;
  manufacturerKey: string;
  domains: string[];
  maxResults: number;
}

export interface SearchResult {
  url: string;
  title: string;
  snippet: string | null;
  domain: string;
  providerRank: number;
  provider: string;
}

export interface SearchProvider {
  readonly name: string;
  search(
    query: SearchQuery,
    opts?: { signal?: AbortSignal }
  ): Promise<SearchResult[]>;
}
