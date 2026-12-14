# TapBridge Project Overview

TapBridge launches desktop apps and websites on your PC from your phone, over your local network. It is fully local: there is no cloud service and no account.

## Features

- **QR-only pairing.** The desktop app shows a QR encoding `tapbridge://pair?ip=…&port=…&token=…[&tls=1]`. The phone scans it and connects.
- **Launcher grid on the phone.** Tiles for apps and websites, with add/edit/remove, drag-to-reorder, icon picker, and automatic favicons for websites. Tiles persist on the phone (AsyncStorage) and ship with defaults (Brave, VS Code, Spotify, YouTube, Google Docs).
- **Installed-app picker.** The phone can ask the PC for its installed apps (with icons streamed in batches) and add them as tiles. The PC rescans every 60 s and notifies connected phones when the list changes.
- **Cross-platform PC side.** App discovery and launching work on Linux, macOS and Windows.
- **Security controls.** Per-message auth token (constant-time compare), strict payload validation, rate limiting, message size cap, disconnect after repeated invalid messages, optional TLS (`wss://`), and an optional allow-list of launchers.
- **Themes.** Light/dark theme support on mobile.

## Repository structure

```
pc-client/    Node WebSocket server (TypeScript)
  src/index.ts          server, auth, protocol, launching
  src/appDiscovery.ts   installed-app + icon discovery per OS
  src/types.ts          config and wire types
  config.json           default server config (bundled into the desktop app)
  tapbridge.service / .plist / .task.xml   standalone-service templates
pc-desktop/   Electron app that runs the server and shows the QR
  src/main.ts           main process
  src/preload.js        exposes window.tapbridge.onStatus
  src/renderer/         index.html + renderer.js (status + QR UI)
  src/dev-main.cjs      dev entry (ts-node/register)
mobile/       Expo / React Native app
  App.tsx               navigation (Connection -> Launcher)
  src/screens/          ConnectionScreen, LauncherScreen
  src/components/       tiles, modals, QR scanner, icon picker, etc.
  src/state/            Connection, LauncherItems providers
  src/hooks/            useWebSocketClient, useLauncherItems
  src/theme/, types/, utils/, data/
```

## Tech stack

| Part | Technology |
|---|---|
| Server | Node.js, TypeScript 5, `ws` 8, `qrcode-terminal` |
| Desktop | Electron 31, `qrcode`, electron-builder (NSIS, DMG, AppImage/deb) |
| Mobile | Expo, React Native, React 19, React Navigation (native stack), Reanimated, Gesture Handler, `expo-camera`, `react-native-draggable-flatlist`, AsyncStorage |

## Architecture

```
 Phone (Expo app)                         PC (Electron app)
 ┌──────────────────┐   ws:// or wss://   ┌─────────────────────────────┐
 │ QR scanner       │ ◄── scan QR ──────  │ Electron window shows QR    │
 │ ConnectionContext│                     │   ▲ parses server stdout    │
 │ useWebSocketClient├── JSON + token ───► │ pc-client (child process)   │
 │ Launcher UI      │ ◄── apps/icons ──── │  WebSocketServer :5050      │
 └──────────────────┘                     │  → spawn app / open URL     │
                                          └─────────────────────────────┘
```

1. `pc-desktop` starts `pc-client` as a child process (in dev: `npm run dev` in `../pc-client`; packaged: the bundled `server/dist/index.js` under `ELECTRON_RUN_AS_NODE`, with `TAPBRIDGE_CONFIG` pointing at the bundled config).
2. The server loads config, resolves the auth token (env `TAPBRIDGE_AUTH_TOKEN`, else config `authToken`, else a random one generated at startup), and listens on the configured port (default 5050), over TLS if `tls.keyPath` and `tls.certPath` are set.
3. The server logs `Server listening on …` and `Pairing token: …`. The Electron main process parses those lines, builds the pairing URL with the first routable local IPv4, and renders the QR as a data URL to the window.
4. The phone scans the QR, stores `ip/port/token/tls` in AsyncStorage, and opens a WebSocket. It auto-reconnects to the saved server on next start. A ping is sent every 10 s.
5. Each client message is `{ type, payload?, auth: { token } }`. The server validates and dispatches it.

