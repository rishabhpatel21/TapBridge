# CLAUDE.md

Guidance for Claude sessions working in this repository. See [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) for the longer description and [docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md) for the coding standards (clean code, folder structure, server, desktop, mobile, protocol). Follow those standards when writing code.

## What this is

TapBridge lets a phone launch desktop apps and websites on a PC over the local network. A Node WebSocket server runs on the PC (wrapped by an Electron app that shows a pairing QR), and an Expo / React Native app scans the QR and sends `launch` commands. No cloud component.

## Layout

Three independent npm projects (no root `package.json`, no workspaces):

| Dir | What | Stack |
|---|---|---|
| `pc-client/` | WebSocket server: auth, validation, rate limiting, app discovery, launching | Node, TypeScript (strict, CommonJS), `ws`, `qrcode-terminal` |
| `pc-desktop/` | Electron shell: spawns the server, parses its stdout, renders the pairing QR | Electron 31, TypeScript, `qrcode`, electron-builder |
| `mobile/` | Phone app: scan QR, show launcher grid, send commands | Expo, React Native, TypeScript, React Navigation |

Key files:
- `pc-client/src/index.ts`: whole server (config loading, token, TLS, message parsing, rate limit, launch, icon streaming).
- `pc-client/src/appDiscovery.ts`: per-OS installed-app discovery (Linux `.desktop` files, macOS `.app` bundles, Windows via PowerShell plus a Start Menu shortcut fallback) and icon-to-data-URI.
- `pc-client/src/types.ts` and `mobile/src/types/ws.ts`: the wire protocol types. **These are duplicated by hand; change both together.**
- `pc-desktop/src/main.ts`: Electron main process. `preload.js` exposes `window.tapbridge.onStatus`; `renderer/` is the plain HTML/JS window.
- `mobile/src/state/ConnectionContext.tsx`: connection, app list and icon cache. `mobile/src/hooks/useWebSocketClient.ts` is the socket. `mobile/src/hooks/useLauncherItems.ts` persists the user's tiles in AsyncStorage.
- `mobile/src/components/QrScannerModal.tsx`: parses the pairing QR.

## Commands

Run each from its own directory.

```bash
# Server (pc-client)
npm install
npm run dev        # ts-node src/index.ts (reads ./config.json from cwd)
npm run build      # tsc -> dist/
npm start          # node dist/index.js
npx tsc -p . --noEmit   # typecheck only (passes on main)

# Desktop (pc-desktop)
npm install
npm run dev        # Electron via ts-node; spawns `npm run dev` in ../pc-client
npm run build      # builds pc-client, then tsc
npm run dist       # build + electron-builder; installers in pc-desktop/dist

# Mobile
npm install
npm run start      # expo start (also: android, ios, web)
npx tsc --noEmit   # typecheck
```

There are **no tests** anywhere. `mobile/package.json` has a `lint` script (`eslint .`) but no ESLint dependency or config exists, so it will not work as-is. No CI config is present.

## Wire protocol (WebSocket, JSON)

- Pairing URL (QR content): `tapbridge://pair?ip=<ip>&port=<port>&token=<token>[&tls=1]`. Default port 5050.
- Every client message carries `auth: { token }`; the server checks it per message with a constant-time compare.
- Client to server: `ping`, `list_apps` (`{ includeIcons?, refresh? }`), `launch` (`{ id?, name?, kind: 'app'|'website', target }`).
- Server to client: `status`, `error`, `pong`, `apps`, `apps_changed`, `app_icons`, `app_icons_done`. A `status` message is sent on connect before any auth.
- Server limits (from `security` config, defaults): 64 KiB message, 80 messages per 10 s per socket, socket closed after 5 invalid messages.

## How launching is resolved (`resolveLauncher` in `pc-client/src/index.ts`)

1. `payload.id` matches an entry in `config.launchers`.
2. For `kind: 'app'`, `id` or `target` matches a discovered installed app.
3. Otherwise accepted only if `config.allowUnregistered` is true.

Websites must be `http(s)://` URLs. Apps are spawned detached (`shell: true` on Linux, `cmd /c start` on Windows, `open -a` on macOS).

## Conventions

- TypeScript strict everywhere, 2-space indent, single quotes, semicolons.
- Server logging goes through `log()` with a `[TapBridge]` prefix.
- Mobile state uses React context providers composed in `AppProviders.tsx` (Theme, Connection, LauncherItems); screens are `Connection` and `Launcher` in a native stack.
- Persisted mobile keys: `tapbridge_connection_v1`, `tapbridge_launcher_items_v1`.

## Gotchas

- **The Electron app learns the token and port by regex-parsing the server's stdout** (`Pairing token: ...`, `Server listening on ws(s)://...`) in `pc-desktop/src/main.ts`. Changing those log lines in `pc-client/src/index.ts` silently breaks the QR.
- The QR uses only the first local IPv4 address (link-local `169.254.x.x` deprioritized). On multi-NIC machines it may be the wrong one.
- If `authToken` is empty or `CHANGE_ME`, a random token is generated on every start, so previously paired phones get `Unauthorized` after a restart. Set `authToken` or `TAPBRIDGE_AUTH_TOKEN` to persist it. `TAPBRIDGE_CONFIG` overrides the config path.
- Shipped `pc-client/config.json` has `allowUnregistered: true` (the README example shows `false`). With it true, any paired phone can launch arbitrary commands (Linux uses a shell). Treat the token as a credential.
- Packaged app: `pc-client/dist` and `config.json` are copied to `resources/server/` via electron-builder `extraResources`, and the server runs under `ELECTRON_RUN_AS_NODE`. Build `pc-client` first (`npm run build` in `pc-desktop` does this).
- Dev mode of the desktop app runs the server from `../pc-client` with that directory as cwd, so it uses `pc-client/config.json`.
- Mobile `connect` silently does nothing without a token. The default `defaultItems` targets (e.g. `brave-browser`) are Linux-flavored.
- macOS discovery returns no icons; Windows icons are extracted to `os.tmpdir()/tapbridge-icons`. Icons over 300 KiB or of unsupported type are skipped.
- `dist`, `node_modules` and `.env*` are git-ignored. `mobile/.expo/` is committed.
- `pc-client/tapbridge.{service,plist,task.xml}` are templates for running the server standalone; they contain placeholder paths (`youruser`) and tokens.
