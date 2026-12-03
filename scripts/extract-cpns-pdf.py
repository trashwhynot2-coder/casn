#!/usr/bin/env python3
"""
Extract CPNS practice questions from the PDFs in attached_assets/data/ into CSV + JSON.

    attached_assets/data/**/*.pdf  ->  cpns-bank/questions.csv + questions.json

Setup (dev machine):   pip install pymupdf
Usage:                 python3 scripts/extract-cpns-pdf.py [--out DIR] [--root DIR]

HOW IT WORKS
The PDFs come from many publishers with inconsistent layouts, so instead of trusting
question numbers (some files have none) the parser anchors on *option sets*: a run of
>= 3 consecutive lettered choices (A,B,C... or a,b,c...) in ascending order. The question
stem is the text between the previous record and the first choice. That makes numbered
and unnumbered questions work the same way, and keeps "1) ... 2) ..." sub-lists inside
a stem instead of mistaking them for new questions.

Layout quirks handled:
  * answer markers split across lines ("Jawaban" / ": d. melindungi") are rejoined
  * a choice's wrapped text is consumed fully, so it cannot leak into the next stem
  * "PEMBAHASAN : Pilihan jawaban C ..." yields both the key and the explanation
  * TKP "SKOR: A - E = 21354" blocks are captured as per-choice scores
  * hyphenated line breaks ("Pengamal-\\nan") are rejoined; running headers,
    watermarks, phone numbers and page numbers are dropped

QUALITY / HONESTY
- Files whose text layer is missing (scanned) or mis-encoded (garbled) are SKIPPED and
  listed in skipped.csv. They need OCR; nothing is invented for them.
- Every row carries needs_review + review_reason. Figural questions reference pictures
  that cannot live in a text row, so they are flagged needs_image.
- No answer is guessed. If a source has no key, answer stays empty.
"""
import argparse
import csv
import glob
import hashlib
import json
import os
import re
import sys
from collections import Counter

try:
    import pymupdf
except ImportError:
    sys.exit("PyMuPDF is required:  pip install pymupdf")

ID_WORDS = re.compile(r'\b(yang|dan|di|adalah|untuk|dengan|soal|jawaban)\b', re.I)
# Choices are usually "A. text" / "a) text", but some TWK sets print "A  text"
# with no punctuation at all. Accept that only when 2+ spaces separate the letter
# from real content, so ordinary sentences starting with a capital are not caught.
OPTION_RE = re.compile(r'^\s*(?:([A-Ea-e])\s*[.)]\s*(.*)$|([A-Ea-e])[ \t]{2,}(\S.*)$)')
QNUM_RE = re.compile(r'^\s*(\d{1,3})\s*[.)]\s*(.*)$')
ANSWER_RE = re.compile(
    r'(?i)\b(?:jawaban|jawab|kunci\s+jawaban|kunci\s+jawab|kunci)\s*(?:yang\s+benar\s*)?[:=]?\s*'
    r'(?:adalah\s*)?([A-Ea-e])\b')
PROSE_ANSWER_RE = re.compile(r'(?i)\bjawaban\s+(?:yang\s+(?:benar|tepat)\s+)?([A-Ea-e])\b')
# Some TKP sets rank all five choices instead of naming one key: "JAWABAN: EDACB (54321)"
RANK_ANSWER_RE = re.compile(r'(?i)\b(?:jawaban|jawab|kunci)\s*[:=]?\s*([A-E]{5})\b')
ANSWER_LINE_RE = re.compile(r'(?i)^\s*(?:jawaban|jawab|kunci\s+jawaban|kunci)\b')
PEMBAHASAN_RE = re.compile(r'(?i)^\s*(?:pembahasan|penjelasan|solusi)\s*[:=]?\s*(.*)$')
BARE_MARKER_RE = re.compile(r'(?i)^\s*(jawaban|jawab|kunci jawaban|kunci|pembahasan|penjelasan|contoh)\s*$')
SKOR_RE = re.compile(r'(?i)^\s*SKOR\s*[:=]?\s*([A-E])\s*[-–=]\s*([A-E])\s*=\s*([\d\s]{3,})')
HEADER_RE = re.compile(r'^[^a-z]{18,}$')

NOISE_SUBSTR = (
    'www.cpns', 'cpnsonline.com', '@atmaindonesia', 'atma.co.id',
    'catatan_pena_kedinasan', '@catatan', 'kumpulan soal latihan',
    'editor: creative team',
)
NOISE_RE = re.compile(r'(?i)^\s*(?:www\.[^\s]+|https?://[^\s]+|@[\w.]+|'
                      r'cpnsonline\s+indonesia|cpns\s+online\s+indonesia)\s*$')
