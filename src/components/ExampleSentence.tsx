import { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { allExampleSectors, loadExampleSet, sectorsForDeck, sentencePieces, type ExampleMatch, type ExampleSet } from '@/lib/exampleSentences';

function useExampleSetsForKey(key: string): ExampleSet[] {
  const [sets, setSets] = useState<ExampleSet[]>([]);
  useEffect(() => {
    if (!key) { setSets([]); return; }
    let live = true;
    void Promise.all(key.split(',').map(sector => loadExampleSet(sector)))
      .then(loaded => { if (live) setSets(loaded.filter((set): set is ExampleSet => !!set)); });
    return () => { live = false; };
  }, [key]);
  return sets;
}

/** Loads only the static PDF set(s) relevant to an SSW deck. */
export function useExampleSets(deckName: string | null | undefined): ExampleSet[] {
  return useExampleSetsForKey(sectorsForDeck(deckName).join(','));
}

/** Cabinet cards can come from any drawer, so search every bundled PDF sector. */
export function useAllExampleSets(): ExampleSet[] {
  return useExampleSetsForKey(allExampleSectors().join(','));
}

function Sentence({ match, furigana, testId }: { match: ExampleMatch; furigana: boolean; testId: string }) {
  return <p className="example-sentence-text text-lg md:text-xl" data-testid={testId}>
    {sentencePieces(match.markup, match.start, match.end).map((piece, i) => {
      const body = piece.ruby && furigana
        ? <ruby>{piece.text}<rp>(</rp><rt>{piece.ruby}</rt><rp>)</rp></ruby>
        : piece.text;
      return piece.hit ? <mark key={i} className="example-hit">{body}</mark> : <span key={i}>{body}</span>;
    })}
  </p>;
}

/** Only rendered when the current word has a safe match; collapsed until its button is clicked. */
export function ExampleSentenceBox({ examples, testIdPrefix = 'example-sentence' }: {
  examples: ExampleMatch[];
  testIdPrefix?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(0);
  const [furigana, setFurigana] = useState(true);
  if (!examples.length) return null;
  const testId = (suffix: string) => `${testIdPrefix}-${suffix}`;
  const match = examples[position % examples.length];
  const hasRuby = /\([ぁ-ゖァ-ヺーｰ]+\)/.test(match.markup);
  return <div className="example-sentence mx-auto mb-6 max-w-2xl text-center" data-testid={testId('box')}>
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} data-testid={testId('toggle')}
      className="mono-label inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-[11px] font-bold text-muted-foreground hover:bg-muted">
      <BookOpen size={13} /> 例文 Example sentence{examples.length > 1 ? ` (${examples.length})` : ''}
    </button>
    {open && <div className="mt-3 rounded-2xl bg-muted/60 px-5 py-4" data-testid={testId('content')}>
      {match.origin === 'quiz-choice' && <p role="note" className="mb-2 text-xs text-muted-foreground" data-testid={testId('caution')}>
        正誤未確認の選択肢（語彙例のみ） · Unverified quiz option — may be a distractor; language context only.
      </p>}
      <Sentence match={match} furigana={furigana} testId={testId('text')} />
      <p className="mt-1 text-xs text-muted-foreground" data-testid={testId('source')}>{match.source}{match.page ? ` · p.${match.page}` : ''}</p>
      <div className="mt-2 flex items-center justify-center gap-2">
        {examples.length > 1 && <>
          <button type="button" aria-label="Previous example" onClick={() => setPosition(value => (value + examples.length - 1) % examples.length)} className="rounded-full border border-border p-1 text-muted-foreground hover:bg-card"><ChevronLeft size={14} /></button>
          <span className="mono-label text-[10px] text-muted-foreground" data-testid={testId('position')}>{(position % examples.length) + 1} / {examples.length}</span>
          <button type="button" aria-label="Next example" onClick={() => setPosition(value => (value + 1) % examples.length)} data-testid={testId('next')} className="rounded-full border border-border p-1 text-muted-foreground hover:bg-card"><ChevronRight size={14} /></button>
        </>}
        {hasRuby && <button type="button" onClick={() => setFurigana(value => !value)} aria-pressed={furigana} className="mono-label inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[10px] font-bold text-muted-foreground hover:bg-card">
          {furigana ? <Eye size={12} /> : <EyeOff size={12} />} ふりがな
        </button>}
      </div>
    </div>}
  </div>;
}
