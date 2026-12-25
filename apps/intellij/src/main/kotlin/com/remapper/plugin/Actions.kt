package com.remapper.plugin

import com.google.gson.JsonObject
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.util.TextRange
import java.util.Base64

private val EXTENSIONS = setOf("json", "jsonl", "ndjson", "geojson", "xml", "yaml", "yml", "csv", "tsv", "xlsx", "xlsm")
private const val MAX_BYTES = 60_000_000L

class OpenAction : AnAction(), DumbAware {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabled = e.project != null }
    override fun actionPerformed(e: AnActionEvent) { e.project?.let { RemapperFile.show(it) } }
}

class OpenWithAction : AnAction(), DumbAware {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(e: AnActionEvent) {
        val file = e.getData(CommonDataKeys.VIRTUAL_FILE)
        val inEditor = e.getData(CommonDataKeys.EDITOR) != null
        e.presentation.isEnabledAndVisible = e.project != null &&
            (inEditor || file != null && !file.isDirectory && file.extension?.lowercase() in EXTENSIONS)
    }

    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val editor = e.getData(CommonDataKeys.EDITOR)
        val file = e.getData(CommonDataKeys.VIRTUAL_FILE)
        val message = JsonObject()
        message.addProperty("type", "load")
        var origin: Origin? = null

        if (editor == null && file == null) return
        if (editor == null && file!!.length > MAX_BYTES) {
            Messages.showErrorDialog(project, "This file is larger than 60 MB.", "Remapper")
            return
        }
        if (editor == null && file!!.extension?.lowercase() in setOf("xlsx", "xlsm")) {
            message.addProperty("name", file.name)
            message.addProperty("base64", Base64.getEncoder().encodeToString(file.contentsToByteArray()))
        } else {
            val document = editor?.document ?: FileDocumentManager.getInstance().getDocument(file!!)
            if (document == null) {
                // Too large for an editor, but fine to map.
                message.addProperty("name", file!!.name)
                message.addProperty("text", String(file.contentsToByteArray(), file.charset))
            } else {
                val selection = editor?.selectionModel?.takeIf { it.hasSelection() }
                val name = file?.name ?: "data"
                val text = if (selection == null) document.text
                else document.getText(TextRange(selection.selectionStart, selection.selectionEnd))
                if (selection == null && (name.endsWith(".remap.json") || name.endsWith(".datamap.json"))) {
                    message.addProperty("type", "mapping")
                } else {
                    // A selection may be in another format than its file, so the extension is left out.
                    message.addProperty("name", if (selection == null) name else name.substringBeforeLast('.') + " selection")
                    if (file != null) {
                        val range = selection?.let { document.createRangeMarker(it.selectionStart, it.selectionEnd) }
                        origin = Origin(file, document, range, document.modificationStamp)
                        message.addProperty("canReplace", true)
                    }
                }
                message.addProperty("text", text)
            }
        }
        val tab = RemapperFile.show(project)
        if (message["type"].asString == "load") tab.origin = origin
        tab.send(message)
    }
}
