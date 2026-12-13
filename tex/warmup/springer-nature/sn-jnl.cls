% Forge preview stand-in for sn-jnl.cls. NOT Springer Nature's class: it only lets Forge show a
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
