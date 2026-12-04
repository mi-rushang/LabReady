# SPDX-FileCopyrightText: 2026 Rushang Hajare
# SPDX-License-Identifier: Apache-2.0

"""Explainable rules for the three kinds of right-hand pages."""

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Detection:
    kind: str
    reasons: tuple[str, ...]


FIELDS = {
    "Roll number": r"\broll\s*(?:no\b|number)",
    "Batch": r"\bbatch\b",
    "Performance date": r"date\s+of\s+performance",
    "Assessment date": r"date\s+of\s+assessment",
    "Particulars": r"\bparticulars\b",
    "Marks": r"\bmarks\b",
    "Teacher signature": r"\bsignature\s*of\s*(?:the\s*)?course\s*teacher\b",
}

NUMBERED_EXPERIMENT = re.compile(r"^(?:experiment|practical)\s*(?:(?:no\.?|number)\s*)?[:#.\s–—-]*\d+\b")
INDEX_TABLE = re.compile(
    r"\b(?:sr\.?|serial)\s*(?:no\.?|number)\s+title\s+"
    r"(?:date\s+marks?|page\s*(?:no\.?|number)\s+date)\s+sign(?:ature)?\s+1[.)]?\s+"
)
SCORED_CRITERION = re.compile(
    r"\b(regularity|(?:practical\s+)?performances?|understanding(?:\s*\(\s*viva\s*\))?|viva)\s*\(\s*\d+\s*\)"
)
LESSON_SECTION = re.compile(
    r"^[ \t]*(?:\d+[.)][ \t]*)?(introduction|objectives?|theory|procedure|algorithm)"
    r"[ \t]*:?[ \t]*$", re.IGNORECASE | re.MULTILINE,
)


def has_lesson_content(text: str) -> bool:
    """Look for distinct lesson headings with instructional text underneath."""
    sections = list(LESSON_SECTION.finditer(text))
    populated = set()
    for index, section in enumerate(sections):
        end = sections[index + 1].start() if index + 1 < len(sections) else len(text)
        body = text[section.end():end].lstrip().splitlines()
        if body and len(re.findall(r"\b[^\W\d_]+\b", body[0])) >= 5:
            populated.add(section[1].lower().rstrip("s"))
    return len(populated) >= 2


def detect(number: int, text: str) -> Detection | None:
    """Match headings and field combinations against extracted page text."""
    flat = " ".join(text.lower().split())
    headings = {" ".join(line.lower().strip(" :-\t").split()) for line in text.splitlines()}
    if headings & {"index", "table of contents", "contents"}:
        return Detection("Index", ("Standalone index or contents heading",))
    if "list of experiments" in headings and re.search(r"\bpage\s*(?:no\b|number)", flat):
        return Detection("Index", ("Experiment list heading", "Page number column"))
    if INDEX_TABLE.search(flat) and re.search(r"^\s*2[.)]?\s+", text, re.MULTILINE):
        return Detection("Index", ("Serial number, title, date and signature columns", "Numbered entries"))
    if number == 1 and re.search(r"\b(?:lab(?:oratory)?|practical)\s+manual\b", flat):
        return Detection("Cover", ("First PDF position", "Lab or practical manual title"))
    if has_lesson_content(text.replace("\r\n", "\n")):
        return None
    fields = tuple(label for label, pattern in FIELDS.items() if re.search(pattern, flat))
    experiment = re.search(r"\b(?:experiment|practical)\s*(?:(?:no\.?|number)\b|[#:\s–—-]*\d)", flat)
    grading = any(label in fields for label in ("Assessment date", "Particulars", "Teacher signature"))
    student = any(label in fields for label in ("Roll number", "Batch"))
    # Some assessment forms identify the experiment and assessor without a student field.
    signed_rubric = {"Particulars", "Marks", "Teacher signature", "Performance date"}.issubset(fields)
    if signed_rubric and any(NUMBERED_EXPERIMENT.match(line) for line in headings):
        return Detection("Experiment title", ("Numbered experiment heading", *fields))
    # A PDF can render the entire title block as an image but leave its rubric searchable.
    if {"Particulars", "Marks", "Teacher signature"}.issubset(fields):
        criteria = SCORED_CRITERION.findall(flat)
        if len(set(criteria)) >= 2 and re.search(r"\btotal\s*\(\s*\d+\s*\)", flat):
            return Detection("Experiment title", (*fields, "Scored criteria: " + ", ".join(criteria), "Scored total"))
    if student and grading and (experiment and len(fields) >= 3 or len(fields) >= 5):
        reasons = ("Experiment heading", *fields) if experiment else fields
        return Detection("Experiment title", reasons)
    return None
