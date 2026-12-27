import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PATHS,
  buildSeoData,
  extractDelimitedBlock,
  generateSeoDataFile,
  isFormatComparisonArray,
  isFormatComparisonCatalog,
  isHeroCopy,
  isPlaygroundCatalogArray,
  parseCliSection,
  parseFaq,
  parseMcpPlaygroundsSection,
  parseMcpSection,
  parseQuickStart,
  parseWhySection,
} from './generate-seo-data.js';

const sampleHero = {
  headline: 'Studio Headline',
  tagline: 'Studio Tagline',
};

const sampleFormats = [
  {
    format: 'MP4',
    codec: 'H.264',
    transparency: 'No (Opaque)',
    qualityLevels:
      'WebCodecs perceptual scale: Low (0.25) / Medium (0.50) / High (0.75) / Very High (1.00)',
    bestFor: 'Web playback',
    description: 'Baseline MP4.',
  },
  {
    format: 'MKV',
    codec: 'VP9',
    transparency: 'Yes (Full Alpha Channel)',
    qualityLevels:
      'WebCodecs perceptual scale: Low (0.25) / Medium (0.50) / High (0.75) / Very High (1.00)',
    bestFor: 'Lossless archival',
    description: 'Matroska container.',
  },
];

const samplePlaygrounds = [
  {
    id: 'huggingface',
    name: 'HuggingFace Space Playground',
    badge: 'Interactive Demo',
    url: 'https://huggingface.co/spaces/GehDoc/svg-to-video-mcp',
    description: 'HF playground.',
  },
  {
    id: 'glama',
    name: 'Glama.ai MCP Playground',
    badge: 'Container Sandbox & Deployment',
    url: 'https://glama.ai/mcp/servers/GehDoc/svg-to-video',
    description: 'Glama playground.',
  },
];

const sampleReadme = `
# Project Title

## 🌟 Totally Renamed Why Heading

<!-- seo:why:start -->
### 🎨 Visual Fidelity
  * **Transparent Backgrounds**: Export alpha with **WebM**, **aPNG**, and [GIF docs](./docs/CLI.md).
  - **Vector Speed** : Works with \`WebCodecs\`.
<!-- seo:why:end -->

## 🌐 Studio

### Quick Start

<!-- seo:web-studio-quickstart:start -->
1. Open the [Web Studio](https://gehdoc.github.io/svg-to-video/).
2. Click **Export**.
<!-- seo:web-studio-quickstart:end -->

## 🚀 CLI

<!-- seo:cli:start -->
Automate conversions in CI/CD.

### Quick Start

Requires Node.js.

\`\`\`bash
# Node.js (Lottie .json / .lottie / .tgs with auto-detected duration)
npx -y -p @gehdoc/svg-to-video svg-to-video animation.lottie 30 ./out --format gif

# Node.js (animated WebP with transparency & play-once / no loop)
npx -y -p @gehdoc/svg-to-video svg-to-video input.svg 60 ./out --format webp

# Docker (zero local dependencies)
docker run --rm gehdoc/svg-to-video /data/input.svg 60 /data/out
\`\`\`
<!-- seo:cli:end -->

## 🤖 AI Agent

<!-- seo:mcp:start -->
Connect via MCP:

1. **Add config**:
   \`\`\`json
   {
     "mcpServers": {
       "svg-to-video": { "command": "npx" }
     }
   }
   \`\`\`
2. **Prompt**:

   > _"Convert \`example.svg\` into WebM."_
<!-- seo:mcp:end -->

<!-- seo:playgrounds:start -->
### 🪐 Custom Playground Title

Try online without local setup:

- 🤗 **[HuggingFace Space Playground](https://huggingface.co/spaces/GehDoc/svg-to-video-mcp)**: Test conversions live.
- 🪐 **[Glama.ai MCP Playground](https://glama.ai/mcp/servers/GehDoc/svg-to-video)**: Inspect schemas in browser.
<!-- seo:playgrounds:end -->
`;

const sampleFaq = `
# FAQ

## Web Studio

### Q: Are files uploaded?

No. Runs locally with **WebCodecs** and \`lottie_light_canvas\`.

Second paragraph for testing.

## CLI

### Q: Need FFmpeg?

Optional via \`--ffmpeg-path\`.
`;

