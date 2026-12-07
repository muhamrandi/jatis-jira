'use strict'

const { UntrustedJiraHostError, loadConfig } = require('./config.cjs')
const { fetchBoardIssues, fetchIssue, fetchJqlIssues, parseTarget } = require('./client.cjs')
const { filterIssues, formatIssueListMarkdown, formatIssueMarkdown } = require('./formatters.cjs')

const printUsage = () => {
  console.log(`Jatis/Indivara Jira Cloud CLI — fetch Jira issues, ADF Markdown descriptions, comments, attachments, Agile boards, and JQL search results.

Usage:
  jatis-jira <ISSUE-KEY | ISSUE-URL | BOARD-URL | SEARCH-URL> [options]
  jatis-jira --jql "<JQL>" [options]

Options:
  --jql <query>             Run a JQL query directly
  --group-by <mode>         Group list output: status (default), assignee, none
  --active-only             Exclude Closed / Done / Cancelled issues from list output
  --exclude-status <list>   Comma-separated statuses to exclude (e.g. "Closed,Done")
  --max <n>                 Max issues to fetch for board/JQL lists (default: 200)
  --no-download             Skip downloading image attachments for single issues
  --all-attachments         Download all attachments up to 15 MB (not only images)
  --out <dir>               Custom output directory for downloaded attachments
  --json                    Print JSON output
  -h, --help                Show this help message

Credentials lookup order:
  1. Env vars: JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN
  2. File: ~/.config/jira/credentials.env (override with JIRA_CREDENTIALS_FILE)
  3. macOS Keychain item: service "antigravity-jira"

Security:
  URL targets must strictly match the configured JIRA_BASE_URL origin
  (defaults to https://support-indivaragroup.atlassian.net). External hosts are rejected.
`)
}

const parseArgs = (argv) => {
  const options = {
    target: '',
    jql: '',
    groupBy: '',
    activeOnly: false,
    excludeStatuses: [],
    max: undefined,
    downloadImages: true,
    allAttachments: false,
    outDir: '',
    json: false,
    help: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      options.help = true
    } else if (arg === '--no-download') {
      options.downloadImages = false
    } else if (arg === '--all-attachments') {
      options.allAttachments = true
    } else if (arg === '--json') {
      options.json = true
    } else if (arg === '--active-only') {
      options.activeOnly = true
    } else if (arg === '--jql') {
      options.jql = argv[i + 1] || ''
      i += 1
    } else if (arg === '--group-by') {
      options.groupBy = (argv[i + 1] || '').toLowerCase()
      i += 1
    } else if (arg === '--exclude-status') {
      const val = argv[i + 1] || ''
      options.excludeStatuses.push(...val.split(',').map((s) => s.trim()).filter(Boolean))
      i += 1
    } else if (arg === '--max') {
      options.max = Number(argv[i + 1])
      i += 1
    } else if (arg === '--out') {
      options.outDir = argv[i + 1] || ''
      i += 1
    } else if (!arg.startsWith('-') && !options.target) {
      options.target = arg
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  return options
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  if (options.help || (!options.target && !options.jql)) {
    printUsage()
    process.exit(options.help ? 0 : 1)
  }

  const parsedTarget = parseTarget(options.target, options.jql)
  if (parsedTarget.mode === 'invalid') {
    console.error(`Invalid Jira issue key, board URL, or JQL target: "${options.target}"`)
    process.exit(1)
  }

  let config
  try {
    config = loadConfig(parsedTarget.baseUrlOverride)
  } catch (err) {
    if (err instanceof UntrustedJiraHostError) {
      console.error(err.message)
      process.exit(1)
    }
    throw err
  }
  if (!config.valid) {
    console.error(
      `Jira credentials are not configured.\n` +
        `Edit ${config.credentialsPath} (set JIRA_EMAIL and JIRA_API_TOKEN) or store token in macOS Keychain ("${config.keychainService}").\n` +
        `Create token at: https://id.atlassian.com/manage-profile/security/api-tokens`
    )
    process.exit(2)
  }

  if (parsedTarget.mode === 'issue') {
    const { issue, attachmentById, attachmentByName } = await fetchIssue(parsedTarget.key, config, options)
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            issue,
            attachments: Array.from(attachmentById.values()),
          },
          null,
          2
        )
      )
      return
    }
    console.log(formatIssueMarkdown(issue, config.baseUrl, { attachmentById, attachmentByName }))
    return
  }

  const listResult =
    parsedTarget.mode === 'board'
      ? await fetchBoardIssues(parsedTarget.boardId, parsedTarget.jql, config, options.max)
      : await fetchJqlIssues(parsedTarget.jql, config, options.max)

  const filteredIssues = filterIssues(listResult.issues, options)
  if (options.json) {
    console.log(JSON.stringify({ ...listResult, issues: filteredIssues }, null, 2))
    return
  }

  const effectiveGroupBy = options.groupBy || parsedTarget.groupBy || 'status'
  console.log(
    formatIssueListMarkdown(listResult, config.baseUrl, {
      ...options,
      groupBy: effectiveGroupBy,
    })
  )
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`jatis-jira failed: ${err?.message || err}`)
    if (err?.status === 401 || err?.status === 403) process.exit(3)
    process.exit(1)
  })
}

module.exports = {
  main,
  parseArgs,
}
