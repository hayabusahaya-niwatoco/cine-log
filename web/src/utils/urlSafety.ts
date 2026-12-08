import { isUnknownWatchedDate } from '../types/models';

/**
 * Validates external URLs strictly to `http:` or `https:` schemes
 * to block `javascript:`, `data:`, or malformed protocol payloads.
 */
export function sanitizeExternalUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl) {
    return '';
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Validates external image URLs strictly to `http:` or `https:` schemes.
 */
export function sanitizePosterUrl(rawUrl: string | undefined | null): string {
  return sanitizeExternalUrl(rawUrl);
}

/**
 * Extracts a 4-digit year from `watched_date` while strictly excluding
 * empty strings and unknown watched dates (year `<= 1900`, e.g. `1900-01-01`, `1899-12-31`).
 */
export function extractWatchedYear(watchedDate: string): string | null {
  if (isUnknownWatchedDate(watchedDate)) {
    return null;
  }
  const match = watchedDate.trim().match(/^(\d{4})/);
  return match ? match[1] : null;
}

/**
 * Extracts a 1-based month number (1–12) from `watched_date` while excluding unknown dates.
 */
export function extractWatchedMonth(watchedDate: string): number | null {
  if (isUnknownWatchedDate(watchedDate)) {
    return null;
  }
  const match = watchedDate.trim().match(/^\d{4}[-/.](\d{1,2})/);
  if (!match) {
    return null;
  }
  const m = Number.parseInt(match[1], 10);
  return m >= 1 && m <= 12 ? m : null;
}

/**
 * Normalizes a movie title for case/punctuation-insensitive deduplication.
 */
export function normalizeTitleKey(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  if (!trimmed) {
    return '';
  }
  const lower = trimmed.normalize('NFKC').toLowerCase();
  const stripped = lower.replace(
    /[\s\u3000・:：/／\-－—–!?！？「」『』()（）[\]【】.,、。'"’“”]+/g,
    ''
  );
  return stripped || lower;
}

/**
 * Extracts a concise release year or preserves free-form text (e.g. `公開未定`).
 */
export function formatReleaseYear(releaseDate: string): string {
  const trimmed = releaseDate.trim();
  if (!trimmed) {
    return '';
  }
  const match = trimmed.match(/^(\d{4})/);
  return match ? match[1] : trimmed;
}

/**
 * Formats `watched_date` for editorial typography (`YYYY.MM.DD` or `日付不明`).
 */
export function formatWatchedDateLabel(watchedDate: string): string {
  if (isUnknownWatchedDate(watchedDate)) {
    return '日付不明';
  }
  const trimmed = watchedDate.trim();
  const match = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    return `${match[1]}.${match[2].padStart(2, '0')}.${match[3].padStart(2, '0')}`;
  }
  return trimmed;
}

/**
 * Formats `YYYY-MM-DD` cleanly as `YYYY.MM.DD` when present.
 */
export function formatDotDate(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (!trimmed) {
    return '';
  }
  const match = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) {
    return `${match[1]}.${match[2].padStart(2, '0')}.${match[3].padStart(2, '0')}`;
  }
  return trimmed;
}

/**
 * Returns today's date in `Asia/Tokyo` formatted as `YYYY-MM-DD`.
 */
export function getTodayJstYmd(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '';
    const m = parts.find((p) => p.type === 'month')?.value ?? '';
    const d = parts.find((p) => p.type === 'day')?.value ?? '';
    if (y && m && d) {
      return `${y}-${m}-${d}`;
    }
  } catch {
    // Fallback below
  }
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

/**
 * Returns current 4-digit year in `Asia/Tokyo`.
 */
export function getCurrentJstYear(): string {
  return getTodayJstYmd().slice(0, 4);
}

/**
 * Splits comma / ideographic-comma separated tag strings into clean unique tokens.
 */
export function splitTagTokens(raw: string): string[] {
  if (!raw) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,、]/)) {
    const token = part.trim();
    if (token && !seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

/**
 * Formats an ISO timestamp into a concise JST label (e.g. `12.05 21:30`).
 */
export function formatCheckedAtLabel(isoStr: string | undefined | null): string {
  if (!isoStr) {
    return '';
  }
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) {
    return '';
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date(ms));
    const mo = parts.find((p) => p.type === 'month')?.value ?? '';
    const d = parts.find((p) => p.type === 'day')?.value ?? '';
    const h = parts.find((p) => p.type === 'hour')?.value ?? '';
    const mi = parts.find((p) => p.type === 'minute')?.value ?? '';
    if (mo && d && h && mi) {
      return `${mo}.${d} ${h}:${mi}`;
    }
  } catch {
    // Fallback below
  }
  return isoStr.slice(5, 16).replace('T', ' ');
}
