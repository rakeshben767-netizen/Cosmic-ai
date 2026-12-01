# COSMIC AI Native Bridge & Unity Ads Keep Rules
-keepclassmembers class com.cosmicai.bridge.CosmicNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.cosmicai.ads.** { *; }
-keep class com.unity3d.ads.** { *; }
-dontwarn com.unity3d.services.**
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
