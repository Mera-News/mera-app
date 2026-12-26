// Raw X25519 (RFC 7748) from CryptoKit, for the message envelope. Synchronous: it takes well under a
// millisecond. No KDF here; the caller runs its own. Every failure throws one fixed text, so no key
// can reach a log or an error report, and the caller falls back to JS.

import CryptoKit
import ExpoModulesCore

internal final class X25519Exception: Exception {
  override var code: String { "ERR_X25519" }
  override var reason: String { "X25519 failed" }
}

public class MeraX25519Module: Module {
  public func definition() -> ModuleDefinition {
    Name("MeraX25519")

    Function("x25519") { (secret: Data, publicKey: Data) throws -> Data in
      guard secret.count == 32, publicKey.count == 32,
        let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: secret),
        let peer = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: publicKey),
        let shared = try? key.sharedSecretFromKeyAgreement(with: peer)
      else {
        throw X25519Exception()
      }
      return shared.withUnsafeBytes { Data($0) }
    }
  }
}
