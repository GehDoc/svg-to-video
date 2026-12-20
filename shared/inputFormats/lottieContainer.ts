import { Gunzip, Unzip, UnzipInflate } from 'fflate';
import {
  getInputByteLength,
  isInputBinaryData,
  type InputBinaryData,
  type InputProbeResult,
  type InputSource,
} from './types.js';
import {
  isPlainObject,
  probeParsedLottie,
  validateParsedLottie,
} from './providers/LottieInputProvider.js';

export const MAX_COMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_DECOMPRESSED_TGS_BYTES = 16 * 1024 * 1024; // 16 MiB
export const MAX_ZIP_ENTRIES = 256;
export const MAX_ZIP_ENTRY_BYTES = 16 * 1024 * 1024; // 16 MiB per file
export const MAX_ZIP_TOTAL_BYTES = 32 * 1024 * 1024; // 32 MiB total uncompressed
const STREAM_CHUNK_BYTES = 4096;

export interface UnpackedLottieResult {
  parsed: Record<string, unknown>;
  json: string;
  warnings: string[];
}

interface DotLottieCacheEntry {
  probed?: UnpackedLottieResult;
  inlined?: UnpackedLottieResult;
}

interface UnpackedTgsCacheEntry {
  json: string;
  warnings: string[];
  probe: InputProbeResult;
}

const dotLottieCache = new WeakMap<InputBinaryData, DotLottieCacheEntry>();
const tgsCache = new WeakMap<InputBinaryData, UnpackedTgsCacheEntry>();

export function toUint8Array(data: unknown): Uint8Array {
  if (!isInputBinaryData(data)) {
    throw new Error('Expected binary ArrayBuffer or Uint8Array payload.');
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array(data);
}

export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05)
  );
}

function concatChunks(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function decompressGzipBounded(
  bytes: Uint8Array,
  maxOutputBytes: number = MAX_DECOMPRESSED_TGS_BYTES
): string {
  if (!isGzipBytes(bytes) || bytes.byteLength < 18) {
    throw new Error('Invalid TGS archive: missing or truncated GZIP header.');
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let sawFinal = false;

  const gunzip = new Gunzip((chunk, final) => {
    totalBytes += chunk.length;
    if (totalBytes > maxOutputBytes) {
      throw new Error(
        `TGS decompressed payload exceeds maximum size (${maxOutputBytes} bytes).`
      );
    }
    if (chunk.length > 0) {
      chunks.push(chunk);
    }
    if (final) {
      sawFinal = true;
    }
  });

  for (let offset = 0; offset < bytes.length; offset += STREAM_CHUNK_BYTES) {
    const end = Math.min(offset + STREAM_CHUNK_BYTES, bytes.length);
    const slice = bytes.subarray(offset, end);
    gunzip.push(slice, end === bytes.length);
  }

  const trailerView = new DataView(
    bytes.buffer,
    bytes.byteOffset + bytes.byteLength - 4,
    4
  );
  const expectedIsize = trailerView.getUint32(0, true);
  if (!sawFinal || totalBytes >>> 0 !== expectedIsize) {
    throw new Error('Invalid TGS archive: truncated or corrupt GZIP stream.');
  }

  const decompressed = concatChunks(chunks, totalBytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(decompressed);
  } catch {
    throw new Error('Invalid TGS archive: decompressed payload is not UTF-8.');
  }
}

export function normalizeZipEntryPath(rawPath: string): string {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new Error(`Unsafe ZIP entry path rejected: "${rawPath}".`);
  }
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    throw new Error(`Unsafe absolute ZIP entry path rejected: "${rawPath}".`);
  }

  const trimmedTrailing = rawPath.endsWith('/')
    ? rawPath.slice(0, -1)
    : rawPath;
  if (!trimmedTrailing) {
    return '';
  }

  const segments = trimmedTrailing.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new Error(`Unsafe ZIP path traversal rejected: "${rawPath}".`);
    }
  }
  return segments.join('/');
}

