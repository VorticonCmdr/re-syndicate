import "./style.css";
import { Disc, DirectoryAssets, family } from "./disc.js";
import {
  palette,
  rgba,
  table,
  sprite,
  tiles,
  map,
  font,
  lbm,
  animations,
  frameElements,
} from "./decoders/graphics.js";
import { Flic } from "./decoders/flic.js";
import { soundTable, voc, wav, timbres } from "./decoders/audio.js";
import { ascii, u16 } from "./decoders/binary.js";
const $ = (id) => document.getElementById(id);
let source,
  selected,
  category = "All",
  selection = 0,
  cleanups = [],
  original,
  decoded;
const categories = [
  "All",
  "World",
  "Sprites",
  "Fonts",
  "Images",
  "Palettes",
  "Movies",
  "Sound",
  "Music",
  "Text",
  "Other",
];
function el(tag, content, className) {
  const n = document.createElement(tag);
  if (content !== undefined) n.textContent = content;
  if (className) n.className = className;
  return n;
}
function button(label, action) {
  const n = el("button", label);
  n.onclick = action;
  return n;
}
function note(value, parent = $("preview")) {
  parent.append(el("p", value, "note"));
}
function size(n) {
  return n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;
}
function status(message, error = false) {
  $("status").textContent = message;
  $("status").className = "visible" + (error ? " error" : "");
}
function clearStatus() {
  $("status").className = "";
}
function cleanup() {
  for (const fn of cleanups) fn();
  cleanups = [];
}
function objectUrl(bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  cleanups.push(() => URL.revokeObjectURL(url));
  return url;
}
function download(bytes, name, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = el("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function controls() {
  const n = el("div", undefined, "controls");
  $("preview").append(n);
  return n;
}
function number(label, value, min, max, callback, parent) {
  const wrap = el("label", label),
    input = el("input");
  input.type = "number";
  input.min = min;
  input.max = max;
  input.value = value;
  input.oninput = () => {
    input.value = Math.max(
      min,
      Math.min(max, Math.floor(Number(input.value)) || 0),
    );
    callback(Number(input.value));
  };
  wrap.append(input);
  parent.append(wrap);
  return input;
}
function stage() {
  const n = el("div", undefined, "canvas-stage");
  $("preview").append(n);
  return n;
}
function canvas(image, colors) {
  const n = el("canvas");
  n.width = image.width || 1;
  n.height = image.height || 1;
  if (image.width && image.height)
    n.getContext("2d").putImageData(
      new ImageData(rgba(image, colors), image.width, image.height),
      0,
      0,
    );
  return n;
}
function defaultColors() {
  const c = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) c.set([i, i, i, 255], i * 4);
  return c;
}
async function colorControl(dir, menu, parent, callback) {
  const options = source.entries.filter(
    (e) =>
      e.path.startsWith(dir) &&
      !e.path.slice(dir.length).includes("/") &&
      /^(?:HPAL|HPALETTE)|\.PAL$/.test(e.name),
  );
  const wrap = el("label", "Palette"),
    select = el("select");
  for (const entry of options) {
    const op = el("option", entry.name);
    op.value = entry.path;
    select.append(op);
  }
  const fallback = el("option", "Grayscale");
  fallback.value = "";
  select.append(fallback);
  const preferred =
    options.find((e) => e.name === (menu ? "MSELECT.PAL" : "HPAL01.DAT")) ||
    options[0];
  select.value = preferred?.path || "";
  wrap.append(select);
  parent.append(wrap);
  let revision = 0;
  const update = async () => {
    const r = ++revision;
    try {
      const colors = select.value
        ? palette(await source.get(select.value))
        : defaultColors();
      if (r === revision && select.isConnected) callback(colors);
    } catch (e) {
      status(e.message, true);
    }
  };
  select.onchange = update;
  await update();
}
function rasterTools(parent, redraw) {
  const s = el("select");
  for (const z of [1, 2, 3, 4]) {
    const o = el("option", `${z}× pixels`);
    o.value = z;
    s.append(o);
  }
  s.value = 2;
  s.onchange = () => redraw(Number(s.value));
  parent.append(s);
  return s;
}
function setSource(next) {
  selection++;
  cleanup();
  source = next;
  selected = null;
  category = "All";
  $("search").value = "";
  $("asset").hidden = true;
  $("welcome").hidden = false;
  $("source-name").textContent = next.name;
  $("source-detail").textContent =
    `${next.entries.length.toLocaleString()} original files · loaded in this browser`;
  $("file-count").textContent = `${next.entries.length} files`;
  $("profile").replaceChildren();
  const profiles = [
    ["", "All disc files"],
    ["SYNDICAT/DATA/", "Syndicate"],
    ["DATADISK/DATA/", "American Revolt"],
    ["SB16/SYNDICAT/DATA/", "Syndicate · SB16"],
    ["SB16/DATADISK/DATA/", "American Revolt · SB16"],
    ["DATA/", "CD launcher"],
    ["SB16/DATA/", "SB16 launcher"],
  ];
  for (const [path, label] of profiles)
    if (!path || next.entries.some((e) => e.path.startsWith(path))) {
      const o = el("option", label);
      o.value = path;
      $("profile").append(o);
    }
  $("profile").value = next.has("SYNDICAT/DATA/HBLK01.DAT")
    ? "SYNDICAT/DATA/"
    : "";
  renderList();
  clearStatus();
}
function renderList() {
  if (!source) return;
  const profile = $("profile").value,
    query = $("search").value.toUpperCase();
  const entries = source.entries.filter(
    (e) => e.path.startsWith(profile) && (!query || e.path.includes(query)),
  );
  $("categories").replaceChildren();
  for (const c of categories) {
    const count = entries.filter(
      (e) => c === "All" || family(e.path) === c,
    ).length;
    const b = button(c, () => {
      category = c;
      renderList();
    });
    b.append(el("span", count));
    b.className = category === c ? "active" : "";
    $("categories").append(b);
  }
  const filtered = entries.filter(
    (e) => category === "All" || family(e.path) === category,
  );
  $("files").replaceChildren();
  $("file-count").textContent =
    `${filtered.length} / ${source.entries.length} files`;
  const frag = document.createDocumentFragment();
  for (const entry of filtered) {
    const b = button("", () => open(entry));
    b.className = "file-row" + (selected?.path === entry.path ? " active" : "");
    b.dataset.path = entry.path;
    b.setAttribute("role", "listitem");
    b.title = entry.path;
    const label = el("span", entry.name);
    if (!profile)
      label.append(
        el("span", entry.path.slice(0, -entry.name.length - 1), "parent"),
      );
    b.append(label, el("small", size(entry.size)));
    frag.append(b);
  }
  if (!filtered.length)
    frag.append(el("p", "No matching assets.", "empty-list"));
  $("files").append(frag);
}
function hex(bytes, limit = 16384) {
  const lines = [];
  for (let p = 0; p < Math.min(bytes.length, limit); p += 16) {
    const row = bytes.subarray(p, p + 16);
    lines.push(
      p.toString(16).padStart(8, "0") +
        "  " +
        [...row]
          .map((n) => n.toString(16).padStart(2, "0"))
          .join(" ")
          .padEnd(47, " ") +
        "  " +
        [...row]
          .map((n) => (n >= 32 && n < 127 ? String.fromCharCode(n) : "."))
          .join(""),
    );
  }
  if (bytes.length > limit)
    lines.push(
      `\nShowing first ${size(limit)} of ${size(bytes.length)}. Save decoded to inspect the complete file.`,
    );
  return lines.join("\n");
}
function tab(bytesView) {
  $("preview").hidden = bytesView;
  $("hex").hidden = !bytesView;
  $("preview-tab").setAttribute("aria-selected", String(!bytesView));
  $("bytes-tab").setAttribute("aria-selected", String(bytesView));
}
async function open(entry) {
  const ticket = ++selection;
  cleanup();
  selected = entry;
  renderList();
  $("welcome").hidden = true;
  $("asset").hidden = false;
  $("preview").replaceChildren();
  $("metadata").replaceChildren();
  tab(false);
  status(`Reading ${entry.name}…`);
  $("asset-kind").textContent = family(entry.path);
  $("asset-name").textContent = entry.name;
  $("asset-path").textContent = entry.path;
  original = decoded = null;
  $("download").disabled = $("download-decoded").disabled = true;
  try {
    const [raw, bytes] = await Promise.all([
      source.raw(entry.path),
      source.get(entry.path),
    ]);
    if (ticket !== selection) return;
    original = raw;
    decoded = bytes;
    for (const [label, value] of [
      ["STORED", size(raw.length)],
      ["DECODED", size(bytes.length)],
      [
        "ENCODING",
        raw[0] === 82 && raw[1] === 78 && raw[2] === 67 && raw[3] === 1
          ? "RNC · method 1"
          : "Original",
      ],
    ]) {
      const item = el("span", label);
      item.append(el("b", value));
      $("metadata").append(item);
    }
    $("hex").textContent = hex(bytes);
    $("download").disabled = $("download-decoded").disabled = false;
    await preview(entry, bytes, ticket);
    if (ticket === selection) clearStatus();
  } catch (e) {
    if (ticket !== selection) return;
    note(`Preview could not be decoded: ${e.message}`);
    status(e.message, true);
  }
}
async function preview(entry, bytes, ticket) {
  const name = entry.name,
    dir = entry.path.slice(0, -name.length);
  if (bytes.length >= 12 && bytes[4] === 18 && bytes[5] === 175)
    return movieView(bytes);
  if (/^(?:HSPR|HPOINTER|MSPR|MFNT).*\.(DAT|TAB)$/.test(name))
    return spriteView(entry, dir, ticket);
  if (/^HBLK/.test(name))
    return atlasView(
      tiles(bytes),
      dir,
      false,
      "256 isometric terrain tiles · tile numbers follow the original table.",
    );
  if (/^MAP\d+\.DAT$/.test(name)) return mapView(map(bytes), dir, ticket);
  if (/^COL\d+/.test(name)) {
    const t = tiles(await source.get(dir + "HBLK01.DAT"));
    if (ticket !== selection) return;
    await atlasView(
      t,
      dir,
      false,
      "Tile classifications. These values alone do not determine walkability.",
    );
    const c = controls();
    number(
      "Tile",
      0,
      0,
      255,
      (n) => {
        info.textContent = `Tile ${n} · class ${bytes[n]}`;
      },
      c,
    );
    const info = el("span", `Tile 0 · class ${bytes[0]}`);
    c.append(info);
    return;
  }
  if (/^HFNT/.test(name))
    return atlasView(
      font(bytes),
      dir,
      false,
      "128 character slots · blank slots are preserved.",
    );
  if (/^HREQ/.test(name)) {
    const images = Array.from({ length: bytes.length / 256 }, (_, n) => {
      const pixels = new Int16Array(128);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 8; x++) {
          let v = 0;
          for (let k = 0; k < 4; k++)
            if (bytes[n * 256 + y * 16 + k * 4] & (128 >> x)) v |= 1 << k;
          pixels[y * 8 + x] = v;
        }
      return { width: 8, height: 16, pixels };
    });
    return atlasView(
      images,
      dir,
      false,
      "Experimental planar HUD font interpretation. Character mapping and exact layout are still under research.",
    );
  }
  if (/\.ANI$/.test(name)) return animationView(dir, ticket);
  if (/^(?:ISNDS|[G]?SOUND).*\.(DAT|TAB)$/.test(name))
    return soundView(entry, ticket);
  if (/\.XMI$/.test(name)) return musicView(bytes, dir);
  if (/\.(AD|OPL)$/.test(name)) return instrumentView(bytes, dir);
  if (/^(?:HPAL|HPALETTE)|\.PAL$/.test(name)) {
    const colors = palette(bytes),
      grid = el("div", undefined, "swatches");
    for (let n = 0; n < 256; n++) {
      const color = [...colors.subarray(n * 4, n * 4 + 3)];
      const cell = el("div", undefined, "swatch");
      cell.style.background = `rgb(${color.join(",")})`;
      cell.title = `${n}: RGB ${color.join(", ")}`;
      cell.append(el("span", n));
      grid.append(cell);
    }
    $("preview").append(grid);
    note("Original 6-bit VGA palette expanded to browser RGB.");
    return;
  }
  if (/\.LBM$/.test(name)) {
    const image = lbm(bytes);
    return imageView(image, image.colors);
  }
  if (/^(?:MLOGOS|MMINLOGO)\.DAT$/.test(name)) {
    const width = name.startsWith("MMIN") ? 16 : 32;
    return atlasView(
      Array.from({ length: bytes.length / (width * width) }, (_, n) => ({
        width,
        height: width,
        pixels: Int16Array.from(
          bytes.subarray(n * width * width, (n + 1) * width * width),
          (c) => (c === 254 ? 15 : c),
        ),
      })),
      dir,
      true,
      "40 original logos · recolor marker FE is shown using color 15.",
    );
  }
  if (bytes.length === 64768 && /(?:^|\/)DATA\//.test(entry.path))
    return imageView(
      { width: 320, height: 200, pixels: bytes.subarray(0, 64000) },
      palette(bytes.subarray(64000)),
      "Launcher screen: indexed pixels with trailing VGA palette.",
    );
  if (name === "MMAPBLK.DAT")
    return atlasView(
      Array.from({ length: 50 }, (_, n) => ({
        width: 64,
        height: 44,
        pixels: Int16Array.from(
          bytes.subarray(n * 2816, (n + 1) * 2816),
          (v) => (v ? 15 : -1),
        ),
      })),
      dir,
      true,
      "50 country masks · 64 × 44 pixels. Nonzero pixels mark the country shape; ownership colors are supplied by the game.",
    );
  if (name === "MCONSCR.DAT") {
    const colors = palette(await source.get(dir + "MSELECT.PAL"));
    if (ticket !== selection) return;
    return imageView({ width: 320, height: 200, pixels: bytes }, colors);
  }
  if (/^GAME\d+\.DAT$/.test(name)) return missionView(bytes, dir);
  if (/^MISS|\.(INF|ALL|1|BAT)$/.test(name) || /LICENSE/.test(name)) {
    const pre = el("pre", dosText(bytes), "text-preview");
    $("preview").append(pre);
    return;
  }
  if (/\.PDF$/.test(name)) {
    const frame = el("iframe", undefined, "pdf-view");
    frame.title = name;
    frame.src = objectUrl(bytes, "application/pdf");
    $("preview").append(frame);
    return;
  }
  if (ascii(bytes.subarray(0, 4)) === "FORM") {
    note(
      "IFF resource. Container bytes and original downloads are available in the Bytes tab.",
    );
    return;
  }
  note(
    "This resource has no standalone image or sound preview. Inspect its decoded bytes or save the original file. Executables and driver files are preserved for research.",
  );
  const pre = el("pre", hex(bytes, 512), "hex");
  $("preview").append(pre);
}
function dosText(bytes) {
  const high =
    "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";
  return [...bytes]
    .map((b) =>
      b >= 128 ? high[b - 128] : b === 0 ? "" : String.fromCharCode(b),
    )
    .join("");
}
async function atlasView(images, dir, menu, description) {
  const ownTicket = selection,
    c = controls(),
    s = stage(),
    out = el("canvas");
  s.append(out);
  let colors,
    zoom = 2,
    page = 0,
    index = Math.max(
      0,
      images.findIndex((i) => i.width && i.height),
    );
  const perPage = 256,
    mode = el("select");
  mode.setAttribute("aria-label", "Atlas view mode");
  for (const value of ["Atlas", "Single image"]) {
    const option = el("option", value);
    option.value = value;
    mode.append(option);
  }
  mode.value = images.length > 256 ? "Single image" : "Atlas";
  c.append(mode);
  const info = el("span");
  const choose = number(
    "Index",
    index,
    0,
    images.length - 1,
    (n) => {
      index = n;
      mode.value = "Single image";
      draw();
    },
    c,
  );
  c.append(
    button("Previous", () => {
      index = Math.max(0, index - 1);
      choose.value = index;
      mode.value = "Single image";
      draw();
    }),
    button("Next", () => {
      index = Math.min(images.length - 1, index + 1);
      choose.value = index;
      mode.value = "Single image";
      draw();
    }),
  );
  function draw() {
    if (!colors) return;
    if (mode.value === "Single image") {
      const image = images[index],
        n = canvas(image, colors);
      out.width = n.width;
      out.height = n.height;
      out.getContext("2d").drawImage(n, 0, 0);
      info.textContent = `${index} / ${images.length - 1} · ${image.width} × ${image.height}`;
    } else {
      const subset = images.slice(page * perPage, (page + 1) * perPage),
        columns = Math.min(8, Math.max(1, subset.length));
      const width = Math.max(16, ...subset.map((i) => i.width)) + 10,
        height = Math.max(16, ...subset.map((i) => i.height)) + 18;
      out.width = columns * width;
      out.height = Math.ceil(subset.length / columns) * height;
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#82947e";
      ctx.font = "9px monospace";
      subset.forEach((image, i) => {
        const x = (i % columns) * width,
          y = Math.floor(i / columns) * height;
        if (image.width && image.height)
          ctx.drawImage(canvas(image, colors), x + 5, y + 5);
        ctx.fillText(String(page * perPage + i), x + 5, y + height - 4);
      });
      info.textContent = `${page * perPage}–${page * perPage + subset.length - 1} / ${images.length - 1}`;
    }
    out.style.width = `${out.width * zoom}px`;
    out.style.height = `${out.height * zoom}px`;
  }
  mode.onchange = draw;
  if (images.length > perPage)
    number(
      "Page",
      1,
      1,
      Math.ceil(images.length / perPage),
      (n) => {
        page = n - 1;
        mode.value = "Atlas";
        draw();
      },
      c,
    );
  rasterTools(c, (z) => {
    zoom = z;
    draw();
  });
  await colorControl(dir, menu, c, (v) => {
    colors = v;
    draw();
  });
  if (ownTicket !== selection) return;
  c.append(info);
  note(description);
  c.append(
    button("Save preview PNG", () =>
      out.toBlob((blob) => blob && download(blob, "preview.png", "image/png")),
    ),
  );
}
async function spriteView(entry, dir, ticket) {
  const stem = entry.path.replace(/\.(DAT|TAB)$/, ""),
    [data, tabData] = await Promise.all([
      source.get(stem + ".DAT"),
      source.get(stem + ".TAB"),
    ]);
  if (ticket !== selection) return;
  const kind = entry.name.startsWith("MSPR")
    ? "menu"
    : entry.name.startsWith("MFNT")
      ? "font"
      : "planar";
  const rows = table(tabData),
    images = rows.map((row) => sprite(data, row, kind));
  await atlasView(
    images,
    dir,
    kind !== "planar",
    `${images.length.toLocaleString()} original sprite slots · transparent pixels preserved.`,
  );
}
function imageView(image, colors, description) {
  const c = controls(),
    s = stage(),
    out = canvas(image, colors);
  s.append(out);
  const zoom = (z) => {
    out.style.width = `${out.width * z}px`;
    out.style.height = `${out.height * z}px`;
  };
  rasterTools(c, zoom);
  zoom(2);
  c.append(
    button("Save PNG", () =>
      out.toBlob((blob) => blob && download(blob, "image.png", "image/png")),
    ),
  );
  if (description) note(description);
}
async function mapView(world, dir, ticket) {
  const graphics = tiles(await source.get(dir + "HBLK01.DAT"));
  if (ticket !== selection) return;
  const c = controls(),
    s = stage(),
    out = el("canvas");
  s.append(out);
  let colors,
    top = world.depth - 1,
    scale = 0.5,
    fit = true,
    mode = "isometric";
  function draw() {
    if (!colors) return;
    const ctx = out.getContext("2d");
    if (mode === "top-down") {
      out.width = world.width * 4;
      out.height = world.height * 4;
      for (let y = 0; y < world.height; y++)
        for (let x = 0; x < world.width; x++) {
          let tile = 0;
          for (let z = 0; z <= top; z++) {
            const n = world.pixels[(y * world.width + x) * world.depth + z];
            if (n > 5) tile = n;
          }
          ctx.fillStyle = `hsl(${(tile * 17) % 360} 25% ${tile ? 40 : 12}%)`;
          ctx.fillRect(x * 4, y * 4, 4, 4);
        }
    } else {
      out.width = Math.ceil(
        (world.width + world.height) * 32 * scale + 64 * scale,
      );
      out.height = Math.ceil(
        ((world.width + world.height) * 16 + world.depth * 16 + 48) * scale,
      );
      ctx.imageSmoothingEnabled = false;
      ctx.scale(scale, scale);
      const imgs = graphics.map((i) => canvas(i, colors));
      for (let sum = 0; sum < world.width + world.height - 1; sum++)
        for (
          let y = Math.max(0, sum - world.width + 1);
          y <= Math.min(world.height - 1, sum);
          y++
        ) {
          const x = sum - y;
          for (let z = 0; z <= top; z++) {
            const tile = world.pixels[(y * world.width + x) * world.depth + z];
            if (tile <= 5) continue;
            ctx.drawImage(
              imgs[tile],
              (x - y + world.height - 1) * 32,
              (x + y) * 16 + (world.depth - 1 - z) * 16,
            );
          }
        }
    }
    const displayWidth = fit
      ? Math.min(out.width, Math.max(200, s.clientWidth - 48))
      : out.width;
    out.style.width = `${displayWidth}px`;
    out.style.height = `${(out.height * displayWidth) / out.width}px`;
  }
  number(
    "Layers through",
    top,
    0,
    world.depth - 1,
    (n) => {
      top = n;
      draw();
    },
    c,
  );
  const modeInput = el("select");
  for (const modeName of ["isometric", "top-down"]) {
    const o = el("option", modeName);
    o.value = modeName;
    modeInput.append(o);
  }
  modeInput.onchange = () => {
    mode = modeInput.value;
    draw();
  };
  c.append(modeInput);
  const zoom = el("select");
  const fitOption = el("option", "Fit map");
  fitOption.value = "fit";
  zoom.append(fitOption);
  for (const value of [0.25, 0.5, 1]) {
    const o = el("option", `${value * 100}%`);
    o.value = value;
    zoom.append(o);
  }
  zoom.value = "fit";
  zoom.onchange = () => {
    fit = zoom.value === "fit";
    if (!fit) scale = Number(zoom.value);
    draw();
  };
  c.append(zoom);
  await colorControl(dir, false, c, (v) => {
    colors = v;
    draw();
  });
  note(
    `${world.width} × ${world.height} × ${world.depth} original tile columns. Scroll to explore the map. Top-down colors identify tile IDs. Terrain preview excludes mission entities.`,
  );
  c.append(
    button("Save map PNG", () =>
      out.toBlob((blob) => blob && download(blob, "map.png", "image/png")),
    ),
  );
}
function movieView(bytes) {
  const movie = new Flic(bytes),
    c = controls(),
    s = stage(),
    out = el("canvas");
  s.append(out);
  let frame = 0,
    playing = false,
    interval,
    fps = 12,
    zoom = 2;
  const play = button("Play", () => {
    playing = !playing;
    play.textContent = playing ? "Pause" : "Play";
    clearInterval(interval);
    if (playing)
      interval = setInterval(() => {
        frame = (frame + 1) % movie.count;
        draw();
      }, 1000 / fps);
  });
  c.append(play);
  const slider = el("input");
  slider.type = "range";
  slider.min = 0;
  slider.max = movie.count - 1;
  slider.value = 0;
  slider.setAttribute("aria-label", "Movie frame");
  slider.oninput = () => {
    frame = Number(slider.value);
    draw();
  };
  const info = el("span");
  c.append(slider, info);
  number(
    "FPS",
    fps,
    1,
    60,
    (n) => {
      fps = n;
      if (playing) {
        play.click();
        play.click();
      }
    },
    c,
  );
  rasterTools(c, (z) => {
    zoom = z;
    draw();
  });
  function draw() {
    const image = movie.seek(frame),
      n = canvas(image, image.colors);
    out.width = n.width;
    out.height = n.height;
    out.getContext("2d").drawImage(n, 0, 0);
    out.style.width = `${out.width * zoom}px`;
    out.style.height = `${out.height * zoom}px`;
    slider.value = frame;
    info.textContent = `${frame + 1} / ${movie.count}`;
  }
  cleanups.push(() => clearInterval(interval));
  draw();
  note(
    `${movie.width} × ${movie.height} · original palette and delta frames. FPS is adjustable; original game timing and intro audio cues are not yet reconstructed.`,
  );
}
async function animationView(dir, ticket) {
  const names = [
    "HSTA-0.ANI",
    "HFRA-0.ANI",
    "HELE-0.ANI",
    "HSPR-0.TAB",
    "HSPR-0.DAT",
  ];
  const b = await Promise.all(names.map((n) => source.get(dir + n)));
  if (ticket !== selection) return;
  const a = animations(...b.slice(0, 3)),
    rows = table(b[3]),
    images = new Map(),
    c = controls(),
    s = stage(),
    out = el("canvas");
  s.append(out);
  let start = Math.max(
      0,
      a.starts.findIndex((n) => a.frames[n]?.element),
    ),
    frame = a.starts[start],
    colors,
    playing = false,
    timer;
  const info = el("span"),
    play = button("Play", () => {
      playing = !playing;
      play.textContent = playing ? "Pause" : "Play";
      clearInterval(timer);
      if (playing)
        timer = setInterval(() => {
          frame = a.frames[frame].next;
          draw();
        }, 100);
    });
  c.append(play);
  number(
    "Animation",
    start,
    0,
    a.starts.length - 1,
    (n) => {
      start = n;
      frame = a.starts[n];
      draw();
    },
    c,
  );
  c.append(
    button("Next frame", () => {
      frame = a.frames[frame].next;
      draw();
    }),
    info,
  );
  function draw() {
    if (!colors) return;
    out.width = 272;
    out.height = 256;
    const ctx = out.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    for (const item of frameElements(a, frame)) {
      if (!images.has(item.sprite))
        images.set(item.sprite, sprite(b[4], rows[item.sprite]));
      const image = images.get(item.sprite),
        n = canvas(image, colors);
      ctx.save();
      ctx.translate(128 + item.x, 128 + item.y);
      if (item.flip) {
        ctx.translate(image.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(n, 0, 0);
      ctx.restore();
    }
    out.style.width = "272px";
    out.style.height = "256px";
    info.textContent = `Start ${start} · frame ${frame}`;
  }
  await colorControl(dir, false, c, (v) => {
    colors = v;
    draw();
  });
  cleanups.push(() => clearInterval(timer));
  note(
    `${a.starts.length} animation starts · multipart sprites assembled from the original frame and element tables. Preview runs at 10 FPS; game timing remains under research.`,
  );
}
function audioPanel(audio) {
  const panel = el("div", undefined, "audio-panel"),
    wave = el("canvas");
  wave.width = 900;
  wave.height = 130;
  panel.append(wave);
  const ctx = wave.getContext("2d");
  ctx.fillStyle = "#17201d";
  ctx.fillRect(0, 0, 900, 130);
  ctx.strokeStyle = "#b7f470";
  ctx.beginPath();
  const stride = Math.max(1, Math.floor(audio.samples.length / 900));
  for (let x = 0; x < 900; x++) {
    const from = Math.floor((x * audio.samples.length) / 900),
      end = Math.min(from + stride, audio.samples.length);
    let low = 0,
      high = 0;
    for (let p = from; p < end; p++) {
      low = Math.min(low, audio.samples[p]);
      high = Math.max(high, audio.samples[p]);
    }
    ctx.moveTo(x, 65 + low * 58);
    ctx.lineTo(x, 65 + high * 58);
  }
  ctx.stroke();
  const player = el("audio"),
    waveBytes = wav(audio.samples, audio.rate, audio.channels);
  player.controls = true;
  player.src = objectUrl(waveBytes, "audio/wav");
  panel.append(
    player,
    button("Save sample WAV", () =>
      download(waveBytes, "sample.wav", "audio/wav"),
    ),
  );
  cleanups.push(() => {
    player.pause();
    player.removeAttribute("src");
    player.load();
  });
  $("preview").append(panel);
  note(
    `${audio.rate.toLocaleString()} Hz · ${audio.channels === 1 ? "mono" : "stereo"} · ${audio.duration.toFixed(2)} seconds${audio.repeated ? " · repeat markers present; preview plays one cycle" : ""}`,
  );
  return player;
}
async function soundView(entry, ticket) {
  const stem = entry.path.replace(/\.(DAT|TAB)$/, ""),
    [data, tabData] = await Promise.all([
      source.get(stem + ".DAT"),
      source.get(stem + ".TAB"),
    ]);
  if (ticket !== selection) return;
  const rows = soundTable(tabData, data),
    c = controls(),
    select = el("select");
  for (const row of rows) {
    const o = el("option", `Sample ${row.id} · ${size(row.length)}`);
    o.value = row.id;
    select.append(o);
  }
  c.append(select);
  let player,
    sampleCleanups = [];
  function draw() {
    for (const fn of sampleCleanups) fn();
    for (const n of [...$("preview").children]) if (n !== c) n.remove();
    const old = cleanups.length,
      row = rows[Number(select.value)],
      audio = voc(data.subarray(row.offset, row.offset + row.length));
    player = audioPanel(audio);
    sampleCleanups = cleanups.splice(old);
  }
  select.onchange = draw;
  c.append(
    button("Previous", () => {
      select.value = Math.max(0, Number(select.value) - 1);
      draw();
    }),
    button("Next", () => {
      select.value = Math.min(rows.length - 1, Number(select.value) + 1);
      draw();
    }),
  );
  draw();
  cleanups.push(() => sampleCleanups.forEach((fn) => fn()));
}
function musicView(bytes, dir) {
  const c = controls(),
    select = el("input");
  select.type = "number";
  select.min = 0;
  select.max = 99;
  select.value = 0;
  select.setAttribute("aria-label", "XMI song number");
  c.append(el("span", "Song"), select);
  const progress = el("span"),
    host = el("div", undefined, "audio-panel");
  $("preview").append(host);
  let worker, player;
  const play = button("Render music", async () => {
    play.disabled = true;
    player?.pause();
    host.replaceChildren();
    progress.textContent = "Loading original instruments…";
    worker?.terminate();
    const ownTicket = selection;
    try {
      const bank = await source.get(dir + "SAMPLE.AD");
      if (ownTicket !== selection) return;
      worker = new Worker(new URL("./music-worker.js", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }) => {
        if (ownTicket !== selection) return;
        if (data.type === "info") {
          select.max = Math.max(0, data.songs - 1);
          progress.textContent = `${data.songs} song(s) · rendering ${data.duration.toFixed(1)} seconds…`;
        }
        if (data.type === "progress")
          progress.textContent = `Rendered ${data.seconds.toFixed(1)} seconds…`;
        if (data.type === "error") {
          progress.textContent = data.message;
          play.disabled = false;
          worker.terminate();
        }
        if (data.type === "done") {
          player = el("audio");
          player.controls = true;
          player.src = objectUrl(data.bytes, "audio/wav");
          host.append(player);
          host.append(
            button("Save WAV", () =>
              download(data.bytes, "music.wav", "audio/wav"),
            ),
          );
          progress.textContent = data.capped
            ? "Preview limited to 10 minutes"
            : `${data.songs} song(s) · ready`;
          play.disabled = false;
          worker.terminate();
        }
      };
      worker.onerror = (e) => {
        progress.textContent = e.message;
        play.disabled = false;
        worker.terminate();
      };
      worker.postMessage({ music: bytes, bank, song: Number(select.value) });
    } catch (e) {
      progress.textContent = e.message;
      play.disabled = false;
    }
  });
  c.append(play, progress);
  cleanups.push(() => {
    worker?.terminate();
    player?.pause();
  });
  note(
    "XMI rendered with OPL synthesis and SAMPLE.AD instruments from this asset set. Choose a song, render, then play. Hardware mixing and game event timing are approximated; long previews are capped at 10 minutes.",
  );
}
function instrumentView(bytes, dir) {
  const rows = timbres(bytes);
  const t = el("table", undefined, "details-table");
  for (const values of [
    ["PROGRAM", "BANK", "BYTES", "NOTE / TRANSPOSE"],
    ...rows.map((r) => [r.program, r.bank, r.length, r.data[2]]),
  ]) {
    const tr = el("tr");
    for (const v of values) tr.append(el("td", v));
    t.append(tr);
  }
  $("preview").append(t);
  note(
    `${rows.length} original AIL instrument definitions. Select INTRO.XMI or SYNGAME.XMI to hear them used in music.`,
  );
}
function missionView(bytes, dir) {
  const id = u16(bytes, 113960),
    p = dir + `MAP${String(id).padStart(2, "0")}.DAT`;
  const c = controls();
  c.append(el("span", `Mission map ${id}`));
  if (source.has(p))
    c.append(button("Open terrain", () => open(source.files.get(p))));
  const t = el("table", undefined, "details-table");
  for (const row of [
    ["SECTION", "OFFSET", "RECORDS", "RECORD SIZE"],
    ["Pedestrians", 32776, 256, 92],
    ["Vehicles", 56328, 64, 42],
    ["Objects", 59016, 400, 30],
    ["Weapons", 71016, 512, 36],
    ["Effects", 89448, 256, 30],
    ["Scenarios", 97128, 2048, 8],
  ]) {
    const tr = el("tr");
    for (const v of row) tr.append(el("td", v));
    t.append(tr);
  }
  $("preview").append(t);
  note(
    "Packed mission-state sections. Record counts include unused slots. Objective and entity semantics are still under research; the Bytes tab retains the complete data.",
  );
}
$("preview-tab").onclick = () => tab(false);
$("bytes-tab").onclick = () => tab(true);
$("download").onclick = () => original && download(original, selected.name);
$("download-decoded").onclick = () =>
  decoded && download(decoded, selected.name + ".decoded");
$("search").oninput = renderList;
$("profile").onchange = () => {
  category = "All";
  renderList();
};
$("open-disc").onclick = () => $("disc-input").click();
$("open-folder").onclick = () => $("folder-input").click();
$("disc-input").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  status("Reading CD image…");
  try {
    setSource(new Disc(await file.arrayBuffer(), file.name));
  } catch (error) {
    status(error.message, true);
  }
  e.target.value = "";
};
$("folder-input").onchange = (e) => {
  try {
    setSource(new DirectoryAssets(e.target.files));
  } catch (error) {
    status(error.message, true);
  }
  e.target.value = "";
};
if (import.meta.env.DEV) {
  $("load-local").hidden = false;
  $("load-local").onclick = async () => {
    $("load-local").disabled = true;
    status("Reading original CD image…");
    try {
      const response = await fetch("/__local-game/cd");
      if (!response.ok)
        throw new Error(
          "Place the original image at game/CD/Syndicate.bin, or use Open CD image.",
        );
      setSource(new Disc(await response.arrayBuffer()));
    } catch (error) {
      status(error.message, true);
    } finally {
      $("load-local").disabled = false;
    }
  };
}
window.addEventListener("beforeunload", cleanup);
