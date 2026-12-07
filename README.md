# jatis-jira

Zero-dependency Node.js (`>=20`) Jira Cloud **CLI**, **MCP server**, and **cross-agent workflow plugin** for Windows, macOS, and Linux. Works across **Antigravity (`agy`)**, **Claude Code**, **OpenAI Codex**, **Gemini CLI**, and any agent or terminal that supports skills or MCP.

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

`JIRA_BASE_URL` defaults to `https://support-indivaragroup.atlassian.net` when omitted, and is automatically overridden if you pass a full Jira URL (`https://your-company.atlassian.net/...`) or set `JIRA_BASE_URL` in your config/env.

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
