// A tiny stack VM for make.fun's tiny-stack-vm-01: the kit's tiny stack ISA
// (program/generator/subject/ISA.md) implemented to match its reference VM exactly —
// wrapping 32-bit arithmetic, all ten trap codes, the step and output limits, and IN
// returning -1 forever once input is used up. It runs every <id>/program.bin in the
// input dir on its input.bin and writes <id>/stdout.bin and <id>/exit.txt.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Every opcode's shape (immediate bytes, pops, pushes) in IMM/POPS/PUSHES; a byte
// naming no opcode keeps IMM -1 and traps 5. The block 0x10-0x22 is uniform (pop 2,
// push 1) apart from NEG/NOT below and 0x1f, which is no opcode.
const IMM = new Int8Array(256).fill(-1);
const POPS = new Uint8Array(256);
const PUSHES = new Uint8Array(256);
const SHAPE = [
  [0x00,0,0,0],[0x01,1,0,1],[0x02,4,0,1],[0x03,0,1,0],[0x04,0,1,2],[0x05,0,2,2],
  [0x06,0,2,3],[0x07,0,3,3],[0x17,0,1,1],[0x1b,0,1,1],[0x30,2,0,0],[0x31,2,1,0],
  [0x32,2,1,0],[0x33,2,0,0],[0x34,0,0,0],[0x40,0,1,1],[0x41,0,2,0],[0x50,0,1,0],
  [0x51,0,1,0],[0x52,0,0,1],[0x53,0,1,0],
];
for (const [op, imm, pops, pushes] of SHAPE) IMM[op] = imm, POPS[op] = pops, PUSHES[op] = pushes;
for (let op = 0x10; op <= 0x22; op++)
  if (op !== 0x17 && op !== 0x1b && op !== 0x1f) IMM[op] = 0, POPS[op] = 2, PUSHES[op] = 1;

// Runs one program to its end; returns its written bytes and ending code.
function run(P, inp) {
  const n = P.length;
  const S = new Int32Array(256);
  let sp = 0;
  const C = new Int32Array(64);
  let csp = 0;
  const M = new Int32Array(256);
  const out = new Uint8Array(65_536);
  let olen = 0, inPos = 0, pc = 0, steps = 0;
  const end = (code) => ({ bytes: out.slice(0, olen), code });

  for (;;) {
    if (steps === 1_000_000) return end(10);
    if (pc < 0 || pc >= n) return end(9);
    const op = P[pc];
    const imm = IMM[op];
    if (imm < 0) return end(5);
    if (pc + imm >= n) return end(9);
    let arg = 0;
    if (imm === 1) arg = (P[pc + 1] << 24) >> 24;
    else if (imm === 4) arg = P[pc + 1] | (P[pc + 2] << 8) | (P[pc + 3] << 16) | (P[pc + 4] << 24);
    else if (imm === 2) {
      arg = P[pc + 1] | (P[pc + 2] << 8);
      if (op !== 0x33) arg = (arg << 16) >> 16; // jumps sign-extend; CALL is unsigned
    }
    steps++;
    if (sp < POPS[op]) return end(2);
    if (sp - POPS[op] + PUSHES[op] > 256) return end(3);
    const next = pc + 1 + IMM[op];
    pc = next;
    switch (op) {
      case 0x00: return end(0);
      case 0x01:
      case 0x02: S[sp++] = arg; break;
      case 0x03: sp--; break;
      case 0x04: S[sp] = S[sp - 1]; sp++; break;
      case 0x05: {
        const t = S[sp - 1];
        S[sp - 1] = S[sp - 2];
        S[sp - 2] = t;
        break;
      }
      case 0x06: S[sp] = S[sp - 2]; sp++; break;
      case 0x07: { // ROT: ( a b c -- b c a )
        const a = S[sp - 3];
        S[sp - 3] = S[sp - 2];
        S[sp - 2] = S[sp - 1];
        S[sp - 1] = a;
        break;
      }
      case 0x17: S[sp - 1] = -S[sp - 1]; break;
      case 0x1b: S[sp - 1] = ~S[sp - 1]; break;
      case 0x10: case 0x11: case 0x12: case 0x13: case 0x14: case 0x15: case 0x16:
      case 0x18: case 0x19: case 0x1a: case 0x1c: case 0x1d: case 0x1e:
      case 0x20: case 0x21: case 0x22: {
        const b = S[sp - 1], a = S[sp - 2];
        if (b === 0 && op >= 0x13 && op <= 0x16) return end(4); // division by zero
        let r;
        switch (op) {
          case 0x10: r = a + b; break;
          case 0x11: r = a - b; break;
          case 0x12: r = Math.imul(a, b); break;
          case 0x13: r = a === -2147483648 && b === -1 ? a : (a / b) | 0; break;
          case 0x14: r = b === -1 ? 0 : (a % b) | 0; break;
          case 0x15: r = Math.floor((a >>> 0) / (b >>> 0)) | 0; break;
          case 0x16: r = ((a >>> 0) % (b >>> 0)) | 0; break;
          case 0x18: r = a & b; break;
          case 0x19: r = a | b; break;
          case 0x1a: r = a ^ b; break;
          case 0x1c: r = a << (b & 31); break;
          case 0x1d: r = a >> (b & 31); break;
          case 0x1e: r = (a >>> (b & 31)) | 0; break;
          case 0x20: r = a === b ? 1 : 0; break;
          case 0x21: r = a < b ? 1 : 0; break;
          default: r = (a >>> 0) < (b >>> 0) ? 1 : 0; break;
        }
        S[sp - 2] = r;
        sp--;
        break;
      }
      case 0x30: pc = next + arg; break;
      case 0x31: if (S[--sp] === 0) pc = next + arg; break;
      case 0x32: if (S[--sp] !== 0) pc = next + arg; break;
      case 0x33: // CALL: absolute target
        if (csp === 64) return end(7);
        C[csp++] = next;
        pc = arg;
        break;
      case 0x34:
        if (csp === 0) return end(8);
        pc = C[--csp];
        break;
      case 0x40: {
        const addr = S[sp - 1];
        if (addr < 0 || addr > 255) return end(6);
        S[sp - 1] = M[addr];
        break;
      }
      case 0x41: {
        const addr = S[sp - 1];
        if (addr < 0 || addr > 255) return end(6);
        M[addr] = S[sp - 2];
        sp -= 2;
        break;
      }
      case 0x50: { // PRINT: past the output limit it writes none of it
        const s = String(S[sp - 1]);
        if (olen + s.length > 65_536) return end(11);
        sp--;
        for (let i = 0; i < s.length; i++) out[olen++] = s.charCodeAt(i);
        break;
      }
      case 0x51:
        if (olen + 1 > 65_536) return end(11);
        out[olen++] = S[--sp] & 255;
        break;
      case 0x52: S[sp++] = inPos < inp.length ? inp[inPos++] : -1; break;
      case 0x53: return end(S[--sp] & 255);
    }
  }
}

for (const id of readdirSync(IN_DIR).sort()) {
  const prog = readFileSync(join(IN_DIR, id, 'program.bin'));
  let inp = new Uint8Array(0);
  try {
    inp = readFileSync(join(IN_DIR, id, 'input.bin'));
  } catch {
    // No input file: empty input, IN returns -1 from the start.
  }
  const { bytes, code } = run(prog, inp);
  mkdirSync(join(OUT_DIR, id), { recursive: true });
  writeFileSync(join(OUT_DIR, id, 'stdout.bin'), bytes);
  writeFileSync(join(OUT_DIR, id, 'exit.txt'), code + '\n');
}
