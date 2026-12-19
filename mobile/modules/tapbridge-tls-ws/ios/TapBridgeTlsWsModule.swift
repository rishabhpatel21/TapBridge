import CommonCrypto
import ExpoModulesCore
import Foundation
import Security

private enum class DerParseError: Error {
  case truncated
}

private func readDerTlv(_ data: Data, at offset: inout Int) throws -> (tag: UInt8, headerLen: Int, contentRange: Range<Int>, totalRange: Range<Int>) {
  guard offset < data.count else { throw DerParseError.truncated }
  let start = offset
  let tag = data[offset]
  offset += 1
  guard offset < data.count else { throw DerParseError.truncated }
  let lenByte = data[offset]
  offset += 1

  var contentLen = 0
  if (lenByte & 0x80) == 0 {
    contentLen = Int(lenByte)
  } else {
    let count = Int(lenByte & 0x7f)
    guard count > 0, count <= 4, offset + count <= data.count else { throw DerParseError.truncated }
    // DER forbids leading zero length octets and non-minimal multi-byte lengths < 128.
    guard data[offset] != 0 else { throw DerParseError.truncated }
    for _ in 0..<count {
      contentLen = (contentLen << 8) | Int(data[offset])
      offset += 1
    }
    guard contentLen >= 0x80 else { throw DerParseError.truncated }
  }
  guard contentLen >= 0, offset + contentLen <= data.count else { throw DerParseError.truncated }
  let contentStart = offset
  let contentEnd = offset + contentLen
  offset = contentEnd
  return (tag, contentStart - start, contentStart..<contentEnd, start..<contentEnd)
}

/// Extracts exact DER-encoded ASN.1 SubjectPublicKeyInfo (element index 6 in TBSCertificate) from X.509 certificate bytes.
private func extractSpkiDer(from certDer: Data) -> Data? {
  do {
    var rootOff = 0
    let certTlv = try readDerTlv(certDer, at: &rootOff)
    guard certTlv.tag == 0x30, rootOff == certDer.count else { return nil }

    var tbsOff = certTlv.contentRange.lowerBound
    let tbsTlv = try readDerTlv(certDer, at: &tbsOff)
    guard tbsTlv.tag == 0x30 else { return nil }

    var fieldOff = tbsTlv.contentRange.lowerBound
    let tbsEnd = tbsTlv.contentRange.upperBound

    // Optional explicit [0] version tag
    guard fieldOff < tbsEnd else { return nil }
    if certDer[fieldOff] == 0xa0 {
      _ = try readDerTlv(certDer, at: &fieldOff)
    }
    // serialNumber, signature, issuer, validity, subject (5 mandatory fields before SubjectPublicKeyInfo)
    for _ in 0..<5 {
      guard fieldOff < tbsEnd else { return nil }
      _ = try readDerTlv(certDer, at: &fieldOff)
    }
    guard fieldOff < tbsEnd else { return nil }
    let spkiTlv = try readDerTlv(certDer, at: &fieldOff)
    guard spkiTlv.tag == 0x30 else { return nil }
    return certDer.subdata(in: spkiTlv.totalRange)
  } catch {
    return nil
  }
}

private func sha256Data(_ input: Data) -> Data {
  var hash = [UInt8](repeating: 0, count: Int(CC_SHA256_DIGEST_LENGTH))
  input.withUnsafeBytes { raw in
    _ = CC_SHA256(raw.baseAddress, CC_LONG(input.count), &hash)
  }
  return Data(hash)
}

private func constantTimeEquals(_ lhs: Data, _ rhs: Data) -> Bool {
  guard lhs.count == rhs.count else { return false }
  var diff: UInt8 = 0
  for i in 0..<lhs.count {
    diff |= lhs[i] ^ rhs[i]
  }
  return diff == 0
}

/// Reads the server's SPKI SHA-256 pin from a TLS handshake. The authentication challenge is
/// cancelled as soon as the pin is read, so no request is ever sent over this connection. The
/// pairing connection that follows is pinned to the result.
private final class CertificateProbe: NSObject, URLSessionDelegate {
  private let onResult: (_ spkiPin: String?, _ errorCode: String?, _ message: String?) -> Void
  private let lock = NSLock()
  private var finished = false
  private var session: URLSession?

  init(onResult: @escaping (String?, String?, String?) -> Void) {
    self.onResult = onResult
  }

  func start(host: String, port: Int, timeoutSeconds: TimeInterval) {
    var components = URLComponents()
    components.scheme = "https"
    components.host = host
    components.port = port
    components.path = "/"
    guard let url = components.url else {
      finish(spkiPin: nil, errorCode: "TLS_UNSUPPORTED", message: "Invalid PC address")
      return
    }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = timeoutSeconds
    configuration.waitsForConnectivity = false
    let probeSession = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    lock.lock()
    session = probeSession
    lock.unlock()
    probeSession.dataTask(with: url).resume()
  }

