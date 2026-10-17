#!/bin/bash
# Coverage sweep (no oracle): every country of both builds, headless with aimed fire at peds, enemy
# agents, vehicles and map objects (tools/inputs/aim-fire.js, AIM_OBJ/AIM_EXTRA/AIM_ENEMY_AGENTS), for
# `passes` passes per seed; prints each run's end (still in the mission, mission exit, or the first
# Unported/Error). Exit status 1 if any run hit an unported path.
#   bash tools/sweep-missions.sh [passes] [seeds...]
cd "$(dirname "$0")/.."
passes=${1:-600}; shift; seeds=${*:-5 11}; bad=0
for b in base dd; do for seed in $seeds; do for c in $(seq 0 49); do
  B=""; [ $b = dd ] && B="--build dd"
  r=$(AIM_OBJ=1 AIM_EXTRA=1 AIM_ENEMY_AGENTS=1 node tools/aim-headless.js $c $passes tools/inputs/aim-fire.js --seed $seed $B 2>&1 | grep -m1 "Unported\|Error\|country" | cut -c1-200)
  echo "$b seed $seed country $c | $r"
  case "$r" in *"phase pass"*|*"phase missionExit"*) ;; *) bad=1 ;; esac
done; done; done
exit $bad
