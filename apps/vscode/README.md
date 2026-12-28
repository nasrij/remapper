# Remapper

Restructure JSON, XML, YAML, CSV and Excel data by dragging fields into the shape you want.

![Dragging address fields into a new object](https://raw.githubusercontent.com/nasrij/remapper/main/apps/vscode/marketplace/1-drag-fields.png)

## How to use it

1. Right-click a file, or text in an editor, and choose **Open in Remapper**. With text selected, only the selection is used. Or click **Paste** to use data from the clipboard, including cells copied from Excel.
2. Drag fields from **Input** to **Output structure**. Drop a field on an object or list to put it inside, or on another field to join the two.
3. Click a part of the output to rename it, change its type, use a formula, or filter, sort and group a list.
4. Choose the output format. Then open the result in a new tab, copy it, save it or replace the original.

![Grouping a CSV file by city and showing it as YAML](https://raw.githubusercontent.com/nasrij/remapper/main/apps/vscode/marketplace/2-group.png)

**Save mapping** writes a `.remap.json` file. Open that file in Remapper to use it again on other data.

## Your data stays with you

Everything runs inside VS Code. The extension makes no network requests.

There is also a [web version](https://nasrij.github.io/remapper/) and a plugin for JetBrains editors. Found a problem? [Report it here](https://github.com/nasrij/remapper/issues).
