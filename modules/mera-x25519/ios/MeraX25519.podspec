Pod::Spec.new do |s|
  s.name           = 'MeraX25519'
  s.version        = '1.0.0'
  s.summary        = 'X25519 key agreement from CryptoKit'
  s.description    = 'Local Expo module: one synchronous X25519 function for the message envelope.'
  s.license        = { :type => 'PROPRIETARY' }
  s.author         = 'Mera Labs B.V.'
  s.homepage       = 'https://mera.news'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