  func urlSession(
    _ session: URLSession,
    didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
          let serverTrust = challenge.protectionSpace.serverTrust,
          let leaf = (SecTrustCopyCertificateChain(serverTrust) as? [SecCertificate])?.first,
          let spkiDer = extractSpkiDer(from: SecCertificateCopyData(leaf) as Data) else {
      finish(spkiPin: nil, errorCode: "CERTIFICATE_INVALID", message: "PC did not present a usable certificate")
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    finish(spkiPin: sha256Data(spkiDer).base64EncodedString(), errorCode: nil, message: nil)
    completionHandler(.cancelAuthenticationChallenge, nil)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    if error != nil {
      finish(spkiPin: nil, errorCode: "TLS_HANDSHAKE_FAILED", message: "Could not reach the PC securely.")
    }
  }

  private func finish(spkiPin: String?, errorCode: String?, message: String?) {
    lock.lock()
    if finished {
      lock.unlock()
      return
    }
    finished = true
    let active = session
    session = nil
    lock.unlock()
    active?.invalidateAndCancel()
    onResult(spkiPin, errorCode, message)
  }
}

private final class PinnedWebSocketConnection: NSObject, URLSessionWebSocketDelegate, URLSessionTaskDelegate {
  let connectionId: String
  let expectedPin: Data
  let host: String
  weak var owner: TapBridgeTlsWsModule?

  var session: URLSession?
  var task: URLSessionWebSocketTask?
  var trustVerified = false
  var closedByCaller = false
  var recordedErrorCode: String?
  var recordedErrorMessage: String?

  init(connectionId: String, expectedPin: Data, host: String, owner: TapBridgeTlsWsModule) {
    self.connectionId = connectionId
    self.expectedPin = expectedPin
    self.host = host
    self.owner = owner
  }

  func start(url: URL, timeoutSeconds: TimeInterval) {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = timeoutSeconds
    config.waitsForConnectivity = false
    config.urlCache = nil
    config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
    config.httpShouldSetCookies = false
    config.tlsMinimumSupportedProtocolVersion = .TLSv12

    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = 1
    let session = URLSession(configuration: config, delegate: self, delegateQueue: queue)
    self.session = session

    let task = session.webSocketTask(with: url)
    self.task = task
    task.resume()
  }

  func send(text: String) -> Bool {
    guard trustVerified, !closedByCaller, let task else { return false }
    task.send(.string(text)) { [weak self] error in
      guard let self, let error, !self.closedByCaller else { return }
      self.owner?.emitError(self.connectionId, code: "NETWORK_UNAVAILABLE", message: error.localizedDescription)
    }
    return true
  }

