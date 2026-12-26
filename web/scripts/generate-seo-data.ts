import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import type {
  Code,
  Heading,
  Link,
  List,
  Node,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
} from 'mdast';
import { FORMAT_CAPABILITIES } from '../../shared/formatCapabilities.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const webDir = path.resolve(__dirname, '..');

export const DEFAULT_PATHS = {
  readmePath: path.resolve(rootDir, 'README.md'),
  faqPath: path.resolve(rootDir, 'docs/FAQ.md'),
  heroPath: path.resolve(rootDir, 'docs/data/hero.json'),
  formatsPath: path.resolve(rootDir, 'docs/data/formats.json'),
  playgroundsPath: path.resolve(rootDir, 'docs/data/playgrounds.json'),
  outputPath: path.resolve(webDir, 'src/generated/seoDocumentation.json'),
};

export interface HeroCopy {
  headline: string;
  tagline: string;
}

export interface FormatComparisonItem {
  format: string;
  codec: string;
  transparency: string;
  qualityLevels: string;
  bestFor: string;
  description: string;
}

export interface FormatComparisonColumn {
  key: keyof FormatComparisonItem;
  header: string;
  cellClassName?: string;
}

export interface FormatComparisonCatalog {
  columns: FormatComparisonColumn[];
  items: FormatComparisonItem[];
}

const VALID_FORMAT_COLUMN_KEYS: ReadonlySet<keyof FormatComparisonItem> =
  new Set([
    'format',
    'codec',
    'transparency',
    'qualityLevels',
    'bestFor',
    'description',
  ]);

const DEFAULT_FORMAT_COLUMNS: FormatComparisonColumn[] = [
  { key: 'format', header: 'Format' },
  { key: 'codec', header: 'Codec / Standard' },
  { key: 'transparency', header: 'Alpha Transparency' },
  { key: 'qualityLevels', header: 'Quality Presets' },
  { key: 'bestFor', header: 'Best Used For' },
  {
    key: 'description',
    header: 'Details',
    cellClassName: 'format-table-details-col',
  },
];

export interface PlaygroundCatalogItem {
  id: string;
  name: string;
  badge: string;
  url: string;
  description: string;
}

const mdParser = unified().use(remarkParse);
const htmlPipeline = unified()
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeStringify);

function decorateExternalLinks(node: {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: unknown[];
}): void {
  if (
    node.type === 'element' &&
    node.tagName === 'a' &&
    node.properties &&
    typeof node.properties.href === 'string' &&
    /^https?:\/\//i.test(node.properties.href)
  ) {
    node.properties.target = '_blank';
    node.properties.rel = 'noopener noreferrer';
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      if (child && typeof child === 'object') {
        decorateExternalLinks(child as typeof node);
      }
    }
  }
}

function renderHtml(
  nodes: RootContent[] | PhrasingContent[],
  inline = false
): string {
  if (nodes.length === 0) return '';
  const root: Root = {
    type: 'root',
    children: inline
      ? [{ type: 'paragraph', children: nodes as PhrasingContent[] }]
      : (nodes as RootContent[]),
  };
  const hast = htmlPipeline.runSync(root) as {
    children?: Array<{ type: string; tagName?: string; children?: unknown[] }>;
  };
  decorateExternalLinks(hast);
  if (
    inline &&
    hast.children?.length === 1 &&
    hast.children[0].type === 'element' &&
    hast.children[0].tagName === 'p' &&
    hast.children[0].children
  ) {
    hast.children = hast.children[0].children as typeof hast.children;
  }
  return htmlPipeline.stringify(hast as never).trim();
}

function plainText(nodeOrNodes: Node | Node[]): string {
  const list = Array.isArray(nodeOrNodes) ? nodeOrNodes : [nodeOrNodes];
  return list
    .map((n) => {
      if ('value' in n && typeof n.value === 'string') {
        return n.type === 'text' || n.type === 'inlineCode' ? n.value : '';
      }
      if ('children' in n && Array.isArray(n.children)) {
        return plainText(n.children as Node[]);
      }
      return '';
    })
    .join('');
}

