/**
 * CPNS quiz — lives at /quiz and reuses the vocabulary quiz's shell, timer,
 * keyboard shortcuts and reveal animation.
 *
 * The only thing it does differently is where an item comes from: options are the
 * question's own printed A–E, in source order, never sampled from other questions
 * and never shuffled. See src/lib/quizItem.ts for the adapter and the reason.
 *
 * Default is practice mode with the whole bank, because most source PDFs printed
 * no answer key. Scored mode is opt-in and restricts the pool to keyed questions
 * so a percentage is never computed over items that cannot be judged.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearch } from 'wouter';
import CpnsExamPage from '@/pages/CpnsExamPage';
import { ArrowRight, ChevronLeft, Clock, RotateCcw, Shuffle, Target } from 'lucide-react';
import { cpnsCategories, cpnsCountByCategory, cpnsQuestions, hasCpnsBank, shuffleCpns } from '@/lib/cpnsBank';
import { bestWeightedKey, cpnsQuizItem, isJudgeable, type QuizItem } from '@/lib/quizItem';
import {
  DEFAULT_QUIZ_SETUP, QUIZ_SESSION_VERSION, clearSession, restoreSession, saveSession, toAnswer,
  type QuizAnswer, type QuizPhase, type QuizPlayMode,
} from '@/lib/quizSession';
import { QuizFrame } from '@/components/quiz/QuizFrame';
import { ChoiceButtons } from '@/components/quiz/ChoiceButtons';
import { SourceLink } from '@/components/quiz/SourceLink';
import { NumberField } from '@/components/quiz/NumberField';
import { useQuizTimer, type QuizTimerMode } from '@/components/quiz/useQuizTimer';
import { feedbackAudio, playFeedback } from '@/lib/vocabulary';
import { playUserSound } from '@/lib/soundSettings';
import { useAuth } from '@/auth/useAuth';

type Phase = QuizPhase;
type PlayMode = QuizPlayMode;
type Answer = QuizAnswer;

const ROUND_SIZES = [10, 20, 50];
const SHUFFLE_QUESTIONS = false; // false = original PDF order; true = shuffle questions
const QUESTION_SECONDS = [30, 60, 90];
const SESSION_MINUTES = [5, 10, 20];
// Typed-in limits. Presets are shortcuts inside these ranges, not the range itself.
const MIN_CARD_SECONDS = 5;
const MAX_CARD_SECONDS = 600;
const MIN_SESSION_MINUTES = 1;
const MAX_SESSION_MINUTES = 180;
const TIMEOUT = 'TIMEOUT';

function chip(active: boolean): string {
  return `rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
    active ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.14)]' : 'border-border hover:bg-muted'
  }`;
}

/**
 * One URL, two flows: `/quiz` is the practice quiz (everything below, untouched),
 * `/quiz?setup=exam` is the timed exam runner over the same bank. The exam is a
 * separate component so neither flow's state machine can disturb the other.
 */
export default function CpnsQuizPage() {
  const search = useSearch();
  if (new URLSearchParams(search).get('setup') === 'exam') return <CpnsExamPage />;
  return <CpnsQuizPractice />;
}

