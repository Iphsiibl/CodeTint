/**
 * The oracle: the same role taxonomy, derived from the TypeScript compiler
 * API instead of from tree-sitter.
 *
 * This is the independent check on the role model. The compiler API knows
 * what an identifier IS (a parameter, a call, a type reference); tree-sitter
 * only knows what it LOOKS LIKE. When the two agree, the mapping is probably
 * right.
 *
 * The classification is a port of the oracle the prototypes used
 * (`prototypes/d5-oracle.mjs`), which measured 99.04 % agreement over 93
 * real files.
 */
import ts from 'typescript'
import type { LanguageId, SemanticRole } from '../../src/core/types'

export type OracleLabel = {
  role: SemanticRole
  /** A second defensible label, for the cases where the taxonomy is ambiguous. */
  alt: SemanticRole | null
}

export type OracleToken = {
  start: number
  end: number
  text: string
  label: OracleLabel
}

/**
 * The languages the compiler API can read.
 *
 * JSON is deliberately absent: a JSON file has no identifiers, so there is no
 * second opinion to compare the role mapping against. Its fixture suite pins
 * the roles directly. Python and CSS are absent for the same reason and one
 * more: the TypeScript compiler API cannot read them at all, so there is no
 * second opinion to have.
 */
export type OracleLanguage = Exclude<LanguageId, 'json' | 'python' | 'css'>

/**
 * The file name and script kind each language is read with.
 *
 * The compiler reads the script kind from the file name, so the name is not
 * decoration: it decides how the source is parsed. The two travel together,
 * because a name without its kind, or a kind without its name, would parse
 * the source as the wrong language.
 */
const SCRIPT: Record<OracleLanguage, { file: string; kind: ts.ScriptKind }> = {
  typescript: { file: 'oracle.ts', kind: ts.ScriptKind.TS },
  tsx: { file: 'oracle.tsx', kind: ts.ScriptKind.TSX },
  javascript: { file: 'oracle.js', kind: ts.ScriptKind.JS },
}

function isDefinitionName(parent: ts.Node, id: ts.Identifier): boolean {
  switch (parent.kind) {
    case ts.SyntaxKind.FunctionDeclaration:
    case ts.SyntaxKind.FunctionExpression:
    case ts.SyntaxKind.ClassDeclaration:
    case ts.SyntaxKind.ClassExpression:
    case ts.SyntaxKind.InterfaceDeclaration:
    case ts.SyntaxKind.TypeAliasDeclaration:
    case ts.SyntaxKind.EnumDeclaration:
    case ts.SyntaxKind.ModuleDeclaration:
    case ts.SyntaxKind.MethodDeclaration:
    case ts.SyntaxKind.MethodSignature:
    case ts.SyntaxKind.GetAccessor:
    case ts.SyntaxKind.SetAccessor:
    case ts.SyntaxKind.PropertyDeclaration:
    case ts.SyntaxKind.PropertySignature:
    case ts.SyntaxKind.EnumMember:
    case ts.SyntaxKind.TypeParameter:
      return (parent as { name?: ts.Node }).name === id
    default:
      return false
  }
}

/**
 * Is `node` the OUTERMOST QualifiedName of its chain?
 *
 * `ts.server.PluginCreateInfo` parses as QualifiedName(left=QualifiedName(ts, server), right=PluginCreateInfo).
 * The outer `right` is the TYPE; the inner `right` is a NAMESPACE segment.
 */
function isFinalQualifiedNameSegment(node: ts.QualifiedName): boolean {
  let current: ts.Node = node
  while (current.parent && ts.isQualifiedName(current.parent)) current = current.parent
  return current === node
}

function isParameterOwnedBinding(bindingElement: ts.BindingElement): boolean {
  const owner = bindingElement.parent
  const declaration = owner && owner.parent
  return !!declaration && declaration.kind === ts.SyntaxKind.Parameter
}

