// Raw key agreement for the message envelope: X25519 (RFC 7748) from CryptoKit, and secp256k1 from the
// bundled libsecp256k1. Synchronous: each takes well under a millisecond. No KDF here; the caller runs
// its own. Every failure throws one fixed text, so no key can reach a log or an error report, and the
// caller falls back to JS.

import CryptoKit
import ExpoModulesCore

internal final class X25519Exception: Exception {
  override var code: String { "ERR_X25519" }
  override var reason: String { "X25519 failed" }
}

internal final class Secp256k1Exception: Exception {
  override var code: String { "ERR_SECP256K1" }
  override var reason: String { "secp256k1 failed" }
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

    // A 65-byte uncompressed public key in, the shared point out in the same form.
    Function("secp256k1") { (secret: Data, publicKey: Data) throws -> Data in
      var scalar = [UInt8](secret)
      var point = [UInt8](repeating: 0, count: 65)
      defer {
        mera_secp256k1_wipe(&scalar, scalar.count)
        mera_secp256k1_wipe(&point, point.count)
      }
      guard scalar.count == 32, publicKey.count == 65,
        mera_secp256k1_point(&point, scalar, [UInt8](publicKey)) == 1
      else {
        throw Secp256k1Exception()
      }
      return Data(point)
    }
  }
}
