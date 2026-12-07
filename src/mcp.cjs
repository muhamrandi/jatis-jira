'use strict'

const { version } = require('../package.json')
const { loadConfig } = require('./config.cjs')
const { fetchBoardIssues, fetchIssue, fetchJqlIssues, parseTarget } = require('./client.cjs')
const { filterIssues, formatIssueListMarkdown, formatIssueMarkdown } = require('./formatters.cjs')

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
])
const DEFAULT_PROTOCOL_VERSION = '2025-03-26'

const TOOLS = [
  {
    name: 'jira_get_issue',
    description:
      'Fetch a single Jira Cloud issue (summary, status, metadata, ADF Markdown description/tables/links, comments, and downloaded image attachments) by issue key or URL.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['target'],
      properties: {
        target: {
          type: 'string',
          description: 'Jira issue key (e.g. PROJ-123) or Jira browse/board selectedIssue URL.',
        },
        downloadImages: {
          type: 'boolean',
          default: true,
          description: 'Download image attachments to the OS temp directory (default: true).',
        },
        allAttachments: {
          type: 'boolean',
          default: false,
          description: 'Download all attachments up to 15 MB instead of images only (default: false).',
        },
        outDir: {
          type: 'string',
          description: 'Optional custom output directory for downloaded attachments.',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'json'],
          default: 'markdown',
          description: 'Response format: markdown (default) or json.',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'jira_list_issues',
    description:
      'List Jira Cloud issues from a Jira Software board URL (honoring filter and groupBy params), a JQL search URL, or a direct JQL query.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: {
          type: 'string',
          description: 'Jira board URL (/boards/<id>?filter=...&groupBy=...) or Jira search URL (?jql=...).',
        },
        jql: {
          type: 'string',
          description: 'Direct JQL query (e.g. "project = PROJ AND status != Done ORDER BY updated DESC").',
        },
        groupBy: {
          type: 'string',
          enum: ['status', 'assignee', 'none'],
          description: 'Grouping mode for Markdown output (defaults to URL groupBy or status).',
        },
        activeOnly: {
          type: 'boolean',
          default: false,
          description: 'Exclude Closed, Done, and Cancelled issues (default: false).',
        },
        excludeStatuses: {
          type: 'array',
          items: { type: 'string' },
          description: 'Additional status names to exclude from output.',
        },
        max: {
          type: 'integer',
          minimum: 1,
          maximum: 500,
          description: 'Maximum number of issues to fetch (default: 200 for board, 100 for JQL).',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'json'],
          default: 'markdown',
          description: 'Response format: markdown (default) or json.',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
]

const textResult = (text, isError = false) => ({
  content: [{ type: 'text', text }],
  ...(isError ? { isError: true } : {}),
})

const missingCredentialsMessage = (config) =>
  `Jira credentials are not configured.\n` +
  `Configure JIRA_EMAIL and JIRA_API_TOKEN (and optionally JIRA_BASE_URL) via env vars, ` +
  `${config.credentialsPath}, or macOS Keychain ("${config.keychainService}").\n` +
  `Create an API token at: https://id.atlassian.com/manage-profile/security/api-tokens`

const handleGetIssue = async (args = {}) => {
  const target = String(args.target || '').trim()
  if (!target) {
    return textResult('Missing required argument: "target" (issue key or URL).', true)
  }

  const parsedTarget = parseTarget(target)
  if (parsedTarget.mode !== 'issue') {
    return textResult(
      `Expected a single Jira issue key or issue URL, got mode "${parsedTarget.mode}" for "${target}". Use jira_list_issues for board URLs or JQL.`,
      true
    )
  }

  const config = loadConfig(parsedTarget.baseUrlOverride)
  if (!config.valid) {
    return textResult(missingCredentialsMessage(config), true)
  }

  const { issue, attachmentById, attachmentByName } = await fetchIssue(parsedTarget.key, config, {
    downloadImages: args.downloadImages !== false,
    allAttachments: Boolean(args.allAttachments),
    outDir: args.outDir ? String(args.outDir) : '',
  })

  if (args.format === 'json') {
    return textResult(
      JSON.stringify(
        {
          issue,
          attachments: Array.from(attachmentById.values()),
        },
        null,
        2
      )
    )
  }

  return textResult(formatIssueMarkdown(issue, config.baseUrl, { attachmentById, attachmentByName }))
}

const handleListIssues = async (args = {}) => {
  const target = String(args.target || '').trim()
  const jql = String(args.jql || '').trim()
  if (!target && !jql) {
    return textResult('Provide at least one of "target" (board/search URL) or "jql".', true)
  }

  const parsedTarget = parseTarget(target, jql)
  if (parsedTarget.mode === 'invalid') {
    return textResult(`Invalid Jira board URL or JQL target: "${target || jql}".`, true)
  }
  if (parsedTarget.mode === 'issue') {
    return textResult(
      `"${target}" resolves to single issue ${parsedTarget.key}. Call jira_get_issue instead.`,
      true
    )
  }

  const config = loadConfig(parsedTarget.baseUrlOverride)
  if (!config.valid) {
    return textResult(missingCredentialsMessage(config), true)
  }

  const listResult =
    parsedTarget.mode === 'board'
      ? await fetchBoardIssues(parsedTarget.boardId, parsedTarget.jql, config, args.max)
      : await fetchJqlIssues(parsedTarget.jql, config, args.max)

  const filterOpts = {
    activeOnly: Boolean(args.activeOnly),
    excludeStatuses: Array.isArray(args.excludeStatuses) ? args.excludeStatuses : [],
  }
  const filteredIssues = filterIssues(listResult.issues, filterOpts)

  if (args.format === 'json') {
    return textResult(JSON.stringify({ ...listResult, issues: filteredIssues }, null, 2))
  }

  const effectiveGroupBy = args.groupBy || parsedTarget.groupBy || 'status'
  return textResult(
    formatIssueListMarkdown(listResult, config.baseUrl, {
      ...filterOpts,
      groupBy: effectiveGroupBy,
    })
  )
}

const callTool = async (name, args) => {
  try {
    if (name === 'jira_get_issue') return await handleGetIssue(args)
    if (name === 'jira_list_issues') return await handleListIssues(args)
    return textResult(`Unknown tool: ${name}`, true)
  } catch (err) {
    return textResult(`jatis-jira error: ${err?.message || err}`, true)
  }
}

const negotiateProtocolVersion = (requested) =>
  SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : DEFAULT_PROTOCOL_VERSION

const handleJsonRpcMessage = async (msg) => {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  }

  const { id, method, params } = msg
  const hasId = id !== undefined && id !== null

  if (!method || typeof method !== 'string') {
    return hasId
      ? { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } }
      : null
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: negotiateProtocolVersion(params?.protocolVersion),
        capabilities: { tools: {} },
        serverInfo: { name: 'jatis-jira', version },
      },
    }
  }

  if (method.startsWith('notifications/')) {
    return null
  }

  if (method === 'ping') {
    return hasId ? { jsonrpc: '2.0', id, result: {} } : null
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
  }

  if (method === 'tools/call') {
    const result = await callTool(params?.name, params?.arguments || {})
    return { jsonrpc: '2.0', id, result }
  }

  if (method === 'prompts/list') {
    return { jsonrpc: '2.0', id, result: { prompts: [] } }
  }

  if (method === 'resources/list') {
    return { jsonrpc: '2.0', id, result: { resources: [] } }
  }

  return hasId
    ? { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
    : null
}

const startServer = (input = process.stdin, output = process.stdout) => {
  let buffer = ''
  let queue = Promise.resolve()

  const writeMessage = (payload) => {
    if (payload) {
      output.write(`${JSON.stringify(payload)}\n`)
    }
  }

  const processLine = async (rawLine) => {
    const line = rawLine.replace(/\r$/, '').trim()
    if (!line) return
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      writeMessage({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    const response = await handleJsonRpcMessage(parsed)
    writeMessage(response)
  }

  input.setEncoding('utf8')
  input.on('data', (chunk) => {
    buffer += chunk
    let newlineIndex = buffer.indexOf('\n')
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex)
      buffer = buffer.slice(newlineIndex + 1)
      queue = queue.then(() => processLine(line))
      newlineIndex = buffer.indexOf('\n')
    }
  })

  input.on('end', () => {
    if (buffer.trim()) {
      const tail = buffer
      buffer = ''
      queue = queue.then(() => processLine(tail))
    }
  })
}

module.exports = {
  TOOLS,
  callTool,
  handleJsonRpcMessage,
  negotiateProtocolVersion,
  startServer,
}
