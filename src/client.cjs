'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isLoopbackHost } = require('./config.cjs')

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'])
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024
const MAX_REDIRECTS = 3
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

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
      if (parsed.username || parsed.password) {
        return { mode: 'invalid' }
      }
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
  if (!base || base === '.' || base === '..') return 'attachment'
  return base
}

const assertSafeHttpsOrLoopbackUrl = (rawUrl) => {
  const parsed = new URL(rawUrl)
  if (parsed.username || parsed.password) {
    throw new JiraApiError(`Credentials in URL "${parsed.origin}" are not allowed.`)
  }
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))
  ) {
    throw new JiraApiError(`Refusing insecure redirect protocol "${parsed.protocol}".`)
  }
  return parsed
}

const fetchWithSafeRedirects = async (url, config, init = {}, allowCrossOriginWithoutAuth = false) => {
  let currentUrl = assertSafeHttpsOrLoopbackUrl(url).toString()
  let currentInit = { ...init }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const parsedCurrent = new URL(currentUrl)
    const isTrustedOrigin = parsedCurrent.origin === config.baseUrl
    if (!allowCrossOriginWithoutAuth && !isTrustedOrigin) {
      throw new JiraApiError(
        `Refusing request to untrusted origin "${parsedCurrent.origin}" (expected "${config.baseUrl}").`
      )
    }

    const headers = { ...(currentInit.headers || {}) }
    if (isTrustedOrigin) {
      headers.Authorization = config.authHeader
    } else {
      delete headers.Authorization
    }

    const { timeoutMs = 15000, ...fetchInit } = currentInit
    const res = await fetch(currentUrl, {
      ...fetchInit,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })

    if (!REDIRECT_STATUSES.has(res.status)) {
      return res
    }

    const location = res.headers.get('location')
    if (!location) {
      throw new JiraApiError(`HTTP ${res.status} redirect missing Location header (${currentUrl})`, res.status)
    }

    const nextParsed = assertSafeHttpsOrLoopbackUrl(new URL(location, currentUrl).toString())
    if (!allowCrossOriginWithoutAuth && nextParsed.origin !== config.baseUrl) {
      throw new JiraApiError(
        `Refusing cross-origin Jira API redirect to "${nextParsed.origin}".`,
        res.status
      )
    }

    currentUrl = nextParsed.toString()
    if (res.status === 301 || res.status === 302 || res.status === 303) {
      currentInit = {
        ...currentInit,
        method: 'GET',
        body: undefined,
      }
    }
  }

  throw new JiraApiError(`Too many redirects fetching "${url}".`)
}

const downloadAttachment = async (att, targetDir, config) => {
  const safeId = String(att.id || '0').replace(/[^A-Za-z0-9_-]/g, '_') || '0'
  const filename = sanitizeFilename(att.filename, safeId)
  const targetRoot = path.resolve(targetDir)
  const filePath = path.resolve(targetRoot, `${safeId}-${filename}`)
  if (!filePath.startsWith(targetRoot + path.sep)) {
    throw new JiraApiError(`Unsafe attachment output path for "${att.filename}".`)
  }

  // Only send Authorization to the configured Jira origin; follow CDN redirects without auth.
  const initialOrigin = new URL(att.content).origin
  if (initialOrigin !== config.baseUrl) {
    throw new JiraApiError(
      `Refusing attachment download from untrusted origin "${initialOrigin}".`
    )
  }

  const res = await fetchWithSafeRedirects(
    att.content,
    config,
    { timeoutMs: 20000 },
    true
  )
  if (!res.ok) {
    throw new JiraApiError(`HTTP ${res.status} downloading ${att.filename}`, res.status)
  }

  const declaredLength = Number(res.headers.get('content-length') || 0)
  if (declaredLength > MAX_DOWNLOAD_BYTES) {
    throw new JiraApiError(`Attachment "${att.filename}" exceeds ${MAX_DOWNLOAD_BYTES} bytes limit.`)
  }

  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new JiraApiError(`Attachment "${att.filename}" exceeds ${MAX_DOWNLOAD_BYTES} bytes limit.`)
  }

  fs.mkdirSync(targetRoot, { recursive: true })
  fs.writeFileSync(filePath, buf)
  return filePath
}

const jiraFetchJson = async (url, config, init = {}) => {
  const res = await fetchWithSafeRedirects(
    url,
    config,
    {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.headers || {}),
      },
      timeoutMs: 15000,
    },
    false
  )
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
        entry.localPath = await downloadAttachment(att, outDir, config)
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