describe('generate-seo-data delimiter extraction', () => {
  it('extracts delimited blocks decoupled from surrounding headings and emojis', () => {
    const why = extractDelimitedBlock(sampleReadme, 'why');
    expect(why).toContain('Transparent Backgrounds');
    expect(why).not.toContain('Totally Renamed Why Heading');
  });

  it('throws on missing, duplicate, inverted, or empty delimiters', () => {
    expect(() => extractDelimitedBlock('# No markers', 'why')).toThrow(
      /Missing start delimiter/
    );
    expect(() =>
      extractDelimitedBlock(
        '<!-- seo:why:start -->x<!-- seo:why:start -->y<!-- seo:why:end -->',
        'why'
      )
    ).toThrow(/Duplicate start delimiter/);
    expect(() =>
      extractDelimitedBlock(
        '<!-- seo:why:end -->x<!-- seo:why:start -->',
        'why'
      )
    ).toThrow(/Invalid delimiter order/);
    expect(() =>
      extractDelimitedBlock(
        '<!-- seo:why:start -->   <!-- seo:why:end -->',
        'why'
      )
    ).toThrow(/is empty/);
  });
});

describe('generate-seo-data AST extraction and schema validation', () => {
  it('parses inline sections without wrapping <p> tags (prevents nested <p> in SeoContent)', () => {
    const features = parseWhySection(
      extractDelimitedBlock(sampleReadme, 'why')
    );
    expect(features).toHaveLength(2);
    expect(features[0].title).toBe('Transparent Backgrounds');
    expect(features[0].descriptionHtml).toContain('<strong>WebM</strong>');
    expect(features[0].descriptionHtml).toContain('<a href="./docs/CLI.md">');
    expect(features[0].descriptionHtml).not.toMatch(/<\/?p>/i);

    const externalSample = parseFaq(
      `## Links\n\n### Q: Docs?\n\nSee [repo](https://github.com/GehDoc/svg-to-video) and [local](./docs/CLI.md).\n`
    );
    expect(externalSample.faq[0].answerHtml).toContain(
      '<a href="https://github.com/GehDoc/svg-to-video" target="_blank" rel="noopener noreferrer">repo</a>'
    );
    expect(externalSample.faq[0].answerHtml).toContain(
      '<a href="./docs/CLI.md">local</a>'
    );

    const steps = parseQuickStart(
      extractDelimitedBlock(sampleReadme, 'web-studio-quickstart')
    );
    expect(steps).toHaveLength(2);
    expect(steps[0]).not.toMatch(/<\/?p>/i);

    const { faq, faqCategories } = parseFaq(sampleFaq);
    expect(faqCategories).toHaveLength(2);
    expect(faq).toHaveLength(2);
    expect(faq[0].answerHtml).toContain('<br /><br />');
    expect(faq[0].answerHtml).not.toMatch(/<\/?p>/i);
  });

  it('parses CLI, MCP, and Playgrounds sections cleanly via AST', () => {
    const cli = parseCliSection(extractDelimitedBlock(sampleReadme, 'cli'));
    expect(cli.descriptionHtml).toContain('<p>Automate conversions');
    expect(cli.prerequisitesHtml).toContain('<p>Requires Node.js.</p>');
    expect(cli.commands).toHaveLength(3);
    expect(cli.commands[0].label).toBe('dotLottie (.lottie)');
    expect(cli.commands[1].label).toBe('Animated WebP');
    expect(cli.commands[2].label).toBe('Docker (Zero Deps)');

    const mcp = parseMcpSection(extractDelimitedBlock(sampleReadme, 'mcp'));
    expect(mcp.descriptionHtml).toContain('<p>Connect via MCP:</p>');
    expect(mcp.configSnippet).toContain('"svg-to-video"');
    expect(mcp.promptQuery).toBe('Convert example.svg into WebM.');

    const playgrounds = parseMcpPlaygroundsSection(
      extractDelimitedBlock(sampleReadme, 'playgrounds'),
      samplePlaygrounds
    );
    expect(playgrounds.title).toBe('Custom Playground Title');
    expect(playgrounds.descriptionHtml).toContain('<p>Try online');
    expect(playgrounds.playgrounds).toHaveLength(2);
  });

  it('strips raw HTML nodes natively via remark-rehype allowDangerousHtml: false', () => {
    const dirtyWhy = `- **Safe Check**: <script>alert(1)</script>Text <img src=x onerror=alert(1)>`;
    const parsed = parseWhySection(dirtyWhy);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].descriptionHtml).not.toContain('<script');
    expect(parsed[0].descriptionHtml).not.toContain('<img');
  });

  it('validates docs/data schemas against FORMAT_CAPABILITIES and fails fast on drift', () => {
    expect(isHeroCopy(sampleHero)).toBe(true);
    expect(isHeroCopy({ headline: '', tagline: 'ok' })).toBe(false);

    expect(isFormatComparisonArray(sampleFormats)).toBe(true);
    expect(
      isFormatComparisonCatalog({
        columns: [
          { key: 'format', header: 'Format' },
          { key: 'codec', header: 'Codec' },
        ],
        items: sampleFormats,
      })
    ).toBe(true);
    expect(
      isFormatComparisonCatalog({
        columns: [{ key: 'unknown', header: 'Bad' }],
        items: sampleFormats,
      })
    ).toBe(false);
    expect(
      isFormatComparisonArray([{ ...sampleFormats[0], qualityLevels: '' }])
    ).toBe(false);
    expect(
      isFormatComparisonArray([{ ...sampleFormats[0], format: 'AVI' }])
    ).toBe(false);
    expect(isFormatComparisonArray([sampleFormats[0], sampleFormats[0]])).toBe(
      false
    );

    expect(isPlaygroundCatalogArray(samplePlaygrounds)).toBe(true);
    expect(
      isPlaygroundCatalogArray([
        { ...samplePlaygrounds[0], url: 'javascript:alert(1)' },
      ])
    ).toBe(false);

    expect(() =>
      buildSeoData({
        readme: sampleReadme,
        faqMarkdown: sampleFaq,
        hero: sampleHero,
        formats: sampleFormats,
        playgrounds: [samplePlaygrounds[0]],
      })
    ).toThrow(/missing from docs\/data\/playgrounds\.json/);
  });
});

