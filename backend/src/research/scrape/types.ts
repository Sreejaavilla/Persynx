import type { TrimmablePage } from '../extraction/page-trimmer.js';

export interface ScrapedPage {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  html: string;
  fetchedAt: string;
  fromCache: boolean;
  contentSha256: string;
}

export interface PageFetcher {
  fetch(
    url: string,
    opts?: { signal?: AbortSignal }
  ): Promise<ScrapedPage>;
}

export interface ParsedLink {
  href: string;
  text: string;
  kind: 'datasheet' | 'cad' | 'other';
}

export interface ParsedImage {
  src: string;
  alt: string | null;
}

export interface ParsedPage extends TrimmablePage {
  fetchedAt: string;
  finalUrl: string;
  canonicalUrl: string | null;
  lang: string | null;
  headings: string[];
  links: ParsedLink[];
  images: ParsedImage[];
}

export type PageParser = (
  html: string,
  url: string,
  fetchedAt: string
) => ParsedPage;