function findNode<T extends Node>(
  root: Node,
  match: (n: Node) => n is T
): T | null {
  if (match(root)) return root;
  if ('children' in root && Array.isArray(root.children)) {
    for (const child of root.children as Node[]) {
      const found = findNode(child, match);
      if (found) return found;
    }
  }
  return null;
}

export function extractDelimitedBlock(markdown: string, key: string): string {
  const startMarker = `<!-- seo:${key}:start -->`;
  const endMarker = `<!-- seo:${key}:end -->`;
  const start = markdown.indexOf(startMarker);
  const end = markdown.indexOf(endMarker);

  if (start === -1) throw new Error(`Missing start delimiter "${startMarker}"`);
  if (markdown.indexOf(startMarker, start + startMarker.length) !== -1) {
    throw new Error(`Duplicate start delimiter "${startMarker}"`);
  }
  if (end === -1) throw new Error(`Missing end delimiter "${endMarker}"`);
  if (markdown.indexOf(endMarker, end + endMarker.length) !== -1) {
    throw new Error(`Duplicate end delimiter "${endMarker}"`);
  }
  if (end <= start + startMarker.length) {
    throw new Error(`Invalid delimiter order for "${key}"`);
  }

  const content = markdown.slice(start + startMarker.length, end).trim();
  if (!content) throw new Error(`Delimited block "${key}" is empty`);
  return content;
}

export function parseWhySection(whyMarkdown: string) {
  const ast = mdParser.parse(whyMarkdown);
  const items: Array<{ title: string; descriptionHtml: string }> = [];

  for (const node of ast.children) {
    if (node.type !== 'list') continue;
    for (const li of node.children) {
      const p = li.children.find((c): c is Paragraph => c.type === 'paragraph');
      if (!p || p.children[0]?.type !== 'strong') continue;
      const [strong, ...rest] = p.children;
      const title = plainText(strong).replace(/:\s*$/, '').trim();
      const cleaned = rest.map((n, i) =>
        i === 0 && n.type === 'text'
          ? { ...n, value: n.value.replace(/^\s*:\s*/, '') }
          : n
      );
      const descriptionHtml = renderHtml(cleaned, true);
      if (title && descriptionHtml) items.push({ title, descriptionHtml });
    }
  }
  return items;
}

export function parseQuickStart(markdown: string): string[] {
  const ast = mdParser.parse(markdown);
  const steps: string[] = [];
  for (const node of ast.children) {
    if (node.type !== 'list') continue;
    for (const li of node.children) {
      const html = li.children
        .filter((c): c is Paragraph => c.type === 'paragraph')
        .map((p) => renderHtml(p.children, true))
        .filter(Boolean)
        .join('<br /><br />');
      if (html) steps.push(html);
    }
  }
  return steps;
}

function cliLabel(comment: string, index: number): string {
  const lower = comment.toLowerCase();
  if (lower.includes('dotlottie') || comment.includes('.lottie'))
    return 'dotLottie (.lottie)';
  if (lower.includes('.tgs') || lower.includes('telegram'))
    return 'Telegram (.tgs)';
  if (lower.includes('lottie')) return 'Lottie (.json)';
  if (lower.includes('auto-detected')) return 'Auto-detect Duration';
  if (lower.includes('gif output')) return 'Transparent GIF';
  if (lower.includes('custom resolution')) return 'Custom Resolution';
  if (lower.includes('custom bitrate')) return 'Quality & Bitrate';
  if (lower.includes('animated webp') || lower.includes('webp'))
    return 'Animated WebP';
  if (lower.includes('animated png')) return 'Animated PNG';
  if (lower.includes('docker')) return 'Docker (Zero Deps)';
  return comment ? comment.slice(0, 24) : `Command ${index + 1}`;
}

