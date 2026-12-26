plugins {
    kotlin("jvm") version "2.0.21"
    id("org.jetbrains.intellij.platform") version "2.5.0"
}

group = "com.remapper"
// One version for everything: the one in the root package.json.
version = Regex("\"version\": \"([^\"]+)").find(file("../../package.json").readText())!!.groupValues[1]

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        intellijIdeaCommunity("2024.1.7")
        pluginVerifier()
    }
}

kotlin {
    jvmToolchain(17)
    compilerOptions {
        // 2024.1 ships with Kotlin 1.9.
        languageVersion.set(org.jetbrains.kotlin.gradle.dsl.KotlinVersion.KOTLIN_1_9)
        apiVersion.set(org.jetbrains.kotlin.gradle.dsl.KotlinVersion.KOTLIN_1_9)
    }
}

tasks.processResources {
    val screen = file("src/main/resources/web/index.html")
    doFirst { check(screen.exists()) { "The screen is missing. Run 'npm run build' in the project root first." } }
}

// Used by test/ide: opens a sample project without first-start questions, so a script can operate the IDE.
System.getenv("REMAPPER_TOUR")?.let { project ->
    intellijPlatformTesting.runIde.register("runTour") {
        type = org.jetbrains.intellij.platform.gradle.IntelliJPlatformType.IntellijIdeaCommunity
        version = System.getenv("TOUR_IDE")
        task {
            args(project)
            systemProperties(
                "jb.consents.confirmation.enabled" to "false",
                "jb.privacy.policy.text" to "<!--999.999-->",
                "idea.trust.all.projects" to "true",
                "ide.show.tips.on.startup.default.value" to "false",
                "ide.experimental.ui" to "true",
                "ide.browser.jcef.debug.port" to "9222",
                "ide.browser.jcef.sandbox.enable" to "false",
            )
        }
    }
}

intellijPlatform {
    buildSearchableOptions = false
    pluginConfiguration {
        changeNotes = "<p>See <a href=\"https://github.com/nasrij/remapper/releases/tag/v${project.version}\">what changed in version ${project.version}</a>.</p>"
        ideaVersion {
            sinceBuild = "241"
            untilBuild = provider { null }
        }
    }
    // Checks the finished plugin against the oldest supported IDE and a newer one.
    pluginVerification {
        ides {
            ide(org.jetbrains.intellij.platform.gradle.IntelliJPlatformType.IntellijIdeaCommunity, "2024.1.7")
            ide(org.jetbrains.intellij.platform.gradle.IntelliJPlatformType.IntellijIdeaCommunity, "2025.2")
        }
    }
}
