package com.cosmicai.automation

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.resume

/**
 * User-authorized AccessibilityService for inspecting visible non-sensitive UI trees,
 * performing taps/long-presses/scrolls/text input/global navigation, and optional user-approved screenshots.
 * Strictly ignores password fields, lock screens, OTPs, and blocked banking/payment apps.
 */
class AccessibilityAutomationService : AccessibilityService() {

    companion object {
        val instance: AtomicReference<AccessibilityAutomationService?> = AtomicReference(null)
        val emergencyCancelFlag: AtomicBoolean = AtomicBoolean(false)

        fun requestStopAll() {
            emergencyCancelFlag.set(true)
        }

        fun clearStopFlag() {
            emergencyCancelFlag.set(false)
        }
    }

    @Volatile
    private var lastObservedPackage: String? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance.set(this)
        emergencyCancelFlag.set(false)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrBlank()) {
            lastObservedPackage = pkg
        }
    }

    override fun onInterrupt() {
        // Keep service clean
    }

    override fun onDestroy() {
        instance.compareAndSet(this, null)
        super.onDestroy()
    }

    fun currentForegroundPackage(): String? {
        return rootInActiveWindow?.packageName?.toString() ?: lastObservedPackage
    }

    fun isDeviceLocked(): Boolean {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        return km?.isKeyguardLocked == true
    }

    private fun checkSafetyGuard(): String? {
        if (emergencyCancelFlag.get() || AutomationHistoryManager.isEmergencyStopped(this)) {
            return "Automation was stopped by user."
        }
        if (isDeviceLocked()) {
            return "Device lock screen is active. COSMIC never operates over lock screens."
        }
        val pkg = currentForegroundPackage()
        if (AutomationHistoryManager.isPackageBlocked(this, pkg)) {
            return "Protected or banking/payment app ($pkg) is in the foreground. Screen access and automation are blocked."
        }
        return null
    }

    fun captureUiTree(redactPasswords: Boolean = true): ScreenSnapshot? {
        val safetyErr = checkSafetyGuard()
        val pkg = currentForegroundPackage() ?: "unknown"
        val appLabel = resolveAppLabel(pkg)
        if (safetyErr != null) {
            return ScreenSnapshot(
                packageName = pkg,
                appLabel = appLabel,
                blockedReason = safetyErr,
                isKeyguardLocked = isDeviceLocked(),
                nodes = emptyList(),
                visibleTextSummary = safetyErr
            )
        }

        val root = rootInActiveWindow ?: return ScreenSnapshot(
            packageName = pkg,
            appLabel = appLabel,
            blockedReason = null,
            isKeyguardLocked = false,
            nodes = emptyList(),
            visibleTextSummary = "Active window root is temporarily unavailable."
        )

        val collected = mutableListOf<UiNodeInfo>()
        traverseNodes(root, collected, redactPasswords, depth = 0)
        val summaryLines = collected
            .mapNotNull { node ->
                val lbl = node.label.trim()
                if (lbl.isEmpty()) null else lbl
            }
            .distinct()
            .take(40)

        return ScreenSnapshot(
            packageName = pkg,
            appLabel = appLabel,
            blockedReason = null,
            isKeyguardLocked = false,
            nodes = collected,
            visibleTextSummary = summaryLines.joinToString(" | ").ifBlank { "No visible readable text found on $appLabel." }
        )
    }

    private fun traverseNodes(
        node: AccessibilityNodeInfo?,
        out: MutableList<UiNodeInfo>,
        redactPasswords: Boolean,
        depth: Int
    ) {
        if (node == null || depth > 22 || out.size >= 140) return

        val viewId = node.viewIdResourceName.orEmpty()
        val looksLikeSecretId = viewId.lowercase().let {
            it.contains("password") || it.contains("passcode") || it.contains("pin_") || it.contains("cvv")
        }
        val isProtected = redactPasswords && (node.isPassword || looksLikeSecretId)

        val rect = Rect()
        node.getBoundsInScreen(rect)
        val text = if (isProtected) "" else node.text?.toString()?.trim().orEmpty()
        val desc = if (isProtected) "" else node.contentDescription?.toString()?.trim().orEmpty()

        if (node.isVisibleToUser && (text.isNotEmpty() || desc.isNotEmpty() || node.isClickable || node.isEditable || node.isScrollable)) {
            out.add(
                UiNodeInfo(
                    text = text.take(160),
                    contentDescription = desc.take(120),
                    className = node.className?.toString()?.substringAfterLast('.') ?: "",
                    viewId = viewId.substringAfterLast('/'),
                    clickable = node.isClickable,
                    scrollable = node.isScrollable,
                    editable = node.isEditable,
                    isPasswordRedacted = isProtected,
                    boundsSummary = "${rect.left},${rect.top},${rect.right},${rect.bottom}"
                )
            )
        }

        for (i in 0 until node.childCount) {
            traverseNodes(node.getChild(i), out, redactPasswords, depth + 1)
        }
    }

    fun performNavAction(actionName: String): ActionResult {
        if (emergencyCancelFlag.get()) {
            return ActionResult(ok = false, message = "Automation stopped by user.")
        }
        val globalAction = when (actionName.lowercase()) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recent_apps", "recents", "switch_apps" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            else -> return ActionResult(ok = false, message = "Unknown global navigation action '$actionName'.")
        }
        val success = performGlobalAction(globalAction)
        return if (success) {
            ActionResult(ok = true, message = "Executed navigation action '$actionName'.")
        } else {
            ActionResult(ok = false, message = "Android denied or could not perform '$actionName'.")
        }
    }

    fun tapByText(targetText: String, longPress: Boolean = false): ActionResult {
        val guard = checkSafetyGuard()
        if (guard != null) return ActionResult(ok = false, message = guard)
        val query = targetText.trim()
        if (query.isEmpty()) return ActionResult(ok = false, message = "Target button or text is required.")

        val root = rootInActiveWindow ?: return ActionResult(ok = false, message = "Active screen window is unavailable.")
        val targetNode = findBestMatchingNode(root, query)
            ?: return ActionResult(ok = false, message = "Could not find visible UI element matching '$query' on current screen.")

        var clickableParent: AccessibilityNodeInfo? = targetNode
        while (clickableParent != null && !clickableParent.isClickable && !(longPress && clickableParent.isLongClickable)) {
            clickableParent = clickableParent.parent
        }

        val actionCode = if (longPress) AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK
        val acted = clickableParent?.performAction(actionCode) == true
        if (acted) {
            return ActionResult(
                ok = true,
                message = "${if (longPress) "Long-pressed" else "Tapped"} '$query'."
            )
        }

        // Gesture tap fallback on node center bounds
        val rect = Rect()
        targetNode.getBoundsInScreen(rect)
        if (!rect.isEmpty) {
            val tapped = dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), longPress)
            if (tapped) {
                return ActionResult(
                    ok = true,
                    message = "${if (longPress) "Long-pressed" else "Tapped"} '$query' via screen gesture."
                )
            }
        }
        return ActionResult(ok = false, message = "Found '$query' but Android could not activate it.")
    }

    fun typeTextIntoFocusedOrSearch(inputText: String, preferredHint: String = ""): ActionResult {
        val guard = checkSafetyGuard()
        if (guard != null) return ActionResult(ok = false, message = guard)
        val root = rootInActiveWindow ?: return ActionResult(ok = false, message = "Active screen window is unavailable.")

        val editNode = findEditableNode(root, preferredHint)
            ?: return ActionResult(ok = false, message = "No non-password editable text field is visible on screen.")

        if (editNode.isPassword) {
            return ActionResult(ok = false, message = "COSMIC refuses to type into password/PIN fields.")
        }

        editNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, inputText)
        }
        val ok = editNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        return if (ok) {
            ActionResult(ok = true, message = "Entered text '$inputText'.")
        } else {
            ActionResult(ok = false, message = "Unable to set text in the target field.")
        }
    }

    fun scrollScreen(direction: String): ActionResult {
        val guard = checkSafetyGuard()
        if (guard != null) return ActionResult(ok = false, message = guard)
        val root = rootInActiveWindow ?: return ActionResult(ok = false, message = "Active screen window is unavailable.")

        val forward = direction.lowercase() == "scroll_down" || direction.lowercase() == "down"
        val scrollable = findScrollableNode(root)
        if (scrollable != null) {
            val action = if (forward) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            if (scrollable.performAction(action)) {
                return ActionResult(ok = true, message = "Scrolled ${if (forward) "down" else "up"}.")
            }
        }

        val dm = resources.displayMetrics
        val cx = dm.widthPixels / 2f
        val startY = if (forward) dm.heightPixels * 0.72f else dm.heightPixels * 0.28f
        val endY = if (forward) dm.heightPixels * 0.28f else dm.heightPixels * 0.72f
        val path = Path().apply {
            moveTo(cx, startY)
            lineTo(cx, endY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 280L))
            .build()
        val dispatched = dispatchGesture(gesture, null, null)
        return if (dispatched) {
            ActionResult(ok = true, message = "Scrolled ${if (forward) "down" else "up"}.")
        } else {
            ActionResult(ok = false, message = "Could not scroll the current screen.")
        }
    }

    suspend fun takeSafeScreenshotBase64(): Pair<String?, String?> {
        val guard = checkSafetyGuard()
        if (guard != null) return null to guard
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return null to "Accessibility screenshot capture requires Android 11 or higher; using UI tree inspection instead."
        }
        return suspendCancellableCoroutine { cont ->
            try {
                takeScreenshot(
                    Display.DEFAULT_DISPLAY,
                    mainExecutor,
                    object : TakeScreenshotCallback {
                        override fun onSuccess(screenshot: ScreenshotResult) {
                            try {
                                val hwBitmap = Bitmap.wrapHardwareBuffer(
                                    screenshot.hardwareBuffer,
                                    screenshot.colorSpace
                                )
                                screenshot.hardwareBuffer.close()
                                if (hwBitmap == null) {
                                    if (cont.isActive) cont.resume(null to "Failed to capture hardware screen buffer.")
                                    return
                                }
                                val swBitmap = hwBitmap.copy(Bitmap.Config.ARGB_8888, false)
                                hwBitmap.recycle()
                                val maxWidth = 720
                                val scaled = if (swBitmap.width > maxWidth) {
                                    val ratio = maxWidth.toFloat() / swBitmap.width.toFloat()
                                    val h = (swBitmap.height * ratio).toInt().coerceAtLeast(1)
                                    Bitmap.createScaledBitmap(swBitmap, maxWidth, h, true).also {
                                        swBitmap.recycle()
                                    }
                                } else {
                                    swBitmap
                                }
                                val baos = ByteArrayOutputStream()
                                scaled.compress(Bitmap.CompressFormat.JPEG, 65, baos)
                                scaled.recycle()
                                val b64 = android.util.Base64.encodeToString(
                                    baos.toByteArray(),
                                    android.util.Base64.NO_WRAP
                                )
                                if (cont.isActive) cont.resume(b64 to null)
                            } catch (e: Exception) {
                                if (cont.isActive) cont.resume(null to "Screenshot encoding error: ${e.message}")
                            }
                        }

                        override fun onFailure(errorCode: Int) {
                            if (cont.isActive) cont.resume(null to "Android denied screenshot capture (code $errorCode).")
                        }
                    }
                )
            } catch (e: Exception) {
                if (cont.isActive) cont.resume(null to "Screenshot failed: ${e.message}")
            }
        }
    }

    fun submitSearchQuery(query: String): ActionResult {
        val typed = typeTextIntoFocusedOrSearch(query, preferredHint = "search")
        if (!typed.ok) return typed
        val root = rootInActiveWindow
        if (root != null) {
            val focused = findEditableNode(root, "search")
            if (focused != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                if (focused.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
                    return ActionResult(ok = true, message = "Submitted search '$query'.")
                }
            }
        }
        return typed
    }

    fun tapFirstMatchingAny(candidates: List<String>): ActionResult {
        for (candidate in candidates) {
            val res = tapByText(candidate, longPress = false)
            if (res.ok) return res
        }
        return ActionResult(
            ok = false,
            message = "Could not find any visible control matching: ${candidates.joinToString(", ")}."
        )
    }

    fun tapFirstPlayableOrResultItem(skipKeywords: List<String> = listOf("filter", "sort", "search", "back", "navigate up", "cast", "more options", "voice search")): ActionResult {
        val guard = checkSafetyGuard()
        if (guard != null) return ActionResult(ok = false, message = guard)
        val root = rootInActiveWindow ?: return ActionResult(ok = false, message = "Active screen window is unavailable.")
        val dm = resources.displayMetrics
        val minTopPx = (dm.heightPixels * 0.14f).toInt()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isVisibleToUser && node.isClickable && !node.isPassword) {
                val rect = Rect()
                node.getBoundsInScreen(rect)
                val desc = (node.text?.toString().orEmpty() + " " + node.contentDescription?.toString().orEmpty()).lowercase()
                val shouldSkip = skipKeywords.any { desc.contains(it) } ||
                    node.className?.toString()?.contains("EditText", ignoreCase = true) == true
                if (!shouldSkip && rect.top >= minTopPx && rect.width() >= dm.widthPixels * 0.35 && rect.height() >= 80) {
                    if (node.performAction(AccessibilityNodeInfo.ACTION_CLICK) ||
                        dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), longPress = false)
                    ) {
                        return ActionResult(
                            ok = true,
                            message = "Selected visible item on screen."
                        )
                    }
                }
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return ActionResult(ok = false, message = "No selectable result item found on current screen.")
    }

    fun extractVisibleMessages(maxMessages: Int = 10): List<String> {
        if (checkSafetyGuard() != null) return emptyList()
        val root = rootInActiveWindow ?: return emptyList()
        val texts = mutableListOf<String>()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        val dm = resources.displayMetrics
        val minTop = (dm.heightPixels * 0.11f).toInt()
        val maxBottom = (dm.heightPixels * 0.88f).toInt()
        while (queue.isNotEmpty() && texts.size < maxMessages * 3) {
            val node = queue.removeFirst()
            if (node.isVisibleToUser && !node.isPassword) {
                val txt = node.text?.toString()?.trim().orEmpty()
                val rect = Rect()
                node.getBoundsInScreen(rect)
                if (txt.isNotEmpty() && !node.isEditable && rect.top >= minTop && rect.bottom <= maxBottom) {
                    texts.add(txt.take(240))
                }
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return texts.distinct().takeLast(maxMessages)
    }

    private fun dispatchTapGesture(x: Float, y: Float, longPress: Boolean): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val duration = if (longPress) 750L else 90L
        val stroke = GestureDescription.StrokeDescription(path, 0L, duration)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }

    private fun findBestMatchingNode(root: AccessibilityNodeInfo, query: String): AccessibilityNodeInfo? {
        val lower = query.lowercase()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var containsMatch: AccessibilityNodeInfo? = null
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isVisibleToUser && !node.isPassword) {
                val text = node.text?.toString()?.trim().orEmpty()
                val desc = node.contentDescription?.toString()?.trim().orEmpty()
                if (text.equals(lower, ignoreCase = true) || desc.equals(lower, ignoreCase = true)) {
                    return node
                }
                if (containsMatch == null && (text.lowercase().contains(lower) || desc.lowercase().contains(lower))) {
                    containsMatch = node
                }
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return containsMatch
    }

    private fun findEditableNode(root: AccessibilityNodeInfo, preferredHint: String): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var focusedEdit: AccessibilityNodeInfo? = null
        var firstEdit: AccessibilityNodeInfo? = null
        val hintLower = preferredHint.lowercase()
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isVisibleToUser && node.isEditable && !node.isPassword) {
                val label = (node.text?.toString().orEmpty() + " " + node.contentDescription?.toString().orEmpty()).lowercase()
                if (hintLower.isNotEmpty() && label.contains(hintLower)) {
                    return node
                }
                if (node.isFocused && focusedEdit == null) focusedEdit = node
                if (firstEdit == null) firstEdit = node
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return focusedEdit ?: firstEdit
    }

    private fun findScrollableNode(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isVisibleToUser && node.isScrollable) return node
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return null
    }

    private fun resolveAppLabel(packageName: String): String {
        return try {
            val appInfo = packageManager.getApplicationInfo(packageName, 0)
            packageManager.getApplicationLabel(appInfo).toString()
        } catch (_: Exception) {
            packageName
        }
    }
}
