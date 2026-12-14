# Git Workflow

Applies to every contributor, human or Claude.

## Branch model

```
main          stable, owner-controlled. No direct commits, no PRs into it from feature work.
  └─ development   integration branch. All work lands here first.
       ├─ feature/<topic>
       ├─ fix/<topic>
       ├─ docs/<topic>
       └─ chore/<topic>
```

1. **Check for `development` first:** `git ls-remote --heads origin development`.
2. If it does not exist, create it from `main` and push it: `git switch main && git pull && git switch -c development && git push -u origin development`.
3. **Branch from `development`:** `git switch development && git pull && git switch -c feature/<topic>`.
4. Open the pull request with **base `development`**. Never target `main`, and never merge into `main` as part of feature work. Promoting `development` to `main` is a separate, deliberate release step done by the owner.
5. If an environment mandates a specific working branch name (for example an automation branch), use it, but still base it on `development` and target `development`.

## Branch names

`<type>/<short-kebab-description>`, lowercase, ASCII, no ticket noise.

| Type | Use for | Example |
|---|---|---|
| `feature/` | new behaviour | `feature/device-rename-from-mobile` |
| `fix/` | bug fixes | `fix/qr-expiry-off-by-one` |
| `docs/` | documentation only | `docs/coding-standards` |
| `chore/` | tooling, deps, cleanup | `chore/add-eslint-config` |
| `refactor/` | no behaviour change | `refactor/split-server-index` |

## Commit messages

Write them as a careful human developer would.

- **Subject:** imperative mood, capitalized, no trailing period, at most ~72 characters. Say what the commit does: `Reject expired pairing sessions before approval`, not `fixed stuff` or `Update index.ts`.
- **Body** (when the change is not trivial): blank line after the subject, wrapped at ~72 columns, explaining **why** the change is needed and any notable decisions, trade-offs or side effects. Do not narrate the diff line by line.
- One logical change per commit. Do not mix refactors, formatting and behaviour changes.
- Reference issues at the bottom when relevant (`Fixes #12`).
- No emoji, no filler, no generic generated text, no secrets or personal data.
- Add any trailer lines the session or repository requires (for example `Co-Authored-By:`) at the end.

Example:

```
Reject pairing requests after the QR session expires

A phone could submit a pairing.request in the window between the TTL
elapsing and the cleanup timer running. Check expiresAt when the request
arrives and move the session to the expired state instead.
```

## Pull requests

- **Base: `development`.** Title follows the commit-subject style.
- Follow the repository's PR template if one exists. Otherwise use:
  - **Summary:** what changed and why, in two to four sentences or bullets.
  - **Changes:** the notable parts, grouped by area (`pc-client`, `pc-desktop`, `mobile`, docs).
  - **Testing:** the commands you ran and the result, plus any manual checks (pair a phone, launch an app). Say plainly what you did not test.
  - **Notes / risks:** protocol or config changes, migrations, follow-ups.
- Keep PRs small and focused. Update docs (`CLAUDE.md`, `docs/`, README) in the same PR as the behaviour change.
- Do not force-push over other people's commits; do not merge your own PR unless asked.
- Never commit secrets, tokens, certificates, `devices.json`, `secrets.vault.json`, `node_modules` or build output.
