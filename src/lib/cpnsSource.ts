/**
 * Deep links into the source PDFs.
 *
 * `source_file` in questions.csv is relative to attached_assets/data/ (the extractor
 * writes `os.path.relpath(path, data)`), and `page` is already 1-based
 * (`out.append((s, i + 1))`), so it maps straight onto the PDF viewer's `#page=N`
 * fragment with no offset.
 *
 * Two encoding details that are easy to get wrong:
 *
 *  1. Folder names contain spaces and braces — "TWK {Tes Wawasan Kebangsaan}" — so
 *     each segment must be percent-encoded.
 *  2. A literal `+` in a filename ("TWK+PEMBAHASAN.pdf") must stay literal. In a URL
 *     *path* segment `+` already means plus; encoding it to %2B makes Vite's static
 *     middleware miss the file and return the SPA fallback instead of the PDF.
 *     So only characters outside the RFC 3986 path-segment set are escaped.
 *
 * `#page=N` is honoured by the built-in PDF viewers in Chrome, Edge and Firefox.
 * Some viewers (and "download instead of preview" settings) ignore the fragment and
 * open page 1 — the file still opens, just not at the page.
 */

/** Dev-server path to the bank directory. Vite serves it from the project root. */
export const CPNS_DATA_BASE = '/attached_assets/data/';

/** Characters that are legal unescaped in a URL path segment (RFC 3986 pchar). */
const PATH_SEGMENT_SAFE = /[A-Za-z0-9\-._~!$&'()*+,;=:@]/;

function encodeSegment(segment: string): string {
  return Array.from(segment)
    .map((char) => (PATH_SEGMENT_SAFE.test(char) ? char : encodeURIComponent(char)))
    .join('');
}

/**
 * Normalise a `source_file` value into an encoded, root-relative path, or null when
 * it is not a usable PDF reference. Accepts Windows backslashes so a bank
 * regenerated on Windows still links correctly.
 */
export function cpnsPdfPath(sourceFile: string): string | null {
  const clean = String(sourceFile ?? '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!clean || !/\.pdf$/i.test(clean)) return null;
  const segments = clean.split('/');
  // Reject empty segments and parent traversal — never build a path that escapes
  // the bank directory.
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  return segments.map(encodeSegment).join('/');
}

/** First page number in a `page` cell, or 0 when absent/unusable. */
export function cpnsPageNumber(page: string | number): number {
  const value = typeof page === 'number' ? page : Number.parseInt(String(page ?? '').trim(), 10);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * Root-relative URL that opens the source PDF at the question's page, or null when
 * there is no usable reference. Callers should fall back to plain text on null.
 */
export function cpnsPdfUrl(sourceFile: string, page: string | number): string | null {
  const path = cpnsPdfPath(sourceFile);
  if (!path) return null;
  const number = cpnsPageNumber(page);
  return `${CPNS_DATA_BASE}${path}${number > 0 ? `#page=${number}` : ''}`;
}
