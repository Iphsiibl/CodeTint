/**
 * D1g - the corrected two-channel architecture, measured.
 *
 * D1d/D1f established that the tint role cannot come from a node-type lookup
 * table, and that it cannot come from a per-leaf lookup either. It comes from
 * an INNERMOST-ANCESTOR paint over community highlight queries:
 *
 *   CHANNEL 1 - TINT    : highlights + locals + authored role rules
 *                         -> leaf roles -> flat Segment list
 *   CHANNEL 2 - OUTLINE : tags + authored outline rules
 *                         -> definition/reference sites -> nested OutlineNode tree
 *
 * The grammar's queries/tags.scm belongs to CHANNEL 2 only: it captures the
 * PARENT node, so merging it into the tint stack would paint whole function
 * bodies as one role.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery, predicateAudit } from './lib/rewrite.mjs'
import { paintTree, ROLES } from './lib/roles.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const Q = path.resolve('queries')
const readQ = (p) => readFileSync(path.join(Q, p), 'utf8')

/** the community query set, resolved through `; inherits:` (see fetch-queries.mjs) */
const NVM = {
  ecmaHighlights: 'nvim/ecma__highlights.scm',
  ecmaLocals: 'nvim/ecma__locals.scm',
  tsHighlights: 'nvim/typescript__highlights.scm',
  tsLocals: 'nvim/typescript__locals.scm',
  jsxHighlights: 'nvim/jsx__highlights.scm',
}

/**
 * Per-language configuration.
 *
 * `captureRestrictions` limits a capture name to specific node types. It
 * exists because the community ECMA query set carries a JavaScript-only
 * heuristic - `((identifier) @type (#lua-match? @type "^[A-Z]"))` - that
 * classifies any capitalised identifier as a type. TypeScript has a real
 * `type_identifier` node, so in TS/TSX the heuristic must not apply, or
 * every `Foo` used as a value would be painted as a type reference.
 */
const LANG_CONFIG = {
  typescript: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
    tint: [NVM.ecmaHighlights, NVM.tsHighlights, NVM.ecmaLocals, NVM.tsLocals, 'authored/typescript.scm'],
    outline: ['authored/typescript-outline.scm'],
    captureRestrictions: { type: ['type_identifier', 'predefined_type'] },
    samples: [
      'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts',
      'corpus/ts/TypeScript-5.9.2/src/compiler/program.ts',
      'corpus/ts/TypeScript-5.9.2/src/services/services.ts',
    ],
  },
  tsx: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
    tint: [
      NVM.ecmaHighlights,
      NVM.tsHighlights,
      NVM.jsxHighlights,
      NVM.ecmaLocals,
      NVM.tsLocals,
      'authored/typescript.scm',
    ],
    outline: ['authored/typescript-outline.scm'],
    captureRestrictions: { type: ['type_identifier', 'predefined_type'] },
    samples: ['corpus/tsx/query-main/packages/react-query/src/useQuery.ts'],
  },
}

function loadPart(spec) {
  if (spec === 'tags') {
    return readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/tags.scm'), 'utf8')
  }
  return readQ(spec)
}

/** group query captures by the node they attach to */
function groupCaptures(query, root) {
  const byNode = new Map()
  for (const cap of query.captures(root)) {
    if (!byNode.has(cap.node.id)) byNode.set(cap.node.id, [])
    byNode.get(cap.node.id).push(cap.name)
  }
  return byNode
}

const results = {}

