// Read-only questions about on-device language packs. status() never downloads a model
// (isModelDownloaded only asks); detect() runs ML Kit language id locally.
package news.mera.langpacks

import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MeraLangPacksModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MeraLangPacks")

    AsyncFunction("status") { source: String, target: String, promise: Promise ->
      val from = TranslateLanguage.fromLanguageTag(source)
      val to = TranslateLanguage.fromLanguageTag(target)
      if (from == null || to == null) {
        promise.resolve("unsupported")
        return@AsyncFunction
      }
      val manager = RemoteModelManager.getInstance()
      manager.isModelDownloaded(TranslateRemoteModel.Builder(from).build())
        .addOnFailureListener { promise.resolve("unsupported") }
        .addOnSuccessListener { fromReady ->
          manager.isModelDownloaded(TranslateRemoteModel.Builder(to).build())
            .addOnFailureListener { promise.resolve("unsupported") }
            .addOnSuccessListener { toReady ->
              promise.resolve(if (fromReady && toReady) "installed" else "downloadable")
            }
        }
    }

    AsyncFunction("detect") { sample: String, promise: Promise ->
      val client = LanguageIdentification.getClient()
      client.identifyLanguage(sample)
        .addOnSuccessListener { tag -> promise.resolve(if (tag == "und") null else tag) }
        .addOnFailureListener { promise.resolve(null) }
        .addOnCompleteListener { client.close() }
    }
  }
}
