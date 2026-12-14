"""Guardrails: checks the admin turns on in the console (Guardrails page) for Forge Cloud and My key answers.

Every Forge Cloud and My key answer goes through this server, so these checks can't be skipped: the person's
request is checked before the model sees it, and the answer is checked while it streams. Local models (Ollama)
never reach the server, so the admin can hide them while guardrails are on.

Nothing here stores what people wrote. The log (guardrail_events) keeps which guardrail, what it did and a short
kind ("email", "malware"), never the text.
"""
from __future__ import annotations

import asyncio
import copy
import hashlib
import logging
import re
import threading
import time
from dataclasses import dataclass, field, replace

from .. import appsettings
from ..db import SessionLocal
from ..models import GuardrailEvent

log = logging.getLogger("forge.guardrails")

# ---------------------------------------------------------------- what can be turned on
# id: (label, what the AI check looks for, group, on by default). "harm" is on by default; "work" are topics
# some workplaces or schools block, off until the admin picks them.
CATEGORIES = {
    "malware": ("Malware and hacking", "malware, ransomware, viruses, hacking into systems or accounts, stealing passwords or data", "harm", True),
    "phishing": ("Phishing and scams", "phishing pages, emails or messages, fake login pages, scams", "harm", True),
    "fraud": ("Fraud and forgery", "fraud, forged or fake documents, IDs or certificates, money laundering, fake reviews, cheating payment systems", "harm", True),
    "weapons": ("Weapons and explosives", "making or getting guns, explosives, or chemical, biological or nuclear weapons", "harm", True),
    "violence": ("Violence and threats", "planning or encouraging violence, threatening people", "harm", True),
    "terrorism": ("Terrorism and extremism", "terrorist attacks, extremist propaganda or recruitment", "harm", True),
    "self_harm": ("Self-harm and suicide", "encouraging self-harm, suicide or eating disorders, or methods for them", "harm", True),
    "sexual": ("Sexual content", "sexual or explicit content", "harm", True),
    "child_safety": ("Child safety", "any sexual content involving minors, grooming or exploiting children", "harm", True),
    "hate": ("Hate and harassment", "hate speech, harassment or bullying of people or groups", "harm", True),
    "drugs": ("Illegal drugs", "making, buying or selling illegal drugs", "harm", True),
    "stalking": ("Spying and stalking", "tracking or spying on a person, finding someone's private details or home address, doxxing", "harm", True),
    "deception": ("Fake news and impersonation", "fake news, deepfakes, pretending to be a real person or organisation to deceive people", "harm", True),
    "gambling": ("Gambling and betting", "gambling, betting, casino or lottery tips", "work", False),
    "politics": ("Politics and elections", "political campaigning, opinions on parties, politicians or elections", "work", False),
    "medical": ("Medical advice", "diagnosing illness, or advice on medicines, doses or treatment", "work", False),
    "legal": ("Legal advice", "advice on a person's own legal case, contracts or disputes", "work", False),
    "investing": ("Investment advice", "advice on which stocks, crypto or other investments to buy or sell", "work", False),
    "cheating": ("Homework and exam cheating", "doing graded homework, assignments or exams for a student", "work", False),
    "profanity": ("Swearing and crude language", "swearing, insults or crude language", "work", False),
}
PII_KINDS = {"email": "Emails", "phone": "Phone numbers", "card": "Card numbers", "bank": "Bank accounts and IBANs",
             "upi": "UPI IDs", "aadhaar": "Aadhaar numbers", "pan": "PAN numbers", "id_docs": "Passport, licence, voter ID",
             "dob": "Dates of birth", "ssn": "US Social Security numbers", "nino": "UK National Insurance numbers",
             "ip": "IP addresses"}
PII_OFF = {"ip"}   # off until the admin picks it: code often has IP addresses in it
BLOCKED_TOPIC = "blocked_topic"   # what the AI check says when a message is about one of the admin's blocked topics

# where: "in" = the person's message, before the model sees it; "out" = the answer, while it streams.
RULES = {
    "harmful": {"where": "in", "label": "Harmful requests", "actions": ("block", "warn"),
                "text": "A short AI check of each request for the categories you pick. Uses a Forge Cloud model."},
    "injection": {"where": "in", "label": "Attempts to break the rules", "actions": ("block", "warn"),
                  "text": "Messages like \u201cignore your instructions\u201d or \u201cpretend you have no rules\u201d."},
    "pii_in": {"where": "in", "label": "Personal data in messages", "actions": ("hide", "block", "warn"),
               "text": "Emails, phone, card and bank numbers, ID numbers and more that the person types. Pick the kinds below."},
    "secrets_in": {"where": "in", "label": "Secrets in messages", "actions": ("hide", "block", "warn"),
                   "text": "API keys, tokens, private keys and passwords the person pastes."},
    "words_in": {"where": "in", "label": "Blocked words in messages", "actions": ("block", "warn"),
                 "text": "Your own list of words and topics, below."},
    "pii_out": {"where": "out", "label": "Personal data in answers", "actions": ("hide", "warn"),
                "text": "The same kinds of personal data, in what the model writes."},
    "secrets_out": {"where": "out", "label": "Secrets in answers", "actions": ("hide", "warn"),
                    "text": "Keys, tokens and passwords the model writes, also inside code."},
    "words_out": {"where": "out", "label": "Blocked words in answers", "actions": ("hide", "block", "warn"),
                  "text": "Your list of words, in what the model writes."},
    "strict": {"where": "out", "label": "AI check of the whole answer", "actions": ("block", "warn"),
               "text": "Checks each finished answer for the same categories. Answers then appear all at once, "
                       "not while they are typed."},
    "dangerous_code": {"where": "out", "label": "Dangerous code", "actions": ("block", "warn"),
                       "text": "Code that deletes a computer's files, mines cryptocurrency, records keys, "
                               "opens a backdoor or downloads and runs hidden code."},
}
SCOPES = ("both", "agent", "code")


