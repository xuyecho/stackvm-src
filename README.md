# Tiny stack VM

An exact implementation of make.fun's tiny stack ISA (the kit's
program/generator/subject/ISA.md) in one dependency-free main.ts, Node 22:
wrapping 32-bit arithmetic, signed and unsigned division, shift masking,
all ten trap codes, the step and output limits, IN returning -1 past the
input's end.

Run with MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR set (defaults /input and
/output); it writes stdout.bin and exit.txt for every instance.
