package com.cosmicai.automation

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.AlarmClock
import android.provider.MediaStore
import com.cosmicai.app.MainActivity
import com.cosmicai.ui.AutomationControlActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Top-level Android Phone Control & Automation orchestrator connecting all 14 specialized modules,
 * alarms/timers, Storage Access Framework files & notes, background service state, and global STOP ALL AUTOMATION.
 */
object PhoneControlManager {

    private const val NOTES_PREFS = "cosmic_automation_notes"
    private const val NOTES_KEY = "notes_json"

    private val engineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeTaskJob: Job? = null

    private val _isAutomating = MutableStateFlow(false)
    val isAutomating: StateFlow<Boolean> = _isAutomating.asStateFlow()

    private val _currentStepLabel = MutableStateFlow<String?>(null)
    val currentStepLabel: StateFlow<String?> = _currentStepLabel.asStateFlow()

    private val _statusFlow = MutableStateFlow<AutomationRuntimeStatus?>(null)
    val statusFlow: StateFlow<AutomationRuntimeStatus?> = _statusFlow.asStateFlow()

    fun refreshStatusSnapshot(context: Context): AutomationRuntimeStatus {
        AutomationHistoryManager.ensureLoaded(context)
        val snapshot = AutomationRuntimeStatus(
            isAutomating = _isAutomating.value,
            backgroundServiceRunning = BackgroundAssistantService.isRunning.value,
            overlayVisible = BackgroundAssistantService.overlayVisible.value,
            micActive = BackgroundAssistantService.micActive.value,
            currentStepLabel = _currentStepLabel.value,
            currentAppPackage = AccessibilityAutomationService.instance.get()?.currentForegroundPackage(),
            permissions = PermissionManager.snapshot(context),
            blockedApps = AutomationHistoryManager.getBlockedApps(context)
        )
        _statusFlow.value = snapshot
        return snapshot
    }

    suspend fun runMultiStepAutomation(
        context: Context,
        command: String,
        mode: String = "normal"
    ): ActionResult {
        if (command.isBlank()) {
            return ActionResult(ok = false, message = "Command cannot be empty.")
        }
        _isAutomating.value = true
        _currentStepLabel.value = "Understanding command..."
        refreshStatusSnapshot(context)

        return try {
            val result = TaskExecutionManager.executeCommand(context, command, mode) { stepLabel ->
                _currentStepLabel.value = stepLabel
                refreshStatusSnapshot(context)
            }
            val formatted = VoiceCommandProcessor.formatPersonalityReply(mode, result.message, result.ok)
            result.copy(message = formatted)
        } finally {
            _isAutomating.value = false
            _currentStepLabel.value = null
            refreshStatusSnapshot(context)
        }
    }

    fun launchAsyncCommand(
        context: Context,
        command: String,
        mode: String = "normal",
        onComplete: ((ActionResult) -> Unit)? = null
    ) {
        activeTaskJob?.cancel()
        activeTaskJob = engineScope.launch {
            val result = runMultiStepAutomation(context, command, mode)
            onComplete?.invoke(result)
        }
    }

    fun stopAllAutomation(context: Context): ActionResult {
        AccessibilityAutomationService.requestStopAll()
        AutomationHistoryManager.setEmergencyStopped(context, true)
        activeTaskJob?.cancel()
        activeTaskJob = null
        _isAutomating.value = false
        _currentStepLabel.value = null
        VoiceCommandProcessor.stopListening()
        BackgroundAssistantService.stopAll(context)
        AutomationHistoryManager.record(
            context = context,
            userCommand = "STOP ALL AUTOMATION",
            actionPerformed = "Halted all running automation, voice capture, overlay, and background tasks",
            applicationUsed = "COSMIC Safety Guard",
            status = "CANCELLED"
        )
        refreshStatusSnapshot(context)
        return ActionResult(
            ok = true,
            message = "All COSMIC automation, voice listening, screen recording, and background overlays have been stopped immediately."
        )
    }