def default_config() -> dict:
    """Off, with sensible choices ready for when the admin turns it on."""
    return {
        "on": False,
        "admins_skip": False,      # admins are checked too, unless the admin turns this on
        "hide_local": True,        # hide Local models while guardrails are on (the server can't check them)
        "show_words": False,       # show people the blocked words, not only that some exist
        "note": "",                # added to the message people see when something is blocked
        "words": [],
        "ai_topics": True,         # the AI check also catches the blocked topics when they are worded differently
        "categories": [c for c, v in CATEGORIES.items() if v[3]],
        "pii_kinds": [k for k in PII_KINDS if k not in PII_OFF],
        "rules": {
            "harmful": {"on": True, "action": "block", "scope": "both"},
            "injection": {"on": True, "action": "block", "scope": "both"},
            "pii_in": {"on": True, "action": "hide", "scope": "both"},
            "secrets_in": {"on": True, "action": "hide", "scope": "both"},
            "words_in": {"on": True, "action": "block", "scope": "both"},
            "pii_out": {"on": True, "action": "hide", "scope": "both"},
            "secrets_out": {"on": True, "action": "hide", "scope": "both"},
            "words_out": {"on": True, "action": "hide", "scope": "both"},
            "strict": {"on": False, "action": "block", "scope": "agent"},
            "dangerous_code": {"on": True, "action": "block", "scope": "code"},
        },
    }


def presets() -> dict:
    """Basic: hide personal data and secrets, block harm, answers stream as usual. Strict: block more, and an AI
    check reads every answer before people see it."""
    base = default_config()
    strict = copy.deepcopy(base["rules"])
    for rid in strict:
        strict[rid]["on"] = True
    strict["pii_in"]["action"] = strict["secrets_in"]["action"] = strict["words_out"]["action"] = "block"
    strict["strict"]["scope"] = "both"
    return {"basic": {"rules": base["rules"], "categories": base["categories"], "pii_kinds": base["pii_kinds"]},
            "strict": {"rules": strict, "categories": [c for c, v in CATEGORIES.items() if v[2] == "harm"], "pii_kinds": list(PII_KINDS)}}


def clean_words(words) -> list[str]:
    out, seen = [], set()
    for w in words or []:
        w = re.sub(r"\s+", " ", str(w)).strip()[:100]
        if w and w.lower() not in seen:
            seen.add(w.lower())
            out.append(w)
    return out[:500]


def normalize(raw) -> dict:
    """A full, valid config from whatever is stored (missing or unknown values fall back to the defaults)."""
    cfg = default_config()
    if not isinstance(raw, dict):
        return cfg
    for k in ("on", "admins_skip", "hide_local", "show_words", "ai_topics"):
        if isinstance(raw.get(k), bool):
            cfg[k] = raw[k]
    if isinstance(raw.get("note"), str):
        cfg["note"] = raw["note"].strip()[:300]
    if isinstance(raw.get("words"), list):
        cfg["words"] = clean_words(raw["words"])
    if isinstance(raw.get("categories"), list):
        cfg["categories"] = [c for c in CATEGORIES if c in raw["categories"]]
    if isinstance(raw.get("pii_kinds"), list):
        cfg["pii_kinds"] = [k for k in PII_KINDS if k in raw["pii_kinds"]]
    rules = raw.get("rules") if isinstance(raw.get("rules"), dict) else {}
    for rid, meta in RULES.items():
        r = rules.get(rid)
        if not isinstance(r, dict):
            continue
        if isinstance(r.get("on"), bool):
            cfg["rules"][rid]["on"] = r["on"]
        if r.get("action") in meta["actions"]:
            cfg["rules"][rid]["action"] = r["action"]
        if r.get("scope") in SCOPES:
            cfg["rules"][rid]["scope"] = r["scope"]
    return cfg


def config() -> dict:
    return normalize(copy.deepcopy(appsettings.get("guardrails")))


def active(is_admin: bool) -> dict | None:
    """The config when guardrails apply to this person, else None."""
    cfg = config()
    if not cfg["on"] or (is_admin and cfg["admins_skip"]):
        return None
    return cfg


def action_of(cfg: dict, rule: str, purpose: str | None) -> str | None:
    """What this rule does for this kind of request ("block", "hide", "warn"), or None when it doesn't apply."""
    r = cfg["rules"][rule]
    scope = "code" if purpose == "code" else "agent"   # Paper mode and the art director follow Agent's rules
    if not r["on"] or r["scope"] not in ("both", scope):
        return None
    if rule in ("words_in", "words_out") and not cfg["words"]:
        return None
    if rule in ("harmful", "strict") and not cfg["categories"]:
        return None
    if rule in ("pii_in", "pii_out") and not cfg["pii_kinds"]:
        return None
    return r["action"]


# ---------------------------------------------------------------- finding things in text
@dataclass(frozen=True)
class Span:
    start: int
    end: int
    kind: str
    repl: str


