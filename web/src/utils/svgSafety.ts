import { useEffect, useState } from 'react';

export const SVG_CACHE_STORAGE_KEY = 'cine_log_v2_svg_cache_v1';
const SVG_CACHE_MAX_ENTRIES = 40;
const SVG_MAX_BYTES = 25000;

interface SvgCacheEntry {
  svg: string;
  accessedAt: number;
}

type SvgCacheStore = Record<string, SvgCacheEntry>;

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return unescape(encodeURIComponent(str)).length;
}

/**
 * Client-side defensive SVG sanitizer mirroring `gas/Code.gs`'s `sanitizeSvgMarkup_`.
 * Returns normalized `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">...</svg>`
 * or `null` if any dangerous construct or external URI is present.
 */
export function sanitizeClientSvgMarkup(rawSvg: string | null | undefined): string | null {
  if (typeof rawSvg !== 'string') {
    return null;
  }

  let trimmed = rawSvg.trim();
  if (!trimmed) {
    return null;
  }

  const fenceMatch = trimmed.match(/```(?:svg|xml)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    trimmed = fenceMatch[1].trim();
  }

  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(trimmed) || /<\?\s*xml-stylesheet\b/i.test(trimmed)) {
    return null;
  }

  const svgMatch = trimmed.match(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/i);
  if (!svgMatch || !svgMatch[0]) {
    return null;
  }

  const svg = svgMatch[0].trim();
  if (getUtf8ByteLength(svg) > SVG_MAX_BYTES) {
    return null;
  }

  const forbiddenTagRegex =
    /<\s*\/?\s*(?:script|foreignobject|iframe|object|embed|image|use|a|link|meta|base|form|input|textarea|button|audio|video|applet|handler)\b/i;
  if (forbiddenTagRegex.test(svg)) {
    return null;
  }

  if (/[\s/]on[a-z]+\s*=/i.test(svg)) {
    return null;
  }

  if (
    /(?:javascript|vbscript|data)\s*:/i.test(svg) ||
    /@import\b/i.test(svg) ||
    /expression\s*\(/i.test(svg)
  ) {
    return null;
  }

  const withoutAllowedXmlns = svg
    .replace(/\bxmlns\s*=\s*"http:\/\/www\.w3\.org\/2000\/svg"/gi, '')
    .replace(/\bxmlns\s*=\s*'http:\/\/www\.w3\.org\/2000\/svg'/gi, '');

  if (
    /https?:\/\//i.test(withoutAllowedXmlns) ||
    /(?:href|src|url)\s*(?:=|\()\s*["']?\s*\/\//i.test(withoutAllowedXmlns)
  ) {
    return null;
  }

  if (/\b(?:xlink:)?href\s*=\s*["']?\s*(?!#)/i.test(withoutAllowedXmlns)) {
    return null;
  }

  const openTagMatch = svg.match(/^<svg\b([^>]*)>([\s\S]*)<\/svg\s*>$/i);
  if (!openTagMatch) {
    return null;
  }

  const rawAttrs = openTagMatch[1] ?? '';
  const innerContent = (openTagMatch[2] ?? '').trim();
  if (!innerContent || !/<[a-z]/i.test(innerContent)) {
    return null;
  }

  const cleanedAttrs = rawAttrs
    .replace(/\s+\bxmlns\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+\bviewBox\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/^\bxmlns\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/^\bviewBox\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim();

  const normalized = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"${
    cleanedAttrs ? ` ${cleanedAttrs}` : ''
  }>${innerContent}</svg>`;

  if (getUtf8ByteLength(normalized) > SVG_MAX_BYTES) {
    return null;
  }

  return normalized;
}

function readRawCacheStore(): SvgCacheStore {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(SVG_CACHE_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return {};
    }
    const clean: SvgCacheStore = {};
    for (const [fileId, entry] of Object.entries(parsed)) {
      if (!fileId || !entry || typeof entry !== 'object') {
        continue;
      }
      const rec = entry as { svg?: unknown; accessedAt?: unknown };
      const safeSvg = typeof rec.svg === 'string' ? sanitizeClientSvgMarkup(rec.svg) : null;
      if (!safeSvg) {
        continue;
      }
      clean[fileId] = {
        svg: safeSvg,
        accessedAt: typeof rec.accessedAt === 'number' ? rec.accessedAt : 0
      };
    }
    return clean;
  } catch {
    return {};
  }
}

