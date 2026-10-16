#!/bin/bash
# Multiplayer oracle: two fresh dosbox-automation instances with IPX (REST 8386 = A, IPX server;
# 8387 = B, client), Novell NetBIOS (game/netbios.exe) loaded in both, American Revolt MAIN started,
# intro skipped. A must be up before B connects (B's IPX tunnel binds to A's server at IPXNET CONNECT).
#   bash tools/probes/mp-start.sh
cd "$(dirname "$0")/../.."
BIN=${DOSBOX_BIN:-/Users/valentin.pletzer/projects/emulator/dosbox-automation/build-debugger-noabort/dosbox_with_debugger}
pkill -f "dosbox_with_debugger.*webserver_port=838[67]" ; sleep 2
start() { SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy nohup "$BIN" --noprimaryconf --nolocalconf --set webserver_enabled=true --set webserver_port=$1 --set webserver_require_auth=false --set ipx=true --set keyboard_layout=us > "${TMPDIR:-/tmp}/dosbox-$1.log" 2>&1 & }
key() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"events\":[{\"key\":\"$2\",\"pressed\":true},{\"key\":\"$2\",\"pressed\":false,\"delay_ms\":80}]}" "http://127.0.0.1:$1/api/v1/input/sequence" > /dev/null; }
start 8386; sleep 6
node tools/probes/canonical-boot.mjs --port 8386 --datadisk --ipxnet startserver --netbios > /dev/null
start 8387; sleep 6
node tools/probes/canonical-boot.mjs --port 8387 --datadisk --ipxnet "connect 127.0.0.1" --netbios > /dev/null
sleep 60
# the intro takes ESC only once it runs: keep pressing for about a minute
for i in 1 2 3 4 5 6; do key 8386 KBD_esc; key 8387 KBD_esc; sleep 10; done
sleep 10
grep -h "IPXSERVER: Connect\|IPX: Connected" "${TMPDIR:-/tmp}"/dosbox-838[67].log
