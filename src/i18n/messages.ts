/**
 * The interface catalogue.
 *
 * Every string the interface shows comes from here, so the interface can be
 * translated without touching a component. Keys are dotted names of what the
 * string is, not of where it appears.
 */
import type {
  Diagnostic,
  FindingFacts,
  FindingRule,
  FindingSeverity,
  OutlineKind,
  SemanticRole,
} from '../core/types'

export const LOCALES = ['en', 'zh'] as const
export type Locale = (typeof LOCALES)[number]

export const MESSAGES = {
  en: {
    'app.title': 'CodeTint',
    'app.tagline': 'Paste code, see it coloured by what it is.',
    'input.label': 'Source code',
    'input.placeholder': 'Paste code here…',
    'input.language': 'Language',
    'format.label': 'Format',
    'format.running': 'Formatting…',
    'format.changed': 'Formatted.',
    'format.unchanged': 'Already formatted; there is nothing to change.',
    'format.options': 'Format options',
    'format.option.semi': 'Semicolons',
    'format.option.quote': 'Quotes',
    'format.quote.single': 'Single',
    'format.quote.double': 'Double',
    'format.option.tabWidth': 'Indent width',
    'format.option.printWidth': 'Print width',
    'format.option.trailingComma': 'Trailing commas',
    'format.trailingComma.none': 'None',
    'format.trailingComma.es5': 'ES5 only',
    'format.trailingComma.all': 'Everywhere',
    'format.option.useTabs': 'Indent with tabs',
    'format.option.bracketSpacing': 'Space inside brackets',
    'format.option.arrowParens': 'Arrow parentheses',
    'format.arrowParens.always': 'Always',
    'format.arrowParens.avoid': 'Avoid',
    'output.label': 'Tinted output',
    'output.legend': 'Roles',
    'output.palette': 'Palette',
    'output.codeView': 'Tinted source',
    'output.view': 'Output view',
    'output.tinted': 'Tinted',
    'output.plain': 'Plain text',
    'output.plainText': 'Plain source text',
    'output.highlighted': 'Highlighted {count} occurrences of that name.',
    'outline.label': 'Outline',
    'outline.empty': 'Nothing is defined here yet.',
    'outline.lines': '{count} lines',
    'outline.oneLine': '1 line',
    'line.label': 'Line {line}',
    'outline.kind.import': 'import',
    'outline.kind.export': 'export',
    'outline.kind.function': 'function',
    'outline.kind.method': 'method',
    'outline.kind.class': 'class',
    'outline.kind.interface': 'interface',
    'outline.kind.type': 'type',
    'outline.kind.enum': 'enum',
    'outline.kind.constant': 'const',
    'outline.kind.property': 'property',
    'outline.kind.rule': 'rule',
    'findings.label': 'Findings',
    'findings.count': '{count} findings',
    'findings.empty': 'Nothing to report here.',
    'findings.showing': 'Showing {shown} of {total} findings.',
    'findings.filter.label': 'Filter by severity',
    'findings.filter.all': 'All',
    'findings.smells': 'Smells',
    'findings.markers': 'Markers',
    'findings.severity.info': 'Info',
    'findings.severity.warning': 'Warning',
    'findings.severity.concern': 'Concern',
    'finding.rule.deep-nesting': 'Deep nesting',
    'finding.rule.long-line': 'Long line',
    'finding.rule.long-function': 'Long function',
    'finding.rule.long-parameter-list': 'Long parameter list',
    'finding.rule.loose-equality': 'Loose equality',
    'finding.rule.console-statement': 'Console statement',
    'finding.rule.todo-comment': 'TODO marker',
    'finding.rule.empty-catch': 'Empty catch',
    'finding.rule.var-declaration': 'var declaration',
    'finding.explain.deep-nesting':
      'This decision sits {actual} levels deep, at the limit of {limit}.',
    'finding.explain.long-line':
      'This line is {actual} characters long, over the limit of {limit}.',
    'finding.explain.long-function':
      'This function is {actual} lines long, over the limit of {limit}.',
    'finding.explain.long-parameter-list':
      'This function takes {actual} parameters, over the limit of {limit}.',
    'finding.explain.loose-equality':
      'This comparison uses == or !=, which compares the values as text.',
    'finding.explain.console-statement':
      'This writes to the console, which is rarely wanted in code that ships.',
    'finding.explain.todo-comment': 'This comment leaves a TODO, FIXME or HACK marker behind.',
    'finding.explain.empty-catch': 'This catch handles nothing, so the error goes unnoticed.',
    'finding.explain.var-declaration':
      'This declares a var, whose scope is the whole function rather than a block.',
    'ui.language': 'Language',
    'stats.coverage': 'Byte coverage',
    'stats.segments': 'Segments',
    'stats.leaves': 'Leaves',
    'stats.unknown': 'Unclassified',
    'status.analysing': 'Analysing…',
    'status.loadingGrammar': 'Loading grammar…',
    'timing.grammar': 'Grammar {ms} ms',
    'timing.grammarCached': 'Grammar cached',
    'timing.grammarSkipped': 'No grammar loaded',
    'timing.analysis': 'Analysis {ms} ms',
    'status.ready': 'Ready',
    'status.empty': 'Paste some code to begin.',
    'status.error': 'Could not analyse the input.',
    'status.parseError': 'The input did not parse cleanly; the tint is partial.',
    'diagnostic.input.tooLarge':
      'The input is over the size budget ({detail}); formatting is skipped and findings are limited.',
    'diagnostic.language.unknown':
      'No grammar matched this input ({detail}); showing a coarse tint.',
    'diagnostic.parse.failed': 'The input did not parse cleanly ({detail}); the tint is partial.',
    'diagnostic.format.failed': 'The formatting failed: {detail}',
    'diagnostic.format.noFormatter': 'This language has no formatter, so nothing was formatted.',
    'diagnostic.format.partMissing': 'The formatter is incomplete: {detail}',
    'diagnostics.label': 'Notices',
    'role.definition': 'Definition',
    'role.call': 'Call',
    'role.type-reference': 'Type reference',
    'role.import': 'Import',
    'role.export': 'Export',
    'role.keyword': 'Keyword',
    'role.operator': 'Operator',
    'role.punctuation': 'Punctuation',
    'role.property': 'Property',
    'role.variable': 'Variable',
    'role.parameter': 'Parameter',
    'role.string': 'String',
    'role.number': 'Number',
    'role.boolean': 'Boolean',
    'role.null': 'Null',
    'role.comment': 'Comment',
    'role.unknown': 'Unclassified',
    'language.typescript': 'TypeScript',
    'language.tsx': 'TSX / JSX',
    'language.javascript': 'JavaScript',
    'language.json': 'JSON',
    'language.python': 'Python',
    'language.css': 'CSS',
    'language.auto': 'Detect automatically',
    'language.unknown': 'Unknown',
    'detection.detected': 'Detected {language} ({confidence}% confidence).',
    'detection.none': 'No language matched; showing a coarse tint.',
    'format.skippedLarge': 'Skipped: the input is over the size budget.',
    'format.skippedUnknown': 'Skipped: no grammar matched the input.',
    'format.skippedNoFormatter': 'Skipped: this language has no formatter.',
    'format.noOptions':
      "No style options: this language is formatted with its formatter's own defaults.",
    'locale.en': 'English',
    'locale.zh': '中文',
    'palette.dark': 'Dark',
    'palette.light': 'Light',
    'palette.high-contrast': 'High contrast',
    'share.copy': 'Copy code',
    'share.copied': 'Copied to the clipboard.',
    'share.copyFailed': 'Could not copy the code: {detail}',
    'share.link': 'Share link',
    'share.building': 'Building the link…',
    'share.linkCopied': 'Link copied. The code travels inside the link.',
    'share.linkReady': 'Link ready, but copying it failed: {detail}',
    'share.url': 'Share link',
    'share.tooLarge':
      'This snippet is too large for a link: {length} characters of fragment, over the limit of {limit}. Nothing was copied.',
    'share.notice.restored': 'Restored the code and palette from the link.',
    'share.notice.malformed': 'This link could not be read: {detail}',
    'share.notice.tooLarge': 'This link is too long to open: {detail}',
    'share.notice.unsupported': 'This browser cannot open the link: {detail}',
  },
  zh: {
    'app.title': 'CodeTint',
    'app.tagline': '粘贴代码，用颜色标出它的结构。',
    'input.label': '源代码',
    'input.placeholder': '在这里粘贴代码…',
    'input.language': '语言',
    'format.label': '格式化',
    'format.running': '正在格式化…',
    'format.changed': '已格式化。',
    'format.unchanged': '代码已经是格式化后的样子，无需更改。',
    'format.options': '格式化选项',
    'format.option.semi': '分号',
    'format.option.quote': '引号',
    'format.quote.single': '单引号',
    'format.quote.double': '双引号',
    'format.option.tabWidth': '缩进宽度',
    'format.option.printWidth': '行宽',
    'format.option.trailingComma': '尾随逗号',
    'format.trailingComma.none': '不写',
    'format.trailingComma.es5': '仅 ES5',
    'format.trailingComma.all': '全部',
    'format.option.useTabs': '使用制表符缩进',
    'format.option.bracketSpacing': '括号内留空格',
    'format.option.arrowParens': '箭头函数括号',
    'format.arrowParens.always': '总是',
    'format.arrowParens.avoid': '省略',
    'output.label': '着色结果',
    'output.legend': '角色',
    'output.palette': '配色',
    'output.codeView': '着色后的源码',
    'output.view': '输出视图',
    'output.tinted': '着色',
    'output.plain': '纯文本',
    'output.plainText': '纯文本源码',
    'output.highlighted': '已高亮该名称的 {count} 处。',
    'outline.label': '结构大纲',
    'outline.empty': '这里还没有定义任何内容。',
    'outline.lines': '{count} 行',
    'outline.oneLine': '1 行',
    'line.label': '第 {line} 行',
    'outline.kind.import': '导入',
    'outline.kind.export': '导出',
    'outline.kind.function': '函数',
    'outline.kind.method': '方法',
    'outline.kind.class': '类',
    'outline.kind.interface': '接口',
    'outline.kind.type': '类型',
    'outline.kind.enum': '枚举',
    'outline.kind.constant': '常量',
    'outline.kind.property': '属性',
    'outline.kind.rule': '规则',
    'findings.label': '问题清单',
    'findings.count': '{count} 个问题',
    'findings.empty': '这里没有问题。',
    'findings.showing': '显示 {shown} 项，共 {total} 项。',
    'findings.filter.label': '按严重程度筛选',
    'findings.filter.all': '全部',
    'findings.smells': '坏味道',
    'findings.markers': '标记',
    'findings.severity.info': '提示',
    'findings.severity.warning': '警告',
    'findings.severity.concern': '严重',
    'finding.rule.deep-nesting': '嵌套过深',
    'finding.rule.long-line': '行过长',
    'finding.rule.long-function': '函数过长',
    'finding.rule.long-parameter-list': '参数过多',
    'finding.rule.loose-equality': '宽松相等',
    'finding.rule.console-statement': '控制台输出',
    'finding.rule.todo-comment': 'TODO 标记',
    'finding.rule.empty-catch': '空的 catch',
    'finding.rule.var-declaration': 'var 声明',
    'finding.explain.deep-nesting': '这个判断已经嵌套了 {actual} 层，达到 {limit} 层的上限。',
    'finding.explain.long-line': '这一行有 {actual} 个字符，超过了 {limit} 个的上限。',
    'finding.explain.long-function': '这个函数有 {actual} 行，超过了 {limit} 行的上限。',
    'finding.explain.long-parameter-list': '这个函数有 {actual} 个参数，超过了 {limit} 个的上限。',
    'finding.explain.loose-equality': '这里用 == 或 != 比较，会把值按文本比较。',
    'finding.explain.console-statement': '这里向控制台输出，发布的代码里通常不需要这样。',
    'finding.explain.todo-comment': '这条注释留下了 TODO、FIXME 或 HACK 标记。',
    'finding.explain.empty-catch': '这个 catch 什么也没处理，错误会被悄悄吞掉。',
    'finding.explain.var-declaration': '这里用了 var，它的作用域是整个函数，而不是一个代码块。',
    'ui.language': '语言',
    'stats.coverage': '字节覆盖率',
    'stats.segments': '片段数',
    'stats.leaves': '叶节点数',
    'stats.unknown': '未分类',
    'status.analysing': '分析中…',
    'status.loadingGrammar': '加载语法中…',
    'timing.grammar': '语法 {ms} 毫秒',
    'timing.grammarCached': '语法已缓存',
    'timing.grammarSkipped': '未加载语法',
    'timing.analysis': '分析 {ms} 毫秒',
    'status.ready': '就绪',
    'status.empty': '粘贴代码开始。',
    'status.error': '无法分析输入内容。',
    'status.parseError': '输入未能完整解析，着色结果不完整。',
    'diagnostic.input.tooLarge': '输入超出大小预算（{detail}），已跳过格式化并限制问题列表。',
    'diagnostic.language.unknown': '没有语法匹配该输入（{detail}），显示粗略着色。',
    'diagnostic.parse.failed': '输入未能完整解析（{detail}），着色结果不完整。',
    'diagnostic.format.failed': '格式化失败：{detail}',
    'diagnostic.format.noFormatter': '这种语言没有格式化器，因此没有进行格式化。',
    'diagnostic.format.partMissing': '格式化器缺少组件：{detail}',
    'diagnostics.label': '提示',
    'role.definition': '定义',
    'role.call': '调用',
    'role.type-reference': '类型引用',
    'role.import': '导入',
    'role.export': '导出',
    'role.keyword': '关键字',
    'role.operator': '运算符',
    'role.punctuation': '标点',
    'role.property': '属性',
    'role.variable': '变量',
    'role.parameter': '参数',
    'role.string': '字符串',
    'role.number': '数字',
    'role.boolean': '布尔值',
    'role.null': '空值',
    'role.comment': '注释',
    'role.unknown': '未分类',
    'language.typescript': 'TypeScript',
    'language.tsx': 'TSX / JSX',
    'language.javascript': 'JavaScript',
    'language.json': 'JSON',
    'language.python': 'Python',
    'language.css': 'CSS',
    'language.auto': '自动检测',
    'language.unknown': '未知',
    'detection.detected': '检测为 {language}（置信度 {confidence}%）。',
    'detection.none': '未匹配到语言，显示粗略着色。',
    'format.skippedLarge': '已跳过：输入超出大小预算。',
    'format.skippedUnknown': '已跳过：没有匹配该输入的语法。',
    'format.skippedNoFormatter': '已跳过：这种语言没有格式化器。',
    'format.noOptions': '没有样式选项：这种语言按其格式化器自身的默认设置排版。',
    'locale.en': 'English',
    'locale.zh': '中文',
    'palette.dark': '深色',
    'palette.light': '浅色',
    'palette.high-contrast': '高对比度',
    'share.copy': '复制代码',
    'share.copied': '已复制到剪贴板。',
    'share.copyFailed': '无法复制代码：{detail}',
    'share.link': '分享链接',
    'share.building': '正在生成链接…',
    'share.linkCopied': '链接已复制，代码就在链接里。',
    'share.linkReady': '链接已生成，但复制失败：{detail}',
    'share.url': '分享链接',
    'share.tooLarge':
      '这段代码太大，放不进链接：片段长度 {length} 个字符，超过 {limit} 个的上限。没有复制任何内容。',
    'share.notice.restored': '已从链接恢复代码和配色。',
    'share.notice.malformed': '无法读取这个链接：{detail}',
    'share.notice.tooLarge': '这个链接太长，无法打开：{detail}',
    'share.notice.unsupported': '这个浏览器打不开这个链接：{detail}',
  },
} as const satisfies Record<Locale, Record<string, string>>

