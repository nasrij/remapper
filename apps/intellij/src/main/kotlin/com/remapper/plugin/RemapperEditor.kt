package com.remapper.plugin

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.ide.ui.LafManager
import com.intellij.ide.ui.LafManagerListener
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.command.WriteCommandAction
import com.intellij.openapi.editor.colors.EditorColorsManager
import com.intellij.openapi.fileChooser.FileChooserFactory
import com.intellij.openapi.fileChooser.FileSaverDescriptor
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.FileEditorState
import com.intellij.openapi.fileTypes.FileTypeManager
import com.intellij.openapi.ide.CopyPasteManager
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.testFramework.LightVirtualFile
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import java.awt.Color
import java.awt.datatransfer.DataFlavor
import java.awt.datatransfer.StringSelection
import java.beans.PropertyChangeListener
import java.util.Base64
import javax.swing.JComponent
import javax.swing.JLabel
import javax.swing.SwingConstants
import javax.swing.UIManager

/** False, instead of an error, when the browser plugin is turned off or missing. */
private fun hasBrowser() = try { JBCefApp.isSupported() } catch (_: LinkageError) { false }

class RemapperEditorProvider : FileEditorProvider, DumbAware {
    override fun accept(project: Project, file: VirtualFile) = file is RemapperFile
    override fun createEditor(project: Project, file: VirtualFile): FileEditor = RemapperEditor(project, file as RemapperFile)
    override fun getEditorTypeId() = "remapper"
    override fun getPolicy() = FileEditorPolicy.HIDE_DEFAULT_EDITOR
}

class RemapperEditor(private val project: Project, private val tab: RemapperFile) : UserDataHolderBase(), FileEditor {
    private val gson = Gson()
    private val browser: JBCefBrowser? = if (hasBrowser()) JBCefBrowser() else null
    private val view: JComponent = browser?.component
        ?: JLabel("Remapper needs the built-in browser. Turn on the plugin \"Web Browser (JCEF)\" in Settings > Plugins and restart.", SwingConstants.CENTER)

    init {
        if (browser != null) {
            Disposer.register(this, browser)
            val query = JBCefJSQuery.create(browser as JBCefBrowserBase)
            Disposer.register(browser, query)
            query.addHandler { json ->
                ApplicationManager.getApplication().invokeLater {
                    if (!project.isDisposed) {
                        try {
                            handle(JsonParser.parseString(json).asJsonObject)
                        } catch (e: Exception) {
                            Messages.showErrorDialog(project, e.message ?: e.toString(), "Remapper")
                        }
                    }
                }
                null
            }
            val html = RemapperEditor::class.java.getResource("/web/index.html")!!.readText()
            val bridge = "<script>window.remapperPost=function(json){${query.inject("json")}}</script>"
            browser.loadHTML(html.replace("<!--bridge-->", bridge))
            ApplicationManager.getApplication().messageBus.connect(this)
                .subscribe(LafManagerListener.TOPIC, object : LafManagerListener {
                    override fun lookAndFeelChanged(source: LafManager) = post(theme())
                })
        }
    }

    private fun post(message: JsonObject) {
        val b = browser ?: return
        b.cefBrowser.executeJavaScript("window.remapperReceive&&window.remapperReceive(${gson.toJson(message)})", "", 0)
    }

    private fun handle(m: JsonObject) {
        fun text(name: String) = m[name]?.asString ?: ""
        when (m["type"].asString) {
            "ready" -> {
                post(theme())
                tab.connect { post(it) }
            }
            "copy" -> CopyPasteManager.getInstance().setContents(StringSelection(text("text")))
            "paste" -> post(JsonObject().apply {
                addProperty("type", "clipboard")
                addProperty("text", CopyPasteManager.getInstance().getContents<String>(DataFlavor.stringFlavor) ?: "")
            })
            "open" -> {
                val extension = text("format")
                val type = FileTypeManager.getInstance().getFileTypeByExtension(extension)
                FileEditorManager.getInstance(project).openFile(LightVirtualFile("Result.$extension", type, lines(text("text"))), true)
            }
            "save" -> save(text("name"), if (m.has("base64")) Base64.getDecoder().decode(text("base64")) else text("text").toByteArray())
            "replace" -> replace(lines(text("text")))
        }
    }

