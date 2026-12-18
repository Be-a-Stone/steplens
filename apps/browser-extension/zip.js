// 极简 ZIP 打包器（STORE 无压缩，UTF-8 文件名），仅依赖浏览器 / Node 通用 API。
(function (global) {
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZip(files) {
    const encoder = new TextEncoder();
    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

    const entries = files.map((f) => {
      const nameBytes = encoder.encode(f.name);
      const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data || []);
      return { nameBytes, data, crc: crc32(data) };
    });

    let localSize = 0;
    for (const e of entries) localSize += 30 + e.nameBytes.length + e.data.length;
    let centralSize = 0;
    for (const e of entries) centralSize += 46 + e.nameBytes.length;
    const total = localSize + centralSize + 22;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    let offset = 0;

    function u16(v) {
      view.setUint16(offset, v, true);
      offset += 2;
    }
    function u32(v) {
      view.setUint32(offset, v >>> 0, true);
      offset += 4;
    }
    function bytes(arr) {
      out.set(arr, offset);
      offset += arr.length;
    }

    const localOffsets = [];
    for (const e of entries) {
      localOffsets.push(offset);
      u32(0x04034b50);
      u16(20); // version needed
      u16(0x0800); // UTF-8 flag
      u16(0); // method: store
      u16(dosTime);
      u16(dosDate);
      u32(e.crc);
      u32(e.data.length);
      u32(e.data.length);
      u16(e.nameBytes.length);
      u16(0);
      bytes(e.nameBytes);
      bytes(e.data);
    }

    const cdOffset = offset;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      u32(0x02014b50);
      u16(20); // version made by
      u16(20); // version needed
      u16(0x0800);
      u16(0);
      u16(dosTime);
      u16(dosDate);
      u32(e.crc);
      u32(e.data.length);
      u32(e.data.length);
      u16(e.nameBytes.length);
      u16(0); // extra
      u16(0); // comment
      u16(0); // disk
      u16(0); // internal attrs
      u32(0); // external attrs
      u32(localOffsets[i]);
      bytes(e.nameBytes);
    }
    const cdSize = offset - cdOffset;

    u32(0x06054b50);
    u16(0);
    u16(0);
    u16(entries.length);
    u16(entries.length);
    u32(cdSize);
    u32(cdOffset);
    u16(0);
    return out;
  }

  global.SLZip = { buildZip, crc32 };
})(typeof globalThis !== "undefined" ? globalThis : this);
