/**
 * The Python fixture.
 *
 * One realistic Python module, written once and reused: every test in
 * `tests/python.test.ts` analyses the fixture rather than a snippet, so the
 * roles, the outline and the findings are all pinned against one piece of
 * code. The browser test pastes a smaller snippet of its own, because it only
 * needs a few roles to prove the page works.
 *
 * It is written the way a Python module is written: four-space indentation,
 * one blank line between declarations, a docstring above the class.
 *
 * `read_source` is both DEFINED and CALLED here, so a test can see the same
 * name carrying two different roles. The last function has a non-ASCII name,
 * because Python allows them and the offsets have to survive them.
 */
export const PYTHON_MODULE = `"""The fixtures.

One realistic Python module, written once and reused.
"""

import os
from pathlib import Path

DEFAULT_LIMIT = 1024


def read_source(path: str, limit: int = DEFAULT_LIMIT) -> str:
    """Read a source file into memory."""
    text = Path(path).read_text(encoding="utf8")
    if len(text) > limit:
        raise ValueError("the source is larger than the limit")
    return text


class Cache:
    """A small cache of source files."""

    def __init__(self) -> None:
        self._entries: dict[str, str] = {}

    def get(self, key: str) -> str:
        return self._entries[key]

    @property
    def size(self) -> int:
        return len(self._entries)


def 名前(値: str) -> str:
    return 値 + "!"
`

/**
 * A module with a non-ASCII identifier, used to prove that the offsets are
 * the same coordinate system on both sides of the analysis.
 */
export const PYTHON_NON_ASCII_MODULE = `def grüße(who: str) -> str:
    return "Hallo, " + who
`
