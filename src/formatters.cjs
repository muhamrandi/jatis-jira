'use strict'

const { adfToMarkdown, stripControlChars } = require('./adf.cjs')

const INACTIVE_STATUSES = new Set(['closed', 'done', 'cancelled', 'canceled'])

const formatIssueMarkdown = (issue, baseUrl, ctx = {}) => {
  const fields = issue.fields || {}
  const lines = []
  lines.push(`# ${issue.key}: ${fields.summary || ''}`)
  lines.push('')
  lines.push(`- **URL:** ${baseUrl}/browse/${issue.key}`)
  lines.push(
    `- **Type:** ${fields.issuetype?.name || '-'} | **Status:** ${fields.status?.name || '-'} | **Priority:** ${fields.priority?.name || '-'}`
  )
  lines.push(
    `- **Assignee:** ${fields.assignee?.displayName || 'Unassigned'} | **Reporter:** ${fields.reporter?.displayName || '-'}`
  )
  if (fields.parent?.key) {
    lines.push(`- **Parent:** ${fields.parent.key} — ${fields.parent.fields?.summary || ''}`)
  }
  if (Array.isArray(fields.labels) && fields.labels.length > 0) {
    lines.push(`- **Labels:** ${fields.labels.join(', ')}`)
  }
  lines.push('')
  lines.push('## Description')
  lines.push('')
  lines.push(adfToMarkdown(fields.description, ctx))

  const attachments = Array.isArray(fields.attachment) ? fields.attachment : []
  if (attachments.length > 0) {
    lines.push('')
    lines.push('## Attachments')
    lines.push('')
    for (const att of attachments) {
      const localPath = ctx.attachmentById?.get(String(att.id))?.localPath
      const sizeKb = att.size ? `${Math.round(att.size / 1024)} KB` : '-'
      const suffix = localPath ? ` -> saved: \`${localPath}\`` : ` (${att.content})`
      lines.push(`- **${att.filename}** (${att.mimeType || 'unknown'}, ${sizeKb})${suffix}`)
    }
  }

  const comments = Array.isArray(fields.comment?.comments) ? fields.comment.comments : []
  if (comments.length > 0) {
    lines.push('')
    lines.push(`## Comments (${comments.length})`)
    for (const comment of comments.slice(-10)) {
      const author = comment.author?.displayName || 'Unknown'
      const created = String(comment.created || '').slice(0, 16).replace('T', ' ')
      lines.push('')
      lines.push(`### ${author} (${created})`)
      lines.push(adfToMarkdown(comment.body, ctx))
    }
  }

  return stripControlChars(lines.join('\n'))
}

const filterIssues = (issues = [], options = {}) => {
  const excluded = new Set(
    (options.excludeStatuses || []).map((s) => String(s).trim().toLowerCase()).filter(Boolean)
  )
  return issues.filter((issue) => {
    const statusName = String(issue.fields?.status?.name || '').toLowerCase()
    if (options.activeOnly && INACTIVE_STATUSES.has(statusName)) return false
    if (excluded.has(statusName)) return false
    return true
  })
}

const escapeCell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

const formatIssueRow = (issue, baseUrl) => {
  const f = issue.fields || {}
  const keyLink = `[${issue.key}](${baseUrl}/browse/${issue.key})`
  const status = escapeCell(f.status?.name || '-')
  const priority = escapeCell(f.priority?.name || '-')
  const assignee = escapeCell(f.assignee?.displayName || 'Unassigned')
  const updated = escapeCell(String(f.updated || '').slice(0, 10) || '-')
  const summary = escapeCell(String(f.summary || '').trim())
  return `| ${keyLink} | ${status} | ${priority} | ${assignee} | ${updated} | ${summary} |`
}

const groupIssues = (issues, groupBy) => {
  const groups = new Map()
  for (const issue of issues) {
    const label =
      groupBy === 'assignee'
        ? issue.fields?.assignee?.displayName || 'Unassigned'
        : issue.fields?.status?.name || 'Unknown'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(issue)
  }
  return groups
}

const formatIssueListMarkdown = (result, baseUrl, options = {}) => {
  const filtered = filterIssues(result.issues, options)
  const heading =
    result.source === 'board'
      ? `# Board ${result.board?.id}: ${result.board?.name || 'Jira Board'}`
      : '# Jira JQL Search'

  const lines = [heading, '']
  if (result.jql) lines.push(`- **Filter / JQL:** \`${result.jql}\``)
  lines.push(`- **Showing:** ${filtered.length} of ${result.total ?? result.issues.length} issue(s)`)
  lines.push('')

  if (filtered.length === 0) {
    lines.push('_No matching issues._')
    return lines.join('\n')
  }

  const groupBy = options.groupBy || 'status'
  if (groupBy === 'none') {
    lines.push('| Key | Status | Priority | Assignee | Updated | Summary |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const issue of filtered) {
      lines.push(formatIssueRow(issue, baseUrl))
    }
    return lines.join('\n')
  }

  const groups = groupIssues(filtered, groupBy)
  for (const [groupName, items] of groups.entries()) {
    lines.push(`## ${groupName} (${items.length})`)
    lines.push('')
    lines.push('| Key | Status | Priority | Assignee | Updated | Summary |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const issue of items) {
      lines.push(formatIssueRow(issue, baseUrl))
    }
    lines.push('')
  }

  return stripControlChars(lines.join('\n').trim())
}

module.exports = {
  filterIssues,
  formatIssueListMarkdown,
  formatIssueMarkdown,
}
