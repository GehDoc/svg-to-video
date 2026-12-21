/**
 * Resolved CLI conversion context passed to format generators when building
 * FFmpeg arguments and post-processing outputs (distinct from raw CLI flags).
 */
export interface CLIFormatContext {
  outputFileName: string;
  fps: number;
  padWidth: number;
  hold: number;
  outDir: string;
  transparent: boolean;
  /** Optional opaque hex matte/background color (`#RGB` / `#RRGGBB`) for transparent color-keyed edge matting. */
  bgColor?: string;
  metadata?: string[];
  inputPattern: string;
  pkgVersion: string;
  bitrate?: string;
  crf?: number;
  quality?: number;
  loop?: number | boolean;
  noLoop?: boolean;
  sourceLabel: string;
  /** Resolved viewport width in pixels for FFmpeg memory-budget estimates. */
  width?: number;
  /** Resolved viewport height in pixels for FFmpeg memory-budget estimates. */
  height?: number;
  /** Total rendered animation frames (excluding hold) for palette budget checks. */
  totalFrames?: number;
}

export interface CLIFormatGenerator {
  readonly id: string;
  readonly extensions: string[];
  readonly mimeType: string;
  readonly supportsAlpha: boolean;
  readonly supportsLoop: boolean;
  readonly needsColorKeying: boolean;
  buildFfmpegArgs(options: CLIFormatContext): string[];
  getWarnings?(options: CLIFormatContext): string[];
  postProcess?(outputFilePath: string, options: CLIFormatContext): void;
}