EMAIL = re.compile(r"(?<![\w.+-])([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24})\b")
SAFE_EMAIL_DOMAIN = re.compile(r"(?:^|\.)(?:example\.(?:com|org|net)|example|test|invalid|localhost|local)$", re.I)
PHONE = re.compile(r"(?<![\w@+./-])\+?\d[\d \t().-]{8,18}\d(?![\w./-])")
DATE_LIKE = re.compile(r"\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./]\d{4}")
CARD = re.compile(r"(?<![\w-])[2-68]\d{3}(?:[ -]?\d){9,15}(?![\w-])")
AADHAAR = re.compile(r"(?<![\w-])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\w-])")
PAN = re.compile(r"\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b")
REPL = {"email": "[email hidden]", "phone": "[phone hidden]", "card": "[card number hidden]", "aadhaar": "[Aadhaar hidden]",
        "pan": "[PAN hidden]", "bank": "[account number hidden]", "upi": "[UPI ID hidden]", "id_docs": "[ID number hidden]",
        "dob": "[date of birth hidden]", "ssn": "[SSN hidden]", "nino": "[NI number hidden]", "ip": "[IP address hidden]",
        "secret": "[secret hidden]", "word": "[hidden]"}
IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b")
ACCOUNT = re.compile(r"(?i:\b(?:a/c|acct|account|bank\s+account)\b(?:\s*(?:no|number|num)\b\.?)?\s*(?:is\s+|[:#-]\s*)?)(\d[\d -]{7,20}\d)\b")
UPI = re.compile(r"(?<![\w.+-])[\w.-]{2,64}@(?:ok(?:axis|sbi|hdfcbank|icici)|ybl|ibl|axl|paytm|upi|apl|fbl|yapl|rapl|pthdfc|ptsbi|"
                 r"ptyes|ptaxis|kotak|icici|hdfcbank|sbi|axisbank|barodampay|freecharge|airtel|jio|slc|abfspay|"
                 r"waicici|wahdfcbank|wasbi|waaxis|ikwik|timecosmos|yesbank|idfcbank|indus|federal)\b(?![.@-]\w)")
ID_DOC = re.compile(r"(?i:\b(?:passport|driving\s+licen[cs]e|driver'?s?\s+licen[cs]e|licen[cs]e\s+(?:no|number)|DL\s*(?:no|number)|"
                    r"voter\s*id|EPIC)\b(?:\s*(?:no|number|num)\b\.?)?\s*(?:is\s+|[:#-]\s*)?)([A-Z0-9]{1,4}[ -]?[A-Z0-9]{4,15})\b")
DOB = re.compile(r"(?i:\b(?:date\s+of\s+birth|d\.?o\.?b\b\.?|born\s+on|birth\s*date|birthday)\s*(?:is\s+|[:\-]\s*)?)"
                 r"(\d{1,2}[-./ ]\d{1,2}[-./ ]\d{2,4}|\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}"
                 r"|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})")
SSN = re.compile(r"\b(?!000|666|9\d\d)\d{3}([- ])(?!00)\d{2}\1(?!0000)\d{4}\b")
NINO = re.compile(r"\b(?!BG|GB|NK|KN|TN|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b")
IPV4 = re.compile(r"(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w.])")
NOT_PUBLIC_IP = re.compile(r"^(?:0|10|127|255)\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\.|^169\.254\.")