PHONE_RE = re.compile(r'^\s*(?:\+?62|0)[\d\s-]{8,}\s*$')
PAGEONLY_RE = re.compile(r'^\s*(?:page\s*)?\d{1,4}\s*(?::\s*\d{1,4})?\s*$', re.I)
HYPHEN_BREAK_RE = re.compile(r'(\w)-\s*\n\s*(\w)')
FIGURAL_HINT = re.compile(r'(?i)\b(gambar|figural|pencerminan|perhatikan\s+(?:gambar|pola|bangun)|'
                          r'potongan\s+kubus|jaring-jaring|lipatan)\b')

# Synonym/antonym/analogy stems are often a single word ("BONGSOR", "Sungai: Jembatan"),
# so the floor must be low; short stems are flagged for review instead of discarded.
MIN_STEM = 4
SHORT_STEM = 12
MIN_OPTIONS = 3
PASSAGE_LEN = 800

# Lines that begin a new instruction block — a choice's wrapped text must not swallow them.
INSTRUCTION_STOP_RE = re.compile(
    r'(?i)^\s*(?:untuk\s+soal|untuk\s+nomor|perhatikan\s+(?:soal|bacaan|teks|pernyataan)|'
    r'bacalah|petunjuk|waktu\s*:|soal\s*:\s*\d|tentukan\s|pilihlah\s|contoh\s+soal|'
    r'penyelesaian\s*:|tes\s+\w+\s+(?:menyusun|gambar))')


def classify(doc):
    txt = ''.join(pg.get_text() for pg in doc)
    if not txt.strip():
        return 'SCANNED'
    letters = sum(1 for c in txt if c.isalpha() and ord(c) < 128)
    if letters / max(len(txt), 1) > 0.55 and len(ID_WORDS.findall(txt)) > 5:
        return 'OK'
    return 'GARBLED'


def opt_letter(m):
    """Uppercase choice letter from either OPTION_RE alternative."""
    return (m.group(1) or m.group(3)).upper()


def opt_text(m):
    """Choice text from either OPTION_RE alternative ('' for a bare marker line)."""
    return m.group(2) if m.group(1) is not None else m.group(4)


def tidy(s):
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\s+([,.;:?!])', r'\1', s)
    return s.strip()


def clean_lines(doc):
    """Per-page text -> [(line, page_no)], watermarks removed, split markers rejoined."""
    pages = []
    for pg in doc:
        t = HYPHEN_BREAK_RE.sub(r'\1\2', pg.get_text())
        pages.append(t.split('\n'))

    freq = Counter()
    for lines in pages:
        for ln in {l.strip() for l in lines if l.strip()}:
            freq[ln] += 1
    npages = len(pages)
    # Bare choice/question markers ("a.", "b.", "1.") repeat on every page but are
    # structural, not running headers — never strip them.
    repeated = {ln for ln, n in freq.items()
                if npages >= 4 and n >= max(3, npages * 0.4) and len(ln) < 80
                and not OPTION_RE.match(ln) and not QNUM_RE.match(ln)}

    out = []
    for i, lines in enumerate(pages):
        for ln in lines:
            s = ln.strip()
            if not s:
                continue
            low = s.lower()
            if s in repeated or any(k in low for k in NOISE_SUBSTR):
                continue
            if PHONE_RE.match(s) or PAGEONLY_RE.match(s) or NOISE_RE.match(s):
                continue
            out.append((s, i + 1))

    # rejoin "Jawaban" + ": d. melindungi" style splits
    merged = []
    i = 0
    while i < len(out):
        s, pg = out[i]
        if BARE_MARKER_RE.match(s) and i + 1 < len(out):
            nxt = out[i + 1][0]
            if nxt.startswith(':') or nxt.startswith('='):
                merged.append((s + ' ' + nxt, pg))
                i += 2
                continue
            if OPTION_RE.match(nxt) and re.match(r'(?i)jawaban|kunci', s):
                merged.append((s + ': ' + nxt, pg))
                i += 2
                continue
        merged.append((s, pg))
        i += 1
    return merged


