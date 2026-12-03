/**
 * Example sentences for SSW decks.
 *
 * Data comes from static files built from the SSW PDFs (scripts/build-example-sentences.py):
 *   /examples/<sector>.json   - served by Cloudflare's static-asset layer.
 * This feature NEVER calls the API/D1; it only fetches the static sector files.
 *
 * Matching is deliberately strict (a missing example is better than a wrong one):
 *  - match an exact surface word, or a tokenizer-confirmed dictionary lemma for an inflected form;
 *  - the match must start and end on word boundaries found at build time, so "気温" is not
 *    found inside "空気温度" (空気 + 温度);
 *  - words too short/ambiguous to match safely are skipped.
 */

export type ExampleLemmaSpan = [start: number, end: number, lemma: string];
export type ExampleOrigin = 'sentence' | 'question' | 'quiz-choice' | 'verified-choice';

export type ExampleFile = {
  version: 1 | 2 | 3;
  sector: string;
  sources: string[];
  /** [furigana markup, source index, page, boundary mask, optional lemma spans, optional origin] */
  sentences: [string, number, number, string, ExampleLemmaSpan[]?, ExampleOrigin?][];
};

export type ExampleSet = {
  sector: string;
  items: { markup: string; plain: string; mask: string; source: string; page: number; lemmas?: ExampleLemmaSpan[]; origin?: ExampleOrigin }[];
};

export type ExampleMatch = {
  markup: string;
  /** Character range of the matched word inside the sentence WITHOUT furigana. */
  start: number;
  end: number;
  source: string;
  page: number;
  sector: string;
  origin: ExampleOrigin;
};

/** Deck name -> sector files. Only decks named "SSW…" qualify; unknown sectors get nothing. */
const SECTORS: { key: string; pattern: RegExp }[] = [
  { key: 'manufacture', pattern: /manufactur/i },
  { key: 'agriculture', pattern: /agricultur|farming/i },
];

export function sectorsForDeck(deckName: string | null | undefined): string[] {
  const name = (deckName ?? '').normalize('NFKC').trim();
  if (!/^ssw(?![a-z])/i.test(name)) return [];
  return SECTORS.filter(sector => sector.pattern.test(name)).map(sector => sector.key);
}

/** All sectors with bundled PDF example data; used by the Cabinet word cards. */
export function allExampleSectors(): string[] {
  return SECTORS.map(sector => sector.key);
}

const KANA_RANGE = '\\u3040-\\u30ff';
const FURIGANA = /\(([ぁ-ゖァ-ヺーｰ]{1,40})\)/g;
const WORD_CHARS = new RegExp(`^[\\u3005\\u3006\\u30f6\\u4e00-\\u9fff${KANA_RANGE}A-Za-z0-9]+$`);

export const stripFurigana = (markup: string) => markup.replace(FURIGANA, '');

/** Normalized vocabulary expression, or null when it cannot be matched safely. */
export function eligibleExpression(expression: string | null | undefined): string | null {
  const text = (expression ?? '').normalize('NFKC').trim();
  if (text.length < 2 || !WORD_CHARS.test(text)) return null;
  if (/^[0-9A-Za-z]+$/.test(text)) return null;                    // numbers / latin codes are too ambiguous
  if (/^[\u3040-\u309f]+$/.test(text) && text.length < 3) return null; // very short hiragana words
  return text;
}

export function isBoundary(mask: string, position: number): boolean {
  const digit = parseInt(mask[position >> 2] ?? '0', 16);
  return ((digit >> (3 - (position & 3))) & 1) === 1;
}

function toSet(file: unknown): ExampleSet | null {
  const data = file as Partial<ExampleFile> | null;
  if (!data || (data.version !== 1 && data.version !== 2 && data.version !== 3) || typeof data.sector !== 'string' || !Array.isArray(data.sources) || !Array.isArray(data.sentences)) return null;
  const items: ExampleSet['items'] = [];
  for (const row of data.sentences) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[3] !== 'string') continue;
    const lemmas = Array.isArray(row[4]) ? row[4].filter((span): span is ExampleLemmaSpan =>
      Array.isArray(span) && Number.isInteger(span[0]) && Number.isInteger(span[1]) && typeof span[2] === 'string',
    ) : [];
    const origin: ExampleOrigin = row[5] === 'quiz-choice' || row[5] === 'verified-choice' || row[5] === 'question' || row[5] === 'sentence' ? row[5] : 'sentence';
    items.push({ markup: row[0], plain: stripFurigana(row[0]), mask: row[3], source: String(data.sources[row[1]] ?? ''), page: Number(row[2]) || 0, lemmas, origin });
  }
  return { sector: data.sector, items };
}

