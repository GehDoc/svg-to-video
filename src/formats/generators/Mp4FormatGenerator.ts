import path from 'path';
import { CLIFormatOptions } from '../types.js';
import { BaseCLIFormatGenerator } from '../BaseCLIFormatGenerator.js';
import { mergeMetadataComments } from '#shared/metadata.js';

export class Mp4FormatGenerator extends BaseCLIFormatGenerator {
  constructor() {
    super('mp4');
  }

  buildFfmpegArgs(options: CLIFormatOptions): string[] {
    const {
      fps,
      hold,
      outDir,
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

    args.push('-metadata', `comment=${finalComment}`, '-c:v', 'libx264');

    if (options.crf !== undefined) {
      args.push('-crf', String(options.crf));
    } else if (!options.bitrate) {
      args.push('-crf', '20');
    }

    if (options.bitrate) {
      args.push('-b:v', options.bitrate);
    }

    args.push(
      '-preset',
      'slow',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart'
    );

    const outputFullPath = path.join(outDir, outputFileName);
    args.push(outputFullPath);

    return args;
  }
}
