# Coding Standards

These standards describe the conventions already used in the codebase, plus a few rules that keep it consistent as it grows. Where the code and this document disagree, fix whichever is wrong in the same change.

## 1. General / clean code

- **TypeScript strict mode** in every project. No `any` unless unavoidable; prefer `unknown` plus a type guard (as `isObject` in `pc-client/src/index.ts`).
- **2-space indent, single quotes, semicolons, no trailing commas** in new code (matches existing files).
- **Small, single-purpose functions** with intention-revealing names (`resolveLauncher`, `checkRateLimit`, `buildWebsiteIcon`). Split a function when it does validation, I/O and formatting together.
- **Early returns** over nested `if`s.
- **Named constants** for magic numbers, grouped at the top of the file (`APP_CACHE_TTL_MS`, `MAX_ICON_BYTES`, `DEFAULT_PORT`). Include the unit in the name.
- **Naming:** `camelCase` for variables and functions, `PascalCase` for components, types and files that export a component, `UPPER_SNAKE_CASE` for constants. Booleans read as questions (`isUrl`, `tlsEnabled`, `canLoadIcon`).
- **Prefer `type` aliases** for object shapes and unions (the existing style); use `satisfies` to check message objects against their union type.
- **Comments explain why, not what.** Delete dead code rather than commenting it out. Keep `// eslint-disable-next-line no-console` only on the dedicated `log` helpers.
- **No duplicated logic.** Shared helpers go in a `utils/` module. Note that wire types are currently mirrored in two places (see section 6); do not add more copies.
- **No secrets in the repo.** Tokens, certificates and keys come from environment variables or untracked files. Placeholder values only in templates.
- Keep changes focused: one concern per commit/PR, and update docs (`CLAUDE.md`, this file, README) when behaviour changes.

## 2. Folder structure

Three independent npm projects; do not add cross-project imports. Share only through the documented wire protocol.

```
pc-client/src/   index.ts (server entry), appDiscovery.ts, types.ts
pc-desktop/src/  main.ts (main process), preload.js, renderer/
mobile/src/      components/ data/ hooks/ screens/ state/ theme/ types/ utils/
```

Mobile rules:
- `screens/`: one file per navigable screen; compose components and read state, little logic of their own.
- `components/`: reusable UI, one component per file, named export matching the file name.
- `hooks/`: stateful logic with no UI (`useWebSocketClient`, `useLauncherItems`).
- `state/`: React context providers; each exposes a `useXContext` hook that throws if used outside its provider.
- `theme/`: colors, spacing, typography, shadows. `types/`, `utils/` (pure helpers), `data/` (static defaults).
- Add new providers to `AppProviders.tsx`.

Server rules: if `index.ts` grows further, extract cohesive modules (config, security/rate limiting, launching) into `pc-client/src/` rather than adding more to one file.

## 3. Server (`pc-client`) code logic

- **Treat every incoming message as hostile.** Order of checks must remain: rate limit, size, JSON parse, object check, auth token, schema validation, then dispatch. Never act on a message before authentication.
- **Validate with explicit guards** (`isNonEmptyString(value, maxLength)`, `isOptionalString`) and bound every string length. Reject unknown message types.
- **Compare tokens in constant time** (`crypto.timingSafeEqual`) after a length check.
- **Count invalid input** and close abusive sockets (`recordInvalid`, policy close 1008).
- **Launching:** never build shell strings from untrusted input without need. Websites must be `http(s)` URLs. Prefer the allow-list (`launchers`) and discovered apps; `allowUnregistered` should be `false` in any shared or production config.
- **Spawn detached with `stdio: 'ignore'`** and `unref()`; never block the event loop on app launch.
- **Per-OS behaviour** goes behind `process.platform` switches in one place (`openUrl`, `launchApp`, `discoverApps*`); support Windows, macOS and Linux for any new feature or state the limitation.
- **Async work must not crash the server:** wrap in `try/catch`, log with `log()`, send a generic error to the client (no stack traces or file paths).
- **Caching:** discovery results are cached with a TTL and refreshed in the background; icon data is cached by app id and invalidated when the app set changes. Respect backpressure (`socket.bufferedAmount`) when streaming.
- **Log output is a contract** with the desktop app (see section 4).
- Add new config keys to `ServerConfig` in `types.ts` with safe defaults, and document them in README and `docs/PROJECT_OVERVIEW.md`.