export type MessageKey = keyof (typeof MESSAGES)['en']

/** The catalogue text for one key in one locale. */
export function t(locale: Locale, key: MessageKey): string {
  return MESSAGES[locale][key]
}

/**
 * The catalogue text for one key in one locale, with its placeholders filled.
 *
 * A placeholder is written `{name}` in the catalogue and replaced with the
 * value given here, so the catalogue stays a plain table of strings and the
 * sentence keeps its shape in every language.
 */
export function tWith(
  locale: Locale,
  key: MessageKey,
  values: Record<string, string | number>,
): string {
  let text = t(locale, key)
  for (const [name, value] of Object.entries(values)) {
    text = text.replaceAll(`{${name}}`, String(value))
  }
  return text
}

/** The catalogue name of a semantic role. */
export function roleLabel(locale: Locale, role: SemanticRole): string {
  return t(locale, `role.${role}` as MessageKey)
}

/** The catalogue name of an outline kind. */
export function outlineKindLabel(locale: Locale, kind: OutlineKind): string {
  return t(locale, `outline.kind.${kind}` as MessageKey)
}

/** The catalogue name of a finding rule. */
export function findingRuleLabel(locale: Locale, rule: FindingRule): string {
  return t(locale, `finding.rule.${rule}` as MessageKey)
}

/** The catalogue name of a severity. */
export function findingSeverityLabel(locale: Locale, severity: FindingSeverity): string {
  return t(locale, `findings.severity.${severity}` as MessageKey)
}

/**
 * The sentence that reports a diagnostic.
 *
 * The detail fills the placeholder, so the sentence says what went wrong in
 * the language the reader is reading in, and the tool's own words stay whole.
 */
export function diagnosticExplanation(locale: Locale, diagnostic: Diagnostic): string {
  return tWith(locale, `diagnostic.${diagnostic.code}` as MessageKey, { detail: diagnostic.detail })
}

/**
 * The sentence that explains a finding.
 *
 * The facts a rule measured fill the placeholders of the sentence, so the
 * explanation says what was found rather than only what kind of thing it was.
 * A rule that measures nothing has no placeholders to fill.
 */
export function findingExplanation(locale: Locale, rule: FindingRule, facts: FindingFacts): string {
  const values: Record<string, string | number> = {}
  if (facts.actual !== undefined) values.actual = facts.actual
  if (facts.limit !== undefined) values.limit = facts.limit
  return tWith(locale, `finding.explain.${rule}` as MessageKey, values)
}