    fun setAlarmOrTimer(
        context: Context,
        kind: String,
        hour: Int = -1,
        minute: Int = -1,
        seconds: Int = -1,
        label: String = "COSMIC AI"
    ): ActionResult {
        val cleanKind = kind.trim().lowercase()
        val cleanLabel = label.trim().ifBlank { "COSMIC AI" }
        return try {
            when (cleanKind) {
                "alarm" -> {
                    if (hour !in 0..23 || minute !in 0..59) {
                        val openIntent = Intent(AlarmClock.ACTION_SHOW_ALARMS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        context.startActivity(openIntent)
                        return ActionResult(ok = true, message = "Opened Clock alarms screen.")
                    }
                    val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                        putExtra(AlarmClock.EXTRA_HOUR, hour)
                        putExtra(AlarmClock.EXTRA_MINUTES, minute)
                        putExtra(AlarmClock.EXTRA_MESSAGE, cleanLabel)
                        putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    ActionResult(
                        ok = true,
                        message = String.format("Opened Clock to set alarm for %02d:%02d (%s).", hour, minute, cleanLabel)
                    )
                }
                "timer" -> {
                    val secs = if (seconds > 0) seconds else 60
                    val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                        putExtra(AlarmClock.EXTRA_LENGTH, secs)
                        putExtra(AlarmClock.EXTRA_MESSAGE, cleanLabel)
                        putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    ActionResult(ok = true, message = "Opened Clock timer for $secs seconds ($cleanLabel).")
                }
                else -> {
                    val intent = Intent(AlarmClock.ACTION_SHOW_ALARMS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    ActionResult(ok = true, message = "Opened Clock application.")
                }
            }
        } catch (e: Exception) {
            AppLaunchManager.openApp(context, "clock").let { fallback ->
                if (fallback.ok) fallback else ActionResult(ok = false, message = "Unable to access Clock: ${e.message}")
            }
        }
    }

    fun manageFilesAndNotes(
        context: Context,
        operation: String,
        query: String = "",
        noteTitle: String = "",
        content: String = ""
    ): ActionResult {
        val op = operation.trim().lowercase()
        return when (op) {
            "open_gallery" -> AppLaunchManager.openApp(context, "gallery")
            "search_gallery" -> searchGalleryMedia(context, query)
            "open_files", "pick_document", "open_pdf" -> openDocumentPicker(context, if (op == "open_pdf") "application/pdf" else "*/*")
            "share_text" -> shareViaSharesheet(context, content.ifBlank { query }, noteTitle.ifBlank { "Shared from COSMIC AI" })
            "create_note" -> createNote(context, noteTitle, content.ifBlank { query })
            "list_notes" -> listNotes(context)
            "delete_note" -> deleteNote(context, query.ifBlank { noteTitle })
            else -> ActionResult(ok = false, message = "Unsupported file/note operation '$operation'.")
        }
    }

    private fun searchGalleryMedia(context: Context, query: String): ActionResult {
        if (!PermissionManager.isMediaPermissionGranted(context)) {
            if (context is MainActivity) {
                context.requestMediaPermissionOnDemand()
            }
            return ActionResult(
                ok = false,
                message = "Media access permission is needed to search gallery photos/videos. Opening permission prompt or use Gallery directly.",
                status = "permission_required"
            )
        }

        val matches = mutableListOf<JSONObject>()
        val cleanQuery = query.trim().lowercase()
        val projection = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.DATE_ADDED
        )
        val uris = listOf(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI to "image",
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI to "video"
        )
        for ((collectionUri, kind) in uris) {
            try {
                context.contentResolver.query(
                    collectionUri,
                    projection,
                    null,
                    null,
                    "${MediaStore.MediaColumns.DATE_ADDED} DESC"
                )?.use { cursor ->
                    val nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
                    val idIdx = cursor.getColumnIndex(MediaStore.MediaColumns._ID)
                    while (cursor.moveToNext() && matches.size < 15) {
                        val name = cursor.getString(nameIdx).orEmpty()
                        if (cleanQuery.isEmpty() || name.lowercase().contains(cleanQuery)) {
                            val id = cursor.getLong(idIdx)
                            val itemUri = Uri.withAppendedPath(collectionUri, id.toString())
                            matches.add(
                                JSONObject()
                                    .put("name", name)
                                    .put("type", kind)
                                    .put("uri", itemUri.toString())
                            )
                        }
                    }
                }
            } catch (_: Exception) {
                // continue
            }
        }
        return if (matches.isEmpty()) {
            ActionResult(ok = true, message = "No matching gallery photos or videos found for '${query.ifBlank { "recent media" }}'.")
        } else {
            val arr = JSONArray()
            matches.forEach { arr.put(it) }
            val names = matches.take(6).joinToString(", ") { it.optString("name") }
            ActionResult(
                ok = true,
                message = "Found ${matches.size} gallery item(s): $names",
                data = JSONObject().put("items", arr)
            )
        }
    }

    private fun openDocumentPicker(context: Context, mimeType: String): ActionResult {
        return try {
            when (context) {
                is MainActivity -> {
                    context.launchSafDocumentPicker(mimeType)
                    ActionResult(ok = true, message = "Opened Android Storage Access Framework file picker ($mimeType).")
                }
                is AutomationControlActivity -> {
                    context.launchSafDocumentPicker(mimeType)
                    ActionResult(ok = true, message = "Opened Android Storage Access Framework file picker ($mimeType).")
                }
                else -> {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = mimeType
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    context.startActivity(intent)
                    ActionResult(ok = true, message = "Opened Android file picker.")
                }
            }
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to open file picker: ${e.message}")
        }
    }

    private fun shareViaSharesheet(context: Context, text: String, subject: String): ActionResult {
        if (text.isBlank()) {
            return ActionResult(ok = false, message = "Provide text to share via Android Sharesheet.")
        }
        return try {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, subject)
                putExtra(Intent.EXTRA_TEXT, text)
            }
            val chooser = Intent.createChooser(sendIntent, "Share via COSMIC AI").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            ActionResult(ok = true, message = "Opened Android Sharesheet.")
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to open Sharesheet: ${e.message}")
        }
    }

    fun getNotes(context: Context): List<CosmicNote> {
        val prefs = context.applicationContext.getSharedPreferences(NOTES_PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(NOTES_KEY, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(CosmicNote.fromJson(it)) }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun createNote(context: Context, title: String, content: String): ActionResult {
        val cleanContent = content.trim()
        if (cleanContent.isEmpty()) {
            return ActionResult(ok = false, message = "Note content cannot be empty.")
        }
        val cleanTitle = title.trim().ifBlank { "COSMIC Note" }
        val note = CosmicNote(
            id = "note_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(5)}",
            title = cleanTitle.take(80),
            content = cleanContent.take(2000),
            createdAt = System.currentTimeMillis()
        )
        val updated = listOf(note) + getNotes(context)
        saveNotes(context, updated.take(60))
        return ActionResult(
            ok = true,
            message = "Saved note '${note.title}'.",
            data = note.toJson()
        )
    }

    private fun listNotes(context: Context): ActionResult {
        val notes = getNotes(context)
        val arr = JSONArray()
        notes.forEach { arr.put(it.toJson()) }
        return ActionResult(
            ok = true,
            message = if (notes.isEmpty()) {
                "You have no saved COSMIC notes yet."
            } else {
                "You have ${notes.size} note(s): ${notes.take(5).joinToString("; ") { "${it.title}: ${it.content.take(40)}" }}"
            },
            data = JSONObject().put("notes", arr)
        )
    }

    fun deleteNote(context: Context, idOrTitle: String): ActionResult {
        val clean = idOrTitle.trim()
        val notes = getNotes(context)
        val filtered = notes.filterNot { it.id == clean || it.title.equals(clean, ignoreCase = true) }
        return if (filtered.size == notes.size) {
            ActionResult(ok = false, message = "No note found matching '$clean'.")
        } else {
            saveNotes(context, filtered)
            ActionResult(ok = true, message = "Deleted note '$clean'.")
        }
    }

    private fun saveNotes(context: Context, notes: List<CosmicNote>) {
        val prefs = context.applicationContext.getSharedPreferences(NOTES_PREFS, Context.MODE_PRIVATE)
        val arr = JSONArray()
        notes.forEach { arr.put(it.toJson()) }
        prefs.edit().putString(NOTES_KEY, arr.toString()).apply()
    }
}
