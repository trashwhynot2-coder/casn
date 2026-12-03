import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, Check, ChevronLeft, FileText, RotateCcw, Shuffle, X } from 'lucide-react';
import {
  cpnsCategories, cpnsCountByCategory, cpnsQuestions, hasCpnsBank,
  shuffleCpns, tkpScoreMap, type CpnsQuestion,
} from '@/lib/cpnsBank';

type Phase = 'setup' | 'running' | 'done';

const SESSION_SIZES = [10, 20, 50];

export default function CpnsPracticePage() {
  const counts = useMemo(() => cpnsCountByCategory(), []);
  const [category, setCategory] = useState<string>('ALL');
  const [onlyScoreable, setOnlyScoreable] = useState(true);
  const [size, setSize] = useState(10);

  const [phase, setPhase] = useState<Phase>('setup');
  const [deck, setDeck] = useState<CpnsQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [correct, setCorrect] = useState(0);
  const [answered, setAnswered] = useState(0);

  const pool = useMemo(() => cpnsQuestions.filter((q) => {
    if (category !== 'ALL' && q.category !== category) return false;
    if (onlyScoreable && !q.answer) return false;
    return true;
  }), [category, onlyScoreable]);

  const start = () => {
    setDeck(shuffleCpns(pool).slice(0, size));
    setIndex(0); setPicked(null); setCorrect(0); setAnswered(0);
    setPhase('running');
  };

  const current = deck[index];

  const choose = (label: string) => {
    if (picked || !current) return;
    setPicked(label);
    if (current.answer) {
      setAnswered((n) => n + 1);
      if (label === current.answer) setCorrect((n) => n + 1);
    }
  };

  const next = () => {
    if (index + 1 >= deck.length) { setPhase('done'); return; }
    setIndex((n) => n + 1); setPicked(null);
  };

  if (!hasCpnsBank) {
    return (
      <div className="p-6 sm:p-10">
        <h1 className="text-xl font-bold">CPNS practice</h1>
        <p className="mt-3 max-w-xl text-sm text-muted-foreground">
          No question bank found. Expected <code>attached_assets/data/questions.csv</code>.
          Generate it with:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-border bg-card p-4 text-xs">
{`pip install pymupdf
python3 scripts/extract-cpns-pdf.py --out attached_assets/data`}
        </pre>
        <Link href="/" className="mt-5 inline-block text-sm font-bold underline">Back to base camp</Link>
      </div>
    );
  }

  if (phase === 'setup') {
    return (
      <div className="p-6 sm:p-10">
        <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground">
          <ChevronLeft size={15} /> BASE CAMP
        </Link>
        <h1 className="text-2xl font-bold">CPNS practice</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {cpnsQuestions.length.toLocaleString()} questions extracted from your PDFs ·{' '}
          {cpnsQuestions.filter((q) => q.answer).length.toLocaleString()} with an answer key.
        </p>

        <div className="mt-8 max-w-2xl space-y-7">
          <div>
            <p className="mono-label mb-3 text-muted-foreground">Category</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', ...cpnsCategories].map((c) => (
                <button key={c} type="button" onClick={() => setCategory(c)}
                  aria-pressed={category === c}
                  className={`rounded-lg border px-3 py-2 text-xs font-bold ${category === c ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.14)]' : 'border-border'}`}>
                  {c === 'ALL' ? `All (${cpnsQuestions.length})` : `${c} (${counts[c]?.total ?? 0})`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mono-label mb-3 text-muted-foreground">Questions per round</p>
            <div className="flex flex-wrap gap-2">
              {SESSION_SIZES.map((n) => (
                <button key={n} type="button" onClick={() => setSize(n)} aria-pressed={size === n}
                  className={`rounded-lg border px-3 py-2 text-xs font-bold ${size === n ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.14)]' : 'border-border'}`}>
                  {n}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card p-4">
            <input type="checkbox" checked={onlyScoreable} onChange={(e) => setOnlyScoreable(e.target.checked)} className="mt-0.5" />
            <span className="text-xs">
              <span className="block font-bold">Only questions with an answer key</span>
              <span className="mt-1 block text-muted-foreground">
                Most source PDFs have no key. Turning this off includes them as read-only practice
                (no scoring, answer shown as unknown).
              </span>
            </span>
          </label>

          <div className="flex items-center gap-3">
            <button type="button" onClick={start} disabled={pool.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-5 py-3 text-sm font-bold hover:bg-muted disabled:opacity-40">
              <Shuffle size={16} /> Start round
            </button>
            <span className="text-xs text-muted-foreground">{pool.length.toLocaleString()} available</span>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'done') {
    const pct = answered ? Math.round((correct / answered) * 100) : 0;
    return (
      <div className="p-6 sm:p-10">
        <h1 className="text-2xl font-bold">Round complete</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {answered > 0
            ? <>You scored <span className="font-bold text-foreground">{correct} / {answered}</span> ({pct}%) on questions with a known key.</>
            : 'This round had no answer keys, so it was practice only.'}
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" onClick={start}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-5 py-3 text-sm font-bold hover:bg-muted">
            <RotateCcw size={16} /> New round
          </button>
          <button type="button" onClick={() => setPhase('setup')}
            className="rounded-xl border border-border px-5 py-3 text-sm font-bold hover:bg-muted">
            Change settings
          </button>
        </div>
      </div>
    );
  }

  if (!current) return null;
  const weights = tkpScoreMap(current.tkpScores);
  const hasKey = current.answer !== '';

  return (
    <div className="p-6 sm:p-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="mono-label text-muted-foreground">
          {current.category} · question {index + 1} of {deck.length}
          {answered > 0 && ` · score ${correct}/${answered}`}
        </p>
        <button type="button" onClick={() => setPhase('setup')}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted">
          <X size={15} /> Exit
        </button>
      </div>

      <div className="max-w-3xl">
        <p className="whitespace-pre-wrap text-base leading-relaxed">{current.question}</p>

        <div className="mt-6 space-y-2">
          {current.choices.map((choice) => {
            const isPicked = picked === choice.label;
            const isAnswer = hasKey && choice.label === current.answer;
            const reveal = picked !== null;
            let tone = 'border-border';
            if (reveal && isAnswer) tone = 'border-emerald-500 bg-emerald-500/10';
            else if (reveal && isPicked) tone = 'border-red-500 bg-red-500/10';
            return (
              <button key={choice.label} type="button" onClick={() => choose(choice.label)}
                disabled={reveal}
                className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left text-sm transition-colors ${tone} ${reveal ? '' : 'hover:bg-muted'}`}>
                <span className="mt-0.5 font-bold">{choice.label}.</span>
                <span className="flex-1">{choice.text}</span>
                {reveal && isAnswer && <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />}
                {reveal && isPicked && !isAnswer && <X size={16} className="mt-0.5 shrink-0 text-red-600" />}
                {weights[choice.label] !== undefined && reveal && (
                  <span className="mono-label shrink-0 text-muted-foreground">{weights[choice.label]} pts</span>
                )}
              </button>
            );
          })}
        </div>

        {picked && (
          <div className="mt-5 space-y-3">
            <p className="text-sm font-bold">
              {hasKey
                ? (picked === current.answer ? 'Correct' : `Answer: ${current.answer}`)
                : 'No answer key in the source PDF'}
            </p>
            {current.answerRank && (
              <p className="text-xs text-muted-foreground">
                Source ranking (best → worst): <span className="font-bold">{current.answerRank}</span>
              </p>
            )}
            {current.explanation && (
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="mono-label mb-2 text-muted-foreground">Pembahasan</p>
                <p className="whitespace-pre-wrap text-sm">{current.explanation}</p>
              </div>
            )}
            <button type="button" onClick={next}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-5 py-3 text-sm font-bold hover:bg-muted">
              {index + 1 >= deck.length ? 'Finish' : 'Next question'} <ArrowRight size={16} />
            </button>
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <FileText size={13} />
          <span>{current.sourceFile}{current.page && ` · p.${current.page}`}</span>
          {current.reviewReason && (
            <span className="rounded-full border border-border px-2 py-0.5">{current.reviewReason.replace(/;/g, ', ')}</span>
          )}
        </div>
      </div>
    </div>
  );
}
