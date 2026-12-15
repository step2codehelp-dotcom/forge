// Paper mode's venue templates: each publisher's or conference's official LaTeX class or style file, its
// front matter (where the title, authors, abstract and keywords go), bibliography style, citation command,
// page limit, abstract length, anonymity, required sections and AI-use disclosure, and the guidelines the
// writer follows. Checked against the official author pages and template files in December 2026.
// IEEEtran, llncs, acmart and elsarticle ship with TeX Live, so paper.tex compiles on Overleaf as it is.
// The NeurIPS, ICML, ICLR and ACL style files and Springer Nature's sn-jnl class are not in TeX Live and
// state no licence that allows Forge to copy them, so paper.tex uses them when they sit next to it (the
// README says where to get them) and otherwise compiles as a plain article.

// The disclosure Forge pre-fills: the author checks it and makes it true before submitting.
export const AI_USE = 'The authors used Forge, an AI writing assistant, to draft and revise the text of this paper from the authors\' own notes and results, and to find related work on Semantic Scholar or OpenAlex. The authors reviewed and edited the content and take full responsibility for it.';

const VENUES = {
  article: {
    id: 'article', kind: 'article', name: 'Plain article', columns: 1, wpp: 600, pages: null, anonymous: false, cite: 'citep',
    abstractMax: 220, keywords: { label: 'Keywords', min: 4, max: 6 }, ai: 'comment', styles: true
  },
  // A student's project report or thesis: a title page, certificate, declaration and acknowledgement with
  // [bracketed] parts to fill in, then chapters. Colleges differ, so the README says to check their guidelines.
  report: {
    id: 'report', kind: 'report', name: 'College project report', columns: 1, wpp: 330, pages: null, anonymous: false, cite: 'citep',
    abstractMax: 300, abstractNote: 'At most one page: the problem, what you built or studied, how, and the main results.',
    keywords: { label: 'Keywords', min: 4, max: 6 }, styles: true, styleDefault: 'ieee',
    outlineNote: 'This is a college project report, so the sections are its chapters: "Introduction" (the problem, the objectives and the scope), "Literature Survey" (in place of "Related Work"), the method or system design, the implementation when something was built, the results and discussion, and "Conclusion and Future Work" last.',
    guidelines: ['write for an examiner: say plainly what was done and why, and explain each design choice.'],
    pagesNote: 'Your college or university sets the format (margins, font, spacing, the certificate\'s wording): check its project report guidelines.',
    ai: 'declaration', aiNote: 'Many colleges ask you to say how you used AI tools; Forge added a line to the Declaration.'
  },
  arxiv: {
    id: 'arxiv', kind: 'article', name: 'arXiv preprint', columns: 1, wpp: 600, pages: null, anonymous: false, cite: 'citep', styles: true,
    abstractMax: 250, abstractNote: 'arXiv shows the abstract outside the paper (at most 1,920 characters), so write it as plain text.',
    keywords: { label: 'Keywords', min: 4, max: 6 }, ai: 'comment',
    official: 'https://info.arxiv.org/help/submit_tex.html'
  },
  'ieee-conf': {
    id: 'ieee-conf', kind: 'ieee', name: 'IEEE conference', columns: 2, wpp: 950, pages: null, anonymous: false, cite: 'cite',
    abstractMax: 250, abstractNote: 'One paragraph with no abbreviations, footnotes, references or equations.',
    keywords: { label: 'Index Terms', min: 3, max: 5 },
    guidelines: ['define every abbreviation at its first use in the text.', 'refer to figures as "Fig. N".'],
    pagesNote: 'Each IEEE conference sets its own page limit and review rules: check the call for papers.',
    ai: 'ack', aiNote: 'IEEE asks you to disclose AI-generated content in the Acknowledgment: the AI system, the sections and the extent.',
    official: 'https://conferences.ieeeauthorcenter.ieee.org/write-your-paper/'
  },
  'ieee-journal': {
    id: 'ieee-journal', kind: 'ieee', journal: true, name: 'IEEE journal (Transactions)', columns: 2, wpp: 1000, pages: null, anonymous: false, cite: 'cite',
    abstractMax: 250, abstractNote: 'One paragraph with no abbreviations, footnotes, references or equations.',
    keywords: { label: 'Index Terms', min: 3, max: 5 },
    guidelines: ['define every abbreviation at its first use in the text.', 'refer to figures as "Fig. N".'],
    pagesNote: 'Each IEEE journal sets its own length rules: check its information for authors.',
    ai: 'ack', aiNote: 'IEEE asks you to disclose AI-generated content in the Acknowledgment: the AI system, the sections and the extent.',
    official: 'https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/'
  },
  lncs: {
    id: 'lncs', kind: 'lncs', name: 'Springer LNCS (proceedings)', columns: 1, wpp: 430, pages: null, anonymous: false, cite: 'cite',
    abstractMax: 250, abstractNote: 'Between 150 and 250 words.', keywords: { label: 'Keywords', min: 3, max: 6 },
    pagesNote: 'Each conference sets its own page limit: check the call for papers.',
    ai: 'comment', aiNote: 'Springer Nature asks for an AI Use Declaration at the end of the paper; check what your conference asks.',
    official: 'https://www.overleaf.com/latex/templates/springer-lecture-notes-in-computer-science/kzwwpvhwnvfj'
  },
  'springer-nature': {
    id: 'springer-nature', kind: 'sn', name: 'Springer Nature journal', columns: 1, wpp: 480, pages: null, anonymous: false, cite: 'cite',
    abstractMax: 250, keywords: { label: 'Keywords', min: 4, max: 6 },
    files: [{ name: 'sn-jnl.cls and the sn-*.bst files', from: 'the official Springer Nature LaTeX template', url: 'https://www.springernature.com/gp/authors/campaigns/latex-author-support' }],
    guidelines: ['write the Methods so they say exactly what was done; the journal\'s declarations are filled in by the author.'],
    pagesNote: 'Each journal sets its own length rules: check its submission guidelines.',
    ai: 'declarations', aiNote: 'Springer Nature asks for an AI Use Declaration at the end of the paper.',
    official: 'https://www.overleaf.com/latex/templates/springer-nature-latex-template/gsvvftmrppwq'
  },
  acm: {
    id: 'acm', kind: 'acm', name: 'ACM conference (acmart)', columns: 2, wpp: 950, pages: null, anonymous: true, cite: 'cite',
    abstractMax: 250, keywords: { label: 'Keywords', min: 4, max: 6 },
    guidelines: ['every figure needs a text description for readers who can\'t see it; Forge adds one from the caption.'],
    pagesNote: 'Each ACM conference sets its own page limit and review rules: check the call for papers.',
    ai: 'comment', aiNote: 'ACM\'s authorship policy changed in 2025; check your venue\'s call for papers for what to disclose about AI use.',
    official: 'https://www.acm.org/publications/proceedings-template'
  },
  elsevier: {
    id: 'elsevier', kind: 'elsevier', name: 'Elsevier journal (elsarticle)', columns: 1, wpp: 480, pages: null, anonymous: false, cite: 'cite',
    abstractMax: 250, keywords: { label: 'Keywords', min: 4, max: 6 }, highlights: true,
    pagesNote: 'Each journal\'s Guide for Authors sets the abstract length, keywords and reference style.',
    ai: 'elsevier', aiNote: 'Elsevier requires a declaration of generative AI use in its own section just before the references.',
    official: 'https://www.elsevier.com/researcher/author/policies-and-guidelines/latex-instructions'
  },
  neurips: {
    id: 'neurips', kind: 'neurips', name: 'NeurIPS 2026', columns: 1, wpp: 680, pages: 9, anonymous: true, cite: 'citep',
    abstractMax: 200, abstractNote: 'One paragraph.', keywords: null, sty: 'neurips_2026',
    files: [{ name: 'neurips_2026.sty and checklist.tex', from: 'the NeurIPS 2026 style files', url: 'https://media.neurips.cc/Conferences/NeurIPS2026/Formatting_Instructions_For_NeurIPS_2026.zip' }],
    guidelines: ['the main text has at most 9 pages including figures and tables; references, appendices and the paper checklist don\'t count.', 'no acknowledgements in the submitted version.'],
    ai: 'comment', aiNote: 'NeurIPS asks you to describe LLM use only when it is an important or original part of the method; the paper checklist has a question on it.',
    official: 'https://neurips.cc/Conferences/2026/CallForPapers', overleaf: 'https://www.overleaf.com/latex/templates/formatting-instructions-for-neurips-2026/bjdwqfdkyftc'
  },
  icml: {
    id: 'icml', kind: 'icml', name: 'ICML 2027', columns: 2, wpp: 850, pages: 8, anonymous: true, cite: 'citep',
    abstractMax: 160, abstractNote: 'One paragraph, ideally 4 to 6 sentences.', keywords: { label: 'Keywords', min: 3, max: 6 }, sty: 'icml2027',
    files: [{ name: 'icml2027.sty and icml2027.bst', from: 'the ICML 2027 style files', url: 'https://media.icml.cc/Conferences/ICML2027/styles/icml2027.zip' }],
    extraSections: [{ name: 'Impact Statement', goal: 'The potential broader impact of the work, as ICML requires. It doesn\'t count toward the page limit.' }],
    guidelines: ['the main body has at most 8 pages; references, the appendix and the Impact Statement don\'t count.'],
    ai: 'section', aiTitle: 'AI Disclosure Statement', aiNote: 'ICML requires an AI Disclosure Statement, unnumbered, before the references.',
    official: 'https://icml.cc/Conferences/2027/AuthorInstructions'
  },
  iclr: {
    id: 'iclr', kind: 'iclr', name: 'ICLR 2027', columns: 1, wpp: 680, pages: 9, anonymous: true, cite: 'citep',
    abstractMax: 200, abstractNote: 'One paragraph.', keywords: null, sty: 'iclr2027_conference',
    files: [{ name: 'iclr2027_conference.sty and iclr2027_conference.bst', from: 'the ICLR 2027 template', url: 'https://github.com/ICLR/Master-Template/tree/master/iclr2027' }],
    guidelines: ['the main text has at most 9 pages at submission; references, appendices and the statements don\'t count. A longer paper is rejected without review.'],
    ai: 'section', aiTitle: 'AI Use Statement', aiNote: 'ICLR requires a section disclosing AI use, and the same in the submission form.',
    official: 'https://iclr.cc/Conferences/2027/AuthorGuidelines'
  },
  acl: {
    id: 'acl', kind: 'acl', name: 'ACL, EMNLP or NAACL (ARR)', columns: 2, wpp: 820, pages: 8, anonymous: true, cite: 'citep',
    abstractMax: 200, abstractNote: 'At most 200 words.', keywords: null, sty: 'acl',
    files: [{ name: 'acl.sty and acl_natbib.bst', from: 'the official ACL style files', url: 'https://github.com/acl-org/acl-style-files' }],
    extraSections: [{ name: 'Limitations', goal: 'The limitations of the work. ACL requires this section (a paper without it is rejected without review); it doesn\'t count toward the page limit.' }],
    guidelines: ['a long paper has at most 8 pages (a short paper 4); Limitations, references and appendices don\'t count.'],
    ai: 'comment', aiNote: 'ACL asks you to disclose AI writing help in the Responsible NLP Checklist, with details in the Acknowledgements of the final version.',
    official: 'https://acl-org.github.io/ACLPUB/formatting.html'
  }
};
export const VENUE_ORDER = ['article', 'report', 'arxiv', 'ieee-conf', 'ieee-journal', 'lncs', 'springer-nature', 'acm', 'elsevier', 'neurips', 'icml', 'iclr', 'acl'];
export const venueOf = id => VENUES[id] || VENUES.article;

