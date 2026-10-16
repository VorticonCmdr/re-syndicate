#!/bin/bash
# After mp-start.sh: title -> F4 MULTIPLAYER GAME -> team ACCEPT -> MULTI PLAYER level ${1:-1} -> ACCEPT on
# both instances, then wait until both mission pass counters ([0x2219BC], DD x21813c) run.
cd "$(dirname "$0")/../.."
clk() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"events\":[{\"type\":\"mouse_move\",\"x_abs\":$2,\"y_abs\":$3},{\"type\":\"mouse_button\",\"button\":\"left\",\"pressed\":true},{\"type\":\"mouse_button\",\"button\":\"left\",\"pressed\":false,\"delay_ms\":100}]}" "http://127.0.0.1:$1/api/v1/input/sequence" > /dev/null; }
key() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"events\":[{\"key\":\"$2\",\"pressed\":true},{\"key\":\"$2\",\"pressed\":false,\"delay_ms\":80}]}" "http://127.0.0.1:$1/api/v1/input/sequence" > /dev/null; }
level=${1:-1}; ly=$((86 + 20 * level))
for P in 8386 8387; do clk $P 320 100; done; sleep 20
for P in 8386 8387; do key $P KBD_f4; done; sleep 25
for P in 8386 8387; do clk $P 70 360; done; sleep 25
for P in 8386 8387; do clk $P 300 $ly; done; sleep 5
for P in 8386 8387; do clk $P 70 360; done
pass() { node -e "fetch('http://127.0.0.1:$1/api/v1/memory/'+0x2219bc+'/2').then(r=>r.arrayBuffer()).then(b=>process.stdout.write(String(new DataView(b).getUint16(0,true))))"; }
for i in $(seq 1 120); do a=$(pass 8386); b=$(pass 8387); [ "$a" -gt 3 ] && [ "$b" -gt 3 ] && { echo "both in mission (passes $a/$b)"; exit 0; }; sleep 10; done
echo "timeout waiting for the mission"; exit 1
