# Remapper

**[Open the web app](https://nasrij.github.io/remapper/)** or download the plugins from the [latest release](https://github.com/nasrij/remapper/releases/latest).

Restructure JSON, XML, YAML, CSV and Excel data by dragging fields. One engine and one screen, used in three places.

![Dragging address fields into a new object in IntelliJ](apps/intellij/marketplace/drag.gif)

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

## Releases

Everything shares one version: the one in the root `package.json`. It follows semantic versioning: patch for fixes, minor for new features, major for changes that break existing mapping files.

To release, open **Actions > Release > Run workflow** on GitHub and choose patch, minor, major or current. It then:

1. runs all tests and builds the web app and both plugins
2. raises the version, commits it and adds a tag such as `v0.2.0`
3. creates a GitHub release with the VS Code extension, the IntelliJ plugin and the offline page
4. updates the web app on GitHub Pages

To put the website from the latest release online again without a new version, run **Actions > Website**.

If a test or build fails, nothing is released. Every push and pull request also runs the tests and builds.

## Publishing to the marketplaces

**JetBrains:** the first version is uploaded by hand at [plugins.jetbrains.com](https://plugins.jetbrains.com/author/me). After that, tick **Also publish to JetBrains Marketplace** when you run a release. It uses the repository secret `PUBLISH_TOKEN`.

The listing text, tags and pictures are in [`apps/intellij/marketplace`](apps/intellij/marketplace/README.md).

**VS Code:** tick **Also publish to VS Code Marketplace** when you run a release. It needs no secret, but the publisher `nasrij` needs a Trusted Publishing policy at [marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage) for repository `nasrij/remapper` and workflow `release.yml`. The listing text is `apps/vscode/README.md`.

## License

[MIT](LICENSE)
