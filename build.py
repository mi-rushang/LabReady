# SPDX-FileCopyrightText: 2026 Rushang Hajare
# SPDX-License-Identifier: Apache-2.0

"""Synchronize the tested Python engine with the browser distribution."""

from pathlib import Path
from shutil import copyfile

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"


def build() -> None:
    for name in ("__init__.py", "detection.py", "layout.py", "pdf.py"):
        copyfile(ROOT.parent / "organizer" / name, DIST / "organizer" / name)


if __name__ == "__main__":
    build()