export function parseCliSection(cliMarkdown: string) {
  const ast = mdParser.parse(cliMarkdown);
  const descNodes: RootContent[] = [];
  const prereqNodes: RootContent[] = [];
  let rawSnippet = '';
  let inQuickStart = false;
  let foundCode = false;

  for (const node of ast.children) {
    if (
      !inQuickStart &&
      node.type === 'heading' &&
      node.depth === 3 &&
      plainText(node).toLowerCase().includes('quick start')
    ) {
      inQuickStart = true;
      continue;
    }
    if (!inQuickStart) descNodes.push(node);
    else if (!foundCode && node.type === 'code' && node.lang === 'bash') {
      rawSnippet = node.value.trim();
      foundCode = true;
    } else if (!foundCode) {
      prereqNodes.push(node);
    }
  }

  const commands = rawSnippet
    .split(/\n\s*\n/)
    .map((block, i) => {
      const lines = block
        .trim()
        .split('\n')
        .map((l) => l.trim());
      const comment = lines
        .filter((l) => l.startsWith('#'))
        .map((l) => l.replace(/^#\s*/, ''))
        .join(' ');
      const command = lines.filter((l) => l && !l.startsWith('#')).join(' ');
      return command
        ? {
            id: `cli-cmd-${i + 1}`,
            label: cliLabel(comment, i),
            comment,
            command,
          }
        : null;
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  return {
    descriptionHtml: renderHtml(descNodes),
    prerequisitesHtml: renderHtml(prereqNodes),
    commands,
    rawSnippet,
  };
}

export function parseMcpSection(mcpMarkdown: string) {
  const ast = mdParser.parse(mcpMarkdown);
  const cutoff = ast.children.findIndex(
    (n) => n.type === 'list' || n.type === 'code'
  );
  const descNodes =
    cutoff === -1 ? ast.children : ast.children.slice(0, cutoff);
  const jsonCode = findNode(
    ast,
    (n): n is Code => n.type === 'code' && (n as Code).lang === 'json'
  );
  const quote = findNode(
    ast,
    (n): n is Node & { type: 'blockquote' } => n.type === 'blockquote'
  );

  return {
    descriptionHtml: renderHtml(descNodes),
    configSnippet: jsonCode?.value.trim() ?? '',
    promptQuery:
      (quote
        ? plainText(quote)
            .trim()
            .replace(/^["“]|["”]$/g, '')
            .trim()
        : '') ||
      'Convert examples/example.svg into a 60fps transparent WebM video.',
  };
}

export function parseMcpPlaygroundsSection(
  markdown: string,
  catalog: PlaygroundCatalogItem[]
) {
  const ast = mdParser.parse(markdown);
  const byUrl = new Map(catalog.map((item) => [item.url, item]));
  const heading = ast.children.find((n): n is Heading => n.type === 'heading');
  const listIndex = ast.children.findIndex((n) => n.type === 'list');
  const descNodes = ast.children
    .slice(0, listIndex === -1 ? ast.children.length : listIndex)
    .filter((n): n is Paragraph => n.type === 'paragraph');

  const playgrounds: PlaygroundCatalogItem[] = [];
  const listNode = listIndex === -1 ? null : (ast.children[listIndex] as List);
  for (const li of listNode?.children ?? []) {
    const p = li.children.find((c): c is Paragraph => c.type === 'paragraph');
    const link = p ? findNode(p, (n): n is Link => n.type === 'link') : null;
    if (!p || !link) continue;

    const name = plainText(link).trim();
    const url = link.url.trim();
    const splitIdx = p.children.findIndex(
      (c) => c.type === 'strong' || c.type === 'link'
    );
    const description = plainText(p.children.slice(splitIdx + 1))
      .replace(/^\s*:\s*/, '')
      .trim();
    const entry = byUrl.get(url);
    if (!entry) {
      throw new Error(
        `Playground URL "${url}" (${name}) in README.md is missing from docs/data/playgrounds.json`
      );
    }
    if (name && url && description) {
      playgrounds.push({
        id: entry.id,
        name,
        badge: entry.badge,
        url,
        description,
      });
    }
  }

  return {
    title: heading
      ? plainText(heading)
          .replace(/^[^\p{L}\p{N}]+/u, '')
          .trim()
      : 'Interactive MCP Playgrounds',
    descriptionHtml: renderHtml(descNodes),
    playgrounds,
  };
}

export function parseFaq(faqMarkdown: string) {
  const ast = mdParser.parse(faqMarkdown);
  const faq: Array<{ category: string; question: string; answerHtml: string }> =
    [];
  const faqCategories: Array<{ category: string; items: typeof faq }> = [];

  let category = 'General';
  let categoryItems: typeof faq = [];
  let question = '';
  let answerParagraphs: Paragraph[] = [];

  const flushQ = () => {
    if (question && answerParagraphs.length > 0) {
      const answerHtml = answerParagraphs
        .map((p) => renderHtml(p.children, true))
        .filter(Boolean)
        .join('<br /><br />');
      if (answerHtml) {
        const entry = { category, question, answerHtml };
        faq.push(entry);
        categoryItems.push(entry);
      }
    }
    question = '';
    answerParagraphs = [];
  };

  const flushCat = () => {
    flushQ();
    if (categoryItems.length > 0) {
      faqCategories.push({ category, items: categoryItems });
      categoryItems = [];
    }
  };

  for (const node of ast.children) {
    if (node.type === 'heading') {
      const text = plainText(node).trim();
      if (node.depth === 1) continue;
      if (node.depth === 2 && !text.startsWith('Q:')) {
        flushCat();
        category = text;
      } else if (
        (node.depth === 2 || node.depth === 3) &&
        text.startsWith('Q:')
      ) {
        flushQ();
        question = text.replace(/^Q:\s*/, '').trim();
      }
    } else if (question && node.type === 'paragraph') {
      answerParagraphs.push(node);
    }
  }
  flushCat();
  return { faq, faqCategories };
}

const isStr = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function isHeroCopy(data: unknown): data is HeroCopy {
  return isObj(data) && isStr(data.headline) && isStr(data.tagline);
}

export function isFormatComparisonArray(
  data: unknown
): data is FormatComparisonItem[] {
  if (!Array.isArray(data) || data.length === 0) {
    return false;
  }
  const seen = new Set<string>();
  return data.every((item) => {
    if (
      !isObj(item) ||
      !isStr(item.format) ||
      !isStr(item.codec) ||
      !isStr(item.transparency) ||
      !isStr(item.qualityLevels) ||
      !isStr(item.bestFor) ||
      !isStr(item.description)
    ) {
      return false;
    }
    const key = item.format.toLowerCase();
    if (!Object.hasOwn(FORMAT_CAPABILITIES, key) || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function isFormatComparisonColumnArray(
  data: unknown
): data is FormatComparisonColumn[] {
  if (!Array.isArray(data) || data.length === 0) {
    return false;
  }
  const seen = new Set<string>();
  return data.every((col) => {
    if (
      !isObj(col) ||
      !isStr(col.key) ||
      !isStr(col.header) ||
      (col.cellClassName !== undefined && !isStr(col.cellClassName))
    ) {
      return false;
    }
    const key = col.key as keyof FormatComparisonItem;
    if (!VALID_FORMAT_COLUMN_KEYS.has(key) || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function isFormatComparisonCatalog(
  data: unknown
): data is FormatComparisonCatalog {
  return (
    isObj(data) &&
    isFormatComparisonColumnArray(data.columns) &&
    isFormatComparisonArray(data.items)
  );
}

function normalizeFormatComparisons(
  data: unknown
): FormatComparisonCatalog | null {
  if (isFormatComparisonCatalog(data)) {
    return data;
  }
  if (isFormatComparisonArray(data)) {
    return {
      columns: DEFAULT_FORMAT_COLUMNS,
      items: data,
    };
  }
  return null;
}

export function isPlaygroundCatalogArray(
  data: unknown
): data is PlaygroundCatalogItem[] {
  return (
    Array.isArray(data) &&
    data.length > 0 &&
    data.every(
      (item) =>
        isObj(item) &&
        isStr(item.id) &&
        isStr(item.name) &&
        isStr(item.badge) &&
        isStr(item.url) &&
        /^https?:\/\//.test(item.url.trim()) &&
        isStr(item.description)
    )
  );
}

export function buildSeoData({
  readme,
  faqMarkdown,
  hero,
  formats,
  playgrounds,
  now = new Date(),
}: {
  readme: string;
  faqMarkdown: string;
  hero: unknown;
  formats: unknown;
  playgrounds: unknown;
  now?: Date;
}) {
  if (!isHeroCopy(hero)) throw new Error('Invalid docs/data/hero.json schema');
  const formatCatalog = normalizeFormatComparisons(formats);
  if (!formatCatalog) throw new Error('Invalid docs/data/formats.json schema');
  if (!isPlaygroundCatalogArray(playgrounds))
    throw new Error('Invalid docs/data/playgrounds.json schema');

  const features = parseWhySection(extractDelimitedBlock(readme, 'why'));
  const quickStartSteps = parseQuickStart(
    extractDelimitedBlock(readme, 'web-studio-quickstart')
  );
  const cliSection = parseCliSection(extractDelimitedBlock(readme, 'cli'));
  const mcpSection = parseMcpSection(extractDelimitedBlock(readme, 'mcp'));
  const mcpPlaygroundsSection = parseMcpPlaygroundsSection(
    extractDelimitedBlock(readme, 'playgrounds'),
    playgrounds
  );
  const { faq, faqCategories } = parseFaq(faqMarkdown);

  const missing: string[] = [];
  if (!features.length) missing.push('features');
  if (!quickStartSteps.length) missing.push('quickStartSteps');
  if (!cliSection.rawSnippet || !cliSection.commands.length)
    missing.push('cliSection');
  if (!mcpSection.configSnippet || !mcpSection.descriptionHtml)
    missing.push('mcpSection');
  if (
    !mcpPlaygroundsSection.playgrounds.length ||
    !mcpPlaygroundsSection.descriptionHtml
  )
    missing.push('mcpPlaygroundsSection');
  if (!faq.length || !faqCategories.length) missing.push('faq');
  if (missing.length) {
    throw new Error(`Extraction failed for section(s): ${missing.join(', ')}`);
  }

  return {
    headline: hero.headline,
    tagline: hero.tagline,
    features,
    quickStartSteps,
    cliSnippet: cliSection.rawSnippet,
    mcpSnippet: mcpSection.configSnippet,
    cliSection,
    mcpSection,
    mcpPlaygroundsSection,
    formatComparisonColumns: formatCatalog.columns,
    formatComparisons: formatCatalog.items,
    faq,
    faqCategories,
    lastUpdated: now.toISOString(),
  };
}

export function generateSeoDataFile(
  options: Partial<typeof DEFAULT_PATHS> = {}
) {
  const p = { ...DEFAULT_PATHS, ...options };
  const formats = JSON.parse(fs.readFileSync(p.formatsPath, 'utf8'));
  const seoData = buildSeoData({
    readme: fs.readFileSync(p.readmePath, 'utf8'),
    faqMarkdown: fs.readFileSync(p.faqPath, 'utf8'),
    hero: JSON.parse(fs.readFileSync(p.heroPath, 'utf8')),
    formats,
    playgrounds: JSON.parse(fs.readFileSync(p.playgroundsPath, 'utf8')),
  });

  const documentedFormats = new Set(
    seoData.formatComparisons.map((item) => item.format.toLowerCase())
  );
  const missingFormats = Object.keys(FORMAT_CAPABILITIES).filter(
    (id) => !documentedFormats.has(id)
  );
  if (missingFormats.length > 0) {
    throw new Error(
      `docs/data/formats.json is missing FORMAT_CAPABILITIES entries: ${missingFormats.join(', ')}`
    );
  }

  if (fs.existsSync(p.outputPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(p.outputPath, 'utf8'));
      const { lastUpdated: _c, ...cur } = seoData;
      const { lastUpdated: _e, ...prev } = existing;
      if (JSON.stringify(cur) === JSON.stringify(prev)) {
        return { written: false, outputPath: p.outputPath, data: seoData };
      }
    } catch {
      // Rewrite if unreadable
    }
  }

  fs.mkdirSync(path.dirname(p.outputPath), { recursive: true });
  fs.writeFileSync(
    p.outputPath,
    JSON.stringify(seoData, null, 2) + '\n',
    'utf8'
  );
  return { written: true, outputPath: p.outputPath, data: seoData };
}

const isDirectEntrypoint = (() => {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(path.resolve(process.argv[1])) ===
      fs.realpathSync(path.resolve(__filename))
    );
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isDirectEntrypoint) {
  try {
    const res = generateSeoDataFile();
    console.log(
      res.written
        ? `[SEO Data Extractor] Successfully generated ${res.outputPath}`
        : `[SEO Data Extractor] Content unchanged; skipping write for ${res.outputPath}`
    );
  } catch (error) {
    console.error('[SEO Data Extractor] Error generating SEO data:', error);
    process.exit(1);
  }
}
