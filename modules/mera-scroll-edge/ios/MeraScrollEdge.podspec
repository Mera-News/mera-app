Pod::Spec.new do |s|
  s.name           = 'MeraScrollEdge'
  s.version        = '1.0.0'
  s.summary        = 'Turns off the top scroll edge effect of one scroll view'
  s.description    = 'Local Expo module: hides UIScrollView.topEdgeEffect on iOS 26 and later.'
  s.license        = { :type => 'AGPL-3.0-only' }
  s.author         = 'Mera Labs B.V.'
  s.homepage       = 'https://mera.news'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "*.swift"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
