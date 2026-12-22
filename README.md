# TapBridge

TapBridge turns your phone into an authenticated, zero-shell-injection PC application & website launcher over your local network.

## Components

- `pc-client/` — Node.js + TypeScript WebSocket (`wss://`) backend server, pairing & auth engine, app discovery, and OS launcher executor.
- `pc-desktop/` — Electron desktop companion for starting the server, generating temporary QR codes, approving/rejecting pairing requests, and managing paired mobile devices.
- `mobile/` — Expo React Native app for scanning pairing QR codes, managing paired PCs, storing device credentials in OS SecureStore, and launching PC shortcuts.

## Quick Start

### 1. Install Dependencies

```powershell
npm --prefix pc-client install
npm --prefix pc-desktop install
npm --prefix mobile install
```

### 2. Build & Run TapBridge Desktop (recommended)

```powershell
npm --prefix pc-desktop run build
npm --prefix pc-desktop run dev
```

Or run the headless server directly:

```powershell
npm --prefix pc-client run build
npm --prefix pc-client run start
```

### 3. Run the Mobile App (Expo Development Build)

Native handshake-level TLS SPKI certificate pinning requires an Expo Development Build (Expo Go is not supported for pinned `wss://` connections and will fail closed):

```powershell
cd mobile
# Android Dev Client (requires Android SDK + JDK)
npx expo prebuild --platform android
npx expo run:android

# iOS Dev Client (macOS + Xcode required)
npx expo prebuild --platform ios
npx expo run:ios

# Or start Metro once Dev Client is installed
npx expo start --dev-client
```

### Cloud builds with EAS (no Android SDK needed)

TapBridge uses a native TLS-pinning module, so it cannot run in Expo Go. Besides the local Dev Client above, you can build installable apps in Expo's cloud with `mobile/eas.json`:

```bash
npm install -g eas-cli
eas login
cd mobile
eas init                                              # first time only: links the project to your Expo account
eas build --platform android --profile preview        # installable APK for testing
eas build --platform android --profile development    # Dev Client APK (live reload)
eas build --platform android --profile production     # AAB for Google Play
```

When the build finishes, open the link EAS prints on your phone to download and install the APK. iOS builds need a paid Apple Developer account. Pairing still requires the phone and PC to be on the same network.

## Pairing & Authentication Workflow

1. Open **TapBridge Desktop** and go to **Pair New Device** -> click **Generate Pairing QR**.
2. Open **TapBridge Mobile** -> tap **Scan Pairing QR** (no camera? Choose **Can't scan?** on both sides, then type the last number of the PC address and the code).
3. Mobile verifies the PC identity & TLS certificate fingerprint (`fp`) embedded in the 2-minute single-use QR payload and submits an approval request.
4. On **TapBridge Desktop**, verify the device name/platform/fingerprint in the incoming approval modal and click **Approve** (or **Reject**).
5. The PC issues a unique per-device credential, which Mobile stores in OS **SecureStore** (Android Keystore / iOS Keychain). Subsequent connections use HMAC-SHA256 challenge-response authentication.

### Managing Paired Devices

- **TapBridge Desktop -> Devices:** Search devices, **Rename**, **Rotate** credentials, or **Revoke** access (immediately disconnects active sessions and blocks reconnection).
- **TapBridge Mobile -> Security & Pairing (shield icon):** Inspect paired PC endpoint, transport mode, trusted SHA-256 certificate fingerprint, device ID, trigger **Re-pair**, or **Forget PC** (clears local SecureStore credentials on the phone).

## Configuration (`pc-client/config.json`)

```json
{
  "port": 5050,
  "allowUnregisteredWebsites": false,
  "pairingEnabled": true,
  "pairingTtlMs": 120000,
  "insecureDevTransport": false,
  "launchers": []
}
```

Key options (`ServerConfig`):
- `port`: WebSocket server listening port (default `5050`).
- `allowUnregisteredWebsites`: Allow websites that are not listed in `launchers` (arbitrary application targets are always disabled).
- `pairingEnabled`: Enables or disables new pairing sessions cleanly.
- `pairingTtlMs`: QR pairing session lifetime in milliseconds (`30000`–`600000`, default `120000` / 2 minutes).
- `insecureDevTransport`: Must remain `false` for encrypted `wss://`. Set `true` (or env `TAPBRIDGE_DEV_INSECURE_WS=1`) **only** for explicit local `ws://` development when self-signed cert installation on mobile is impractical.
- `dataDir`: Custom directory for `devices.json`, `secrets.vault.json`, and `tls/server.crt`.
- `tls`: Optional `{ keyPath, certPath, caPath? }` if supplying an externally issued certificate.
- `security`: Optional connection/rate limits (`authTimeoutMs`, `maxMessageBytes`, `rateLimitWindowMs`, `rateLimitMaxMessages`, `maxInvalidMessages`, `maxGlobalConnections`, `maxConnectionsPerIp`, `maxConnectionsPerDevice`).

## Dev vs Production Transport Modes

- **Encrypted TLS (`wss://`, default):** Generates an ECDSA P-256 self-signed certificate and embeds its SHA-256 fingerprint in every QR code. Because mobile OS WebSocket implementations do not accept unpinned self-signed certificates in JS without trusting the certificate on the OS (or custom native TLS pinning), install `server.crt` on test phones or use `ws-dev` strictly on trusted development networks.
- **Explicit Dev WS (`ws://`, opt-in):** Toggle **Dev Insecure WS** in Desktop Settings or set `TAPBRIDGE_DEV_INSECURE_WS=1`. Both Desktop and Mobile show explicit unencrypted-transport warnings and never downgrade silently.

## Migrating from Pre-Task-003 Shared Tokens

Legacy static `authToken` WebSocket authentication and `{ ip, port, token }` JSON QR codes are no longer accepted:
- Mobile detects and removes old `tapbridge_connection_v1` token storage on startup and prompts you to scan a fresh QR code.
- Remove any legacy `authToken` usage from external clients; only paired device challenge-response sessions are authorized.

## Verification & Known Platform Scope

Run automated tests across all three packages:

```powershell
npm --prefix pc-client test
npm --prefix pc-desktop test
npm --prefix mobile test
npm --prefix mobile run typecheck
```

Verified on Windows 11 (`Node v24.19.0`). Live hardware flows on Linux/macOS OS keychains (`secret-tool` / macOS `security`) and physical Android/iOS camera/SecureStore devices are implemented per platform APIs and mocked in unit tests, and should be smoke-tested on target hardware before release.
