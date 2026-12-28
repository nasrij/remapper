#!/usr/bin/env bash
# Installs the finished extension in a real VS Code on a virtual screen and operates it.
set -u
cd "$(dirname "$0")/../.."
export OUT="$PWD/dist/vscode" DISPLAY=:98 WORK=/tmp/vscode-$VSCODE
mkdir -p "$OUT" "$WORK/app" "$WORK/user/User" /tmp/demo-code
Xvfb :98 -screen 0 1440x912x24 > /dev/null 2>&1 &
sleep 2; openbox > /dev/null 2>&1 &
node test/ide/samples.mjs /tmp/demo-code
curl --silent --show-error --fail --location "https://update.code.visualstudio.com/$VSCODE/linux-x64/stable" | tar -xz -C "$WORK/app" --strip-components=1 || exit 1
echo '{"workbench.startupEditor":"none","telemetry.telemetryLevel":"off","update.mode":"none","security.workspace.trust.enabled":false,"extensions.ignoreRecommendations":true,"chat.disableAIFeatures":true,"workbench.secondarySideBar.defaultVisibility":"hidden","window.dialogStyle":"custom"}' > "$WORK/user/User/settings.json"
"$WORK/app/bin/code" --no-sandbox --user-data-dir "$WORK/user" --extensions-dir "$WORK/ext" --install-extension dist/remapper.vsix || exit 1
"$WORK/app/code" --no-sandbox --disable-gpu --remote-debugging-port=9333 --user-data-dir "$WORK/user" --extensions-dir "$WORK/ext" --skip-welcome --skip-release-notes --disable-workspace-trust /tmp/demo-code > "$OUT/code.log" 2>&1 &
node test/vscode/tour.mjs; code=$?
import -window root "$OUT/last.png"
exit $code
