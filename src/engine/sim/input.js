// Mouse input: MAIN's INT 33h user callback 0x1DF2C0 ([STATIC] disassembly),
// event-decoding half 0x1DF2C6..0x1DF392. The driver calls it with the event
// mask in AX, buttons in BX and the position in CX/DX. The second half
// (0x1DF392..0x1DF469) runs only when the tick flag [0x214B64] is set and
// redraws the cursor through VGA routines (presentation, not ported here).
export function mouseEvent(machine, { mask, x, y }) {
  machine.view.setUint32(machine.offset(machine.g.x211f74, 4), mask >>> 0, true); // 0x1DF2C8 (EAX)
  machine.setU16(machine.g.x2093c0, x & 0xffff); // 0x1DF2CD
  machine.setU16(machine.g.x2093c2, y & 0xffff); // 0x1DF2D4
  if (machine.u16(machine.g.x2093c0) > 0x27e) machine.setU16(machine.g.x2093c0, 0x27e); // 0x1DF2DB..0x1DF2E6
  if (machine.u16(machine.g.x2093c2) > 0x18e) machine.setU16(machine.g.x2093c2, 0x18e); // 0x1DF2EF..0x1DF2FA
  const m = machine.u8(machine.g.x211f74);
  if (m & 2) {
    // left press 0x1DF303..0x1DF333: latch click position once
    if (machine.u8(machine.g.x214b71) === 0 && machine.u8(machine.g.x214b6f) === 0) {
      machine.setU8(machine.g.x214b6f, 1);
      machine.setU16(machine.g.x214b52, x & 0xffff); // unclamped CX
      machine.setU16(machine.g.x214b54, y & 0xffff);
    }
    machine.setU8(machine.g.x214b71, 1);
  }
  if (m & 4) machine.setU8(machine.g.x214b71, 0); // left release 0x1DF33A..0x1DF345
  if (m & 8) {
    // right press 0x1DF34B..0x1DF37B
    if (machine.u8(machine.g.x214b70) === 0 && machine.u8(machine.g.x214b6e) === 0) {
      machine.setU8(machine.g.x214b6e, 1);
      machine.setU16(machine.g.x214b52, x & 0xffff);
      machine.setU16(machine.g.x214b54, y & 0xffff);
    }
    machine.setU8(machine.g.x214b70, 1);
  }
  if (m & 0x10) machine.setU8(machine.g.x214b70, 0); // right release 0x1DF382..0x1DF38D
}
