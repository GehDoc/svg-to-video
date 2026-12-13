import path from 'path';
import fs from 'fs';
import { CLIFormatOptions } from '../types.js';
import { BaseCLIFormatGenerator } from '../BaseCLIFormatGenerator.js';
import { injectWebpMetadata } from '#shared/webpMuxer.js';

export class WebpFormatGenerator extends BaseCLIFormatGenerator {
  constructor() {
    super('webp');
  }

  buildFfmpegArgs(options: CLIFormatOptions): string[] {
    const { fps, hold, outDir, transparent, inputPattern, outputFileName } =
      options;

    const args = ['-hide_banner', '-loglevel', 'warning', '-y'];

    if (inputPattern === 'pipe:0' || inputPattern.startsWith('pipe:')) {
      args.push('-f', 'image2pipe');
    }

    args.push('-framerate', String(fps), '-i', inputPattern);

    const filters: string[] = [];
    if (hold && hold > 0) {
      filters.push(`tpad=stop_mode=clone:stop_duration=${hold}`);
    }
    if (filters.length) {
      args.push('-vf', filters.join(','));
    }

    args.push('-c:v', 'libwebp_anim');

    const quality = options.quality ?? 85;
    if (quality === 100) {
      args.push('-lossless', '1', '-pix_fmt', 'bgra');
    } else {
      args.push(
        '-lossless',
        '0',
        '-quality',
        String(quality),
        '-pix_fmt',
        transparent ? 'yuva420p' : 'yuv420p'
      );
    }

    let loopArg = '0';
    if (options.noLoop || options.loop === false) {
      loopArg = '1';
    } else if (options.loop !== undefined && options.loop !== true) {
      if (options.loop === 0) {
        loopArg = '0';
      } else if (options.loop === 1 || options.loop === -1) {
        loopArg = '1';
      } else {
        loopArg = String(options.loop);
      }
    }
    args.push('-loop', loopArg, '-f', 'webp');

    const outputFullPath = path.join(outDir, outputFileName);
    args.push(outputFullPath);

    return args;
  }

  postProcess(outputFilePath: string, options: CLIFormatOptions): void {
    const { metadata, pkgVersion, sourceLabel } = options;
    let userComment: string | undefined;
    let title: string | undefined;
    if (metadata) {
      metadata.forEach((m) => {
        if (m.startsWith('comment=')) {
          userComment = m.slice('comment='.length);
        } else if (m.startsWith('title=')) {
          title = m.slice('title='.length);
        }
      });
    }

    const fileBuf = fs.readFileSync(outputFilePath);
    const updatedBuf = injectWebpMetadata(
      fileBuf,
      { title, comment: userComment },
      pkgVersion,
      sourceLabel
    );
    fs.writeFileSync(outputFilePath, updatedBuf);
  }
}
