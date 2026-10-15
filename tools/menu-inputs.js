// Extract the environment inputs of an oracle-menu recording into a fixture
// for `tools/replay-menu.js --chain --inputs <file>`: values the original took
// from DOS, the Watcom heap and the event timing (not engine logic), keyed by
// the seq of the segment's source dump, in the format of menu1-inputs.js.
//   node tools/menu-inputs.js game/traces/menu2 > game/traces/menu2/inputs.json
// The extraction is tools/lib/menu-inputs.js (also used by tools/check-runtime.js).
import { menuInputs } from "./lib/menu-inputs.js";
console.log(JSON.stringify(await menuInputs(process.argv[2]), null, 1));