/** Is `node` the tag name of the JSX element that contains it? */
function isJsxTagName(node: ts.Node): boolean {
  const parent = node.parent
  if (!parent) return false
  if (
    !ts.isJsxOpeningElement(parent) &&
    !ts.isJsxSelfClosingElement(parent) &&
    !ts.isJsxClosingElement(parent)
  ) {
    return false
  }
  return parent.tagName === node
}

function classifyIdentifier(id: ts.Identifier): OracleLabel {
  const parent = id.parent
  if (!parent) return { role: 'variable', alt: null }
  const grandparent = parent.parent

  // ---- import ----
  if (ts.isImportSpecifier(parent)) return { role: 'import', alt: null }
  if (ts.isImportClause(parent) && parent.name === id) return { role: 'import', alt: null }
  if (ts.isNamespaceImport(parent) && parent.name === id) return { role: 'import', alt: null }
  if (ts.isImportEqualsDeclaration(parent) && parent.name === id)
    return { role: 'import', alt: null }

  // ---- export ----
  if (ts.isExportSpecifier(parent)) return { role: 'export', alt: null }
  if (ts.isNamespaceExportDeclaration(parent) && parent.name === id)
    return { role: 'export', alt: null }

  // ---- parameter ----
  if (parent.kind === ts.SyntaxKind.Parameter && (parent as ts.ParameterDeclaration).name === id) {
    return { role: 'parameter', alt: null }
  }

  // ---- definition: the name of a NAMED ENTITY ----
  if (isDefinitionName(parent, id)) {
    if (parent.kind === ts.SyntaxKind.TypeParameter)
      return { role: 'definition', alt: 'type-reference' }
    if (ts.isEnumMember(parent)) return { role: 'definition', alt: 'property' }
    if (ts.isPropertySignature(parent)) return { role: 'definition', alt: 'property' }
    if (ts.isPropertyDeclaration(parent)) return { role: 'definition', alt: 'property' }
    return { role: 'definition', alt: null }
  }

  // ---- call ----
  if (ts.isCallExpression(parent) && parent.expression === id) return { role: 'call', alt: null }
  if (ts.isTaggedTemplateExpression(parent) && parent.tag === id) return { role: 'call', alt: null }
  if (ts.isDecorator(parent) && parent.expression === id) return { role: 'property', alt: null }

  // ---- constructor ----
  if (ts.isNewExpression(parent) && parent.expression === id)
    return { role: 'type-reference', alt: null }

  // ---- member access ----
  if (ts.isPropertyAccessExpression(parent) && parent.name === id) {
    // The last name of a JSX member tag - `<Context.Provider />` - is the
    // component, so it is a class reference, not a property of the object
    // before the dot.
    if (isJsxTagName(parent)) return { role: 'type-reference', alt: 'property' }
    if (grandparent && ts.isCallExpression(grandparent) && grandparent.expression === parent) {
      return { role: 'call', alt: null }
    }
    if (grandparent && ts.isNewExpression(grandparent) && grandparent.expression === parent) {
      return { role: 'type-reference', alt: null }
    }
    if (grandparent && ts.isImportTypeNode(grandparent))
      return { role: 'type-reference', alt: null }
    if (grandparent && ts.isExpressionWithTypeArguments(grandparent)) {
      return { role: 'type-reference', alt: null }
    }
    return { role: 'property', alt: null }
  }

  // ---- type positions ----
  // `value as const` parses the keyword `const` as an identifier in a type
  // reference. It is a keyword there, not the name of a type.
  if (id.text === 'const' && ts.isTypeReferenceNode(parent) && parent.typeName === id) {
    return { role: 'keyword', alt: null }
  }
  if (ts.isTypeReferenceNode(parent) && parent.typeName === id)
    return { role: 'type-reference', alt: null }
  if (ts.isExpressionWithTypeArguments(parent) && parent.expression === id) {
    return { role: 'type-reference', alt: 'variable' }
  }
  if (ts.isQualifiedName(parent)) {
    if (parent.right === id) {
      if (parent.parent && ts.isImportEqualsDeclaration(parent.parent)) {
        return { role: 'variable', alt: null }
      }
      if (!isFinalQualifiedNameSegment(parent)) return { role: 'variable', alt: null }
      if (parent.parent && ts.isTypeQueryNode(parent.parent)) {
        if (ts.isImportTypeNode(parent.parent.exprName))
          return { role: 'type-reference', alt: null }
        return { role: 'property', alt: null }
      }
      return { role: 'type-reference', alt: null }
    }
    return { role: 'variable', alt: null }
  }
  if (ts.isTypeQueryNode(parent) && parent.exprName === id) return { role: 'variable', alt: null }
  if (ts.isTypePredicateNode(parent) && parent.parameterName === id)
    return { role: 'variable', alt: null }

  // ---- object literals ----
  if (ts.isPropertyAssignment(parent) && parent.name === id) {
    return { role: 'property', alt: 'definition' }
  }
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === id) {
    return { role: 'variable', alt: 'property' }
  }

  // ---- bindings ----
  if (ts.isBindingElement(parent)) {
    if (parent.propertyName === id) return { role: 'property', alt: null }
    if (parent.name === id) {
      if (isParameterOwnedBinding(parent)) return { role: 'parameter', alt: null }
      return { role: 'variable', alt: null }
    }
  }
  if (ts.isVariableDeclaration(parent) && parent.name === id) return { role: 'variable', alt: null }
  if (ts.isNamedTupleMember(parent) && parent.name === id) {
    return { role: 'definition', alt: 'property' }
  }

  // ---- JSX ----
  if (
    (ts.isJsxOpeningElement(parent) ||
      ts.isJsxSelfClosingElement(parent) ||
      ts.isJsxClosingElement(parent)) &&
    parent.tagName === id
  ) {
    const first = id.text.charAt(0)
    if (first === first.toUpperCase() && first !== first.toLowerCase()) {
      return { role: 'type-reference', alt: 'variable' }
    }
    return { role: 'variable', alt: 'type-reference' }
  }
  if (ts.isJsxAttribute(parent) && parent.name === id) return { role: 'property', alt: null }

  // ---- labels ----
  if (
    (ts.isLabeledStatement(parent) ||
      ts.isBreakStatement(parent) ||
      ts.isContinueStatement(parent)) &&
    parent.label === id
  ) {
    return { role: 'variable', alt: null }
  }

  return { role: 'variable', alt: null }
}

