// Low-Startup Byte E.164 Normalizer
//
// Why this shape: the bounty times whole-process CPU, and Node's type
// stripping of main.ts is a fixed tax that grows with that file, so main.ts
// is a single import line and all real work lives here in plain .mjs that
// V8 parses directly. Inside the process the same logic applies: no line
// splitting, no per-line strings, no regular expressions, no objects per
// number. The input file is read once as bytes and scanned exactly once;
// the answer is assembled in one preallocated byte buffer and written once.
//
// The work is split into three small functions on purpose. A single giant
// top-level loop makes the optimizing compiler spend real CPU compiling
// one huge function during a run that only lasts tens of milliseconds;
// three modest functions (extension check, digit decision, byte scan)
// each compile cheaply and keep their hot variables in locals.
//
// Per line the scan keeps only three facts: the digit bytes copied into a
// small reusable scratch array, whether a '+' was seen, and whether
// anything already doomed the line. Non-digit bytes are classified by a
// 128-entry table built once at startup: class 1 is noise (space, tab,
// hyphen, dot, slash, brackets, the CR of a CRLF ending) and is skipped
// wherever it stands, class 2 is '+', class 3 starts an extension tail,
// class 4 is anything else and dooms the line. A '+' is legal only as the
// first '+' and only before any digit, so those checks happen at the
// moment the byte is seen.
//
// The first letter or '#' starts the extension tail. That tail is checked
// by a small lookahead parser against the five markers (x, ext, ext.,
// extension, #) in any letter case, then optional blanks, 1-6 digits,
// optional blanks, and the end of the line. A good tail is dropped; the
// digits already collected are the number part. Any other tail dooms the
// line, as does any byte that is neither digit, '+', noise, nor a tail.
//
// Once a line is scanned, the prefix rules are applied to the digit
// scratch in the mandated order: '+' means calling code follows; 00 and
// 011 are dropped international prefixes; any other leading 0 is a trunk
// with no country and is invalid; exactly ten digits starting 2-9 with no
// prefix are North American; anything else is read as calling code plus
// national part. Only one prefix is ever taken, so after a dropped 00 the
// next digits still have to be a real calling code from the table.
//
// The 46 calling codes are packed, not listed as objects. Each code maps
// to one integer whose low bits are a mask of allowed national lengths
// (bit r set means length r is allowed), with flag bits for "drop one
// trunk 0", "national part may start with 0" (Italy alone), and "national
// part must start 2-9" (the North American plan). Two-digit codes live in
// a 100-slot table built at startup from a compact code+category string;
// the twelve three-digit codes share the same categories through a switch.
// No code in the table is a prefix of another, so the first match is the
// only possible match and no backtracking is ever needed.
//
// Validation after the code is deliberately order-faithful: drop one trunk
// 0 if the country has one (even when the length would also fit with it),
// then check the remaining length against the mask, then the first
// national digit. The decision function returns one small integer packing
// where the calling code starts, how long it is, and where the national
// number starts, so the scan loop can copy the answer straight from the
// scratch array, skipping the dropped trunk byte when there was one.
// Anything failing any step writes the prebuilt bytes INVALID. Both
// endings get one LF.
//
// The output buffer starts slightly larger than the input, which covers
// ordinary expansion such as a bare ten-digit number gaining "+1"; a
// growth check per line doubles it in the pathological case of many empty
// or one-byte lines each expanding to INVALID, so correctness never
// depends on the initial guess. The buffer length is cached in a local so
// the hot loop never pays for a property lookup per line.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// Category integers: length mask in low bits, 4096 = trunk 0,
// 8192 = leading 0 allowed, 16384 = first digit must be 2-9.
// A trunk 8-10, B trunk 9, C plain 10, D trunk 8-9, E plain 9,
// F Italy plain 6-11 keeping 0, G trunk 9-10, H plain 8,
// I trunk 7-9, J trunk 6-11, K trunk 10-11, L trunk 10, M trunk 8 or 10.
const CAT = [5888, 4608, 1024, 4864, 512, 12224, 5632, 256, 4992, 8128, 7168, 5120, 5376];
const T2 = new Uint16Array(100);
const CODES2 = "20A27B30C31B32D33B34E39F40B41B44G45H46I47H48E49J51D52C55K56E60A61B64A65H66D81G82A84G86K90L91L92G94B";
for (let i = 0; i < CODES2.length; i += 3) {
  T2[(CODES2.charCodeAt(i) - 48) * 10 + CODES2.charCodeAt(i + 1) - 48] = CAT[CODES2.charCodeAt(i + 2) - 65];
}
// Byte classes for non-digits: 1 noise, 2 plus, 3 extension start, 4 bad.
const CLS = new Uint8Array(128).fill(4);
for (const c of [32, 9, 45, 46, 47, 40, 41, 13]) CLS[c] = 1;
CLS[43] = 2; CLS[35] = 3;
for (let c = 65; c <= 90; c++) CLS[c] = 3;
for (let c = 97; c <= 122; c++) CLS[c] = 3;
const INV = Buffer.from("INVALID\n");