    /** Editor documents only use \n. The file keeps its own line endings when it is saved. */
    private fun lines(text: String) = text.replace("\r\n", "\n")

    private fun save(name: String, bytes: ByteArray) {
        val folder: VirtualFile? = tab.origin?.file?.parent
        val target = FileChooserFactory.getInstance()
            .createSaveFileDialog(FileSaverDescriptor("Save", "Choose where to save the file"), project)
            .save(folder, name) ?: return
        target.file.writeBytes(bytes)
        LocalFileSystem.getInstance().refreshAndFindFileByIoFile(target.file)
    }

    private fun replace(text: String) {
        val o = tab.origin ?: return
        val document = o.document
        check(document.modificationStamp == o.stamp && o.range?.isValid != false) {
            "The original changed after you opened it here. Open it in Remapper again first."
        }
        if (!FileDocumentManager.getInstance().requestWriting(document, project)) return
        WriteCommandAction.runWriteCommandAction(project) {
            val r = o.range
            if (r == null) document.replaceString(0, document.textLength, text)
            else document.replaceString(r.startOffset, r.endOffset, text.trimEnd())
        }
        o.stamp = document.modificationStamp
        FileEditorManager.getInstance(project).openFile(o.file, true)
    }

    /** Passes the editor's colors on, using the same names as VS Code. */
    private fun theme(): JsonObject {
        val scheme = EditorColorsManager.getInstance().globalScheme
        val background = scheme.defaultBackground
        val vars = JsonObject()
        fun color(name: String, c: Color?) { if (c != null) vars.addProperty("--vscode-$name", "#%02x%02x%02x".format(c.red, c.green, c.blue)) }
        color("editor-background", background)
        color("sideBar-background", UIManager.getColor("Panel.background"))
        color("foreground", UIManager.getColor("Label.foreground"))
        // IntelliJ's own gray is hard to read at this size, so quieter text is mixed from the two main colors.
        UIManager.getColor("Label.foreground")?.let { f ->
            fun mix(a: Int, b: Int) = (a * 0.74 + b * 0.26).toInt()
            color("descriptionForeground", Color(mix(f.red, background.red), mix(f.green, background.green), mix(f.blue, background.blue)))
        }
        color("panel-border", UIManager.getColor("Component.borderColor"))
        color("button-background", UIManager.getColor("Button.default.startBackground"))
        color("button-foreground", UIManager.getColor("Button.default.foreground"))
        color("focusBorder", UIManager.getColor("Component.focusColor"))
        color("input-background", UIManager.getColor("TextField.background"))
        UIManager.getFont("Label.font")?.let { vars.addProperty("--vscode-font-family", "\"${it.family}\", system-ui, sans-serif") }
        vars.addProperty("--vscode-editor-font-family", "\"${scheme.editorFontName}\", monospace")
        return JsonObject().apply {
            addProperty("type", "theme")
            addProperty("dark", background.red * 299 + background.green * 587 + background.blue * 114 < 128000)
            add("vars", vars)
        }
    }

    override fun getComponent() = view
    override fun getPreferredFocusedComponent() = view
    override fun getName() = "Remapper"
    override fun getFile(): VirtualFile = tab
    override fun setState(state: FileEditorState) {}
    override fun isModified() = false
    override fun isValid() = true
    override fun addPropertyChangeListener(listener: PropertyChangeListener) {}
    override fun removePropertyChangeListener(listener: PropertyChangeListener) {}
    override fun dispose() = tab.connect(null)
}