function CpnsQuizPractice() {
  const counts = useMemo(() => cpnsCountByCategory(), []);
  const { user } = useAuth();
  const soundOwner = user?.uid ?? 'anonymous';

  // Read storage exactly once, before any state exists, so a reload lands the user
  // back on the same question with the same answers and the same clock.
  const [restored] = useState(() => (hasCpnsBank ? restoreSession(cpnsQuestions) : null));
  const initial = restored?.setup ?? DEFAULT_QUIZ_SETUP;

  const [category, setCategory] = useState(initial.category);
  const [size, setSize] = useState(initial.size);
  // Raw text in the custom round-size box. '' means a preset is active.
  const [sizeDraft, setSizeDraft] = useState(initial.sizeDraft);
  const [mode, setMode] = useState<PlayMode>(initial.mode);
  const [timerMode, setTimerMode] = useState<QuizTimerMode>(initial.timerMode);
  const [cardSeconds, setCardSeconds] = useState(initial.cardSeconds);
  const [sessionMinutes, setSessionMinutes] = useState(initial.sessionMinutes);
  // Raw text in the two custom boxes. '' means "a preset is active".
  const [cardSecondsDraft, setCardSecondsDraft] = useState(initial.cardSecondsDraft);
  const [sessionMinutesDraft, setSessionMinutesDraft] = useState(initial.sessionMinutesDraft);

  const [phase, setPhase] = useState<Phase>(restored?.phase ?? 'setup');
  const [deck, setDeck] = useState<QuizItem[]>(restored?.deck ?? []);
  const [index, setIndex] = useState(restored?.index ?? 0);
  const [selected, setSelected] = useState<string | null>(restored?.selected ?? null);
  const [answers, setAnswers] = useState<Answer[]>(restored?.answers ?? []);
  const [combo, setCombo] = useState(restored?.combo ?? 0);
  const [canAdvance, setCanAdvance] = useState(false);
  const [showRestored, setShowRestored] = useState(Boolean(restored && restored.phase !== 'setup'));
  // Cleared the moment a new round starts, so a fresh round never inherits the
  // saved clock of the previous one.
  const [resumeSeconds, setResumeSeconds] = useState<number | null>(restored?.timerLeft ?? null);

  const pool = useMemo(
    () => cpnsQuestions.filter((question) => {
      if (category !== 'ALL' && question.category !== category) return false;
      if (mode === 'scored' && question.answer === '') return false;
      return true;
    }),
    [category, mode],
  );

  // The pool shrinks when the category or scoring mode changes, so the requested
  // size is a request, not a promise. Clamp it to what actually exists — the same
  // way the vocabulary quiz does Math.min(Math.max(1, requestedCount), available).
  const maxRoundSize = Math.max(pool.length, 1);
  const roundSize = Math.min(Math.max(1, size), maxRoundSize);

  const current = deck[index];
  const finishedRef = useRef(restored?.phase === 'done');
  const advancingRef = useRef(false);

  const start = () => {
    // Use the original PDF order unless shuffling is explicitly enabled.
    // The options inside each question always stay in their printed order.
    const ordered = SHUFFLE_QUESTIONS ? shuffleCpns(pool) : pool;
    setDeck(ordered.slice(0, roundSize).map(cpnsQuizItem));
    setIndex(0);
    setSelected(null);
    setAnswers([]);
    setCombo(0);
    setCanAdvance(false);
    setResumeSeconds(null);
    setShowRestored(false);
    finishedRef.current = false;
    advancingRef.current = false;
    setPhase('run');
  };

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setPhase('done');
  }, []);

  const record = useCallback((item: QuizItem, picked: string) => {
    const answer = toAnswer(item, picked);
    const { correct } = answer;
    const judgeable = isJudgeable(item);

    setAnswers((previous) => [...previous, answer]);

    if (judgeable) {
      const slot = correct ? 'quizCombo1' : 'quizIncorrect';
      void playUserSound(soundOwner, slot, () =>
        playFeedback(correct ? feedbackAudio.combo[0] : feedbackAudio.wrong),
      );
      setCombo((value) => (correct ? value + 1 : 0));
    } else {
      // No key, or TKP weighting: a neutral click. Playing a "wrong" buzzer here
      // would assert something the source PDF never said.
      void playUserSound(soundOwner, 'jlptAnswer', () => playFeedback(feedbackAudio.answer));
      setCombo(0);
    }
  }, [soundOwner]);

  const pick = useCallback((key: string) => {
    if (selected !== null || !current) return;
    setSelected(key);
    record(current, key);
  }, [selected, current, record]);

  const onExpire = useCallback(() => {
    if (timerMode === 'session') {
      finish();
      return;
    }
    if (selected !== null || !current) return;
    setSelected(TIMEOUT);
    record(current, TIMEOUT);
  }, [timerMode, selected, current, record, finish]);

  const timer = useQuizTimer({
    mode: phase === 'run' ? timerMode : 'off',
    seconds: timerMode === 'session' ? sessionMinutes * 60 : cardSeconds,
    index,
    paused: selected !== null,
    onExpire,
    initialLeft: resumeSeconds,
  });

  // Persist every meaningful change, including the ticking clock, so a reload at
  // any moment restores the round. Only IDs are written — see quizSession.ts.
  useEffect(() => {
    if (!hasCpnsBank) return;
    saveSession({
      version: QUIZ_SESSION_VERSION,
      setup: {
        category, size, sizeDraft, mode, timerMode,
        cardSeconds, cardSecondsDraft, sessionMinutes, sessionMinutesDraft,
      },
      phase,
      deckIds: deck.map((item) => item.id),
      index,
      selected,
      answers: answers.map((answer) => ({ id: answer.item.id, picked: answer.picked })),
      combo,
      timerLeft: timer?.secondsLeft ?? null,
    });
  }, [
    category, size, sizeDraft, mode, timerMode, cardSeconds, cardSecondsDraft,
    sessionMinutes, sessionMinutesDraft, phase, deck, index, selected, answers,
    combo, timer?.secondsLeft,
  ]);

  // Leave the round in place. A <Link href="/quiz"> would be a no-op here, because
  // the phase is local state and the path does not change.
  const exitRound = useCallback(() => {
    clearSession();
    finishedRef.current = false;
    advancingRef.current = false;
    setDeck([]);
    setAnswers([]);
    setIndex(0);
    setSelected(null);
    setCombo(0);
    setResumeSeconds(null);
    setShowRestored(false);
    setPhase('setup');
  }, []);

  // Same 350 ms guard as the vocab quiz so a double-tap cannot skip a question.
  useEffect(() => {
    setCanAdvance(false);
    if (selected === null) return;
    const id = window.setTimeout(() => setCanAdvance(true), 350);
    return () => window.clearTimeout(id);
  }, [selected]);

  useEffect(() => {
    advancingRef.current = false;
  }, [index]);

  const next = useCallback(() => {
    if (advancingRef.current || !canAdvance) return;
    advancingRef.current = true;
    if (index + 1 >= deck.length) {
      finish();
      return;
    }
    setIndex((value) => value + 1);
    setSelected(null);
  }, [canAdvance, index, deck.length, finish]);

  const handlers = useRef({ pick, next, selected, count: current?.options.length ?? 0 });
  handlers.current = { pick, next, selected, count: current?.options.length ?? 0 };

  useEffect(() => {
    if (phase !== 'run') return;
    const onKey = (event: KeyboardEvent) => {
      const state = handlers.current;
      const key = Number(event.key);
      if (key >= 1 && key <= state.count) state.pick(String.fromCharCode(64 + key));
      if (event.key === 'Enter' && state.selected !== null) state.next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase]);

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
        <Link href="/" className="mt-6 inline-block text-sm font-bold underline">Back to base camp</Link>
      </div>
    );
  }

  if (phase === 'setup') {
    const keyed = cpnsQuestions.filter((question) => question.answer !== '').length;
    return (
      <div className="mx-auto max-w-[900px] px-5 py-8 pb-28 md:px-10 md:py-14 md:pb-12">
        <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground">
          <ChevronLeft size={15} /> BASE CAMP
        </Link>
        <p className="mono-label text-muted-foreground">Practice / CPNS</p>
        <h1 className="mt-2 font-serif text-4xl tracking-[-.04em]">Build your round.</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {cpnsQuestions.length.toLocaleString()} questions from your PDFs · {keyed.toLocaleString()} with an answer key.
          Options stay exactly as printed. Questions follow the original PDF order.
        </p>

        <Link
          href="/quiz?setup=exam"
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.10)] px-4 py-3 text-sm font-bold text-foreground transition hover:bg-[hsl(var(--accent)/.16)]"
          data-testid="link-exam-mode"
        >
          <Clock size={15} />
          Exam mode — timed paper with submit & review
        </Link>

        <section className="animate-pop mt-8 space-y-7 rounded-[1.75rem] border border-border bg-card p-6 md:p-8" data-testid="quiz-setup">
          <div>
            <p className="mono-label mb-3 text-muted-foreground">Category</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', ...cpnsCategories].map((name) => (
                <button key={name} type="button" onClick={() => setCategory(name)} aria-pressed={category === name} className={chip(category === name)}>
                  {name === 'ALL' ? `All (${cpnsQuestions.length.toLocaleString()})` : `${name} (${(counts[name]?.total ?? 0).toLocaleString()})`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mono-label mb-3 text-muted-foreground">Questions per round</p>
            <div className="flex flex-wrap gap-2">
              {ROUND_SIZES.map((value) => (
                <button key={value} type="button"
                  onClick={() => { setSize(value); setSizeDraft(''); }}
                  aria-pressed={!sizeDraft && roundSize === value}
                  className={chip(!sizeDraft && roundSize === value)}>
                  {value}
                </button>
              ))}
            </div>
            <NumberField
              id="quiz-custom-round-size"
              min={1} max={maxRoundSize}
              draft={sizeDraft} value={roundSize}
              onDraft={setSizeDraft} onValue={setSize}
              hint={`questions, up to ${pool.length.toLocaleString()}`}
              testId="input-quiz-custom-round-size"
            />
          </div>

          <div>
            <p className="mono-label mb-3 text-muted-foreground">Scoring</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setMode('practice')} aria-pressed={mode === 'practice'}
                className={`rounded-xl border p-4 text-left ${mode === 'practice' ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.10)]' : 'border-border hover:bg-muted'}`}
                data-testid="quiz-mode-practice">
                <span className="block text-sm font-bold">Practice — no score</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Every question. Where the PDF printed no key, your pick is simply recorded — nothing is marked wrong.
                </span>
              </button>
              <button type="button" onClick={() => setMode('scored')} aria-pressed={mode === 'scored'}
                className={`rounded-xl border p-4 text-left ${mode === 'scored' ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.10)]' : 'border-border hover:bg-muted'}`}
                data-testid="quiz-mode-scored">
                <span className="block text-sm font-bold">Scored</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Only the {keyed.toLocaleString()} questions with a known key, so the percentage means something.
                </span>
              </button>
            </div>
          </div>

          <div>
            <p className="mono-label mb-3 text-muted-foreground">Timer</p>
            <div className="flex flex-wrap gap-2">
              {([['off', 'Off'], ['question', 'Per question'], ['session', 'Whole round']] as const).map(([value, label]) => (
                <button key={value} type="button" onClick={() => setTimerMode(value)} aria-pressed={timerMode === value} className={chip(timerMode === value)}>
                  {label}
                </button>
              ))}
            </div>
            {timerMode === 'question' && (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  {QUESTION_SECONDS.map((value) => (
                    <button key={value} type="button"
                      onClick={() => { setCardSeconds(value); setCardSecondsDraft(''); }}
                      aria-pressed={!cardSecondsDraft && cardSeconds === value}
                      className={chip(!cardSecondsDraft && cardSeconds === value)}>
                      {value}s
                    </button>
                  ))}
                </div>
                <NumberField
                  id="quiz-custom-card-seconds"
                  min={MIN_CARD_SECONDS} max={MAX_CARD_SECONDS}
                  draft={cardSecondsDraft} value={cardSeconds}
                  onDraft={setCardSecondsDraft} onValue={setCardSeconds}
                  hint={`seconds per question, ${MIN_CARD_SECONDS}–${MAX_CARD_SECONDS}`}
                  testId="input-quiz-custom-card-seconds"
                />
              </>
            )}
            {timerMode === 'session' && (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  {SESSION_MINUTES.map((value) => (
                    <button key={value} type="button"
                      onClick={() => { setSessionMinutes(value); setSessionMinutesDraft(''); }}
                      aria-pressed={!sessionMinutesDraft && sessionMinutes === value}
                      className={chip(!sessionMinutesDraft && sessionMinutes === value)}>
                      {value} min
                    </button>
                  ))}
                </div>
                <NumberField
                  id="quiz-custom-session-minutes"
                  min={MIN_SESSION_MINUTES} max={MAX_SESSION_MINUTES}
                  draft={sessionMinutesDraft} value={sessionMinutes}
                  onDraft={setSessionMinutesDraft} onValue={setSessionMinutes}
                  hint={`minutes for the whole round, ${MIN_SESSION_MINUTES}–${MAX_SESSION_MINUTES}`}
                  testId="input-quiz-custom-session-minutes"
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
            <button type="button" onClick={start} disabled={pool.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[hsl(var(--primary))] px-5 py-3 text-sm font-bold text-[hsl(var(--primary-foreground))] transition-transform hover:-translate-y-0.5 disabled:opacity-40"
              data-testid="button-start-quiz">
              <Shuffle size={16} /> Start round
            </button>
            <span className="text-xs text-muted-foreground">
              {pool.length.toLocaleString()} available
              {pool.length > 0 && roundSize !== size && ` · round will be ${roundSize.toLocaleString()}`}
            </span>
          </div>
        </section>
      </div>
    );
  }

  if (phase === 'done') {
    const judged = answers.filter((answer) => answer.correct !== null);
    const right = judged.filter((answer) => answer.correct).length;
    const percent = judged.length ? Math.round((right / judged.length) * 100) : 0;
    const keyless = answers.filter((answer) => answer.item.scoring === 'none').length;
    const weighted = answers.filter((answer) => answer.item.scoring === 'weighted');
    const earned = weighted.reduce((sum, answer) => sum + (answer.points ?? 0), 0);
    const possible = weighted.reduce((sum, answer) => {
      const best = bestWeightedKey(answer.item);
      return sum + (answer.item.options.find((option) => option.key === best)?.points ?? 0);
    }, 0);

    return (
      <div className="mx-auto max-w-[900px] px-5 py-8 pb-28 md:px-10 md:py-14 md:pb-12">
        <section className={`relative overflow-hidden rounded-[1.75rem] p-7 md:p-10 ${
          mode === 'scored' && judged.length
            ? 'bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))]'
            : 'bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]'
        }`}>
          <p className="mono-label relative mb-6 opacity-60">Round complete</p>
          {mode === 'scored' && judged.length > 0 ? (
            <>
              <div className="relative flex items-end gap-3">
                <span className="font-serif text-8xl leading-none tracking-[-.08em]">{percent}</span>
                <span className="mb-2 font-mono text-2xl">%</span>
              </div>
              <h1 className="mt-7 font-serif text-4xl tracking-[-.04em]">{percent >= 80 ? 'A strong showing.' : 'Keep the round open.'}</h1>
              <p className="mt-3 max-w-sm text-sm leading-6 opacity-70">{right} correct out of {judged.length} scoreable questions.</p>
            </>
          ) : (
            <>
              <div className="relative flex items-end gap-3">
                <span className="font-serif text-8xl leading-none tracking-[-.08em]">{answers.length}</span>
                <span className="mb-2 text-sm opacity-70">questions practised</span>
              </div>
              <h1 className="mt-7 font-serif text-4xl tracking-[-.04em]">No score — by design.</h1>
              <p className="mt-3 max-w-md text-sm leading-6 opacity-70">
                {keyless > 0
                  ? `${keyless} of these questions have no answer key in the source PDF, so nothing was marked right or wrong.`
                  : 'Practice mode never marks anything right or wrong.'}
                {judged.length > 0 && ` For what it is worth, you matched the key on ${right} of ${judged.length}.`}
              </p>
            </>
          )}
          <div className="relative mt-10 flex flex-wrap gap-2">
            <button type="button" onClick={start}
              className="inline-flex items-center gap-2 rounded-xl bg-[hsl(var(--accent))] px-4 py-3 text-sm font-bold text-[hsl(var(--foreground))]"
              data-testid="button-retry-quiz">
              <RotateCcw size={15} /> New round
            </button>
            <button type="button" onClick={() => setPhase('setup')}
              className="rounded-xl border border-current/20 px-4 py-3 text-sm font-bold opacity-80 hover:opacity-100">
              Change settings
            </button>
          </div>
        </section>

        {weighted.length > 0 && (
          <section className="mt-6 rounded-[1.75rem] border border-border bg-card p-6">
            <p className="mono-label text-muted-foreground">TKP weighting</p>
            <p className="mt-2 text-sm">
              You collected <span className="font-bold">{earned}</span> of a possible <span className="font-bold">{possible}</span> points
              across {weighted.length} weighted question{weighted.length === 1 ? '' : 's'}.
            </p>
          </section>
        )}

        <section className="mt-6 rounded-[1.75rem] border border-border bg-card p-6 md:p-8">
          <p className="mono-label text-muted-foreground">Your answers</p>
          <div className="mt-5 space-y-3">
            {answers.map((answer, at) => (
              <article key={`${answer.item.id}-${at}`} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="mono-label rounded-full bg-muted px-2 py-0.5 font-bold">{answer.item.badge}</span>
                  <span className="text-muted-foreground">#{at + 1}</span>
                  <span className="text-muted-foreground">
                    you picked <span className="font-bold text-foreground">{answer.picked === TIMEOUT ? '— (time up)' : answer.picked}</span>
                  </span>
                  {answer.item.scoring === 'binary' && answer.item.answerKey && (
                    <span className={answer.correct ? 'font-bold text-[hsl(var(--secondary))]' : 'font-bold text-[hsl(var(--accent))]'}>
                      key {answer.item.answerKey}
                    </span>
                  )}
                  {answer.item.scoring === 'weighted' && answer.points !== null && (
                    <span className="font-bold text-muted-foreground">{answer.points} pts</span>
                  )}
                  {answer.item.scoring === 'none' && <span className="text-muted-foreground">no key in source</span>}
                </div>
                <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm leading-6">{answer.item.prompt}</p>
                {answer.item.explanation && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-bold text-muted-foreground">Pembahasan</summary>
                    <p className="mt-2 whitespace-pre-line text-sm leading-6">{answer.item.explanation}</p>
                  </details>
                )}
                <SourceLink
                  sourceFile={answer.item.sourceFile}
                  page={answer.item.page}
                  label={answer.item.source}
                  className="mt-2 text-[11px] text-muted-foreground"
                />
              </article>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (!current) return null;

  const progress = ((index + (selected !== null ? 1 : 0)) / deck.length) * 100;
  const revealed = selected !== null;
  const best = current.scoring === 'weighted' ? bestWeightedKey(current) : '';

  return (
    <QuizFrame
      roundLabel={`${category === 'ALL' ? 'CPNS' : category} · ${mode === 'scored' ? 'scored' : 'practice'}`}
      index={index}
      total={deck.length}
      progress={progress}
      timer={timer}
      timerPaused={revealed}
      exitHref="/quiz"
      onExit={exitRound}
    >
      {showRestored && (
        <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-border bg-muted p-3 text-xs" data-testid="quiz-restored-note">
          <span>Round restored after reload — your answers and remaining time were kept.</span>
          <button type="button" onClick={() => setShowRestored(false)}
            className="shrink-0 font-bold text-muted-foreground hover:text-foreground"
            aria-label="Dismiss restore notice">Dismiss</button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="mono-label rounded-full bg-muted px-3 py-1 text-xs font-bold">{current.badge}</span>
        <span className="mono-label flex items-center gap-2 text-muted-foreground">
          <Target size={14} />
          {current.scoring === 'none' ? 'no answer key — practice only'
            : current.scoring === 'weighted' ? 'pick the best answer — every option scores'
            : 'choose one answer'}
        </span>
      </div>

      <p className="mt-6 whitespace-pre-line text-base leading-7 md:text-lg md:leading-8">{current.prompt}</p>

      <div className="mt-8">
        <ChoiceButtons item={current} selected={selected} onPick={pick} />
      </div>

      {revealed && (
        <div className="mt-6 space-y-3 rounded-xl bg-muted p-4">
          <p className="text-sm font-bold">
            {selected === TIMEOUT && 'Time is up. '}
            {current.scoring === 'none'
              ? 'The source PDF printed no answer key for this question.'
              : current.scoring === 'weighted'
                ? `Strongest option: ${best || 'unknown'}`
                : selected === current.answerKey
                  ? 'Correct.'
                  : `Answer: ${current.answerKey}`}
          </p>
          {current.answerRank && (
            <p className="text-xs text-muted-foreground">
              Source ranking (best → worst): <span className="font-bold">{current.answerRank}</span>
            </p>
          )}
          {current.explanation && (
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="mono-label mb-2 text-muted-foreground">Pembahasan</p>
              <p className="whitespace-pre-line text-sm leading-6">{current.explanation}</p>
            </div>
          )}
          <button
            type="button"
            onClick={next}
            disabled={!canAdvance}
            data-testid="button-next-card"
            className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl bg-[hsl(var(--primary))] px-6 py-3 text-sm font-bold text-[hsl(var(--primary-foreground))] transition-all hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
          >
            {index + 1 === deck.length ? 'See results' : 'Next question'} <ArrowRight size={17} />
          </button>
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
        <SourceLink sourceFile={current.sourceFile} page={current.page} label={current.source} />
        {current.note && <span className="rounded-full border border-border px-2 py-0.5">{current.note}</span>}
        {combo > 1 && <span className="rounded-full border border-border px-2 py-0.5">combo ×{combo}</span>}
        <span className="ml-auto">Keys 1–{current.options.length} to answer · Enter to continue</span>
      </div>
    </QuizFrame>
  );
}
