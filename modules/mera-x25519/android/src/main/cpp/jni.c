#include <jni.h>

#include "mera_secp256k1.h"

// Null means refused: a wrong length, a bad secret or a point off the curve.
JNIEXPORT jbyteArray JNICALL
Java_news_mera_x25519_MeraX25519Module_point(JNIEnv *env, jobject self, jbyteArray secret, jbyteArray peer) {
  (void)self;
  if ((*env)->GetArrayLength(env, secret) != 32 || (*env)->GetArrayLength(env, peer) != 65) return NULL;
  uint8_t s[32], p[65], out[65];
  (*env)->GetByteArrayRegion(env, secret, 0, 32, (jbyte *)s);
  (*env)->GetByteArrayRegion(env, peer, 0, 65, (jbyte *)p);
  int ok = mera_secp256k1_point(out, s, p);
  mera_secp256k1_wipe(s, sizeof s);
  jbyteArray answer = ok ? (*env)->NewByteArray(env, 65) : NULL;
  if (answer) (*env)->SetByteArrayRegion(env, answer, 0, 65, (jbyte *)out);
  mera_secp256k1_wipe(out, sizeof out);
  return answer;
}
