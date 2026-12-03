// Read-only questions about on-device language packs. Nothing here downloads a pack or
// presents Apple's sheet: status() only asks, detect() runs a local recogniser.

import ExpoModulesCore
import NaturalLanguage
#if canImport(Translation)
import Translation
#endif

// Below this the recogniser is guessing, and a wrong source language mistranslates a page.
private let detectionConfidenceFloor = 0.5

public class MeraLangPacksModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MeraLangPacks")

    AsyncFunction("status") { (source: String, target: String) -> String in
      #if canImport(Translation)
      if #available(iOS 18.0, *) {
        let availability = LanguageAvailability()
        let from = Locale.Language(identifier: source)
        let to = Locale.Language(identifier: target)
        switch await availability.status(from: from, to: to) {
        case .installed: return "installed"
        case .supported: return "downloadable"
        default: return "unsupported"
        }
      }
      #endif
      return "unsupported"
    }

    AsyncFunction("detect") { (sample: String) -> String? in
      let recognizer = NLLanguageRecognizer()
      recognizer.processString(sample)
      guard let best = recognizer.languageHypotheses(withMaximum: 1).first,
            best.value >= detectionConfidenceFloor,
            best.key != .undetermined else { return nil }
      return best.key.rawValue
    }
  }
}