function writeRawCacheStore(store: SvgCacheStore): void {
  if (typeof window === 'undefined') {
    return;
  }

  // Enforce LRU cap (40 posters max)
  const entries = Object.entries(store).sort(
    (a, b) => b[1].accessedAt - a[1].accessedAt
  );
  let capped = entries.slice(0, SVG_CACHE_MAX_ENTRIES);

  while (capped.length >= 0) {
    const payload: SvgCacheStore = {};
    for (const [k, v] of capped) {
      payload[k] = v;
    }
    try {
      window.localStorage.setItem(SVG_CACHE_STORAGE_KEY, JSON.stringify(payload));
      return;
    } catch {
      // Storage quota exceeded: evict oldest entry and retry
      if (capped.length === 0) {
        return;
      }
      capped = capped.slice(0, capped.length - 1);
    }
  }
}

/**
 * Loads all sanitized cached SVG posters from localStorage into a flat `fileId -> svg` map.
 */
export function loadSvgPosterCacheMap(): Record<string, string> {
  const store = readRawCacheStore();
  const map: Record<string, string> = {};
  for (const [fileId, entry] of Object.entries(store)) {
    map[fileId] = entry.svg;
  }
  return map;
}

/**
 * Reads a cached SVG poster by `file_id` and updates its LRU access timestamp.
 */
export function getCachedSvgPoster(fileId: string): string | null {
  const id = fileId.trim();
  if (!id) {
    return null;
  }
  const store = readRawCacheStore();
  const entry = store[id];
  if (!entry) {
    return null;
  }
  entry.accessedAt = Date.now();
  writeRawCacheStore(store);
  return entry.svg;
}

/**
 * Validates and saves an SVG poster into the LRU localStorage cache (max 40 entries).
 */
export function setCachedSvgPoster(fileId: string, rawSvg: string): string | null {
  const id = fileId.trim();
  if (!id) {
    return null;
  }
  const safeSvg = sanitizeClientSvgMarkup(rawSvg);
  if (!safeSvg) {
    return null;
  }
  const store = readRawCacheStore();
  store[id] = {
    svg: safeSvg,
    accessedAt: Date.now()
  };
  writeRawCacheStore(store);
  return safeSvg;
}

/**
 * Removes a single SVG poster from localStorage cache.
 */
export function removeCachedSvgPoster(fileId: string): void {
  const id = fileId.trim();
  if (!id) {
    return;
  }
  const store = readRawCacheStore();
  if (id in store) {
    delete store[id];
    writeRawCacheStore(store);
  }
}

/**
 * Safely converts sanitized SVG markup into an `image/svg+xml` Blob URL for rendering inside
 * a standard `<img>` tag (never using `dangerouslySetInnerHTML`), revoking it cleanly on unmount.
 */
export function useSafeSvgBlobUrl(svgMarkup: string | null | undefined): string | null {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    const safeSvg = sanitizeClientSvgMarkup(svgMarkup);
    if (!safeSvg || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setBlobUrl(null);
      return;
    }

    const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    setBlobUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [svgMarkup]);

  return blobUrl;
}

/**
 * Triggers a safe client-side `.svg` file download using a temporary Blob URL.
 */
export function downloadSvgPoster(svgMarkup: string, movieTitle: string): boolean {
  const safeSvg = sanitizeClientSvgMarkup(svgMarkup);
  if (!safeSvg || typeof document === 'undefined' || typeof URL === 'undefined') {
    return false;
  }

  const safeBaseName =
    movieTitle
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 48) || 'cine-log-poster';

  const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${safeBaseName}_poster.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1500);
  return true;
}
