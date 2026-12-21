"""Account for each frozen identity exactly once. All returns are in basis points."""
from dataclasses import dataclass
from fractions import Fraction


def _valid_id(key):
    return ((type(key) is str and bool(key) and key == key.strip())
            or (type(key) is int and key > 0))


def _ids(roster):
    if type(roster) not in (tuple, list) or not roster or not all(map(_valid_id, roster)):
        raise ValueError("Expected a nonempty sequence of canonical identifiers")
    if len(set(roster)) != len(roster):
        raise ValueError("Duplicate roster identity")
    return set(roster)


@dataclass(frozen=True)
class Coverage:
    paired: frozenset
    left_only: frozenset
    right_only: frozenset
    neither: frozenset
    outside: frozenset
    unknown: frozenset


def coverage(roster, aliases, left, right):
    """Use provider-scoped names and a mapping already frozen at the cutoff."""
    ids = _ids(roster)
    if not all(map(_valid_id, aliases.values())):
        raise ValueError("Invalid alias identity")
    unknown = set()

    def resolve(provider, observations):
        found = set()
        for name in observations:
            key = provider, name
            if key in aliases:
                found.add(aliases[key])
            else:
                unknown.add(key)
        return found

    a, b = resolve("A", left), resolve("B", right)
    return Coverage(*map(frozenset, (
        ids & a & b, (ids & a) - b, (ids & b) - a, ids - a - b, (a | b) - ids, unknown
    )))


@dataclass(frozen=True)
class Bounds:
    complete: int
    complete_mean: Fraction | None
    lower: Fraction
    upper: Fraction


def bounds(roster, left, right, lo, hi, *, identical=()):
    """Bound left minus right under independent missing-leg assumptions.

    Only list an unresolved pair in identical when both positions, costs and
    mark requests are the same. It cancels in the difference, never in coverage.
    """
    ids = _ids(roster)
    if type(lo) is not int or type(hi) is not int or lo > hi:
        raise ValueError("Invalid missing-return interval")
    for data in (left, right):
        if not isinstance(data, dict) or any(
            not _valid_id(k) or k not in ids or (v is not None and type(v) not in (int, Fraction))
            for k, v in data.items()
        ):
            raise ValueError("Invalid outcome or unknown identity")
    same = _ids(identical) if identical else set()
    if not same <= ids:
        raise ValueError("Unknown shared position")
    complete = 0
    total = lower = upper = Fraction()
    for key in roster:
        x, y = left.get(key), right.get(key)
        if key in same:
            if x is not None or y is not None:
                raise ValueError("Only unresolved pairs can share a missing mark")
            continue
        if x is not None and y is not None:
            complete += 1
            total += x - y
        lower += (lo if x is None else x) - (hi if y is None else y)
        upper += (hi if x is None else x) - (lo if y is None else y)
    return Bounds(complete, total / complete if complete else None,
                  lower / len(ids), upper / len(ids))
