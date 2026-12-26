import pkg from '../../package.json';

export interface StudioNavSection {
  href: string;
  label: string;
}

export const STUDIO_NAV_SECTIONS: readonly StudioNavSection[] = [
  { href: '#top', label: 'Studio' },
  { href: '#how-to-convert', label: 'How to Convert' },
  { href: '#formats', label: 'Formats' },
  { href: '#automation', label: 'CLI & MCP' },
  { href: '#faq', label: 'FAQ' },
];

export const STUDIO_SCROLL_CUE_SECTIONS: readonly StudioNavSection[] =
  STUDIO_NAV_SECTIONS.filter((section) => section.href !== '#top');

export const BACK_TO_TOP_LABEL = 'Back to top';

export const ECOSYSTEM_LINKS = {
  github: pkg.repository.url,
  npm: 'https://www.npmjs.com/package/@gehdoc/svg-to-video',
  docker: 'https://hub.docker.com/r/gehdoc/svg-to-video',
  huggingface: 'https://huggingface.co/spaces/GehDoc/svg-to-video-mcp',
  glama: 'https://glama.ai/mcp/servers/GehDoc/svg-to-video',
  mcpDocs:
    'https://registry.modelcontextprotocol.io/?q=io.github.GehDoc%2Fsvg-to-video',
  cliDocs: `${pkg.repository.url}/blob/main/docs/CLI.md`,
  mcpGuide: `${pkg.repository.url}/blob/main/docs/MCP.md`,
  analyticsDocs: `${pkg.repository.url}/blob/main/docs/ANALYTICS.md`,
  license: `${pkg.repository.url}/blob/main/LICENSE`,
  contributing: `${pkg.repository.url}/blob/main/CONTRIBUTING.md`,
};