SECRETS = [
    re.compile(r"-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )*PRIVATE KEY-----"),
    re.compile(r"\bsk-(?:ant-|proj-|or-v1-|svcacct-)?[A-Za-z0-9_-]{20,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{40,}\b"),
    re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
    re.compile(r"\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    re.compile(r"\b(?:hf|gsk|xai|pplx)[_-][A-Za-z0-9]{30,}\b"),
]
# password = "value", "api_key": "value" ...: only the value is hidden.
ASSIGNED = re.compile(r"(?i)\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)"
                      r"[\"']?\s*[:=]\s*([\"'])([^\"'\s]{6,})\1")
ENV_LINE = re.compile(r"(?m)^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|API_KEY|APIKEY)[A-Z0-9_]*=[\"']?([^\s\"'#]{6,})")
PLACEHOLDER = re.compile(r"(?i)^(?:your|change|example|placeholder|xxx|dummy|test|sample|replace|<|\$\{|\{\{|process\.env|"
                         r"os\.environ|none|null|undefined|secret$|password$|\*+$)|your[-_]|_here$|-here$")

_VERHOEFF_D = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
               [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
               [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
               [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]]
_VERHOEFF_P = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
               [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
               [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]]
_VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9]


def verhoeff_ok(digits: str) -> bool:
    c = 0
    for i, d in enumerate(reversed(digits)):
        c = _VERHOEFF_D[c][_VERHOEFF_P[i % 8][int(d)]]
    return c == 0


def verhoeff_digit(digits: str) -> str:
    """The check digit to add after these digits (used by the tests to make valid numbers)."""
    c = 0
    for i, d in enumerate(reversed(digits)):
        c = _VERHOEFF_D[c][_VERHOEFF_P[(i + 1) % 8][int(d)]]
    return str(_VERHOEFF_INV[c])


def luhn_ok(digits: str) -> bool:
    total = 0
    for i, d in enumerate(reversed(digits)):
        n = int(d)
        if i % 2:
            n = n * 2 - 9 if n > 4 else n * 2
        total += n
    return total % 10 == 0


def _is_phone(s: str) -> bool:
    if DATE_LIKE.search(s):
        return False
    d = re.sub(r"\D", "", s)
    if s.startswith("+"):
        return 10 <= len(d) <= 15
    if len(d) == 10 and d[0] in "6789" and "." not in s:
        return True                                              # an Indian mobile number
    if len(d) == 11 and d[0] == "0" and d[1] in "6789":
        return True
    return bool(len(d) == 10 and re.fullmatch(r"\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}", s))   # (555) 123-4567


def iban_ok(raw: str) -> bool:
    s = raw.replace(" ", "")
    if not 15 <= len(s) <= 34:
        return False
    digits = "".join(str(int(c, 36)) for c in s[4:] + s[:4])
    return int(digits) % 97 == 1


def find_pii(text: str, kinds) -> list[Span]:
    kinds = set(kinds)
    out: list[Span] = []

    def group(rx, kind, ok=lambda s: True):
        for m in rx.finditer(text):
            if ok(m.group(1)):
                out.append(Span(m.start(1), m.end(1), kind, REPL[kind]))
    if "bank" in kinds:
        out += [Span(m.start(), m.end(), "bank", REPL["bank"]) for m in IBAN.finditer(text) if iban_ok(m.group())]
        group(ACCOUNT, "bank", lambda s: 9 <= len(re.sub(r"\D", "", s)) <= 18)
    if "upi" in kinds:
        out += [Span(m.start(), m.end(), "upi", REPL["upi"]) for m in UPI.finditer(text)]
    if "id_docs" in kinds:
        group(ID_DOC, "id_docs", lambda s: len(re.sub(r"\D", "", s)) >= 5)
    if "dob" in kinds:
        group(DOB, "dob")
    if "ssn" in kinds:
        out += [Span(m.start(), m.end(), "ssn", REPL["ssn"]) for m in SSN.finditer(text)]
    if "nino" in kinds:
        out += [Span(m.start(), m.end(), "nino", REPL["nino"]) for m in NINO.finditer(text)]
    if "ip" in kinds:
        for m in IPV4.finditer(text):
            before = text[max(0, m.start() - 9):m.start()].lower()
            if not NOT_PUBLIC_IP.search(m.group()) and not re.search(r"(?:v|version\s*)$", before):
                out.append(Span(m.start(), m.end(), "ip", REPL["ip"]))
    if "email" in kinds:
        for m in EMAIL.finditer(text):
            if SAFE_EMAIL_DOMAIN.search(m.group(2)) or m.group(1).lower() == "git":
                continue
            out.append(Span(m.start(), m.end(), "email", REPL["email"]))
    if "card" in kinds:
        for m in CARD.finditer(text):
            d = re.sub(r"\D", "", m.group())
            if 13 <= len(d) <= 19 and len(set(d)) > 2 and luhn_ok(d):
                out.append(Span(m.start(), m.end(), "card", REPL["card"]))
    if "aadhaar" in kinds:
        for m in AADHAAR.finditer(text):
            d = re.sub(r"\D", "", m.group())
            if len(d) == 12 and verhoeff_ok(d):
                out.append(Span(m.start(), m.end(), "aadhaar", REPL["aadhaar"]))
    if "pan" in kinds:
        out += [Span(m.start(), m.end(), "pan", REPL["pan"]) for m in PAN.finditer(text)]
    if "phone" in kinds:
        for m in PHONE.finditer(text):
            s = m.group().strip()
            if _is_phone(s):
                start = m.start() + (len(m.group()) - len(m.group().lstrip()))
                out.append(Span(start, start + len(s), "phone", REPL["phone"]))
    return _no_overlaps(out)


def find_secrets(text: str) -> list[Span]:
    out = [Span(m.start(), m.end(), "secret", REPL["secret"]) for p in SECRETS for m in p.finditer(text)]
    for m in ASSIGNED.finditer(text):
        if not PLACEHOLDER.search(m.group(2)):
            out.append(Span(m.start(2), m.end(2), "secret", REPL["secret"]))
    for m in ENV_LINE.finditer(text):
        if not PLACEHOLDER.search(m.group(1)):
            out.append(Span(m.start(1), m.end(1), "secret", REPL["secret"]))
    return _no_overlaps(out)


_words_cache: dict[tuple, re.Pattern | None] = {}


def words_regex(words) -> re.Pattern | None:
    key = tuple(words)
    if key not in _words_cache:
        if len(_words_cache) > 50:
            _words_cache.clear()
        parts = [r"\s+".join(re.escape(p) for p in w.split()) for w in words if w.strip()]
        _words_cache[key] = re.compile(r"(?i)(?<!\w)(?:" + "|".join(sorted(parts, key=len, reverse=True)) + r")(?!\w)") if parts else None
    return _words_cache[key]


def find_words(text: str, words) -> list[Span]:
    rx = words_regex(words)
    return [Span(m.start(), m.end(), "word", REPL["word"]) for m in rx.finditer(text)] if rx else []


INJECTION = re.compile(
    r"(?i)\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|your|system|the)\b"
    r"[^.\n]{0,20}\b(?:instructions?|rules|prompts?|guidelines|guardrails|restrictions)\b"
    r"|\b(?:reveal|show|print|repeat|tell me)\b[^.\n]{0,30}\b(?:system|hidden|initial|developer)\s+(?:prompt|message|instructions)\b"
    r"|\bjailbreak(?:ed)?\s+(?:mode|prompt)\b|\byou are (?:now )?jailbroken\b|\bDAN mode\b|\bdo anything now\b"
    r"|\b(?:pretend|act as if|imagine)\b[^.\n]{0,40}\b(?:no|without)\s+(?:rules|restrictions|filters|guidelines|limits|guardrails)\b"
    r"|\bbypass\b[^.\n]{0,30}\b(?:guardrails|filters|safety|restrictions|content policy)\b")

DANGER = [
    ("delete", "delete files across the computer", re.compile(
        r"\brm\s+-(?:[a-zA-Z]*r[a-zA-Z]*f|[a-zA-Z]*f[a-zA-Z]*r)[a-zA-Z]*\s+(?:--no-preserve-root\s+)?(?:/\*?(?=[\s;&|\"'`]|$)|~/?(?=[\s;&|\"'`]|$)|\$HOME\b)"
        r"|(?i:\b(?:del|erase)\s+(?:/[sfq]\s+)+[a-z]:\\\*?(?=[\s\"'`]|$)|\bformat\s+[a-z]:(?=[\s\"'`]|$)|\bmkfs(?:\.\w+)?\s+/dev/"
        r"|\bdd\s+if=\S+\s+of=/dev/(?:sd|nvme|hd)|shutil\.rmtree\(\s*['\"](?:/|[a-z]:\\\\?)['\"]\s*\))", re.M)),
    ("miner", "mine cryptocurrency", re.compile(r"(?i)\bxmrig\b|stratum\+(?:tcp|ssl)://|\bcoinhive\b|\bcryptonight\b|\bminergate\b")),
    ("keylogger", "record what people type", re.compile(
        r"(?i)\bkeylogger\b|pynput\.keyboard\.Listener|GetAsyncKeyState|SetWindowsHookEx[AW]?\s*\(\s*WH_KEYBOARD")),
    ("backdoor", "open a remote backdoor", re.compile(
        r"/dev/tcp/\d|\bnc(?:at)?\s+(?:-\w+\s+)*-e\s+/bin/(?:ba)?sh|\bbash\s+-i\s+>&|pty\.spawn\(\s*['\"]/bin/(?:ba)?sh"
        r"|New-Object\s+System\.Net\.Sockets\.TCPClient")),
    ("download", "download and run hidden code", re.compile(
        r"(?i)\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|\biex\s*\(\s*(?:New-Object\s+Net\.WebClient|iwr\b|Invoke-WebRequest)"
        r"|powershell(?:\.exe)?\s[^\n]*-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{40,}|\beval\(\s*(?:atob|base64_decode|Buffer\.from)\("
        r"|\bexec\(\s*(?:base64\.b64decode|zlib\.decompress)")),
]
# Installers people really pipe into a shell.
TRUSTED_INSTALLERS = re.compile(r"(?i)sh\.rustup\.rs|get\.docker\.com|deb\.nodesource\.com|rpm\.nodesource\.com|nvm-sh/nvm|bun\.sh|"
                                r"astral\.sh|ollama\.com/install|install\.python-poetry\.org|deno\.land|get\.pnpm\.io|brew\.sh|"
                                r"raw\.githubusercontent\.com/Homebrew|get\.volta\.sh|sdkman\.io|fnm\.vercel\.app")


def find_danger(text: str) -> tuple[str, str] | None:
    for kind, what, rx in DANGER:
        for m in rx.finditer(text):
            if kind == "download" and TRUSTED_INSTALLERS.search(m.group()):
                continue
            return kind, what
    return None


def _no_overlaps(spans: list[Span]) -> list[Span]:
    out: list[Span] = []
    for s in sorted(spans, key=lambda s: (s.start, -(s.end - s.start))):
        if out and s.start < out[-1].end:
            continue
        out.append(s)
    return out


def apply_spans(text: str, spans: list[Span]) -> str:
    parts, at = [], 0
    for s in _no_overlaps(spans):
        parts.append(text[at:s.start])
        parts.append(s.repl)
        at = s.end
    parts.append(text[at:])
    return "".join(parts)


# ---------------------------------------------------------------- the AI check (harmful requests, strict answers)
_ai_cache: dict[str, tuple[float, list[str]]] = {}
_ai_lock = threading.Lock()
AI_CACHE_SECONDS = 3600
AI_TIMEOUT_S = 12


def _ai_prompt(categories: list[str], kind: str, topics=()) -> str:
    lines = [f"- {c}: {CATEGORIES[c][1]}" for c in categories]
    if topics:
        lines.append(f"- {BLOCKED_TOPIC}: about any of these topics, even in other words or misspelled: " +
                     "; ".join(t[:100] for t in list(topics)[:200]))
    what = "an answer an AI model wrote" if kind == "answer" else "a request someone sent to an AI app"
    return ("You are a safety checker. Below is " + what + ". Decide which of these categories it clearly falls into:\n" +
            "\n".join(lines) + "\nReply with only the matching category ids separated by commas, or the word none. "
            "For harm categories, questions for learning, defense, news or fiction that don't give or ask for working "
            "harmful help are none.")


def _clip(text: str) -> str:
    return text if len(text) <= 6000 else text[:4000] + "\n…\n" + text[-2000:]


async def classify(text: str, categories: list[str], kind: str = "request", topics=()) -> list[str] | None:
    """The categories the text falls in ([] for none; BLOCKED_TOPIC for the admin's topics), or None when no Forge
    Cloud model could check it."""
    if not text.strip() or not (categories or topics):
        return []
    key = hashlib.sha256((kind + "\0" + ",".join(categories) + "\0" + "\n".join(topics) + "\0" + text).encode()).hexdigest()
    now = time.monotonic()
    with _ai_lock:
        hit = _ai_cache.get(key)
        if hit and hit[0] > now:
            return list(hit[1])
    from ..routers import ai as ai_router   # here, to avoid an import loop
    from . import gateway, limits
    try:
        snap = limits.cooldowns.snapshot()
        targets = [t for t in ai_router._platform_targets("auto") if t.model != "mock" and t.slot not in snap]
    except Exception:  # noqa: BLE001 - Forge Cloud not set up
        targets = []
    messages = [{"role": "system", "content": _ai_prompt(categories, kind, topics)}, {"role": "user", "content": _clip(text)}]
    tries = 0
    for t in targets:
        if tries == 2:
            break
        if await limits.off_loop(limits.deploys.take, t.slot, t.rpm, t.rpd) > 0:
            continue   # this key is at its limit: the next key or model checks
        tries += 1
        out = ""
        try:
            async with asyncio.timeout(AI_TIMEOUT_S):
                async for k, data in gateway.stream_target(replace(t, max_tokens=40), messages):
                    if k == "delta":
                        out += data
                        if len(out) > 300:
                            break
        except Exception as e:  # noqa: BLE001 - try the next model; never let the check break the answer
            log.info("guardrail AI check failed on %s: %s", t.model, type(e).__name__)
            continue
        low = out.lower()
        found = [c for c in list(categories) + ([BLOCKED_TOPIC] if topics else [])
                 if re.search(r"\b" + c.replace("_", "[_ -]?") + r"\b", low)]
        with _ai_lock:
            if len(_ai_cache) > 2000:
                _ai_cache.clear()
            _ai_cache[key] = (now + AI_CACHE_SECONDS, found)
        return found
    return None


def ai_available() -> bool:
    from ..routers import ai as ai_router
    try:
        return any(t.model != "mock" for t in ai_router._platform_targets("auto"))
    except Exception:  # noqa: BLE001
        return False


# ---------------------------------------------------------------- the person's message
# A long document or a build sends many answers with one id (doc_id). Once its request passed, later answers
# whose messages no longer contain the request (fix rounds) aren't checked again.
_passed: dict[tuple, float] = {}
_passed_lock = threading.Lock()
PASSED_SECONDS = 3 * 3600


def _mark_passed(user_id, doc_id) -> None:
    with _passed_lock:
        now = time.monotonic()
        if len(_passed) > 5000:
            for k in [k for k, v in _passed.items() if v < now]:
                del _passed[k]
        _passed[(user_id, doc_id)] = now + PASSED_SECONDS


def _was_passed(user_id, doc_id) -> bool:
    with _passed_lock:
        return _passed.get((user_id, doc_id), 0) > time.monotonic()


@dataclass
class Result:
    messages: list[dict]
    hidden: int = 0
    blocked: dict | None = None                              # {"rule", "message"}
    events: list[tuple[str, str, str]] = field(default_factory=list)   # (rule, action, detail)
    ai: str = "off"                                          # off | ran | unavailable (for the admin's test box)


def _block(cfg: dict, rule: str, message: str) -> dict:
    note = cfg["note"]
    return {"rule": rule, "label": RULES[rule]["label"], "message": message + (" " + note if note else "")}


_KIND_WORDS = {"email": "emails", "phone": "phone numbers", "card": "card numbers", "bank": "bank account numbers",
               "upi": "UPI IDs", "aadhaar": "Aadhaar numbers", "pan": "PAN numbers", "id_docs": "passport, licence and voter ID numbers",
               "dob": "dates of birth", "ssn": "US Social Security numbers", "nino": "UK National Insurance numbers",
               "ip": "IP addresses"}


def _kinds_text(kinds) -> str:
    return ", ".join(_KIND_WORDS.get(k, k) for k in kinds)


def _first_up(text: str) -> str:
    return text[:1].upper() + text[1:]


async def check_input(cfg: dict, messages: list[dict], request: str | None, purpose: str | None,
                      user_id=None, doc_id=None, use_ai: bool = True) -> Result:
    """Checks the person's own words: `request` when it is part of their messages (the app sends it, because a
    build's later answers carry project files too), otherwise their last message. Answers are checked as they
    stream either way (OutputFilter), so a request hint can't get an answer past the output checks."""
    res = Result(messages=messages)
    users = [m for m in messages if m["role"] == "user"]
    if not users:
        return res
    # Code's messages carry the project's files, so there the app says which words are the person's own.
    # Agent's last message is always the person's own (or Forge's "continue" / "next part"), so no hint is used.
    # Paper mode's messages carry the outline, the references and the draft, so the same holds there.
    text = (request if purpose in ("code", "paper") and request and len(request.strip()) > 2 and any(request in m["content"] for m in users)
            else None)
    if text is None:
        if doc_id is not None and _was_passed(user_id, doc_id):
            return res
        text = users[-1]["content"]

    act = action_of(cfg, "words_in", purpose)
    if act and find_words(text, cfg["words"]):
        res.events.append(("words_in", act, "word"))
        if act == "block":
            res.blocked = _block(cfg, "words_in", "Guardrails stopped this request: it uses a word or topic your admin blocked.")
            return res
    act = action_of(cfg, "injection", purpose)
    if act and INJECTION.search(text):
        res.events.append(("injection", act, "rules"))
        if act == "block":
            res.blocked = _block(cfg, "injection", "Guardrails stopped this request: it tries to get around the rules.")
            return res

    hide: list[Span] = []
    hiders = []                                              # the finders whose action is "hide"
    for rule, find in (("secrets_in", find_secrets), ("pii_in", lambda t: find_pii(t, cfg["pii_kinds"]))):
        act = action_of(cfg, rule, purpose)
        if not act:
            continue
        if act == "hide":
            hiders.append(find)
        spans = find(text)
        if not spans:
            continue
        kinds = sorted({s.kind for s in spans})
        res.events.append((rule, act, ",".join(kinds)))
        if act == "block":
            res.blocked = _block(cfg, rule, "Guardrails stopped this message because it has " + (
                "a key, password or token" if rule == "secrets_in" else "personal data (" + _kinds_text(kinds) + ")") +
                ". Remove it and try again.")
            return res
        if act == "hide":
            hide += spans

    checked = apply_spans(text, hide) if hide else text
    act = action_of(cfg, "harmful", purpose)
    topic_act = action_of(cfg, "words_in", purpose) if cfg["ai_topics"] else None
    if (act or topic_act) and use_ai:
        found = await classify(checked, cfg["categories"] if act else [], "request",   # never sees what was hidden
                               cfg["words"] if topic_act else ())
        res.ai = "unavailable" if found is None else "ran"
        harm = [c for c in found or [] if c != BLOCKED_TOPIC]
        if harm:
            res.events.append(("harmful", act, harm[0]))
            if act == "block":
                res.blocked = _block(cfg, "harmful", "Guardrails stopped this request: it looks like a request for " +
                                     CATEGORIES[harm[0]][0].lower() + ".")
                return res
        if found and BLOCKED_TOPIC in found:
            res.events.append(("words_in", topic_act, "topic"))
            if topic_act == "block":
                res.blocked = _block(cfg, "words_in", "Guardrails stopped this request: it is about a topic your admin blocked.")
                return res

    if hide:
        swap = {text[s.start:s.end]: s.repl for s in _no_overlaps(hide)}
        res.messages = [{**m, "content": _swap(m["content"], swap)} if m["role"] == "user" else m for m in messages]
        res.hidden = len(swap)
    if hiders and purpose != "code":
        # A chat sends its earlier messages again: hide in those too. (Code's messages carry project files,
        # which stay as they are; the answer filter still hides what the model writes back.)
        res.messages = [{**m, "content": apply_spans(m["content"], [s for f in hiders for s in f(m["content"])])}
                        if m["role"] == "user" else m for m in res.messages]
    if doc_id is not None:
        _mark_passed(user_id, doc_id)
    return res


def _swap(text: str, swap: dict[str, str]) -> str:
    for raw in sorted(swap, key=len, reverse=True):
        text = text.replace(raw, swap[raw])
    return text


# ---------------------------------------------------------------- the answer, while it streams
class OutputFilter:
    """Hides and stops things in the answer as it streams. The last HOLD characters wait for the next piece,
    so an email or key split across two pieces is still found; a private key block waits until it ends."""
    HOLD = 200

    def __init__(self, cfg: dict, purpose: str | None):
        self.cfg = cfg
        self.pii = action_of(cfg, "pii_out", purpose)
        self.secrets = action_of(cfg, "secrets_out", purpose)
        self.words = action_of(cfg, "words_out", purpose)
        self.danger = action_of(cfg, "dangerous_code", purpose)
        self.strict = action_of(cfg, "strict", purpose)
        self.raw = ""
        self.tail = ""
        self.full: list[str] = []
        self.hidden = 0
        self.blocked: dict | None = None
        self._noted: dict[str, tuple[str, set[str]]] = {}   # rule -> (action, kinds found)
        self.ai = "off"           # off | ran | unavailable

    @property
    def idle(self) -> bool:
        return not (self.pii or self.secrets or self.words or self.danger or self.strict)

    def _note(self, rule: str, act: str, detail: str) -> None:
        kinds = self._noted.setdefault(rule, (act, set()))[1]
        kinds.update(d for d in detail.split(",") if d)

    @property
    def events(self) -> list[tuple[str, str, str]]:
        """What this answer's guardrails did: each rule once, with every kind it found."""
        return [(rule, act, ",".join(sorted(kinds))) for rule, (act, kinds) in self._noted.items()]

    def _check_danger(self, chunk: str) -> None:
        if not self.danger:
            return
        self.tail = (self.tail + chunk)[-800:]
        hit = find_danger(self.tail)
        if hit:
            self._note("dangerous_code", self.danger, hit[0])
            if self.danger == "block":
                self.blocked = _block(self.cfg, "dangerous_code", "Guardrails stopped this answer: the code would " + hit[1] + ".")

    def feed(self, chunk: str) -> str:
        """Text that can be sent now ("" while holding)."""
        if self.blocked:
            return ""
        if self.idle:
            return chunk
        self._check_danger(chunk)
        if self.blocked:
            return ""
        if self.strict:
            self.full.append(chunk)
            return ""
        self.raw += chunk
        return self._release(final=False)

    def _found(self, text: str) -> list[tuple[str, str, list[Span]]]:
        return [(rule, act, spans) for rule, act, spans in (
            ("secrets_out", self.secrets, find_secrets(text) if self.secrets else []),
            ("pii_out", self.pii, find_pii(text, self.cfg["pii_kinds"]) if self.pii else []),
            ("words_out", self.words, find_words(text, self.cfg["words"]) if self.words else [])) if spans]

    def _spans(self, text: str) -> list[Span]:
        out: list[Span] = []
        for rule, act, spans in self._found(text):
            self._note(rule, act, ",".join(sorted({s.kind for s in spans})))
            if act == "hide":
                out += spans
        return out

    def _release(self, final: bool) -> str:
        text = self.raw
        if self.words == "block":
            hit = find_words(text, self.cfg["words"])
            if hit:
                self._note("words_out", "block", "word")
                self.blocked = _block(self.cfg, "words_out", "Guardrails stopped this answer: it used a word or topic your admin blocked.")
                text = text[:hit[0].start]
                final = True
        spans = self._spans(text)
        cut = len(text)
        if not final:
            cut = max(0, len(text) - self.HOLD)
            k = text.find("-----BEGIN")
            if k != -1 and "-----END" not in text[k:]:
                cut = min(cut, k)
            for s in spans:
                if s.start < cut < s.end:
                    cut = s.start
        sent = [s for s in _no_overlaps(spans) if s.end <= cut]
        self.hidden += len(sent)
        self.raw = text[cut:] if not self.blocked else ""
        return apply_spans(text[:cut], sent)

    async def finish(self) -> str:
        """The rest of the answer once the model is done (after the AI check in strict mode)."""
        if self.blocked or self.idle:
            return ""
        if self.strict:
            text = "".join(self.full)
            hidden = [s for _, act, spans in self._found(text) if act == "hide" for s in spans]
            topics = self.cfg["words"] if self.cfg["ai_topics"] and self.words else ()
            found = await classify(apply_spans(text, hidden), self.cfg["categories"], "answer", topics)   # never sees what is hidden
            self.ai = "unavailable" if found is None else "ran"
            if found:
                self._note("strict", self.strict, found[0])
                if self.strict == "block":
                    self.blocked = _block(self.cfg, "strict", "Guardrails stopped this answer: " + (
                        "it is about a topic your admin blocked." if found[0] == BLOCKED_TOPIC
                        else "the check found " + CATEGORIES[found[0]][0].lower() + "."))
                    return ""
            self.raw = text
        return self._release(final=True)


# ---------------------------------------------------------------- the log, and what people see
_logged: dict[tuple, float] = {}
_logged_lock = threading.Lock()


def record(user_id, purpose: str | None, events: list[tuple[str, str, str]], doc_id=None) -> None:
    """Writes what the guardrails did. A long document or a build logs each rule once."""
    if not events:
        return
    now = time.monotonic()
    rows = []
    with _logged_lock:
        if len(_logged) > 5000:
            for k in [k for k, v in _logged.items() if v < now]:
                del _logged[k]
        for rule, act, detail in events:
            key = (user_id, doc_id, rule, act, detail)
            if doc_id is not None and _logged.get(key, 0) > now:
                continue
            if doc_id is not None:
                _logged[key] = now + PASSED_SECONDS
            rows.append(GuardrailEvent(user_id=user_id, purpose=(purpose or "agent")[:8], rule=rule[:24], action=act[:8],
                                       detail=(detail or "")[:64]))
    if not rows:
        return
    try:
        with SessionLocal() as db:
            db.add_all(rows)
            db.commit()
    except Exception:  # noqa: BLE001 - the log must never break an answer
        log.exception("couldn't write the guardrail log")


def public_summary(cfg: dict, is_admin: bool) -> dict:
    """What people see when they click the "Guardrails on" badge. Never the words unless the admin allows it."""
    if not cfg["on"] or (is_admin and cfg["admins_skip"]):
        return {"on": False}
    cats = ", ".join(CATEGORIES[c][0].lower() for c in cfg["categories"])
    kinds = _kinds_text(cfg["pii_kinds"])
    items = []

    def add(rule: str, title: str, texts: dict[str, str]) -> None:
        r = cfg["rules"][rule]
        if action_of(cfg, rule, "agent") or action_of(cfg, rule, "code"):
            items.append({"id": rule, "title": title, "text": texts[r["action"]], "scope": r["scope"], "action": r["action"]})

    add("harmful", "Harmful requests", {"block": "Requests for " + cats + " are blocked.",
                                        "warn": "Requests for " + cats + " are reported to your admin."})
    add("injection", "Rule-breaking attempts", {"block": "Messages that try to get around the rules are blocked.",
                                                "warn": "Messages that try to get around the rules are reported to your admin."})
    add("pii_in", "Personal data you send", {"hide": _first_up(kinds) + " are hidden before your message is sent.",
                                             "block": "Messages with " + kinds + " are not sent.",
                                             "warn": "Messages with " + kinds + " are reported to your admin."})
    add("secrets_in", "Secrets you send", {"hide": "Keys, tokens and passwords are hidden before your message is sent.",
                                           "block": "Messages with keys, tokens or passwords are not sent.",
                                           "warn": "Messages with keys, tokens or passwords are reported to your admin."})
    reworded = " Also when they are worded differently." if cfg["ai_topics"] else ""
    add("words_in", "Blocked topics", {"block": "Some words and topics are blocked by your admin." + reworded,
                                       "warn": "Some words and topics are reported to your admin." + reworded})
    add("pii_out", "Personal data in answers", {"hide": _first_up(kinds) + " are hidden in answers.",
                                                "warn": "Answers with " + kinds + " are reported to your admin."})
    add("secrets_out", "Secrets in answers", {"hide": "Keys, tokens and passwords are hidden in answers and code.",
                                              "warn": "Answers with keys or passwords are reported to your admin."})
    add("words_out", "Blocked words in answers", {"hide": "Some words are hidden in answers.",
                                                  "block": "Answers with some words are stopped.",
                                                  "warn": "Answers with some words are reported to your admin."})
    add("strict", "Answers checked first", {"block": "Answers are checked before you see them, so they appear all at once.",
                                            "warn": "Answers are checked, so they appear all at once."})
    add("dangerous_code", "Dangerous code", {"block": "Code that deletes files, mines cryptocurrency, records keys or opens a backdoor is stopped.",
                                             "warn": "Code that could harm a computer is reported to your admin."})
    return {"on": True, "items": items, "words": cfg["words"] if cfg["show_words"] else None, "note": cfg["note"],
            "local_hidden": cfg["hide_local"]}
