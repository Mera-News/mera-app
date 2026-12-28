Pod::Spec.new do |s|
  s.name           = 'MeraX25519'
  s.version        = '1.0.0'
  s.summary        = 'X25519 from CryptoKit and secp256k1 from libsecp256k1'
  s.description    = 'Local Expo module: synchronous key agreement for the message envelope.'
  s.license        = { :type => 'AGPL-3.0-only' }
  s.author         = 'Mera Labs B.V.'
  s.homepage       = 'https://mera.news'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # mera_secp256k1.c includes the library itself, so nothing in secp256k1/ is compiled on its own.
  s.source_files = "*.{h,c,swift}"
  s.preserve_paths = "secp256k1/**/*"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
