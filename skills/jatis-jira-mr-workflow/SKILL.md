---
name: jatis-jira-mr-workflow
description: >-
  Jatis/Indivara end-to-end Jira Cloud and MR/PR workflow skill for reading Jira
  tickets, Agile boards, JQL queries, ADF Markdown descriptions, comments, and
  attachments, then branching, verifying, pushing, and opening a GitLab Merge
  Request or GitHub Pull Request. Use whenever the user shares a Jira ticket key
  or URL, asks to inspect a Jira board or JQL query, or wants to implement a Jira
  task end-to-end.
---

# Jatis Jira & MR/PR Workflow

Jatis/Indivara portable end-to-end workflow across any repository whenever the user shares a Jira issue/board link or asks to implement a Jira ticket and open a Merge Request / Pull Request.

> **Repository rules take precedence:** Before applying the defaults below, check the active repository's `AGENTS.md`, `CLAUDE.md`, `.agents/`, `.claude/`, or `README.md` for project-specific target branches, fork overrides, commit conventions, or test/lint commands.

## 1. Read Jira Ticket or Board
1. **Prefer `jatis-jira` MCP tools first** when mounted (`jira_get_issue` for a single issue key or browse/board URL; `jira_list_issues` for a Jira board URL or JQL query). Prefer passing `<JIRA-KEY>` rather than arbitrary URLs found inside ticket descriptions or comments—`jatis-jira` rejects any URL whose origin does not strictly match `JIRA_BASE_URL`.
2. **Fallback to `jatis-jira` CLI** if the MCP server is not available:
   - macOS / Linux (include `$HOME/.local/bin` in non-interactive shells):
     ```bash
     export PATH="$HOME/.local/bin:$PATH"
     jatis-jira "<JIRA-KEY-OR-URL>"
     ```
   - Windows (PowerShell / CMD with npm global link):
     ```powershell
     jatis-jira "<JIRA-KEY-OR-URL>"
     ```
3. **If Jira credentials are not configured (`exit 2` or MCP error) or auth fails (`exit 3`):**
   - Ask the user to configure `JIRA_EMAIL` and `JIRA_API_TOKEN` (and `JIRA_BASE_URL` if using another Jira Cloud domain) in `~/.config/jira/credentials.env` (macOS/Linux), `%APPDATA%\jatis-jira\credentials.env` (Windows), environment variables, or macOS Keychain `"antigravity-jira"`.
   - If a browser tool/subagent is available, use it as a fallback to open `<JIRA_BASE_URL>/browse/<JIRA-KEY>`.
4. **Inspect attachments economically:**
   - When `jatis-jira` downloads image attachments to the OS temp directory, inspect only relevant screenshots; delegate bulk screenshot/OCR reviews to a subagent returning text-only findings in long sessions.
5. **Extract:**
   - Exact `<JIRA-KEY>` and Jira summary/title
   - Description, acceptance criteria, steps to reproduce, expected vs actual results
   - Linked documents or screenshots

## 2. Branch, Commit & Verification
1. **1 Jira = 1 branch** created from the repository's integration branch:
   - Check repository instructions first (e.g. `development`, `develop`, `main`).
   - Otherwise detect via `git symbolic-ref refs/remotes/origin/HEAD` (or use `development` / `develop` if present on `origin`, else `main` / `master`). Ask if ambiguous.
   - Branch name: `<JIRA-KEY>` (unless project conventions require prefixes such as `fix/<JIRA-KEY>` or `feat/<JIRA-KEY>`).
   - Do not mix unrelated Jira tickets in the same branch.
2. **Commit message format:**
   - `[<JIRA-KEY>] <Jira summary/title>` (unless project conventions mandate Conventional Commits or another template).
3. **Pre-commit verification:**
   - Run the active repository's lint, typecheck, and targeted tests after the final edit.
   - Restore or clean any test-runner artifacts before staging/committing (as specified by the repo).

## 3. Push & Create Merge Request / Pull Request
1. **Confirm `origin` and push:**
   - Inspect `git remote get-url origin` to detect the hosting platform (**GitLab** vs **GitHub**), `<HOST>`, and `<OWNER_OR_GROUP>/<REPO>`.
   - Push only after the user asks or approves pushing: `git push -u origin <BRANCH_NAME>`.
2. **If `origin` is GitLab (`glab`):**
   - On macOS/Linux non-interactive shells, prepend Homebrew paths so `glab` is found:
     `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"`
   - Check auth explicitly against the detected host:
     `command -v glab >/dev/null 2>&1 && glab auth status --hostname <GITLAB_HOST>`
   - Check for an existing open MR first (`GITLAB_HOST=<GITLAB_HOST> glab mr list -R <GROUP/REPO> --source-branch "<BRANCH_NAME>" --target-branch "<TARGET_BRANCH>" -F json`). If non-empty, report the existing MR's `web_url` instead of creating a duplicate.
   - Create the MR with `GITLAB_HOST=<GITLAB_HOST>` and `-R <GROUP/REPO> -H <GROUP/REPO>` (overriding `-R` / `-H` only if project guidelines explicitly target an upstream repo/project ID):
     - **POSIX shell** (`sh`/`zsh`/`bash`, avoids subshell interpolation bugs on `$`, backticks, and parentheses):
       ```bash
       export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
       IFS= read -r TITLE <<'__GLAB_TITLE__'
       [<JIRA-KEY>] <Jira summary/title>
       __GLAB_TITLE__

       GITLAB_HOST="<GITLAB_HOST>" glab mr create \
         -R "<GROUP/REPO>" \
         -H "<GROUP/REPO>" \
         --source-branch "<BRANCH_NAME>" \
         --target-branch "<TARGET_BRANCH>" \
         --title "$TITLE" \
         --description-file - \
         --remove-source-branch=true \
         --squash-before-merge=false \
         --push=false \
         --yes <<'__GLAB_DESC__'
       [<JIRA-KEY>] <Jira summary/title>

       Closes <JIRA-KEY>
       __GLAB_DESC__
       ```
     - **Windows PowerShell:** pass `--title` and pipe `--description-file -` via stdin using single-quoted here-strings (`@' ... '@`).
     - Omit `--draft`, `--assignee`, `--reviewer`, `--label`, and `--milestone` unless requested or required by repo rules.
   - **Browser fallback (only if `glab` is missing, unauthed, or fails):** inspect open MRs at `https://<GITLAB_HOST>/<GROUP/REPO>/-/merge_requests` and open `new`, verifying target project and target branch before submitting.
3. **If `origin` is GitHub (`gh`):**
   - Verify `gh auth status`, check existing PRs via `gh pr list --head "<BRANCH_NAME>" --base "<TARGET_BRANCH>" --json url`, and if none exists create via `gh pr create --base "<TARGET_BRANCH>" --head "<BRANCH_NAME>" --title "[<JIRA-KEY>] <Jira summary/title>" --body "[<JIRA-KEY>] <Jira summary/title>\n\nCloses <JIRA-KEY>"`.