export function extractZipEntriesBounded(
  bytes: Uint8Array,
  limits: {
    maxEntries?: number;
    maxEntryBytes?: number;
    maxTotalBytes?: number;
  } = {}
): Map<string, Uint8Array> {
  if (!isZipBytes(bytes)) {
    throw new Error('Invalid dotLottie archive: missing ZIP header signature.');
  }

  const maxEntries = limits.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxEntryBytes = limits.maxEntryBytes ?? MAX_ZIP_ENTRY_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_ZIP_TOTAL_BYTES;

  const entries = new Map<string, Uint8Array>();
  let entryCount = 0;
  let totalBytes = 0;
  let activeIncomplete = 0;

  const unzip = new Unzip((file) => {
    entryCount += 1;
    if (entryCount > maxEntries) {
      throw new Error(
        `dotLottie archive exceeds maximum entry limit (${maxEntries}).`
      );
    }

    const isDirectory = file.name.endsWith('/');
    const normalizedPath = normalizeZipEntryPath(file.name);
    if (isDirectory) {
      return;
    }

    if (entries.has(normalizedPath)) {
      throw new Error(
        `Invalid dotLottie archive: duplicate ZIP entry "${normalizedPath}".`
      );
    }

    if (file.compression !== 0 && file.compression !== 8) {
      throw new Error(
        `Unsupported ZIP compression method (${file.compression}) in dotLottie entry "${normalizedPath}".`
      );
    }

    const fileChunks: Uint8Array[] = [];
    let entryBytes = 0;
    activeIncomplete += 1;

    file.ondata = (err, data, final) => {
      if (err) {
        throw new Error(
          `Corrupt dotLottie ZIP entry "${normalizedPath}": ${err.message}`
        );
      }

      entryBytes += data.length;
      if (entryBytes > maxEntryBytes) {
        throw new Error(
          `dotLottie entry "${normalizedPath}" exceeds maximum size (${maxEntryBytes} bytes).`
        );
      }

      totalBytes += data.length;
      if (totalBytes > maxTotalBytes) {
        throw new Error(
          `dotLottie decompressed archive exceeds maximum total size (${maxTotalBytes} bytes).`
        );
      }

      if (data.length > 0) {
        fileChunks.push(data);
      }

      if (final) {
        activeIncomplete -= 1;
        entries.set(normalizedPath, concatChunks(fileChunks, entryBytes));
      }
    };

    file.start();
  });
  unzip.register(UnzipInflate);

  for (let offset = 0; offset < bytes.length; offset += STREAM_CHUNK_BYTES) {
    const end = Math.min(offset + STREAM_CHUNK_BYTES, bytes.length);
    unzip.push(bytes.subarray(offset, end), end === bytes.length);
  }

  if (activeIncomplete > 0) {
    throw new Error(
      'Invalid dotLottie archive: truncated or incomplete ZIP stream.'
    );
  }

  return entries;
}

export function detectSafeRasterMime(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;

  // Reject XML/SVG/HTML disguises regardless of extension
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 64)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html')
  ) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF: GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  // BMP: BM + valid DIB header size (12, 40, 52, 56, 64, 108, 124)
  if (bytes.length >= 18 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const dibHeaderSize = new DataView(
      bytes.buffer,
      bytes.byteOffset + 14,
      4
    ).getUint32(0, true);
    if ([12, 40, 52, 56, 64, 108, 124].includes(dibHeaderSize)) {
      return 'image/bmp';
    }
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // AVIF: ISO BMFF box 'ftyp' with 4-byte aligned 'avif' or 'avis' major/compatible brand
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const ascii = new TextDecoder('ascii');
    const majorBrand = ascii.decode(bytes.subarray(8, 12));
    if (majorBrand === 'avif' || majorBrand === 'avis') {
      return 'image/avif';
    }
    const boxSize = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(
      0,
      false
    );
    const brandLimit = Math.min(bytes.length, boxSize >= 12 ? boxSize : 64, 64);
    for (let offset = 16; offset + 4 <= brandLimit; offset += 4) {
      const compatBrand = ascii.decode(bytes.subarray(offset, offset + 4));
      if (compatBrand === 'avif' || compatBrand === 'avis') {
        return 'image/avif';
      }
    }
  }

  return null;
}

