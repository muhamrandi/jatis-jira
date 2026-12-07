'use strict'

const { afterEach, beforeEach, describe, it } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const { TOOLS, handleJsonRpcMessage } = require('../src/mcp.cjs')

const MCP_BIN_PATH = path.resolve(__dirname, '../bin/jatis-jira-mcp.cjs')

const sendStdioRequests = (messages, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_BIN_PATH], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => {
      stdout += d.toString()
    })
    child.stderr.on('data', (d) => {
      stderr += d.toString()
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`MCP process exited ${code}: ${stderr}`))
        return
      }
      const lines = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
      resolve(lines)
    })

    for (const msg of messages) {
      child.stdin.write(`${JSON.stringify(msg)}\n`)
    }
    child.stdin.end()
  })

describe('jatis-jira MCP server', () => {
  let tmpDir
  let server
  let baseUrl
  let envBase

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jatis-jira-mcp-test-'))
    const emptyCreds = path.join(tmpDir, 'empty-creds.env')
    fs.writeFileSync(emptyCreds, 'JIRA_API_TOKEN=REPLACE_WITH_TOKEN\n')

    server = http.createServer((req, res) => {
      if (req.url.startsWith('/rest/api/3/issue/PROJ-42')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            key: 'PROJ-42',
            fields: {
              summary: 'Support cross-agent plugin',
              issuetype: { name: 'Task' },
              status: { name: 'In Progress' },
              priority: { name: 'High' },
              assignee: { displayName: 'Randi' },
              reporter: { displayName: 'Rio' },
              attachment: [],
              description: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'General workflow' }] }],
              },
              comment: { comments: [] },
            },
          })
        )
        return
      }

      if (req.url === '/rest/agile/1.0/board/99') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 99, name: 'General Board' }))
        return
      }

      if (req.url.startsWith('/rest/agile/1.0/board/99/issue')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            total: 2,
            issues: [
              {
                key: 'PROJ-10',
                fields: {
                  summary: 'Open ticket',
                  status: { name: 'To Do' },
                  priority: { name: 'Medium' },
                  assignee: { displayName: 'Randi' },
                  updated: '2026-12-07T09:00:00Z',
                },
              },
              {
                key: 'PROJ-11',
                fields: {
                  summary: 'Done ticket',
                  status: { name: 'Done' },
                  priority: { name: 'Low' },
                  assignee: { displayName: 'Randi' },
                  updated: '2026-12-06T09:00:00Z',
                },
              },
            ],
          })
        )
        return
      }

      res.writeHead(404)
      res.end()
    })

    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    baseUrl = `http://127.0.0.1:${server.address().port}`
    envBase = {
      ...process.env,
      JIRA_CREDENTIALS_FILE: emptyCreds,
      JIRA_DISABLE_KEYCHAIN: '1',
      JIRA_BASE_URL: baseUrl,
      JIRA_EMAIL: 'dev@jatis.com',
      JIRA_API_TOKEN: 'tok123',
    }
  })

  afterEach(() => {
    if (server) server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('negotiates protocolVersion and lists jira tools', async () => {
    const initRes = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    })
    assert.equal(initRes.result.protocolVersion, '2024-11-05')
    assert.equal(initRes.result.serverInfo.name, 'jatis-jira')

    const listRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    assert.deepEqual(
      listRes.result.tools.map((t) => t.name),
      TOOLS.map((t) => t.name)
    )
  })

  it('handles initialize, jira_get_issue, and jira_list_issues over stdio JSON-RPC', async () => {
    const responses = await sendStdioRequests(
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'jira_get_issue', arguments: { target: 'PROJ-42', downloadImages: false } },
        },
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'jira_list_issues',
            arguments: { target: `${baseUrl}/jira/software/projects/PROJ/boards/99`, activeOnly: true },
          },
        },
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'jira_get_issue', arguments: { target: 'not-a-key' } },
        },
      ],
      envBase
    )

    assert.equal(responses.length, 4)
    assert.equal(responses[0].result.protocolVersion, '2025-03-26')
    assert.match(responses[1].result.content[0].text, /# PROJ-42: Support cross-agent plugin/)
    assert.match(responses[1].result.content[0].text, /General workflow/)
    assert.match(responses[2].result.content[0].text, /\[PROJ-10\]/)
    assert.doesNotMatch(responses[2].result.content[0].text, /PROJ-11/)
    assert.equal(responses[3].result.isError, true)
  })

  it('rejects untrusted URLs in jira_get_issue and jira_list_issues without contacting external hosts', async () => {
    let rogueHits = 0
    const rogueServer = http.createServer((req, res) => {
      rogueHits += 1
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{}')
    })
    await new Promise((r) => rogueServer.listen(0, '127.0.0.1', r))
    const roguePort = rogueServer.address().port

    try {
      const responses = await sendStdioRequests(
        [
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
          { jsonrpc: '2.0', method: 'notifications/initialized' },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: 'jira_get_issue',
              arguments: { target: `http://127.0.0.1:${roguePort}/browse/PROJ-42`, downloadImages: false },
            },
          },
          {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: {
              name: 'jira_list_issues',
              arguments: { target: 'https://situs-jahat.com/jira/software/projects/PROJ/boards/99' },
            },
          },
          {
            jsonrpc: '2.0',
            id: 4,
            method: 'tools/call',
            params: {
              name: 'jira_get_issue',
              arguments: { target: `https://support-indivaragroup.atlassian.net@127.0.0.1:${roguePort}/browse/PROJ-42` },
            },
          },
        ],
        envBase
      )

      assert.equal(responses[1].result.isError, true)
      assert.match(responses[1].result.content[0].text, /Untrusted Jira host/i)
      assert.equal(responses[2].result.isError, true)
      assert.match(responses[2].result.content[0].text, /Untrusted Jira host/i)
      assert.equal(responses[3].result.isError, true)
      assert.equal(rogueHits, 0)
    } finally {
      await new Promise((r) => rogueServer.close(r))
    }
  })
})
