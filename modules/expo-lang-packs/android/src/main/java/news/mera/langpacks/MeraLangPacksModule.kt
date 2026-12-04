// On-device language models. status() and detect() only ask; the model calls download, delete
// and translate with ML Kit, and mlkitTranslate never downloads (it rejects when a model is missing).
package news.mera.langpacks

import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MeraLangPacksModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MeraLangPacks")

    // Declared only: RemoteModelManager.download returns a Task with no progress, so nothing is emitted.
    Events("onModelProgress")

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

    Function("mlkitLanguages") { TranslateLanguage.getAllLanguages() }

    AsyncFunction("downloadedModels") { promise: Promise ->
      RemoteModelManager.getInstance().getDownloadedModels(TranslateRemoteModel::class.java)
        .addOnSuccessListener { models -> promise.resolve(models.map { it.language }) }
        .addOnFailureListener { promise.reject("E_MODELS", it.message, it) }
    }

    AsyncFunction("downloadModel") { code: String, promise: Promise ->
      val model = TranslateRemoteModel.Builder(code).build()
      RemoteModelManager.getInstance().download(model, DownloadConditions.Builder().build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { promise.reject("E_DOWNLOAD", it.message, it) }
    }

    AsyncFunction("deleteModel") { code: String, promise: Promise ->
      RemoteModelManager.getInstance().deleteDownloadedModel(TranslateRemoteModel.Builder(code).build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { promise.reject("E_DELETE", it.message, it) }
    }

    AsyncFunction("mlkitTranslate") { texts: List<String>, source: String, target: String, promise: Promise ->
      val manager = RemoteModelManager.getInstance()
      manager.getDownloadedModels(TranslateRemoteModel::class.java)
        .addOnFailureListener { promise.reject("E_MODELS", it.message, it) }
        .addOnSuccessListener { models ->
          val have = models.map { it.language }.toSet()
          if (!have.contains(source) || !have.contains(target)) {
            promise.reject("E_MODEL_MISSING", "Language model not on the phone", null)
            return@addOnSuccessListener
          }
          val translator = Translation.getClient(
            TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build()
          )
          Tasks.whenAllSuccess<String>(texts.map { translator.translate(it) })
            .addOnSuccessListener { promise.resolve(it) }
            .addOnFailureListener { promise.reject("E_TRANSLATE", it.message, it) }
            .addOnCompleteListener { translator.close() }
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
