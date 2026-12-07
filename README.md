# jatis-jira

**Jatis/Indivara Jira Cloud Automation Toolkit** — an end-to-end **CLI**, **MCP server**, and **cross-agent workflow plugin** for automating Jira ticket analysis through to GitLab Merge Requests and GitHub Pull Requests. Built for Jatis/Indivara engineering workflows (defaulting to `https://support-indivaragroup.atlassian.net` while supporting any custom Jira Cloud site), it enables developers and AI coding agents—including **Antigravity (`agy`)**, **Claude Code**, **OpenAI Codex**, and **Gemini CLI**—to fetch Jira issues, Agile boards, JQL searches, and attachments directly from the terminal or agent chat and streamline delivery across Windows, macOS, and Linux.

## What It Is For

`jatis-jira` streamlines daily Jira-driven development across Jatis/Indivara and client repositories without third-party npm dependencies or manual copy-pasting from Jira:

- **Read Full Jira Cloud Tickets (`jatis-jira <KEY-OR-URL>` / `jira_get_issue`)**: Fetch single issues by key, `/browse/<KEY>` URL, or board `?selectedIssue=` URL, converting Atlassian Document Format (ADF) descriptions, tables, panels, code blocks, links, and recent comments into clean Markdown (or JSON), while automatically downloading image attachments (or all attachments up to 15 MB) locally for inspection.
- **Inspect Agile Boards & JQL Queries (`jatis-jira <BOARD-URL>` / `jira_list_issues`)**: Retrieve paginated issue lists from Jira Software board URLs (honoring `?filter=` and `?groupBy=`), search URLs, or direct JQL queries, with grouping (`status`, `assignee`, `none`), active-only filtering (excluding `Closed`, `Done`, `Cancelled`), and custom status exclusions.
- **Automate End-to-End Jira-to-MR/PR Delivery (`jatis-jira-mr-workflow`)**: Provide AI agents with a consistent workflow to inspect ticket requirements and screenshots, create a dedicated 1-Jira-1-branch Git branch, run repository-specific lint/typecheck/test verification (`AGENTS.md` / `CLAUDE.md` rules first), and open a GitLab Merge Request (`glab`, including self-hosted hosts such as `gitlab.jatis.com`) or GitHub Pull Request (`gh`).

## What's Included

- **CLI (`jatis-jira`)**: Fetch single Jira issues, Agile board lists (`/boards/<id>?filter=...&groupBy=...`), JQL queries, ADF Markdown descriptions/tables/comments, and image attachments.
- **MCP Server (`jatis-jira-mcp` / `bin/jatis-jira-mcp.cjs`)**: Exposes `jira_get_issue` and `jira_list_issues` over stdio JSON-RPC 2.0 with zero external npm dependencies.
- **General Workflow Skill (`skills/jatis-jira-mr-workflow/SKILL.md`)**: End-to-end portable workflow (read Jira ticket -> branch -> verify -> push -> create GitLab MR or GitHub PR), honoring each repository's `AGENTS.md` / `CLAUDE.md` rules first.
- **Multi-Agent Plugin Manifests**:
  - Antigravity: `plugin.json` + `mcp_config.json` + `skills/`
  - Claude Code: `.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` + `skills/`
  - OpenAI Codex: `.codex-plugin/plugin.json` + `.codex-plugin/mcp.json` + `.agents/plugins/marketplace.json` + `skills/`
  - Gemini CLI: `gemini-extension.json` + `skills/`

---

## Requirements & External Dependencies

`jatis-jira` itself has **zero third-party npm packages** (`node_modules` is not required), but the full end-to-end workflow (`jatis-jira-mr-workflow`) depends on CLI tools and auth depending on which parts you use:

