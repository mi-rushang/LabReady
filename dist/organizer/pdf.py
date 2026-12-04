# SPDX-FileCopyrightText: 2026 Rushang Hajare
# SPDX-License-Identifier: Apache-2.0

"""Read, render, and export PDFs entirely in memory with PyMuPDF."""

import re
from dataclasses import dataclass

import pymupdf

from .detection import detect
from .layout import PageInfo, PagePlan, Slot, checked_numbers, create_page_plan, validate_plan


@dataclass(frozen=True)
class Result:
    data: bytes
    plan: PagePlan

    @property
    def slots(self) -> tuple[Slot, ...]:
        return self.plan.slots

    @property
    def mapping(self) -> dict[int, int | None]:
        return self.plan.mapping

    @property
    def inserted(self) -> int:
        return self.plan.inserted

    @property
    def removed(self) -> int:
        return self.plan.removed

    @property
    def reused(self) -> int:
        """Count preserved original pages used for required blank backs."""
        return self.plan.count("Original blank reverse")


def open_pdf(data: bytes) -> pymupdf.Document:
    """Open a readable, unlocked PDF and transfer ownership to the caller."""
    if not data:
        raise ValueError("The file is empty. Choose a PDF with at least one page.")
    try:
        doc = pymupdf.open(stream=data)
    except (RuntimeError, ValueError) as exc:
        raise ValueError("This file could not be read. Choose a valid PDF.") from exc
    if not doc.is_pdf or doc.needs_pass or not doc.page_count:
        doc.close()
        raise ValueError("Choose an unlocked PDF with at least one page.")
    return doc


def renders_white(page: pymupdf.Page) -> bool:
    """Check appearance after structural evidence already identified a blank candidate."""
    scale = min(1.0, 720 / max(page.rect.width, page.rect.height))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB)
    return pix.samples.count(255) == pix.width * pix.height * pix.n


def confirmed_blank(page: pymupdf.Page, text: str) -> bool:
    """Accept empty content or a proven transparent placeholder. Keep ambiguous pages."""
    if text.strip() or page.annot_xrefs() or page.get_links():
        return False
    stream = page.read_contents().strip()
    if all(token in (b"q", b"Q") for token in stream.split()):
        return renders_white(page)
    # Some print tools store a transparent one-pixel image on every spacer.
    # Whitelist that simple drawing sequence and verify its native alpha mask.
    if not re.fullmatch(rb"q\s+1\s+0\s+0\s+1\s+0\s+0\s+cm\s+/\w+\s+Do\s+Q", stream):
        return False
    images = page.get_images(full=True)
    if len(images) != 1:
        return False
    image = images[0]
    mask, width, height, name = image[1], image[2], image[3], image[7]
    if (width, height) != (1, 1) or not mask or (b"/" + name.encode() + b" ") not in stream:
        return False
    alpha = pymupdf.Pixmap(page.parent, mask)
    return alpha.width == alpha.height == 1 and alpha.samples == b"\x00" and renders_white(page)


@dataclass(frozen=True)
class PageEvidence:
    number: int
    width: float
    height: float
    blank: bool
    text: str

    def classify(self) -> PageInfo:
        """Apply the active detector to the originally extracted text."""
        return PageInfo(self.number, self.width, self.height, self.blank,
                        len("".join(self.text.split())), detect(self.number, self.text))


def extract_evidence(doc: pymupdf.Document) -> list[PageEvidence]:
    """Read the source evidence independently of the current detection rules."""
    pages = []
    for number, page in enumerate(doc, 1):
        try:
            text = page.get_text()
        except (RuntimeError, ValueError):
            pages.append(PageEvidence(number, page.rect.width, page.rect.height, False, ""))
            continue
        try:
            blank = confirmed_blank(page, text)
        except (RuntimeError, ValueError):
            blank = False
        pages.append(PageEvidence(number, page.rect.width, page.rect.height, blank, text))
    return pages


def read_evidence(data: bytes) -> list[PageEvidence]:
    """Return session-cacheable text and blank evidence for an upload."""
    with open_pdf(data) as doc:
        return extract_evidence(doc)


def analyze(data: bytes) -> list[PageInfo]:
    """Return page facts and explainable suggestions."""
    return [item.classify() for item in read_evidence(data)]


