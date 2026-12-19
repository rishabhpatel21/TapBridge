package com.tapbridge.tlsws

import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.ConnectionSpec
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.internal.tls.OkHostnameVerifier
import okio.ByteString
import java.net.SocketTimeoutException
import java.net.URI
import java.net.UnknownHostException
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.CertificateExpiredException
import java.security.cert.CertificateNotYetValidException
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLPeerUnverifiedException
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

private class PinnedTlsException(
  val code: String,
  message: String,
  cause: Throwable? = null
) : CertificateException(message, cause)

private class ActiveSocketHolder(
  val client: OkHttpClient,
  @Volatile var webSocket: WebSocket? = null,
  @Volatile var terminalErrorCode: String? = null,
  @Volatile var closedByCaller: Boolean = false
)

class TapBridgeTlsWsModule : Module() {
  private val connections = ConcurrentHashMap<String, ActiveSocketHolder>()

  override fun definition() = ModuleDefinition {
    Name("TapBridgeTlsWs")

    Events("onOpen", "onMessage", "onError", "onClose", "onCertificateProbe")

    Function("connect") { connectionId: String, url: String, expectedSpkiPin: String, timeoutMs: Int ->
      closeInternal(connectionId, 1000, "replaced")

      val parsedUri = try {
        URI(url)
      } catch (e: Exception) {
        emitErrorAndClose(connectionId, "TLS_UNSUPPORTED", "Invalid WebSocket URL")
        return@Function
      }

      if (!"wss".equals(parsedUri.scheme, ignoreCase = true) || parsedUri.host.isNullOrBlank()) {
        emitErrorAndClose(connectionId, "TLS_UNSUPPORTED", "Native pinned module requires a valid wss:// URL")
        return@Function
      }

      val canonicalPin = expectedSpkiPin.trim()
      if (!Regex("^[A-Za-z0-9+/]{43}=$").matches(canonicalPin)) {
        emitErrorAndClose(connectionId, "CERTIFICATE_INVALID", "Invalid expected SPKI SHA-256 pin format")
        return@Function
      }

      val expectedPinBytes = try {
        Base64.decode(canonicalPin, Base64.NO_WRAP)
      } catch (_: Exception) {
        ByteArray(0)
      }
      if (expectedPinBytes.size != 32) {
        emitErrorAndClose(connectionId, "CERTIFICATE_INVALID", "Invalid expected SPKI SHA-256 pin format")
        return@Function
      }

      val holderRef = arrayOfNulls<ActiveSocketHolder>(1)
      val platformTm = defaultPlatformTrustManager()

      val pinnedTrustManager = object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
          throw CertificateException("Client certificates are not supported")
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = platformTm.acceptedIssuers

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
          if (chain.isNullOrEmpty()) {
            val ex = PinnedTlsException("CERTIFICATE_INVALID", "Server presented an empty certificate chain")
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          }

          val leaf = chain[0]

          try {
            leaf.checkValidity()
          } catch (e: CertificateExpiredException) {
            val ex = PinnedTlsException("CERTIFICATE_EXPIRED", "PC server TLS certificate has expired", e)
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          } catch (e: CertificateNotYetValidException) {
            val ex = PinnedTlsException("CERTIFICATE_INVALID", "PC server TLS certificate is not yet valid", e)
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          }

          val ku = leaf.keyUsage
          if (ku != null && (ku.isEmpty() || !ku[0])) {
            val ex = PinnedTlsException("CERTIFICATE_INVALID", "PC certificate lacks digitalSignature KeyUsage")
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          }

          if (leaf.basicConstraints >= 0) {
            val ex = PinnedTlsException("CERTIFICATE_INVALID", "CA certificate cannot be used as server leaf identity")
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          }

          val eku = try {
            leaf.extendedKeyUsage
          } catch (_: Exception) {
            null
          }
          if (eku != null && !eku.contains("1.3.6.1.5.5.7.3.1")) {
            val ex = PinnedTlsException("CERTIFICATE_INVALID", "PC certificate lacks TLS Server Authentication usage")
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          }

          val actualSpkiDigest = MessageDigest.getInstance("SHA-256").digest(leaf.publicKey.encoded)
          if (!MessageDigest.isEqual(actualSpkiDigest, expectedPinBytes)) {
            val ex = PinnedTlsException(
              "CERTIFICATE_PIN_MISMATCH",
              "PC security identity has changed. Connection blocked."
            )
            holderRef[0]?.terminalErrorCode = ex.code
            throw ex
          }

          val isSelfSigned = chain.size == 1 && leaf.issuerX500Principal == leaf.subjectX500Principal
          if (isSelfSigned) {
            try {
              leaf.verify(leaf.publicKey)
            } catch (e: Exception) {
              val ex = PinnedTlsException("CERTIFICATE_INVALID", "Invalid self-signed certificate signature", e)
              holderRef[0]?.terminalErrorCode = ex.code
              throw ex
            }
          } else {
            try {
              platformTm.checkServerTrusted(chain, authType)
            } catch (e: CertificateExpiredException) {
              val ex = PinnedTlsException("CERTIFICATE_EXPIRED", "Certificate chain expired", e)
              holderRef[0]?.terminalErrorCode = ex.code
              throw ex
            } catch (e: CertificateException) {
              val ex = PinnedTlsException("CERTIFICATE_INVALID", e.message ?: "Untrusted certificate chain", e)
              holderRef[0]?.terminalErrorCode = ex.code
              throw ex
            }
          }
        }
      }

