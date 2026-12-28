# CLAUDE.md

Guidance for Claude sessions working in this repository.

## Git rules

- **Never open a PR into `main` and never merge into `main`.** `main` is only updated by the owner.
- Integration branch is **`development`**. Before starting, check that `origin/development` exists (`git ls-remote --heads origin development`). If it does not, create it from `main` and push it.
- Create your work branch **from `development`** (`feature/…`, `fix/…`, `docs/…`, `chore/…`), and open the PR **into `development`**.
- Write commit messages and PR descriptions like a professional developer: imperative subject under ~72 chars, a body that explains what and why, no filler. Do not leave placeholder or auto-generated-sounding text.
- Branch names are `<type>/<short-kebab-description>` with type one of `feature`, `fix`, `docs`, `chore`, `refactor`.
- Commit bodies are wrapped at ~72 columns; one logical change per commit. PR descriptions use Summary, Changes, Testing and Notes sections, and say plainly what was not tested.
- Never commit secrets, tokens, certificates, `devices.json`, `secrets.vault.json`, `node_modules` or build output.
- If the environment or session instructions require a specific branch name or trailer lines, follow them in addition to these rules.

## Coding standards

- TypeScript strict everywhere; 2-space indent, single quotes, semicolons; small single-purpose functions with intention-revealing names; early returns; named constants with units.
- Treat every incoming message as hostile: keep the order connection limits, size cap, JSON parse, schema validation (`protocol.ts`), then dispatch. Never reintroduce a shared static token, never build shell strings from client input, and send launches through `resolveLauncher` and `executeLauncher`.
- Keep modules cohesive; put new server logic in its own file under `pc-client/src/` instead of growing `index.ts`.
- Desktop: each renderer action is an `ipcMain.handle('tapbridge:<area>-<action>')` that validates its arguments, with a matching `preload.js` entry and server control case.
- Mobile: theme styles via a `createStyles(colors)` factory with `useTheme()` and tokens from `theme/`; protocol, crypto and storage logic in `src/services/`; secrets only in SecureStore; fail closed when TLS pinning is unavailable.
- Protocol changes update `pc-client/src/types.ts`, `protocol.ts`, `mobile/src/types/ws.ts` and both sides' handlers, with tests, in one PR.
- Add or update tests for new logic, including failure paths, and run `npm test` in each package you touch.

## What this is

TapBridge lets a phone launch desktop apps and websites on a PC over the local network, with no cloud. A Node WebSocket server (`pc-client`) runs on the PC, wrapped by an Electron app (`pc-desktop`) that generates pairing QR codes and approves devices. An Expo / React Native app (`mobile`) scans the QR, pairs, and sends launch commands. Security is central: TLS with certificate pinning, per-device HMAC challenge-response, no shell injection.

## Layout

Three independent npm projects (no root `package.json`, no workspaces):

| Dir | What | Stack |
|---|---|---|
| `pc-client/` | WebSocket server: pairing, auth, device registry, app discovery, launcher | Node, TypeScript (strict, CommonJS), `ws`, `qrcode-terminal` |
| `pc-desktop/` | Electron shell: runs the server as a child process over IPC, shows QR, approves/revokes devices | Electron 31, TypeScript, `qrcode`, electron-builder |
| `mobile/` | Phone app + native TLS-pinning module | Expo, React Native, TypeScript, React Navigation |

