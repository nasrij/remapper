#!/usr/bin/env bash
# Starts a real IntelliJ on a virtual screen, opens Remapper and operates it with real mouse and keyboard input.
set -u
cd "$(dirname "$0")/../.."
export OUT="$PWD/dist/ide" DISPLAY=:99
mkdir -p "$OUT" /tmp/demo-shop ~/.config/openbox
Xvfb :99 -screen 0 1440x912x24 > /dev/null 2>&1 &
sleep 2
cat > ~/.config/openbox/rc.xml <<'X'
<openbox_config xmlns="http://openbox.org/3.4/rc"><applications><application type="normal"><decor>no</decor><maximized>yes</maximized></application></applications></openbox_config>
X
openbox > /dev/null 2>&1 &
node test/ide/samples.mjs /tmp/demo-shop
# The official IDE with the finished plugin, in empty folders, without first-start questions.
work=/tmp/ide-$TOUR_IDE
mkdir -p "$work/ide" "$work/plugins"
# Up to 2025.2 there was a free edition called ideaIC. Since 2025.3 there is one download.
for name in ideaIC idea ideaIU; do
  curl --silent --show-error --fail --location -o "$work/ide.tar.gz" "https://download.jetbrains.com/idea/$name-$TOUR_IDE.tar.gz" && break
done
tar -xzf "$work/ide.tar.gz" -C "$work/ide" --strip-components=1 || exit 1
rm "$work/ide.tar.gz"
unzip -q apps/intellij/build/distributions/*.zip -d "$work/plugins"
printf 'idea.%s.path=%s\n' config "$work/config" system "$work/system" plugins "$work/plugins" log "$work/log" > "$work/idea.properties"
mkdir -p "$work/config/options"
# An existing settings folder skips the question to import settings.
echo '<application />' > "$work/config/options/other.xml"
cat > "$work/vmoptions" <<'X'
-Didea.initially.ask.config=never
-Xmx2g
-Djb.consents.confirmation.enabled=false
-Djb.privacy.policy.text=<!--999.999-->
-Didea.trust.all.projects=true
-Dide.show.tips.on.startup.default.value=false
-Dide.experimental.ui=true
-Dide.browser.jcef.debug.port=9222
-Dide.browser.jcef.sandbox.enable=false
X
# This version only lets a script read the built-in browser in internal mode.
case "$TOUR_IDE" in 2024.1*) echo "-Didea.is.internal=true" >> "$work/vmoptions" ;; esac
IDEA_PROPERTIES="$work/idea.properties" IDEA_VM_OPTIONS="$work/vmoptions" "$work/ide/bin/idea.sh" /tmp/demo-shop > "$OUT/ide.log" 2>&1 &
node test/ide/tour.mjs
code=$?
import -window root "$OUT/last.png"
if [ -f "$OUT/drag.mkv" ]; then
  ffmpeg -loglevel error -y -i "$OUT/drag.mkv" -vf "setpts=0.9*PTS,fps=8,scale=1200:760:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" "$OUT/drag.gif"
  rm "$OUT/drag.mkv"; ls -la "$OUT/drag.gif"
fi
cp "$work/log/idea.log" "$OUT/"
grep -nE "Remapper|remapper|ERROR|SEVERE" "$OUT/idea.log" | cut -c1-300 | tail -40
exit $code
