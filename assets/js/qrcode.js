/*
 * QR encoder following ISO/IEC 18004. Numeric, alphanumeric and byte modes,
 * versions 1-40, error correction levels L/M/Q/H.
 *
 * Written as a plain script instead of an ES module on purpose: the page has to
 * keep working when it is opened straight off disk, and file:// refuses module
 * imports.
 */
(function (global) {
  'use strict';

  var ALNUM_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

  // Format bits for each level. These are the values that go into the format
  // information area, not a friendly ordering: L=01, M=00, Q=11, H=10.
  var EC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  // Error correction codewords per block, indexed by version - 1.
  var EC_CODEWORDS = {
    L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28,
        28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
        26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30,
        28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28,
        30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
  };

  // Number of error correction blocks, indexed by version - 1.
  var EC_BLOCKS = {
    L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8,
        8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
        17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20,
        23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25,
        25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
  };

  /* ---- GF(256) arithmetic, primitive polynomial 0x11D ---- */

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }

  // Coefficients of the generator polynomial, highest power omitted since it is
  // always 1. Stored low power first.
  function rsDivisor(degree) {
    var result = new Uint8Array(degree);
    result[degree - 1] = 1;
    var root = 1;
    for (var i = 0; i < degree; i++) {
      for (var j = 0; j < degree; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < degree) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 2);
    }
    return result;
  }

  function rsRemainder(data, divisor) {
    var result = new Uint8Array(divisor.length);
    for (var k = 0; k < data.length; k++) {
      var factor = data[k] ^ result[0];
      result.copyWithin(0, 1);
      result[result.length - 1] = 0;
      for (var i = 0; i < divisor.length; i++) {
        result[i] ^= gfMul(divisor[i], factor);
      }
    }
    return result;
  }

  /* ---- Mode selection and bit packing ---- */

  function isNumeric(text) {
    return /^[0-9]*$/.test(text);
  }

  function isAlnum(text) {
    for (var i = 0; i < text.length; i++) {
      if (ALNUM_CHARS.indexOf(text.charAt(i)) < 0) return false;
    }
    return true;
  }

  function toUtf8(text) {
    return new TextEncoder().encode(text);
  }

  function pickMode(text) {
    if (isNumeric(text)) return 'numeric';
    if (isAlnum(text)) return 'alnum';
    return 'byte';
  }

  function charCountBits(mode, version) {
    var tier = version <= 9 ? 0 : version <= 26 ? 1 : 2;
    if (mode === 'numeric') return [10, 12, 14][tier];
    if (mode === 'alnum') return [9, 11, 13][tier];
    return [8, 16, 16][tier];
  }

  function BitBuffer() {
    this.bits = [];
  }

  BitBuffer.prototype.push = function (value, length) {
    for (var i = length - 1; i >= 0; i--) {
      this.bits.push((value >>> i) & 1);
    }
  };

  function encodeSegment(buf, mode, text, bytes) {
    if (mode === 'numeric') {
      for (var i = 0; i < text.length; i += 3) {
        var chunk = text.substr(i, 3);
        buf.push(parseInt(chunk, 10), chunk.length * 3 + 1);
      }
    } else if (mode === 'alnum') {
      for (var j = 0; j + 1 < text.length; j += 2) {
        buf.push(ALNUM_CHARS.indexOf(text.charAt(j)) * 45 + ALNUM_CHARS.indexOf(text.charAt(j + 1)), 11);
      }
      if (text.length % 2) {
        buf.push(ALNUM_CHARS.indexOf(text.charAt(text.length - 1)), 6);
      }
    } else {
      for (var k = 0; k < bytes.length; k++) buf.push(bytes[k], 8);
    }
  }

  function segmentBitLength(mode, text, bytes) {
    if (mode === 'numeric') {
      var groups = Math.floor(text.length / 3);
      var rest = text.length % 3;
      return groups * 10 + (rest === 1 ? 4 : rest === 2 ? 7 : 0);
    }
    if (mode === 'alnum') {
      return Math.floor(text.length / 2) * 11 + (text.length % 2) * 6;
    }
    return bytes.length * 8;
  }

  /* ---- Capacity ---- */

  // Total data + EC modules available in a symbol, before format/version info.
  function rawDataModules(version) {
    var result = (16 * version + 128) * version + 64;
    if (version >= 2) {
      var align = Math.floor(version / 7) + 2;
      result -= (25 * align - 10) * align - 55;
      if (version >= 7) result -= 36;
    }
    return result;
  }

  function totalCodewords(version) {
    return Math.floor(rawDataModules(version) / 8);
  }

  function dataCodewords(version, level) {
    return totalCodewords(version) -
      EC_CODEWORDS[level][version - 1] * EC_BLOCKS[level][version - 1];
  }

  function pickVersion(mode, text, bytes, level, minVersion) {
    var payload = segmentBitLength(mode, text, bytes);
    for (var v = Math.max(1, minVersion || 1); v <= 40; v++) {
      var capacity = dataCodewords(v, level) * 8;
      if (4 + charCountBits(mode, v) + payload <= capacity) return v;
    }
    return -1;
  }

  /* ---- Codeword assembly ---- */

  function buildCodewords(version, level, mode, text, bytes) {
    var buf = new BitBuffer();
    buf.push(mode === 'numeric' ? 1 : mode === 'alnum' ? 2 : 4, 4);
    buf.push(mode === 'byte' ? bytes.length : text.length, charCountBits(mode, version));
    encodeSegment(buf, mode, text, bytes);

    var capacity = dataCodewords(version, level) * 8;
    buf.push(0, Math.min(4, capacity - buf.bits.length));
    buf.push(0, (8 - (buf.bits.length % 8)) % 8);

    // Alternating pad bytes until the data capacity is full.
    for (var pad = 0xec; buf.bits.length < capacity; pad ^= 0xec ^ 0x11) {
      buf.push(pad, 8);
    }

    var data = new Uint8Array(buf.bits.length / 8);
    for (var i = 0; i < buf.bits.length; i++) {
      data[i >>> 3] |= buf.bits[i] << (7 - (i & 7));
    }
    return interleave(data, version, level);
  }

  // Split into blocks, append Reed-Solomon codewords, then interleave as the
  // spec requires. Short blocks get a virtual padding slot so the column walk
  // stays aligned; that slot is skipped on the way out.
  function interleave(data, version, level) {
    var numBlocks = EC_BLOCKS[level][version - 1];
    var ecLen = EC_CODEWORDS[level][version - 1];
    var total = totalCodewords(version);
    var shortLen = Math.floor(total / numBlocks);
    var numShort = numBlocks - (total % numBlocks);
    var divisor = rsDivisor(ecLen);

    var blocks = [];
    for (var i = 0, offset = 0; i < numBlocks; i++) {
      var len = shortLen - ecLen + (i < numShort ? 0 : 1);
      var chunk = data.subarray(offset, offset + len);
      offset += len;
      var ecc = rsRemainder(chunk, divisor);
      var block = Array.prototype.slice.call(chunk);
      if (i < numShort) block.push(0);
      blocks.push(block.concat(Array.prototype.slice.call(ecc)));
    }

    var result = new Uint8Array(total);
    var index = 0;
    for (var col = 0; col < blocks[0].length; col++) {
      for (var b = 0; b < blocks.length; b++) {
        if (col === shortLen - ecLen && b < numShort) continue;
        result[index++] = blocks[b][col];
      }
    }
    return result;
  }

  /* ---- Module placement ---- */

  function alignmentPositions(version) {
    if (version === 1) return [];
    var count = Math.floor(version / 7) + 2;
    var size = version * 4 + 17;
    // Version 32 is the one case the even-spacing formula gets wrong.
    var step = version === 32 ? 26 : Math.ceil((size - 13) / (count * 2 - 2)) * 2;
    var pos = [6];
    for (var p = size - 7; pos.length < count; p -= step) pos.splice(1, 0, p);
    return pos;
  }

  function Symbol_(version) {
    this.version = version;
    this.size = version * 4 + 17;
    this.modules = [];
    this.reserved = [];
    for (var y = 0; y < this.size; y++) {
      this.modules.push(new Uint8Array(this.size));
      this.reserved.push(new Uint8Array(this.size));
    }
  }

  Symbol_.prototype.set = function (x, y, dark, isFunction) {
    this.modules[y][x] = dark ? 1 : 0;
    if (isFunction) this.reserved[y][x] = 1;
  };

  Symbol_.prototype.drawFinder = function (cx, cy) {
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx, y = cy + dy;
        if (x < 0 || x >= this.size || y < 0 || y >= this.size) continue;
        var d = Math.max(Math.abs(dx), Math.abs(dy));
        this.set(x, y, d !== 2 && d !== 4, true);
      }
    }
  };

  Symbol_.prototype.drawAlignment = function (cx, cy) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        this.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1, true);
      }
    }
  };

  Symbol_.prototype.drawFunctionPatterns = function () {
    var i;
    for (i = 0; i < this.size; i++) {
      this.set(6, i, i % 2 === 0, true);
      this.set(i, 6, i % 2 === 0, true);
    }

    this.drawFinder(3, 3);
    this.drawFinder(this.size - 4, 3);
    this.drawFinder(3, this.size - 4);

    var pos = alignmentPositions(this.version);
    for (i = 0; i < pos.length; i++) {
      for (var j = 0; j < pos.length; j++) {
        var corner = (i === 0 && j === 0) ||
          (i === 0 && j === pos.length - 1) ||
          (i === pos.length - 1 && j === 0);
        if (!corner) this.drawAlignment(pos[i], pos[j]);
      }
    }

    // Reserve the format areas now; real bits go in after masking.
    this.drawFormatBits('L', 0);
    if (this.version >= 7) this.drawVersionBits();
  };

  Symbol_.prototype.drawFormatBits = function (level, mask) {
    var data = (EC_FORMAT_BITS[level] << 3) | mask;
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var bits = ((data << 10) | rem) ^ 0x5412;

    function bit(n) { return (bits >>> n) & 1; }

    for (var j = 0; j <= 5; j++) this.set(8, j, bit(j), true);
    this.set(8, 7, bit(6), true);
    this.set(8, 8, bit(7), true);
    this.set(7, 8, bit(8), true);
    for (var k = 9; k < 15; k++) this.set(14 - k, 8, bit(k), true);

    for (var m = 0; m < 8; m++) this.set(this.size - 1 - m, 8, bit(m), true);
    for (var n = 8; n < 15; n++) this.set(8, this.size - 15 + n, bit(n), true);
    this.set(8, this.size - 8, 1, true);
  };

  Symbol_.prototype.drawVersionBits = function () {
    var rem = this.version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    var bits = (this.version << 12) | rem;

    for (var j = 0; j < 18; j++) {
      var bit = (bits >>> j) & 1;
      var a = this.size - 11 + (j % 3);
      var b = Math.floor(j / 3);
      this.set(a, b, bit, true);
      this.set(b, a, bit, true);
    }
  };

  // Two modules per step, walking up and down pairs of columns from the right.
  Symbol_.prototype.drawCodewords = function (codewords) {
    var index = 0;
    for (var right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // the vertical timing pattern is not a data column
      for (var vert = 0; vert < this.size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? this.size - 1 - vert : vert;
          if (this.reserved[y][x] || index >= codewords.length * 8) continue;
          this.modules[y][x] = (codewords[index >>> 3] >>> (7 - (index & 7))) & 1;
          index++;
        }
      }
    }
  };

  function maskBit(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return (x * y) % 2 + (x * y) % 3 === 0;
      case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
      default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
    }
  }

  Symbol_.prototype.applyMask = function (mask) {
    for (var y = 0; y < this.size; y++) {
      for (var x = 0; x < this.size; x++) {
        if (!this.reserved[y][x] && maskBit(mask, x, y)) {
          this.modules[y][x] ^= 1;
        }
      }
    }
  };

  // Penalty rules from the spec, section 8.8.2.
  Symbol_.prototype.penalty = function () {
    var size = this.size;
    var score = 0;
    var x, y;

    for (y = 0; y < size; y++) {
      var runColor = 0, runLength = 0, history = [0, 0, 0, 0, 0, 0, 0];
      for (x = 0; x < size; x++) {
        if (this.modules[y][x] === runColor) {
          runLength++;
          if (runLength === 5) score += 3;
          else if (runLength > 5) score++;
        } else {
          this.pushRun(history, runLength);
          if (!runColor) score += this.finderRuns(history, false) * 40;
          runColor = this.modules[y][x];
          runLength = 1;
        }
      }
      score += this.finishLine(history, runColor, runLength) * 40;
    }

    for (x = 0; x < size; x++) {
      var cRun = 0, cLen = 0, cHist = [0, 0, 0, 0, 0, 0, 0];
      for (y = 0; y < size; y++) {
        if (this.modules[y][x] === cRun) {
          cLen++;
          if (cLen === 5) score += 3;
          else if (cLen > 5) score++;
        } else {
          this.pushRun(cHist, cLen);
          if (!cRun) score += this.finderRuns(cHist, false) * 40;
          cRun = this.modules[y][x];
          cLen = 1;
        }
      }
      score += this.finishLine(cHist, cRun, cLen) * 40;
    }

    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var v = this.modules[y][x];
        if (v === this.modules[y][x + 1] && v === this.modules[y + 1][x] && v === this.modules[y + 1][x + 1]) {
          score += 3;
        }
      }
    }

    var dark = 0;
    for (y = 0; y < size; y++) {
      for (x = 0; x < size; x++) dark += this.modules[y][x];
    }
    var total = size * size;
    var k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    score += k * 10;

    return score;
  };

  Symbol_.prototype.pushRun = function (history, length) {
    if (history[0] === 0) history[0] = length;
    else {
      history.pop();
      history.unshift(length);
    }
  };

  // A 1:1:3:1:1 run bounded by four light modules on either side.
  Symbol_.prototype.finderRuns = function (history, edge) {
    var n = history[1];
    var core = n > 0 && history[2] === n && history[3] === n * 3 && history[4] === n && history[5] === n;
    if (!core) return 0;
    var before = history[0] >= n * 4 || (edge && history[0] === 0);
    var after = history[6] >= n * 4;
    return (before ? 1 : 0) + (after ? 1 : 0);
  };

  Symbol_.prototype.finishLine = function (history, color, length) {
    // Flush the trailing run, then pad with a light margin so a finder pattern
    // touching the symbol edge still counts.
    if (color) {
      this.pushRun(history, length);
      length = 0;
    }
    this.pushRun(history, length + this.size);
    return this.finderRuns(history, true);
  };

  Symbol_.prototype.chooseMask = function (codewords) {
    var best = -1, bestScore = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      this.drawFormatBits(this.level, mask);
      this.applyMask(mask);
      var score = this.penalty();
      if (score < bestScore) {
        bestScore = score;
        best = mask;
      }
      this.applyMask(mask); // xor again to undo
    }
    this.applyMask(best);
    this.drawFormatBits(this.level, best);
    return best;
  };

  /* ---- Public API ---- */

  function encode(text, options) {
    options = options || {};
    var level = EC_FORMAT_BITS.hasOwnProperty(options.level) ? options.level : 'M';
    var bytes = toUtf8(text);
    var mode = pickMode(text);
    var version = pickVersion(mode, text, bytes, level, options.minVersion);

    if (version < 0) throw new Error('Too much data for a QR code, even at version 40.');

    var symbol = new Symbol_(version);
    symbol.level = level;
    symbol.drawFunctionPatterns();
    symbol.drawCodewords(buildCodewords(version, level, mode, text, bytes));
    var mask = symbol.chooseMask();

    return {
      size: symbol.size,
      version: version,
      level: level,
      mode: mode,
      mask: mask,
      bytes: bytes.length,
      usedBits: 4 + charCountBits(mode, version) + segmentBitLength(mode, text, bytes),
      capacityBits: dataCodewords(version, level) * 8,
      modules: symbol.modules,
      isDark: function (x, y) {
        return symbol.modules[y][x] === 1;
      }
    };
  }

  // Longest input a version 40 symbol can hold. Byte mode counts UTF-8 bytes,
  // the other two count characters.
  function maxLength(mode, level) {
    var bits = dataCodewords(40, level) * 8 - 4 - charCountBits(mode, 40);
    if (mode === 'numeric') {
      var rest = bits % 10;
      return Math.floor(bits / 10) * 3 + (rest >= 7 ? 2 : rest >= 4 ? 1 : 0);
    }
    if (mode === 'alnum') {
      return Math.floor(bits / 11) * 2 + (bits % 11 >= 6 ? 1 : 0);
    }
    return Math.floor(bits / 8);
  }

  function measure(text) {
    var mode = pickMode(text);
    return { mode: mode, length: mode === 'byte' ? toUtf8(text).length : text.length };
  }

  global.QR = { encode: encode, maxLength: maxLength, measure: measure };
})(typeof window !== 'undefined' ? window : globalThis);
