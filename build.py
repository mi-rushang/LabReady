"""Synchronize the tested Python engine and generate a shareable example manual."""

from pathlib import Path
from shutil import copyfile

import pymupdf

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"


def build() -> None:
    for name in ("__init__.py", "detection.py", "layout.py", "pdf.py"):
        copyfile(ROOT.parent / "organizer" / name, DIST / "organizer" / name)
    sections = [
        ("Lab manual", ["Data structures", "Laboratory notebook"]),
        ("Index", ["1. Experiment 1. Sorting", "2. Experiment 2. Searching"]),
        ("Experiment 1", ["Roll number", "Batch", "Date of performance", "Particulars", "Marks"]),
        ("Sorting", ["Compare insertion sort and selection sort.", "Record observations for three different input sizes."]),
        ("Experiment 2", ["Roll number", "Batch", "Date of performance", "Particulars", "Marks"]),
        ("Searching", ["Compare a linear search with a binary search.", "Record the number of comparisons in each case."]),
    ]
    with pymupdf.open() as doc:
        for i, (title, lines) in enumerate(sections, 1):
            page = doc.new_page(width=420, height=580)
            color = (0.09, 0.27, 0.20)
            page.draw_rect((0, 0, 420, 14), color=None, fill=color)
            page.insert_text((35, 60), "LABORATORY SERIES", fontsize=10, color=color)
            page.insert_text((35, 150), title, fontsize=39, fontname="tiro", color=color)
            for j, line in enumerate(lines):
                page.insert_text((35, 210 + j*37), line, fontsize=12)
            page.insert_text((35, 545), f"Sample lab manual    /    {i}", fontsize=10)
        (DIST / "sample.pdf").write_bytes(doc.tobytes(deflate=True))


if __name__ == "__main__":
    build()