| Feature / Stage | Required Tools & Auth | Notes |
| --- | --- | --- |
| **Jira CLI & MCP (`jira_get_issue`, `jira_list_issues`)** | **Node.js `>= 20.0.0`** (+ `npm` if installing globally) + **Atlassian API Token** | Uses built-in `fetch`, `node:test`, and `AbortSignal.timeout`. Needs `JIRA_EMAIL`, `JIRA_API_TOKEN`, and `JIRA_BASE_URL` (optional for default site). |
| **AI Plugin / MCP Host** | One of: **Antigravity (`agy`)**, **Claude Code (`claude`)**, **OpenAI Codex**, **Gemini CLI**, or any MCP client | Only needed when invoking via an AI agent instead of standalone CLI. |
| **Branch, Commit & Push** | **`git`** with `user.name`, `user.email`, `origin` remote, and push auth (SSH key or HTTPS credential helper) | Standard Git setup for the target repository. |
| **Pre-MR Verification** | Target repo's own build/lint/test tools (e.g. Node/npm, `eslint`, `tsc`, `vitest`, Maven/Gradle, `pytest`) | Defined by each repo's `package.json`, `AGENTS.md`, or `CLAUDE.md`. |
| **Auto Merge Request (GitLab)** | **GitLab CLI (`glab`)** authenticated to your GitLab host (`glab auth login --hostname <host>`) | Required for CLI-based automatic MR creation on GitLab (including self-hosted hosts like `gitlab.jatis.com`). Requires a `glab` release supporting `--description-file -`. On macOS, ensure Homebrew (`/opt/homebrew/bin` or `/usr/local/bin`) is reachable. |
| **Auto Pull Request (GitHub)** | **GitHub CLI (`gh`)** authenticated (`gh auth login`) | Required for CLI-based automatic PR creation on GitHub repositories. |
| **Fallback when CLI / auth is missing** | Agent **browser tool/subagent** with an active Jira/GitLab/GitHub login session *(optional)* | Used only as fallback if Jira credentials or `glab`/`gh` are unavailable. |

### Installing External CLIs (`glab` / `gh`)

#### GitLab CLI (`glab`)

```bash
# macOS (Homebrew)
brew install glab

# Windows (WinGet or Scoop)
winget install --id GLab.GLab -e
# scoop install glab

# Linux: install via your distro package manager or GitLab CLI releases

# Authenticate (important for self-hosted GitLab hosts)
glab auth login --hostname gitlab.jatis.com
glab auth status --hostname gitlab.jatis.com
```

#### GitHub CLI (`gh`)

```bash
# macOS (Homebrew)
brew install gh

# Windows (WinGet or Scoop)
winget install --id GitHub.cli -e
# scoop install gh

# Linux: install via your distro package manager or GitHub CLI releases

# Authenticate
gh auth login
gh auth status
```

### Quick Prerequisite Check

Run this before starting an end-to-end auto-MR workflow:

```bash
node -v                                      # must be >= v20
git --version && git remote -v               # inside your project repo
glab auth status --hostname gitlab.jatis.com # for GitLab repos
gh auth status                               # for GitHub repos
```

---

## Setup

### 1. Install CLI (Optional if using MCP plugin only)

From GitHub directly (Windows, macOS, Linux):

```bash
npm install -g git+https://github.com/muhamrandi/jatis-jira.git
```

Or from a local clone:

```bash
git clone https://github.com/muhamrandi/jatis-jira.git
cd jatis-jira
npm link
```

On Windows PowerShell / CMD, npm creates `jatis-jira.cmd`, `jatis-jira.ps1`, `jatis-jira-mcp.cmd`, and `jatis-jira-mcp.ps1` pointing to `bin/jatis-jira.cjs` and `bin/jatis-jira-mcp.cjs` (`#!/usr/bin/env node`), so no Git Bash or WSL is needed.

#### macOS / Linux stripped-PATH symlink (for NVM + minimal agent subshells)

```bash
ln -sf "$PWD/bin/jatis-jira" ~/.local/bin/jatis-jira
```

### 2. Install as an Agent Plugin / Extension

Clone the repo once (for example to `~/Projects/jatis-jira` or `~/Project/jatis/jatis-jira`):

- **Antigravity (`agy`)**:
  ```bash
  agy plugin validate /path/to/jatis-jira
  agy plugin install /path/to/jatis-jira
  # or symlink ~/.gemini/config/plugins/jatis-jira -> /path/to/jatis-jira
  ```
- **Claude Code**:
  Add the repo (or local path) via Claude Code's plugin marketplace / `--plugin-dir /path/to/jatis-jira` (`.claude-plugin/plugin.json` registers the `jatis-jira` MCP server and `skills/`).
