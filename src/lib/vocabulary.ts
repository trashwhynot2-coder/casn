// The vocab-n*.csv lists are optional. They are not committed to this repo, and a
// static `import ... ?raw` for a missing file breaks the whole Vite build. A glob
// resolves to {} when the files are absent, so the app still builds and runs — the
// JLPT decks are simply empty until the CSVs are dropped into attached_assets/data/.
const vocabCsvModules = import.meta.glob('/attached_assets/data/vocab-n*.csv', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

function vocabCsv(tier: string): string {
  const entry = Object.entries(vocabCsvModules).find(([path]) => path.endsWith(`/vocab-${tier}.csv`));
  return entry?.[1] ?? '';
}

import combo1 from '@assets/feedback/round-combo-1.mp3';
import combo2 from '@assets/feedback/round-combo-2.mp3';
import combo3 from '@assets/feedback/round-combo-3.mp3';
import combo4 from '@assets/feedback/round-combo-4.mp3';
import combo5 from '@assets/feedback/round-combo-5.mp3';
import answerSound from '@assets/feedback/answer-confirm.wav';
import wrongSound from '@assets/feedback/answer-wrong.mp3';
import highResultSound from '@assets/feedback/result-high.mp3';
import lowResultSound from '@assets/feedback/result-low.mp3';
import perfectResultSound from '@assets/feedback/result-perfect.mp3';

import { parseCsv, type Level, type Word } from '../../shared/vocabulary';
export type { Level, WordLevel, Word, PartOfSpeechKey, PartOfSpeechFilter } from '../../shared/vocabulary';
export {
  WORD_LEVELS,
  PART_OF_SPEECH_OPTIONS,
  filterByPartOfSpeech,
  parsePartOfSpeechFilter,
  partOfSpeechCategory,
} from '../../shared/vocabulary';

const sources: Array<[string, string, Level]> = [
  [vocabCsv('n1'), 'n1', 'N1'], [vocabCsv('n2'), 'n2', 'N2'], [vocabCsv('n3'), 'n3', 'N3'],
  [vocabCsv('n4'), 'n4', 'N4'], [vocabCsv('n5'), 'n5', 'N5'],
];

/** True when no JLPT word list is present, so the UI can explain the empty decks. */
export const hasVocabularySource = vocabularySourcePresent();
function vocabularySourcePresent(): boolean {
  return Object.keys(vocabCsvModules).length > 0;
}

const seen = new Set<string>();
export const vocabulary: Word<Level>[] = sources.flatMap(([csv, source, level]) => parseCsv(csv, source, level)).filter((word) => {
  const key = `${word.expression}|${word.reading}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});


  export const feedbackAudio = {
    kills: [combo1, combo2, combo3, combo4, combo5],
    combo: [combo1, combo2, combo3, combo4, combo5],
    // Neutral JLPT answer confirmation; unlike the quiz feedback sounds, this never reveals correctness.
    answer: answerSound,
    wrong: wrongSound,
    high: highResultSound,
    low: lowResultSound,
    perfect: perfectResultSound,
  };

/**
 * Score band for a completed round — the single source of truth for the
 * 100% / >= 80% / below thresholds used by sounds, slots, and popups.
 */
export type ResultBand = 'perfect' | 'high' | 'low';

export function resultBandForScore(score: number, total: number): ResultBand {
  if (total > 0 && score >= total) return 'perfect';
  if (total > 0 && score / total >= 0.8) return 'high';
  return 'low';
}

/**
 * Pick the finish sound for a completed round.
 * 100% (score === total) gets the perfect fanfare, >= 80% gets the
 * high sound, anything below gets the low sound.
 */
export function resultSoundForScore(score: number, total: number) {
  const band = resultBandForScore(score, total);
  return band === 'perfect' ? feedbackAudio.perfect : band === 'high' ? feedbackAudio.high : feedbackAudio.low;
}

export function playFeedback(src: string, onAudio?: (audio: HTMLAudioElement) => void) {
  try {
    const audio = new Audio(src);
    audio.volume = 0.7;
    onAudio?.(audio);
    void audio.play().catch(() => undefined);
  } catch { /* Audio is unavailable in some embedded browsers. */ }
}

export function shuffle<T>(items: T[]) {
  return [...items].sort(() => Math.random() - 0.5);
}