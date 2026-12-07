'use strict'

const applyTextMarks = (text, marks = []) => {
  let out = text
  for (const mark of marks) {
    if (mark?.type === 'strong') out = `**${out}**`
    else if (mark?.type === 'em') out = `*${out}*`
    else if (mark?.type === 'strike') out = `~~${out}~~`
    else if (mark?.type === 'code') out = `\`${out.replace(/`/g, '\\`')}\``
    else if (mark?.type === 'link' && mark?.attrs?.href) {
      out = `[${out}](${mark.attrs.href})`
    }
  }
  return out
}

const resolveMediaMarkdown = (node, ctx = {}) => {
  const attrs = node.attrs || {}
  const attachmentById = ctx.attachmentById || new Map()
  const attachmentByName = ctx.attachmentByName || new Map()
  const matched =
    (attrs.id ? attachmentById.get(String(attrs.id)) : null) ||
    (attrs.alt ? attachmentByName.get(String(attrs.alt).toLowerCase()) : null)
  const label = attrs.alt || matched?.filename || attrs.id || 'attachment'
  const target = matched?.localPath || matched?.content || attrs.url || ''
  return target ? `![${label}](${target})` : `[attachment: ${label}]`
}

const renderInlineNodes = (nodes = [], ctx = {}) => {
  let out = ''
  for (const node of nodes) {
    if (!node) continue
    switch (node.type) {
      case 'text':
        out += applyTextMarks(node.text || '', node.marks)
        break
      case 'hardBreak':
        out += '\n'
        break
      case 'mention':
        out += node.attrs?.text || `@${node.attrs?.id || 'user'}`
        break
      case 'emoji':
        out += node.attrs?.text || node.attrs?.shortName || ''
        break
      case 'date':
        out += node.attrs?.timestamp
          ? new Date(Number(node.attrs.timestamp)).toISOString().slice(0, 10)
          : ''
        break
      case 'status':
        out += `[${node.attrs?.text || 'STATUS'}]`
        break
      case 'inlineCard':
        out += node.attrs?.url ? `[${node.attrs.url}](${node.attrs.url})` : ''
        break
      case 'mediaInline':
        out += resolveMediaMarkdown(node, ctx)
        break
      default:
        if (Array.isArray(node.content)) {
          out += renderInlineNodes(node.content, ctx)
        }
        break
    }
  }
  return out
}

const renderList = (node, ordered, ctx, depth = 0) => {
  const indent = '  '.repeat(depth)
  const items = Array.isArray(node.content) ? node.content : []
  const lines = []
  items.forEach((item, index) => {
    const prefix = ordered ? `${index + 1}. ` : '- '
    const children = Array.isArray(item.content) ? item.content : []
    const itemParts = []
    for (const child of children) {
      if (child.type === 'bulletList') {
        itemParts.push(renderList(child, false, ctx, depth + 1))
      } else if (child.type === 'orderedList') {
        itemParts.push(renderList(child, true, ctx, depth + 1))
      } else {
        itemParts.push(renderBlockNode(child, ctx, depth + 1).trim())
      }
    }
    const [first, ...rest] = itemParts.filter(Boolean)
    lines.push(`${indent}${prefix}${first || ''}`)
    for (const extra of rest) {
      lines.push(extra.startsWith('  ') ? extra : `${indent}  ${extra}`)
    }
  })
  return lines.join('\n')
}

const renderTable = (node, ctx) => {
  const rows = Array.isArray(node.content) ? node.content : []
  if (rows.length === 0) return ''

  const renderedRows = rows.map((row) => {
    const cells = Array.isArray(row.content) ? row.content : []
    return cells.map((cell) => {
      const blocks = Array.isArray(cell.content) ? cell.content : []
      return blocks
        .map((b) => renderBlockNode(b, ctx).trim())
        .filter(Boolean)
        .join('<br>')
        .replace(/\|/g, '\\|')
        .replace(/\n+/g, '<br>')
    })
  })

  const colCount = Math.max(...renderedRows.map((r) => r.length), 1)
  const normalizeRow = (r) => Array.from({ length: colCount }, (_, i) => r[i] ?? '')

  const header = normalizeRow(renderedRows[0])
  const separator = Array.from({ length: colCount }, () => '---')
  const body = renderedRows.slice(1).map(normalizeRow)

  return [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n')
}

const renderBlockNode = (node, ctx = {}, depth = 0) => {
  if (!node) return ''
  switch (node.type) {
    case 'doc':
      return (node.content || [])
        .map((child) => renderBlockNode(child, ctx, depth).trim())
        .filter(Boolean)
        .join('\n\n')
    case 'paragraph':
      return renderInlineNodes(node.content, ctx)
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.level || 2), 1), 6)
      return `${'#'.repeat(level)} ${renderInlineNodes(node.content, ctx)}`
    }
    case 'bulletList':
      return renderList(node, false, ctx, depth)
    case 'orderedList':
      return renderList(node, true, ctx, depth)
    case 'blockquote':
      return (node.content || [])
        .map((child) => renderBlockNode(child, ctx, depth))
        .join('\n')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')
    case 'panel': {
      const panelType = String(node.attrs?.panelType || 'note').toUpperCase()
      const inner = (node.content || [])
        .map((child) => renderBlockNode(child, ctx, depth))
        .join('\n')
      return `> **[${panelType}]**\n${inner
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')}`
    }
    case 'codeBlock': {
      const lang = node.attrs?.language || ''
      const text = (node.content || []).map((c) => c.text || '').join('')
      return `\`\`\`${lang}\n${text}\n\`\`\``
    }
    case 'rule':
      return '---'
    case 'table':
      return renderTable(node, ctx)
    case 'mediaSingle':
    case 'mediaGroup':
      return (node.content || [])
        .map((child) => resolveMediaMarkdown(child, ctx))
        .filter(Boolean)
        .join('\n')
    case 'media':
      return resolveMediaMarkdown(node, ctx)
    case 'blockCard':
    case 'embedCard':
      return node.attrs?.url ? `- [${node.attrs.url}](${node.attrs.url})` : ''
    default:
      if (Array.isArray(node.content)) {
        return node.content.map((child) => renderBlockNode(child, ctx, depth)).join('\n')
      }
      return ''
  }
}

const stripControlChars = (value) =>
  String(value ?? '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b[@-Z\\^_]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '')

const adfToMarkdown = (adf, ctx = {}) => {
  if (!adf) return '_No description_'
  if (typeof adf === 'string') return stripControlChars(adf).trim() || '_No description_'
  const rendered = stripControlChars(renderBlockNode(adf, ctx)).trim()
  return rendered || '_No description_'
}

module.exports = {
  adfToMarkdown,
  renderBlockNode,
  renderInlineNodes,
  stripControlChars,
}