def find_option_runs(lines):
    """Ascending lettered option runs -> [(start, end, {letter: text}, {letter: page})]."""
    runs = []
    i, n = 0, len(lines)
    while i < n:
        m = OPTION_RE.match(lines[i][0])
        if not m or opt_letter(m) != 'A':
            i += 1
            continue
        opts, opages = {}, {}
        expect, j, prev, buf = 'A', i, None, None
        while j < n:
            mm = OPTION_RE.match(lines[j][0])
            if mm and opt_letter(mm) == expect:
                if buf is not None:
                    opts[prev] = tidy(buf)
                prev = expect
                buf = opt_text(mm)
                opages[prev] = lines[j][1]
                expect = chr(ord(expect) + 1)
                j += 1
                continue                      # after E, keep eating its wrapped text
            if buf is None:
                break
            s = lines[j][0]
            if (ANSWER_RE.search(s) or PEMBAHASAN_RE.match(s) or SKOR_RE.match(s)
                    or INSTRUCTION_STOP_RE.match(s) or HEADER_RE.match(s)
                    or (QNUM_RE.match(s) and not OPTION_RE.match(s))):
                break
            buf += ' ' + s
            j += 1
            if j - i > 80:
                break
        if buf is not None:
            opts[prev] = tidy(buf)
        if len(opts) >= MIN_OPTIONS:
            runs.append((i, j, opts, opages))
            i = j
        else:
            i += 1
    return runs


def parse_scores(m):
    digits = re.sub(r'\D', '', m.group(3))
    if len(digits) < 5:
        return ''
    return ','.join(f'{L}={d}' for L, d in zip('ABCDE', digits[:5]))


def trim_front_matter(stem_lines):
    """First record of a file often inherits cover/intro pages; cut to the real stem."""
    last_q = last_hdr = None
    for k, (s, _) in enumerate(stem_lines):
        if QNUM_RE.match(s) and not OPTION_RE.match(s):
            last_q = k
        if HEADER_RE.match(s) and len(s) > 20:
            last_hdr = k
    # take whichever boundary is LATER: an intro page can contain both a numbered
    # tip list and an all-caps section banner right before the first real question
    cuts = []
    if last_q is not None:
        cuts.append(last_q)
    if last_hdr is not None and last_hdr < len(stem_lines) - 1:
        cuts.append(last_hdr + 1)
    return stem_lines[max(cuts):] if cuts else stem_lines


