// secret * peer on secp256k1, for the message envelope.

#pragma once

#include <stdint.h>

/// `peer` is an uncompressed point (0x04, x, y) and must lie on the curve. Writes the shared point in the
/// same form and returns 1, or returns 0 and leaves `out` zeroed. Constant time in `secret`.
int mera_secp256k1_point(uint8_t out[65], const uint8_t secret[32], const uint8_t peer[65]);
