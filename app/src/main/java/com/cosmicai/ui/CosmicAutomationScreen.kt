package com.cosmicai.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.FlashlightOn
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cosmicai.automation.AppLaunchManager
import com.cosmicai.automation.AutomationHistoryEntry
import com.cosmicai.automation.AutomationHistoryManager
import com.cosmicai.automation.BackgroundAssistantService
import com.cosmicai.automation.CosmicNote
import com.cosmicai.automation.DeviceSettingsManager
import com.cosmicai.automation.MusicControlManager
import com.cosmicai.automation.PermissionManager
import com.cosmicai.automation.PhoneControlManager
import com.cosmicai.automation.ScreenUnderstandingManager
import com.cosmicai.automation.VoiceCommandProcessor
import com.cosmicai.livedata.LiveAlertRuleConfig
import com.cosmicai.livedata.LiveEngineResult
import com.cosmicai.livedata.LiveSearchManager
import com.cosmicai.livedata.NotificationAlertManager
import com.cosmicai.livedata.SourceVerificationManager
import com.cosmicai.livedata.YouTubeSearchManager
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CosmicAutomationScreen(
    onBack: () -> Unit,
    onRequestPermission: (String) -> Unit,
    onRequestScreenRecordConsent: () -> Unit,
    onLaunchDocumentPicker: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        AutomationHistoryManager.ensureLoaded(context)
        PhoneControlManager.refreshStatusSnapshot(context)
    }

    val history by AutomationHistoryManager.historyFlow.collectAsState()
    val blockedApps by AutomationHistoryManager.blockedAppsFlow.collectAsState()
    val isAutomating by PhoneControlManager.isAutomating.collectAsState()
    val stepLabel by PhoneControlManager.currentStepLabel.collectAsState()
    val bgRunning by BackgroundAssistantService.isRunning.collectAsState()
    val overlayVisible by BackgroundAssistantService.overlayVisible.collectAsState()
    val micActive by BackgroundAssistantService.micActive.collectAsState()
    val isRecording by BackgroundAssistantService.isRecordingScreen.collectAsState()

    var selectedTab by remember { mutableIntStateOf(0) }
    var activeMode by remember { mutableStateOf("normal") }
    var commandInput by remember { mutableStateOf("") }
    var statusBanner by remember { mutableStateOf("Ready for Hindi, English & Hinglish commands.") }
    var permTick by remember { mutableIntStateOf(0) }
    val permSnapshot = remember(permTick, bgRunning, overlayVisible) { PermissionManager.snapshot(context) }

    var newBlockedPkg by remember { mutableStateOf("") }
    var noteTitle by remember { mutableStateOf("") }
    var noteBody by remember { mutableStateOf("") }
    var notesList by remember { mutableStateOf(PhoneControlManager.getNotes(context)) }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(CosmicPalette.VoidObsidian)
            .systemBarsPadding(),
        containerColor = CosmicPalette.VoidObsidian
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = 14.dp, vertical = 8.dp)
        ) {
            // Top Header + Mode Switch + Emergency STOP
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = CosmicPalette.TextPrimary
                        )
                    }
                    Column {
                        Text(
                            text = "COSMIC Control Center",
                            style = MaterialTheme.typography.titleMedium,
                            color = CosmicPalette.TextPrimary
                        )
                        Text(
                            text = if (bgRunning) "Background Service Active" else "Native Phone Automation",
                            style = MaterialTheme.typography.labelMedium,
                            color = if (bgRunning) CosmicPalette.EmeraldOk else CosmicPalette.TextMuted
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(
                        selected = activeMode == "normal",
                        onClick = { activeMode = "normal" },
                        label = { Text("Normal") },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = CosmicPalette.CyanAccent.copy(alpha = 0.22f),
                            selectedLabelColor = CosmicPalette.CyanAccent
                        )
                    )
                    FilterChip(
                        selected = activeMode == "badmash",
                        onClick = { activeMode = "badmash" },
                        label = { Text("Badmash") },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = CosmicPalette.AmberBadmash.copy(alpha = 0.22f),
                            selectedLabelColor = CosmicPalette.AmberBadmash
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            // Prominent Global STOP ALL AUTOMATION bar
            Button(
                onClick = {
                    val res = PhoneControlManager.stopAllAutomation(context)
                    statusBanner = res.message
                    permTick++
                },
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = CosmicPalette.DangerRed,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(12.dp)
            ) {
                Icon(Icons.Default.Stop, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = if (isAutomating || bgRunning || isRecording) {
                        "STOP ALL AUTOMATION NOW"
                    } else {
                        "STOP ALL AUTOMATION & BACKGROUND"
                    },
                    fontWeight = FontWeight.Bold
                )
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Natural-language command bar (Voice + Text)
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                OutlinedTextField(
                    value = commandInput,
                    onValueChange = { commandInput = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("e.g. YouTube kholo aur Arijit Singh chalao", maxLines = 1) },
                    singleLine = true
                )
                IconButton(
                    onClick = {
                        VoiceCommandProcessor.startSingleVoiceUtterance(
                            context = context,
                            onStateChange = { listening ->
                                statusBanner = if (listening) "Listening for voice command..." else statusBanner
                            },
                            onTranscript = { spoken ->
                                commandInput = spoken
                                scope.launch {
                                    val res = PhoneControlManager.runMultiStepAutomation(context, spoken, activeMode)
                                    statusBanner = res.message
                                }
                            },
                            onError = { err -> statusBanner = err }
                        )
                    }
                ) {
                    Icon(
                        imageVector = Icons.Default.Mic,
                        contentDescription = "Speak command",
                        tint = if (micActive) CosmicPalette.AmberBadmash else CosmicPalette.CyanAccent
                    )
                }
                Button(
                    onClick = {
                        val cmd = commandInput.trim()
                        if (cmd.isNotEmpty()) {
                            scope.launch {
                                val res = PhoneControlManager.runMultiStepAutomation(context, cmd, activeMode)
                                statusBanner = res.message
                            }
                        }
                    },
                    enabled = commandInput.isNotBlank() && !isAutomating
                ) {
                    Icon(Icons.Default.Send, contentDescription = "Execute", modifier = Modifier.size(18.dp))
                }
            }

            if (isAutomating) {
                Spacer(modifier = Modifier.height(6.dp))
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = CosmicPalette.CyanAccent)
                stepLabel?.let {
                    Text(it, color = CosmicPalette.CyanAccent, style = MaterialTheme.typography.labelMedium)
                }
            }

            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardElevated),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Text(
                    text = statusBanner,
                    modifier = Modifier.padding(10.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    color = CosmicPalette.TextPrimary
                )
            }

            val tabs = listOf("Controls", "Live", "Access", "History (${history.size})", "Safety")
            TabRow(
                selectedTabIndex = selectedTab,
                containerColor = CosmicPalette.CardNavy,
                contentColor = CosmicPalette.CyanAccent
            ) {
                tabs.forEachIndexed { idx, label ->
                    Tab(
                        selected = selectedTab == idx,
                        onClick = {
                            selectedTab = idx
                            permTick++
                        },
                        text = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 11.sp) }
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            when (selectedTab) {
                0 -> ControlsTab(
                    context = context,
                    mode = activeMode,
                    bgRunning = bgRunning,
                    overlayVisible = overlayVisible,
                    isRecording = isRecording,
                    onResult = { statusBanner = it; permTick++ },
                    onRequestScreenRecordConsent = onRequestScreenRecordConsent,
                    onPickDocument = onLaunchDocumentPicker
                )
                1 -> LiveDataAndAlertsTab(
                    context = context,
                    onStatus = { statusBanner = it }
                )
                2 -> PermissionsTab(
                    context = context,
                    snapshot = permSnapshot,
                    onRefresh = { permTick++ },
                    onRequestRuntimePerm = onRequestPermission,
                    onRequestScreenRecordConsent = onRequestScreenRecordConsent
                )
                3 -> HistoryTab(
                    history = history,
                    onClear = {
                        statusBanner = AutomationHistoryManager.clearHistory(context).message
                    }
                )
                4 -> SafetyAndNotesTab(
                    context = context,
                    blockedApps = blockedApps,
                    newBlockedPkg = newBlockedPkg,
                    onBlockedPkgChange = { newBlockedPkg = it },
                    onAddBlocked = {
                        val res = AutomationHistoryManager.addBlockedApp(context, newBlockedPkg)
                        statusBanner = res.message
                        if (res.ok) newBlockedPkg = ""
                    },
                    onRemoveBlocked = { pkg ->
                        statusBanner = AutomationHistoryManager.removeUserBlockedApp(context, pkg).message
                    },
                    notes = notesList,
                    noteTitle = noteTitle,
                    noteBody = noteBody,
                    onTitleChange = { noteTitle = it },
                    onBodyChange = { noteBody = it },
                    onSaveNote = {
                        val res = PhoneControlManager.createNote(context, noteTitle, noteBody)
                        statusBanner = res.message
                        if (res.ok) {
                            noteTitle = ""
                            noteBody = ""
                            notesList = PhoneControlManager.getNotes(context)
                        }
                    },
                    onDeleteNote = { id ->
                        statusBanner = PhoneControlManager.deleteNote(context, id).message
                        notesList = PhoneControlManager.getNotes(context)
                    },
                    onPickDocument = onLaunchDocumentPicker
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ControlsTab(
    context: Context,
    mode: String,
    bgRunning: Boolean,
    overlayVisible: Boolean,
    isRecording: Boolean,
    onResult: (String) -> Unit,
    onRequestScreenRecordConsent: () -> Unit,
    onPickDocument: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var flashlightOn by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Background Assistant & Overlay", style = MaterialTheme.typography.titleMedium)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Persistent Background Assistant", color = CosmicPalette.TextPrimary)
                            Text(
                                "Notification bar stays visible with an immediate STOP button.",
                                style = MaterialTheme.typography.labelMedium,
                                color = CosmicPalette.TextMuted
                            )
                        }
                        Switch(
                            checked = bgRunning,
                            onCheckedChange = { checked ->
                                if (checked) {
                                    BackgroundAssistantService.start(context, mode = mode, showOverlay = true)
                                    onResult("Background Assistant started with notification STOP control.")
                                } else {
                                    BackgroundAssistantService.stopAll(context)
                                    onResult("Background Assistant stopped.")
                                }
                            }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (PermissionManager.isOverlayPermissionGranted(context)) {
                                "Floating Over-App Pill (${if (overlayVisible) "Visible" else "Hidden"})"
                            } else {
                                "Overlay Permission Required for Floating Pill"
                            },
                            style = MaterialTheme.typography.labelMedium,
                            color = CosmicPalette.TextMuted
                        )
                        OutlinedButton(
                            onClick = {
                                if (!PermissionManager.isOverlayPermissionGranted(context)) {
                                    PermissionManager.openOverlaySettings(context)
                                } else {
                                    BackgroundAssistantService.start(context, mode = mode, showOverlay = true)
                                }
                            }
                        ) {
                            Text(if (PermissionManager.isOverlayPermissionGranted(context)) "Show Pill" else "Grant")
                        }
                    }
                }
            }
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Quick System & Hardware Controls", style = MaterialTheme.typography.titleMedium)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(onClick = {
                            flashlightOn = !flashlightOn
                            val res = DeviceSettingsManager.handleSetting(context, "flashlight", if (flashlightOn) "on" else "off")
                            onResult(res.message)
                        }) {
                            Icon(Icons.Default.FlashlightOn, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(if (flashlightOn) "Torch OFF" else "Torch ON")
                        }
                        OutlinedButton(onClick = {
                            onResult(DeviceSettingsManager.handleSetting(context, "battery", "get").message)
                        }) {
                            Icon(Icons.Default.BatteryChargingFull, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Battery")
                        }
                        OutlinedButton(onClick = {
                            onResult(DeviceSettingsManager.handleSetting(context, "device_info", "get").message)
                        }) {
                            Text("Device Info")
                        }
                        OutlinedButton(onClick = {
                            onResult(DeviceSettingsManager.handleSetting(context, "wifi", "open").message)
                        }) {
                            Text("Wi-Fi Panel")
                        }
                        OutlinedButton(onClick = {
                            onResult(DeviceSettingsManager.handleSetting(context, "bluetooth", "open").message)
                        }) {
                            Text("Bluetooth")
                        }
                        OutlinedButton(onClick = {
                            onResult(DeviceSettingsManager.handleSetting(context, "display_settings", "open").message)
                        }) {
                            Text("Display / Dark Mode")
                        }
                        OutlinedButton(onClick = {
                            if (isRecording) {
                                BackgroundAssistantService.stopScreenRecording(context)
                                onResult("Screen recording stopped.")
                            } else {
                                onRequestScreenRecordConsent()
                            }
                        }) {
                            Icon(Icons.Default.Videocam, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(if (isRecording) "Stop Record" else "Screen Record")
                        }
                        OutlinedButton(onClick = {
                            scope.launch {
                                val res = ScreenUnderstandingManager.inspectScreen(context, "Explain screen content", false, mode)
                                onResult(res.message)
                            }
                        }) {
                            Text("Inspect Screen")
                        }
                    }
                }
            }
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Music, Apps & Quick Actions", style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { onResult(MusicControlManager.controlPlayback(context, "previous").message) }) {
                            Icon(Icons.Default.SkipPrevious, contentDescription = "Previous")
                        }
                        Button(onClick = { onResult(MusicControlManager.controlPlayback(context, "resume").message) }) {
                            Icon(Icons.Default.PlayArrow, contentDescription = "Play/Pause")
                            Icon(Icons.Default.Pause, contentDescription = null)
                        }
                        OutlinedButton(onClick = { onResult(MusicControlManager.controlPlayback(context, "next").message) }) {
                            Icon(Icons.Default.SkipNext, contentDescription = "Next")
                        }
                        OutlinedButton(onClick = {
                            onResult(DeviceSettingsManager.handleSetting(context, "media_volume", "set", 50).message)
                        }) {
                            Text("Vol 50%")
                        }
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(onClick = { onResult(AppLaunchManager.openApp(context, "WhatsApp").message) }) {
                            Text("WhatsApp")
                        }
                        OutlinedButton(onClick = { onResult(AppLaunchManager.openApp(context, "Spotify").message) }) {
                            Icon(Icons.Default.MusicNote, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Spotify")
                        }
                        OutlinedButton(onClick = { onResult(AppLaunchManager.openApp(context, "YouTube").message) }) {
                            Text("YouTube")
                        }
                        OutlinedButton(onClick = { onResult(AppLaunchManager.openApp(context, "Clock").message) }) {
                            Text("Clock / Alarm")
                        }
                        OutlinedButton(onClick = { onPickDocument("*/*") }) {
                            Icon(Icons.Default.Description, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Pick File / PDF")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PermissionsTab(
    context: Context,
    snapshot: com.cosmicai.automation.PermissionSnapshot,
    onRefresh: () -> Unit,
    onRequestRuntimePerm: (String) -> Unit,
    onRequestScreenRecordConsent: () -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Permission Controls & Disclosures", style = MaterialTheme.typography.titleMedium)
                TextButton(onClick = onRefresh) { Text("Refresh") }
            }
        }

        item {
            PermissionRowCard(
                title = "COSMIC Accessibility Service",
                disclosure = "Used ONLY after your explicit consent to read visible non-password screen text, tap buttons, scroll, and automate apps you command. Never inspects password fields or blocked banking apps.",
                granted = snapshot.accessibilityEnabled,
                actionLabel = if (snapshot.accessibilityEnabled) "Settings" else "Enable",
                onAction = { PermissionManager.openAccessibilitySettings(context) }
            )
        }
        item {
            PermissionRowCard(
                title = "Microphone (Voice Commands)",
                disclosure = "Activated only when you press Speak or Gemini Live. Never records secretly in the background.",
                granted = snapshot.microphoneGranted,
                actionLabel = if (snapshot.microphoneGranted) "Granted" else "Allow",
                onAction = { onRequestRuntimePerm(Manifest.permission.RECORD_AUDIO) }
            )
        }
        item {
            PermissionRowCard(
                title = "Contacts Lookup",
                disclosure = "Searches contacts on-device only when calling or messaging a contact on WhatsApp.",
                granted = snapshot.contactsGranted,
                actionLabel = if (snapshot.contactsGranted) "Granted" else "Allow",
                onAction = { onRequestRuntimePerm(Manifest.permission.READ_CONTACTS) }
            )
        }
        item {
            PermissionRowCard(
                title = "Phone Call Permission",
                disclosure = "Places confirmed voice calls when requested. Dialer remains available even without it.",
                granted = snapshot.callPhoneGranted,
                actionLabel = if (snapshot.callPhoneGranted) "Granted" else "Allow",
                onAction = { onRequestRuntimePerm(Manifest.permission.CALL_PHONE) }
            )
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            item {
                PermissionRowCard(
                    title = "Notifications (Foreground STOP Bar)",
                    disclosure = "Required on Android 13+ to show the persistent assistant notification with STOP button.",
                    granted = snapshot.notificationsGranted,
                    actionLabel = if (snapshot.notificationsGranted) "Granted" else "Allow",
                    onAction = { onRequestRuntimePerm(Manifest.permission.POST_NOTIFICATIONS) }
                )
            }
        }
        item {
            PermissionRowCard(
                title = "Display Over Other Apps (Overlay)",
                disclosure = "Shows the floating COSMIC Speak / Hub / STOP pill above other apps.",
                granted = snapshot.overlayGranted,
                actionLabel = if (snapshot.overlayGranted) "Manage" else "Grant",
                onAction = { PermissionManager.openOverlaySettings(context) }
            )
        }
        item {
            PermissionRowCard(
                title = "Modify System Settings (Brightness / Timeout)",
                disclosure = "Allows direct screen brightness and timeout changes.",
                granted = snapshot.writeSettingsGranted,
                actionLabel = if (snapshot.writeSettingsGranted) "Manage" else "Grant",
                onAction = { PermissionManager.openWriteSettings(context) }
            )
        }
        item {
            PermissionRowCard(
                title = "Battery Optimization Exemption",
                disclosure = "Helps background multi-step automations finish safely without aggressive OS sleep.",
                granted = snapshot.batteryOptimizationIgnored,
                actionLabel = if (snapshot.batteryOptimizationIgnored) "Exempt" else "Configure",
                onAction = { PermissionManager.openBatteryOptimizationSettings(context) }
            )
        }
        item {
            PermissionRowCard(
                title = "Screen Capture / Recording Consent",
                disclosure = "Android prompts per-session consent before capturing screen recording video.",
                granted = snapshot.screenCaptureConsentActive,
                actionLabel = "Request Consent",
                onAction = onRequestScreenRecordConsent
            )
        }
    }
}

