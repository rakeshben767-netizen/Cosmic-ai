package com.cosmicai.ui

import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import com.cosmicai.automation.BackgroundAssistantService
import com.cosmicai.automation.PhoneControlManager

/**
 * Native Jetpack Compose Material 3 Automation Control Center Activity.
 * Handles Storage Access Framework file/PDF picking, MediaProjection screen recording consent,
 * and runtime permission prompts cleanly on Android.
 */
class AutomationControlActivity : ComponentActivity() {

    companion object {
        const val EXTRA_TRIGGER_SCREEN_RECORD = "cosmic_trigger_screen_record"
    }

    private val runtimePermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Toast.makeText(
                this,
                if (granted) "Permission granted." else "Permission declined — COSMIC will respect this choice.",
                Toast.LENGTH_SHORT
            ).show()
            PhoneControlManager.refreshStatusSnapshot(this)
        }

    private val safOpenDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) {
                try {
                    contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: Exception) {
                    // Persistable permission is optional depending on provider
                }
                try {
                    val mime = contentResolver.getType(uri) ?: "*/*"
                    val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, mime)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(viewIntent, "Open file via COSMIC AI"))
                } catch (e: Exception) {
                    Toast.makeText(this, "Selected file, but no viewer app available: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }

    private val screenRecordConsentLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val data = result.data
            if (result.resultCode == RESULT_OK && data != null) {
                BackgroundAssistantService.startScreenRecordingWithConsent(this, result.resultCode, data)
                Toast.makeText(this, "Screen recording started. Tap STOP anytime.", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(this, "Screen recording consent cancelled.", Toast.LENGTH_SHORT).show()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            AutomationTheme {
                CosmicAutomationScreen(
                    onBack = { finish() },
                    onRequestPermission = { perm -> runtimePermissionLauncher.launch(perm) },
                    onRequestScreenRecordConsent = { requestScreenRecordingConsent() },
                    onLaunchDocumentPicker = { mime -> launchSafDocumentPicker(mime) }
                )
            }
        }

        if (intent?.getBooleanExtra(EXTRA_TRIGGER_SCREEN_RECORD, false) == true) {
            requestScreenRecordingConsent()
        }
    }

    fun requestScreenRecordingConsent() {
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager ?: return
        screenRecordConsentLauncher.launch(mpm.createScreenCaptureIntent())
    }

    fun launchSafDocumentPicker(mimeType: String) {
        safOpenDocumentLauncher.launch(arrayOf(mimeType))
    }
}