Server modules (`pc-client/src/`): `index.ts` (server, connection handling, desktop control channel), `protocol.ts` (client message validation), `types.ts` (config + wire types), `pairingManager.ts` (QR sessions, approval state machine), `authMiddleware.ts` (per-connection auth state, limits), `deviceRegistry.ts` (`devices.json`, HMAC proof check), `secureStore.ts` (encrypted secret vault + OS keychain master key), `tlsIdentity.ts` (self-signed ECDSA P-256 cert, SPKI pin), `launcher.ts` (resolve + safely execute launchers, URL policy), `execParser.ts` (parse `.desktop` Exec lines), `appDiscovery.ts` (installed apps + icons per OS), `appWindows.ts` (open app windows: list, focus, close, force close), `windowsScript.ts` (the one fixed PowerShell script, passed in an environment variable because it no longer fits a command line, plus the runner), `windowPlacement.ts` + `placementHelper.ts` + `placementTypes.ts` (put a launched app's window on a chosen screen: one shared PowerShell helper process, matching and retries in TypeScript, wire types and `place` validation), `powershellLineHelper.ts` (generic long-lived PowerShell helper: one ASCII-escaped JSON line in and out per request with ids, serial queue, answer timeout that kills it, output size cap; errors say whether a request may have reached the helper, so only unsent ones are retried; `placementHelper.ts` and `mediaHelper.ts` are thin users of it), `mediaSessions.ts` (per-player media list, play, pause, next, previous and seek: Windows goes through the helper, macOS and Linux run one command per call) and `mediaHelper.ts` (the one fixed Windows media script and its lifecycle: starts on first use, ends 30 s after the last call, on server close or on a crash or timeout; a control or seek is never sent twice, only a list is retried once; the player id and command travel only as JSON data), `screens.ts` (monitors from the script to `Screen[]`: hashed ids, main screen first, at most 8, and the identify messages), `ownerSettings.ts` (owner choices from the desktop app, such as the media, volume, lock and sleep, Close apps and Move windows switches, saved in `dataDir/settings.json`, override `config.json`).

Desktop (`pc-desktop/src/`): `main.ts` (window, server process, IPC handlers), `desktopBridge.ts` (control-channel and QR helpers), `identifyScreens.ts` (validates the `screens.identify` control event and shows a number card on each screen; kept apart from Electron so it is tested), `preload.js` (the only API exposed to the renderer), `renderer/` (plain HTML/JS UI).

Mobile (`mobile/`): `App.tsx`, `src/screens/`, `src/components/`, `src/state/` (Connection, LauncherItems, theme providers), `src/hooks/`, `src/services/` (pairing, QR parsing, secure WebSocket, HMAC, SecureStore and saved-PC stores), `modules/tapbridge-tls-ws/` (native Kotlin/Swift module doing SPKI pinning). Screens: `services/screens.ts` (pure parsing, `fitScreens` map layout, texts), `components/ScreensSheet.tsx` and `ScreensMap.tsx`, `hooks/useScreensIdentify.ts`. Scene screens: `services/placements.ts` (pure: `Scene.placements` as `pcId -> tileId -> {screenId, layout, number, width, height}` with its limits and parsing, missing-screen numbering, the `place` of a launch, place-result notices, picker and strip texts), `components/ScreenPickerSheet.tsx` (the picker, opened from a tap on an app in `SceneOrderStrip`), `hooks/useMissingScreens.ts`. The scene editor lists screens while it is open (`useRunningApps`); `LauncherScreen` sends `place` only for a scene run, only for the active PC and only when `manage.move` is a boolean, and folds `place.result` into the scene notice for 15 s after the last launch. Screen ids belong to one PC, so never share placements between PCs.

## Commands

Run each from its own directory (or use `npm --prefix <dir> …`).

```bash
# pc-client
npm install
npm run dev          # ts-node src/index.ts (config.json from cwd)
npm run build        # tsc -> dist/
npm start            # node dist/index.js
npm test             # build, then node --test test/*.test.ts (32 tests pass on development)

# pc-desktop
npm install
npm run dev          # Electron via ts-node; also spawns the server from ../pc-client
npm run build        # builds pc-client, then tsc
npm test             # build + node --test test/*.test.ts
npm run dist         # build + electron-builder -> pc-desktop/dist

# mobile
npm install
npm run start        # expo start (pinned wss needs a Dev Client, not Expo Go)
npm run typecheck    # tsc --noEmit
npm test             # tsc -p tsconfig.test.json, then node --test dist-test/test/mobile.test.js
```

`mobile` has a `lint` script (`eslint .`) but no ESLint dependency or config, so it does not run. No CI config is present. Only `pc-client` tests were run while writing these docs.

## Protocol essentials

- Transport: `wss://` by default (self-signed cert generated by the server). Plain `ws://` only when `insecureDevTransport` is true or `TAPBRIDGE_DEV_INSECURE_WS=1`.
- Pairing QR: `tapbridge://pair?v=3&ip&port&tls&pcId&pcName&pinAlg=spki-sha256&pin&fp&sid&chal&exp`. Single use, 2 minutes by default.
- Pairing: phone sends `pairing.request`; the desktop owner approves or rejects; the server issues a per-device secret (stored in the phone's SecureStore, and in the server's encrypted vault).
- Reconnect: server sends `auth.challenge` (nonce); phone answers `auth.response` with `HMAC-SHA256(secret, nonce|deviceId|certFingerprint)`.
- After auth: `ping`, `list_apps`, `launch`. Server replies `status`, `error`, `pong`, `apps`, `apps_changed`, `app_icons`, `app_icons_done`.
- Music pushes: `media.players` from a new PC carries `push: true`. Only then may the phone send `media.subscribe` (payload-free; an older PC app drops a phone after 5 unknown messages) and later `media.unsubscribe`. A subscribed phone gets a `media.players` whenever something it shows changes (read by one shared 1 s poll in `mediaPush.ts` that runs only while someone is subscribed; normal playback progress and a drift of up to 3 s are not changes, the phone draws progress itself). Rows then carry `artworkId` (16 hex of the cover hash) and `artwork` is '' when this connection already received that cover; a new or repeated subscribe resends covers. The phone keeps covers per player id, still polls `media.list` every 15 s as a safety net while pushed, and every 3 s against an older PC. Phones that never subscribe get full covers and no ids. Pushes stop when the owner turns media off.
- Lyrics: media rows carry `album` (PC app that has it; '' when unknown, absent from an older PC). The phone looks up synced lyrics itself on https://lrclib.net (`mobile/src/services/lyrics.ts`, `lrc.ts`): only title, artist, album and length are sent, only for the playing track of a non-browser player while the Media tab is open, with a 4 s timeout, a per-track in-memory cache and a switch on the Media card (default on, stored in AsyncStorage). The PC never contacts that service.
- Launch answers: `launch` may carry an optional `requestId` (1 to 64 of `A-Za-z0-9_.:-`, made by the phone). A new PC echoes it on the `status` or `error` answer for that launch, so the phone can match the answer to a tile; an older PC sends none, and the phone then uses the tile tapped last that still waits. An older phone sends none and gets answers without one.
- OBS: `obs.state` and `obs.action` (scene, mute, stream, record, replay, virtual camera) answer with `obs.state`. `obs.volume` `{ input, db }` sets one input's level: `input` 1 to 200 characters, `db` a finite number from -100 to 0. It has no reply on success (the next `obs.state` shows it) and errors use the `obs_` codes. The PC paces it per phone: at most 20 a second, one request at a time, only the newest value per input waits. Muting reuses `obs.action` `mic.toggle` with the input name, which accepts any listed input.
- `ObsState.inputs[].volumeDb` is a number in dB (never infinite: -inf is -100) or `null` when OBS could not read that one input. The phone must tell a missing `volumeDb` (an older PC) from `null`: it shows the Audio mixer and sends `obs.volume` only when the field is present, because an older PC drops a phone after 5 messages it does not know. A phone sends no more than about 4 `obs.volume` a second, well under the 80 per 10 seconds message limit.
- Open apps (Windows PC only for now): `running` carries `manage: { close }` when the PC can list and control windows. Only then may the phone send `running.list` and `running.action` (`focus`, `close`, `force_close`; an older PC app drops a phone after 5 unknown messages). The PC answers `running.apps` and `running.result`. Closing needs the owner's "Close apps" setting (`systemActions.apps`, off by default); focus does not. `running.apps` entries have an opaque `id` (a hash of the program path, one id per program) used for actions, and an optional `appId` (the matching discovered app) used only to find the icon. At most 3 actions may be pending; more get `cooldown`. Window titles, paths and process ids never leave `appWindows.ts`.
- Screens: `manage` may also carry `screens: true`, and `running.apps` then carries `screens` (`{ id, number, main, x, y, width, height }` in physical pixels, at most 8, number 1 is the main screen, `id` is `scr:` plus a hash, never a device name) and each app a `screenIds` list (topmost window's screen first). Only when `manage.screens` is set may the phone send the payload-free `screens.identify` (an older PC app drops a phone on unknown messages); the PC answers `screens.identify.result { ok, message }`, at most one run every 3 seconds for all phones, and sends the desktop app a `control.event` `screens.identify` that shows a number on each screen for 3 seconds. The list script sets per-monitor DPI awareness, otherwise Windows reports scaled-down sizes.
- Moving windows: `manage.move` is present whenever the PC can place windows and is true only when the owner's Move windows switch (`systemActions.windows`, off by default) is on; `running.apps` carries `move` too, and the phone learns a change by polling, like `close`. `launch` may carry `place: { screenId, layout }` (`screenId` is `scr:` plus 16 hex characters, `layout` is `keep`, `full`, `left` or `right`; extra keys reject the message). The normal `status` answer never waits for the move; afterwards the PC sends `place.result { id, ok, code?, message }` (`id` is the launch id; codes `moving_off`, `no_window`, `fullscreen`, `screen_missing` (ok true: it went to the main screen), `blocked`, `failed`). Without `place` nothing changes and no helper starts. The PC takes a window list before the launch, then for up to 8 s takes a new window of the launched program (same path or the same name match as `appWindows`; a website means the default browser), or the front window of an app that was already open. Every move re-checks the phone's sign-in and the switch, at most 12 placements run at once, and the helper ends 15 s after the last one. Titles, paths and process ids never reach a phone or a log. Moving an app that is already open: `running.action` with `{ action: 'move', id, screenId }` (exactly these keys; `screenId` is required and valid for a move and rejected for every other action). It goes through the same queue and pending limit as the other actions, needs only the Move windows switch (not Close apps) and has no cooldown. `windowPlacement.moveOpen` takes the front-most window of that program (not excluded), moves it once with the helper-only layout `same` (maximised stays maximised, a minimised window is restored on the new screen, anything else keeps its size, then it is raised without taking focus) and checks once more with a dry run. An unknown screen is `screen_missing` with `ok: false` and moves nothing (a launch falls back to the main screen instead); `running.result` also gained the codes `moving_off`, `fullscreen` and `screen_missing`. `same` is never accepted from a phone. A placement that is still watching lets go of a window `moveOpen` has taken. `test/windowsScript.real.test.ts` runs the real PowerShell list and helper on Windows only (read only).
- Types are defined in `pc-client/src/types.ts` and mirrored by hand in `mobile/src/types/ws.ts`. Change both together.

## Gotchas

- Pairing and auth are the security boundary. Do not weaken validation, rate limits, constant-time comparisons or the HMAC input format without understanding both sides (`deviceRegistry.ts` and `mobile/src/services/`).
- `allowUnregistered` is **ignored** (the server logs that arbitrary app targets are disabled). Apps launch only from `config.launchers` or discovered apps. Websites need `allowUnregisteredWebsites` unless listed; private-network URLs need `allowPrivateNetworkWebsites`.
- `authToken` still exists in `config.json`/`ServerConfig` but static-token auth is gone; old `{ip,port,token}` QRs are rejected.
- Desktop and server talk over Node IPC (`--ipc-master`, `process.send`), with `control.event`/control requests (`pairing.start`, `devices.revoke`, …). Add new desktop actions in `index.ts`, `main.ts` (`ipcMain.handle`) and `preload.js` together.
- Renderer is sandboxed (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`). Keep it that way; expose only what `preload.js` lists.
- Server data (`devices.json`, `secrets.vault.json`, `tls/`) lives in `dataDir` (`TAPBRIDGE_DATA_DIR`; the desktop app uses Electron's `userData`). Never commit it. Env vars: `TAPBRIDGE_CONFIG`, `TAPBRIDGE_DATA_DIR`, `TAPBRIDGE_DEV_INSECURE_WS`, `TAPBRIDGE_MASTER_KEY`, `TAPBRIDGE_RAW_KEY`, `TAPBRIDGE_KEY_FILE`, `TAPBRIDGE_ICON_DIR`, `TAPBRIDGE_SHORTCUT_PATH`, `TAPBRIDGE_LOG_LEVEL` (debug|info|warn|error), `TAPBRIDGE_LOG_FORMAT` (`json` or text), `TAPBRIDGE_LOG_FILE=0` (disable the file log in `dataDir/logs`).
- Pinned TLS needs the native module, so the mobile app requires `npx expo prebuild` and a Dev Client; Expo Go fails closed.
- `mobile/dist-test/` is compiled test output that is committed; regenerate it with `npm test` rather than hand-editing.
- `pc-client/tapbridge.{service,plist,task.xml}` are standalone-service templates with placeholder paths and tokens.
- `dist`, `node_modules`, `.env*` and `doc/` are git-ignored.
