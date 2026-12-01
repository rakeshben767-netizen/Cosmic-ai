# COSMIC AI Native Bridge, Billing, Credentials & Unity Ads Keep Rules
-keepclassmembers class com.cosmicai.bridge.CosmicNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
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

