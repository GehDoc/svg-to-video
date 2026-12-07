import path from 'path';
import fs from 'fs';
import { CLIFormatOptions } from '../types.js';
import { BaseCLIFormatGenerator } from '../BaseCLIFormatGenerator.js';
import { mergeMetadataComments } from '#shared/metadata.js';
import { injectApngMetadata } from '#shared/apngMetadataInjector.js';

export class ApngFormatGenerator extends BaseCLIFormatGenerator {
  constructor() {
    super('apng');
  }

  buildFfmpegArgs(options: CLIFormatOptions): string[] {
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
    if (metadata) {
      metadata.forEach((m) => {
        if (m.startsWith('comment=')) {
          userComment = m.split('=')[1];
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

    const filters: string[] = [];
    if (hold && hold > 0) {
      filters.push(`tpad=stop_mode=clone:stop_duration=${hold}`);
    }
    if (filters.length) {
      args.push('-vf', filters.join(','));
    }

    let playsArg = '0';
    if (options.noLoop || options.loop === false) {
      playsArg = '1';
    } else if (options.loop !== undefined && options.loop !== true) {
      if (options.loop === 0) {
        playsArg = '0';
      } else if (options.loop === 1 || options.loop === -1) {
        playsArg = '1';
      } else {
        playsArg = String(options.loop);
      }
    }
    args.push('-f', 'apng', '-plays', playsArg);
    if (transparent) {
      args.push('-pix_fmt', 'rgba');
    } else {
      args.push('-pix_fmt', 'rgb24');
    }

    if (options.quality !== undefined) {
      const compressionLevel = Math.max(
        1,
        Math.min(9, Math.round((options.quality / 100) * 9))
      );
      args.push('-compression_level', String(compressionLevel));
    }

    args.push('-metadata', `comment=${finalComment}`);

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
          userComment = m.split('=')[1];
        } else if (m.startsWith('title=')) {
          title = m.split('=')[1];
        }
      });
    }

    const fileBuf = fs.readFileSync(outputFilePath);
    const updatedBuf = injectApngMetadata(
      fileBuf,
      { title, comment: userComment },
      pkgVersion,
      sourceLabel
    );
    fs.writeFileSync(outputFilePath, updatedBuf);
  }
}