/** The venue a request names ("for NeurIPS", "IEEE format", "Elsevier journal"), or null. */
export function detectVenue(text) {
  const t = String(text || '');
  const rules = [
    ['neurips', /\bNeur ?IPS\b|\bNIPS\b/i], ['icml', /\bICML\b/], ['iclr', /\bICLR\b/],
    ['acl', /\b(ACL|EMNLP|NAACL|EACL|AACL)\b|ACL Rolling Review/],
    // Before IEEE: "a project report in IEEE format" is a report with IEEE references.
    ['report', /\b(project|internship|seminar|lab) report\b|\b(thesis|dissertation) (report|format|template)\b|\b(write|draft|prepare|make)\b[^.\n]{0,25}\b(thesis|dissertation)\b/i],
    ['ieee-journal', /\bIEEE\s+(Trans(actions)?|Access|journal)\b|\bIEEE\b[^.\n]{0,40}\bjournal\b/i], ['ieee-conf', /\bIEEE(tran)?\b/i],
    ['acm', /\bACM\b|\bacmart\b|\bSIG(CHI|MOD|IR|KDD|GRAPH|COMM|CSE|PLAN)\b/i],
    ['elsevier', /\bElsevier\b|\belsarticle\b/i],
    ['springer-nature', /\bSpringer Nature\b|\bSpringer\b[^.\n]{0,30}\bjournal\b|\bsn-jnl\b/i], ['lncs', /\bLNCS\b|Lecture Notes in Computer Science|\bSpringer\b|\bllncs\b/i],
    ['arxiv', /\b(for|on|to) arXiv\b|\barXiv (preprint|paper|submission)\b/i]
  ];
  const hit = rules.find(([, re]) => re.test(t));
  return hit ? hit[0] : null;
}
/** A page limit the request names ("8 pages", "a 6-page paper"), or null. */
export function pagesFrom(text) {
  const m = /\b(\d{1,2})[- ]pages?\b/i.exec(String(text || ''));
  const n = m ? +m[1] : 0;
  return n >= 2 && n <= 40 ? n : null;
}
/** The venue for a new paper: the one the author picked, else the one the request names, else a plain article. */
export function pickVenue(picked, text) {
  return picked && picked !== 'auto' && VENUES[picked] ? picked : detectVenue(text) || 'article';
}
// Reference styles for the formats that leave it to the author (a plain article, arXiv, a college report).
// Conferences and journals have their own, so the picker hides there.
export const STYLES = {
  ieee: { name: 'IEEE (numbered)', guide: 'cite a work as [@key] where it is used ("as shown in [@key]"); the references are numbered in the order they are first cited.' },
  apa: { name: 'APA 7 (author, year)', guide: 'put each citation at the end of its clause as [@key]. Forge writes it as (Author, Year), so never also name the authors just before it.' },
  harvard: { name: 'Harvard (author, year)', guide: 'put each citation at the end of its clause as [@key]. Forge writes it as (Author, Year), so never also name the authors just before it.' }
};
export const STYLE_ORDER = ['ieee', 'apa', 'harvard'];
/** The reference style a request names ("APA style", "Harvard referencing", "IEEE references"), or null. */
export function detectStyle(text) {
  const t = String(text || '');
  if (/\bAPA\b/.test(t)) return 'apa';
  if (/\bHarvard\b/.test(t)) return 'harvard';
  if (/\bIEEE\b[^.\n]{0,30}\b(style|referenc|citation|citing)/i.test(t) || /\bnumbered (references|citations)\b/i.test(t)) return 'ieee';
  return null;
}
/** The paper's venue, with the page limit and the reference style the author asked for, if any. */
export function venueFor(P) {
  let v = venueOf(P && P.venue);
  if (P && P.pages) v = Object.assign({}, v, { pages: P.pages });
  const style = v.styles ? (P && STYLES[P.style] ? P.style : v.styleDefault) : null;
  return style ? Object.assign({}, v, { style: style, guidelines: (v.guidelines || []).concat([STYLES[style].guide]) }) : v;
}
// A stand-in for Springer Nature's sn-jnl.cls, sent only when Forge makes the preview PDF (forge-tex): the
// official class can't be included, and paper.tex can't compile without it. Never put in the LaTeX ZIP.
const SN_STAND_IN = String.raw`% Forge preview stand-in for sn-jnl.cls. NOT Springer Nature's class: it only lets Forge show a
% preview of a paper written for it. Submit with the official class.
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{sn-jnl}[2026/12/13 Forge preview stand-in]
\DeclareOption*{}
\ProcessOptions\relax
\LoadClass[10pt]{article}
\RequirePackage[a4paper,text={33pc,51pc},centering]{geometry}
\RequirePackage[numbers,sort&compress]{natbib}
\RequirePackage{amsmath,amssymb}
\AtBeginDocument{\bibliographystyle{unsrtnat}}
\newcommand\fnm[1]{#1}\newcommand\sur[1]{#1}\newcommand\orgdiv[1]{#1}\newcommand\orgname[1]{#1}\newcommand\orgaddress[1]{#1}
\newcommand\street[1]{#1}\newcommand\city[1]{#1}\newcommand\postcode[1]{#1}\newcommand\state[1]{#1}\newcommand\country[1]{#1}
\def\sn@authors{}\def\sn@affils{}\def\sn@emails{}\def\sn@abstract{}\def\sn@keywords{}
\renewcommand\author{\@ifstar\sn@author\sn@author}
\newcommand\sn@author[2][]{\ifx\sn@authors\@empty\else\g@addto@macro\sn@authors{, }\fi\g@addto@macro\sn@authors{#2\textsuperscript{#1}}}
\newcommand\affil{\@ifstar\sn@affil\sn@affil}
\newcommand\sn@affil[2][]{\g@addto@macro\sn@affils{\par\textsuperscript{#1}#2}}
\newcommand\email[1]{\g@addto@macro\sn@emails{#1 }}
\renewcommand\abstract[1]{\gdef\sn@abstract{#1}}
\newcommand\keywords[1]{\gdef\sn@keywords{#1}}
\newcommand\backmatter{}
\renewcommand\maketitle{\begin{flushleft}{\LARGE\bfseries\@title\par}\vskip 1em{\large\sn@authors\par}\vskip .5em
  {\small\sn@affils\par\ifx\sn@emails\@empty\else E-mail: \sn@emails\par\fi}\end{flushleft}\vskip 1em
  \noindent{\bfseries Abstract.} \sn@abstract\par\vskip .5em\noindent{\bfseries Keywords:} \sn@keywords\par\vskip 1.5em}
`;
/**
 * Extra files Forge sends with paper.tex and refs.bib to make the preview PDF, and whether the preview's layout
 * is the venue's own. Venues whose official files Forge can't include use a stand-in or a plain layout.
 */
