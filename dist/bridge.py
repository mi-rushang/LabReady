# SPDX-FileCopyrightText: 2026 Rushang Hajare
# SPDX-License-Identifier: Apache-2.0

"""Browser bindings for the same organizer used by the desktop app."""

import json
from dataclasses import asdict

from organizer.layout import create_page_plan
from organizer.pdf import organize, read_evidence, removable_blanks, render, reusable_backs


class Workspace:
    def __init__(self, data: bytes):
        self.source = data
        self.evidence = read_evidence(data)
        self.pages = [item.classify() for item in self.evidence]
        self.output = b""

    def describe(self) -> str:
        return json.dumps([asdict(page) for page in self.pages])

    def plan(self, selected: list[int], optimize: bool):
        return create_page_plan(len(self.pages), selected, removable_blanks(self.pages, optimize),
                                reusable_backs=reusable_backs(self.pages, optimize))

    def summary(self, selected: list[int], optimize: bool) -> str:
        plan = self.plan(selected, optimize)
        return json.dumps({"count": len(plan.slots), "inserted": plan.inserted, "removed": plan.removed})

    def prepare(self, selected: list[int], optimize: bool) -> str:
        plan = self.plan(selected, optimize)
        result = organize(self.source, set(selected), optimize=optimize, plan=plan)
        self.output = result.data
        return json.dumps({"slots": [asdict(slot) for slot in plan.slots],
                           "mapping": plan.mapping, "removed": plan.removed, "inserted": plan.inserted})

    def image(self, number: int, size: int, output: bool) -> bytes:
        return render(self.output if output else self.source, number, size)
