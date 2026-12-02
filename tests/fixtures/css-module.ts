/**
 * The CSS fixture.
 *
 * One realistic stylesheet, written once and reused: every test in
 * `tests/css.test.ts` analyses the fixture rather than a snippet, so the
 * roles, the outline and the findings are all pinned against one piece of
 * code. The browser test pastes a smaller snippet of its own, because it
 * only needs a few roles to prove the page works.
 *
 * It is written the way a stylesheet is written: an import at the top, a
 * custom property on the root, rule sets that nest inside a media query,
 * and a keyframes block at the end.
 *
 * The same name appears in two roles - `color` is set in three different
 * rules - so a test can see that a property name keeps its role wherever it
 * is written.
 */
export const CSS_MODULE = `@import 'base.css';

:root {
  --brand: #2f6f4f;
}

.card {
  color: var(--brand);
  padding: 12px 16px;
}

.card:hover {
  text-decoration: underline;
}

#main {
  display: flex;
}

@media (min-width: 40rem) {
  .card {
    color: blue;
  }
}

@keyframes fade {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}
`
