# TapBridge Project Overview

TapBridge turns a phone into an authenticated launcher for apps and websites on your PC, over the local network. There is no cloud service and no account. Security is a core design goal: encrypted and pinned transport, per-device credentials, and a launcher that never passes client input to a shell.

(This document describes the `development` branch.)

## Features

- **QR pairing with owner approval.** The desktop app generates a short-lived, single-use QR (2 minutes by default). The phone scans it, submits a pairing request, and the PC owner approves or rejects it on the desktop.
- **Pinned TLS.** The server generates a self-signed ECDSA P-256 certificate. Its SPKI SHA-256 pin and fingerprint travel in the QR, and the phone's native module enforces the pin at handshake.
- **Per-device credentials.** Each paired phone gets its own secret and authenticates with an HMAC-SHA256 challenge-response. Devices can be renamed, rotated, revoked or deleted from the desktop app; revocation disconnects active sessions.
- **Safe launching.** Apps launch from configured launchers or discovered installed apps only; websites go through a URL policy (private-network and unregistered-site opt-ins). Commands and arguments are executed separately, never as shell strings.
- **Installed-app discovery** on Linux, macOS and Windows, with icons streamed to the phone. The PC rescans periodically and notifies phones when the app list changes.
- **Launcher grid on the phone.** Add, edit, remove and drag-reorder tiles, pick icons, automatic website favicons, light/dark theme, multiple saved PCs, and a security screen showing the paired PC's endpoint, transport and fingerprint, with Re-pair and Forget PC.
- **Desktop management UI.** Pairing, device list, activity log, and settings (including an explicit dev-only insecure `ws://` toggle).

## Repository structure

```
pc-client/            Node WebSocket server (TypeScript)
  src/index.ts          server, connection handling, desktop control channel
  src/protocol.ts       client message validation
  src/types.ts          config and wire types
  src/pairingManager.ts QR sessions and approval state machine
  src/authMiddleware.ts per-connection auth state, connection limits
  src/deviceRegistry.ts paired devices (devices.json), HMAC proof check
  src/secureStore.ts    encrypted secret vault, OS keychain master key
  src/tlsIdentity.ts    self-signed cert generation, SPKI pin
  src/launcher.ts       launcher resolution, URL policy, safe execution
  src/execParser.ts     .desktop Exec parsing
  src/appDiscovery.ts   installed apps and icons per OS
  test/                 launcher, pairing/auth and server integration tests
  config.json           default server config (bundled into the desktop app)
  tapbridge.service / .plist / .task.xml   standalone-service templates
pc-desktop/           Electron app
  src/main.ts           window, server child process, IPC handlers
  src/desktopBridge.ts  control-channel and QR types/helpers
  src/preload.js        API exposed to the renderer
  src/renderer/         HTML/JS UI
  test/desktop.test.ts
mobile/               Expo / React Native app
  App.tsx               navigation (Connection -> Launcher)
  src/screens/          ConnectionScreen, LauncherScreen
  src/components/       tiles, modals (pairing, QR, manual pair, security), icon picker
  src/state/            Connection and LauncherItems providers
  src/hooks/            useWebSocketClient, useLauncherItems
  src/services/         pairing, QR parser, secure WebSocket, HMAC, SecureStore + saved PCs stores
  src/theme/, types/, utils/, data/
  modules/tapbridge-tls-ws/   native Kotlin/Swift SPKI-pinned WebSocket module
  test/, dist-test/     tests and their compiled output
docs/                 this documentation
```

## Tech stack

| Part | Technology |
|---|---|
| Server | Node.js, TypeScript 5, `ws` 8, `qrcode-terminal`, Node `crypto` only (no OpenSSL CLI) |
| Desktop | Electron 31, `qrcode`, electron-builder (NSIS, DMG, AppImage/deb) |
| Mobile | Expo, React Native, React 19, React Navigation, Reanimated, `expo-camera`, `expo-secure-store`, `expo-crypto`, AsyncStorage, custom native TLS module |
| Tests | Node's built-in `node --test` in all three packages |

## Architecture

```
 Phone (Expo Dev Client)                    PC (Electron app)
 ┌───────────────────────┐   wss:// pinned  ┌──────────────────────────────┐
 │ QR scanner / manual   │ ◄─ scan QR ───── │ Renderer (sandboxed UI)      │
 │ pairingService        │                  │   ▲ IPC (preload bridge)     │
 │ secureWebSocket +     ├── JSON msgs ───► │ main.ts                      │
 │ native pinning module │                  │   ▲ Node IPC (control chan.) │
 │ SecureStore creds     │ ◄── apps/icons ─ │ pc-client server child proc  │
 └───────────────────────┘                  │  pairing, auth, launcher     │
                                            └──────────────────────────────┘
```

### Pairing and authentication flow

