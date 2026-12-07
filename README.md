# jatis-jira

Zero-dependency Node.js (`>=20`) CLI for Windows, macOS, and Linux to fetch Jira Cloud issues, Agile board lists, ADF Markdown descriptions (including tables and Google Drive `embedCard` links), comments, and image attachments.

Both `jatis-jira` and `jira-get` commands are provided.

## Setup

### Option A — Cross-platform via npm (Windows, macOS, Linux)

From inside this repo directory:

```bash
npm link
# or
npm install -g .
```

On Windows PowerShell / CMD, npm automatically creates `jatis-jira.cmd`, `jatis-jira.ps1`, `jira-get.cmd`, and `jira-get.ps1` pointing to `bin/jatis-jira.cjs` (`#!/usr/bin/env node`), so no Git Bash or WSL is needed.

### Option B — macOS / Linux stripped-PATH symlink (for NVM + AI CLI subshells)

```bash
ln -sf "$PWD/bin/jatis-jira" ~/.local/bin/jatis-jira
ln -sf "$PWD/bin/jatis-jira" ~/.local/bin/jira-get
```

---

## Configure Jira Credentials

Create an Atlassian API token at `https://id.atlassian.com/manage-profile/security/api-tokens`.

### macOS / Linux

Create `~/.config/jira/credentials.env` (`chmod 600`):

```ini
JIRA_BASE_URL=https://support-indivaragroup.atlassian.net
JIRA_EMAIL=your.email@jatis.com
JIRA_API_TOKEN=your_atlassian_api_token
```

Alternatively, store the token in macOS Keychain under service `antigravity-jira` (`security add-generic-password -s antigravity-jira -a your.email@jatis.com -w`), or export env vars.

### Windows (PowerShell)

Save credentials in `%USERPROFILE%\.config\jira\credentials.env` or `%APPDATA%\jatis-jira\credentials.env`:

```powershell
New-Item -ItemType Directory -Force "$env:APPDATA\jatis-jira" | Out-Null
@"
JIRA_BASE_URL=https://support-indivaragroup.atlassian.net
JIRA_EMAIL=your.email@jatis.com
JIRA_API_TOKEN=your_atlassian_api_token
"@ | Set-Content -Encoding UTF8 "$env:APPDATA\jatis-jira\credentials.env"
```

Or set persistent user environment variables:

```powershell
[Environment]::SetEnvironmentVariable("JIRA_BASE_URL", "https://support-indivaragroup.atlassian.net", "User")
[Environment]::SetEnvironmentVariable("JIRA_EMAIL", "your.email@jatis.com", "User")
[Environment]::SetEnvironmentVariable("JIRA_API_TOKEN", "your_atlassian_api_token", "User")
```

---

## Usage

### Single Issue

```bash
jatis-jira SMBAVA-5179
jira-get "https://support-indivaragroup.atlassian.net/browse/SMBAVA-5179"
jira-get SMBAVA-5179 --no-download
jira-get SMBAVA-5179 --json
```

By default, image attachments are saved to your OS temp directory (`/tmp/jira-<KEY>` on macOS/Linux, `%TEMP%\jira-<KEY>` on Windows).

### Board URL & JQL Lists

Always wrap URLs containing `&` or `?` in quotes (especially in Windows CMD / PowerShell):

```bash
# Fetch issues from a Jira Software board link (honors ?filter=... and ?groupBy=assignee)
jatis-jira "https://support-indivaragroup.atlassian.net/jira/software/projects/SMBAVA/boards/4423?filter=assignee%20IN%20(...)&groupBy=assignee"

# Show only active tickets (excludes Closed / Done / Cancelled)
jatis-jira "<board-url>" --active-only --group-by assignee

# Exclude custom statuses
jatis-jira "<board-url>" --exclude-status "Closed,Resolved Deployed"

# Run JQL directly
jatis-jira --jql "project = SMBAVA AND type = Bug AND status != Closed ORDER BY updated DESC"
```

## Tests

```bash
npm test
```
