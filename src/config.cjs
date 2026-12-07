'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const DEFAULT_BASE_URL = 'https://support-indivaragroup.atlassian.net'
const KEYCHAIN_SERVICE = 'antigravity-jira'

class UntrustedJiraHostError extends Error {
  constructor(message) {
    super(message)
    this.name = 'UntrustedJiraHostError'
    this.code = 'UNTRUSTED_JIRA_HOST'
  }
}

const isLoopbackHost = (hostname) => {
  const clean = String(hostname || '').toLowerCase()
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1' || clean === '[::1]'
}

const normalizeOrigin = (rawUrl, label = 'Jira URL') => {
  let parsed
  try {
    parsed = new URL(String(rawUrl || '').trim())
  } catch {
    throw new UntrustedJiraHostError(`Invalid ${label}: "${rawUrl}".`)
  }
  if (parsed.username || parsed.password) {
    throw new UntrustedJiraHostError(`Credentials in ${label} are not allowed.`)
  }
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))
  ) {
    throw new UntrustedJiraHostError(
      `Insecure protocol "${parsed.protocol}" in ${label}; HTTPS is required.`
    )
  }
  return parsed.origin
}

const getCandidateCredentialsPaths = () => {
  if (process.env.JIRA_CREDENTIALS_FILE) {
    return [process.env.JIRA_CREDENTIALS_FILE]
  }
  const candidates = [path.join(os.homedir(), '.config', 'jira', 'credentials.env')]
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'jatis-jira', 'credentials.env'))
  }
  return candidates
}

const getDefaultCredentialsPath = () => {
  const candidates = getCandidateCredentialsPaths()
  return candidates.find((p) => fs.existsSync(p)) || candidates[0]
}

const parseEnvFile = (filePath) => {
  if (!filePath || !fs.existsSync(filePath)) return {}
  const result = {}
  const content = fs.readFileSync(filePath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) continue
    const key = line.slice(0, eqIndex).trim()
    let val = line.slice(eqIndex + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (key && !(key in result)) {
      result[key] = val
    }
  }
  return result
}

const readKeychainToken = (email) => {
  if (process.platform !== 'darwin') return ''
  const argSets = email
    ? [
        ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', email, '-w'],
        ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'],
      ]
    : [['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w']]
  for (const args of argSets) {
    try {
      const out = execFileSync('security', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const trimmed = out.trim()
      if (trimmed) return trimmed
    } catch {
      // Keychain item missing or locked
    }
  }
  return ''
}

const loadConfig = (requestedOrigin = '') => {
  const credentialsPath = getDefaultCredentialsPath()
  const fileEnv = parseEnvFile(credentialsPath)
  const rawBaseUrl = (
    process.env.JIRA_BASE_URL ||
    fileEnv.JIRA_BASE_URL ||
    DEFAULT_BASE_URL
  ).trim()
  const baseUrl = normalizeOrigin(rawBaseUrl, 'JIRA_BASE_URL')

  if (requestedOrigin) {
    const normalizedRequest = normalizeOrigin(requestedOrigin, 'target URL')
    if (normalizedRequest !== baseUrl) {
      throw new UntrustedJiraHostError(
        `Untrusted Jira host "${normalizedRequest}". Only "${baseUrl}" (configured via JIRA_BASE_URL) is allowed.`
      )
    }
  }

  const email = (process.env.JIRA_EMAIL || fileEnv.JIRA_EMAIL || '').trim()
  const token = (
    process.env.JIRA_API_TOKEN ||
    fileEnv.JIRA_API_TOKEN ||
    (process.env.JIRA_DISABLE_KEYCHAIN ? '' : readKeychainToken(email))
  ).trim()

  const valid = Boolean(email && token && !token.startsWith('REPLACE_WITH_'))
  return {
    baseUrl,
    email,
    token,
    credentialsPath,
    keychainService: KEYCHAIN_SERVICE,
    valid,
    authHeader: valid ? `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}` : '',
  }
}

module.exports = {
  DEFAULT_BASE_URL,
  KEYCHAIN_SERVICE,
  UntrustedJiraHostError,
  getCandidateCredentialsPaths,
  getDefaultCredentialsPath,
  isLoopbackHost,
  loadConfig,
  normalizeOrigin,
  parseEnvFile,
  readKeychainToken,
}