  func close(code: Int, reason: String) {
    closedByCaller = true
    let closeCode = URLSessionWebSocketTask.CloseCode(rawValue: code) ?? .normalClosure
    task?.cancel(with: closeCode, reason: reason.data(using: .utf8))
    session?.invalidateAndCancel()
    task = nil
    session = nil
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
          let serverTrust = challenge.protectionSpace.serverTrust else {
      recordedErrorCode = "TLS_HANDSHAKE_FAILED"
      recordedErrorMessage = "Missing server trust challenge."
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }

    let chain = (SecTrustCopyCertificateChain(serverTrust) as? [SecCertificate]) ?? []
    guard let leaf = chain.first else {
      recordedErrorCode = "CERTIFICATE_INVALID"
      recordedErrorMessage = "Server presented an empty certificate chain."
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }

    let certDer = SecCertificateCopyData(leaf) as Data
    guard let spkiDer = extractSpkiDer(from: certDer) else {
      recordedErrorCode = "CERTIFICATE_INVALID"
      recordedErrorMessage = "Failed to extract server public key info."
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }

    let actualPin = sha256Data(spkiDer)
    guard constantTimeEquals(actualPin, expectedPin) else {
      recordedErrorCode = "CERTIFICATE_PIN_MISMATCH"
      recordedErrorMessage = "PC security identity has changed. Connection blocked."
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }

    // Enforce SSL host/IP SAN match strictly (strip IPv6 URI brackets if present).
    let normalizedHost = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    let policy = SecPolicyCreateSSL(true, normalizedHost as CFString)
    SecTrustSetPolicies(serverTrust, policy)

    // Pin self-signed single leaf only after SPKI pin matches; CA-issued chains still require OS CA anchors.
    let issuer = SecCertificateCopyNormalizedIssuerSequence(leaf) as Data?
    let subject = SecCertificateCopyNormalizedSubjectSequence(leaf) as Data?
    if chain.count == 1, let issuer, let subject, issuer == subject {
      SecTrustSetAnchorCertificates(serverTrust, [leaf] as CFArray)
      SecTrustSetAnchorCertificatesOnly(serverTrust, true)
    }

    var evalError: CFError?
    guard SecTrustEvaluateWithError(serverTrust, &evalError) else {
      let nsErr = evalError as Error? as NSError?
      let osStatus = OSStatus(nsErr?.code ?? 0)
      let desc = nsErr?.localizedDescription ?? "PC server certificate evaluation failed."
      let trustDetails = (SecTrustCopyResult(serverTrust) as? [String: Any])?["TrustResultDetails"] as? [[String: Any]]
      let detailKeys = trustDetails?.flatMap { $0.keys }.joined(separator: ",") ?? ""

      if osStatus == errSecCertificateExpired ||
          detailKeys.contains("ValidityPeriod") ||
          desc.localizedCaseInsensitiveContains("expired") ||
          desc.localizedCaseInsensitiveContains("not yet valid") {
        recordedErrorCode = "CERTIFICATE_EXPIRED"
        recordedErrorMessage = "PC server TLS certificate is expired or not yet valid."
      } else if osStatus == errSecHostNameMismatch ||
          detailKeys.contains("SSLHostname") ||
          desc.localizedCaseInsensitiveContains("hostname") {
        recordedErrorCode = "HOSTNAME_MISMATCH"
        recordedErrorMessage = "PC server certificate does not match endpoint address."
      } else {
        recordedErrorCode = "CERTIFICATE_INVALID"
        recordedErrorMessage = desc
      }
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }

    trustVerified = true
    completionHandler(.useCredential, URLCredential(trust: serverTrust))
  }

  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didOpenWithProtocol protocol: String?
  ) {
    guard trustVerified, !closedByCaller else {
      recordedErrorCode = recordedErrorCode ?? "TLS_HANDSHAKE_FAILED"
      recordedErrorMessage = recordedErrorMessage ?? "WebSocket opened without TLS trust verification."
      close(code: 1008, reason: "tls_unverified")
      return
    }
    owner?.emitOpen(connectionId)
    receiveNext()
  }

  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
    reason: Data?
  ) {
    let reasonText = reason.flatMap { String(data: $0, encoding: .utf8) } ?? ""
    owner?.removeConnection(connectionId)
    if !closedByCaller {
      owner?.emitClose(connectionId, code: closeCode.rawValue, reason: reasonText)
    }
    session.invalidateAndCancel()
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    recordedErrorCode = "TLS_HANDSHAKE_FAILED"
    recordedErrorMessage = "HTTP redirects are disabled for pinned TLS WebSocket connections."
    completionHandler(nil)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let error, !closedByCaller else { return }
    owner?.removeConnection(connectionId)
    let code = recordedErrorCode ?? mapErrorCode(error)
    let msg = recordedErrorMessage ?? error.localizedDescription
    owner?.emitError(connectionId, code: code, message: msg)
    owner?.emitClose(connectionId, code: 1006, reason: msg)
    session.invalidateAndCancel()
  }

  private func receiveNext() {
    guard !closedByCaller, let task else { return }
    task.receive { [weak self] result in
      guard let self, !self.closedByCaller else { return }
      switch result {
      case .success(let message):
        switch message {
        case .string(let text):
          self.owner?.emitMessage(self.connectionId, data: text)
        case .data(let raw):
          if let text = String(data: raw, encoding: .utf8) {
            self.owner?.emitMessage(self.connectionId, data: text)
          }
        @unknown default:
          break
        }
        self.receiveNext()
      case .failure:
        // Handled cleanly by didCloseWith / didCompleteWithError
        break
      }
    }
  }

  private func mapErrorCode(_ error: Error) -> String {
    let nsErr = error as NSError
    if nsErr.domain == NSURLErrorDomain {
      switch nsErr.code {
      case NSURLErrorTimedOut:
        return "CONNECTION_TIMEOUT"
      case NSURLErrorServerCertificateHasBadDate:
        return "CERTIFICATE_EXPIRED"
      case NSURLErrorServerCertificateUntrusted,
           NSURLErrorServerCertificateHasUnknownRoot,
           NSURLErrorServerCertificateNotYetValid:
        return "CERTIFICATE_INVALID"
      case NSURLErrorSecureConnectionFailed,
           NSURLErrorClientCertificateRejected:
        return "TLS_HANDSHAKE_FAILED"
      case NSURLErrorCannotFindHost,
           NSURLErrorCannotConnectToHost,
           NSURLErrorNetworkConnectionLost,
           NSURLErrorNotConnectedToInternet:
        return "NETWORK_UNAVAILABLE"
      default:
        break
      }
    }
    return "TLS_HANDSHAKE_FAILED"
  }
}

