# jatis-jira

Zero-dependency Node.js CLI to fetch Jira Cloud issues, Agile board lists, ADF Markdown descriptions (including tables and Google Drive `embedCard` links), comments, and image attachments.

Both `jatis-jira` and `jira-get` commands are provided.

## Setup

### 1. Link CLI

```bash
npm link
```

Or symlink directly into `~/.local/bin`:

```bash
ln -sf /Users/muhamadrandi/Project/jatis/jatis-jira/bin/jatis-jira ~/.local/bin/jatis-jira
ln -sf /Users/muhamadrandi/Project/jatis/jatis-jira/bin/jatis-jira ~/.local/bin/jira-get
```

### 2. Configure Jira Credentials

Create an Atlassian API token at `https://id.atlassian.com/manage-profile/security/api-tokens`, then create `~/.config/jira/credentials.env` (`chmod 600`):

```ini
JIRA_BASE_URL=https://support-indivaragroup.atlassian.net
JIRA_EMAIL=your.email@jatis.com
JIRA_API_TOKEN=your_atlassian_api_token
```

Alternatively, store the token in macOS Keychain under service `antigravity-jira` (`security add-generic-password -s antigravity-jira -a your.email@jatis.com -w`), or export `JIRA_EMAIL` and `JIRA_API_TOKEN` in your shell.

## Usage

### Single Issue

```bash
jatis-jira SMBAVA-5179
jira-get "https://support-indivaragroup.atlassian.net/browse/SMBAVA-5179"
jira-get SMBAVA-5179 --no-download
jira-get SMBAVA-5179 --json
```

By default, image attachments are saved to `/tmp/jira-<KEY>/`.

### Board URL & JQL Lists

```bash
# Fetch issues from a Jira Software board link (honors ?filter=... and ?groupBy=assignee)
jatis-jira "https://support-indivaragroup.atlassian.net/jira/software/projects/SMBAVA/boards/4423?filter=assignee%20IN%20(...)&groupBy=assignee"

# Show only active tickets (excludes Closed / Done / Cancelled)
jatis-jira "<board-url>" --active-only --group-by assignee

# Run JQL directly
jatis-jira --jql 'project = SMBAVA AND type = Bug AND status != Closed ORDER BY updated DESC'
```

## Tests

```bash
npm test
```
