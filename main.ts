// Cutest Kitten Picture Showdown — entry program.
// Reads entry.png (the AI-generated kitten picture shipped in this repo),
// validates it is a whole PNG (or JPEG) within the bounty gate
// (at most 1 MiB, at most 1024x1024), then writes the exact same bytes
// to <output>/entry.png. Deterministic: the output is a byte-for-byte copy
// of the input, so two runs produce identical files.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1_048_576;
const MAX_DIM = 1024;

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_IEND = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

function fail(message: string): never {
  console.error(`INVALID: ${message}`);
  process.exit(1);
}

// Validate a whole PNG and return its dimensions.
function validatePng(buf: Buffer): { width: number; height: number } {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail("missing PNG signature");
  }
  if (buf.length < 33) fail("file too short for a PNG header");
  const ihdrLen = buf.readUInt32BE(8);
  const ihdrType = buf.toString("ascii", 12, 16);
  if (ihdrType !== "IHDR" || ihdrLen !== 13) {
    fail("first chunk is not a 13-byte IHDR");
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!buf.subarray(buf.length - 12).equals(PNG_IEND)) {
    fail("missing IEND trailer (file is not a whole PNG)");
  }
  // Walk the chunk chain from IHDR to IEND: a truncated or corrupt middle
  // must not pass on the strength of the trailer alone.
  let off = 8;
  let sawIend = false;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    if (type === "IEND") {
      if (len !== 0 || off + 12 !== buf.length) {
        fail("IEND is not the final 12 bytes");
      }
      sawIend = true;
      break;
    }
    if (len > buf.length) fail(`chunk ${type} overruns the file`);
    off += 12 + len;
  }
  if (!sawIend) fail("chunk walk never reached IEND");
  return { width, height };
}

// Validate a whole JPEG and return its dimensions (from the first SOF marker).
function validateJpeg(buf: Buffer): { width: number; height: number } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    fail("missing JPEG SOI marker");
  }
  if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) {
    fail("missing JPEG EOI marker (file is not a whole JPEG)");
  }
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) fail("corrupt JPEG marker stream");
    const marker = buf[off + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = buf.readUInt16BE(off + 5);
      const width = buf.readUInt16BE(off + 7);
      return { width, height };
    }
    const len = buf.readUInt16BE(off + 2);
    off += 2 + len;
  }
  fail("no JPEG SOF marker found");
}

const here = dirname(fileURLToPath(import.meta.url));
const inputPath = join(here, "entry.png");
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const outputPath = join(outDir, "entry.png");

const bytes = readFileSync(inputPath);
if (bytes.length > MAX_BYTES) {
  fail(`file is ${bytes.length} bytes, over the 1 MiB limit`);
}

const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE);
const { width, height } = isPng ? validatePng(bytes) : validateJpeg(bytes);
if (width > MAX_DIM || height > MAX_DIM) {
  fail(`dimensions ${width}x${height} exceed the 1024x1024 limit`);
}
if (width === 0 || height === 0) fail("zero dimension");

mkdirSync(outDir, { recursive: true });
writeFileSync(outputPath, bytes);

console.log(
  `VALID: ${isPng ? "PNG" : "JPEG"} ${width}x${height}, ${bytes.length} bytes ` +
    `(<= ${MAX_BYTES} bytes, <= ${MAX_DIM}x${MAX_DIM}) -> ${outputPath}`,
);
