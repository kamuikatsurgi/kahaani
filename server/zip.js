import zlib from "node:zlib";
// Uncompressed zip, written one file at a time so large families don't fill memory.
export async function writeZip(out, files) {
  const send = async (b) => {
    if (out.destroyed) throw new Error("Download cancelled");
    if (!out.write(b)) await new Promise((ok) => { const f = () => { out.off("drain", f); out.off("close", f); ok(); }; out.on("drain", f); out.on("close", f); });
  };
  const dir = [];
  let at = 0;
  for (const { name, read } of files) {
    const data = read(), n = Buffer.from(name), crc = zlib.crc32(data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    await send(h); await send(n); await send(data);
    dir.push(c, n);
    at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  await send(d);
  out.end(end);
}