describe('repository contract and idempotent file generation', () => {
  it('generates valid seoDocumentation.json from real repository docs and skips redundant writes', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-gen-test-'));
    try {
      const outputPath = path.join(tempDir, 'nested/seoDocumentation.json');
      const firstRun = generateSeoDataFile({ outputPath });
      expect(firstRun.written).toBe(true);
      expect(fs.existsSync(outputPath)).toBe(true);

      expect(firstRun.data.headline.length).toBeGreaterThan(10);
      expect(firstRun.data.tagline.length).toBeGreaterThan(20);
      expect(firstRun.data.features.length).toBeGreaterThanOrEqual(8);
      expect(firstRun.data.quickStartSteps.length).toBeGreaterThanOrEqual(3);
      expect(firstRun.data.cliSection.commands.length).toBeGreaterThanOrEqual(
        5
      );
      for (const cmd of firstRun.data.cliSection.commands) {
        expect(cmd.label).not.toMatch(/^Node\.js \(/);
      }
      for (const feat of firstRun.data.features) {
        expect(feat.descriptionHtml).not.toMatch(/href="#-/);
      }
      expect(firstRun.data.mcpSection.configSnippet).toContain('svg-to-video');
      expect(firstRun.data.mcpPlaygroundsSection.playgrounds).toHaveLength(2);
      expect(firstRun.data.formatComparisonColumns.length).toBe(6);
      expect(firstRun.data.formatComparisons.length).toBe(7);
      for (const item of firstRun.data.formatComparisons) {
        expect(item.qualityLevels.length).toBeGreaterThan(10);
      }
      expect(firstRun.data.faqCategories.length).toBeGreaterThanOrEqual(2);

      for (const feat of firstRun.data.features) {
        expect(feat.descriptionHtml).not.toMatch(/<\/?p>/i);
      }
      for (const step of firstRun.data.quickStartSteps) {
        expect(step).not.toMatch(/<\/?p>/i);
      }
      for (const item of firstRun.data.faq) {
        expect(item.answerHtml).not.toMatch(/<\/?p>/i);
      }

      const secondRun = generateSeoDataFile({ outputPath });
      expect(secondRun.written).toBe(false);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('targets web/src/generated/seoDocumentation.json by default', () => {
    expect(DEFAULT_PATHS.outputPath).toMatch(
      /web[/\\]src[/\\]generated[/\\]seoDocumentation\.json$/
    );
  });
});
