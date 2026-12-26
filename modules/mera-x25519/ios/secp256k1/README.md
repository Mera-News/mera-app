libsecp256k1 v0.8.0 (commit 6e2c8bc4ecdc6e71dbe7a368f360d8d453ce435d), from
https://github.com/bitcoin-core/secp256k1. MIT licence, see COPYING. Only the files
`../mera_secp256k1.c` reads are here, all unmodified. iOS and Android both build this copy.

To check it, or after copying newer files in, from this folder:

    git clone --depth 1 --branch v0.8.0 https://github.com/bitcoin-core/secp256k1 /tmp/secp256k1
    find COPYING include src -type f -exec cmp {} /tmp/secp256k1/{} \;
