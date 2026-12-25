package com.remapper.plugin

import com.google.gson.JsonObject
import com.intellij.openapi.editor.Document
import com.intellij.openapi.editor.RangeMarker
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.testFramework.LightVirtualFile

/** Where the data came from, so the result can be put back. */
class Origin(val file: VirtualFile, val document: Document, val range: RangeMarker?, var stamp: Long)

/** The Remapper tab. Holds the message for the screen until the screen is ready. */
class RemapperFile : LightVirtualFile("Remapper") {
    var origin: Origin? = null
    private var waiting: JsonObject? = null
    private var receiver: ((JsonObject) -> Unit)? = null

    fun send(message: JsonObject) {
        val r = receiver
        if (r == null) waiting = message else r(message)
    }

    fun connect(r: ((JsonObject) -> Unit)?) {
        receiver = r
        val w = waiting
        if (r != null && w != null) {
            waiting = null
            r(w)
        }
    }

    companion object {
        /** Uses the open Remapper tab, or opens one. */
        fun show(project: Project): RemapperFile {
            val manager = FileEditorManager.getInstance(project)
            val file = manager.openFiles.filterIsInstance<RemapperFile>().firstOrNull() ?: RemapperFile()
            manager.openFile(file, true)
            return file
        }
    }
}