1. In the desktop app the owner starts a pairing session. The server creates a session id and challenge and returns a QR payload: `tapbridge://pair?v=3&ip=…&port=…&tls=…&pcId=…&pcName=…&pinAlg=spki-sha256&pin=…&fp=…&sid=…&chal=…&exp=…`.
2. The phone parses and validates it (version, pin format, expiry, host), connects with the pinned socket, and sends `pairing.request` (session id, challenge, device name, platform, device fingerprint).
3. The server moves the session to `pending_approval` and shows the request on the desktop. The owner approves or rejects. Sessions also expire, can be cancelled, and limit attempts.
4. On approval the server issues a per-device secret (kept in its encrypted vault) and sends `pairing.complete`; the phone stores the credential in SecureStore.
5. Later connections: the server sends `auth.challenge` with a nonce, the phone replies `auth.response` with `HMAC-SHA256(secret, nonce|deviceId|certFingerprint)`. The server verifies in constant time, rejects replays and revoked devices, and answers `auth.success` or `auth.failed`.
6. Authenticated phones can send `ping`, `list_apps` and `launch`.

The desktop app and server communicate over a Node IPC channel (server started with `--ipc-master`): control requests such as `pairing.start`, `pairing.approve`, `devices.revoke`, `settings.update`, and `control.event` state snapshots back.

### Messages

Client to server: `pairing.request`, `auth.response`, `ping`, `list_apps { includeIcons?, refresh? }`, `launch { id?, name?, kind: 'app' | 'website', target? }`.

Server to client: `connection.status`, `auth.challenge`, `auth.success`, `auth.failed`, `pairing.status`, `pairing.complete`, `pairing.rejected` / `expired` / `cancelled`, `pong`, `status`, `error { code?, message }`, `apps`, `apps_changed`, `app_icons`, `app_icons_done`.

Types live in `pc-client/src/types.ts` and are mirrored in `mobile/src/types/ws.ts`.

### Launch resolution

A `launch` resolves to a launcher from `config.launchers` (by id) or from discovered installed apps. Arbitrary app targets are not allowed (`allowUnregistered` is ignored). Websites must be valid `http(s)` URLs that pass the policy: unregistered sites need `allowUnregisteredWebsites`, and private-network targets need `allowPrivateNetworkWebsites` (configured launchers are trusted). Results are reported back as a `status` message with a launch outcome.

## Configuration

`pc-client/config.json` (override path with `TAPBRIDGE_CONFIG`). Keys defined in `ServerConfig`:

| Key | Meaning |
|---|---|
| `port` | Listen port (required, default config uses 5050) |
| `launchers` | Array of `{ id, name, kind, target, args? }` (required; validated at load) |
| `allowUnregisteredWebsites` | Allow websites not in `launchers` |
| `allowPrivateNetworkWebsites` | Allow private/loopback website targets for unregistered sites |
| `allowUnregistered` | Ignored; arbitrary app targets are disabled |
| `pairingEnabled`, `pairingTtlMs` | Enable pairing and set QR lifetime (10 s to 10 min) |
| `insecureDevTransport` | Allow plain `ws://` (dev only); also `TAPBRIDGE_DEV_INSECURE_WS=1` |
| `dataDir` | Where `devices.json`, the secret vault and TLS files live (`TAPBRIDGE_DATA_DIR`) |
| `tls` | `{ keyPath, certPath, caPath? }` to use an external certificate |
| `security` | `maxMessageBytes`, `rateLimitWindowMs`, `rateLimitMaxMessages`, `maxInvalidMessages`, `authTimeoutMs`, `maxGlobalConnections`, `maxConnectionsPerIp`, `maxConnectionsPerDevice` |

The master key for the vault comes from the OS keychain by default; `TAPBRIDGE_MASTER_KEY`, `TAPBRIDGE_RAW_KEY` and `TAPBRIDGE_KEY_FILE` override it. `authToken` remains in the types and default config but is no longer used for authentication.

## Setup

Prerequisites: Node.js and npm; for mobile, an Expo Development Build on a phone on the same network (Expo Go cannot do pinned `wss://`).

```bash
npm --prefix pc-client install
npm --prefix pc-desktop install
npm --prefix mobile install

npm --prefix pc-desktop run build
npm --prefix pc-desktop run dev        # desktop app + server

cd mobile
npx expo prebuild --platform android   # or ios
npx expo run:android                   # or run:ios
npx expo start --dev-client
```

Then in the desktop app choose **Pair New Device**, generate a QR, scan it in the mobile app, and approve the request on the desktop.

Production: `npm --prefix pc-desktop run dist` (installers in `pc-desktop/dist`); mobile builds via EAS (see README). The server can also run headless (`npm --prefix pc-client run build && npm --prefix pc-client start`) using the service templates in `pc-client/`.

## Testing

```bash
npm --prefix pc-client test
npm --prefix pc-desktop test
npm --prefix mobile test
npm --prefix mobile run typecheck
```

The `pc-client` suite (32 tests) passed when this document was written. There is no CI configuration and no working lint setup yet.

## Related docs

- [CLAUDE.md](../CLAUDE.md): guidance for Claude sessions
- [CODING_STANDARDS.md](CODING_STANDARDS.md)
- [GIT_WORKFLOW.md](GIT_WORKFLOW.md)