def render(data: bytes, number: int, longest_edge: int) -> bytes:
    """Render one page to a bounded PNG for the gallery or duplex preview."""
    with open_pdf(data) as doc:
        if not 1 <= number <= len(doc) or longest_edge <= 0:
            raise ValueError("Invalid preview page or image size.")
        page = doc[number - 1]
        zoom = longest_edge / max(page.rect.width, page.rect.height)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        return pix.tobytes("png")


def removable_blanks(pages: list[PageInfo], optimize: bool) -> set[int]:
    """Keep blank evidence separate from the user's selection of originals."""
    return {p.number for p in pages if p.blank} if optimize else set()


def reusable_backs(pages: list[PageInfo], optimize: bool) -> set[int]:
    """Reuse a confirmed blank only when its printed size matches its sheet front."""
    if optimize:
        return set()
    return {back.number for front, back in zip(pages, pages[1:])
            if back.blank and (back.width, back.height) == (front.width, front.height)}


def append_blank(output: pymupdf.Document, front: pymupdf.Page) -> None:
    """A new even page uses the physical paper geometry of its own sheet's front."""
    blank = output.new_page()
    blank.set_mediabox(front.mediabox)
    blank.set_cropbox(front.cropbox)
    blank.set_rotation(front.rotation)
    unit_type, unit = front.parent.xref_get_key(front.xref, "UserUnit")
    if unit_type != "null":
        output.xref_set_key(blank.xref, "UserUnit", unit)


def assemble(data: bytes, source: pymupdf.Document, plan: PagePlan) -> bytes:
    """Build the planned sequence in a separate clone to preserve links, forms and outlines."""
    if not plan.slots:
        raise ValueError("Optimization removed all pages. Keep original blanks or select a page before exporting.")
    mapping = plan.mapping
    if all(original == position for original, position in mapping.items()) and not plan.inserted:
        return data
    with open_pdf(data) as output:
        removed = [number - 1 for number, position in mapping.items() if position is None]
        if removed:
            output.delete_pages(removed)
        # The front of the clone holds the remaining originals in source order.
        # Emit each slot at the tail. Original object IDs (and links to them) survive.
        for slot in plan.slots:
            if slot.source is not None:
                if output.page_xref(0) != source.page_xref(slot.source - 1):
                    raise ValueError("An original page did not match the planned identity.")
                if len(output) > 1:
                    output.move_page(0, -1)
            else:
                front = plan.slots[slot.output_position - 2]
                append_blank(output, source[front.source - 1])
        # Level 1 discards unreachable objects while keeping retained page IDs stable.
        return output.tobytes(garbage=1, deflate=True)


def validate_pdf(data: bytes, original: pymupdf.Document, plan: PagePlan) -> None:
    """Verify identities, boxes, rotation, and required blank appearances after serialization."""
    with open_pdf(data) as check:
        if len(check) != len(plan.slots):
            raise ValueError("Export validation failed for the page count.")
        for slot in plan.slots:
            page = check[slot.output_position - 1]
            if slot.source is None:
                front = plan.slots[slot.output_position - 2]
                expected = original[front.source - 1]
                if not confirmed_blank(page, page.get_text()):
                    raise ValueError(f"Output page {slot.output_position} must be completely blank.")
            else:
                expected = original[slot.source - 1]
                if page.xref != expected.xref:
                    raise ValueError(f"Output page {slot.output_position} has the wrong original identity.")
            if slot.role == "Original blank reverse" and not confirmed_blank(page, page.get_text()):
                raise ValueError("A preserved reverse must be completely blank.")
            if (page.rotation != expected.rotation or page.mediabox != expected.mediabox
                    or page.cropbox != expected.cropbox or (page.rect - expected.rect).norm() >= 0.01):
                raise ValueError(f"Output page {slot.output_position} has the wrong paper geometry.")


def organize(data: bytes, selected: set[int], *, optimize: bool = True,
             plan: PagePlan | None = None) -> Result:
    """Export the reviewed plan after checking it against the untouched upload and selections."""
    with open_pdf(data) as original:
        pages = [item.classify() for item in extract_evidence(original)]
        removable = removable_blanks(pages, optimize)
        if plan is None:
            plan = create_page_plan(len(pages), selected, removable, reusable_backs=reusable_backs(pages, optimize))
        else:
            if plan.original_count != len(pages):
                raise ValueError("The reviewed plan belongs to a different document.")
            validate_plan(plan, checked_numbers(selected, len(pages)), removable, reusable_backs(pages, optimize))
        output = assemble(data, original, plan)
        validate_pdf(output, original, plan)
    return Result(output, plan)


