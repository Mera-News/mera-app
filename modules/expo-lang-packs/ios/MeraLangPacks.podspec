Pod::Spec.new do |s|
  s.name           = 'MeraLangPacks'
  s.version        = '1.0.0'
  s.summary        = 'On-device language pack status and language detection'
  s.description    = 'Local Expo module: Translation framework pack status and NLLanguageRecognizer detection.'
  s.license        = { :type => 'AGPL-3.0-only' }
  s.author         = 'Mera Labs B.V.'
  s.homepage       = 'https://mera.news'
  s.platforms      = { :ios => '15.5' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # MLKitTranslate ships no arm64 iphonesimulator slice. MERA_LANGPACKS_MLKIT=0 at pod install
  # leaves it out so the module builds for the Apple Silicon simulator (mlkitLanguages() is then []).
  s.dependency 'MLKitTranslate', '~> 8.0' unless ENV['MERA_LANGPACKS_MLKIT'] == '0'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
