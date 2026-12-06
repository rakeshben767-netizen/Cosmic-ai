package com.cosmicai.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object CosmicPalette {
    val VoidObsidian = Color(0xFF060913)
    val CardNavy = Color(0xFF0F172A)
    val CardElevated = Color(0xFF162036)
    val CyanAccent = Color(0xFF38BDF8)
    val VioletAccent = Color(0xFF818CF8)
    val AmberBadmash = Color(0xFFF59E0B)
    val EmeraldOk = Color(0xFF34D399)
    val DangerRed = Color(0xFFEF4444)
    val TextPrimary = Color(0xFFF8FAFC)
    val TextMuted = Color(0xFF94A3B8)
    val BorderSubtle = Color(0xFF24324D)
}

private val CosmicDarkColorScheme = darkColorScheme(
    primary = CosmicPalette.CyanAccent,
    onPrimary = Color(0xFF06101E),
    secondary = CosmicPalette.VioletAccent,
    onSecondary = Color.White,
    tertiary = CosmicPalette.AmberBadmash,
    background = CosmicPalette.VoidObsidian,
    onBackground = CosmicPalette.TextPrimary,
    surface = CosmicPalette.CardNavy,
    onSurface = CosmicPalette.TextPrimary,
    surfaceVariant = CosmicPalette.CardElevated,
    onSurfaceVariant = CosmicPalette.TextMuted,
    error = CosmicPalette.DangerRed,
    onError = Color.White,
    outline = CosmicPalette.BorderSubtle
)

private val CosmicTypography = Typography(
    titleLarge = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.2).sp),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium)
)

@Composable
fun AutomationTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = CosmicDarkColorScheme,
        typography = CosmicTypography,
        content = content
    )
}
