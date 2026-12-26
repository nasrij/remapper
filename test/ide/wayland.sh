#!/usr/bin/env bash
# Opens Remapper on a virtual scaled Wayland screen, and checks that it fills its tab. See WaylandBrowserFix.kt.
# Usage: SCALE=2 wayland.sh <plugin zip> <name for the pictures>
set -u
cd "$(dirname "$0")/../.."
zip=$(realpath "$1") name=$2 work=/tmp/wl-$2
export OUT="$PWD/dist/ide" XDG_RUNTIME_DIR=/tmp/xdg-$2 WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
unset DISPLAY
mkdir -p "$OUT" "$work/plugins" "$work/config/options" /tmp/demo-shop "$XDG_RUNTIME_DIR"; chmod 700 "$XDG_RUNTIME_DIR"
node test/ide/samples.mjs /tmp/demo-shop
size=$(node -p "[1440, 912].map((n) => n * $SCALE).join('x')")
cat > "$work/sway" <<X
xwayland disable
output HEADLESS-1 resolution $size scale $SCALE
default_border none
X
sway -c "$work/sway" > "$OUT/$name-sway.log" 2>&1 &
sleep 4
export XDG_SESSION_TYPE=wayland WAYLAND_DISPLAY=$(basename "$(ls "$XDG_RUNTIME_DIR"/wayland-? | head -1)")
unzip -q "$zip" -d "$work/plugins"
printf 'idea.%s.path=%s\n' config "$work/config" system "$work/system" plugins "$work/plugins" log "$work/log" > "$work/idea.properties"
echo '<application />' > "$work/config/options/other.xml"
# Ctrl+Shift+A opens Remapper directly: the search pop-up does not take simulated typing on Wayland.
mkdir -p "$work/config/keymaps" "$work/config/options/linux"
echo '<keymap version="1" name="Tour" parent="$default"><action id="GotoAction" /><action id="Remapper.OpenWith"><keyboard-shortcut first-keystroke="shift control A" /></action></keymap>' > "$work/config/keymaps/Tour.xml"
echo '<application><component name="KeymapManager"><active_keymap name="Tour" /></component></application>' | tee "$work/config/options/keymap.xml" > "$work/config/options/linux/keymap.xml"
cat > "$work/vmoptions" <<'X'
-Didea.initially.ask.config=never
-Xmx2g
-Dawt.toolkit.name=WLToolkit
-Djb.consents.confirmation.enabled=false
-Djb.privacy.policy.text=<!--999.999-->
-Didea.trust.all.projects=true
-Dide.show.tips.on.startup.default.value=false
-Dide.browser.jcef.debug.port=9222
-Dide.browser.jcef.sandbox.enable=false
-Dide.browser.jcef.log.level=info
X
IDEA_PROPERTIES="$work/idea.properties" IDEA_VM_OPTIONS="$work/vmoptions" "$IDE_HOME/bin/idea.sh" /tmp/demo-shop /tmp/demo-shop/shop.yml > "$OUT/$name-ide.log" 2>&1 &
sleep 110; grim "$OUT/$name-1-started.png"
export SWAYSOCK=$(ls "$XDG_RUNTIME_DIR"/sway-ipc.*.sock | head -1)
# Click in the editor. The pause gives IntelliJ time to notice the new virtual keyboard.
swaymsg seat - cursor set 800 480; wlrctl pointer click left; sleep 1; grim "$OUT/$name-clicked.png"
wtype -s 1000 -M ctrl -M shift -s 100 -k a -s 100 -m shift -m ctrl; sleep 4; grim "$OUT/$name-key.png"; sleep 16
grim "$OUT/$name-2-remapper.png"
grep -E "toolkit:|JCEF has been started|chromium args|JBUIScale - System" -i "$work/log/idea.log" | cut -c1-900
node -e '
(async()=>{const p=(await (await fetch("http://127.0.0.1:9222/json")).json()).filter(p=>p.type==="page");for(const t of p){const s=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>s.onopen=r);s.onmessage=e=>{console.log("page",JSON.parse(e.data).result?.result?.value);s.close()};s.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:"JSON.stringify([innerWidth,innerHeight,devicePixelRatio,!!document.querySelector(\".app\")])"}}))}})()' || true
cp "$work/log/idea.log" "$OUT/$name-idea.log"; for f in "$work"/log/jcef*.log; do cp "$f" "$OUT/$name-$(basename "$f" | sed "s/_[0-9]*//")"; done
pkill -f "$work" ; sleep 3; swaymsg exit 2> /dev/null; sleep 2
