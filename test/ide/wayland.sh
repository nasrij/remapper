#!/usr/bin/env bash
# Opens Remapper on a virtual Wayland screen at 200%, and checks that it fills its tab. See WaylandBrowserFix.kt.
# Usage: wayland.sh <plugin zip> <name for the pictures>
set -u
cd "$(dirname "$0")/../.."
zip=$(realpath "$1") name=$2 work=/tmp/wl-$2
export OUT="$PWD/dist/ide" XDG_RUNTIME_DIR=/tmp/xdg-$2 WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
unset DISPLAY
mkdir -p "$OUT" "$work/plugins" "$work/config/options" /tmp/demo-shop "$XDG_RUNTIME_DIR"; chmod 700 "$XDG_RUNTIME_DIR"
node test/ide/samples.mjs /tmp/demo-shop
cat > "$work/sway" <<'X'
xwayland disable
output HEADLESS-1 resolution 2880x1824 scale 2
default_border none
X
sway -c "$work/sway" > "$OUT/$name-sway.log" 2>&1 &
sleep 4
export WAYLAND_DISPLAY=$(basename "$(ls "$XDG_RUNTIME_DIR"/wayland-? | head -1)")
unzip -q "$zip" -d "$work/plugins"
printf 'idea.%s.path=%s\n' config "$work/config" system "$work/system" plugins "$work/plugins" log "$work/log" > "$work/idea.properties"
echo '<application />' > "$work/config/options/other.xml"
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
X
IDEA_PROPERTIES="$work/idea.properties" IDEA_VM_OPTIONS="$work/vmoptions" "$IDE_HOME/bin/idea.sh" /tmp/demo-shop /tmp/demo-shop/shop.yml > "$OUT/$name-ide.log" 2>&1 &
sleep 110; grim "$OUT/$name-1-started.png"
wtype -M ctrl -M shift -k a -m shift -m ctrl; sleep 2; wtype -d 40 "Open in Remapper"; sleep 3; grim "$OUT/$name-2-action.png"; wtype -k Return; sleep 12
grim "$OUT/$name-3-remapper.png"
grep -E "toolkit:|JCEF has been started|chromium args|JBUIScale - System" -i "$work/log/idea.log" | cut -c1-900
node -e '
(async()=>{const p=(await (await fetch("http://127.0.0.1:9222/json")).json()).filter(p=>p.type==="page");for(const t of p){const s=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>s.onopen=r);s.onmessage=e=>{console.log("page",JSON.parse(e.data).result?.result?.value);s.close()};s.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:"JSON.stringify([innerWidth,innerHeight,devicePixelRatio,!!document.querySelector(\".app\")])"}}))}})()' || true
cp "$work/log/idea.log" "$OUT/$name-idea.log"
pkill -f "$work" ; sleep 3; swaymsg exit 2> /dev/null; sleep 2