      val sslContext = SSLContext.getInstance("TLS")
      sslContext.init(null, arrayOf(pinnedTrustManager), SecureRandom())

      val safeTimeoutMs = timeoutMs.coerceIn(2000, 60000).toLong()
      val client = OkHttpClient.Builder()
        .connectTimeout(safeTimeoutMs, TimeUnit.MILLISECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .writeTimeout(safeTimeoutMs, TimeUnit.MILLISECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
        .sslSocketFactory(sslContext.socketFactory, pinnedTrustManager)
        .hostnameVerifier(HostnameVerifier { hostname, session ->
          val verified = OkHostnameVerifier.verify(hostname, session)
          if (!verified) {
            holderRef[0]?.terminalErrorCode = "HOSTNAME_MISMATCH"
          }
          verified
        })
        .build()

      val holder = ActiveSocketHolder(client = client)
      holderRef[0] = holder
      connections[connectionId] = holder

      val request = Request.Builder().url(url).build()
      val ws = client.newWebSocket(request, object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
          if (connections[connectionId] !== holder || holder.closedByCaller) return
          sendEvent("onOpen", mapOf("connectionId" to connectionId))
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
          if (connections[connectionId] !== holder || holder.closedByCaller) return
          sendEvent("onMessage", mapOf("connectionId" to connectionId, "data" to text))
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
          if (connections[connectionId] !== holder || holder.closedByCaller) return
          sendEvent("onMessage", mapOf("connectionId" to connectionId, "data" to bytes.utf8()))
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
          webSocket.close(code, reason)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
          if (connections.remove(connectionId, holder)) {
            client.dispatcher.executorService.shutdown()
          }
          sendEvent(
            "onClose",
            mapOf("connectionId" to connectionId, "code" to code, "reason" to reason)
          )
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
          connections.remove(connectionId, holder)
          client.dispatcher.executorService.shutdown()
          if (holder.closedByCaller) return
          val mapped = mapThrowableToError(t, holder.terminalErrorCode)
          emitError(connectionId, mapped.first, mapped.second)
          sendEvent(
            "onClose",
            mapOf("connectionId" to connectionId, "code" to 1006, "reason" to mapped.second)
          )
        }
      })

