import java.io.File
import java.io.FileInputStream
import java.security.KeyStore
import java.security.MessageDigest
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose.compiler)
}

fun computeKeystoreSha256(storeFile: File?, storePass: String?, alias: String?): String {
    if (storeFile == null || !storeFile.exists() || storePass.isNullOrEmpty() || alias.isNullOrEmpty()) {
        return ""
    }
    return try {
        val ks = KeyStore.getInstance(KeyStore.getDefaultType())
        FileInputStream(storeFile).use { fis ->
            ks.load(fis, storePass.toCharArray())
        }
        val cert = ks.getCertificate(alias) ?: return ""
        val digest = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
        digest.joinToString("") { "%02X".format(it) }
    } catch (_: Exception) {
        ""
    }
}

android {
    namespace = "com.cosmicai.app"
    compileSdk = 35

    buildFeatures {
        buildConfig = true
        resValues = true
        compose = true
    }

    defaultConfig {
        applicationId = "com.cosmicai.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 3
        versionName = "1.0.2"
        buildConfigField("String", "EXPECTED_CERT_SHA256", "\"\"")
        buildConfigField("boolean", "IS_ADMIN_APP", "false")
    }

    flavorDimensions += "edition"
    productFlavors {
        create("user") {
            dimension = "edition"
            applicationId = "com.cosmicai.app"
            buildConfigField("boolean", "IS_ADMIN_APP", "false")
            resValue("string", "app_name", "COSMIC AI")
        }
        create("admin") {
            dimension = "edition"
            applicationId = "com.cosmicai.admin"
            versionNameSuffix = "-admin"
            buildConfigField("boolean", "IS_ADMIN_APP", "true")
            resValue("string", "app_name", "COSMIC Admin")
        }
    }

    signingConfigs {
        getByName("debug") {
            val ciDebugKeystore = rootProject.file("debug.keystore")
            if (ciDebugKeystore.exists()) {
                storeFile = ciDebugKeystore
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        debug {
            val debugCfg = signingConfigs.getByName("debug")
            signingConfig = debugCfg
            val expectedSha = computeKeystoreSha256(
                debugCfg.storeFile,
                debugCfg.storePassword,
                debugCfg.keyAlias
            )
            buildConfigField("String", "EXPECTED_CERT_SHA256", "\"$expectedSha\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.material)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)
    implementation(libs.unity.ads)
    implementation(libs.play.billing.ktx)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services.auth)
    implementation(libs.googleid)
    implementation(libs.androidx.work.runtime.ktx)
}
