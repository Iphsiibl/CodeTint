/**
 * The language profiles.
 *
 * Detection evidence and the coarse tint's vocabulary are language knowledge,
 * so they live here rather than in the core (CODING_STANDARDS, rule 5). Each
 * profile is data: the scorer in `src/core/languageScore.ts` reads it, and the
 * coarse lexer takes the vocabulary as an argument.
 */
import type { DetectionProfile } from '../core/languageScore'
import type { CoarseVocabulary } from '../core/types'

/**
 * The CSS profile's evidence.
 *
 * The three patterns are written out once, because the gate that decides
 * whether the profile scores at all and the signals that decide how much it
 * scores have to agree: a gate that lets a file through and a signal that
 * cannot see it would be a profile that never fires.
 */

/**
 * An at-rule: `@media`, `@import`, `@keyframes` and their kin.
 *
 * The keyword has to be followed by something on the same line, because that
 * is what a prelude is: `@media (min-width: 40rem) {`. A Python decorator -
 * `@property` - is followed by a line break instead, and a decorator is not
 * an at-rule.
 */
const CSS_AT_RULE =
  '@(?:charset|import|namespace|media|supports|keyframes|font-face|page|layer|container|scope|property|counter-style)\\b[ \\t]*[^\\s]'

/**
 * A custom property: `--brand: #2f6f4f;`.
 *
 * The two hyphens are what make it CSS's own.
 */
const CSS_CUSTOM_PROPERTY = '[-]{2}[A-Za-z][\\w-]*\\s*:'

/**
 * A class or an id selector.
 *
 * The dot or the hash has to START the selector - it has to be preceded by
 * the start of the line, a bracket or a space - or a member access in another
 * language (`self.value`) would be read as one. And it has to be followed by
 * something a selector continues with, or a method call in another language
 * would be read as one.
 */
const CSS_SELECTOR = '(?:^|[{};,\\s])\\s*[.#][A-Za-z_-][\\w-]*(?=\\s*[,{:\\[\\>+~])'

/**
 * The candidate order, which is also the order ties are broken in.
 *
 * TSX comes first on purpose: a source that shows JSX is TSX by definition,
 * and the two candidates can tie at full confidence once TypeScript's type
 * evidence is decisive.
 */
