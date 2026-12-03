import { describe, expect, it } from 'vitest';
import {
  cpnsCategories, cpnsCountByCategory, cpnsQuestions, cpnsScoreable,
  hasCpnsBank, shuffleCpns, tkpScoreMap,
} from '@/lib/cpnsBank';

describe('CPNS question bank', () => {
  it('loads the extracted CSV from attached_assets/data', () => {
    expect(hasCpnsBank).toBe(true);
    expect(cpnsQuestions.length).toBeGreaterThan(1000);
  });

  it('parses every row into a usable question with choices', () => {
    for (const q of cpnsQuestions) {
      expect(q.question.trim().length).toBeGreaterThan(0);
      expect(q.choices.length).toBeGreaterThanOrEqual(2);
      // labels stay in A..E order with no duplicates
      const labels = q.choices.map((c) => c.label);
      expect(new Set(labels).size).toBe(labels.length);
      expect(labels).toEqual([...labels].sort());
      for (const c of q.choices) expect(c.text.trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps quoted commas intact rather than splitting them into extra columns', () => {
    // The CSV has 18 columns; a naive split(',') would corrupt these rows.
    const withComma = cpnsQuestions.filter((q) => q.question.includes(','));
    expect(withComma.length).toBeGreaterThan(0);
    for (const q of withComma.slice(0, 50)) {
<<<<<<< HEAD
      expect(q.id).toMatch(/^(tiu|tkp|twk|figural)-\d{5}$/);
=======
      expect(q.id).toMatch(/^(tiu|tkp|figural)-\d{5}$/);
>>>>>>> e328f058a01bcebadb1fe9c8434d3d32206df6ec
      expect(q.sourceFile).toMatch(/\.pdf$/i);
    }
  });

  it('never invents an answer key', () => {
    for (const q of cpnsQuestions) {
      expect(q.answer === '' || /^[A-E]$/.test(q.answer)).toBe(true);
      if (q.answer) {
        // a stated key must point at a choice that actually exists
        expect(q.choices.some((c) => c.label === q.answer)).toBe(true);
      }
    }
    expect(cpnsScoreable.length).toBeGreaterThan(0);
    expect(cpnsScoreable.length).toBeLessThan(cpnsQuestions.length);
  });

  it('exposes categories and per-category counts that add up', () => {
    expect(cpnsCategories).toContain('TIU');
    expect(cpnsCategories).toContain('TKP');
<<<<<<< HEAD
    expect(cpnsCategories).toContain('TWK');
=======
>>>>>>> e328f058a01bcebadb1fe9c8434d3d32206df6ec
    const counts = cpnsCountByCategory();
    const total = Object.values(counts).reduce((n, c) => n + c.total, 0);
    expect(total).toBe(cpnsQuestions.length);
    const scoreable = Object.values(counts).reduce((n, c) => n + c.scoreable, 0);
    expect(scoreable).toBe(cpnsScoreable.length);
  });

  it('reads TKP weights and ranking keys', () => {
    expect(tkpScoreMap('A=2,B=1,C=3,D=5,E=4')).toEqual({ A: 2, B: 1, C: 3, D: 5, E: 4 });
    expect(tkpScoreMap('')).toEqual({});
    const ranked = cpnsQuestions.filter((q) => q.answerRank);
    expect(ranked.length).toBeGreaterThan(0);
    for (const q of ranked) {
      expect(q.answerRank).toMatch(/^[A-E]{5}$/);
      // The best-ranked choice becomes the scorable answer — unless that choice
      // is absent from the text layer, in which case the key is dropped and flagged.
      if (q.choices.some((c) => c.label === q.answerRank[0])) {
        expect(q.answer).toBe(q.answerRank[0]);
      } else {
        expect(q.answer).toBe('');
        expect(q.reviewReason).toContain('answer_missing_option');
      }
    }
  });

  it('shuffles without losing or duplicating questions', () => {
    const sample = cpnsQuestions.slice(0, 40);
    const shuffled = shuffleCpns(sample);
    expect(shuffled).toHaveLength(sample.length);
    expect(new Set(shuffled.map((q) => q.id)).size).toBe(sample.length);
    expect(sample).toHaveLength(40); // original untouched
  });
});
