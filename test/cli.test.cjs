'use strict'

const { afterEach, beforeEach, describe, it } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const execFile = promisify(require('node:child_process').execFile)

const { getCandidateCredentialsPaths } = require('../src/config.cjs')
const { parseTarget } = require('../src/client.cjs')
const BIN_CJS_PATH = path.resolve(__dirname, '../bin/jatis-jira.cjs')
const BIN_SH_PATH = path.resolve(__dirname, '../bin/jatis-jira')

describe('parseTarget', () => {
  it('parses issue keys, browse URLs, selectedIssue, board URLs, and JQL URLs', () => {
    assert.deepEqual(parseTarget('smbava-5179'), {
      mode: 'issue',
      key: 'SMBAVA-5179',
      baseUrlOverride: '',
    })

    assert.deepEqual(
      parseTarget('https://support-indivaragroup.atlassian.net/browse/SMBAVA-5179?focusedCommentId=1'),
      {
        mode: 'issue',
        key: 'SMBAVA-5179',
        baseUrlOverride: 'https://support-indivaragroup.atlassian.net',
      }
    )

    assert.deepEqual(
      parseTarget(
        'https://support-indivaragroup.atlassian.net/jira/software/projects/SMBAVA/boards/4423?selectedIssue=SMBAVA-5066'
      ),
      {
        mode: 'issue',
        key: 'SMBAVA-5066',
        baseUrlOverride: 'https://support-indivaragroup.atlassian.net',
      }
    )

    assert.deepEqual(
      parseTarget(
        'https://support-indivaragroup.atlassian.net/jira/software/projects/SMBAVA/boards/4423?filter=assignee%20IN%20(1,2)&groupBy=assignee'
      ),
      {
        mode: 'board',
        boardId: '4423',
        jql: 'assignee IN (1,2)',
        groupBy: 'assignee',
        baseUrlOverride: 'https://support-indivaragroup.atlassian.net',
      }
    )

    assert.deepEqual(parseTarget('', 'project = SMBAVA'), {
      mode: 'jql',
      jql: 'project = SMBAVA',
      baseUrlOverride: '',
      groupBy: '',
    })
  })
})