### Protocol

Client to server:
- `ping` → `pong`
- `list_apps { includeIcons?, refresh? }` → `apps { apps, iconsTotal }`, then (if icons requested) `app_icons` batches and `app_icons_done`
- `launch { id?, name?, kind: 'app' | 'website', target }` → `status` ("Launched …") or `error`

Server to client: `status`, `error`, `pong`, `apps`, `apps_changed`, `app_icons`, `app_icons_done`.

Types are defined in `pc-client/src/types.ts` and mirrored in `mobile/src/types/ws.ts`.

### Launch resolution and safety

A `launch` is accepted if (a) its `id` is in `config.launchers`, (b) for apps, it matches a discovered installed app by `id` or `target`, or (c) `allowUnregistered` is true. Websites must be `http(s)` URLs. Processes are started detached. Note the bundled `config.json` sets `allowUnregistered: true`; set it to `false` for a strict allow-list.

## Key modules

- **`pc-client/src/index.ts`**: config and token handling; `createWebSocketServer` (plain or TLS); `parseClientMessage` validation; `checkRateLimit` / `recordInvalid`; `getDiscoveredApps` with a 60 s cache plus background refresh that broadcasts `apps_changed`; `streamIcons` (batches of 8, backpressure aware); `openUrl` / `launchApp` per OS.
- **`pc-client/src/appDiscovery.ts`**: Linux parses `.desktop` files from standard, Flatpak and Snap directories; macOS lists `.app` bundles in `/Applications`, `/System/Applications`, `~/Applications`; Windows uses a PowerShell script with a Start Menu shortcut fallback. Icons are converted to data URIs (png/jpg/webp/gif/svg, max 300 KiB).
- **`pc-desktop/src/main.ts`**: server lifecycle (start, stop, `taskkill` on Windows), status events to the renderer (`starting`, `running`, `error`, `stopped`), QR generation.
- **`mobile/src/state/ConnectionContext.tsx`**: connection params, app list, icon cache, timeouts (20 s for app list, 15 s for icons), reaction to `apps_changed`.
- **`mobile/src/screens/LauncherScreen.tsx`**: the tile grid and launch actions; **`ConnectionScreen.tsx`**: pairing and connection status.

## Configuration

`pc-client/config.json` (override path with `TAPBRIDGE_CONFIG`):

| Key | Meaning |
|---|---|
| `port` | Listen port (required) |
| `authToken` | Pairing token; empty or `CHANGE_ME` means a random one per start. `TAPBRIDGE_AUTH_TOKEN` overrides it |
| `allowUnregistered` | Allow launching targets not in `launchers` or discovered apps |
| `launchers` | Explicit `{ id, name, kind, target, args? }` entries (required key) |
| `tls` | `{ keyPath, certPath, caPath? }` to serve `wss://` |
| `security` | `maxMessageBytes` (65536), `rateLimitWindowMs` (10000), `rateLimitMaxMessages` (80), `maxInvalidMessages` (5) |

## Setup

Prerequisites: Node.js and npm; Expo tooling and a phone (Expo Go or a dev build) on the same Wi-Fi.

```bash
# Desktop app (starts the server too)
cd pc-desktop && npm install && npm run dev

# Mobile app
cd mobile && npm install && npm run start
```

Then scan the QR in the desktop window from the mobile app.

Production: `cd pc-desktop && npm run dist` (installers in `pc-desktop/dist`); mobile via EAS (`npx eas build --platform android|ios --profile production`), as described in `README.md`.

Standalone server (no Electron): `cd pc-client && npm install && npm run build && TAPBRIDGE_AUTH_TOKEN=… npm start`; the QR is printed to the terminal. Service templates for systemd, launchd and Windows Task Scheduler are in `pc-client/`.

## Troubleshooting

- *No QR*: the server failed to start; check the desktop window message or the server's stderr.
- *Unauthorized*: token mismatch (often a regenerated token after restart); re-scan the QR.
- *Cannot connect*: same network, firewall allowing the port, and the QR's IP being the right interface.

## Current state

The repository has no automated tests, no CI, and no working lint setup. The server typechecks cleanly with `tsc --noEmit`.
