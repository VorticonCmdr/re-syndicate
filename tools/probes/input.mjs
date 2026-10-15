// Probe: send input to the running dosbox-automation instance.
//   node tools/probes/input.mjs click [x y] [right] | key KBD_name | type "TEXT" | shot <file.png>
const api = "http://127.0.0.1:8386/api/v1";
const post = (p, b) => fetch(api + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.text());
const [cmd, ...a] = process.argv.slice(2);
if (cmd === "click") {
  const button = a.includes("right") ? "right" : "left";
  const xy = a.filter((v) => /^\d+$/.test(v)).map(Number);
  const ev = xy.length ? [{ type: "mouse_move", x_abs: xy[0], y_abs: xy[1] }] : [];
  ev.push({ type: "mouse_button", button, pressed: true, delay_ms: xy.length ? 400 : 0 }, { type: "mouse_button", button, pressed: false, delay_ms: 400 });
  console.log(await post("/input/sequence", { events: ev }));
} else if (cmd === "key") console.log(await post("/input/sequence", { events: [{ key: a[0], pressed: true }, { key: a[0], pressed: false, delay_ms: 200 }] }));
else if (cmd === "type") console.log(await post("/input/type", { text: a.join(" "), cps: 5 }));
else if (cmd === "shot") { const { writeFile } = await import("node:fs/promises"); await writeFile(a[0], new Uint8Array(await (await fetch(api + "/video/frame?format=png")).arrayBuffer())); console.log("saved"); }
