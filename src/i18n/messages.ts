/**
 * The interface catalogue.
 *
 * Every string the interface shows comes from here, so the interface can be
 * translated without touching a component. Keys are dotted names of what the
 * string is, not of where it appears.
 */
import type { SemanticRole } from '../core/types'

export const LOCALES = ['en', 'zh'] as const
export type Locale = (typeof LOCALES)[number]

export const MESSAGES = {
  en: {
    'app.title': 'CodeTint',
    'app.tagline': 'Paste code, see it coloured by what it is.',
    'input.label': 'Source code',
    'input.placeholder': 'Paste TypeScript here…',
    'input.language': 'Language',
    'output.label': 'Tinted output',
    'output.legend': 'Roles',
    'output.palette': 'Palette',
    'output.codeView': 'Tinted source',
    'ui.language': 'Language',
    'stats.coverage': 'Byte coverage',
    'stats.segments': 'Segments',
    'stats.leaves': 'Leaves',
    'stats.unknown': 'Unclassified',
    'status.analysing': 'Analysing…',
    'status.ready': 'Ready',
    'status.empty': 'Paste some code to begin.',
    'status.error': 'Could not analyse the input.',
    'status.parseError': 'The input did not parse cleanly; the tint is partial.',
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
    'locale.en': 'English',
    'locale.zh': '中文',
    'palette.dark': 'Dark',
    'palette.light': 'Light',
    'palette.high-contrast': 'High contrast',
  },
  zh: {
    'app.title': 'CodeTint',
    'app.tagline': '粘贴代码，用颜色标出它的结构。',
    'input.label': '源代码',
    'input.placeholder': '在这里粘贴 TypeScript…',
    'input.language': '语言',
    'output.label': '着色结果',
    'output.legend': '角色',
    'output.palette': '配色',
    'output.codeView': '着色后的源码',
    'ui.language': '语言',
    'stats.coverage': '字节覆盖率',
    'stats.segments': '片段数',
    'stats.leaves': '叶节点数',
    'stats.unknown': '未分类',
    'status.analysing': '分析中…',
    'status.ready': '就绪',
    'status.empty': '粘贴代码开始。',
    'status.error': '无法分析输入内容。',
    'status.parseError': '输入未能完整解析，着色结果不完整。',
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
    'locale.en': 'English',
    'locale.zh': '中文',
    'palette.dark': '深色',
    'palette.light': '浅色',
    'palette.high-contrast': '高对比度',
  },
} as const satisfies Record<Locale, Record<string, string>>

export type MessageKey = keyof (typeof MESSAGES)['en']

/** The catalogue text for one key in one locale. */
export function t(locale: Locale, key: MessageKey): string {
  return MESSAGES[locale][key]
}

/** The catalogue name of a semantic role. */
export function roleLabel(locale: Locale, role: SemanticRole): string {
  return t(locale, `role.${role}` as MessageKey)
}
