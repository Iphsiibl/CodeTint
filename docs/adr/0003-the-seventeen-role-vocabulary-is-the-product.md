# The seventeen-role vocabulary is the product

CodeTint paints a Source with a closed vocabulary of seventeen semantic roles —
definition, call, type-reference, import, export, keyword, operator, punctuation,
property, variable, parameter, string, number, boolean, null, comment, unknown —
and every language folds its own syntax onto that one set. The vocabulary is not a
per-language detail; it is what makes a TypeScript definition and a Python
definition read as the same thing.

**Why:** a highlighter that invents a new role per language is a highlighter, not
a tool for reading code. One vocabulary is what lets the outline, the findings and
the palette mean the same thing in every file, and it is why the palette needs
only sixteen colours for seventeen roles.

**Considered Options:** per-language role vocabularies (each language would be
maximally precise and nothing would carry across files); a larger shared
vocabulary (measured at 25 roles: exactly the same coverage, more precision the
product does not need, and more colours to keep accessible).

**Consequences:** a role is added only when a whole class of construct cannot be
described by the seventeen, and adding one means re-measuring the palette, the
contrast ratios and the colour-vision distances.
