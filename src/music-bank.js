import { defaultInstrument, decodeOperator } from "libadlmidi-js/structs";
import { timbres } from "./decoders/audio.js";
import { signed } from "./decoders/binary.js";
export function installBank(core, bytes) {
  for (const row of timbres(bytes)) {
    const b = row.data,
      inst = defaultInstrument();
    inst.isBlank = false;
    inst.noteOffset1 = row.bank === 127 ? 0 : signed(b[2]);
    inst.percussionKey = row.bank === 127 ? b[2] : 0;
    inst.operators[0] = decodeOperator(b.subarray(3, 8));
    inst.operators[1] = decodeOperator(b.subarray(9, 14));
    inst.feedback1 = (b[8] >> 1) & 7;
    inst.connection1 = b[8] & 1;
    inst.delayOnMs = 1000;
    inst.delayOffMs = 500;
    if (row.length === 25) {
      inst.is4op = true;
      inst.operators[2] = decodeOperator(b.subarray(14, 19));
      inst.operators[3] = decodeOperator(b.subarray(20, 25));
      inst.feedback2 = (b[19] >> 1) & 7;
      inst.connection2 = b[19] & 1;
    }
    if (
      !core.setInstrument(
        {
          percussive: row.bank === 127 ? 1 : 0,
          msb: row.bank === 127 ? 0 : row.bank,
          lsb: 0,
        },
        row.program,
        inst,
      )
    )
      throw new Error("Could not install original AIL instrument");
  }
}