describe('jatis-jira CLI E2E', () => {
  let tmpDir
  let server
  let baseUrl
  let envBase

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jatis-jira-test-'))
    const emptyCreds = path.join(tmpDir, 'empty-creds.env')
    fs.writeFileSync(emptyCreds, 'JIRA_API_TOKEN=REPLACE_WITH_TOKEN\n')

    server = http.createServer((req, res) => {
      if (req.headers.authorization !== 'Basic ' + Buffer.from('dev@jatis.com:tok123').toString('base64')) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ message: 'Unauthorized' }))
        return
      }

      if (req.url.startsWith('/rest/api/3/issue/TRAV-1')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            key: 'TRAV-1',
            fields: {
              summary: 'Traversal check',
              issuetype: { name: 'Bug' },
              status: { name: 'In Progress' },
              priority: { name: 'Low' },
              attachment: [
                {
                  id: '../../evil',
                  filename: '../secret.png',
                  mimeType: 'image/png',
                  size: 4,
                  content: `${baseUrl}/att/101`,
                },
              ],
              description: null,
              comment: { comments: [] },
            },
          })
        )
        return
      }

      if (req.url.startsWith('/rest/api/3/issue/SMBAVA-5179')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            key: 'SMBAVA-5179',
            fields: {
              summary: 'Fix Modal Report',
              issuetype: { name: 'Bug' },
              status: { name: 'In Progress' },
              priority: { name: 'Medium' },
              assignee: { displayName: 'Randy' },
              reporter: { displayName: 'Rio' },
              attachment: [
                {
                  id: '101',
                  filename: 'shot.png',
                  mimeType: 'image/png',
                  size: 128,
                  content: `${baseUrl}/att/101`,
                },
              ],
              description: {
                type: 'doc',
                content: [
                  {
                    type: 'embedCard',
                    attrs: { url: 'https://drive.google.com/file/d/demo/view' },
                  },
                ],
              },
              comment: { comments: [] },
            },
          })
        )
        return
      }

      if (req.url === '/att/101') {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(Buffer.from([137, 80, 78, 71]))
        return
      }

      if (req.url === '/rest/agile/1.0/board/4423') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 4423, name: 'SMBAVA Board Bug Tracking' }))
        return
      }

      if (req.url.startsWith('/rest/agile/1.0/board/4423/issue')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            total: 2,
            issues: [
              {
                key: 'SMBAVA-5200',
                fields: {
                  summary: 'Active item',
                  status: { name: 'Analyzed' },
                  priority: { name: 'Medium' },
                  assignee: { displayName: 'Guntur' },
                  updated: '2026-12-07T09:00:00Z',
                },
              },
              {
                key: 'SMBAVA-5162',
                fields: {
                  summary: 'Closed item',
                  status: { name: 'Closed' },
                  priority: { name: 'Medium' },
                  assignee: { displayName: 'Guntur' },
                  updated: '2026-12-04T09:00:00Z',
                },
              },
            ],
          })
        )
        return
      }

      if (req.url === '/rest/api/3/search/jql' && req.method === 'POST') {
        let raw = ''
        req.on('data', (c) => {
          raw += c
        })
        req.on('end', () => {
          const parsed = JSON.parse(raw || '{}')
          if (!parsed.nextPageToken) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(
              JSON.stringify({
                nextPageToken: 'page-2',
                isLast: false,
                issues: [
                  {
                    key: 'SMBAVA-1',
                    fields: {
                      summary: 'First page',
                      status: { name: 'In Progress' },
                      priority: { name: 'High' },
                      assignee: { displayName: 'Randi' },
                      updated: '2026-12-07T01:00:00Z',
                    },
                  },
                ],
              })
            )
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(
              JSON.stringify({
                isLast: true,
                issues: [
                  {
                    key: 'SMBAVA-2',
                    fields: {
                      summary: 'Second page',
                      status: { name: 'In Progress' },
                      priority: { name: 'Low' },
                      assignee: { displayName: 'Randi' },
                      updated: '2026-12-07T02:00:00Z',
                    },
                  },
                ],
              })
            )
          }
        })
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

  it('includes APPDATA credentials path fallback when APPDATA is set', () => {
    const prevCredFile = process.env.JIRA_CREDENTIALS_FILE
    const prevAppData = process.env.APPDATA
    delete process.env.JIRA_CREDENTIALS_FILE
    process.env.APPDATA = path.join(tmpDir, 'AppData', 'Roaming')
    try {
      const candidates = getCandidateCredentialsPaths()
      assert.equal(
        candidates.some((p) => p.endsWith(path.join('jatis-jira', 'credentials.env'))),
        true
      )
    } finally {
      if (prevCredFile === undefined) delete process.env.JIRA_CREDENTIALS_FILE
      else process.env.JIRA_CREDENTIALS_FILE = prevCredFile
      if (prevAppData === undefined) delete process.env.APPDATA
      else process.env.APPDATA = prevAppData
    }
  })

  it('fetches single issue and downloads attachments cross-platform via bin/jatis-jira.cjs', async () => {
    const outDir = path.join(tmpDir, 'att')
    const { stdout } = await execFile(process.execPath, [BIN_CJS_PATH, 'SMBAVA-5179', '--out', outDir], {
      env: envBase,
    })

    assert.match(stdout, /# SMBAVA-5179: Fix Modal Report/)
    assert.match(stdout, /https:\/\/drive\.google\.com\/file\/d\/demo\/view/)
    assert.equal(fs.existsSync(path.join(outDir, '101-shot.png')), true)
  })

  it(
    'executes POSIX wrapper bin/jatis-jira under stripped PATH on macOS/Linux',
    { skip: process.platform === 'win32' },
    async () => {
      const { stdout } = await execFile(BIN_SH_PATH, ['SMBAVA-5179', '--no-download'], {
        env: { ...envBase, PATH: '/usr/bin:/bin' },
      })
      assert.match(stdout, /# SMBAVA-5179: Fix Modal Report/)
    }
  )

  it('fetches board URL list with groupBy=assignee and --active-only', async () => {
    const boardUrl = `${baseUrl}/jira/software/projects/SMBAVA/boards/4423?filter=project%20%3D%20SMBAVA&groupBy=assignee`
    const { stdout } = await execFile(process.execPath, [BIN_CJS_PATH, boardUrl, '--active-only'], {
      env: envBase,
    })

    assert.match(stdout, /# Board 4423: SMBAVA Board Bug Tracking/)
    assert.match(stdout, /## Guntur \(1\)/)
    assert.match(stdout, /\[SMBAVA-5200\]/)
    assert.doesNotMatch(stdout, /SMBAVA-5162/)
  })

  it('paginates /rest/api/3/search/jql via nextPageToken', async () => {
    const { stdout } = await execFile(
      process.execPath,
      [BIN_CJS_PATH, '--jql', 'project = SMBAVA', '--json'],
      {
        env: envBase,
      }
    )
    const parsed = JSON.parse(stdout)
    assert.deepEqual(
      parsed.issues.map((i) => i.key),
      ['SMBAVA-1', 'SMBAVA-2']
    )
  })

  it('exits 2 when credentials are missing and 3 on HTTP 401', async () => {
    await assert.rejects(
      execFile(process.execPath, [BIN_CJS_PATH, 'SMBAVA-5179'], {
        env: { ...envBase, JIRA_API_TOKEN: '' },
      }),
      (err) => err.code === 2
    )

    await assert.rejects(
      execFile(process.execPath, [BIN_CJS_PATH, 'SMBAVA-5179'], {
        env: { ...envBase, JIRA_API_TOKEN: 'wrong-token' },
      }),
      (err) => err.code === 3
    )
  })

  it('rejects untrusted URLs, embedded credentials, and non-HTTPS remote hosts before sending requests', async () => {
    let rogueHits = 0
    const rogueServer = http.createServer((req, res) => {
      rogueHits += 1
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{}')
    })
    await new Promise((r) => rogueServer.listen(0, '127.0.0.1', r))
    const roguePort = rogueServer.address().port

    try {
      await assert.rejects(
        execFile(process.execPath, [BIN_CJS_PATH, `http://127.0.0.1:${roguePort}/browse/SMBAVA-5179`], {
          env: envBase,
        }),
        (err) => err.code === 1 && /Untrusted Jira host/i.test(err.stderr)
      )

      await assert.rejects(
        execFile(process.execPath, [BIN_CJS_PATH, 'https://situs-jahat.com/browse/ABC-1'], {
          env: envBase,
        }),
        (err) => err.code === 1 && /Untrusted Jira host/i.test(err.stderr)
      )

      await assert.rejects(
        execFile(
          process.execPath,
          [BIN_CJS_PATH, `https://support-indivaragroup.atlassian.net@127.0.0.1:${roguePort}/browse/ABC-1`],
          { env: envBase }
        ),
        (err) => err.code === 1
      )

      await assert.rejects(
        execFile(process.execPath, [BIN_CJS_PATH, 'SMBAVA-5179'], {
          env: { ...envBase, JIRA_BASE_URL: 'http://situs-jahat.com' },
        }),
        (err) => err.code === 1 && /HTTPS is required/i.test(err.stderr)
      )

      assert.equal(rogueHits, 0)
    } finally {
      await new Promise((r) => rogueServer.close(r))
    }
  })

  it('refuses cross-origin Jira API redirects and strips Authorization on attachment CDN redirects', async () => {
    let cdnAuthHeader = 'UNSET'
    const cdnServer = http.createServer((req, res) => {
      cdnAuthHeader = req.headers.authorization
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(Buffer.from([137, 80, 78, 71]))
    })
    await new Promise((r) => cdnServer.listen(0, '127.0.0.1', r))
    const cdnPort = cdnServer.address().port

    const jiraRedirectServer = http.createServer((req, res) => {
      if (req.url.startsWith('/rest/api/3/issue/CDN-1')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            key: 'CDN-1',
            fields: {
              summary: 'Attachment redirect test',
              attachment: [
                {
                  id: '202',
                  filename: 'cdn.png',
                  mimeType: 'image/png',
                  size: 4,
                  content: `http://127.0.0.1:${jiraRedirectServer.address().port}/att/202`,
                },
              ],
              description: null,
              comment: { comments: [] },
            },
          })
        )
        return
      }
      if (req.url === '/att/202') {
        res.writeHead(303, { Location: `http://127.0.0.1:${cdnPort}/media/202.png` })
        res.end()
        return
      }
      if (req.url.startsWith('/rest/api/3/issue/REDIR-1')) {
        res.writeHead(302, { Location: `http://127.0.0.1:${cdnPort}/steal` })
        res.end()
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise((r) => jiraRedirectServer.listen(0, '127.0.0.1', r))
    const jiraPort = jiraRedirectServer.address().port

    try {
      const localEnv = { ...envBase, JIRA_BASE_URL: `http://127.0.0.1:${jiraPort}` }
      await assert.rejects(
        execFile(process.execPath, [BIN_CJS_PATH, 'REDIR-1'], { env: localEnv }),
        (err) => err.code === 1 && /cross-origin/i.test(err.stderr)
      )
      assert.equal(cdnAuthHeader, 'UNSET')

      const outDir = path.join(tmpDir, 'cdn-out')
      await execFile(process.execPath, [BIN_CJS_PATH, 'CDN-1', '--out', outDir], { env: localEnv })
      assert.equal(cdnAuthHeader, undefined)
      assert.equal(fs.existsSync(path.join(outDir, '202-cdn.png')), true)
    } finally {
      await new Promise((r) => jiraRedirectServer.close(r))
      await new Promise((r) => cdnServer.close(r))
    }
  })

  it('sanitizes attachment id and filename against path traversal', async () => {
    const outDir = path.join(tmpDir, 'safe-att')
    await execFile(process.execPath, [BIN_CJS_PATH, 'TRAV-1', '--out', outDir], {
      env: envBase,
    })
    const files = fs.readdirSync(outDir)
    assert.deepEqual(files, ['______evil-secret.png'])
  })
})
