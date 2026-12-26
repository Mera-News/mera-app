// bitcoin-core's libsecp256k1, unmodified (secp256k1/README.md), compiled into this one file. Internal
// linkage lets the compiler drop everything mera_secp256k1_point does not reach, its big tables included.

#define SECP256K1_API extern __attribute__((internal_linkage))
#define ENABLE_MODULE_ECDH 1

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wunused-function"
#include "secp256k1/src/secp256k1.c"
#pragma clang diagnostic pop

#include "mera_secp256k1.h"

// Replaces the library's own hash step: the caller runs its own KDF.
static int whole_point(unsigned char *out, const unsigned char *x, const unsigned char *y, void *data) {
  (void)data;
  out[0] = 0x04;
  memcpy(out + 1, x, 32);
  memcpy(out + 33, y, 32);
  return 1;
}

int mera_secp256k1_point(uint8_t out[65], const uint8_t secret[32], const uint8_t peer[65]) {
  secp256k1_pubkey point;
  if (peer[0] == 0x04 && secp256k1_ec_pubkey_parse(secp256k1_context_static, &point, peer, 65) &&
      secp256k1_ecdh(secp256k1_context_static, out, &point, secret, whole_point, NULL)) {
    return 1;
  }
  secp256k1_memclear_explicit(out, 65);
  return 0;
}

void mera_secp256k1_wipe(void *bytes, size_t length) {
  secp256k1_memclear_explicit(bytes, length);
}
