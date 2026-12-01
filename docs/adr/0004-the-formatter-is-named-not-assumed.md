# The formatter is named, not assumed

CodeTint applies a Format through a **Formatter**, and a Language names one:
Prettier for the languages Prettier supports, Ruff for Python, and nothing at
all for a Language that has no formatter. The seam talks to a Formatter; it
never names one.

**Why:** v1 did not choose Prettier so much as assume it. `FormatLanguageId`
enumerated "the languages Prettier can format" and `FORMAT_LANGUAGE_FOR` was a
total map from every Language to exactly one of them — a shape that cannot
express a Language whose formatter is not Prettier's. Python made the
assumption visible: Prettier does not read Python, and a reader who sees
colours but no Format button will ask where the Format button is. Naming the
Formatter keeps the seam honest and lets the formatter bundle be fetched per
language: the community Ruff build costs 499,748 bytes gzip where the official
build — which also carries the linter — costs 3,754,570.

**Considered Options:** keep the Prettier assumption and leave Python
unformatted, so Python is a reader without a formatter; use Astral's official
Ruff web build (7.5× the payload, for a linter the product does not offer);
Pyodide plus Black (6,086,253 bytes gzip, wheels fetched from PyPI at run time,
which breaks the offline promise, MPL-2.0 runtime); a server-side formatter
(the product has no server, by decision).

**Consequences:** a second formatter can be added without touching the
analysis; the formatter's parts are fetched per language rather than as one
set, so what a reader pays for is the language they are reading; a Language may
have no formatter, and the Format button says so on screen instead of failing;
the format options are the formatter's, so Python has none until a second
options panel is worth shipping.
