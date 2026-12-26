// Raw X25519 (RFC 7748) from Android's own "XDH", for the message envelope. Android 13 and later;
// older versions throw. No KDF here; the caller runs its own. Every failure throws one fixed text
// with no cause, so no key can reach a log or an error report, and the caller falls back to JS.
package news.mera.x25519

import android.os.Build
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.KeyAgreement

internal class X25519Exception : CodedException("ERR_X25519", "X25519 failed", null)

// The fixed DER header in front of a raw 32-byte X25519 key (RFC 8410).
private val PKCS8_PREFIX = "302e020100300506032b656e04220420".decodeHex()
private val X509_PREFIX = "302a300506032b656e032100".decodeHex()

private fun String.decodeHex() = chunked(2).map { it.toInt(16).toByte() }.toByteArray()

class MeraX25519Module : Module() {
  override fun definition() = ModuleDefinition {
    Name("MeraX25519")

    Function("x25519") { secret: ByteArray, publicKey: ByteArray ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || secret.size != 32 || publicKey.size != 32) {
        throw X25519Exception()
      }
      try {
        val keys = KeyFactory.getInstance("XDH")
        val agreement = KeyAgreement.getInstance("XDH")
        agreement.init(keys.generatePrivate(PKCS8EncodedKeySpec(PKCS8_PREFIX + secret)))
        agreement.doPhase(keys.generatePublic(X509EncodedKeySpec(X509_PREFIX + publicKey)), true)
        agreement.generateSecret()
      } catch (e: Exception) {
        throw X25519Exception()
      }
    }
  }
}
