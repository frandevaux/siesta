import java.util.Properties

plugins {
	alias(libs.plugins.android.application)
	alias(libs.plugins.kotlin.android)
}

// Clave de publicación, fuera del repo. Sin este archivo se firma con la de debug.
val signing = Properties().apply { rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use(::load) }

android {
	namespace = "tv.siesta"
	compileSdk = libs.versions.android.compileSdk.get().toInt()

	defaultConfig {
		applicationId = "io.github.frandevaux.siesta"
		minSdk = libs.versions.android.minSdk.get().toInt()
		targetSdk = libs.versions.android.targetSdk.get().toInt()
		versionCode = 10
		versionName = "0.9.0"
	}

	// Un APK por procesador: el Chromecast con Google TV solo ejecuta 32 bits
	splits.abi {
		isEnable = true
		reset()
		include("armeabi-v7a", "arm64-v8a")
	}

	signingConfigs {
		if (!signing.isEmpty) create("publish") {
			storeFile = rootProject.file(signing.getProperty("storeFile"))
			storePassword = signing.getProperty("storePassword")
			keyAlias = signing.getProperty("keyAlias")
			keyPassword = signing.getProperty("keyPassword")
		}
	}

	buildFeatures { buildConfig = true }

	compileOptions {
		sourceCompatibility = JavaVersion.VERSION_17
		targetCompatibility = JavaVersion.VERSION_17
	}

	buildTypes {
		release {
			isMinifyEnabled = true
			isShrinkResources = true
			proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
			signingConfig = signingConfigs.findByName("publish") ?: signingConfigs.getByName("debug")
		}
	}

	androidResources { localeFilters += "es" }
	packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1,*.version}" }
	testOptions.unitTests.all { it.useJUnitPlatform() }
	lint { abortOnError = false }
}

tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile> {
	compilerOptions {
		jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
		optIn.add("androidx.media3.common.util.UnstableApi")
	}
}

dependencies {
	implementation(libs.kotlinx.coroutines)
	implementation(libs.androidx.core)
	implementation(libs.androidx.recyclerview)
	implementation(libs.coil.core)
	implementation(libs.coil.network.okhttp)
	implementation(libs.androidx.media3.exoplayer)
	implementation(libs.androidx.media3.exoplayer.hls)
	implementation(libs.androidx.media3.datasource.okhttp)
	implementation(libs.androidx.media3.ui)
	implementation(libs.jellyfin.androidx.media3.ffmpeg.decoder)
	implementation(libs.libass.media3)
	testImplementation(libs.kotest.runner.junit5)
	testImplementation(libs.json)
	testImplementation(libs.kotest.assertions)
}
