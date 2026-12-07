export interface VideoMetadata {
  title?: string;
  author?: string;
  description?: string;
  comment?: string;
  [key: string]: string | undefined;
}

export const mergeMetadataComments = (
  userComment?: string,
  version?: string,
  sourceLabel = 'SVG'
): string => {
  const toolName = 'svg-to-video';
  const versionStr = version ? ` v${version}` : '';
  const cleanLabel = sourceLabel.trim() || 'SVG';
  const attribution = `Converted from ${cleanLabel} by ${toolName}${versionStr} (https://gehdoc.github.io/svg-to-video/)`;
  return userComment ? `${userComment} | ${attribution}` : attribution;
};
