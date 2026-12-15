# Plan: Forge for students and researchers

December 2026. A plan, not built yet. Everything here stays free: the work runs in the browser or uses what
Forge's server already does. Only the AI model calls use quota.

## The idea in one line

**Forge: papers with real references, and study tools that check your work. Free, and a college can run it itself.**

We don't compete with ChatGPT and Claude on chatting: their models are better and their free plans are good.
We win where a chatbot gives text but a student needs a **finished, checked result**: a paper that cites real
sources in the right format, a report that passes the college's rules, flashcards that test what is in their
own notes.

## What Paper mode already does (we keep it, we don't rebuild it)

- Writes a paper from an idea and notes, with a team of agents (outline, writer, reviewer).
- References come only from Semantic Scholar or OpenAlex, never from the model.
- A reviewer scores the draft on six points and the weakest sections are rewritten.
- Integrity checks without a model: invented citations, numbers not in the notes, citation coverage.
- Figures drawn by Forge, every number checked against the notes.
- Journal and conference formats (IEEE, ACM, Springer LNCS, Elsevier and more), with page limits,
  abstract length and the AI-use note.
- PDF (forge-tex), Word, LaTeX with refs.bib, Open in Overleaf.

## Phase 1: Paper mode does what no chatbot does

Sizes: S = a day or two, M = about a week, L = more.

**Status (15 December 2026): built, not yet committed.** The reviewer score is now explained in plain words
on every finished paper (the score, what the band means, the six parts with bars, what is good and what to fix).
1 to 5 below are built: Your sources (PDF, .bib, pasted list, notes files, "only my sources"), Check my paper
(PDF, Word, LaTeX or pasted text), Slides, an A0 poster (PDF, LaTeX, Overleaf) and Viva practice from the
paper card, and the College project report format with IEEE, APA or Harvard references. Still open from 5: a
university's own format from its official document.

| # | What | Why it beats a chatbot | Reuses | Size |
|---|---|---|---|---|
| 1 | **Bring your own sources.** Upload PDFs (read in the browser), paste a reference list, or add a .bib file. Forge looks up each reference and uses the real ones. | Chatbots can't check a reference list. | paperVerify (reference check), Paper's notes | M |
| 2 | **Check my paper.** Upload or paste your own draft and get a report: every reference looked up (fake or wrong ones flagged), the venue's rules (page limit, abstract length, required sections), the integrity checks, and the reviewer's six scores with fixes. | Catches fake references and format mistakes before a teacher or journal does. | integrity.js, the reviewer, venues.js, paperVerify | M |
| 3 | **From paper to talk.** Slides and a poster (A0 or A1 PDF) made from the finished paper. | One click instead of starting again. | deck.js, the slide exports, figures.js | M |
| 4 | **Viva practice.** Questions about your own paper, with answers checked against it. | Practice on your work, not general questions. | quiz cards (cards.js) | S |
| 5 | **College formats.** A project report or thesis layout (front pages, certificate, acknowledgement, chapters, references) and APA, IEEE or Harvard citations for assignments. A university's own format only from its official document, which the student uploads. | Students lose marks on format. | venues.js, the Word export | M |

## Phase 2: Study mode (a fourth mode)

| # | What | Reuses | Size |
|---|---|---|---|
| 1 | **Upload notes, a PDF or slides** (read in the browser; slides through the file's own text), or paste text. | the upload from Phase 1 | M |
| 2 | **Summary, key points and "explain simply"** for each topic in the notes. | Agent mode's writing | S |
| 3 | **Flashcards and quizzes from the notes,** marked in the chat, each answer showing the line in the notes it came from. | quiz and flashcard cards | S |
| 4 | **Review schedule.** Cards you got wrong come back sooner; a "Today's review" list, saved with the chat. | chat storage | M |
| 5 | **Practice exam.** Timed, mixed questions, marks, and a list of weak topics. | quiz cards | M |
| 6 | **Study groups.** Share a set of cards with your team. | teams | S |

## Phase 3: for colleges (later)

The admin console, limits, guardrails and teams already cover most of it. Later: class presets, usage by class,
and a short "run Forge for your college" guide.

## What we won't do

- **General chat:** we can't win there.
- **Plagiarism or "AI-written" checks:** there is no free, reliable way, and a wrong result can hurt a student.
- **Image or video generation:** it costs money for every image.
- **Many half-finished modes:** one mode that is clearly the best beats five average ones.

## Limits to know

- Scanned PDFs (pictures of pages with no text) can't be read at first; that needs OCR, a later step.
- Writing quality still depends on the model. Forge's checks catch mistakes, but a stronger model writes better.
- Reference search uses Semantic Scholar and OpenAlex free limits; Forge already falls back from one to the other.

## Order

1. **Uploads** (Phase 1 #1), because Paper mode and Study mode both need them.
2. **Check my paper** (Phase 1 #2): the clearest "better than a chatbot" feature.
3. **Study mode** #1 to #4.
4. Then the rest of Phase 1 (#3, #4, #5) and Study mode #5 and #6.

Each step is tested with the Forge test model first. A test with a real model only with the owner's OK.

**Before starting:** the Code mode build test (builds 3 to 6 on Gemini) can run after Gemini's daily reset at
08:00 UTC on 15 December 2026.
