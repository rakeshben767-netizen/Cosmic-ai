package com.cosmicai.automation

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Floating draggable assistant bar displayed over apps ONLY when SYSTEM_ALERT_WINDOW is explicitly granted.
 * Shows clear microphone/automation indicator, voice command trigger, Control Hub shortcut, and immediate STOP button.
 */
class FloatingAssistantOverlay(
    private val context: Context,
    private val onSpeakClick: () -> Unit,
    private val onOpenHubClick: () -> Unit,
    private val onStopAllClick: () -> Unit
) {
    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private var rootView: LinearLayout? = null
    private var statusTextView: TextView? = null
    private var micDotView: View? = null

    @Volatile
    var isVisible: Boolean = false
        private set

    @SuppressLint("ClickableViewAccessibility")
    fun show() {
        if (!PermissionManager.isOverlayPermissionGranted(context)) return
        mainHandler.post {
            if (rootView != null) {
                isVisible = true
                return@post
            }
            val dp = context.resources.displayMetrics.density
            val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }

            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                layoutType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = (16 * dp).toInt()
                y = (110 * dp).toInt()
            }

            val bgDrawable = GradientDrawable().apply {
                setColor(Color.parseColor("#EE0B1222"))
                cornerRadius = 24f * dp
                setStroke((1.5f * dp).toInt(), Color.parseColor("#38BDF8"))
            }

            val dot = View(context).apply {
                val d = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(Color.parseColor("#22D3EE"))
                }
                background = d
            }
            micDotView = dot

            val statusLabel = TextView(context).apply {
                text = "COSMIC Active"
                setTextColor(Color.WHITE)
                textSize = 12f
                setPadding((8 * dp).toInt(), 0, (10 * dp).toInt(), 0)
            }
            statusTextView = statusLabel

            val speakBtn = Button(context).apply {
                text = "Speak"
                isAllCaps = false
                textSize = 11f
                setTextColor(Color.parseColor("#08101E"))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#38BDF8"))
                    cornerRadius = 14f * dp
                }
                minimumWidth = 0
                minimumHeight = 0
                setPadding((10 * dp).toInt(), (5 * dp).toInt(), (10 * dp).toInt(), (5 * dp).toInt())
                setOnClickListener { onSpeakClick() }
            }

            val hubBtn = Button(context).apply {
                text = "Hub"
                isAllCaps = false
                textSize = 11f
                setTextColor(Color.WHITE)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#1E293B"))
                    cornerRadius = 14f * dp
                }
                minimumWidth = 0
                minimumHeight = 0
                setPadding((10 * dp).toInt(), (5 * dp).toInt(), (10 * dp).toInt(), (5 * dp).toInt())
                setOnClickListener { onOpenHubClick() }
            }

            val stopBtn = Button(context).apply {
                text = "STOP"
                isAllCaps = true
                textSize = 11f
                setTextColor(Color.WHITE)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#EF4444"))
                    cornerRadius = 14f * dp
                }
                minimumWidth = 0
                minimumHeight = 0
                setPadding((10 * dp).toInt(), (5 * dp).toInt(), (10 * dp).toInt(), (5 * dp).toInt())
                setOnClickListener { onStopAllClick() }
            }

            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = bgDrawable
                setPadding((12 * dp).toInt(), (8 * dp).toInt(), (10 * dp).toInt(), (8 * dp).toInt())

                addView(dot, LinearLayout.LayoutParams((10 * dp).toInt(), (10 * dp).toInt()))
                addView(statusLabel)
                addView(speakBtn, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginEnd = (6 * dp).toInt() })
                addView(hubBtn, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginEnd = (6 * dp).toInt() })
                addView(stopBtn)
            }

            var initialX = 0
            var initialY = 0
            var touchX = 0f
            var touchY = 0f
            row.setOnTouchListener { _, event ->
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        initialX = params.x
                        initialY = params.y
                        touchX = event.rawX
                        touchY = event.rawY
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        params.x = initialX + (event.rawX - touchX).toInt()
                        params.y = initialY + (event.rawY - touchY).toInt()
                        try {
                            windowManager.updateViewLayout(row, params)
                        } catch (_: Exception) {
                            // ignore
                        }
                        true
                    }
                    else -> false
                }
            }

            try {
                windowManager.addView(row, params)
                rootView = row
                isVisible = true
            } catch (_: Exception) {
                rootView = null
                isVisible = false
            }
        }
    }

    fun updateState(label: String, micActive: Boolean, isAutomating: Boolean) {
        mainHandler.post {
            statusTextView?.text = label.take(26)
            val color = when {
                micActive -> Color.parseColor("#F59E0B")
                isAutomating -> Color.parseColor("#34D399")
                else -> Color.parseColor("#22D3EE")
            }
            (micDotView?.background as? GradientDrawable)?.setColor(color)
        }
    }

    fun hide() {
        mainHandler.post {
            val view = rootView
            rootView = null
            statusTextView = null
            micDotView = null
            isVisible = false
            if (view != null) {
                try {
                    windowManager.removeView(view)
                } catch (_: Exception) {
                    // ignore
                }
            }
        }
    }
}
