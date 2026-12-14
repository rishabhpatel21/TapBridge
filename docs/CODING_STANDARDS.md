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
- **No duplicated logic.** Shared helpers go in a `utils/` module. Wire types are mirrored by hand in `pc-client/src/types.ts` and `mobile/src/types/ws.ts` (see section 6); do not add more copies.
- **No secrets in the repo.** Tokens, certificates and keys come from environment variables or untracked files. Placeholder values only in templates.
- Keep changes focused: one concern per commit/PR, and update docs (`CLAUDE.md`, this file, README) when behaviour changes.

## 2. Folder structure

Three independent npm projects; do not add cross-project imports. Share only through the documented wire protocol.

```
pc-client/src/   index.ts (server entry), protocol.ts, types.ts, pairingManager.ts, authMiddleware.ts,
                 deviceRegistry.ts, secureStore.ts, tlsIdentity.ts, launcher.ts, execParser.ts, appDiscovery.ts
pc-client/test/  *.test.ts (node --test)
pc-desktop/src/  main.ts (main process), desktopBridge.ts, preload.js, renderer/
pc-desktop/test/ desktop.test.ts
mobile/src/      components/ data/ hooks/ screens/ services/ state/ theme/ types/ utils/
mobile/modules/  tapbridge-tls-ws (native SPKI-pinned WebSocket)
mobile/test/     mobile.test.ts
```

Mobile rules:
- `screens/`: one file per navigable screen; compose components and read state, little logic of their own.
- `components/`: reusable UI, one component per file, named export matching the file name.
- `hooks/`: stateful logic with no UI (`useWebSocketClient`, `useLauncherItems`).
- `state/`: React context providers; each exposes a `useXContext` hook that throws if used outside its provider.
- `theme/`: colors, spacing, typography, shadows. `types/`, `utils/` (pure helpers), `data/` (static defaults).
- Add new providers to `AppProviders.tsx`.

Server rules: `index.ts` is already large; put new cohesive logic in its own module under `pc-client/src/` rather than adding to it.
Mobile `services/` holds non-UI logic (pairing, QR parsing, secure socket, storage).

## 3. Server (`pc-client`) code logic

- **Treat every incoming message as hostile.** Keep the existing order: connection and IP limits, size cap, JSON parse, object check, schema validation (`protocol.ts`), then dispatch. Only `ping`, `pairing.request` and `auth.response` may be handled before authentication; everything else requires an authenticated connection.
- **Validate with explicit guards** (`isNonEmptyString(value, maxLength)`, `isOptionalString`) and bound every string length. Reject unknown message types.
- **Authentication:** per-device HMAC-SHA256 proof over `nonce|deviceId|certFingerprint`, compared with `crypto.timingSafeEqual` after a length check. Nonces are single use. Never reintroduce a shared static token.
- **Secrets:** per-device secrets live only in the encrypted vault (`secureStore.ts`); never write them to logs, `devices.json` or the desktop UI. Refuse symlinks for data files as the existing code does.
- **Count invalid input** (`recordInvalid`) and close abusive sockets (policy close 1008); keep connection limits (global, per IP, per device) and the auth timeout.
- **Launching (`launcher.ts`):** never build shell command strings from client input. Resolve a launcher from config or discovered apps, validate and execute `command` plus `args` separately, reject control characters and shell metacharacters, and apply the website URL policy (`validateWebsiteUrl`, private-network and unregistered-website opt-ins). New launch paths must go through `resolveLauncher` and `executeLauncher`.
- **Spawn detached with `stdio: 'ignore'`** and `unref()`; never block the event loop on app launch.
- **Per-OS behaviour** goes behind `process.platform` switches in one place; support Windows, macOS and Linux or state the limitation.
- **Async work must not crash the server:** wrap in `try/catch`, log with `log()`, send a generic error with a stable `code` to the client (no stack traces or file paths).
- **Caching:** discovery results are cached with a TTL and refreshed in the background; icon data is cached by app id and invalidated when the app set changes. Respect backpressure (`socket.bufferedAmount`) when streaming.
- **Modules stay cohesive:** pairing, auth, registry, storage, TLS, launching and discovery each have their own file; do not grow `index.ts` with logic that belongs in them.
- **Exports for tests:** logic worth testing is exported (for example `loadConfig`, `parseClientMessage`) and the server can be started programmatically.
- Add new config keys to `ServerConfig` in `types.ts` with safe defaults (the more restrictive option), validate them in `loadConfig`, and document them in README and `docs/PROJECT_OVERVIEW.md`.

## 4. Desktop (`pc-desktop`) standards

