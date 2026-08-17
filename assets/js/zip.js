/*
 * Minimal ZIP writer. Stores files uncompressed, which is fine here because PNGs
 * are already compressed and it keeps this to one small file with no dependency.
 */
(function (global) {
  'use strict';

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  // ZIP still carries MS-DOS timestamps: two seconds of resolution, epoch 1980.
  function dosStamp(when) {
    return {
      time: (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1),
      date: ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()
    };
  }

  function build(entries) {
    var stamp = dosStamp(new Date());
    var encoder = new TextEncoder();
    var parts = [];
    var central = [];
    var offset = 0;

    entries.forEach(function (entry) {
      var name = encoder.encode(entry.name);
      var size = entry.data.length;
      var crc = crc32(entry.data);

      var local = new Uint8Array(30 + name.length);
      var head = new DataView(local.buffer);
      head.setUint32(0, 0x04034b50, true);
      head.setUint16(4, 20, true);        // version needed
      head.setUint16(6, 0x0800, true);    // flag bit 11: names are UTF-8
      head.setUint16(8, 0, true);         // stored, not deflated
      head.setUint16(10, stamp.time, true);
      head.setUint16(12, stamp.date, true);
      head.setUint32(14, crc, true);
      head.setUint32(18, size, true);
      head.setUint32(22, size, true);
      head.setUint16(26, name.length, true);
      local.set(name, 30);
      parts.push(local, entry.data);

      var dir = new Uint8Array(46 + name.length);
      var record = new DataView(dir.buffer);
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);      // version made by
      record.setUint16(6, 20, true);      // version needed
      record.setUint16(8, 0x0800, true);
      record.setUint16(10, 0, true);
      record.setUint16(12, stamp.time, true);
      record.setUint16(14, stamp.date, true);
      record.setUint32(16, crc, true);
      record.setUint32(20, size, true);
      record.setUint32(24, size, true);
      record.setUint16(28, name.length, true);
      record.setUint32(42, offset, true); // where the local header lives
      dir.set(name, 46);
      central.push(dir);

      offset += local.length + size;
    });

    var centralSize = central.reduce(function (total, dir) { return total + dir.length; }, 0);
    var end = new Uint8Array(22);
    var tail = new DataView(end.buffer);
    tail.setUint32(0, 0x06054b50, true);
    tail.setUint16(8, entries.length, true);
    tail.setUint16(10, entries.length, true);
    tail.setUint32(12, centralSize, true);
    tail.setUint32(16, offset, true);

    return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
  }

  global.Zip = { build: build, crc32: crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
