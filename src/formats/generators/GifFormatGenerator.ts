import path from 'path';
import fs from 'fs';
import { CLIFormatContext } from '../types.js';
import { BaseCLIFormatGenerator } from '../BaseCLIFormatGenerator.js';
import { DEFAULT_MATTE_COLOR } from '#shared/canvasCompositing.js';
import {
  isOpaqueHexColor,
  isValidHexColor,
  parseOpaqueHexRgb,
} from '#shared/cssUtils.js';
import { mergeMetadataComments } from '#shared/metadata.js';
import { injectGifMetadata } from '#shared/gifMetadataInjector.js';

export const MAX_CLI_GIF_GLOBAL_PALETTE_BYTES = 256 * 1024 * 1024;

export function estimateGifRawPaletteBytes(
  options: Pick<
    CLIFormatContext,
    'width' | 'height' | 'totalFrames' | 'fps' | 'hold'
  >
): number {
  if (
    options.width === undefined ||
    options.height === undefined ||
    options.totalFrames === undefined
  ) {
    return 0;
  }
  if (
    !Number.isFinite(options.width) ||
    !Number.isFinite(options.height) ||
    !Number.isFinite(options.totalFrames) ||
    !Number.isFinite(options.fps) ||
    options.width <= 0 ||
    options.height <= 0 ||
    options.totalFrames <= 0 ||
    options.fps <= 0 ||
    (options.hold !== undefined &&
      (!Number.isFinite(options.hold) || options.hold < 0))
  ) {
    // Fail safe to streaming palette mode on invalid programmatic dimensions/counts
    return Infinity;
  }
  const totalHoldFrames =
    options.hold > 0 ? Math.ceil(options.fps * options.hold) : 0;
  return (
    options.width * options.height * 4 * (options.totalFrames + totalHoldFrames)
  );
}

export function shouldUseStreamingGifPalette(
  options: Pick<
    CLIFormatContext,
    'width' | 'height' | 'totalFrames' | 'fps' | 'hold'
  >
): boolean {
  return estimateGifRawPaletteBytes(options) > MAX_CLI_GIF_GLOBAL_PALETTE_BYTES;
}

function resolveOpaqueFfmpegHexMatte(bgColor?: string): string {
  const raw = bgColor ?? DEFAULT_MATTE_COLOR;
  if (!isValidHexColor(raw)) {
    throw new Error(
      `Invalid GIF edge matte hex color "${raw}". Expected opaque #RGB or #RRGGBB.`
    );
  }
  if (!isOpaqueHexColor(raw)) {
    throw new Error(
      `Translucent matte color "${raw}" cannot be used for GIF edge matting.`
    );
  }
  const rgb = parseOpaqueHexRgb(raw)!;
  const hex = rgb
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('');
  return `0x${hex}`;
}

export class GifFormatGenerator extends BaseCLIFormatGenerator {
  constructor() {
    super('gif');
  }

  getWarnings(options: CLIFormatContext): string[] {
    if (shouldUseStreamingGifPalette(options)) {
      return [
        `Estimated raw GIF frames exceed ${Math.round(MAX_CLI_GIF_GLOBAL_PALETTE_BYTES / (1024 * 1024))} MiB; using per-frame streaming palette (stats_mode=single) to bound FFmpeg memory.`,
      ];
    }
    return [];
  }

  buildFfmpegArgs(options: CLIFormatContext): string[] {
    const {
      fps,
      hold,
      outDir,
      transparent,
      metadata,
      inputPattern,
      pkgVersion,
      outputFileName,
      sourceLabel,
    } = options;

    const args = ['-hide_banner', '-loglevel', 'warning', '-y'];

    if (inputPattern === 'pipe:0' || inputPattern.startsWith('pipe:')) {
      args.push('-f', 'image2pipe');
    }

    args.push('-framerate', String(fps), '-i', inputPattern);

    let userComment: string | undefined;
    let title: string | undefined;
    if (metadata) {
      metadata.forEach((m) => {
        if (m.startsWith('comment=')) {
          userComment = m.split('=')[1];
        } else if (m.startsWith('title=')) {
          title = m.split('=')[1];
          args.push('-metadata', m);
        } else {
          args.push('-metadata', m);
        }
      });
    }

    const finalComment = mergeMetadataComments(
      userComment,
      pkgVersion,
      sourceLabel
    );

    const preFilters: string[] = [];
    if (transparent) {
      const matteHex = resolveOpaqueFfmpegHexMatte(options.bgColor);
      // Composite semi-transparent anti-aliased edge pixels over the opaque matte
      // color in FFmpeg while preserving original source alpha via alphamerge.
      preFilters.push(
        `format=rgba,split=3[fg][bgsrc][asrc];[bgsrc]drawbox=t=fill:c=${matteHex}@1:replace=1[bg];[asrc]alphaextract[alpha];[bg][fg]overlay=format=rgb[rgb];[rgb][alpha]alphamerge`
      );
    }
    if (hold && hold > 0) {
      preFilters.push(`tpad=stop_mode=clone:stop_duration=${hold}`);
    }

    const reserveTrans = transparent ? 1 : 0;
    let maxColors = '';
    if (options.quality !== undefined) {
      const colors = Math.max(
        16,
        Math.min(256, Math.round((options.quality / 100) * 256))
      );
      maxColors = `:max_colors=${colors}`;
    }

    const streamingPalette = shouldUseStreamingGifPalette(options);
    const paletteGenOpts = `reserve_transparent=${reserveTrans}${maxColors}${streamingPalette ? ':stats_mode=single' : ''}`;
    const paletteUseOpts = streamingPalette
      ? 'new=1:dither=bayer:bayer_scale=3'
      : 'dither=bayer:bayer_scale=3';

    const filterComplex =
      preFilters.length > 0
        ? `${preFilters.join(',')},split[a][b];[a]palettegen=${paletteGenOpts}[p];[b][p]paletteuse=${paletteUseOpts}`
        : `split[a][b];[a]palettegen=${paletteGenOpts}[p];[b][p]paletteuse=${paletteUseOpts}`;

    args.push('-filter_complex', filterComplex);

    let loopArg = '0';
    if (options.noLoop || options.loop === false) {
      loopArg = '-1';
    } else if (options.loop !== undefined && options.loop !== true) {
      if (options.loop === 0) {
        loopArg = '0';
      } else if (options.loop === 1 || options.loop === -1) {
        loopArg = '-1';
      } else {
        loopArg = String(options.loop);
      }
    }
    args.push('-loop', loopArg);

    const gifComment = title ? `${title} - ${finalComment}` : finalComment;
    args.push('-metadata', `comment=${gifComment}`);

    const outputFullPath = path.join(outDir, outputFileName);
    args.push('-f', 'gif', outputFullPath);

    return args;
  }

  postProcess(outputFilePath: string, options: CLIFormatContext): void {
    const { metadata, pkgVersion, sourceLabel } = options;
    let userComment: string | undefined;
    let title: string | undefined;
    if (metadata) {
      metadata.forEach((m) => {
        if (m.startsWith('comment=')) {
          userComment = m.split('=')[1];
        } else if (m.startsWith('title=')) {
          title = m.split('=')[1];
        }
      });
    }

    const fileBuf = fs.readFileSync(outputFilePath);
    const updatedBuf = injectGifMetadata(
      fileBuf,
      { title, comment: userComment },
      pkgVersion,
      sourceLabel
    );
    fs.writeFileSync(outputFilePath, updatedBuf);
  }
}
