plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.skyjsl.svcair"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.skyjsl.svcair"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }
    // 빌드할 때마다 서명이 같아야 지우지 않고 덮어서 업데이트할 수 있음
    signingConfigs {
        getByName("debug") {
            storeFile = file("robot.keystore")
            storePassword = "android"
            keyAlias = "robot"
            keyPassword = "android"
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