const cache = new Map<string, Promise<ExampleSet | null>>();

/** One static GET per sector per page load. A failure just means "no examples"; it never retries in a loop. */
export function loadExampleSet(sector: string, fetcher: typeof fetch = (...args) => fetch(...args)): Promise<ExampleSet | null> {
  let pending = cache.get(sector);
  if (!pending) {
    pending = (async () => {
      try {
        const response = await fetcher(`/examples/${sector}.json`, { credentials: 'omit' });
        if (!response.ok || !/json/i.test(response.headers.get('content-type') ?? 'json')) return null; // SPA fallback returns HTML
        return toSet(await response.json());
      } catch {
        return null;
      }
    })();
    cache.set(sector, pending);
  }
  return pending;
}

export function resetExampleCache() { cache.clear(); }

/** Exact surface-word or tokenizer-verified lemma matches, on word boundaries. Natural-length sentences first. */
export function findExamples(sets: readonly ExampleSet[], expression: string | null | undefined, limit = 5): ExampleMatch[] {
  const needle = eligibleExpression(expression);
  if (!needle) return [];
  const found: ExampleMatch[] = [];
  for (const set of sets) {
    for (const item of set.items) {
      let range: [number, number] | null = null;
      let from = item.plain.indexOf(needle);
      while (from !== -1) {
        const end = from + needle.length;
        if (isBoundary(item.mask, from) && isBoundary(item.mask, end)) {
          range = [from, end];
          break;
        }
        from = item.plain.indexOf(needle, from + 1);
      }
      if (!range) {
        const lemmaHit = item.lemmas?.find(([start, end, lemma]) =>
          lemma.normalize('NFKC') === needle && isBoundary(item.mask, start) && isBoundary(item.mask, end),
        );
        if (lemmaHit) range = [lemmaHit[0], lemmaHit[1]];
      }
      if (range) found.push({ markup: item.markup, start: range[0], end: range[1], source: item.source, page: item.page, sector: set.sector, origin: item.origin ?? 'sentence' });
    }
  }
  const distance = (match: ExampleMatch) => Math.abs(stripFurigana(match.markup).length - 30);
  const originPriority: Record<ExampleOrigin, number> = {
    'verified-choice': 0,
    sentence: 1,
    question: 2,
    'quiz-choice': 3,
  };
  // Keep reviewed and prose examples ahead of possible distractors; an unverified
  // option still appears when it is the only source for a vocabulary word.
  return found.sort((a, b) => originPriority[a.origin] - originPriority[b.origin] || distance(a) - distance(b)).slice(0, limit);
}

/** Pieces for rendering: ruby runs keep their reading; `hit` marks the matched word. */
export type SentencePiece = { text: string; ruby?: string; hit: boolean };

export function sentencePieces(markup: string, start: number, end: number): SentencePiece[] {
  const parts: { text: string; ruby?: string }[] = [];
  const re = /([\u3005\u3006\u30f6\u4e00-\u9fff]+)\(([ぁ-ゖァ-ヺーｰ]{1,40})\)/g;
  let last = 0;
  for (let m = re.exec(markup); m; m = re.exec(markup)) {
    if (m.index > last) parts.push({ text: markup.slice(last, m.index) });
    parts.push({ text: m[1], ruby: m[2] });
    last = m.index + m[0].length;
  }
  if (last < markup.length) parts.push({ text: markup.slice(last) });

  const pieces: SentencePiece[] = [];
  let offset = 0;
  for (const part of parts) {
    const from = offset, to = offset + part.text.length;
    offset = to;
    if (part.ruby) { pieces.push({ ...part, hit: from < end && to > start }); continue; }   // a reading cannot be split
    const cuts = [from, Math.min(Math.max(start, from), to), Math.min(Math.max(end, from), to), to];
    for (let i = 0; i < 3; i++) {
      if (cuts[i + 1] > cuts[i]) pieces.push({ text: part.text.slice(cuts[i] - from, cuts[i + 1] - from), hit: i === 1 });
    }
  }
  return pieces;
}
