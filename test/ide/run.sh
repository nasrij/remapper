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
(cd apps/intellij && REMAPPER_TOUR=/tmp/demo-shop ./gradlew runTour > "$OUT/ide.log" 2>&1) &
node test/ide/tour.mjs
code=$?
import -window root "$OUT/last.png"
if [ -f "$OUT/drag.mkv" ]; then
  ffmpeg -loglevel error -y -i "$OUT/drag.mkv" -vf "setpts=0.62*PTS,fps=9,scale=1200:760:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" "$OUT/drag.gif"
  rm "$OUT/drag.mkv"; ls -la "$OUT/drag.gif"
fi
find apps/intellij/build -name idea.log -exec cp {} "$OUT/" \;
grep -nE "Remapper|remapper|ERROR|SEVERE" "$OUT/idea.log" | cut -c1-300 | tail -40
exit $code
