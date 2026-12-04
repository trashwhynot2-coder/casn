# How to make a number typeable (the custom-time field)

You asked how to let the user **type** a time instead of only picking a preset. You already
had the right pattern in `App.tsx` — the "Custom … cards, up to 7,972" box. This is that
pattern, explained, then extracted into a component you can reuse for anything.

---

## 1. The core idea: two pieces of state

```tsx
const [cardSeconds, setCardSeconds]           = useState(60);  // NUMBER the app uses
const [cardSecondsDraft, setCardSecondsDraft] = useState('');  // STRING in the box
```

Why not one number? Because an `<input>` bound to a number fights the user:

| you type | with `value={number}` | with `value={draft}` |
|---|---|---|
| select-all + Delete | box snaps back to `0` or `NaN` | box is empty, as expected |
| `0` then `5` (for `05`) | leading zero vanishes mid-keystroke | stays until blur |
| paste `120` | fine | fine |
| clear it to retype | can't — it keeps refilling | works |

The draft is the *editing buffer*. The number is the *decision*. They are allowed to disagree
while the user is typing, and are reconciled on blur.

---

## 2. `min` and `max` do NOT enforce anything

```html
<input type="number" min="5" max="600">
```

These only produce a browser validation tooltip **on form submit**. There is no form here —
you read the value in `onChange`. So:

- typing `9999` fires `onChange` with `"9999"`
- pasting `9999` fires `onChange` with `"9999"`
- the spinner arrows respect the range, the keyboard does not

**The clamp in your handler is the only real enforcement.** `min`/`max` are still worth
setting: they drive the spinner, mobile keypads and assistive tech.

---

## 3. The clamp sandwich

```tsx
export function clampInt(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min;
  return Math.min(Math.max(Math.round(raw), min), max);
}
```

Read it inside-out:

```
Math.round(raw)        →  45.6 becomes 46      (no fractional seconds)
Math.max(…, min)       →  anything below 5 becomes 5     (floor)
Math.min(…, max)       →  anything above 600 becomes 600 (ceiling)
```

`Number.isFinite` catches the odd things `type="number"` still allows: `e`, `E`, `+`, `-`, `.`.
`Number('1e3')` is `1000`; `Number('-')` is `NaN`; `Number('1e999')` is `Infinity`.

---

## 4. The trap: `Number('')` is `0`, not `NaN`

```tsx
onChange={(event) => {
  const raw = event.target.value;
  onDraft(raw);                                   // always keep what they typed
  const next = Number(raw);
  if (raw && Number.isFinite(next)) onValue(clampInt(next, min, max));
  //  ^^^ this guard is load-bearing
}}
```

Without `raw &&`, clearing the box computes `Number('') === 0`, clamps to `5`, and silently
commits 5 seconds while the user is still deciding. The guard means **empty box = no decision**,
so the previously committed value survives.

---

## 5. `onBlur` tells the truth

```tsx
onBlur={() => { if (draft) onDraft(String(value)); }}
```

Someone types `9999`. The app clamped to `600`, but the box still reads `9999`. On blur we
overwrite the draft with the committed value, so the box now reads `600` — the user sees the
real setting before they press Start.

Note the `if (draft)`: an empty box stays empty, which is how a preset shows as active.

---

## 6. Presets and the custom box must not both look active

```tsx
onClick={() => { setCardSeconds(value); setCardSecondsDraft(''); }}
aria-pressed={!cardSecondsDraft && cardSeconds === value}
```

Clicking `30s` clears the draft. The highlight condition includes `!draft`, so while a custom
value is in the box **no preset is highlighted** — otherwise `60` would stay lit while the
user typed `45`.

---

## 7. The whole component

`src/components/quiz/NumberField.tsx` — 60 lines, no dependencies:

```tsx
<div className="mt-3 flex items-center gap-3">
  <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">Custom</label>
  <input
    id={id} type="number" inputMode="numeric" min={min} max={max}
    value={draft}
    onChange={…}   // §4
    onBlur={…}     // §5
    placeholder={`${min}–${max}`}
    className="h-10 w-28 rounded-xl border border-border bg-background px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-[hsl(var(--secondary)/.35)]"
    data-testid={testId}
  />
  <span className="text-xs text-muted-foreground">{hint}</span>
</div>
```

Small details that matter:

- **`label htmlFor` + `id`** — clicking the word "Custom" focuses the box, and screen readers
  announce it. A bare `<span>` does neither.