function classifyPrivateIdentifier(id: ts.PrivateIdentifier): OracleLabel {
  const parent = id.parent
  if (parent && ts.isPropertyDeclaration(parent) && parent.name === id) {
    return { role: 'definition', alt: 'property' }
  }
  if (parent && ts.isPropertyAccessExpression(parent) && parent.name === id) {
    if (
      parent.parent &&
      ts.isCallExpression(parent.parent) &&
      parent.parent.expression === parent
    ) {
      return { role: 'call', alt: null }
    }
  }
  return { role: 'property', alt: null }
}

/**
 * Every identifier in the source, with the role the compiler API gives it.
 *
 * The language decides how the source is parsed: TSX must be parsed as TSX, or
 * the JSX in it is a syntax error. JavaScript must be parsed as JavaScript, or
 * the compiler reads a `.ts` file's syntax (`as`, type annotations) as an
 * expression. The file name carries the extension the compiler reads the
 * script kind from.
 */
export function oracleTokens(
  source: string,
  language: OracleLanguage = 'typescript',
): OracleToken[] {
  const file = ts.createSourceFile(
    SCRIPT[language].file,
    source,
    ts.ScriptTarget.Latest,
    true,
    SCRIPT[language].kind,
  )
  const tokens: OracleToken[] = []

  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      tokens.push({
        start: node.getStart(file),
        end: node.getEnd(),
        text: node.text,
        label: classifyIdentifier(node),
      })
    } else if (ts.isPrivateIdentifier(node)) {
      tokens.push({
        start: node.getStart(file),
        end: node.getEnd(),
        text: node.text,
        label: classifyPrivateIdentifier(node),
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)

  return tokens
}
