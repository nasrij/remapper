package com.remapper.plugin

import com.intellij.ui.jcef.JBCefAppRequiredArgumentsProvider

/**
 * On Wayland with a scaled display, IntelliJ 2026.2 and 2026.3 draw every built-in browser at half size in a corner:
 * https://youtrack.jetbrains.com/issue/IJPL-260808. This is the option JetBrains support confirmed, so that people do
 * not have to set it themselves. Other systems do not get it. The user's own VM options are added later and win.
 * Remove this once JetBrains has fixed the bug in all versions in use.
 */
class WaylandBrowserFix : JBCefAppRequiredArgumentsProvider {
    override val options: List<String>
        get() = if (System.getenv("WAYLAND_DISPLAY").isNullOrEmpty()) emptyList()
        else listOf("--disable-features=WaylandFractionalScaleV1")
}
