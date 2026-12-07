/**
 * CPNS exam mode — lives at /quiz?setup=exam.
 *
 * The timed-paper UI the practice quiz does not have: a sticky header with the
 * section badge, the running clock and Submit Exam, the shortcut bar, the
 * question card with mark-for-review, and the question grid with its legend —
 * then, once submitted, a full review of every question on the paper (your
 * pick, the key, TKP points and the explanation).
 *
 * Rules carried over from the quiz, on purpose:
 *  - options are the question's own printed A–E, in source order, never shuffled;
 *  - only questions the source could judge are drawn (see cpnsExam.ts), so the
 *    percentage is never computed over items with no key;
 *  - only IDs are persisted — cpnsExamSession.ts rebuilds items from the bank.
 *
 * Unlike the practice quiz, an exam pick can be changed until you submit, and
 * one countdown covers the whole paper (SKD pace: ≈1.2 min/question).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  RotateCcw,
} from 'lucide-react';
import { cpnsQuestions, hasCpnsBank } from '@/lib/cpnsBank';
import { bestWeightedKey, isJudgeable, type QuizItem } from '@/lib/quizItem';
import { SourceLink } from '@/components/quiz/SourceLink';
import { useQuizTimer } from '@/components/quiz/useQuizTimer';
import {
  EXAM_CATEGORIES,
  SKD_ORDER,
  buildExamDeck,
  deckComposition,
  examMinutesFor,
  examPoolSize,
  examScopeLabel,
} from '@/lib/cpnsExam';
import {
  clearExamSession,
  restoreExamSession,
  saveExamSession,
  type ExamSetup,
} from '@/lib/cpnsExamSession';

type Phase = 'setup' | 'run' | 'result';
type Answers = Record<string, string>;
type Marked = Record<string, boolean>;
type Filter = 'all' | 'wrong' | 'unanswered' | 'marked';

const ROUND_SIZES = [25, 50, 100];

function chip(active: boolean): string {
  return `rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
    active ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.14)]' : 'border-border hover:bg-muted'
  }`;
}

export default function CpnsExamPage() {
  // Read storage exactly once, before any state exists, so a reload lands the
  // user back on the same question with the same answers and the same clock.
  const [restored] = useState(() => (hasCpnsBank ? restoreExamSession(cpnsQuestions) : null));

  const [phase, setPhase] = useState<Phase>(restored?.phase ?? 'setup');
  const [setup, setSetup] = useState<ExamSetup>(restored?.setup ?? { category: 'ALL', size: 100 });
  const [deck, setDeck] = useState<QuizItem[]>(restored?.deck ?? []);
  const [index, setIndex] = useState(restored?.index ?? 0);
  const [answers, setAnswers] = useState<Answers>(restored?.answers ?? {});
  const [marked, setMarked] = useState<Marked>(restored?.marked ?? {});
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  const [resumeSeconds, setResumeSeconds] = useState<number | null>(restored?.secondsLeft ?? null);
  const [examMinutes, setExamMinutes] = useState(() =>
    restored?.secondsLeft ? Math.max(1, Math.ceil(restored.secondsLeft / 60)) : 120,
  );
  const [filter, setFilter] = useState<Filter>('all');

  const finishedRef = useRef(restored?.phase === 'result');

  // Setup preview: what the Start button would actually draw, and its clock.
  const previewDeck = useMemo(
    () => (hasCpnsBank ? buildExamDeck(cpnsQuestions, setup.category, setup.size) : []),
    [setup.category, setup.size],
  );
  const previewMinutes = examMinutesFor(previewDeck.length);
  const poolSizes = useMemo(() => {
    const sizes: Record<string, number> = {};
    for (const name of EXAM_CATEGORIES) sizes[name] = examPoolSize(cpnsQuestions, name);
    return sizes;
  }, []);

  const current = deck[index] ?? null;
  const maxOptions = useMemo(
    () => deck.reduce((max, item) => Math.max(max, item.options.length), 0),
    [deck],
  );

  // The paper's verdict: binary items are right/wrong over the whole deck
  // (unanswered counts against you), TKP weights earn points per pick.
  const report = useMemo(() => {
    let binaryTotal = 0;
    let right = 0;
    let earned = 0;
    let possible = 0;
    let weightedCount = 0;
    let answered = 0;
    const catMap = new Map<string, { right: number; total: number }>();

    for (const item of deck) {
      const picked = answers[item.id];
      if (picked) answered += 1;

      if (item.scoring === 'weighted') {
        weightedCount += 1;
        const best = bestWeightedKey(item);
        possible += item.options.find((option) => option.key === best)?.points ?? 0;
        if (picked) earned += item.options.find((option) => option.key === picked)?.points ?? 0;
        continue;
      }
      if (!isJudgeable(item)) continue;

      binaryTotal += 1;
      const slot = catMap.get(item.badge) ?? { right: 0, total: 0 };
      slot.total += 1;
      if (picked && picked === item.answerKey) {
        right += 1;
        slot.right += 1;
      }
      catMap.set(item.badge, slot);
    }

    const byCat: Array<{ cat: string; right: number; total: number }> = [];
    for (const [name] of SKD_ORDER) {
      const slot = catMap.get(name);
      if (slot) byCat.push({ cat: name, ...slot });
      catMap.delete(name);
    }
    for (const [cat, slot] of catMap) byCat.push({ cat, ...slot });

    return {
      binaryTotal,
      right,
      percent: binaryTotal > 0 ? Math.round((right / binaryTotal) * 100) : 0,
      weightedCount,
      earned,
      possible,
      answered,
      unanswered: deck.length - answered,
      byCat,
    };
  }, [deck, answers]);

  const filterCounts = useMemo(() => {
    let wrong = 0;
    let unanswered = 0;
    let markedCount = 0;
    for (const item of deck) {
      const picked = answers[item.id];
      if (!picked) unanswered += 1;
      else if (isJudgeable(item) && picked !== item.answerKey) wrong += 1;
      if (marked[item.id]) markedCount += 1;
    }
    return { all: deck.length, wrong, unanswered, marked: markedCount };
  }, [deck, answers, marked]);

  const reviewItems = useMemo(() => {
    const entries = deck.map((item, at) => ({ item, at }));
    if (filter === 'wrong') {
      return entries.filter(({ item }) => {
        const picked = answers[item.id];
        return Boolean(picked) && isJudgeable(item) && picked !== item.answerKey;
      });
    }
    if (filter === 'unanswered') return entries.filter(({ item }) => !answers[item.id]);
    if (filter === 'marked') return entries.filter(({ item }) => marked[item.id]);
    return entries;
  }, [deck, answers, marked, filter]);

  // One countdown for the whole paper; expiring submits it, like time being called.
  const timer = useQuizTimer({
    mode: phase === 'run' ? 'session' : 'off',
    seconds: examMinutes * 60,
    index: 0,
    paused: false,
    onExpire: finish,
    initialLeft: resumeSeconds,
  });

  const start = useCallback(() => {
    const built = buildExamDeck(cpnsQuestions, setup.category, setup.size);
    if (built.length === 0) return;
    clearExamSession();
    setDeck(built);
    setIndex(0);
    setAnswers({});
    setMarked({});
    setExamMinutes(examMinutesFor(built.length));
    setResumeSeconds(null);
    setShowRestored(false);
    setFilter('all');
    finishedRef.current = false;
    setPhase('run');
  }, [setup]);

  function finish() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setPhase('result');
  }

  const submit = useCallback(() => {
    if (window.confirm('Are you sure you want to finish and submit your exam now?')) finish();
  }, []);

  const discardRun = useCallback(() => {
    clearExamSession();
    finishedRef.current = false;
    setDeck([]);
    setIndex(0);
    setAnswers({});
    setMarked({});
    setResumeSeconds(null);
    setShowRestored(false);
    setFilter('all');
    setPhase('setup');
  }, []);

  const pick = useCallback((itemId: string, key: string) => {
    setAnswers((previous) => ({ ...previous, [itemId]: key }));
  }, []);

  const toggleMark = useCallback((itemId: string) => {
    setMarked((previous) => ({ ...previous, [itemId]: !previous[itemId] }));
  }, []);

  // Keyboard shortcuts, advertised in the bar: 1..n pick, M marks, ←/→ navigate.
  const keyState = useRef({ index, deck });
  keyState.current = { index, deck };
  useEffect(() => {
    if (phase !== 'run') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const state = keyState.current;
      const item = state.deck[state.index];
      if (!item) return;
      const position = Number(event.key);
      if (position >= 1 && position <= item.options.length) {
        setAnswers((previous) => ({ ...previous, [item.id]: item.options[position - 1].key }));
      } else if (event.key.toLowerCase() === 'm') {
        setMarked((previous) => ({ ...previous, [item.id]: !previous[item.id] }));
      } else if (event.key === 'ArrowRight') {
        setIndex((value) => Math.min(value + 1, state.deck.length - 1));
      } else if (event.key === 'ArrowLeft') {
        setIndex((value) => Math.max(value - 1, 0));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase]);

  // Persist every meaningful change, including the ticking clock, so a reload
  // at any moment restores the run. Only IDs are written — see cpnsExamSession.
  useEffect(() => {
    if (!hasCpnsBank || phase === 'setup') return;
    saveExamSession({
      version: 1,
      setup,
      phase: phase === 'result' ? 'result' : 'run',
      deckIds: deck.map((item) => item.id),
      index,
      answers,
      marked,
      secondsLeft: timer?.secondsLeft ?? null,
      savedAt: new Date().toISOString(),
    });
  }, [phase, setup, deck, index, answers, marked, timer?.secondsLeft]);

  const restoredNote = showRestored ? (
    <div
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-xs"
      data-testid="exam-restored-note"
    >
      <span className="text-muted-foreground">
        <strong className="text-foreground">Run restored after reload</strong> — your answers and remaining
        time were kept.
      </span>
      <span className="flex gap-2">
        <button
          type="button"
          onClick={() => setShowRestored(false)}
          className="rounded-lg border border-border bg-background px-3 py-1.5 font-bold hover:bg-muted"
        >
          Got it
        </button>
        <button
          type="button"
          onClick={discardRun}
          className="rounded-lg border border-border bg-background px-3 py-1.5 font-bold hover:bg-muted"
        >
          Discard run
        </button>
      </span>
    </div>
  ) : null;

  if (!hasCpnsBank) {
    return (
      <div className="mx-auto max-w-[900px] px-5 py-14 md:px-10">
        <h1 className="font-serif text-3xl">No question bank found</h1>
        <p className="mt-3 max-w-xl text-sm text-muted-foreground">
          Expected <code>attached_assets/data/questions.csv</code>. Regenerate it from the PDFs with:
        </p>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-border bg-card p-4 text-xs">
{`pip install pymupdf
python3 scripts/extract-cpns-pdf.py --merge attached_assets/data/questions.csv --out attached_assets/data`}
        </pre>
        <Link href="/" className="mt-6 inline-block text-sm font-bold underline">
          Back to base camp
        </Link>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: setup — pick the category and size, see the paper and its clock
  // ---------------------------------------------------------------------------
  if (phase === 'setup') {
    const composition = deckComposition(previewDeck);
    return (
      <div className="mx-auto max-w-[900px] px-5 py-8 pb-28 md:px-10 md:py-14 md:pb-12 animate-fadeIn">
        <Link
          href="/quiz"
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft size={15} /> PRACTICE QUIZ
        </Link>
        <p className="mono-label text-muted-foreground">Exam mode / CPNS</p>
        <h1 className="mt-2 font-serif text-4xl tracking-[-.04em]">Run the full paper.</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          One timed sitting with the exam layout — sticky clock, mark-for-review, question grid and Submit
          Exam — then a full review of every question with its key and explanation. Only questions the source
          could judge are drawn, so the score always means something.
        </p>

        <section
          className="animate-pop mt-8 space-y-7 rounded-[1.75rem] border border-border bg-card p-6 md:p-8"
          data-testid="exam-setup"
        >
          <div>
            <p className="mono-label mb-3 text-muted-foreground">Category</p>
            <div className="flex flex-wrap gap-2">
              {EXAM_CATEGORIES.map((name) => (
                <button
                  key={name}
                  type="button"
                  data-testid={`exam-cat-${name}`}
                  onClick={() => setSetup((previous) => ({ ...previous, category: name }))}
                  aria-pressed={setup.category === name}
                  className={chip(setup.category === name)}
                >
                  {name === 'ALL'
                    ? `All (${(poolSizes[name] ?? 0).toLocaleString()})`
                    : `${name} (${(poolSizes[name] ?? 0).toLocaleString()})`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mono-label mb-3 text-muted-foreground">Questions on the paper</p>
            <div className="flex flex-wrap gap-2">
              {ROUND_SIZES.map((value) => (
                <button
                  key={value}
                  type="button"
                  data-testid={`exam-size-${value}`}
                  onClick={() => setSetup((previous) => ({ ...previous, size: value }))}
                  aria-pressed={setup.size === value}
                  className={chip(setup.size === value)}
                >
                  {value}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {(poolSizes[setup.category] ?? 0).toLocaleString()} keyed questions in this category — the paper
              clamps to what exists.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-background p-4">
              <p className="text-[11px] font-mono uppercase text-muted-foreground">This paper</p>
              <p className="mt-1 text-sm font-bold" data-testid="exam-preview-count">
                {previewDeck.length} questions
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {setup.category === 'ALL'
                  ? Object.entries(composition)
                      .map(([name, count]) => `${name} ${count}`)
                      .join(' · ') || '—'
                  : `bank order · category ${setup.category}`}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-background p-4">
              <p className="text-[11px] font-mono uppercase text-muted-foreground">Clock</p>
              <p className="mt-1 text-sm font-bold" data-testid="exam-preview-time">
                {previewMinutes} minutes
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                ≈ 1.2 min/question — SKD pace: 100 questions / 120 minutes
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="button-start-exam"
            onClick={start}
            disabled={previewDeck.length === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[hsl(var(--primary))] px-5 py-3.5 text-sm font-bold text-[hsl(var(--primary-foreground))] transition-transform hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-40"
          >
            Start exam <ArrowRight size={16} />
          </button>
        </section>

        <section className="mt-6 rounded-2xl border border-border bg-muted/30 p-5 text-xs leading-6 text-muted-foreground">
          <p className="font-bold text-foreground">About this paper</p>
          <p className="mt-2">
            Questions are the practice items extracted from your own PDFs — original material in the SKD
            format, not official CASN/CNB papers. A full run follows the SKD shape: TWK → TIU → TKP at
            30 / 35 / 35 of a 100-question paper. Where a source printed no key, the question is left out
            entirely. TKP items with weights score points per option; keyed items are right or wrong.
          </p>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: exam in progress — the sticky header, shortcut bar, card and grid
  // ---------------------------------------------------------------------------
  if (phase === 'run') {
    if (!current) return null;
    const isMarked = Boolean(marked[current.id]);
    const picked = answers[current.id];
    const answeredCount = deck.filter((item) => answers[item.id]).length;
    const isLowTime = timer !== null && timer.secondsLeft < 300;

    return (
      <div className="mx-auto max-w-[1020px] px-4 py-6 pb-28 md:px-8 md:py-8 md:pb-16 animate-fadeIn">
        {restoredNote}

        {/* Status & Timer Bar */}
        <div
          className={`sticky top-3 z-30 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-md backdrop-blur transition-all ${
            isLowTime ? 'border-destructive bg-destructive/10 text-destructive' : 'border-border bg-card/95'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="rounded-lg bg-primary/10 px-3 py-1 text-xs font-bold text-primary uppercase"
              data-testid="exam-badge"
            >
              {current.badge}
            </span>
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline">
              {`CPNS SKD Official Real Exam — ${examScopeLabel(setup.category)}`}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2 rounded-xl px-3.5 py-1.5 font-mono text-sm font-bold border transition ${
                isLowTime
                  ? 'border-destructive bg-destructive text-destructive-foreground animate-pulse'
                  : 'border-border bg-background text-foreground'
              }`}
              data-testid="exam-clock"
            >
              <Clock className="h-4 w-4" />
              <span>{timer ? timer.label : '00:00'}</span>
            </div>

            <button
              type="button"
              onClick={submit}
              data-testid="exam-submit"
              className="rounded-xl bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90"
            >
              Submit Exam
            </button>
          </div>
        </div>

        {/* Exam Hotkeys Hint Bar */}
        <div
          className="mb-4 hidden items-center justify-between rounded-xl border border-border bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground md:flex"
          data-testid="exam-shortcuts"
        >
          <span className="font-semibold">⚡ Exam Shortcuts:</span>
          <span>
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono font-bold">1</kbd>-
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono font-bold">
              {maxOptions}
            </kbd>{' '}
            Select Option
          </span>
          <span>
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono font-bold">M</kbd>{' '}
            Mark Question
          </span>
          <span>
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono font-bold">←</kbd> /{' '}
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono font-bold">→</kbd>{' '}
            Prev/Next Question
          </span>
        </div>

        {/* Main question card */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
          <div className="space-y-6 lg:col-span-3">
            <div className="rounded-3xl border border-border bg-card p-6 shadow-sm md:p-8">
              {/* Question metadata badge */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-md bg-secondary px-2.5 py-1 font-mono text-xs font-bold text-secondary-foreground"
                    data-testid="exam-counter"
                  >
                    {`Question ${index + 1} of ${deck.length}`}
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground">{current.source}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleMark(current.id)}
                  data-testid="exam-mark"
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    isMarked
                      ? 'border-amber-500 bg-amber-500/10 text-amber-600'
                      : 'border-border text-muted-foreground hover:bg-muted'
                  }`}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  {isMarked ? 'Review Marked (M)' : 'Mark for Review (M)'}
                </button>
              </div>

              {/* Instructions */}
              <div className="mt-4 rounded-xl bg-muted/40 p-3 text-xs font-medium text-muted-foreground">
                {`Choose the most optimal answer for each question. Press 1–${maxOptions} to select an option, M to mark the question, and ← / → to move between questions.`}
              </div>

              {/* Question Prompt */}
              <div className="mt-6">
                <h2
                  className="text-lg font-bold leading-relaxed text-foreground whitespace-pre-wrap md:text-xl"
                  data-testid="exam-prompt"
                >
                  {current.prompt}
                </h2>
              </div>

              {/* Options — printed letters, printed order, re-selectable until submit */}
              <div className="mt-6 space-y-3">
                {current.options.map((option) => {
                  const isSelected = picked === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      data-testid={`exam-option-${option.key}`}
                      onClick={() => pick(current.id, option.key)}
                      className={`flex w-full items-center justify-start gap-4 rounded-2xl border p-4 text-left transition-all ${
                        isSelected
                          ? 'border-primary bg-primary/10 font-semibold text-foreground ring-2 ring-primary/20'
                          : 'border-border bg-background text-foreground/90 hover:border-primary/50'
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold transition ${
                          isSelected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-muted/30 text-muted-foreground'
                        }`}
                      >
                        {option.key}
                      </span>
                      <span className="text-sm md:text-base">{option.text}</span>
                    </button>
                  );
                })}
              </div>

              {/* Bottom Nav */}
              <div className="mt-8 flex items-center justify-between border-t border-border pt-6">
                <button
                  type="button"
                  data-testid="exam-prev"
                  disabled={index === 0}
                  onClick={() => setIndex((value) => Math.max(value - 1, 0))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold transition hover:bg-muted disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="font-mono text-xs text-muted-foreground" data-testid="exam-answered">
                  {`${answeredCount} / ${deck.length} answered`}
                </span>
                <button
                  type="button"
                  data-testid="exam-next"
                  disabled={index === deck.length - 1}
                  onClick={() => setIndex((value) => Math.min(value + 1, deck.length - 1))}
                  className="flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-30"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Quick Palette */}
          <div className="lg:col-span-1">
            <div className="sticky top-24 rounded-3xl border border-border bg-card p-5 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Question Grid
              </h3>
              <div className="mt-3 grid max-h-[380px] grid-cols-5 gap-2 overflow-y-auto p-1">
                {deck.map((item, at) => {
                  const answered = answers[item.id] !== undefined;
                  const isMarkedCell = Boolean(marked[item.id]);
                  const isCurrent = index === at;

                  let colorClass = 'border-border bg-background text-muted-foreground';
                  if (answered) colorClass = 'border-primary/50 bg-primary/10 text-primary font-bold';
                  if (isMarkedCell) colorClass = 'border-amber-500 bg-amber-500/20 text-amber-600 font-bold';
                  if (isCurrent) colorClass += ' ring-2 ring-primary';

                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`exam-grid-${at + 1}`}
                      onClick={() => setIndex(at)}
                      className={`flex h-9 w-full items-center justify-center rounded-xl border font-mono text-xs transition ${colorClass}`}
                    >
                      {at + 1}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-2 border-t border-border pt-4 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full border border-primary/50 bg-primary/20"></span>
                  <span>Answered</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full border border-amber-500 bg-amber-500/20"></span>
                  <span>Marked for review</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full border border-border bg-background"></span>
                  <span>Unanswered</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: result — the verdict, then the review of every question
  // ---------------------------------------------------------------------------
  const filterChips: Array<{ key: Filter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: filterCounts.all },
    { key: 'wrong', label: 'Wrong', count: filterCounts.wrong },
    { key: 'unanswered', label: 'Unanswered', count: filterCounts.unanswered },
    { key: 'marked', label: 'Marked', count: filterCounts.marked },
  ];

  return (
    <div
      className="mx-auto max-w-[960px] px-4 py-8 pb-28 md:px-8 md:py-12 md:pb-16 animate-fadeIn"
      data-testid="exam-result"
    >
      {restoredNote}

      <section className="relative overflow-hidden rounded-[1.75rem] bg-[hsl(var(--primary))] p-7 text-[hsl(var(--primary-foreground))] md:p-10">
        <p className="mono-label relative mb-6 opacity-60">
          {`Exam complete · ${examScopeLabel(setup.category)}`}
        </p>
        {report.binaryTotal > 0 ? (
          <div className="relative flex items-end gap-3">
            <span className="font-serif text-8xl leading-none tracking-[-.08em]">{report.percent}</span>
            <span className="mb-2 text-sm opacity-70">{`% · ${report.right}/${report.binaryTotal} correct`}</span>
          </div>
        ) : (
          <div className="relative flex items-end gap-3">
            <span className="font-serif text-8xl leading-none tracking-[-.08em]">{report.earned}</span>
            <span className="mb-2 text-sm opacity-70">{`TKP points out of ${report.possible}`}</span>
          </div>
        )}
        <p className="relative mt-4 max-w-md text-sm leading-6 opacity-70">
          {`${report.answered} of ${deck.length} questions answered${report.unanswered > 0 ? `, ${report.unanswered} unanswered` : ''}.`}
          {report.weightedCount > 0 ? ` TKP: ${report.earned}/${report.possible} points.` : ''}
        </p>

        {report.byCat.length > 0 && (
          <div className="relative mt-6 flex flex-wrap gap-2">
            {report.byCat.map(({ cat, right, total }) => (
              <span
                key={cat}
                className="rounded-full border border-current/30 px-3 py-1 text-xs font-bold"
                data-testid={`exam-breakdown-${cat}`}
              >
                {`${cat} ${right}/${total}`}
              </span>
            ))}
          </div>
        )}

        <div className="relative mt-8 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="button-exam-retake"
            onClick={start}
            className="inline-flex items-center gap-2 rounded-xl bg-[hsl(var(--accent))] px-4 py-3 text-sm font-bold text-[hsl(var(--foreground))]"
          >
            <RotateCcw size={15} /> New paper
          </button>
          <button
            type="button"
            data-testid="button-exam-settings"
            onClick={discardRun}
            className="rounded-xl border border-current/20 px-4 py-3 text-sm font-bold opacity-80 transition hover:opacity-100"
          >
            Change settings
          </button>
          <Link
            href="/quiz"
            className="rounded-xl border border-current/20 px-4 py-3 text-sm font-bold opacity-80 transition hover:opacity-100"
          >
            Practice quiz
          </Link>
        </div>
      </section>

      {/* Review of every question on the paper */}
      <section className="mt-8 rounded-[1.75rem] border border-border bg-card p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="mono-label text-muted-foreground">Review</p>
            <h2 className="mt-1 font-serif text-2xl tracking-[-.02em]">Question review</h2>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-border bg-card p-1 text-xs">
            {filterChips.map(({ key, label, count }) => (
              <button
                key={key}
                type="button"
                data-testid={`exam-filter-${key}`}
                onClick={() => setFilter(key)}
                aria-pressed={filter === key}
                className={`rounded-lg px-3 py-1 font-semibold transition ${
                  filter === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {`${label} (${count})`}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {reviewItems.length === 0 && (
            <p className="text-sm text-muted-foreground">No questions match this filter.</p>
          )}
          {reviewItems.map(({ item, at }) => {
            const picked = answers[item.id];
            const judgeable = isJudgeable(item);
            const isCorrect = Boolean(picked) && judgeable && picked === item.answerKey;
            const best = item.scoring === 'weighted' ? bestWeightedKey(item) : '';
            const points =
              picked && item.scoring === 'weighted'
                ? item.options.find((option) => option.key === picked)?.points ?? null
                : null;

            return (
              <article
                key={item.id}
                data-testid={`exam-review-${at + 1}`}
                className={`rounded-2xl border p-5 ${
                  !picked
                    ? 'border-amber-500/40 bg-amber-500/5'
                    : judgeable && !isCorrect
                      ? 'border-destructive/30 bg-destructive/5'
                      : 'border-border bg-background'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="mono-label rounded-full bg-muted px-2 py-0.5 font-bold">{item.badge}</span>
                    <span className="text-muted-foreground">{`#${at + 1}`}</span>
                    {picked ? (
                      <span className="text-muted-foreground">
                        you picked <strong className="text-foreground">{picked}</strong>
                      </span>
                    ) : (
                      <span className="font-bold text-amber-600">not answered</span>
                    )}
                    {judgeable && (
                      <span className={`font-bold ${isCorrect ? 'text-emerald-600' : 'text-destructive'}`}>
                        {`key ${item.answerKey}`}
                      </span>
                    )}
                    {points !== null && <span className="font-bold text-muted-foreground">{`${points} pts`}</span>}
                    {item.scoring === 'none' && (
                      <span className="text-muted-foreground">no key in source</span>
                    )}
                    {marked[item.id] && <span className="font-bold text-amber-600">marked</span>}
                  </div>
                  <SourceLink
                    sourceFile={item.sourceFile}
                    page={item.page}
                    label={item.source}
                    className="text-[11px] text-muted-foreground"
                  />
                </div>

                <p className="mt-3 whitespace-pre-line text-sm leading-6">{item.prompt}</p>

                <div className="mt-3 space-y-2">
                  {item.options.map((option) => {
                    const isPicked = picked === option.key;
                    const isKey = judgeable && option.key === item.answerKey;
                    const isBest = best !== '' && option.key === best;
                    const rowClass =
                      isKey || isBest
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : isPicked
                          ? 'border-destructive/50 bg-destructive/5'
                          : 'border-border bg-background';
                    const circleClass =
                      isKey || isBest
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : isPicked
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-muted/30 text-muted-foreground';
                    return (
                      <div
                        key={option.key}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-sm ${rowClass}`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${circleClass}`}
                        >
                          {option.key}
                        </span>
                        <span className="flex-1">{option.text}</span>
                        <span className="flex shrink-0 flex-wrap gap-1.5 text-[10px] font-bold">
                          {isPicked && (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">your pick</span>
                          )}
                          {isKey && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700">key</span>
                          )}
                          {isBest && !isKey && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700">best</span>
                          )}
                          {isPicked && points !== null && option.key === picked && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                              {`${points} pts`}
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {item.explanation && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-bold text-muted-foreground">
                      Explanation
                    </summary>
                    <p className="mt-2 whitespace-pre-line text-sm leading-6">{item.explanation}</p>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