- **Renderer security:** keep `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`. Expose the minimum through `preload.js` with `contextBridge`; never pass raw Node or Electron objects to the page, and never load remote content.
- **IPC contract:** each renderer action is an `ipcMain.handle('tapbridge:<area>-<action>')` handler in `main.ts` that **validates its arguments** (types, lengths) before forwarding to the server over the control channel. Add the handler, the `preload.js` entry and the server-side control case together.
- **Main process owns all side effects** (spawning the server, settings, QR generation); the renderer only renders state received via `state-update`.
- **Server lifecycle:** every start path needs a matching stop path (`stopServer` on quit and signals, `taskkill /T /F` on Windows). Do not leave orphaned child processes.
- Escape or use `textContent` for any device-supplied string (device names) rendered in the UI.
- Packaging changes (`extraResources`, `files`) must be verified with `npm run dist` on at least one OS.

## 5. Mobile standards

- **Components:** function components with typed `Props`; named exports; hooks at the top level only.
- **Styling:** `StyleSheet.create` via a `createStyles(colors)` factory memoized with `useMemo` on the theme (see `LauncherTile`). Take colors from `useTheme()`, and spacing/radius/typography from `theme/`. No hard-coded colors or magic spacing numbers in components; support light and dark.
- **State:** shared state lives in context providers; local UI state stays in the component. Memoize context values and callbacks passed down, and keep dependency arrays correct.
- **Services vs UI:** protocol, crypto, storage and pairing logic belongs in `src/services/` as plain, injectable modules (see the `*ForTest` setters and backend parameters) so it can be unit tested without React Native.
- **Credentials:** device secrets go only into SecureStore via `secureCredentialStore`; AsyncStorage holds non-secret data only. Never log secrets, pins or tokens. Use versioned storage keys (`…_v2`) and migrate or clear legacy data explicitly.
- **Transport:** connections go through `secureWebSocket` and the pinned native module. Fail closed when pinning is unavailable (Expo Go); never silently downgrade `wss` to `ws`. Insecure dev transport must be explicit and visibly warned.
- **Side effects:** clean up timers, sockets and listeners in the effect cleanup. Guard async effects against unmounted state. Guard stale sockets in handlers by comparing against the current ref.
- **QR and manual input is untrusted:** parse with `parsePairingQr`, validate version, pin format, host and expiry.
- **Networking UX:** handle `error` messages and timeouts so the UI never spins forever; every async view has loading, empty and error states.
- **Accessibility and platforms:** touch targets at least 44 px, readable contrast in both themes, test Android and iOS (camera permission strings live in `app.json`).
- **Performance:** use list virtualization for lists, avoid inline objects in hot render paths, keep icon data URIs cached.

## 6. Functionality and protocol logic

- **The protocol is versioned** (`PROTOCOL_VERSION` in `pairingManager.ts`, `SUPPORTED_PAIRING_VERSION` in `qrParser.ts`). Breaking changes bump it and are rejected cleanly by the older side with a helpful message.
- Adding a message or field: update `pc-client/src/types.ts`, `protocol.ts`, `mobile/src/types/ws.ts` and the handlers on both sides, plus tests, in one PR. Prefer additive, optional fields.
- Every new message type needs validation, an auth requirement decision, a documented response and failure `code`.
- Failure must be explicit: the server answers invalid or disallowed requests with an `error` message and the client surfaces it.
- The pairing QR format is shared by `pairingManager.ts`, the desktop app and `qrParser.ts`; change all together.
- Revocation and credential rotation must take effect immediately (disconnect active sessions).
- Features must degrade gracefully per OS (for example, macOS has no icons today).
- Defaults are safe: new options default to the more restrictive setting.

## 7. Testing and quality gates

Each package has a `node --test` suite (`pc-client/test`, `pc-desktop/test`, `mobile/test`). Every change must at minimum:

1. Pass `npm test` in each package it touches, and `npm run typecheck` in `mobile`.
2. Add or update tests for new logic, especially validation, auth, pairing state transitions, launcher resolution and QR parsing. Put failure-path tests next to the happy path (bad proof, replayed nonce, expired session, oversized message, rate limit, malformed JSON).
3. Be exercised manually when it touches UI or pairing: run the desktop app, pair a phone, launch an app and a website.

`mobile/dist-test/` is generated by `npm test`; do not edit it by hand. There is no lint setup yet; if you add ESLint, wire the existing `lint` script and add it to these gates.

## 8. Git and review

Follow [GIT_WORKFLOW.md](GIT_WORKFLOW.md): work branches come from `development`, PRs target `development` (never `main`), commit messages and PR descriptions are written like a professional developer. Never commit `node_modules`, `dist`, `.env*`, certificates, device data or real tokens.
