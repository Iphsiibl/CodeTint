// d5-probe4.mjs — empirically determine web-tree-sitter offset units for parse(string)
import fs from 'node:fs'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'

await Parser.init()

const wasmPath = path.join(process.cwd(), 'node_modules', 'tree-sitter-typescript', 'tree-sitter-typescript.wasm')
const lang = await Language.load(new Uint8Array(fs.readFileSync(wasmPath)))

// A string with non-ASCII characters BEFORE and INSIDE identifiers.
// 'é' is 2 bytes in UTF-8, 1 UTF-16 code unit.
const src = [
  'const café = 1;',       // café
  'const 中文 = 2;',       // CJK
  'const plain = 3;',
].join('\n')

const srcBytes = Buffer.from(src, 'utf8')
console.log('source JS length (UTF-16 units):', src.length)
console.log('source UTF-8 byte length       :', srcBytes.length)
console.log('')

const parser = new Parser()
parser.setLanguage(lang)

const tree = parser.parse(src)
const root = tree.rootNode

console.log('--- leaves via parse(JS string) ---')
const walk = (node, out = []) => {
  if (node.childCount === 0) out.push(node)
  for (let i = 0; i < node.childCount; i++) walk(node.child(i), out)
  return out
}
for (const leaf of walk(root)) {
  console.log(
    `type=${leaf.type.padEnd(12)} startIndex=${String(leaf.startIndex).padStart(3)} endIndex=${String(leaf.endIndex).padStart(3)}` +
    ` jsText=${JSON.stringify(src.slice(leaf.startIndex, leaf.endIndex))}` +
    ` byteText=${JSON.stringify(srcBytes.slice(leaf.startIndex, leaf.endIndex).toString('utf8'))}`,
  )
}

console.log('')
console.log('--- same file parsed from a UTF-8 buffer callback ---')
const tree2 = parser.parse((index) => {
  // emulate the buffer API: return a Buffer slice starting at byte index
  return srcBytes.subarray(index)
})
for (const leaf of walk(tree2.rootNode)) {
  console.log(
    `type=${leaf.type.padEnd(12)} startIndex=${String(leaf.startIndex).padStart(3)} endIndex=${String(leaf.endIndex).padStart(3)}` +
    ` jsText=${JSON.stringify(src.slice(leaf.startIndex, leaf.endIndex))}`,
  )
}
