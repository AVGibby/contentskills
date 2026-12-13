import { useRef } from 'react';

/** Signed local/object-storage URLs are valid for 60 minutes; keep one stable for 45 minutes per file. */
const STABLE_MS = 45 * 60 * 1000;

const basePathOf = (url: string) => {
  const q = url.indexOf('?');
  return q === -1 ? url : url.slice(0, q);
};

/**
 * Keeps a signed media URL stable across background query refetches so HTML `<video>` elements do not
 * reload and pause every time the API mints a fresh `?expires=...&signature=...` query string.
 * Updates immediately when the underlying file path or optional `versionKey` changes, or before expiry.
 */
export function useStableMediaUrl(url: string | null | undefined, versionKey = ''): string | undefined {
  const cache = useRef<{ identity: string; url: string; at: number } | null>(null);
  if (!url) {
    cache.current = null;
    return undefined;
  }
  const identity = `${basePathOf(url)}|${versionKey}`;
  const now = Date.now();
  const prev = cache.current;
  if (prev && prev.identity === identity && now - prev.at < STABLE_MS) {
    return prev.url;
  }
  cache.current = { identity, url, at: now };
  return url;
}
