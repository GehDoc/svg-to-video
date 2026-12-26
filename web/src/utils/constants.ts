import pkg from '../../package.json';

export interface StudioSectionMeta {
  id: string;
  titleId?: string;
  navLabel?: string;
}

export const STUDIO_SECTIONS = {
  studio: { id: 'top', navLabel: 'Studio' },
  why: { id: 'why-svg-to-video', titleId: 'why-title' },
  howToConvert: {
    id: 'how-to-convert',
    titleId: 'how-title',
    navLabel: 'How to Convert',
  },
  formats: {
    id: 'formats',
    titleId: 'formats-title',
    navLabel: 'Formats',
  },
  automation: {
    id: 'automation',
    titleId: 'automation-title',
    navLabel: 'CLI & MCP',
  },
  faq: { id: 'faq', titleId: 'faq-title', navLabel: 'FAQ' },
  support: { id: 'support', titleId: 'support-title' },
} as const satisfies Record<string, StudioSectionMeta>;

export interface StudioNavSection {
  href: string;
  label: string;
}

const NAV_SECTION_ORDER = [
  STUDIO_SECTIONS.studio,
  STUDIO_SECTIONS.howToConvert,
  STUDIO_SECTIONS.formats,
  STUDIO_SECTIONS.automation,
  STUDIO_SECTIONS.faq,
] as const;

export const STUDIO_NAV_SECTIONS: readonly StudioNavSection[] =
  NAV_SECTION_ORDER.map((section) => ({
    href: `#${section.id}`,
    label: section.navLabel,
  }));

export const STUDIO_SCROLL_CUE_SECTIONS: readonly StudioNavSection[] =
  STUDIO_NAV_SECTIONS.filter(
    (section) => section.href !== `#${STUDIO_SECTIONS.studio.id}`
  );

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
