// Minimal 16-bit PCM WAV tools. The browser always uploads mono WAV.
export function parseWav(buf) {
  if (buf.length < 44 || buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WAVE")
    throw new Error("Not a WAV file");
  let pos = 12, fmt, data;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("latin1", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") fmt = { format: buf.readUInt16LE(pos + 8), channels: buf.readUInt16LE(pos + 10), rate: buf.readUInt32LE(pos + 12), bits: buf.readUInt16LE(pos + 22) };
    if (id === "data") { data = buf.subarray(pos + 8, Math.min(buf.length, pos + 8 + size)); break; }
    pos += 8 + size + (size % 2);
  }
  if (!fmt || !data || (fmt.format !== 1 && fmt.format !== 0xfffe) || fmt.bits !== 16 || fmt.channels !== 1 || fmt.rate < 8000 || fmt.rate > 48000)
    throw new Error("Expected 16-bit mono WAV");
  if (data.length % 2) data = data.subarray(0, data.length - 1);
  return { rate: fmt.rate, data, seconds: data.length / 2 / fmt.rate };
}

export function makeWav(data, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function loudness(data, startSample, count) {
  let sum = 0;
  for (let i = startSample; i < startSample + count; i++) sum += Math.abs(data.readInt16LE(i * 2));
  return sum / count;
}

// True when nothing in the recording is as loud as quiet speech. Speech-to-text
// tends to invent a word or two when it is given silence.
export function isSilent(buf) {
  const { rate, data } = parseWav(buf), win = Math.floor(rate / 5);
  for (let s = 0; s + win <= data.length / 2; s += win) if (loudness(data, s, win) > 100) return false;
  return true;
}

// Speech-to-text takes 30 s per request, so cut long recordings at the quietest
// moment between 18 and 28 s, which avoids slicing through a word.
export function splitWav(buf, maxSeconds = 28) {
  const { rate, data } = parseWav(buf);
  const total = data.length / 2, max = Math.floor(maxSeconds * rate), from = Math.floor(18 * rate), win = Math.floor(rate / 5);
  const parts = [];
  let start = 0;
  while (total - start > max) {
    let best = start + max - win, quietest = Infinity;
    for (let s = start + from; s + win <= start + max; s += Math.floor(win / 2)) {
      const l = loudness(data, s, win);
      if (l < quietest) { quietest = l; best = s; }
    }
    const cut = best + Math.floor(win / 2);
    parts.push(makeWav(data.subarray(start * 2, cut * 2), rate));
    start = cut;
  }
  parts.push(makeWav(data.subarray(start * 2), rate));
  return parts;
}

export function firstSeconds(buf, seconds) {
  const { rate, data } = parseWav(buf);
  return makeWav(data.subarray(0, Math.floor(seconds * rate) * 2), rate);
}

export function joinWavs(bufs) {
  const parts = bufs.map(parseWav);
  const gap = Buffer.alloc(Math.floor(parts[0].rate * 0.25) * 2);
  if (parts.some((p) => p.rate !== parts[0].rate)) throw new Error("Sample rates differ");
  return makeWav(Buffer.concat(parts.flatMap((p, i) => (i ? [gap, p.data] : [p.data]))), parts[0].rate);
}

// Split text at sentence ends into pieces no longer than max characters.
export function splitText(text, max) {
  const sentences = text.match(/[^.!?।॥\n]+[.!?।॥\n]*["'”’)]*\s*/g) ?? [text];
  const out = [];
  let cur = "";
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (let s of sentences) {
    if (cur.length + s.length > max) push();
    while (s.length > max) {
      const space = s.lastIndexOf(" ", max);
      const at = space > max / 2 ? space : max;
      out.push(s.slice(0, at).trim());
      s = s.slice(at);
    }
    cur += s;
  }
  push();
  return out;
}

// Share of words that match between what was meant and what was heard, 0 to 1.
// Uses word-level edit distance, so invented and missing words both lower it.
export function wordMatch(expected, heard) {
  const words = (t) => t.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const a = words(expected), b = words(heard);
  if (!a.length) return b.length ? 0 : 1;
  let row = b.map((_, i) => i + 1);
  row.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = old;
    }
  }
  return Math.max(0, 1 - row[b.length] / a.length);
}