function encodeBase64Bytes(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength
    ).toString('base64');
  }
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(
      String.fromCharCode(
        ...bytes.subarray(i, Math.min(i + step, bytes.length))
      )
    );
  }
  return btoa(chunks.join(''));
}

function assertSafeAnimationId(id: string): string {
  const trimmed = id.trim();
  if (
    !trimmed ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0')
  ) {
    throw new Error(
      `Invalid dotLottie animation ID in manifest.json: "${id}".`
    );
  }
  return trimmed;
}

function selectDotLottieAnimationJson(entries: Map<string, Uint8Array>): {
  rawJson: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  const manifestBytes = entries.get('manifest.json');
  let animationBytes: Uint8Array | undefined;

  if (manifestBytes) {
    let manifest: unknown;
    try {
      manifest = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes)
      );
    } catch {
      throw new Error('Invalid dotLottie archive: malformed manifest.json.');
    }

    if (
      !isPlainObject(manifest) ||
      !Array.isArray(manifest.animations) ||
      manifest.animations.length === 0
    ) {
      throw new Error(
        'Invalid dotLottie archive: manifest.json must define a non-empty animations array.'
      );
    }

    const requestedActiveId =
      typeof manifest.activeAnimationId === 'string' &&
      manifest.activeAnimationId.trim().length > 0
        ? assertSafeAnimationId(manifest.activeAnimationId)
        : undefined;

    let selectedAnim = manifest.animations.find(
      (entry) =>
        isPlainObject(entry) &&
        typeof entry.id === 'string' &&
        requestedActiveId !== undefined &&
        entry.id.trim() === requestedActiveId
    );
    if (!selectedAnim) {
      selectedAnim = manifest.animations[0];
    }

    if (!isPlainObject(selectedAnim) || typeof selectedAnim.id !== 'string') {
      throw new Error(
        'Invalid dotLottie archive: active animation entry is missing a string "id".'
      );
    }

    const animId = assertSafeAnimationId(selectedAnim.id);
    if (manifest.animations.length > 1) {
      warnings.push(
        `Multi-animation dotLottie bundle detected (${manifest.animations.length} animations); converting active animation "${animId}".`
      );
    }

    const candidates = [
      `animations/${animId}.json`,
      `a/${animId}.json`,
      `${animId}.json`,
    ];
    for (const candidate of candidates) {
      animationBytes = entries.get(candidate);
      if (animationBytes) break;
    }

    if (!animationBytes) {
      throw new Error(
        `Invalid dotLottie archive: animation payload "${animId}.json" referenced by manifest.json was not found.`
      );
    }
  } else {
    const jsonCandidates = Array.from(entries.keys()).filter((key) => {
      if (!key.toLowerCase().endsWith('.json')) return false;
      const base = key.split('/').pop() || '';
      if (base.startsWith('._')) return false;
      return (
        key.startsWith('animations/') ||
        key.startsWith('a/') ||
        !key.includes('/')
      );
    });

    if (jsonCandidates.length === 0) {
      throw new Error(
        'Invalid dotLottie archive: no animation JSON file or manifest.json found.'
      );
    }
    if (jsonCandidates.length > 1) {
      warnings.push(
        `dotLottie archive has no manifest.json and multiple JSON files; converting "${jsonCandidates[0]}".`
      );
    }
    animationBytes = entries.get(jsonCandidates[0]);
  }

  try {
    return {
      rawJson: new TextDecoder('utf-8', { fatal: true }).decode(animationBytes),
      warnings,
    };
  } catch {
    throw new Error(
      'Invalid dotLottie archive: animation JSON payload is not valid UTF-8.'
    );
  }
}

