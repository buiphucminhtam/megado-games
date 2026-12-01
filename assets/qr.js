/* Megado Studio Pure-JS ISO/IEC 18004 Inline SVG QR Generator ($0, zero CDN) */
window.MegadoQR = (function () {
  "use strict";
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  function rsGenPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      if (factor) {
        for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  const VERSIONS = [
    null,
    [1, 19, 7, 1, 19, 0, 0, []],
    [2, 34, 10, 1, 34, 0, 0, [6, 18]],
    [3, 55, 15, 1, 55, 0, 0, [6, 22]],
    [4, 80, 20, 1, 80, 0, 0, [6, 26]],
    [5, 108, 26, 1, 108, 0, 0, [6, 30]],
    [6, 136, 18, 2, 68, 0, 0, [6, 34]],
    [7, 156, 20, 2, 78, 0, 0, [6, 22, 38]],
    [8, 194, 24, 2, 97, 0, 0, [6, 24, 42]],
    [9, 232, 30, 2, 116, 0, 0, [6, 26, 46]],
    [10, 274, 18, 2, 68, 2, 69, [6, 28, 50]],
  ];

  const FORMAT_L = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976];
  const VER_INFO = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };

  function encode(rawText) {
    let text = String(rawText || "");
    let bytes = Array.from(new TextEncoder().encode(text));
    if (bytes.length > 270) {
      text = text.split("?")[0];
      bytes = Array.from(new TextEncoder().encode(text)).slice(0, 270);
    }
    let spec = null;
    for (let v = 1; v < VERSIONS.length; v++) {
      const ccBits = v <= 9 ? 8 : 16;
      const cap = VERSIONS[v][1] - Math.ceil((4 + ccBits) / 8);
      if (bytes.length <= cap) {
        spec = VERSIONS[v];
        break;
      }
    }
    if (!spec) spec = VERSIONS[10];
    const [ver, totalData, ecPerBlock, g1Count, g1Data, g2Count, g2Data, align] = spec;
    const size = 17 + ver * 4;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, ver <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    const totalBits = totalData * 8;
    for (let i = 0; i < 4 && bits.length < totalBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const padBytes = [0xec, 0x11];
    for (let i = 0; bits.length < totalBits; i++) pushBits(padBytes[i & 1], 8);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1Count; i++) {
      const blk = codewords.slice(offset, offset + g1Data);
      offset += g1Data;
      dataBlocks.push(blk);
      ecBlocks.push(Array.from(rsRemainder(blk, ecPerBlock)));
    }
    for (let i = 0; i < g2Count; i++) {
      const blk = codewords.slice(offset, offset + g2Data);
      offset += g2Data;
      dataBlocks.push(blk);
      ecBlocks.push(Array.from(rsRemainder(blk, ecPerBlock)));
    }

    const finalBytes = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let i = 0; i < maxDataLen; i++) {
      for (let k = 0; k < dataBlocks.length; k++) {
        if (i < dataBlocks[k].length) finalBytes.push(dataBlocks[k][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let k = 0; k < ecBlocks.length; k++) finalBytes.push(ecBlocks[k][i]);
    }
    const finalBits = [];
    for (let i = 0; i < finalBytes.length; i++) {
      for (let j = 7; j >= 0; j--) finalBits.push((finalBytes[i] >> j) & 1);
    }

    const mod = Array.from({ length: size }, () => new Int8Array(size));
    const isFn = Array.from({ length: size }, () => new Uint8Array(size));
    const setFn = (r, c, dark) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        mod[r][c] = dark ? 1 : 0;
        isFn[r][c] = 1;
      }
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const on =
            dr >= 0 &&
            dr <= 6 &&
            dc >= 0 &&
            dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFn(r, c, on);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      setFn(6, i, (i & 1) === 0);
      setFn(i, 6, (i & 1) === 0);
    }

    for (let a = 0; a < align.length; a++) {
      for (let b = 0; b < align.length; b++) {
        const r0 = align[a];
        const c0 = align[b];
        if (isFn[r0][c0]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            setFn(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    for (let i = 0; i < 9; i++) {
      if (!isFn[8][i]) isFn[8][i] = 1;
      if (!isFn[i][8]) isFn[i][8] = 1;
    }
    for (let i = size - 8; i < size; i++) {
      isFn[8][i] = 1;
      isFn[i][8] = 1;
    }
    setFn(size - 8, 8, true);

    if (ver >= 7) {
      const vi = VER_INFO[ver];
      for (let i = 0; i < 18; i++) {
        const bit = (vi >> i) & 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFn(r, c, bit);
        setFn(c, r, bit);
      }
    }

    let bitIdx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = (((size - 1 - right) >> 1) & 1) === 0;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFn[r][c]) {
            mod[r][c] = bitIdx < finalBits.length ? finalBits[bitIdx++] : 0;
          }
        }
      }
    }

    const masks = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ];

    const applyMask = (mIdx) => {
      const grid = mod.map((row, r) =>
        row.map((v, c) => (!isFn[r][c] && masks[mIdx](r, c) ? v ^ 1 : v))
      );
      const fmt = FORMAT_L[mIdx];
      for (let i = 0; i <= 5; i++) grid[8][i] = (fmt >> (14 - i)) & 1;
      grid[8][7] = (fmt >> 8) & 1;
      grid[8][8] = (fmt >> 7) & 1;
      grid[7][8] = (fmt >> 6) & 1;
      for (let i = 9; i <= 14; i++) grid[14 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = (fmt >> i) & 1;
      for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
      return grid;
    };

    const penalty = (g) => {
      let score = 0;
      for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
          if (g[r][c] === g[r][c - 1]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
          if (g[r][c] === g[r - 1][c]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          if (g[r][c] === g[r][c + 1] && g[r][c] === g[r + 1][c] && g[r][c] === g[r + 1][c + 1]) {
            score += 3;
          }
        }
      }
      return score;
    };

    let bestGrid = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const g = applyMask(m);
      const s = penalty(g);
      if (s < bestScore) {
        bestScore = s;
        bestGrid = g;
      }
    }
    return { size, grid: bestGrid, version: ver };
  }

  function toSVG(text, px) {
    const sizePx = px || 168;
    const res = encode(text);
    const q = 4;
    const dim = res.size + q * 2;
    let d = "";
    for (let r = 0; r < res.size; r++) {
      for (let c = 0; c < res.size; c++) {
        if (res.grid[r][c]) d += "M" + (c + q) + "," + (r + q) + "h1v1h-1z";
      }
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      dim +
      " " +
      dim +
      '" width="' +
      sizePx +
      '" height="' +
      sizePx +
      '" role="img" aria-label="Scan QR code on mobile">' +
      '<rect width="' +
      dim +
      '" height="' +
      dim +
      '" fill="#ffffff" rx="2"/>' +
      '<path d="' +
      d +
      '" fill="#1f1814"/></svg>'
    );
  }

  return { encode: encode, toSVG: toSVG };
})();