- **OpenAI Codex**:
  Load via Codex plugin / `.codex-plugin/plugin.json` or `.agents/plugins/marketplace.json` (registers `skills/jatis-jira-mr-workflow/SKILL.md` and `.codex-plugin/mcp.json`).
- **Gemini CLI**:
  Install as an extension from the repo URL or local directory (`gemini-extension.json` + `skills/`).
- **Cursor / Windsurf / OpenCode / Other MCP Clients**:
  Point MCP stdio config to `command: "jatis-jira-mcp"` (after `npm install -g`) or `command: "node", args: ["/path/to/jatis-jira/bin/jatis-jira-mcp.cjs"]`, and copy or reference `skills/jatis-jira-mr-workflow/SKILL.md`.

---

## Configure Jira Credentials

Create an Atlassian API token at `https://id.atlassian.com/manage-profile/security/api-tokens`.

`JIRA_BASE_URL` defaults to `https://support-indivaragroup.atlassian.net` when omitted. For credential security, all Jira URLs passed to the CLI or MCP tools must strictly match the configured `JIRA_BASE_URL` origin (`https:` required for remote hosts); URLs targeting any other host, containing embedded credentials, or attempting cross-origin redirects are rejected before loading tokens or sending requests.

### macOS / Linux

Create `~/.config/jira/credentials.env` (`chmod 600`):

```ini
JIRA_BASE_URL=https://your-company.atlassian.net
JIRA_EMAIL=your.email@company.com
JIRA_API_TOKEN=your_atlassian_api_token
```

Alternatively, store the token in macOS Keychain under service `antigravity-jira` (`security add-generic-password -s antigravity-jira -a your.email@company.com -w`), or export env vars.

### Windows (PowerShell)

Save credentials in `%USERPROFILE%\.config\jira\credentials.env` or `%APPDATA%\jatis-jira\credentials.env`:

```powershell
New-Item -ItemType Directory -Force "$env:APPDATA\jatis-jira" | Out-Null
@"
JIRA_BASE_URL=https://your-company.atlassian.net
JIRA_EMAIL=your.email@company.com
JIRA_API_TOKEN=your_atlassian_api_token
"@ | Set-Content -Encoding UTF8 "$env:APPDATA\jatis-jira\credentials.env"
```

Or set persistent user environment variables:

```powershell
[Environment]::SetEnvironmentVariable("JIRA_BASE_URL", "https://your-company.atlassian.net", "User")
[Environment]::SetEnvironmentVariable("JIRA_EMAIL", "your.email@company.com", "User")
[Environment]::SetEnvironmentVariable("JIRA_API_TOKEN", "your_atlassian_api_token", "User")
```

---

## Usage

### MCP Tools

- `jira_get_issue`: Fetch one issue by key or URL (plus optional attachment downloads).
- `jira_list_issues`: Fetch issues from a Jira board URL (`/boards/<id>?filter=...&groupBy=...`), search URL, or direct JQL query.

### CLI — Single Issue

```bash
jatis-jira PROJ-123
jatis-jira "https://your-company.atlassian.net/browse/PROJ-123"
jatis-jira PROJ-123 --no-download
jatis-jira PROJ-123 --json
```

By default, image attachments are saved to your OS temp directory (`/tmp/jira-<KEY>` on macOS/Linux, `%TEMP%\jira-<KEY>` on Windows).

### CLI — Board URL & JQL Lists

Always wrap URLs containing `&` or `?` in quotes (especially in Windows CMD / PowerShell):

```bash
# Fetch issues from a Jira Software board link (honors ?filter=... and ?groupBy=assignee)
jatis-jira "https://your-company.atlassian.net/jira/software/projects/PROJ/boards/42?filter=assignee%20IN%20(...)&groupBy=assignee"

# Show only active tickets (excludes Closed / Done / Cancelled)
jatis-jira "<board-url>" --active-only --group-by assignee

# Exclude custom statuses
jatis-jira "<board-url>" --exclude-status "Closed,Resolved Deployed"

# Run JQL directly
jatis-jira --jql "project = PROJ AND type = Bug AND status != Closed ORDER BY updated DESC"
```

## Tests

```bash
npm test
```
