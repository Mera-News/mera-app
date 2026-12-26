cmake_minimum_required(VERSION 3.22.1)
project(mera_secp256k1 C)

add_library(mera_secp256k1 SHARED src/main/cpp/jni.c ../ios/mera_secp256k1.c)
target_include_directories(mera_secp256k1 PRIVATE ../ios)
target_compile_options(mera_secp256k1 PRIVATE -fvisibility=hidden)
