# SPDX-FileCopyrightText: 2026 Rushang Hajare
# SPDX-License-Identifier: Apache-2.0

"""A one-based page plan. This module can run without a PDF library."""

from dataclasses import dataclass
from typing import Iterable, Literal

from .detection import Detection


@dataclass(frozen=True)
class PageInfo:
    number: int
    width: float
    height: float
    blank: bool
    text_chars: int
    detection: Detection | None = None


Role = Literal["Original", "Special", "Alignment blank", "Blank reverse", "Original blank reverse"]


@dataclass(frozen=True)
class Slot:
    output_position: int
    source: int | None
    role: Role
    associated_special: int | None = None


@dataclass(frozen=True)
class PagePlan:
    original_count: int
    slots: tuple[Slot, ...]

    @property
    def mapping(self) -> dict[int, int | None]:
        positions = dict.fromkeys(range(1, self.original_count + 1))
        positions.update((s.source, s.output_position) for s in self.slots if s.source is not None)
        return positions

    def count(self, role: Role) -> int:
        return sum(s.role == role for s in self.slots)

    @property
    def inserted(self) -> int:
        return sum(s.source is None for s in self.slots)

    @property
    def removed(self) -> int:
        return self.original_count + self.inserted - len(self.slots)

    def sheet(self, number: int) -> tuple[Slot, ...]:
        """Return the front, then the reverse if present, of one physical sheet."""
        if not 1 <= number <= (len(self.slots) + 1) // 2:
            raise ValueError("Sheet number is outside the output plan.")
        return self.slots[2 * (number - 1):2 * number]


def checked_numbers(numbers: Iterable[int], total: int) -> set[int]:
    """Validate before deduplicating so True and 1 cannot mask each other."""
    result = set()
    for number in numbers:
        if type(number) is not int or not 1 <= number <= total:
            raise ValueError(f"Invalid original page {number!r}. Choose a page from 1 to {total}.")
        result.add(number)
    return result


def create_page_plan(total_pages: int, special_pages: Iterable[int],
                     confirmed_blank_pages: Iterable[int], *, reusable_backs: Iterable[int] = ()) -> PagePlan:
    """Lay out the retained originals once, using only the growing output's parity."""
    if type(total_pages) is not int or total_pages < 1:
        raise ValueError("A PDF must contain at least one original page.")
    special = checked_numbers(special_pages, total_pages)
    removable = checked_numbers(confirmed_blank_pages, total_pages) - special
    reusable = checked_numbers(reusable_backs, total_pages) - special - removable
    reused = set()
    entries: list[tuple[int | None, Role, int | None]] = []
    for original in range(1, total_pages + 1):
        if original in removable or original in reused:
            continue
        next_output_position = len(entries) + 1
        if original in special:
            if next_output_position % 2 == 0:
                entries.append((None, "Alignment blank", original))
            entries.append((original, "Special", None))
            if original + 1 in reusable:
                reused.add(original + 1)
                entries.append((original + 1, "Original blank reverse", original))
            else:
                entries.append((None, "Blank reverse", original))
        else:
            entries.append((original, "Original", None))
    slots = tuple(Slot(position, *entry) for position, entry in enumerate(entries, 1))
    plan = PagePlan(total_pages, slots)
    validate_plan(plan, special, removable, reusable)
    return plan


def validate_plan(plan: PagePlan, special: set[int], removable: set[int], reusable: set[int] | None = None) -> None:
    """Check the exact retained sequence and both neighbors of every generated blank."""
    required = [n for n in range(1, plan.original_count + 1) if n not in removable or n in special]
    if [s.source for s in plan.slots if s.source is not None] != required:
        raise ValueError("The plan changed original page order, identity, or retention.")
    for position, slot in enumerate(plan.slots, 1):
        if slot.output_position != position:
            raise ValueError("Output positions must be consecutive.")
        following = plan.slots[position] if position < len(plan.slots) else None
        if slot.source is not None:
            if slot.role == "Original blank reverse":
                front = plan.slots[position - 2]
                if (position % 2 or slot.source in special or slot.source not in (reusable or set())
                        or front.role != "Special"
                        or front.source != slot.source - 1 or front.source != slot.associated_special):
                    raise ValueError("An original blank must be an eligible reverse of its preceding title.")
                continue
            expected_role = "Special" if slot.source in special else "Original"
            if slot.role != expected_role or slot.associated_special is not None:
                raise ValueError("An original page has the wrong classification.")
            if slot.role == "Special" and (position % 2 == 0 or following is None
                                           or following.role not in ("Blank reverse", "Original blank reverse")):
                raise ValueError("A selected page needs an odd position and a blank reverse.")
        else:
            if slot.role not in ("Alignment blank", "Blank reverse") or position % 2:
                raise ValueError("A generated blank must have a reason and occupy an even position.")
            neighbor = following if slot.role == "Alignment blank" else plan.slots[position - 2]
            if neighbor is None or neighbor.role != "Special" or neighbor.source != slot.associated_special:
                raise ValueError("A generated blank is missing its associated special page.")