export const DETECTION_PROFILES: readonly DetectionProfile[] = [
  {
    language: 'tsx',
    maximum: 26,
    bases: ['javascript', 'typescript'],
    requires: '</|/>|<[A-Za-z][\\w.:-]*\\s+[^<>]*=',
    signals: [
      {
        kind: 'count',
        pattern: '</|/>|<[A-Za-z][\\w.:-]*\\s+[^<>]*=',
        weight: 6,
        cap: 1,
        against: 'source',
      },
    ],
  },
  {
    language: 'typescript',
    maximum: 20,
    signals: [
      {
        kind: 'count',
        pattern: '\\b(?:interface|type|enum|namespace|declare|implements)\\b',
        weight: 6,
        cap: 1,
      },
      {
        kind: 'count',
        pattern: '\\b(?:readonly|abstract|keyof|infer|satisfies)\\b',
        weight: 2,
        cap: 1,
      },
      { kind: 'count', pattern: '\\bimport\\s+type\\b', weight: 3, cap: 1 },
      {
        kind: 'count',
        pattern: '\\b(?:public|private|protected)\\s+[A-Za-z_$]',
        weight: 2,
        cap: 1,
      },
      {
        kind: 'count',
        pattern: '\\bas\\s+(?:const|[A-Z][A-Za-z0-9_$]*)',
        weight: 2,
        cap: 1,
      },
      // A primitive annotation is syntax the JavaScript grammar does not accept
      // at all, so the first one is decisive evidence on its own: a short
      // snippet can carry nothing else that separates the two languages. A
      // named annotation is weaker evidence, because a ternary or an object
      // literal can look like one.
      {
        kind: 'progressive',
        pattern: ':\\s*(?:string|number|boolean|any|unknown|never|void|object|symbol|bigint)\\b',
        start: 12,
        step: 2,
        ceiling: 16,
      },
      {
        kind: 'count',
        pattern: ':\\s*[A-Z][A-Za-z0-9_$]*(?:<[^<>]*>)?(?:\\[\\])?',
        weight: 1,
        cap: 4,
      },
      {
        kind: 'count',
        pattern: '<\\s*[A-Z][A-Za-z0-9_$]*(?:\\s*,[^<>]*)?>',
        weight: 1,
        cap: 1,
      },
      { kind: 'count', pattern: '\\?:\\s*[A-Za-z_$]', weight: 1, cap: 1 },
    ],
  },
  {
    language: 'javascript',
    maximum: 16,
    signals: [
      {
        kind: 'count',
        pattern: '\\b(?:const|let|var|function|class|import|export|new)\\b',
        weight: 1,
        cap: 6,
      },
      {
        kind: 'count',
        pattern: '\\b(?:if|else|for|while|switch|case|try|catch|finally|throw|return)\\b',
        weight: 1,
        cap: 4,
      },
      { kind: 'count', pattern: '=>', weight: 2, cap: 1 },
      { kind: 'count', pattern: '\\brequire\\s*\\(', weight: 2, cap: 1 },
      { kind: 'count', pattern: '\\bmodule\\.exports\\b', weight: 2, cap: 1 },
      { kind: 'count', pattern: '\\bconsole\\.', weight: 1, cap: 1 },
      { kind: 'count', pattern: '#[A-Za-z_$][\\w$]*', weight: 1, cap: 1 },
      { kind: 'count', pattern: '\\{(?=[\\s\\S]*[;=])|[;=](?=[\\s\\S]*\\{)', weight: 1, cap: 1 },
    ],
  },
  {
    language: 'json',
    maximum: 20,
    signals: [
      {
        kind: 'dataFormat',
        weight: 20,
        parses: (source) => {
          try {
            JSON.parse(source)
            return true
          } catch {
            return false
          }
        },
        shapePattern: '^\\s*[\\[{]',
        shapeWeight: 2,
        keyPattern: '"[^"\\r\\n]+"\\s*:',
        keyWeight: 1,
        keyCap: 6,
        ceiling: 20,
      },
    ],
  },
  {
    language: 'python',
    maximum: 20,
    // A source has to hold at least one construct that only Python has, or
    // it is not Python: a `def`, a class with a colon or a bracket, a
    // `from ... import ...`, or an import that ends its line. The gate is
    // what keeps the profile from taking a file that merely mentions a
    // Python word.
    requires:
      '\\bdef\\s+[A-Za-z_]|\\bclass\\s+[A-Za-z_]\\w*\\s*[( :]|\\bfrom\\s+[\\w.]+\\s+import\\b|\\bimport\\s+[A-Za-z_][\\w.]*(\\s+as\\s+[A-Za-z_]\\w*)?[ \\t]*(\\r?\\n|$)',
    signals: [
      { kind: 'count', pattern: '\\bdef\\s+[A-Za-z_]', weight: 6, cap: 2 },
      { kind: 'count', pattern: '\\bclass\\s+[A-Za-z_]\\w*\\s*[( :]', weight: 6, cap: 1 },
      { kind: 'count', pattern: '\\bfrom\\s+[\\w.]+\\s+import\\b', weight: 5, cap: 1 },
      // An import that ends its line is Python's: a JavaScript one names a
      // module after it, and a TypeScript one names a binding in brackets.
      {
        kind: 'count',
        pattern: '\\bimport\\s+[A-Za-z_][\\w.]*(\\s+as\\s+[A-Za-z_]\\w*)?[ \\t]*(\\r?\\n|$)',
        weight: 4,
        cap: 1,
      },
      { kind: 'count', pattern: '->\\s*[A-Za-z_\\[]', weight: 3, cap: 1 },
      { kind: 'count', pattern: '\\bself\\b', weight: 2, cap: 1 },
      {
        kind: 'count',
        pattern: '\\b(?:elif|except|finally|lambda|nonlocal|yield|assert|raise|del|pass)\\b',
        weight: 2,
        cap: 2,
      },
      { kind: 'count', pattern: '\\b(?:None|True|False)\\b', weight: 1, cap: 2 },
      { kind: 'count', pattern: '\\bprint\\s*\\(', weight: 1, cap: 1 },
    ],
  },
  {
    language: 'css',
    maximum: 20,
    // A source has to hold something only a stylesheet holds, or it is not
    // CSS: an at-rule, a custom property, or a class or id selector. The
    // gate is what keeps the profile from taking a file that merely mentions
    // a CSS word - and, more importantly, from taking a file of another
    // language that happens to hold a dot and a colon.
    requires: `${CSS_AT_RULE}|${CSS_CUSTOM_PROPERTY}|${CSS_SELECTOR}`,
    signals: [
      // An at-rule is CSS's own: no other language writes `@media`.
      { kind: 'count', pattern: CSS_AT_RULE, weight: 6, cap: 2 },
      // A custom property is CSS's own as well.
      { kind: 'count', pattern: CSS_CUSTOM_PROPERTY, weight: 4, cap: 1 },
      // A class or an id selector.
      { kind: 'count', pattern: CSS_SELECTOR, weight: 5, cap: 2 },
      // A declaration: a name, a colon and a value, ended by a semicolon.
      { kind: 'count', pattern: '[-a-zA-Z]+\\s*:\\s*[^;{}]+;', weight: 2, cap: 3 },
    ],
  },
]

/**
 * The words a coarse reader can recognise.
 *
 * The set is deliberately the common core of the tool's grammars plus the
 * words that make TypeScript visible: a word outside it is left `unknown`,
 * which is honest about not having a grammar to interpret it.
 */
const KEYWORDS = new Set([
  'abstract',
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'declare',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'finally',
  'for',
  'from',
  'function',
  'get',
  'if',
  'implements',
  'import',
  'in',
  'infer',
  'instanceof',
  'interface',
  'keyof',
  'let',
  'namespace',
  'new',
  'of',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'satisfies',
  'set',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'try',
  'type',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
])

export const COARSE_VOCABULARY: CoarseVocabulary = {
  keywords: KEYWORDS,
  booleans: new Set(['true', 'false']),
  nulls: new Set(['null']),
}