function resolveZipImageAsset(
  entries: Map<string, Uint8Array>,
  uValue: string,
  pValue: string
): { mime: string; bytes: Uint8Array } {
  if (
    /^(https?:|file:|ftp:|data:|\/\/)/i.test(pValue) ||
    /^(https?:|file:|ftp:|\/\/)/i.test(uValue)
  ) {
    throw new Error(
      'External Lottie asset URLs inside dotLottie archives are blocked for security reasons.'
    );
  }

  const cleanP = normalizeZipEntryPath(pValue.replace(/^\/+/, ''));
  const rawU = uValue.trim();
  const cleanU = rawU
    ? normalizeZipEntryPath(rawU.replace(/^\/+|\/+$/g, ''))
    : '';

  const candidatePaths: string[] = [];
  if (cleanU) {
    candidatePaths.push(`${cleanU}/${cleanP}`);
  }
  candidatePaths.push(cleanP);
  candidatePaths.push(`images/${cleanP}`);
  candidatePaths.push(`i/${cleanP}`);
  candidatePaths.push(`assets/images/${cleanP}`);

  let assetBytes: Uint8Array | undefined;
  for (const candidate of candidatePaths) {
    assetBytes = entries.get(candidate);
    if (assetBytes) break;
  }

  if (!assetBytes) {
    throw new Error(
      `Invalid dotLottie archive: referenced image asset "${cleanU ? `${cleanU}/` : ''}${cleanP}" was not found.`
    );
  }

  const mime = detectSafeRasterMime(assetBytes);
  if (!mime) {
    throw new Error(
      `Unsupported or unsafe image asset "${cleanP}" inside dotLottie archive. Only PNG, JPEG, WebP, GIF, BMP, and AVIF raster images are allowed.`
    );
  }

  return { mime, bytes: assetBytes };
}

function resolveDotLottieAssets(
  rawParsed: Record<string, unknown>,
  entries: Map<string, Uint8Array>,
  inlineAssets: boolean
): Record<string, unknown> {
  if (!Array.isArray(rawParsed.assets)) {
    return rawParsed;
  }

  const resolvedAssets = rawParsed.assets.map((asset) => {
    if (!isPlainObject(asset)) return asset;
    // Leave precomposition assets untouched
    if (Array.isArray(asset.layers) && asset.p === undefined) {
      return asset;
    }
    if (typeof asset.p !== 'string' || asset.p.trim() === '') {
      return asset;
    }

    const pVal = asset.p.trim();
    const uVal = typeof asset.u === 'string' ? asset.u.trim() : '';

    // Inline data URI already present inside the animation JSON
    if (pVal.toLowerCase().startsWith('data:')) {
      if (uVal !== '') {
        throw new Error(
          'External Lottie asset base paths (assets[].u) are blocked for security reasons.'
        );
      }
      return asset;
    }

    const { mime, bytes } = resolveZipImageAsset(entries, uVal, pVal);
    return {
      ...asset,
      u: '',
      e: 1,
      p: inlineAssets
        ? `data:${mime};base64,${encodeBase64Bytes(bytes)}`
        : 'data:image/png;base64,AA==',
    };
  });

  return {
    ...rawParsed,
    assets: resolvedAssets,
  };
}

export function unpackDotLottie(
  data: InputBinaryData,
  options: { inlineAssets?: boolean; maxPayloadBytes?: number } = {}
): UnpackedLottieResult {
  const inlineAssets = options.inlineAssets ?? true;
  const rawLimit = options.maxPayloadBytes ?? MAX_COMPRESSED_BYTES;
  const maxCompressed = Number.isFinite(rawLimit)
    ? Math.min(MAX_COMPRESSED_BYTES, rawLimit)
    : 0;
  const byteLength = getInputByteLength(data);
  if (byteLength > maxCompressed) {
    throw new Error(
      `dotLottie payload exceeds maximum allowed size (${maxCompressed} bytes).`
    );
  }

  const cached = dotLottieCache.get(data);
  if (inlineAssets && cached?.inlined) {
    return cached.inlined;
  }
  if (!inlineAssets && (cached?.probed || cached?.inlined)) {
    return (cached.probed || cached.inlined)!;
  }

  const bytes = toUint8Array(data);
  const entries = extractZipEntriesBounded(bytes);
  const { rawJson, warnings: bundleWarnings } =
    selectDotLottieAnimationJson(entries);

  let rawParsed: unknown;
  try {
    rawParsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error(
      'Invalid dotLottie archive: animation payload contains malformed JSON.'
    );
  }

  if (!isPlainObject(rawParsed)) {
    throw new Error(
      'Invalid dotLottie archive: animation JSON root must be an object.'
    );
  }

  const resolvedObj = resolveDotLottieAssets(rawParsed, entries, inlineAssets);
  const validation = validateParsedLottie(resolvedObj, bundleWarnings);
  if (!validation.result.valid || !validation.parsed) {
    throw new Error(
      validation.result.reason || 'Invalid dotLottie animation payload.'
    );
  }

  const result: UnpackedLottieResult = {
    parsed: validation.parsed,
    json: inlineAssets ? JSON.stringify(validation.parsed) : '',
    warnings: validation.result.warnings ?? [],
  };

  const nextCache: DotLottieCacheEntry = cached ?? {};
  if (inlineAssets) {
    nextCache.inlined = result;
  } else {
    nextCache.probed = result;
  }
  dotLottieCache.set(data, nextCache);

  return result;
}