      holder.webSocket = ws
    }

    Function("probeCertificate") { probeId: String, host: String, port: Int, timeoutMs: Int ->
      probeCertificate(probeId, host, port, timeoutMs)
    }

    Function("send") { connectionId: String, message: String ->
      val holder = connections[connectionId] ?: return@Function false
      val ws = holder.webSocket ?: return@Function false
      ws.send(message)
    }

    Function("close") { connectionId: String, code: Int, reason: String ->
      closeInternal(connectionId, code, reason)
    }

    OnDestroy {
      for (id in connections.keys.toList()) {
        closeInternal(id, 1001, "module_destroyed")
      }
    }
  }

  /**
   * Reads the server's SPKI SHA-256 pin from a TLS handshake and closes the socket without
   * sending any data. The trust manager here accepts any certificate only because nothing is
   * transmitted over this socket; the pairing connection that follows is pinned to the result.
   */
  private fun probeCertificate(probeId: String, host: String, port: Int, timeoutMs: Int) {
    Thread {
      if (host.isBlank() || port !in 1..65535) {
        emitProbe(probeId, null, "TLS_UNSUPPORTED", "Invalid PC address")
        return@Thread
      }
      val captured = arrayOfNulls<ByteArray>(1)
      val readOnlyTrustManager = object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
          throw CertificateException("Client certificates are not supported")
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = arrayOf()

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
          val leaf = chain?.firstOrNull()
            ?: throw CertificateException("Server presented an empty certificate chain")
          captured[0] = MessageDigest.getInstance("SHA-256").digest(leaf.publicKey.encoded)
        }
      }
      try {
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(null, arrayOf(readOnlyTrustManager), SecureRandom())
        val safeTimeoutMs = timeoutMs.coerceIn(2000, 60000)
        val socket = sslContext.socketFactory.createSocket() as javax.net.ssl.SSLSocket
        try {
          socket.soTimeout = safeTimeoutMs
          socket.connect(java.net.InetSocketAddress(host, port), safeTimeoutMs)
          socket.startHandshake()
        } finally {
          try {
            socket.close()
          } catch (_: Exception) {
          }
        }
        val digest = captured[0]
        if (digest == null) {
          emitProbe(probeId, null, "CERTIFICATE_INVALID", "PC did not present a certificate")
        } else {
          emitProbe(probeId, Base64.encodeToString(digest, Base64.NO_WRAP), null, null)
        }
      } catch (e: Exception) {
        val mapped = mapThrowableToError(e, null)
        emitProbe(probeId, null, mapped.first, mapped.second)
      }
    }.start()
  }

  private fun emitProbe(probeId: String, spkiPin: String?, errorCode: String?, message: String?) {
    val event = mutableMapOf<String, Any>("probeId" to probeId)
    if (spkiPin != null) event["spkiPin"] = spkiPin
    if (errorCode != null) event["errorCode"] = errorCode
    if (message != null) event["message"] = message
    sendEvent("onCertificateProbe", event)
  }

  private fun defaultPlatformTrustManager(): X509TrustManager {
    val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
    factory.init(null as KeyStore?)
    return factory.trustManagers.filterIsInstance<X509TrustManager>().firstOrNull()
      ?: throw IllegalStateException("System X509TrustManager unavailable")
  }

  private fun mapThrowableToError(t: Throwable, recordedCode: String?): Pair<String, String> {
    if (recordedCode != null) {
      val msg = when (recordedCode) {
        "CERTIFICATE_PIN_MISMATCH" -> "PC security identity has changed. Connection blocked."
        "CERTIFICATE_EXPIRED" -> "PC server TLS certificate has expired."
        "CERTIFICATE_INVALID" -> "PC server TLS certificate is invalid."
        "HOSTNAME_MISMATCH" -> "PC server certificate does not match endpoint address."
        else -> t.message ?: "TLS verification failed"
      }
      return recordedCode to msg
    }

    var cursor: Throwable? = t
    while (cursor != null) {
      when (cursor) {
        is PinnedTlsException -> return cursor.code to (cursor.message ?: "TLS pin error")
        is CertificateExpiredException -> return "CERTIFICATE_EXPIRED" to "PC server TLS certificate has expired."
        is CertificateNotYetValidException -> return "CERTIFICATE_INVALID" to "PC server TLS certificate is not yet valid."
        is SSLPeerUnverifiedException -> return "HOSTNAME_MISMATCH" to "PC server certificate does not match endpoint address."
        is SocketTimeoutException -> return "CONNECTION_TIMEOUT" to "Connection to PC timed out."
        is UnknownHostException -> return "NETWORK_UNAVAILABLE" to "Unable to reach PC host on the network."
        is javax.net.ssl.SSLException -> return "TLS_HANDSHAKE_FAILED" to (cursor.message ?: "TLS handshake failed.")
      }
      cursor = cursor.cause
    }

    if (t is java.io.IOException) {
      return "NETWORK_UNAVAILABLE" to (t.message ?: "Network connection unavailable.")
    }
    return "TLS_HANDSHAKE_FAILED" to (t.message ?: "TLS handshake failed.")
  }

  private fun closeInternal(connectionId: String, code: Int, reason: String) {
    val holder = connections.remove(connectionId) ?: return
    holder.closedByCaller = true
    try {
      val safeCode = if (code in 1000..4999) code else 1000
      holder.webSocket?.close(safeCode, reason)
    } catch (_: Exception) {
    }
    try {
      holder.client.dispatcher.executorService.shutdown()
    } catch (_: Exception) {
    }
  }

  private fun emitError(connectionId: String, code: String, message: String) {
    sendEvent(
      "onError",
      mapOf(
        "connectionId" to connectionId,
        "code" to code,
        "message" to message
      )
    )
  }

  private fun emitErrorAndClose(connectionId: String, code: String, message: String) {
    emitError(connectionId, code, message)
    sendEvent(
      "onClose",
      mapOf(
        "connectionId" to connectionId,
        "code" to 1008,
        "reason" to message
      )
    )
  }
}