## 4. Desktop (`pc-desktop`) standards

- **Security of the renderer:** keep `contextIsolation` on and expose the minimum through `preload.js` with `contextBridge`. Never enable `nodeIntegration` in the renderer, never load remote content, and do not pass raw Node APIs to the page.
- **Main process owns all side effects** (spawning the server, QR generation). The renderer only displays status received over `status-update`.
- **Server lifecycle:** every start path needs a matching stop path (`stopServer` on quit, signals, `taskkill /T /F` on Windows). Do not leave orphaned child processes.
- **Server log lines are parsed by regex** (`Pairing token:`, `Server listening on …`). If you change them in `pc-client`, change the parsers in `main.ts` in the same PR.
- Status values are a closed set (`starting`, `running`, `error`, `stopped`); extend the `StatusPayload` type and the renderer together.
- Packaging changes (`extraResources`, `files`) must be verified with `npm run dist` on at least one OS.

## 5. Mobile standards

- **Components:** function components with typed `Props`; named exports; hooks at the top level only.
- **Styling:** `StyleSheet.create` via a `createStyles(colors)` factory memoized with `useMemo` on the theme (see `LauncherTile`). Take colors from `useTheme()`, and spacing/radius/typography from `theme/`. No hard-coded colors or magic spacing numbers in components; support light and dark.
- **State:** shared state lives in context providers; local UI state stays in the component. Memoize context values (`useMemo`) and callbacks (`useCallback`) that are passed down, and keep dependency arrays correct.
- **Side effects:** clean up timers, sockets and listeners in the effect cleanup. Guard async effects against unmounted state (`mounted` flag pattern). Guard stale sockets by comparing `ws !== wsRef.current` in handlers.
- **Persistence:** versioned AsyncStorage keys (`…_v1`); wrap `JSON.parse` in `try/catch` with a safe fallback; bump the version when the stored shape changes incompatibly.
- **Networking:** all server communication goes through `useWebSocketClient`/`ConnectionContext`. Messages must match `types/ws.ts`. Always attach the token; handle `error` messages and timeouts so the UI never spins forever (existing 20 s apps and 15 s icons timeouts).
- **UX states:** every async view needs loading, empty and error states; show connection status through `StatusPill`.
- **Pairing input is untrusted:** parse QR data defensively (`parsePairingData`), validate ip/port, and never log the token.
- **Accessibility and platforms:** touch targets at least 44 px, readable contrast in both themes, and test Android and iOS behaviour (camera permission strings live in `app.json`).
- **Performance:** use `FlatList`/`DraggableFlatList` for lists, avoid creating inline objects in hot render paths, and keep icon data URIs cached.

## 6. Functionality and protocol logic

- **The WebSocket protocol is a versionless contract.** Adding a field or message type: update `pc-client/src/types.ts`, `mobile/src/types/ws.ts`, the server's `parseClientMessage` and mobile's `handleMessage` in one PR. Prefer additive, optional fields so older phones keep working.
- Every client message includes `auth.token`; every new message type needs validation and a documented response.
- Failure must be explicit: the server answers invalid or disallowed requests with an `error` message, and the client surfaces it.
- Pairing format `tapbridge://pair?ip&port&token[&tls=1]` is shared by the server, desktop app and mobile scanner; change all three together.
- Features must degrade gracefully per OS (for example, macOS has no icons today).
- Default behaviour must be safe: new options default to the more restrictive setting.

## 7. Testing and quality gates

The repo currently has no tests or lint config. Until they exist, every change must at minimum:

1. Typecheck: `npx tsc -p . --noEmit` in `pc-client` and `pc-desktop`, `npx tsc --noEmit` in `mobile`.
2. Be exercised manually: run the desktop app, pair a phone, launch an app and a website.
3. For protocol or security changes, test the failure paths (bad token, oversized message, rate limit, malformed JSON).

When tests are added, put pure logic tests next to the code (`*.test.ts`), start with the server's validation, `resolveLauncher` and discovery parsing, and run them in CI.

## 8. Git and review

- Branch from `main`; imperative commit subjects ("Add X", "Fix Y"); one logical change per PR.
- PR descriptions state what changed, why, and how it was verified.
- Never commit `node_modules`, `dist`, `.env*`, certificates or real tokens.