export interface UnpackedTgsSummary {
  json: string;
  warnings: string[];
  probe: InputProbeResult;
}

export function unpackTgsSummary(
  data: InputBinaryData,
  maxPayloadBytes?: number
): UnpackedTgsSummary {
  const rawLimit = maxPayloadBytes ?? MAX_COMPRESSED_BYTES;
  const maxCompressed = Number.isFinite(rawLimit)
    ? Math.min(MAX_COMPRESSED_BYTES, rawLimit)
    : 0;
  if (getInputByteLength(data) > maxCompressed) {
    throw new Error(
      `TGS payload exceeds maximum allowed size (${maxCompressed} bytes).`
    );
  }

  const cached = tgsCache.get(data);
  if (cached) {
    return cached;
  }

  const bytes = toUint8Array(data);
  const rawJson = decompressGzipBounded(bytes, MAX_DECOMPRESSED_TGS_BYTES);

  let rawParsed: unknown;
  try {
    rawParsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error(
      'Invalid TGS archive: decompressed payload is malformed JSON.'
    );
  }

  const validation = validateParsedLottie(rawParsed);
  if (!validation.result.valid || !validation.parsed) {
    throw new Error(
      validation.result.reason || 'Invalid TGS Lottie animation.'
    );
  }

  const warnings = validation.result.warnings ?? [];
  const entry: UnpackedTgsCacheEntry = {
    json: rawJson,
    warnings,
    probe: probeParsedLottie(validation.parsed, warnings),
  };
  tgsCache.set(data, entry);
  return entry;
}

export function unpackTgs(
  data: InputBinaryData,
  maxPayloadBytes?: number
): { json: string; parsed: Record<string, unknown>; warnings: string[] } {
  const summary = unpackTgsSummary(data, maxPayloadBytes);
  return {
    json: summary.json,
    parsed: JSON.parse(summary.json.trim()) as Record<string, unknown>,
    warnings: summary.warnings,
  };
}

/**
 * Resolves SVG-independent Lottie JSON string identically for `lottie-json`,
 * `dotlottie`, and `tgs` sources across Web Studio and CLI renderers.
 */
export function resolveLottieJsonData(source: InputSource): string {
  switch (source.formatId) {
    case 'lottie-json': {
      if (typeof source.data !== 'string') {
        throw new Error(
          'Lottie JSON format requires UTF-8 text InputSource data.'
        );
      }
      return source.data;
    }
    case 'dotlottie': {
      if (!isInputBinaryData(source.data)) {
        throw new Error(
          'dotLottie format requires binary ArrayBuffer or Uint8Array data.'
        );
      }
      return unpackDotLottie(source.data, { inlineAssets: true }).json;
    }
    case 'tgs': {
      if (!isInputBinaryData(source.data)) {
        throw new Error(
          'TGS format requires binary ArrayBuffer or Uint8Array data.'
        );
      }
      return unpackTgsSummary(source.data).json;
    }
    default:
      throw new Error(`Unsupported Lottie input format: "${source.formatId}".`);
  }
}
