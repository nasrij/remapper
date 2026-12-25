# Remapper

Restructure JSON, XML, YAML, CSV and Excel data by dragging fields. One engine and one screen, used in three places.

| Folder | What it is |
|---|---|
| `packages/engine` | Reads formats, applies mappings, runs formulas, writes output. No screen code. |
| `packages/ui` | The three-panel screen (Preact). `host.ts` is the only part that knows where it runs. |
| `apps/web` | Web page |
| `apps/vscode` | VS Code extension |
| `apps/intellij` | IntelliJ plugin (Kotlin) |

## Commands

    npm ci
    npm test                 # engine tests
    npm run test:screen      # drags and clicks in Chrome (set CHROME if it is not found)
    npm run build            # web page, VS Code files and the screen for IntelliJ
    npm run package:vscode   # makes dist/remapper.vsix
    cd apps/intellij && ./gradlew buildPlugin

After a change to the screen, run `npm run build` before building either plugin.

## Mapping files

`*.remap.json` files hold the structure, formulas and format settings, never the data. Ids are left out and the order is fixed, so they are easy to compare in Git.

## Publishing

Replace `your-publisher-id` in `apps/vscode/package.json` and `Your name` in `apps/intellij/src/main/resources/META-INF/plugin.xml`, and choose a license.
