// On-device language models. status() and detect() only ask. The ML Kit calls download, delete and
// translate; mlkitTranslate never downloads. Without the MLKitTranslate pod (Apple Silicon
// simulator) they report no languages and reject.

import ExpoModulesCore
import NaturalLanguage
#if canImport(Translation)
import Translation
#endif
#if canImport(MLKitTranslate)
import MLKitCommon
import MLKitTranslate
#endif

private struct ModelError: Error, CustomStringConvertible {
  let description: String
}

#if canImport(MLKitTranslate)
private func downloadedCodes() -> Set<String> {
  Set(ModelManager.modelManager().downloadedTranslateModels.map { $0.language.rawValue })
}

private func remoteModel(_ code: String) -> TranslateRemoteModel {
  TranslateRemoteModel.translateRemoteModel(language: TranslateLanguage(rawValue: code))
}

// ML Kit reports download results only through notifications, so wait for the one naming this model.
private func download(_ code: String, onProgress: @escaping (Double) -> Void) async throws {
  let model = remoteModel(code)
  let center = NotificationCenter.default
  var tokens: [NSObjectProtocol] = []
  var observation: NSKeyValueObservation?
  defer { tokens.forEach { center.removeObserver($0) }; observation?.invalidate() }
  try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
    let lock = NSLock()
    var done = false
    func finish(_ error: Error?) {
      lock.lock(); defer { lock.unlock() }
      if done { return }
      done = true
      if let error = error { cont.resume(throwing: error) } else { cont.resume() }
    }
    func matches(_ note: Notification) -> Bool {
      (note.userInfo?[ModelDownloadUserInfoKey.remoteModel.rawValue] as? TranslateRemoteModel)?.language.rawValue == code
    }
    tokens.append(center.addObserver(forName: .mlkitModelDownloadDidSucceed, object: nil, queue: nil) { note in
      if matches(note) { finish(nil) }
    })
    tokens.append(center.addObserver(forName: .mlkitModelDownloadDidFail, object: nil, queue: nil) { note in
      if matches(note) {
        finish(note.userInfo?[ModelDownloadUserInfoKey.error.rawValue] as? Error ?? ModelError(description: "download failed"))
      }
    })
    let progress = ModelManager.modelManager().download(
      model,
      conditions: ModelDownloadConditions(allowsCellularAccess: true, allowsBackgroundDownloading: true)
    )
    // KVO fires on whatever thread ML Kit uses. A progress that never moves emits nothing, so the bar stays unknown.
    var lastFraction = 0.0
    var lastAt = Date.distantPast
    observation = progress.observe(\.fractionCompleted, options: [.new]) { p, _ in
      lock.lock(); defer { lock.unlock() }
      let f = min(max(p.fractionCompleted, 0), 1)
      let now = Date()
      guard f - lastFraction >= 0.01, now.timeIntervalSince(lastAt) >= 0.25 else { return }
      lastFraction = f
      lastAt = now
      onProgress(f)
    }
    // A request merged into a download an earlier process started may never post a notification of its own.
    if downloadedCodes().contains(code) { finish(nil) }
  }
}

private func translateOne(_ translator: Translator, _ text: String) async throws -> String {
  try await withCheckedThrowingContinuation { cont in
    translator.translate(text) { result, error in
      if let result = result { cont.resume(returning: result) }
      else { cont.resume(throwing: error ?? ModelError(description: "translate failed")) }
    }
  }
}
#endif

// Below this the recogniser is guessing, and a wrong source language mistranslates a page.
private let detectionConfidenceFloor = 0.5

public class MeraLangPacksModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MeraLangPacks")

    Events("onModelProgress")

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

    Function("mlkitLanguages") { () -> [String] in
      #if canImport(MLKitTranslate)
      return TranslateLanguage.allLanguages().map { $0.rawValue }.sorted()
      #else
      return []
      #endif
    }

    AsyncFunction("downloadedModels") { () -> [String] in
      #if canImport(MLKitTranslate)
      return Array(downloadedCodes())
      #else
      return []
      #endif
    }

    AsyncFunction("downloadModel") { (code: String) in
      #if canImport(MLKitTranslate)
      try await download(code) { [weak self] fraction in
        self?.sendEvent("onModelProgress", ["code": code, "fraction": fraction])
      }
      #else
      throw ModelError(description: "ML Kit is not in this build")
      #endif
    }

    AsyncFunction("deleteModel") { (code: String) in
      #if canImport(MLKitTranslate)
      try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
        ModelManager.modelManager().deleteDownloadedModel(remoteModel(code)) { error in
          if let error = error { cont.resume(throwing: error) } else { cont.resume() }
        }
      }
      #else
      throw ModelError(description: "ML Kit is not in this build")
      #endif
    }

    AsyncFunction("mlkitTranslate") { (texts: [String], source: String, target: String) -> [String] in
      #if canImport(MLKitTranslate)
      let have = downloadedCodes()
      guard have.contains(source), have.contains(target) else {
        throw ModelError(description: "Language model not on the phone")
      }
      let translator = Translator.translator(options: TranslatorOptions(
        sourceLanguage: TranslateLanguage(rawValue: source),
        targetLanguage: TranslateLanguage(rawValue: target)))
      var out: [String] = []
      for text in texts { out.append(try await translateOne(translator, text)) }
      return out
      #else
      throw ModelError(description: "ML Kit is not in this build")
      #endif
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