// Check an extension tail buf[start..end): marker, blanks, 1-6 digits,
// blanks, end. Returns true only for the exact shapes the rules allow.
function extOk(buf, start, end) {
  let p = start;
  const c = buf[p] | 32;
  if (c === 35 || c === 120) { // '#' or 'x'
    p++;
  } else if (c === 101) { // 'e' must begin ext, ext. or extension
    if (p + 2 >= end || (buf[p + 1] | 32) !== 120 || (buf[p + 2] | 32) !== 116) return false;
    p += 3;
    if (p < end && buf[p] === 46) {
      p++; // ext.
    } else if (p < end && (buf[p] | 32) === 101) {
      // extension: the remaining letters are e-n-s-i-o-n
      if (p + 5 >= end ||
        (buf[p + 1] | 32) !== 110 || (buf[p + 2] | 32) !== 115 ||
        (buf[p + 3] | 32) !== 105 || (buf[p + 4] | 32) !== 111 ||
        (buf[p + 5] | 32) !== 110) return false;
      p += 6;
    } else if (p < end && ((buf[p] >= 65 && buf[p] <= 90) || (buf[p] >= 97 && buf[p] <= 122))) {
      return false; // ext followed by some other letter is no marker
    }
  } else {
    return false;
  }
  while (p < end && (buf[p] === 32 || buf[p] === 9)) p++;
  let d = 0;
  while (p < end && buf[p] >= 48 && buf[p] <= 57) { p++; d++; }
  if (d === 0 || d > 6) return false;
  while (p < end && (buf[p] === 32 || buf[p] === 9)) p++;
  if (p < end && buf[p] === 13) p++; // CR of a CRLF line ending
  return p === end;
}

// Decide one line from its digit scratch. Returns -1 for INVALID, -2 for
// a bare North American number, otherwise s + clen*8 + ns*64 where s is
// the calling-code start, clen its length, ns the national-number start.
function decide(digits, dc, plus) {
  if (dc === 0 || dc > 18) return -1;
  let s = 0;
  if (!plus) {
    if (digits[0] === 48) {
      if (dc >= 2 && digits[1] === 48) s = 2;
      else if (dc >= 3 && digits[1] === 49 && digits[2] === 49) s = 3;
      else return -1;
    } else if (dc === 10 && digits[0] !== 49) {
      return -2;
    }
  }
  const rem = dc - s;
  let packed = 0;
  let clen = 0;
  if (rem >= 1 && digits[s] === 49) {
    packed = 17408; // plain 10, first digit 2-9
    clen = 1;
  } else if (rem >= 2) {
    const code2 = (digits[s] - 48) * 10 + digits[s + 1] - 48;
    packed = T2[code2];
    clen = 2;
    if (!packed && rem >= 3) {
      clen = 3;
      switch (code2 * 10 + digits[s + 2] - 48) {
        case 212: case 254: case 380: case 966: packed = CAT[1]; break; // B
        case 234: packed = CAT[12]; break; // M
        case 351: case 420: packed = CAT[4]; break; // E
        case 353: packed = CAT[8]; break; // I
        case 852: packed = CAT[7]; break; // H
        case 886: case 971: case 972: packed = CAT[3]; break; // D
        default: return -1;
      }
    }
  }
  if (!packed) return -1;
  let ns = s + clen;
  let r = dc - ns;
  if ((packed & 4096) && r > 0 && digits[ns] === 48) { ns++; r--; }
  if (r < 1 || r > 11 || !(packed & (1 << r))) return -1;
  if (digits[ns] === 48 && !(packed & 8192)) return -1;
  if ((packed & 16384) && digits[ns] < 50) return -1;
  return s + clen * 8 + ns * 64;
}

// Scan the whole input once, writing answers into out (grown if needed).
// Returns [out, bytesWritten].
function runAll(buf, out) {
  const n = buf.length;
  const cls = CLS;
  const inv = INV;
  const digits = new Uint8Array(80);
  let o = 0;
  let outLen = out.length;
  let i = 0;
  while (i < n) {
    if (o + 24 > outLen) {
      const bigger = Buffer.allocUnsafe(outLen * 2);
      out.copy(bigger, 0, 0, o);
      out = bigger;
      outLen = out.length;
    }
    let dc = 0;
    let plus = 0;
    let bad = 0;
    for (;;) {
      if (i >= n) break;
      const c = buf[i++];
      if (c === 10) break;
      if (c >= 48 && c <= 57) {
        digits[dc++] = c;
      } else if (cls[c] === 1) {
        // noise: skipped wherever it stands
      } else if (cls[c] === 2) {
        if (plus || dc) bad = 1;
        plus = 1;
      } else if (cls[c] === 3) {
        // Extension tail: find the line end, validate the tail, skip it.
        let j = i - 1;
        while (j < n && buf[j] !== 10) j++;
        if (!extOk(buf, i - 1, j)) bad = 1;
        i = j < n ? j + 1 : j;
        break;
      } else {
        bad = 1;
      }
    }
    const v = bad ? -1 : decide(digits, dc, plus);
    if (v === -1) {
      out.set(inv, o);
      o += 8;
    } else if (v === -2) {
      out[o++] = 43; out[o++] = 49;
      for (let k = 0; k < 10; k++) out[o++] = digits[k];
      out[o++] = 10;
    } else {
      const s = v & 7;
      const clen = (v >> 3) & 7;
      const ns = v >> 6;
      out[o++] = 43;
      for (let k = s; k < s + clen; k++) out[o++] = digits[k];
      for (let k = ns; k < dc; k++) out[o++] = digits[k];
      out[o++] = 10;
    }
  }
  return [out, o];
}

const argv = process.argv;
let inPath, outPath;
if (argv[2] && argv[3]) {
  inPath = argv[2];
  outPath = argv[3];
} else {
  const name = readdirSync("/input")[0];
  inPath = "/input/" + name;
  outPath = "/output/" + name.replace(/\.in$/, ".out");
}
const buf = readFileSync(inPath);
const [out, o] = runAll(buf, Buffer.allocUnsafe(buf.length + (buf.length >> 3) + 1024));
writeFileSync(outPath, out.subarray(0, o));