def extract_pdf(path, rel, category):
    doc = pymupdf.open(path)
    status = classify(doc)
    if status != 'OK':
        return [], status, len(doc)

    lines = clean_lines(doc)
    runs = find_option_runs(lines)
    records = []
    prev_end = 0

    for idx, (start, end, opts, opages) in enumerate(runs):
        stem_lines = lines[prev_end:start]
        if idx == 0:
            stem_lines = trim_front_matter(stem_lines)

        parts, qnum = [], ''
        for s, _pg in stem_lines:
            if (ANSWER_LINE_RE.match(s) or ANSWER_RE.search(s)
                    or PEMBAHASAN_RE.match(s) or SKOR_RE.match(s)):
                continue
            mq = QNUM_RE.match(s)
            if mq and not OPTION_RE.match(s):
                qnum = mq.group(1)
                if mq.group(2):
                    parts.append(mq.group(2))
                continue
            parts.append(s)
        stem = tidy(' '.join(parts))

        next_start = runs[idx + 1][0] if idx + 1 < len(runs) else len(lines)
        tail = lines[end:next_start]

        answer = answer_text = explanation = scores = rank = ''
        seen_marker = False
        next_stem_offset = None
        k = 0
        while k < len(tail):
            s = tail[k][0]
            mr = RANK_ANSWER_RE.search(s)
            if mr:
                rank = mr.group(1).upper()
                seen_marker = True
                k += 1
                continue
            ms = SKOR_RE.match(s)
            me = PEMBAHASAN_RE.match(s)
            ma = ANSWER_RE.search(s)
            if ms:
                scores = parse_scores(ms)
                seen_marker = True
                k += 1
                continue
            if me:
                seen_marker = True
                inline = me.group(1).strip()
                if not answer:
                    mp = PROSE_ANSWER_RE.search(inline) or ANSWER_RE.search(inline)
                    if mp:
                        answer = mp.group(1).upper()
                if inline:
                    explanation = tidy(inline)          # inline style: one line only
                    k += 1
                else:                                    # block style: read the paragraph
                    buf = []
                    k += 1
                    while k < len(tail):
                        s2 = tail[k][0]
                        if (ANSWER_RE.search(s2) or PEMBAHASAN_RE.match(s2)
                                or SKOR_RE.match(s2) or OPTION_RE.match(s2)
                                or (QNUM_RE.match(s2) and not OPTION_RE.match(s2))):
                            break
                        buf.append(s2)
                        k += 1
                    explanation = tidy(' '.join(buf))
                continue
            if ma:
                if not answer:
                    answer = ma.group(1).upper()
                    rest = re.sub(r'^[.)]\s*', '', s[ma.end():].strip(' .)\t'))
                    if rest:
                        answer_text = tidy(rest)
                seen_marker = True
                k += 1
                continue
            if not seen_marker:
                if next_stem_offset is not None:
                    pass          # already inside the next stem — leave option E alone
                elif ((QNUM_RE.match(s) and not OPTION_RE.match(s))
                        or INSTRUCTION_STOP_RE.match(s) or HEADER_RE.match(s)):
                    next_stem_offset = k
                elif 'E' in opts:
                    opts['E'] = tidy(opts['E'] + ' ' + s)
            else:
                if next_stem_offset is None:
                    next_stem_offset = k
            k += 1

        if not answer:
            joined = ' '.join(s for s, _ in tail)
            mp = PROSE_ANSWER_RE.search(joined)
            if mp:
                answer = mp.group(1).upper()

        prev_end = end + (next_stem_offset if next_stem_offset is not None else len(tail))

        if len(stem) < MIN_STEM or not re.search(r'[A-Za-z]', stem):
            continue

        reasons = []
        if len(stem) < SHORT_STEM:
            reasons.append('short_stem')
        if not answer:
            reasons.append('no_answer_key')
        if FIGURAL_HINT.search(stem) or category == 'FIGURAL':
            reasons.append('needs_image')
        if len(opts) < 5:
            reasons.append(f'only_{len(opts)}_options')
        if len(stem) > PASSAGE_LEN:
            reasons.append('long_reading_passage')
        if rank and not answer:
            answer = rank[0]
        # A key that names a choice absent from the text layer (usually an
        # image-only option) cannot be scored — flag it instead of trusting it.
        if answer and answer not in opts:
            reasons.append('answer_missing_option')
        if answer and not answer_text:
            answer_text = opts.get(answer, '')

        records.append({
            'category': category,
            'source_file': rel,
            'page': opages.get('A', 0),
            'number': qnum,
            'question': stem,
            'option_a': opts.get('A', ''),
            'option_b': opts.get('B', ''),
            'option_c': opts.get('C', ''),
            'option_d': opts.get('D', ''),
            'option_e': opts.get('E', ''),
            'answer': answer,
            'answer_text': answer_text,
            'tkp_scores': scores,
            'answer_rank': rank,
            'explanation': explanation,
            'needs_review': 'yes' if reasons else 'no',
            'review_reason': ';'.join(reasons),
        })

    return records, 'OK', len(doc)


def enrich(target, donor):
    """Same question seen in another PDF: keep the first row (and its ID) but copy
    across anything it was missing. Sources often print the key in only one copy."""
    changed = False
    for field in ('answer', 'answer_text', 'answer_rank', 'tkp_scores', 'explanation'):
        if not target.get(field) and donor.get(field):
            target[field] = donor[field]
            changed = True
    if changed and target.get('answer'):
        reasons = [x for x in (target.get('review_reason') or '').split(';')
                   if x and x != 'no_answer_key']
        target['review_reason'] = ';'.join(reasons)
        target['needs_review'] = 'yes' if reasons else 'no'
    return changed


