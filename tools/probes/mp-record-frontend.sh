#!/bin/bash
# Record the American Revolt multiplayer front end on both instances (multiplayer oracle): fresh
# instances (A = IPX server, B = client, NetBIOS loaded), oracle-menu --build dd armed on each while
# INTRO runs (it presses ESC itself, menu-manual.json), then title -> F4 -> team ACCEPT -> MULTI PLAYER
# level ${1:-5} -> ACCEPT on both; each recorder ends at its first mission pass (pass0).
#   bash tools/probes/mp-record-frontend.sh [level] [out-prefix]
cd "$(dirname "$0")/../.."
level=${1:-5}; out=${2:-game/traces/mpfe}
BIN=${DOSBOX_BIN:-/Users/valentin.pletzer/projects/emulator/dosbox-automation/build-debugger-noabort/dosbox_with_debugger}
pkill -f "dosbox_with_debugger.*webserver_port=838[67]"; sleep 2
start() { SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy nohup "$BIN" --noprimaryconf --nolocalconf --set webserver_enabled=true --set webserver_port=$1 --set webserver_require_auth=false --set ipx=true --set keyboard_layout=us > "${TMPDIR:-/tmp}/dosbox-$1.log" 2>&1 & }
clk() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"events\":[{\"type\":\"mouse_move\",\"x_abs\":$2,\"y_abs\":$3},{\"type\":\"mouse_button\",\"button\":\"left\",\"pressed\":true},{\"type\":\"mouse_button\",\"button\":\"left\",\"pressed\":false,\"delay_ms\":100}]}" "http://127.0.0.1:$1/api/v1/input/sequence" > /dev/null; }
key() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"events\":[{\"key\":\"$2\",\"pressed\":true},{\"key\":\"$2\",\"pressed\":false,\"delay_ms\":80}]}" "http://127.0.0.1:$1/api/v1/input/sequence" > /dev/null; }
start 8386; sleep 6
node tools/probes/canonical-boot.mjs --port 8386 --datadisk --ipxnet startserver --netbios > /dev/null
start 8387; sleep 6
node tools/probes/canonical-boot.mjs --port 8387 --datadisk --ipxnet "connect 127.0.0.1" --netbios > /dev/null
sleep 8
DOSBOX_PORT=8386 node tools/oracle-menu.js tools/fixtures/menu-manual.json ${out}-8386 --build dd > "${TMPDIR:-/tmp}/mpfe-8386.log" 2>&1 &
DOSBOX_PORT=8387 node tools/oracle-menu.js tools/fixtures/menu-manual.json ${out}-8387 --build dd > "${TMPDIR:-/tmp}/mpfe-8387.log" 2>&1 &
sleep 90
ly=$((86 + 20 * level))
for P in 8386 8387; do clk $P 320 100; done; sleep 25
for P in 8386 8387; do key $P KBD_f4; done; sleep 30
for P in 8386 8387; do clk $P 70 360; done; sleep 30
for P in 8386 8387; do clk $P 300 $ly; done; sleep 8
for P in 8386 8387; do clk $P 70 360; done
wait
tail -2 "${TMPDIR:-/tmp}"/mpfe-838[67].log
