# COSMIC AI Native Bridge, Automation Engine, Billing, Credentials & Unity Ads Keep Rules
-keepclassmembers class com.cosmicai.bridge.CosmicNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.cosmicai.automation.** { *; }
-keep class com.cosmicai.livedata.** { *; }
-keep class * extends androidx.work.CoroutineWorker { *; }
-keep class com.cosmicai.ui.** { *; }
-keep class com.cosmicai.ads.** { *; }
-keep class com.unity3d.ads.** { *; }
-keep class com.unity3d.services.** { *; }
-dontwarn com.unity3d.**
-keep class com.android.billingclient.** { *; }
-dontwarn com.android.billingclient.**
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
-keep class androidx.webkit.** { *; }
-dontwarn javax.annotation.**
-dontwarn org.codehaus.mojo.**