for (const lang of Object.keys(LANG_CONFIG)) {
  const cfg = LANG_CONFIG[lang]
  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(cfg.wasm))))
  parser.setLanguage(language)

  const tintParts = cfg.tint.map((p) => ({ path: p, source: rewriteQuery(loadPart(p)) }))
  const tintSource = tintParts.map((p) => p.source).join('\n')
  const tintQuery = new Query(language, tintSource)
  const tintAudit = predicateAudit(tintSource)

  const outlineParts = cfg.outline.map((p) => ({ path: p, source: rewriteQuery(loadPart(p)) }))
  const outlineSource = outlineParts.map((p) => p.source).join('\n')
  let outlineQuery = null
  let outlineError = null
  try {
    outlineQuery = new Query(language, outlineSource)
  } catch (e) {
    outlineError = String(e.message ?? e)
  }

  const entry = {
    lang,
    tintStack: tintParts.map((p) => ({ path: p.path, bytes: p.source.length })),
    tintSourceBytes: tintSource.length,
    tintPredicateAudit: tintAudit,
    outlineStack: outlineParts.map((p) => ({ path: p.path, bytes: p.source.length })),
    outlineSourceBytes: outlineSource.length,
    outlineError,
    captureRestrictions: cfg.captureRestrictions ?? null,
    samples: [],
  }

  for (const sampleRel of cfg.samples) {
    const file = path.resolve(sampleRel)
    const src = readFileSync(file, 'utf8')
    const tree = parser.parse(src)

    const capsByNode = groupCaptures(tintQuery, tree.rootNode)
    const painted = paintTree(tree.rootNode, capsByNode, {
      restrictions: cfg.captureRestrictions ?? null,
    })

    // outline channel: collect definition sites, then nest them by span
    let outlineNodes = []
    if (outlineQuery) {
      for (const cap of outlineQuery.captures(tree.rootNode)) {
        if (!cap.name.startsWith('outline.')) continue
        outlineNodes.push({
          kind: cap.name.slice('outline.'.length),
          start: cap.node.startIndex,
          end: cap.node.endIndex,
        })
      }
    }

    entry.samples.push({
      file: sampleRel.replace(/\\/g, '/'),
      bytes: src.length,
      lines: src.split('\n').length,
      leaves: painted.stats.leaves,
      segments: painted.segments.length,
      avgSegmentBytes: +(src.length / Math.max(1, painted.segments.length)).toFixed(1),
      colouredPct: painted.stats.colouredPct,
      unknownPct: painted.stats.unknownPct,
      roleCounts: painted.stats.roleCounts,
      topUnknownNodeTypes: painted.stats.topUnknownNodeTypes,
      unmappedCaptures: painted.stats.unmappedCaptures,
      outlineSites: outlineNodes.length,
      outlineKinds: outlineNodes.reduce((acc, n) => {
        acc[n.kind] = (acc[n.kind] ?? 0) + 1
        return acc
      }, {}),
    })
  }

  const totalLeaves = entry.samples.reduce((n, s) => n + s.leaves, 0)
  const totalColoured = entry.samples.reduce((n, s) => n + (s.leaves - (s.roleCounts.unknown ?? 0)), 0)
  entry.aggregate = {
    leaves: totalLeaves,
    colouredPct: +((totalColoured / totalLeaves) * 100).toFixed(2),
    rolesPresent: [...new Set(entry.samples.flatMap((s) => Object.keys(s.roleCounts)))].sort(),
    rolesMissing: ROLES.filter((r) => !entry.samples.some((s) => s.roleCounts[r])),
  }

  results[lang] = entry

  console.log(`\n== ${lang} ==`)
  console.log(`   tint stack ${tintSource.length} B   outline stack ${outlineSource.length} B`)
  for (const s of entry.samples) {
    console.log(
      `   ${s.file}\n     leaves ${s.leaves}  segments ${s.segments} (avg ${s.avgSegmentBytes} B)  coloured ${s.colouredPct}%  outline sites ${s.outlineSites}`,
    )
    console.log('     roles:', Object.entries(s.roleCounts).map(([r, c]) => `${r}:${c}`).join(' '))
    if (s.unmappedCaptures.length) {
      console.log('     unmapped:', s.unmappedCaptures.map((u) => `${u.capture}:${u.count}`).join(' '))
    }
    if (s.topUnknownNodeTypes.length) {
      console.log('     top unknown:', s.topUnknownNodeTypes.map((u) => `${u.type}:${u.count}`).join(' '))
    }
  }
  console.log(`   aggregate coloured ${entry.aggregate.colouredPct}%   roles missing: ${entry.aggregate.rolesMissing.join(', ') || '(none)'}`)
}

writeFileSync(path.resolve('out/d1g-architecture.json'), JSON.stringify(results, null, 2))
console.log('\nwrote out/d1g-architecture.json')
