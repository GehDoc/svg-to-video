export interface FormatCapability {
  readonly id: string;
  readonly label: string;
  readonly extension: string;
  readonly extensions: readonly string[];
  readonly mimeType: string;
  readonly supportsAlpha: boolean;
  readonly supportsMetadata: boolean;
  readonly supportsLoop: boolean;
  readonly needsColorKeying: boolean;
}

export const FORMAT_CAPABILITIES = {
  mp4: {
    id: 'mp4',
    label: 'MP4',
    extension: '.mp4',
    extensions: ['.mp4'],
    mimeType: 'video/mp4',
    supportsAlpha: false,
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
  },
  webm: {
    id: 'webm',
    label: 'WebM',
    extension: '.webm',
    extensions: ['.webm'],
    mimeType: 'video/webm',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
  },
  gif: {
    id: 'gif',
    label: 'GIF',
    extension: '.gif',
    extensions: ['.gif'],
    mimeType: 'image/gif',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: true,
    needsColorKeying: true,
  },
  apng: {
    id: 'apng',
    label: 'aPNG',
    extension: '.png',
    extensions: ['.apng', '.png'],
    mimeType: 'image/png',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: true,
    needsColorKeying: false,
  },
  webp: {
    id: 'webp',
    label: 'WebP',
    extension: '.webp',
    extensions: ['.webp'],
    mimeType: 'image/webp',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: true,
    needsColorKeying: false,
  },
  mkv: {
    id: 'mkv',
    label: 'MKV',
    extension: '.mkv',
    extensions: ['.mkv'],
    mimeType: 'video/x-matroska',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
  },
  mov: {
    id: 'mov',
    label: 'MOV',
    extension: '.mov',
    extensions: ['.mov'],
    mimeType: 'video/quicktime',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
  },
} as const satisfies Record<string, FormatCapability>;

export type FormatId = keyof typeof FORMAT_CAPABILITIES;

export function getFormatCapability(
  formatOrExtension: string
): FormatCapability | undefined {
  if (!formatOrExtension) return undefined;
  const rawKey = formatOrExtension.toLowerCase().trim();
  const capabilityMap: Record<string, FormatCapability> = FORMAT_CAPABILITIES;
  if (Object.hasOwn(capabilityMap, rawKey)) {
    return capabilityMap[rawKey];
  }

  const cleanKey = rawKey.startsWith('.') ? rawKey.slice(1) : rawKey;
  const extKey = rawKey.startsWith('.') ? rawKey : `.${rawKey}`;

  for (const cap of Object.values(capabilityMap)) {
    if (
      cap.id === cleanKey ||
      cap.extensions.includes(extKey) ||
      cap.extensions.includes(rawKey)
    ) {
      return cap;
    }
  }

  return undefined;
}

export function getAllFormatCapabilities(): FormatCapability[] {
  return Object.values(FORMAT_CAPABILITIES);
}
