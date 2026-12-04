/**
 * Round timer — extracted from the vocabulary quiz so the CPNS quiz uses the
 * exact same behaviour instead of a second, drifting copy.
 *
 * Two modes, matching the original:
 *  - `question` a per-question countdown that resets on every advance and stops
 *               the moment an answer is picked (`paused`). Turns urgent at <= 5s.
 *  - `session`  one countdown for the whole round, shown as mm:ss. Urgent at <= 30s.
 *  - `off`      no timer; the hook returns null and the shell renders no badge.
 */

import { useEffect, useRef, useState } from 'react';

export type QuizTimerMode = 'off' | 'question' | 'session';

export type QuizTimerState = {
  secondsLeft: number;
  /** Ready-rendered badge text: "42s" or "04:31". */
  label: string;
  urgent: boolean;
};

type Options = {
  mode: QuizTimerMode;
  /** Per-question seconds, or total session seconds, depending on mode. */
  seconds: number;
  /** Current question index — a change restarts a `question` timer. */
  index: number;
  /** True once the current question is answered; freezes a `question` timer. */
  paused: boolean;
  onExpire: () => void;
  /**
   * Seconds remaining from a restored round. Used on the FIRST countdown only —
   * every later question starts from `seconds` as normal. Without this a reload
   * would hand the user a fresh clock on the question they were halfway through.
   */
  initialLeft?: number | null;
};

function mmss(total: number): string {
  const safe = Math.max(0, total);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export function useQuizTimer({ mode, seconds, index, paused, onExpire, initialLeft = null }: Options): QuizTimerState | null {
  const [secondsLeft, setSecondsLeft] = useState(seconds);

  // Keep the latest callbacks/flags in refs so the interval never needs to be
  // torn down and rebuilt just because the parent re-rendered.
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const firedRef = useRef(false);
  // Consumed once, so advancing to the next question never reuses the saved time.
  const firstRunRef = useRef(true);
  const initialRef = useRef(initialLeft);
  initialRef.current = initialLeft;

  const startingSeconds = (): number => {
    const resume = firstRunRef.current && initialRef.current !== null ? initialRef.current : seconds;
    firstRunRef.current = false;
    return Math.max(0, Math.floor(resume));
  };

  // Per-question mode: restart on advance, then tick down until answered.
  useEffect(() => {
    if (mode !== 'question') return;
    const from = startingSeconds();
    setSecondsLeft(from);
    firedRef.current = false;
    if (pausedRef.current) return;
    let remaining = from;
    const id = window.setInterval(() => {
      if (pausedRef.current) {
        window.clearInterval(id);
        return;
      }
      remaining -= 1;
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        window.clearInterval(id);
        if (!firedRef.current) {
          firedRef.current = true;
          expireRef.current();
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [index, mode, seconds]);

  // Session mode: a single countdown for the whole round.
  useEffect(() => {
    if (mode !== 'session') return;
    setSecondsLeft(startingSeconds());
    firedRef.current = false;
  }, [mode, seconds]);

  useEffect(() => {
    if (mode !== 'session' || secondsLeft <= 0) return;
    const id = window.setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => window.clearTimeout(id);
  }, [mode, secondsLeft]);

  useEffect(() => {
    if (mode !== 'session' || secondsLeft > 0 || firedRef.current) return;
    firedRef.current = true;
    expireRef.current();
  }, [mode, secondsLeft]);

  if (mode === 'off') return null;
  return {
    secondsLeft,
    label: mode === 'question' ? `${Math.max(0, secondsLeft)}s` : mmss(secondsLeft),
    urgent: mode === 'question' ? secondsLeft <= 5 : secondsLeft <= 30,
  };
}