@Composable
private fun PermissionRowCard(
    title: String,
    disclosure: String,
    granted: Boolean,
    actionLabel: String,
    onAction: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
        border = BorderStroke(1.dp, if (granted) CosmicPalette.EmeraldOk.copy(alpha = 0.4f) else CosmicPalette.BorderSubtle)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
                Text(title, fontWeight = FontWeight.SemiBold, color = CosmicPalette.TextPrimary)
                Spacer(modifier = Modifier.height(2.dp))
                Text(disclosure, style = MaterialTheme.typography.labelMedium, color = CosmicPalette.TextMuted)
            }
            OutlinedButton(onClick = onAction) {
                Text(actionLabel, color = if (granted) CosmicPalette.EmeraldOk else CosmicPalette.CyanAccent)
            }
        }
    }
}

@Composable
private fun HistoryTab(
    history: List<AutomationHistoryEntry>,
    onClear: () -> Unit
) {
    val formatter = remember { SimpleDateFormat("dd MMM, hh:mm:ss a", Locale.getDefault()) }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.History, contentDescription = null, tint = CosmicPalette.CyanAccent)
                Spacer(modifier = Modifier.width(6.dp))
                Text("Executed Automation Logs", style = MaterialTheme.typography.titleMedium)
            }
            OutlinedButton(onClick = onClear, enabled = history.isNotEmpty()) {
                Icon(Icons.Default.Delete, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(4.dp))
                Text("Clear History")
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        if (history.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("No automation commands executed yet.", color = CosmicPalette.TextMuted)
            }
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 24.dp)
            ) {
                items(history, key = { it.id }) { entry ->
                    val statusColor = when (entry.status) {
                        "SUCCESS" -> CosmicPalette.EmeraldOk
                        "FAILED" -> CosmicPalette.DangerRed
                        "CANCELLED" -> CosmicPalette.AmberBadmash
                        else -> CosmicPalette.CyanAccent
                    }
                    Card(
                        colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                        border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(entry.applicationUsed, style = MaterialTheme.typography.labelMedium, color = CosmicPalette.CyanAccent)
                                Text(entry.status, style = MaterialTheme.typography.labelMedium, color = statusColor, fontWeight = FontWeight.Bold)
                            }
                            Text("Command: ${entry.userCommand}", color = CosmicPalette.TextPrimary, fontWeight = FontWeight.Medium)
                            Text("Action: ${entry.actionPerformed}", style = MaterialTheme.typography.bodyMedium, color = CosmicPalette.TextMuted)
                            Text(formatter.format(Date(entry.timestamp)), style = MaterialTheme.typography.labelMedium, color = CosmicPalette.TextMuted)
                            if (!entry.errorDetails.isNullOrBlank()) {
                                Text("Note: ${entry.errorDetails}", style = MaterialTheme.typography.labelMedium, color = CosmicPalette.DangerRed)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SafetyAndNotesTab(
    context: Context,
    blockedApps: List<String>,
    newBlockedPkg: String,
    onBlockedPkgChange: (String) -> Unit,
    onAddBlocked: () -> Unit,
    onRemoveBlocked: (String) -> Unit,
    notes: List<CosmicNote>,
    noteTitle: String,
    noteBody: String,
    onTitleChange: (String) -> Unit,
    onBodyChange: (String) -> Unit,
    onSaveNote: () -> Unit,
    onDeleteNote: (String) -> Unit,
    onPickDocument: (String) -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 28.dp)
    ) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Security, contentDescription = null, tint = CosmicPalette.EmeraldOk)
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Blocked Sensitive Apps", style = MaterialTheme.typography.titleMedium)
                    }
                    Text(
                        "COSMIC never inspects or automates password fields, lock screens, OTPs, banking, UPI, or payment confirmations.",
                        style = MaterialTheme.typography.labelMedium,
                        color = CosmicPalette.TextMuted
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = newBlockedPkg,
                            onValueChange = onBlockedPkgChange,
                            modifier = Modifier.weight(1f),
                            placeholder = { Text("com.example.privateapp") },
                            singleLine = true
                        )
                        Button(onClick = onAddBlocked) { Text("Block") }
                    }
                    blockedApps.forEach { pkg ->
                        val isCore = AutomationHistoryManager.defaultSensitiveBlockedApps.contains(pkg)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(pkg, style = MaterialTheme.typography.labelMedium, color = CosmicPalette.TextPrimary)
                            if (isCore) {
                                Text("Core Guard", style = MaterialTheme.typography.labelMedium, color = CosmicPalette.EmeraldOk)
                            } else {
                                TextButton(onClick = { onRemoveBlocked(pkg) }) { Text("Remove") }
                            }
                        }
                    }
                }
            }
        }

        item {
            HorizontalDivider(color = CosmicPalette.BorderSubtle)
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Notes & Storage Access Framework", style = MaterialTheme.typography.titleMedium)
                        OutlinedButton(onClick = { onPickDocument("application/pdf") }) {
                            Text("Open PDF")
                        }
                    }
                    OutlinedTextField(
                        value = noteTitle,
                        onValueChange = onTitleChange,
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = { Text("Note title") },
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = noteBody,
                        onValueChange = onBodyChange,
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = { Text("Write a note to save on-device...") }
                    )
                    Button(onClick = onSaveNote, modifier = Modifier.fillMaxWidth()) {
                        Text("Save Note")
                    }
                    notes.forEach { n ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(n.title, fontWeight = FontWeight.SemiBold, color = CosmicPalette.TextPrimary)
                                Text(n.content, style = MaterialTheme.typography.labelMedium, color = CosmicPalette.TextMuted)
                            }
                            IconButton(onClick = { onDeleteNote(n.id) }) {
                                Icon(Icons.Default.Delete, contentDescription = "Delete note", tint = CosmicPalette.DangerRed)
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LiveDataAndAlertsTab(
    context: Context,
    onStatus: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var route by remember { mutableStateOf("weather") }
    var query by remember { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var liveResult by remember { mutableStateOf<LiveEngineResult?>(null) }

    var alertCategory by remember { mutableStateOf("weather") }
    var alertCity by remember { mutableStateOf("Mumbai") }
    var alertQuery by remember { mutableStateOf("") }
    var alertIntervalMin by remember { mutableIntStateOf(60) }
    var alerts by remember { mutableStateOf<List<LiveAlertRuleConfig>>(NotificationAlertManager.getAlerts(context)) }

    val routeOptions = listOf(
        "weather" to "Weather",
        "sports" to "Sports",
        "youtube" to "YouTube",
        "breaking" to "News",
        "currency" to "FX Rate",
        "world-time" to "World Time"
    )

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 28.dp)
    ) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Public, contentDescription = null, tint = CosmicPalette.CyanAccent)
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Live Data & Intelligence Engine", style = MaterialTheme.typography.titleMedium)
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        routeOptions.forEach { (key, label) ->
                            FilterChip(
                                selected = route == key,
                                onClick = { route = key },
                                label = { Text(label) }
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = query,
                            onValueChange = { query = it },
                            modifier = Modifier.weight(1f),
                            placeholder = { Text("Mumbai weather, IPL score, USD to INR...") },
                            singleLine = true
                        )
                        Button(
                            onClick = {
                                val q = query.trim()
                                if (q.isEmpty() || searching) return@Button
                                searching = true
                                scope.launch {
                                    val (res, ver) = LiveSearchManager.search(context, q, route)
                                    liveResult = res
                                    onStatus(if (res.ok) ver.reason else (res.error ?: res.summary))
                                    searching = false
                                }
                            },
                            enabled = query.isNotBlank() && !searching
                        ) {
                            Text(if (searching) "..." else "Fetch")
                        }
                    }

                    liveResult?.let { res ->
                        HorizontalDivider(color = CosmicPalette.BorderSubtle)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = if (res.ok) "Verified Live Data" else "Verification Unavailable",
                                color = if (res.ok) CosmicPalette.EmeraldOk else CosmicPalette.DangerRed,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = res.lastUpdatedLabel,
                                color = CosmicPalette.TextMuted,
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                        Text(res.summary, color = CosmicPalette.TextPrimary, style = MaterialTheme.typography.bodyMedium)

                        res.youtubeItems.take(3).forEach { yt ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                    Text(yt.title, color = CosmicPalette.TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(yt.channelTitle, color = CosmicPalette.TextMuted, style = MaterialTheme.typography.labelMedium)
                                }
                                OutlinedButton(onClick = {
                                    val openRes = YouTubeSearchManager.openInYouTube(context, yt.url)
                                    onStatus(openRes.message)
                                }) {
                                    Text("Watch")
                                }
                            }
                        }

                        res.items.take(3).forEach { item ->
                            if (SourceVerificationManager.isSafeHttpsLink(item.url)) {
                                TextButton(
                                    onClick = {
                                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(item.url)).apply {
                                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                        }
                                        runCatching { context.startActivity(intent) }
                                    }
                                ) {
                                    Text(
                                        text = "${item.source}: ${item.headline}",
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        color = CosmicPalette.CyanAccent
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = CosmicPalette.CardNavy),
                border = BorderStroke(1.dp, CosmicPalette.BorderSubtle)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.NotificationsActive, contentDescription = null, tint = CosmicPalette.AmberBadmash)
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("WorkManager Background Alerts", style = MaterialTheme.typography.titleMedium)
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("weather" to "Weather", "sports" to "Cricket/Sports", "news" to "News", "custom" to "Custom")
                            .forEach { (cat, label) ->
                                FilterChip(
                                    selected = alertCategory == cat,
                                    onClick = { alertCategory = cat },
                                    label = { Text(label) }
                                )
                            }
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(15 to "15m", 30 to "30m", 60 to "1h", 180 to "3h").forEach { (mins, label) ->
                            FilterChip(
                                selected = alertIntervalMin == mins,
                                onClick = { alertIntervalMin = mins },
                                label = { Text(label) }
                            )
                        }
                    }
                    if (alertCategory == "weather") {
                        OutlinedTextField(
                            value = alertCity,
                            onValueChange = { alertCity = it },
                            modifier = Modifier.fillMaxWidth(),
                            placeholder = { Text("City (e.g. Mumbai)") },
                            singleLine = true
                        )
                    }
                    OutlinedTextField(
                        value = alertQuery,
                        onValueChange = { alertQuery = it },
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = { Text("Topic / match / weather alert query") },
                        singleLine = true
                    )
                    Button(
                        onClick = {
                            val title = if (alertCategory == "weather") {
                                "Weather · ${alertCity.ifBlank { "Mumbai" }}"
                            } else {
                                alertQuery.trim().ifBlank { "$alertCategory update" }
                            }
                            val res = NotificationAlertManager.scheduleAlert(
                                context = context,
                                category = alertCategory,
                                title = title,
                                query = alertQuery,
                                city = if (alertCategory == "weather") alertCity else null,
                                intervalMinutes = alertIntervalMin
                            )
                            alerts = NotificationAlertManager.getAlerts(context)
                            alertQuery = ""
                            onStatus(res.message)
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Schedule Background Alert")
                    }

                    alerts.forEach { rule ->
                        HorizontalDivider(color = CosmicPalette.BorderSubtle)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 6.dp)) {
                                Text(rule.title, color = CosmicPalette.TextPrimary, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "${rule.category.uppercase()} · Every ${rule.intervalMinutes}m",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = CosmicPalette.CyanAccent
                                )
                                rule.lastSummary?.let {
                                    Text(it, style = MaterialTheme.typography.labelMedium, color = CosmicPalette.TextMuted, maxLines = 2)
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                TextButton(onClick = {
                                    scope.launch {
                                        val res = NotificationAlertManager.runAlertNow(context, rule.id)
                                        alerts = NotificationAlertManager.getAlerts(context)
                                        onStatus(res.message)
                                    }
                                }) {
                                    Text("Check")
                                }
                                Switch(
                                    checked = rule.enabled,
                                    onCheckedChange = { enabled ->
                                        val res = NotificationAlertManager.toggleAlert(context, rule.id, enabled)
                                        alerts = NotificationAlertManager.getAlerts(context)
                                        onStatus(res.message)
                                    }
                                )
                                IconButton(onClick = {
                                    val res = NotificationAlertManager.deleteAlert(context, rule.id)
                                    alerts = NotificationAlertManager.getAlerts(context)
                                    onStatus(res.message)
                                }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Delete alert", tint = CosmicPalette.DangerRed)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
