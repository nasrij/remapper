# JetBrains Marketplace listing

The name, description, logo, "what's new" link and maker come from the plugin itself. The rest is filled in once on the plugin's own page, after logging in at [plugins.jetbrains.com](https://plugins.jetbrains.com/author/me).

## General Information

- **Tags:** Code Tools, Formatting. Add XML, JSON or YAML if the list offers them.
- **License:** MIT, https://github.com/nasrij/remapper/blob/main/LICENSE

## Media

Upload in this order. The first one is the most visible. All are 1440 x 912, except the animation (1200 x 760, same shape).

1. `1-drag-fields.png`
2. `drag.gif`
3. `2-right-click.png`
4. `3-group.png`
5. `4-formula.png`

The pictures come from the plugin running in IntelliJ IDEA 2025.2. To make new ones, run the workflow **Try in IntelliJ** and copy them from the branch `ide-pictures-2025.2`.

## Getting started

```html
<ol>
  <li><b>Open your data.</b> Right-click a JSON, XML, YAML, CSV or Excel file, or selected text in the editor, and choose <b>Open in Remapper</b>.</li>
  <li><b>Drag fields</b> from <b>Input</b> to <b>Output structure</b>. Use <b>Object</b> to add a group, then drop fields on it to nest them. Drop a field on another field to join the two.</li>
  <li><b>Click any part of the output</b> to rename it, change its type, use a formula, or filter, sort and group a list.</li>
  <li><b>Choose the output format</b> under <b>Result</b>. Then copy it, save it, open it in a new tab or replace the original.</li>
  <li><b>Save mapping</b> keeps the structure as a small file, so you can use it again on other data.</li>
</ol>
<p>To start without a file, choose <b>Tools | Remapper</b> and paste your data.</p>
```

## Contacts and resources

- **Source code:** https://github.com/nasrij/remapper
- **Issue tracker:** https://github.com/nasrij/remapper/issues
- **Documentation:** https://github.com/nasrij/remapper#readme
