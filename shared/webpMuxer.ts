import { mergeMetadataComments } from './metadata.js';

export const MAX_WEBP_DIMENSION = 16_383;
export const MAX_WEBP_CHUNKS = 100_000;
export const MAX_WEBP_FRAME_DURATION_MS = 0xffffff;
const MAX_WEBP_CHUNK_PAYLOAD = 0xffffffff;
const MAX_WEBP_METADATA_TEXT_CHARS = 16_384;
const MAX_WEBP_XMP_PARSE_BYTES = 1_048_576;

const VP8X_FLAG_ICCP = 0x20;
const VP8X_FLAG_ALPHA = 0x10;
const VP8X_FLAG_XMP = 0x04;
const VP8X_FLAG_ANIMATION = 0x02;

const ANMF_FLAG_DISPOSE_BG = 0x01;
const ANMF_FLAG_NO_BLEND = 0x02;

export interface WebpMetadataOptions {
  title?: string;
  comment?: string;
  [key: string]: string | undefined;
}

export interface ExtractedWebpFrame {
  payload: Uint8Array;
  hasAlpha: boolean;
  iccpChunk?: Uint8Array;
}

export interface WebpCropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ParsedWebpFrameInfo {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly durationMs: number;
  readonly disposeToBackground: boolean;
  readonly blend: boolean;
}

export interface MuxWebpFrameInput {
  payload: Uint8Array;
  durationMs: number;
  /** Even horizontal offset within the canvas (defaults to 0). */
  x?: number;
  /** Even vertical offset within the canvas (defaults to 0). */
  y?: number;
  /** Frame rectangle width in pixels (defaults to options.width - x). */
  width?: number;
  /** Frame rectangle height in pixels (defaults to options.height - y). */
  height?: number;
  /** True to clear rectangle to ANIM background before next frame (defaults to true). */
  disposeToBackground?: boolean;
  /** True to alpha-blend over canvas, false to overwrite rectangle (defaults to false). */
  blend?: boolean;
}

export interface MuxAnimatedWebpOptions {
  width: number;
  height: number;
  loopCount?: number;
  backgroundColor?: string;
  transparent?: boolean;
  hasAlpha?: boolean;
  iccpChunk?: Uint8Array;
  metadata?: WebpMetadataOptions;
  version?: string;
  sourceLabel?: string;
  includeAttribution?: boolean;
}

export interface ParsedWebpInfo {
  width: number;
  height: number;
  hasAlpha: boolean;
  isAnimated: boolean;
  loopCount?: number;
  frameCount: number;
  frames?: ParsedWebpFrameInfo[];
  hasXmp: boolean;
  xmpTitle?: string;
  xmpComment?: string;
}

interface RiffChunk {
  fourcc: string;
  payload: Uint8Array;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  );
}

function writeFourCC(bytes: Uint8Array, offset: number, fourcc: string): void {
  bytes[offset] = fourcc.charCodeAt(0);
  bytes[offset + 1] = fourcc.charCodeAt(1);
  bytes[offset + 2] = fourcc.charCodeAt(2);
  bytes[offset + 3] = fourcc.charCodeAt(3);
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function writeUint24LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
  bytes[offset + 2] = (value >> 16) & 0xff;
}

function paddedChunkLength(payloadLength: number): number {
  return 8 + payloadLength + (payloadLength & 1);
}

function buildChunkBytes(fourcc: string, payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_WEBP_CHUNK_PAYLOAD) {
    throw new Error(`WebP chunk "${fourcc}" exceeds 4 GiB payload limit`);
  }
  const total = paddedChunkLength(payload.length);
  const out = new Uint8Array(total);
  writeFourCC(out, 0, fourcc);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, payload.length, true);
  out.set(payload, 8);
  return out;
}

