'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'])
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024

const ISSUE_FIELDS = [
  'summary',
  'status',
  'issuetype',
  'priority',
  'assignee',
  'reporter',
  'parent',
  'labels',
  'description',
  'comment',
  'attachment',
  'created',
  'updated',
]

const LIST_FIELDS = ['summary', 'status', 'issuetype', 'priority', 'assignee', 'created', 'updated']

class JiraApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'JiraApiError'
    this.status = status
  }
}

const parseTarget = (input, explicitJql = '') => {
  if (explicitJql) {
    return {
      mode: 'jql',
      jql: explicitJql.trim(),
      baseUrlOverride: '',
      groupBy: '',
    }
  }

  const trimmed = String(input || '').trim()
  if (!trimmed) return { mode: 'invalid' }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      const baseUrlOverride = parsed.origin
      const selectedIssue = parsed.searchParams.get('selectedIssue')
      if (selectedIssue && /^[A-Za-z][A-Za-z0-9]+-\d+$/i.test(selectedIssue)) {
        return { mode: 'issue', key: selectedIssue.toUpperCase(), baseUrlOverride }
      }

      const browseMatch = /\/browse\/([A-Za-z][A-Za-z0-9]+-\d+)\b/i.exec(parsed.pathname)
      if (browseMatch) {
        return { mode: 'issue', key: browseMatch[1].toUpperCase(), baseUrlOverride }
      }

      const boardMatch = /\/boards\/(\d+)/i.exec(parsed.pathname)
      const rapidView = parsed.searchParams.get('rapidView')
      const boardId = boardMatch?.[1] || (rapidView && /^\d+$/.test(rapidView) ? rapidView : '')
      if (boardId) {
        return {
          mode: 'board',
          boardId,
          jql: parsed.searchParams.get('filter') || parsed.searchParams.get('jql') || '',
          groupBy: parsed.searchParams.get('groupBy') || '',
          baseUrlOverride,
        }
      }

      const jqlParam = parsed.searchParams.get('jql') || parsed.searchParams.get('filter')
      if (jqlParam) {
        return {
          mode: 'jql',
          jql: jqlParam,
          groupBy: parsed.searchParams.get('groupBy') || '',
          baseUrlOverride,
        }
      }

      const fallbackKey = /\b([A-Za-z][A-Za-z0-9]+-\d+)\b/i.exec(parsed.pathname)
      if (fallbackKey) {
        return { mode: 'issue', key: fallbackKey[1].toUpperCase(), baseUrlOverride }
      }
    } catch {
      return { mode: 'invalid' }
    }
  }

  const keyMatch = /^([A-Za-z][A-Za-z0-9]+-\d+)$/i.exec(trimmed)
  if (keyMatch) {
    return { mode: 'issue', key: keyMatch[1].toUpperCase(), baseUrlOverride: '' }
  }

  return { mode: 'invalid' }
}

const isImageAttachment = (att) => {
  const mime = String(att?.mimeType || '').toLowerCase()
  const ext = path.extname(String(att?.filename || '')).toLowerCase()
  return mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)
}

const sanitizeFilename = (name, fallback) => {
  const base = path
    .basename(String(name || fallback || 'attachment'))
    .replace(/[^A-Za-z0-9._-]/g, '_')
  return base || 'attachment'
}

const downloadAttachment = async (att, targetDir, authHeader) => {
  const filename = sanitizeFilename(att.filename, att.id)
  const filePath = path.join(targetDir, `${att.id}-${filename}`)
  const res = await fetch(att.content, {
    headers: { Authorization: authHeader },
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    throw new JiraApiError(`HTTP ${res.status} downloading ${att.filename}`, res.status)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(filePath, buf)
  return filePath
}

const jiraFetchJson = async (url, config, init = {}) => {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: config.authHeader,
      Accept: 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new JiraApiError(
      `Jira API error HTTP ${res.status} (${url}): ${errText.slice(0, 300)}`,
      res.status
    )
  }
  return res.json()
}

const fetchIssue = async (key, config, options = {}) => {
  const apiUrl = `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(key)}?fields=${encodeURIComponent(ISSUE_FIELDS.join(','))}`
  const issue = await jiraFetchJson(apiUrl, config)

  const attachments = Array.isArray(issue.fields?.attachment) ? issue.fields.attachment : []
  const attachmentById = new Map()
  const attachmentByName = new Map()
  const outDir = options.outDir || path.join(os.tmpdir(), `jira-${key}`)

  for (const att of attachments) {
    const entry = { ...att, localPath: '' }
    const shouldDownload =
      (options.allAttachments || (options.downloadImages && isImageAttachment(att))) &&
      (!att.size || att.size <= MAX_DOWNLOAD_BYTES)

    if (shouldDownload && att.content) {
      try {
        entry.localPath = await downloadAttachment(att, outDir, config.authHeader)
      } catch (err) {
        entry.downloadError = err.message
      }
    }
    attachmentById.set(String(att.id), entry)
    if (att.filename) {
      attachmentByName.set(String(att.filename).toLowerCase(), entry)
    }
  }

  return {
    issue,
    attachmentById,
    attachmentByName,
  }
}

const fetchBoardIssues = async (boardId, jql, config, maxItems = 200) => {
  const board = await jiraFetchJson(`${config.baseUrl}/rest/agile/1.0/board/${encodeURIComponent(boardId)}`, config)
  const issues = []
  let startAt = 0
  let total = 0
  const cap = Math.max(1, Number(maxItems) || 200)

  while (issues.length < cap) {
    const pageSize = Math.min(100, cap - issues.length)
    const params = new URLSearchParams({
      startAt: String(startAt),
      maxResults: String(pageSize),
      fields: LIST_FIELDS.join(','),
    })
    if (jql) params.set('jql', jql)

    const page = await jiraFetchJson(
      `${config.baseUrl}/rest/agile/1.0/board/${encodeURIComponent(boardId)}/issue?${params.toString()}`,
      config
    )
    total = Number(page.total ?? issues.length)
    const batch = Array.isArray(page.issues) ? page.issues : []
    issues.push(...batch)
    startAt += batch.length
    if (batch.length === 0 || issues.length >= total) break
  }

  return {
    source: 'board',
    board,
    jql,
    total,
    issues: issues.slice(0, cap),
  }
}

const fetchJqlIssues = async (jql, config, maxItems = 100) => {
  const issues = []
  let nextPageToken = undefined
  const cap = Math.max(1, Number(maxItems) || 100)

  while (issues.length < cap) {
    const pageSize = Math.min(100, cap - issues.length)
    const body = {
      jql,
      fields: LIST_FIELDS,
      maxResults: pageSize,
      ...(nextPageToken ? { nextPageToken } : {}),
    }

    const page = await jiraFetchJson(`${config.baseUrl}/rest/api/3/search/jql`, config, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    const batch = Array.isArray(page.issues) ? page.issues : []
    issues.push(...batch)
    if (!page.nextPageToken || page.isLast || batch.length === 0) break
    nextPageToken = page.nextPageToken
  }

  return {
    source: 'jql',
    jql,
    total: issues.length,
    issues: issues.slice(0, cap),
  }
}

module.exports = {
  JiraApiError,
  fetchBoardIssues,
  fetchIssue,
  fetchJqlIssues,
  isImageAttachment,
  parseTarget,
  sanitizeFilename,
}