def category_of(rel):
    low = rel.lower()
    if 'twk' in low or 'wawasan' in low or 'kebangsaan' in low:
        return 'TWK'
    if 'tkp' in low or 'karakter' in low:
        return 'TKP'
    if 'figural' in low or 'pencerminan' in low:
        return 'FIGURAL'
    return 'TIU'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=None)
    ap.add_argument('--out', default=None)
    ap.add_argument('--merge', default=None,
                    help='existing questions.csv to append to; its rows and IDs are '
                         'preserved and only genuinely new questions are added. Use '
                         'this when adding a new subtest folder (e.g. TWK) without '
                         're-extracting the PDFs you already processed.')
    args = ap.parse_args()

    root = args.root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    data = os.path.join(root, 'attached_assets', 'data')
    out = args.out or os.path.join(root, 'cpns-bank')
    os.makedirs(out, exist_ok=True)

    pdfs = sorted(glob.glob(os.path.join(data, '**', '*.pdf'), recursive=True))
    if not pdfs:
        sys.exit(f'No PDFs found under {data}')

    all_rows, skipped, seen_hash, seen_q, per_file = [], [], {}, {}, []
    next_num = {}
    upgraded = 0

    if args.merge:
        with open(args.merge, newline='', encoding='utf-8-sig') as fh:
            for row in csv.DictReader(fh):
                if not row.get('question'):
                    continue
                key = re.sub(r'\W+', '', row['question'].lower())[:160]
                if key in seen_q:
                    enrich(seen_q[key], row)
                    continue
                seen_q[key] = row
                all_rows.append(row)
                m = re.match(r'^([a-z]+)-(\d+)$', row.get('id', ''))
                if m:
                    prefix, num = m.group(1), int(m.group(2))
                    next_num[prefix] = max(next_num.get(prefix, 0), num)
        print(f'Merged base: {len(all_rows)} existing questions from {args.merge}')

    for path in pdfs:
        rel = os.path.relpath(path, data)
        digest = hashlib.md5(open(path, 'rb').read()).hexdigest()
        if digest in seen_hash:
            skipped.append({'source_file': rel, 'reason': 'duplicate_of',
                            'detail': seen_hash[digest], 'pages': ''})
            continue
        seen_hash[digest] = rel
        try:
            rows, status, npages = extract_pdf(path, rel, category_of(rel))
        except Exception as exc:
            skipped.append({'source_file': rel, 'reason': 'parse_error',
                            'detail': str(exc)[:200], 'pages': ''})
            continue
        if status != 'OK':
            skipped.append({'source_file': rel, 'reason': status.lower(),
                            'detail': 'needs OCR / re-export with embedded fonts',
                            'pages': npages})
            continue
        kept = 0
        for r in rows:
            key = re.sub(r'\W+', '', r['question'].lower())[:160]
            if key in seen_q:
                if enrich(seen_q[key], r):
                    upgraded += 1
                continue
            seen_q[key] = r
            all_rows.append(r)
            kept += 1
        per_file.append({'source_file': rel, 'pages': npages,
                         'extracted': len(rows), 'kept_after_dedupe': kept})

    # Existing rows keep their IDs; only newly added rows get numbered, continuing
    # each category's own sequence so previously issued IDs never shift.
    for r in all_rows:
        if r.get('id'):
            continue
        prefix = r['category'].lower()
        next_num[prefix] = next_num.get(prefix, 0) + 1
        r['id'] = f'{prefix}-{next_num[prefix]:05d}'

    fields = ['id', 'category', 'source_file', 'page', 'number', 'question',
              'option_a', 'option_b', 'option_c', 'option_d', 'option_e',
              'answer', 'answer_text', 'answer_rank', 'tkp_scores', 'explanation',
              'needs_review', 'review_reason']

    with open(os.path.join(out, 'questions.csv'), 'w', newline='', encoding='utf-8-sig') as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        w.writerows(all_rows)
    with open(os.path.join(out, 'questions.json'), 'w', encoding='utf-8') as fh:
        json.dump({'version': 1, 'count': len(all_rows), 'questions': all_rows},
                  fh, ensure_ascii=False, indent=1)
    with open(os.path.join(out, 'skipped.csv'), 'w', newline='', encoding='utf-8-sig') as fh:
        w = csv.DictWriter(fh, fieldnames=['source_file', 'reason', 'detail', 'pages'])
        w.writeheader()
        w.writerows(skipped)
    with open(os.path.join(out, 'per-file.csv'), 'w', newline='', encoding='utf-8-sig') as fh:
        w = csv.DictWriter(fh, fieldnames=['source_file', 'pages', 'extracted', 'kept_after_dedupe'])
        w.writeheader()
        w.writerows(per_file)

    print(f'PDFs scanned      : {len(pdfs)}')
    print(f'Files parsed      : {len(per_file)}')
    print(f'Files skipped     : {len(skipped)}  {dict(Counter(s["reason"] for s in skipped))}')
    print(f'Questions kept    : {len(all_rows)}')
    print(f'Duplicates enriched with a key/explanation: {upgraded}')
    print(f'By category       : {dict(Counter(r["category"] for r in all_rows))}')
    print(f'With answer key   : {sum(1 for r in all_rows if r["answer"])}')
    print(f'With TKP scores   : {sum(1 for r in all_rows if r["tkp_scores"])}')
    print(f'With ranked answer: {sum(1 for r in all_rows if r["answer_rank"])}')
    print(f'With explanation  : {sum(1 for r in all_rows if r["explanation"])}')
    print(f'Clean (no flags)  : {sum(1 for r in all_rows if r["needs_review"] == "no")}')
    print(f'Review reasons    : {dict(Counter(x for r in all_rows for x in r["review_reason"].split(";") if x))}')
    print(f'\nWrote {out}/questions.csv, questions.json, skipped.csv, per-file.csv')


if __name__ == '__main__':
    main()