function validateRiffWebpHeader(bytes: Uint8Array): number {
  if (bytes.length < 12) {
    throw new Error('Invalid WebP container: buffer smaller than 12 bytes');
  }
  if (readFourCC(bytes, 0) !== 'RIFF' || readFourCC(bytes, 8) !== 'WEBP') {
    throw new Error('Invalid WebP container: missing RIFF/WEBP header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  if (riffSize < 4 || 8 + riffSize > bytes.length) {
    throw new Error(
      'Invalid WebP container: truncated or out-of-bounds RIFF size'
    );
  }
  return 8 + riffSize;
}

function parseRiffChunks(bytes: Uint8Array): RiffChunk[] {
  const end = validateRiffWebpHeader(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: RiffChunk[] = [];
  let offset = 12;

  while (offset < end) {
    if (chunks.length >= MAX_WEBP_CHUNKS) {
      throw new Error(
        `Invalid WebP container: chunk count exceeds ${MAX_WEBP_CHUNKS}`
      );
    }
    if (offset + 8 > end) {
      throw new Error('Invalid WebP container: truncated chunk header');
    }
    const fourcc = readFourCC(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;
    if (size > end - payloadStart) {
      throw new Error(
        `Invalid WebP container: chunk "${fourcc}" exceeds container bounds`
      );
    }
    const payload = bytes.subarray(payloadStart, payloadStart + size);
    chunks.push({ fourcc, payload });

    const step = 8 + size + (size & 1);
    offset = Math.min(end, offset + step);
  }

  return chunks;
}

function parseVp8Dimensions(payload: Uint8Array): {
  width: number;
  height: number;
} {
  if (
    payload.length < 10 ||
    payload[3] !== 0x9d ||
    payload[4] !== 0x01 ||
    payload[5] !== 0x2a
  ) {
    throw new Error('Invalid VP8 bitstream: missing keyframe sync code');
  }
  const rawW = payload[6] | (payload[7] << 8);
  const rawH = payload[8] | (payload[9] << 8);
  return {
    width: rawW & 0x3fff,
    height: rawH & 0x3fff,
  };
}

function parseVp8lHeader(payload: Uint8Array): {
  width: number;
  height: number;
  hasAlpha: boolean;
} {
  if (payload.length < 5 || payload[0] !== 0x2f) {
    throw new Error('Invalid VP8L bitstream: missing 0x2F signature');
  }
  const bits =
    payload[1] |
    (payload[2] << 8) |
    (payload[3] << 16) |
    ((payload[4] & 0xff) << 24);
  const width = (bits & 0x3fff) + 1;
  const height = ((bits >> 14) & 0x3fff) + 1;
  const hasAlpha = (payload[4] & 0x10) !== 0;
  return { width, height, hasAlpha };
}

function sanitizeXmlText(input: string): string {
  let cleaned = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Strip XML 1.0 disallowed C0 controls (except TAB 0x09, LF 0x0A, CR 0x0D), DEL 0x7F, and noncharacters 0xFFFE/0xFFFF
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      continue;
    }
    // Strip unpaired UTF-16 surrogates
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cleaned += input[i] + input[i + 1];
        i++;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    cleaned += input[i];
  }
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXmlText(input: string): string {
  return input
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/**
 * Build a standard Adobe XMP XML packet containing dc:title and dc:description.
 */
export function buildWebpXmpPacket(
  metadata?: WebpMetadataOptions,
  version?: string,
  sourceLabel?: string
): Uint8Array {
  const rawTitle = metadata?.title?.trim();
  const title = rawTitle
    ? rawTitle.slice(0, MAX_WEBP_METADATA_TEXT_CHARS)
    : undefined;
  const rawComment = metadata?.comment?.trim();
  const comment = rawComment
    ? rawComment.slice(0, MAX_WEBP_METADATA_TEXT_CHARS)
    : undefined;
  const description = mergeMetadataComments(
    comment || undefined,
    version,
    sourceLabel
  ).slice(0, MAX_WEBP_METADATA_TEXT_CHARS * 2);

  const titleBlock = title
    ? `      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${sanitizeXmlText(title)}</rdf:li></rdf:Alt></dc:title>\n`
    : '';
  const descBlock = `      <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${sanitizeXmlText(description)}</rdf:li></rdf:Alt></dc:description>\n`;

  const xmp =
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">\n' +
    '  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n' +
    '    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
    titleBlock +
    descBlock +
    '    </rdf:Description>\n' +
    '  </rdf:RDF>\n' +
    '</x:xmpmeta>\n' +
    '<?xpacket end="w"?>';

  return textEncoder.encode(xmp);
}

function parseHexColorBGRA(hex?: string): [number, number, number, number] {
  if (!hex) return [255, 255, 255, 255];
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [b, g, r, 255];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [b, g, r, 255];
  }
  return [255, 255, 255, 255];
}

function assertValidDimensions(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_WEBP_DIMENSION ||
    height > MAX_WEBP_DIMENSION
  ) {
    throw new Error(
      `WebP dimensions ${width}x${height} must be integers within 1..${MAX_WEBP_DIMENSION}`
    );
  }
}

function assembleRiffWebp(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let payloadTotal = 4; // 'WEBP'
  for (const chunk of chunks) {
    payloadTotal += chunk.length;
  }
  if (payloadTotal > 0xffffffff) {
    throw new Error('WebP container exceeds 4 GiB RIFF size limit');
  }

  const out = new Uint8Array(8 + payloadTotal);
  writeFourCC(out, 0, 'RIFF');
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, payloadTotal, true);
  writeFourCC(out, 8, 'WEBP');

  let offset = 12;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Extract compressed frame bitstream chunks (`ALPH`, `VP8 `, `VP8L`) and optional
 * container-level `ICCP` profile from a single-frame WebP image.
 */
export function extractWebpFramePayload(bytes: Uint8Array): ExtractedWebpFrame {
  const chunks = parseRiffChunks(bytes);
  const frameChunks: Uint8Array[] = [];
  let hasAlpha = false;
  let hasImageBitstream = false;
  let iccpChunk: Uint8Array | undefined;

  for (const chunk of chunks) {
    if (chunk.fourcc === 'ICCP' && !iccpChunk) {
      iccpChunk = new Uint8Array(chunk.payload);
      continue;
    }
    if (chunk.fourcc === 'ALPH') {
      if (hasAlpha) {
        throw new Error('Invalid WebP frame: duplicate ALPH chunk');
      }
      if (chunk.payload.length < 1) {
        throw new Error('Invalid WebP frame: empty ALPH chunk');
      }
      hasAlpha = true;
      frameChunks.push(buildChunkBytes('ALPH', chunk.payload));
      continue;
    }
    if (chunk.fourcc === 'VP8 ') {
      if (hasImageBitstream) {
        throw new Error('Invalid WebP frame: multiple image bitstream chunks');
      }
      const dims = parseVp8Dimensions(chunk.payload);
      assertValidDimensions(dims.width, dims.height);
      hasImageBitstream = true;
      frameChunks.push(buildChunkBytes('VP8 ', chunk.payload));
      continue;
    }
    if (chunk.fourcc === 'VP8L') {
      if (hasImageBitstream) {
        throw new Error('Invalid WebP frame: multiple image bitstream chunks');
      }
      hasImageBitstream = true;
      const vp8l = parseVp8lHeader(chunk.payload);
      assertValidDimensions(vp8l.width, vp8l.height);
      if (vp8l.hasAlpha) {
        hasAlpha = true;
      }
      frameChunks.push(buildChunkBytes('VP8L', chunk.payload));
    }
  }

  if (!hasImageBitstream) {
    throw new Error(
      'Invalid WebP frame: missing VP8 or VP8L image bitstream chunk'
    );
  }

  let totalLength = 0;
  for (const c of frameChunks) {
    totalLength += c.length;
  }
  const payload = new Uint8Array(totalLength);
  let offset = 0;
  for (const c of frameChunks) {
    payload.set(c, offset);
    offset += c.length;
  }

  return { payload, hasAlpha, iccpChunk };
}

/**
 * Compute the minimal WebP `ANMF` bounding rectangle covering all changed pixels
 * between `prevRgba` and `currRgba`. Returns full canvas for frame 0 (`prevRgba === null`),
 * `null` when both frames are visually identical, or an even-origin crop rect `(x, y, width, height)`.
 */
export function computeWebpDeltaRect(
  prevRgba: Uint8ClampedArray | Uint8Array | null,
  currRgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  isTransparent: boolean
): WebpCropRect | null {
  assertValidDimensions(width, height);
  const expectedBytes = width * height * 4;
  if (currRgba.length !== expectedBytes) {
    throw new Error(
      `WebP delta current frame byteLength (${currRgba.length}) does not match ${width}x${height} RGBA (${expectedBytes})`
    );
  }
  if (prevRgba === null) {
    return { x: 0, y: 0, width, height };
  }
  if (prevRgba.length !== expectedBytes) {
    throw new Error(
      `WebP delta previous frame byteLength (${prevRgba.length}) does not match ${width}x${height} RGBA (${expectedBytes})`
    );
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let py = 0; py < height; py++) {
    const rowOffset = py * width * 4;
    for (let px = 0; px < width; px++) {
      const idx = rowOffset + px * 4;
      const a0 = prevRgba[idx + 3];
      const a1 = currRgba[idx + 3];
      if (isTransparent && a0 === 0 && a1 === 0) {
        continue;
      }
      if (
        prevRgba[idx] !== currRgba[idx] ||
        prevRgba[idx + 1] !== currRgba[idx + 1] ||
        prevRgba[idx + 2] !== currRgba[idx + 2] ||
        a0 !== a1
      ) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const x = minX & ~1;
  const y = minY & ~1;
  return {
    x,
    y,
    width: maxX - x + 1,
    height: maxY - y + 1,
  };
}

/**
 * Mux single-frame WebP payloads into an animated RIFF WebP container in one pass,
 * writing directly into a single pre-sized allocation to avoid multi-x heap spikes.
 */
export function muxAnimatedWebp(
  frames: MuxWebpFrameInput[],
  options: MuxAnimatedWebpOptions
): Uint8Array<ArrayBuffer> {
  if (frames.length === 0) {
    throw new Error('Cannot mux animated WebP with 0 frames');
  }
  if (frames.length > MAX_WEBP_CHUNKS - 4) {
    throw new Error(
      `Animated WebP frame count (${frames.length}) exceeds chunk safety limit`
    );
  }
  assertValidDimensions(options.width, options.height);

  const loopCount = options.loopCount ?? 0;
  if (!Number.isInteger(loopCount) || loopCount < 0 || loopCount > 65535) {
    throw new Error(`Invalid WebP loop count: ${loopCount}`);
  }

  const iccpChunk =
    options.iccpChunk && options.iccpChunk.length > 0
      ? options.iccpChunk
      : undefined;
  if (iccpChunk && iccpChunk.length > MAX_WEBP_CHUNK_PAYLOAD) {
    throw new Error('WebP ICCP chunk exceeds 4 GiB payload limit');
  }

  const includeXmp =
    options.includeAttribution !== false ||
    Boolean(
      options.metadata?.title?.trim() || options.metadata?.comment?.trim()
    );
  const xmpPayload = includeXmp
    ? buildWebpXmpPacket(options.metadata, options.version, options.sourceLabel)
    : undefined;

  let vp8xFlags = VP8X_FLAG_ANIMATION;
  if (options.hasAlpha || options.transparent) {
    vp8xFlags |= VP8X_FLAG_ALPHA;
  }
  if (iccpChunk) {
    vp8xFlags |= VP8X_FLAG_ICCP;
  }
  if (xmpPayload) {
    vp8xFlags |= VP8X_FLAG_XMP;
  }

  const bgra = options.transparent
    ? ([0, 0, 0, 0] as const)
    : parseHexColorBGRA(options.backgroundColor);

  let payloadTotal =
    4 + // 'WEBP'
    paddedChunkLength(10) + // VP8X
    (iccpChunk ? paddedChunkLength(iccpChunk.length) : 0) +
    paddedChunkLength(6) + // ANIM
    (xmpPayload ? paddedChunkLength(xmpPayload.length) : 0);

  const resolvedFrames: Array<{
    payload: Uint8Array;
    x: number;
    y: number;
    width: number;
    height: number;
    durationMs: number;
    flags: number;
  }> = [];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (!Number.isFinite(frame.durationMs)) {
      throw new Error(
        `Invalid non-finite WebP duration at frame ${i}: ${frame.durationMs}`
      );
    }
    const frameX = frame.x ?? 0;
    const frameY = frame.y ?? 0;
    const frameW = frame.width ?? options.width - frameX;
    const frameH = frame.height ?? options.height - frameY;
    if (
      !Number.isInteger(frameX) ||
      !Number.isInteger(frameY) ||
      frameX < 0 ||
      frameY < 0 ||
      (frameX & 1) !== 0 ||
      (frameY & 1) !== 0
    ) {
      throw new Error(
        `Invalid WebP ANMF offset (${frameX}, ${frameY}) at frame ${i}: must be even non-negative integers`
      );
    }
    assertValidDimensions(frameW, frameH);
    if (frameX + frameW > options.width || frameY + frameH > options.height) {
      throw new Error(
        `WebP ANMF frame ${i} rect (${frameX},${frameY} ${frameW}x${frameH}) exceeds canvas ${options.width}x${options.height}`
      );
    }

    const anmfPayloadSize = 16 + frame.payload.length;
    if (anmfPayloadSize > MAX_WEBP_CHUNK_PAYLOAD) {
      throw new Error(`WebP ANMF frame ${i} exceeds 4 GiB payload limit`);
    }
    payloadTotal += paddedChunkLength(anmfPayloadSize);

    const disposeToBg = frame.disposeToBackground ?? true;
    const blend = frame.blend ?? false;
    resolvedFrames.push({
      payload: frame.payload,
      x: frameX,
      y: frameY,
      width: frameW,
      height: frameH,
      durationMs: Math.max(
        1,
        Math.min(MAX_WEBP_FRAME_DURATION_MS, Math.round(frame.durationMs))
      ),
      flags:
        (disposeToBg ? ANMF_FLAG_DISPOSE_BG : 0) |
        (blend ? 0 : ANMF_FLAG_NO_BLEND),
    });
  }

  if (payloadTotal > MAX_WEBP_CHUNK_PAYLOAD) {
    throw new Error('WebP container exceeds 4 GiB RIFF size limit');
  }

  const out = new Uint8Array(8 + payloadTotal);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  writeFourCC(out, 0, 'RIFF');
  view.setUint32(4, payloadTotal, true);
  writeFourCC(out, 8, 'WEBP');

  let offset = 12;

  // VP8X (10-byte payload)
  writeFourCC(out, offset, 'VP8X');
  view.setUint32(offset + 4, 10, true);
  out[offset + 8] = vp8xFlags;
  writeUint24LE(out, offset + 12, options.width - 1);
  writeUint24LE(out, offset + 15, options.height - 1);
  offset += paddedChunkLength(10);

  // Optional container-level ICCP
  if (iccpChunk) {
    writeFourCC(out, offset, 'ICCP');
    view.setUint32(offset + 4, iccpChunk.length, true);
    out.set(iccpChunk, offset + 8);
    offset += paddedChunkLength(iccpChunk.length);
  }

  // ANIM (6-byte payload)
  writeFourCC(out, offset, 'ANIM');
  view.setUint32(offset + 4, 6, true);
  out[offset + 8] = bgra[0];
  out[offset + 9] = bgra[1];
  out[offset + 10] = bgra[2];
  out[offset + 11] = bgra[3];
  view.setUint16(offset + 12, loopCount, true);
  offset += paddedChunkLength(6);

  // ANMF frames written directly in-place without intermediate per-frame copies
  for (const frame of resolvedFrames) {
    const anmfPayloadSize = 16 + frame.payload.length;
    writeFourCC(out, offset, 'ANMF');
    view.setUint32(offset + 4, anmfPayloadSize, true);
    writeUint24LE(out, offset + 8, frame.x >>> 1);
    writeUint24LE(out, offset + 11, frame.y >>> 1);
    writeUint24LE(out, offset + 14, frame.width - 1);
    writeUint24LE(out, offset + 17, frame.height - 1);
    writeUint24LE(out, offset + 20, frame.durationMs);
    out[offset + 23] = frame.flags;
    out.set(frame.payload, offset + 24);
    offset += paddedChunkLength(anmfPayloadSize);
  }

  // Optional container-level XMP
  if (xmpPayload) {
    writeFourCC(out, offset, 'XMP ');
    view.setUint32(offset + 4, xmpPayload.length, true);
    out.set(xmpPayload, offset + 8);
  }

  return out;
}

/**
 * Inject or replace an XMP metadata chunk in an existing WebP container (CLI/standalone).
 * Automatically promotes simple `VP8 ` / `VP8L` WebP containers to `VP8X` when needed.
 */
export function injectWebpMetadata(
  webpBytes: Uint8Array,
  metadata?: WebpMetadataOptions,
  version?: string,
  sourceLabel?: string
): Uint8Array<ArrayBuffer> {
  const chunks = parseRiffChunks(webpBytes);
  const xmpPayload = buildWebpXmpPacket(metadata, version, sourceLabel);

  const existingVp8x = chunks.find((c) => c.fourcc === 'VP8X');
  let vp8xPayload: Uint8Array;

  if (existingVp8x) {
    if (existingVp8x.payload.length !== 10) {
      throw new Error(
        `Invalid WebP container: VP8X chunk must be 10 bytes (got ${existingVp8x.payload.length})`
      );
    }
    const existingW = readUint24LE(existingVp8x.payload, 4) + 1;
    const existingH = readUint24LE(existingVp8x.payload, 7) + 1;
    assertValidDimensions(existingW, existingH);
    vp8xPayload = new Uint8Array(existingVp8x.payload);
    vp8xPayload[0] |= VP8X_FLAG_XMP;
  } else {
    let width: number;
    let height: number;
    let hasAlpha = chunks.some((c) => c.fourcc === 'ALPH');
    const hasIccp = chunks.some((c) => c.fourcc === 'ICCP');

    const vp8Chunk = chunks.find((c) => c.fourcc === 'VP8 ');
    const vp8lChunk = chunks.find((c) => c.fourcc === 'VP8L');
    if (vp8Chunk) {
      const dims = parseVp8Dimensions(vp8Chunk.payload);
      width = dims.width;
      height = dims.height;
    } else if (vp8lChunk) {
      const info = parseVp8lHeader(vp8lChunk.payload);
      width = info.width;
      height = info.height;
      if (info.hasAlpha) hasAlpha = true;
    } else {
      throw new Error(
        'Invalid WebP container: missing VP8X, VP8, or VP8L chunk'
      );
    }

    assertValidDimensions(width, height);
    vp8xPayload = new Uint8Array(10);
    vp8xPayload[0] =
      VP8X_FLAG_XMP |
      (hasAlpha ? VP8X_FLAG_ALPHA : 0) |
      (hasIccp ? VP8X_FLAG_ICCP : 0);
    writeUint24LE(vp8xPayload, 4, width - 1);
    writeUint24LE(vp8xPayload, 7, height - 1);
  }

  const outChunks: Uint8Array[] = [buildChunkBytes('VP8X', vp8xPayload)];
  for (const chunk of chunks) {
    if (chunk.fourcc === 'VP8X' || chunk.fourcc === 'XMP ') {
      continue;
    }
    outChunks.push(buildChunkBytes(chunk.fourcc, chunk.payload));
  }
  outChunks.push(buildChunkBytes('XMP ', xmpPayload));

  return assembleRiffWebp(outChunks);
}

function extractXmpTagText(xml: string, tagName: string): string | undefined {
  const openToken = `<${tagName}>`;
  const openIdx = xml.indexOf(openToken);
  if (openIdx === -1) return undefined;
  const closeToken = `</${tagName}>`;
  const closeIdx = xml.indexOf(closeToken, openIdx + openToken.length);
  if (closeIdx === -1) return undefined;
  const segment = xml.slice(openIdx + openToken.length, closeIdx);
  const liOpen = segment.indexOf('<rdf:li');
  if (liOpen === -1) return undefined;
  const liTagEnd = segment.indexOf('>', liOpen + 7);
  if (liTagEnd === -1) return undefined;
  const liClose = segment.indexOf('</rdf:li>', liTagEnd + 1);
  if (liClose === -1) return undefined;
  return unescapeXmlText(segment.slice(liTagEnd + 1, liClose));
}

/**
 * Inspect a WebP buffer and return container dimensions, alpha, animation, loop, and XMP info.
 */
export function parseWebpInfo(webpBytes: Uint8Array): ParsedWebpInfo {
  const chunks = parseRiffChunks(webpBytes);
  let width = 0;
  let height = 0;
  let sawPrimaryDimensions = false;
  let hasVp8x = false;
  let vp8xWidth = 0;
  let vp8xHeight = 0;
  let hasAlpha = false;
  let isAnimated = false;
  let loopCount: number | undefined;
  let frameCount = 0;
  const parsedFrames: ParsedWebpFrameInfo[] = [];
  let hasXmp = false;
  let xmpTitle: string | undefined;
  let xmpComment: string | undefined;

  for (const chunk of chunks) {
    if (chunk.fourcc === 'VP8X') {
      if (hasVp8x) {
        throw new Error('Invalid WebP container: duplicate VP8X chunk');
      }
      if (chunk.payload.length !== 10) {
        throw new Error(
          `Invalid WebP container: VP8X chunk must be 10 bytes (got ${chunk.payload.length})`
        );
      }
      const flags = chunk.payload[0];
      hasAlpha = hasAlpha || (flags & VP8X_FLAG_ALPHA) !== 0;
      isAnimated = isAnimated || (flags & VP8X_FLAG_ANIMATION) !== 0;
      hasXmp = hasXmp || (flags & VP8X_FLAG_XMP) !== 0;
      width = readUint24LE(chunk.payload, 4) + 1;
      height = readUint24LE(chunk.payload, 7) + 1;
      assertValidDimensions(width, height);
      hasVp8x = true;
      vp8xWidth = width;
      vp8xHeight = height;
      sawPrimaryDimensions = true;
    } else if (chunk.fourcc === 'ANIM' && chunk.payload.length >= 6) {
      isAnimated = true;
      loopCount = new DataView(
        chunk.payload.buffer,
        chunk.payload.byteOffset,
        chunk.payload.byteLength
      ).getUint16(4, true);
    } else if (chunk.fourcc === 'ANMF') {
      if (chunk.payload.length < 16) {
        throw new Error(
          `Invalid WebP ANMF frame: header smaller than 16 bytes (got ${chunk.payload.length})`
        );
      }
      const frameX = readUint24LE(chunk.payload, 0) * 2;
      const frameY = readUint24LE(chunk.payload, 3) * 2;
      const frameW = readUint24LE(chunk.payload, 6) + 1;
      const frameH = readUint24LE(chunk.payload, 9) + 1;
      const durationMs = readUint24LE(chunk.payload, 12);
      const anmfFlags = chunk.payload[15];
      assertValidDimensions(frameW, frameH);
      if (
        frameX + frameW > MAX_WEBP_DIMENSION ||
        frameY + frameH > MAX_WEBP_DIMENSION
      ) {
        throw new Error(
          `Invalid WebP ANMF frame rect (${frameX},${frameY} ${frameW}x${frameH}) exceeds ${MAX_WEBP_DIMENSION}px limit`
        );
      }

      frameCount++;
      parsedFrames.push({
        x: frameX,
        y: frameY,
        width: frameW,
        height: frameH,
        durationMs,
        disposeToBackground: (anmfFlags & ANMF_FLAG_DISPOSE_BG) !== 0,
        blend: (anmfFlags & ANMF_FLAG_NO_BLEND) === 0,
      });

      if (chunk.payload.length > 16) {
        const subBytes = chunk.payload.subarray(16);
        const subView = new DataView(
          subBytes.buffer,
          subBytes.byteOffset,
          subBytes.byteLength
        );
        let subOff = 0;
        let subChunks = 0;
        while (subOff < subBytes.length) {
          if (subChunks >= MAX_WEBP_CHUNKS) {
            throw new Error(
              `Invalid WebP ANMF frame: subchunk count exceeds ${MAX_WEBP_CHUNKS}`
            );
          }
          if (subOff + 8 > subBytes.length) {
            throw new Error(
              'Invalid WebP ANMF frame: truncated subchunk header'
            );
          }
          const sf = readFourCC(subBytes, subOff);
          const ss = subView.getUint32(subOff + 4, true);
          const subPayloadStart = subOff + 8;
          if (ss > subBytes.length - subPayloadStart) {
            throw new Error(
              `Invalid WebP ANMF frame: subchunk "${sf}" exceeds frame bounds`
            );
          }
          if (sf === 'ALPH') {
            if (ss < 1) {
              throw new Error('Invalid WebP ANMF frame: empty ALPH subchunk');
            }
            hasAlpha = true;
          } else if (sf === 'VP8 ') {
            const vp8 = parseVp8Dimensions(
              subBytes.subarray(subPayloadStart, subPayloadStart + ss)
            );
            assertValidDimensions(vp8.width, vp8.height);
            if (vp8.width > frameW || vp8.height > frameH) {
              throw new Error(
                `Invalid WebP ANMF frame: VP8 bitstream (${vp8.width}x${vp8.height}) exceeds frame bounds (${frameW}x${frameH})`
              );
            }
          } else if (sf === 'VP8L') {
            const vp8l = parseVp8lHeader(
              subBytes.subarray(subPayloadStart, subPayloadStart + ss)
            );
            assertValidDimensions(vp8l.width, vp8l.height);
            if (vp8l.width > frameW || vp8l.height > frameH) {
              throw new Error(
                `Invalid WebP ANMF frame: VP8L bitstream (${vp8l.width}x${vp8l.height}) exceeds frame bounds (${frameW}x${frameH})`
              );
            }
            if (vp8l.hasAlpha) {
              hasAlpha = true;
            }
          }
          subChunks++;
          const step = 8 + ss + (ss & 1);
          subOff = Math.min(subBytes.length, subOff + step);
        }
      }
    } else if (chunk.fourcc === 'VP8 ' && !sawPrimaryDimensions) {
      const dims = parseVp8Dimensions(chunk.payload);
      assertValidDimensions(dims.width, dims.height);
      width = dims.width;
      height = dims.height;
      sawPrimaryDimensions = true;
      frameCount = Math.max(frameCount, 1);
    } else if (chunk.fourcc === 'VP8L' && !sawPrimaryDimensions) {
      const info = parseVp8lHeader(chunk.payload);
      assertValidDimensions(info.width, info.height);
      width = info.width;
      height = info.height;
      sawPrimaryDimensions = true;
      hasAlpha = hasAlpha || info.hasAlpha;
      frameCount = Math.max(frameCount, 1);
    } else if (chunk.fourcc === 'ALPH') {
      hasAlpha = true;
    } else if (chunk.fourcc === 'XMP ') {
      hasXmp = true;
      if (chunk.payload.length <= MAX_WEBP_XMP_PARSE_BYTES) {
        const xml = textDecoder.decode(chunk.payload);
        xmpTitle = extractXmpTagText(xml, 'dc:title') ?? xmpTitle;
        xmpComment = extractXmpTagText(xml, 'dc:description') ?? xmpComment;
      }
    }
  }

  if (hasVp8x) {
    for (const frame of parsedFrames) {
      if (
        frame.x + frame.width > vp8xWidth ||
        frame.y + frame.height > vp8xHeight
      ) {
        throw new Error(
          `Invalid WebP ANMF frame rect (${frame.x},${frame.y} ${frame.width}x${frame.height}) exceeds VP8X canvas ${vp8xWidth}x${vp8xHeight}`
        );
      }
    }
  }

  return {
    width,
    height,
    hasAlpha,
    isAnimated,
    loopCount,
    frameCount,
    ...(parsedFrames.length > 0 ? { frames: parsedFrames } : {}),
    hasXmp,
    xmpTitle,
    xmpComment,
  };
}
