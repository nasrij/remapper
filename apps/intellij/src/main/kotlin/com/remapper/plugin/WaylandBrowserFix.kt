package com.remapper.plugin

import com.intellij.openapi.application.ApplicationInfo
import com.intellij.ui.jcef.JBCefAppRequiredArgumentsProvider

/**
 * On Wayland with a scaled display, IntelliJ 2026.2 and 2026.3 draw every built-in browser at the wrong size in a corner:
 * https://youtrack.jetbrains.com/issue/IJPL-260808. This is the option JetBrains support confirmed, so that people do
 * not have to set it themselves. Other systems and older versions do not get it. The user's own VM options are added
 * later and win. Check whether this is still needed when a new IntelliJ version comes out: test/ide/wayland.sh.
 */
class WaylandBrowserFix : JBCefAppRequiredArgumentsProvider {
    override val options: List<String>
        get() = when {
            System.getenv("WAYLAND_DISPLAY").isNullOrEmpty() -> emptyList()
            ApplicationInfo.getInstance().build.baselineVersion < 262 -> emptyList()
            // This replaces the browser's own list, so the names it turns off by default are repeated here.
            else -> listOf("--disable-features=WaylandFractionalScaleV1,GlicActorUi,AutofillActorMode,LensOverlay,KillOnInvalidNavigationHeaders")
        }
}