public final class TapBridgeTlsWsModule: Module {
  private let lock = NSLock()
  private var connections: [String: PinnedWebSocketConnection] = [:]
  private var probes: [String: CertificateProbe] = [:]

  public func definition() -> ModuleDefinition {
    Name("TapBridgeTlsWs")

    Events("onOpen", "onMessage", "onError", "onClose", "onCertificateProbe")

    Function("connect") { (connectionId: String, url: String, expectedSpkiPin: String, timeoutMs: Int) in
      self.closeInternal(connectionId, code: 1000, reason: "replaced")

      guard let parsed = URL(string: url),
            parsed.scheme?.lowercased() == "wss",
            let host = parsed.host,
            !host.isEmpty else {
        self.emitErrorAndClose(connectionId, code: "TLS_UNSUPPORTED", message: "Native pinned module requires a valid wss:// URL")
        return
      }

      let isCanonicalSpkiPin = expectedSpkiPin.range(
        of: "^[A-Za-z0-9+/]{43}=$",
        options: .regularExpression
      ) != nil
      guard isCanonicalSpkiPin,
            let expectedPin = Data(base64Encoded: expectedSpkiPin),
            expectedPin.count == 32 else {
        self.emitErrorAndClose(connectionId, code: "CERTIFICATE_INVALID", message: "Invalid expected SPKI SHA-256 pin format")
        return
      }

      let conn = PinnedWebSocketConnection(
        connectionId: connectionId,
        expectedPin: expectedPin,
        host: host,
        owner: self
      )
      self.lock.lock()
      self.connections[connectionId] = conn
      self.lock.unlock()

      let safeTimeout = Double(min(max(timeoutMs, 2000), 60000)) / 1000.0
      conn.start(url: parsed, timeoutSeconds: safeTimeout)
    }

    Function("probeCertificate") { (probeId: String, host: String, port: Int, timeoutMs: Int) in
      let trimmedHost = host.trimmingCharacters(in: CharacterSet(charactersIn: "[] "))
      guard !trimmedHost.isEmpty, (1...65535).contains(port) else {
        self.sendEvent("onCertificateProbe", [
          "probeId": probeId, "errorCode": "TLS_UNSUPPORTED", "message": "Invalid PC address"
        ])
        return
      }
      let safeTimeout = TimeInterval(min(max(timeoutMs, 2000), 60000)) / 1000
      let probe = CertificateProbe { spkiPin, errorCode, message in
        self.lock.lock()
        self.probes.removeValue(forKey: probeId)
        self.lock.unlock()
        var event: [String: Any] = ["probeId": probeId]
        if let spkiPin { event["spkiPin"] = spkiPin }
        if let errorCode { event["errorCode"] = errorCode }
        if let message { event["message"] = message }
        self.sendEvent("onCertificateProbe", event)
      }
      self.lock.lock()
      self.probes[probeId] = probe
      self.lock.unlock()
      probe.start(host: trimmedHost, port: port, timeoutSeconds: safeTimeout)
    }

    Function("send") { (connectionId: String, message: String) -> Bool in
      self.lock.lock()
      let conn = self.connections[connectionId]
      self.lock.unlock()
      return conn?.send(text: message) ?? false
    }

    Function("close") { (connectionId: String, code: Int, reason: String) in
      self.closeInternal(connectionId, code: code, reason: reason)
    }

    OnDestroy {
      self.lock.lock()
      let allIds = Array(self.connections.keys)
      self.lock.unlock()
      for id in allIds {
        self.closeInternal(id, code: 1001, reason: "module_destroyed")
      }
    }
  }

  fileprivate func removeConnection(_ connectionId: String) {
    lock.lock()
    connections.removeValue(forKey: connectionId)
    lock.unlock()
  }

  fileprivate func emitOpen(_ connectionId: String) {
    sendEvent("onOpen", ["connectionId": connectionId])
  }

  fileprivate func emitMessage(_ connectionId: String, data: String) {
    sendEvent("onMessage", ["connectionId": connectionId, "data": data])
  }

  fileprivate func emitError(_ connectionId: String, code: String, message: String) {
    sendEvent("onError", ["connectionId": connectionId, "code": code, "message": message])
  }

  fileprivate func emitClose(_ connectionId: String, code: Int, reason: String) {
    sendEvent("onClose", ["connectionId": connectionId, "code": code, "reason": reason])
  }

  fileprivate func emitErrorAndClose(_ connectionId: String, code: String, message: String) {
    emitError(connectionId, code: code, message: message)
    emitClose(connectionId, code: 1006, reason: message)
  }

  private func closeInternal(_ connectionId: String, code: Int, reason: String) {
    lock.lock()
    let existing = connections.removeValue(forKey: connectionId)
    lock.unlock()
    existing?.close(code: code, reason: reason)
  }
}