export function previewFiles(v) {
  return { files: v.kind === 'sn' ? { 'sn-jnl.cls': SN_STAND_IN } : {}, exact: !v.files };
}
/** README.md for the LaTeX ZIP: how to open it on Overleaf and what this venue still needs from the author. */
/** The README of the LaTeX ZIP; `free` are cited papers with a free PDF (linked, not copied). */
export function readme(v, warnings, free) {
  const lines = ['# Your paper', '', 'Made with Forge Paper mode, in the ' + v.name + ' format.', '',
    '## Open it on Overleaf', '', '1. On overleaf.com choose New Project, then Upload Project, and upload this ZIP.', '2. Compile paper.tex with pdfLaTeX.'];
  if (v.files) {
    lines.push('', '## Add the official ' + v.name + ' files', '',
      'Forge can\'t include them. Download ' + v.files.map(f => f.name + ' from ' + f.from + ': ' + f.url).join('; ') + '.',
      v.kind === 'sn' ? 'Put them next to paper.tex: it needs sn-jnl.cls to compile.'
        : 'Put them next to paper.tex. Until then paper.tex compiles as a plain article, so the layout and page count are not final.');
    if (v.overleaf) lines.push('Or open the official template on Overleaf (' + v.overleaf + ') and upload paper.tex and refs.bib into it.');
  }
  lines.push('', '## Before you submit', '',
    '- Read every section and check every reference: you are the author.',
    v.anonymous ? '- This version is anonymous for review. Add the authors only in the final version.' : '- Fill in the author names and affiliations.',
    v.aiNote ? '- AI use: ' + v.aiNote + ' Forge added a statement for you to check.' : '',
    v.kind === 'acm' ? '- Add your CCS concepts from https://dl.acm.org/ccs where paper.tex says so.' : '',
    v.kind === 'neurips' ? '- Answer the NeurIPS paper checklist (checklist.tex). A paper without it is rejected without review.' : '',
    v.kind === 'elsevier' ? '- Elsevier asks for the highlights as a separate file when you submit; they are also in paper.tex.' : '',
    v.kind === 'sn' || v.kind === 'elsevier' || v.kind === 'lncs' ? '- Fill in the declarations at the end of paper.tex.' : '',
    v.kind === 'report' ? '- Fill in the title page, the certificate, the declaration and the acknowledgement: every [bracketed] part. Add your college\'s logo where paper.tex says so.' : '',
    v.style ? '- References: ' + STYLES[v.style].name + ' style (' + (v.style === 'ieee' ? 'IEEEtranN' : v.style === 'apa' ? 'apalike, close to APA 7' : 'agsm') + '). Check your college\'s or journal\'s exact rules.' : '',
    v.pagesNote ? '- ' + v.pagesNote : '',
    v.official ? '- Author guidelines: ' + v.official : '');
  if (warnings && warnings.length) lines.push('', '## Check these first', '', ...warnings.map(w => '- ' + w));
  if (free && free.length) {
    lines.push('', '## Free copies of the cited papers', '', 'Open-access or arXiv copies, numbered as in the paper. Forge links to them; it doesn\'t copy them.', '',
      ...free.map(r => '- ' + (r.n ? '[' + r.n + '] ' : '') + r.title + ' (' + r.year + '): ' + r.pdf));
  }
  return lines.filter(l => l !== '').join('\n').replace(/\n(#+ )/g, '\n\n$1').replace(/(#+ [^\n]+)\n/g, '$1\n\n') + '\n';
}