- **`inputMode="numeric"`** — phones show a number keypad instead of a full keyboard.
- **`placeholder={`${min}–${max}`}`** — the range is visible before typing.
- **`data-testid`** — lets tests target it without depending on styling.

---

## 8. What you now have in the quiz

Both timer modes got a Custom box:

| mode | presets | typed range | field id |
|---|---|---|---|
| Per question | 30s · 60s · 90s | **5–600** seconds | `quiz-custom-card-seconds` |
| Whole round | 5 · 10 · 20 min | **1–180** minutes | `quiz-custom-session-minutes` |

Type `45`, press Start, and the badge counts down from `45s`. Type `25` in whole-round mode
and it starts at `25:00`.

---

## 9. Worked example: questions per round

The same three steps, now actually applied.

```tsx
// 1. two pieces of state
const [size, setSize] = useState(10);
const [sizeDraft, setSizeDraft] = useState('');

// 2. presets clear the draft, and only highlight when the draft is empty
onClick={() => { setSize(value); setSizeDraft(''); }}
aria-pressed={!sizeDraft && roundSize === value}

// 3. drop in the field
<NumberField
  id="quiz-custom-round-size"
  min={1} max={maxRoundSize}
  draft={sizeDraft} value={roundSize}
  onDraft={setSizeDraft} onValue={setSize}
  hint={`questions, up to ${pool.length.toLocaleString()}`}
  testId="input-quiz-custom-round-size"
/>
```

Presets stay 10 / 20 / 50; you can now type anything from **1 up to the size of the pool**
(3,582 for All, 1,235 for TWK, 3 for Figural).

---

## 9b. The wrinkle: a `max` that moves

The timer ranges are constants — 600 seconds is always 600. The round-size maximum is
**`pool.length`**, and the pool changes when you switch category or scoring mode. So a
committed value can go stale without the user touching the box:

```
request 50, category = All      → pool 3,582 → round of 50   ✓
switch category to Figural      → pool 3     → round of 50?? ✗ only 3 exist
```

The wrong fix is an effect that rewrites `size` when `pool` changes — that fights the user
and can loop. The right fix is to **treat the state as a request and derive the truth**:

```tsx
const maxRoundSize = Math.max(pool.length, 1);          // never let max drop below min
const roundSize    = Math.min(Math.max(1, size), maxRoundSize);
```

Then use `roundSize` everywhere it matters:

- `start()` slices with `roundSize`, not `size`
- `NumberField value={roundSize}` so blur reconciles to the real number
- the chip highlight compares against `roundSize`
- and the UI says so out loud when they differ:

```tsx
{pool.length > 0 && roundSize !== size && ` · round will be ${roundSize}`}
```

Your vocabulary quiz already does exactly this at `App.tsx:1913`:

```tsx
const count = Math.min(Math.max(1, requestedCount), Math.max(available, 1));
```

**Rule: when the bound is dynamic, store the request and derive the effective value.** Never
mutate state just to keep it inside a range that moved.

One more detail: `Math.max(pool.length, 1)` matters because an empty category would otherwise
give `min={1} max={0}` — an invalid range. The Start button is already disabled at zero, but
the input should still be well-formed.

---

## 10. How it is tested

`tests/cpnsQuiz.test.tsx` pins each rule (23 tests in that file) so a future edit cannot quietly break it:

| test | rule |
|---|---|
| uses a typed-in per-question time | `45` → badge shows `45s` |
| clamps a typed time that is too big | `9999` stays while typing, becomes `600` on blur, badge `600s` |
| clamps a typed time that is too small | `1` → `5` on blur |
| does not commit when the box is cleared | empty box keeps the previous `45`, not the minimum |
| clears the custom box when a preset is clicked | box empties, `30s` becomes `aria-pressed` |
| uses a typed-in whole-round time | `25` → badge `25:00` |
| `clampInt` × 3 | sandwich, decimal rounding, `NaN`/`Infinity` → min |
| uses a typed-in round size | `2` → header reads "of 2" |
| clamps a round size larger than the pool | `9999` → `3` on blur (mock bank has 3) |
| clamps a round size below one | `0` → `1` |
| clears the round-size box when a preset is clicked | box empties |
| re-clamps when a smaller category is chosen | request 10 + TWK → "round will be 1", header "of 1" |

The "too big" test deliberately asserts the draft is **unchanged while typing** and only
reconciled on blur — that is the behaviour most easy to regress.
