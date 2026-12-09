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
  Strong,
} from 'mdast';

export interface FaqEntry {
  category?: string;
  question: string;
  answerHtml: string;
}

export interface FaqCategory {
  category: string;
  items: FaqEntry[];
}

export interface CliCommandItem {
  id: string;
  label: string;
  comment: string;
  command: string;
}

export interface CliSectionData {
  descriptionHtml: string;
  prerequisitesHtml: string;
  commands: CliCommandItem[];
  rawSnippet: string;
}

export interface McpSectionData {
  descriptionHtml: string;
  configSnippet: string;
  promptQuery: string;
}

export interface McpPlaygroundItem {
  id: string;
  name: string;
  badge: string;
  url: string;
  description: string;
}

export interface McpPlaygroundsSectionData {
  title: string;
  descriptionHtml: string;
  playgrounds: McpPlaygroundItem[];
}

export interface WhyItem {
  title: string;
  descriptionHtml: string;
}

export interface FormatComparisonItem {
  format: string;
  codec: string;
  transparency: string;
  bestFor: string;
  description: string;
}

export interface PlaygroundCatalogItem {
  id: string;
  name: string;
  badge: string;
  url: string;
  description: string;
}

export interface SeoDocumentationData {
  headline: string;
  tagline: string;
  features: WhyItem[];
  quickStartSteps: string[];
  cliSnippet: string;
  mcpSnippet: string;
  cliSection: CliSectionData;
  mcpSection: McpSectionData;
  mcpPlaygroundsSection: McpPlaygroundsSectionData;
  formatComparisons: FormatComparisonItem[];
  faq: FaqEntry[];
  faqCategories: FaqCategory[];
  lastUpdated: string;
}

const VALID_FORMAT_BADGES = new Set(['mp4', 'webm', 'apng', 'gif']);

interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
}

export function isAllowedHref(href: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    return false;
  }
  // Reject ASCII control characters (raw or percent-encoded)
  if (
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(href) ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(decoded)
  ) {
    return false;
  }
  const trimmed = decoded.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return true;
  }
  if (trimmed.startsWith('#') || trimmed.startsWith('./')) {
    return true;
  }
  // Allow single leading slash relative paths, reject protocol-relative '//' or '/\'
  if (trimmed.startsWith('/') && !/^[/\\]{2}/.test(trimmed)) {
    return true;
  }
  return false;
}

function sanitizeHastChildren(children: HastNode[]): HastNode[] {
  const sanitized: HastNode[] = [];
  for (const child of children) {
    if (child.children) {
      child.children = sanitizeHastChildren(child.children);
    }
    if (child.type === 'element' && child.tagName === 'img') {
      // SEO documentation slots do not render inline Markdown images
      continue;
    }
    if (child.type === 'element' && child.tagName === 'a') {
      const href = child.properties?.href;
      if (typeof href !== 'string' || !isAllowedHref(href)) {
        // Unwrap unsafe anchor into its sanitized children
        if (child.children) {
          sanitized.push(...child.children);
        }
        continue;
      }
    }
    sanitized.push(child);
  }
  return sanitized;
}

function sanitizeHastLinks() {
  return (tree: HastNode) => {
    if (tree.children) {
      tree.children = sanitizeHastChildren(tree.children);
    }
  };
}

const markdownParser = unified().use(remarkParse);
const blockHtmlProcessor = unified()
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(sanitizeHastLinks)
  .use(rehypeStringify);

export function parseMarkdownAst(markdown: string): Root {
  return markdownParser.parse(markdown);
}

export function toBlockHtml(nodes: RootContent[]): string {
  if (nodes.length === 0) return '';
  const mdastRoot: Root = { type: 'root', children: nodes };
  const hast = blockHtmlProcessor.runSync(mdastRoot) as HastNode;
  return blockHtmlProcessor.stringify(hast as never).trim();
}

export function toInlineHtml(phrasingNodes: PhrasingContent[]): string {
  if (phrasingNodes.length === 0) return '';
  const mdastRoot: Root = {
    type: 'root',
    children: [{ type: 'paragraph', children: phrasingNodes }],
  };
  const hast = blockHtmlProcessor.runSync(mdastRoot) as HastNode;
  if (
    hast.children &&
    hast.children.length === 1 &&
    hast.children[0].type === 'element' &&
    hast.children[0].tagName === 'p' &&
    hast.children[0].children
  ) {
    hast.children = hast.children[0].children;
  }
  return blockHtmlProcessor.stringify(hast as never).trim();
}

export function extractPlainText(
  nodeOrNodes: Node | Node[] | PhrasingContent | PhrasingContent[]
): string {
  const nodes = Array.isArray(nodeOrNodes) ? nodeOrNodes : [nodeOrNodes];
  let out = '';
  for (const node of nodes) {
    if ('value' in node && typeof node.value === 'string') {
      if (node.type === 'text' || node.type === 'inlineCode') {
        out += node.value;
      }
    } else if ('children' in node && Array.isArray(node.children)) {
      out += extractPlainText(node.children as Node[]);
    }
  }
  return out;
}

function walkMdast(root: Node, visitor: (node: Node) => boolean | void): void {
  const stop = visitor(root);
  if (stop === true) return;
  if ('children' in root && Array.isArray(root.children)) {
    for (const child of root.children as Node[]) {
      walkMdast(child, visitor);
    }
  }
}

/**
 * Extracts content between exact HTML comment delimiters:
 * `<!-- seo:<key>:start -->` ... `<!-- seo:<key>:end -->`.
 */
export function extractDelimitedBlock(markdown: string, key: string): string {
  const startMarker = `<!-- seo:${key}:start -->`;
  const endMarker = `<!-- seo:${key}:end -->`;

  const startIndex = markdown.indexOf(startMarker);
  if (startIndex === -1) {
    throw new Error(`Missing start delimiter "${startMarker}"`);
  }
  if (markdown.indexOf(startMarker, startIndex + startMarker.length) !== -1) {
    throw new Error(`Duplicate start delimiter "${startMarker}"`);
  }

  const endIndex = markdown.indexOf(endMarker);
  if (endIndex === -1) {
    throw new Error(`Missing end delimiter "${endMarker}"`);
  }
  if (markdown.indexOf(endMarker, endIndex + endMarker.length) !== -1) {
    throw new Error(`Duplicate end delimiter "${endMarker}"`);
  }

  const contentStart = startIndex + startMarker.length;
  if (endIndex <= contentStart) {
    throw new Error(
      `Invalid delimiter order for "${key}": end delimiter precedes start delimiter`
    );
  }

  const extracted = markdown.slice(contentStart, endIndex).trim();
  if (!extracted) {
    throw new Error(`Delimited block "${key}" is empty`);
  }
  return extracted;
}

function stripLeadingColonFromPhrasing(
  nodes: PhrasingContent[]
): PhrasingContent[] {
  if (nodes.length === 0) return [];
  const cloned = nodes.map((n) => ({ ...n }));
  const first = cloned[0];
  if (first.type === 'text') {
    const stripped = first.value.replace(/^\s*:\s*/, '');
    if (stripped.length === 0) {
      return cloned.slice(1);
    }
    first.value = stripped;
  }
  return cloned;
}

export function parseWhySection(whyMarkdown: string): WhyItem[] {
  const ast = parseMarkdownAst(whyMarkdown);
  const items: WhyItem[] = [];

  for (const node of ast.children) {
    if (node.type !== 'list') continue;
    for (const listItem of node.children) {
      const firstParagraph = listItem.children.find(
        (child): child is Paragraph => child.type === 'paragraph'
      );
      if (!firstParagraph || firstParagraph.children.length === 0) continue;

      const [firstChild, ...rest] = firstParagraph.children;
      if (firstChild.type !== 'strong') continue;

      const title = extractPlainText(firstChild.children)
        .replace(/:\s*$/, '')
        .trim();
      const descriptionNodes = stripLeadingColonFromPhrasing(rest);
      const descriptionHtml = toInlineHtml(descriptionNodes);

      if (title && descriptionHtml) {
        items.push({ title, descriptionHtml });
      }
    }
  }

  return items;
}

export function parseQuickStart(quickStartMarkdown: string): string[] {
  const ast = parseMarkdownAst(quickStartMarkdown);
  const steps: string[] = [];

  for (const node of ast.children) {
    if (node.type !== 'list') continue;
    for (const listItem of node.children) {
      const paragraphs = listItem.children.filter(
        (child): child is Paragraph => child.type === 'paragraph'
      );
      if (paragraphs.length === 0) continue;
      const stepHtml = paragraphs
        .map((p) => toInlineHtml(p.children))
        .filter(Boolean)
        .join('<br /><br />');
      if (stepHtml) {
        steps.push(stepHtml);
      }
    }
  }

  return steps;
}

function resolveCliCommandLabel(comment: string, index: number): string {
  const lower = comment.toLowerCase();
  if (lower.includes('dotlottie') || comment.includes('.lottie')) {
    return 'dotLottie (.lottie)';
  }
  if (lower.includes('.tgs') || lower.includes('telegram')) {
    return 'Telegram (.tgs)';
  }
  if (lower.includes('lottie')) {
    return 'Lottie (.json)';
  }
  if (lower.includes('auto-detected')) {
    return 'Auto-detect Duration';
  }
  if (lower.includes('gif output')) {
    return 'Transparent GIF';
  }
  if (lower.includes('custom resolution')) {
    return 'Custom Resolution';
  }
  if (lower.includes('custom bitrate')) {
    return 'Quality & Bitrate';
  }
  if (lower.includes('animated png')) {
    return 'Animated PNG';
  }
  if (lower.includes('docker')) {
    return 'Docker (Zero Deps)';
  }
  if (comment) {
    return comment.slice(0, 24);
  }
  return `Command ${index + 1}`;
}

export function parseCliSection(cliMarkdown: string): CliSectionData {
  const ast = parseMarkdownAst(cliMarkdown);
  const descriptionNodes: RootContent[] = [];
  const prerequisitesNodes: RootContent[] = [];
  let rawSnippet = '';

  let seenQuickStartHeading = false;
  let seenBashCode = false;

  for (const node of ast.children) {
    if (
      !seenQuickStartHeading &&
      node.type === 'heading' &&
      node.depth === 3 &&
      extractPlainText(node.children).toLowerCase().includes('quick start')
    ) {
      seenQuickStartHeading = true;
      continue;
    }

    if (!seenQuickStartHeading) {
      descriptionNodes.push(node);
      continue;
    }

    if (!seenBashCode && node.type === 'code' && node.lang === 'bash') {
      rawSnippet = node.value.trim();
      seenBashCode = true;
      continue;
    }

    if (!seenBashCode) {
      prerequisitesNodes.push(node);
    }
  }

  const commands: CliCommandItem[] = [];
  if (rawSnippet) {
    const pairs = rawSnippet.split(/\n\s*\n/);
    for (let i = 0; i < pairs.length; i++) {
      const block = pairs[i].trim();
      if (!block) continue;
      const lines = block.split('\n').map((l) => l.trim());
      const comment = lines
        .filter((l) => l.startsWith('#'))
        .map((l) => l.replace(/^#\s*/, ''))
        .join(' ');
      const command = lines
        .filter((l) => !l.startsWith('#') && l.length > 0)
        .join(' ');

      if (command) {
        commands.push({
          id: `cli-cmd-${i + 1}`,
          label: resolveCliCommandLabel(comment, i),
          comment,
          command,
        });
      }
    }
  }

  return {
    descriptionHtml: toBlockHtml(descriptionNodes),
    prerequisitesHtml: toBlockHtml(prerequisitesNodes),
    commands,
    rawSnippet,
  };
}

export function parseMcpSection(mcpMarkdown: string): McpSectionData {
  const ast = parseMarkdownAst(mcpMarkdown);
  const descriptionNodes: RootContent[] = [];

  for (const node of ast.children) {
    if (node.type === 'list' || node.type === 'code') {
      break;
    }
    descriptionNodes.push(node);
  }

  let configSnippet = '';
  let promptQuery = '';

  walkMdast(ast, (node) => {
    if (!configSnippet && node.type === 'code') {
      const codeNode = node as Code;
      if (codeNode.lang === 'json') {
        configSnippet = codeNode.value.trim();
      }
    }
    if (!promptQuery && node.type === 'blockquote') {
      promptQuery = extractPlainText(node)
        .trim()
        .replace(/^["“]|["”]$/g, '')
        .trim();
    }
  });

  return {
    descriptionHtml: toBlockHtml(descriptionNodes),
    configSnippet,
    promptQuery:
      promptQuery ||
      'Convert examples/example.svg into a 60fps transparent WebM video.',
  };
}

function findFirstLink(nodes: PhrasingContent[]): Link | null {
  for (const node of nodes) {
    if (node.type === 'link') return node;
    if ('children' in node && Array.isArray(node.children)) {
      const nested = findFirstLink(node.children as PhrasingContent[]);
      if (nested) return nested;
    }
  }
  return null;
}

export function parseMcpPlaygroundsSection(
  playgroundsMarkdown: string,
  catalog: PlaygroundCatalogItem[]
): McpPlaygroundsSectionData {
  const ast = parseMarkdownAst(playgroundsMarkdown);
  const catalogByUrl = new Map(catalog.map((item) => [item.url, item]));

  let title = '';
  const descriptionNodes: RootContent[] = [];
  const playgrounds: McpPlaygroundItem[] = [];
  let seenList = false;

  for (const node of ast.children) {
    if (!title && node.type === 'heading') {
      const heading = node as Heading;
      title = extractPlainText(heading.children)
        .replace(/^[^\p{L}\p{N}]+/u, '')
        .trim();
      continue;
    }

    if (node.type === 'list') {
      seenList = true;
      const list = node as List;
      for (const listItem of list.children) {
        const paragraph = listItem.children.find(
          (child): child is Paragraph => child.type === 'paragraph'
        );
        if (!paragraph) continue;

        const link = findFirstLink(paragraph.children);
        if (!link) continue;

        const name = extractPlainText(link.children).trim();
        const url = link.url.trim();

        const strongIndex = paragraph.children.findIndex(
          (child): child is Strong => child.type === 'strong'
        );
        const linkIndex = paragraph.children.findIndex(
          (child) => child.type === 'link'
        );
        const splitIndex = strongIndex !== -1 ? strongIndex : linkIndex;
        const trailingNodes =
          splitIndex !== -1 ? paragraph.children.slice(splitIndex + 1) : [];
        const description = extractPlainText(trailingNodes)
          .replace(/^\s*:\s*/, '')
          .trim();

        const catalogMatch = catalogByUrl.get(url);
        if (!catalogMatch) {
          throw new Error(
            `Playground URL "${url}" (${name}) in README.md is missing from docs/data/playgrounds.json`
          );
        }

        if (name && url && description) {
          playgrounds.push({
            id: catalogMatch.id,
            name,
            badge: catalogMatch.badge,
            url,
            description,
          });
        }
      }
      continue;
    }

    if (!seenList && node.type === 'paragraph') {
      descriptionNodes.push(node);
    }
  }

  return {
    title: title || 'Interactive MCP Playgrounds',
    descriptionHtml: toBlockHtml(descriptionNodes),
    playgrounds,
  };
}

export function parseFaq(faqMarkdown: string): {
  faq: FaqEntry[];
  faqCategories: FaqCategory[];
} {
  const ast = parseMarkdownAst(faqMarkdown);
  const faq: FaqEntry[] = [];
  const faqCategories: FaqCategory[] = [];

  let currentCategory = 'General';
  let currentCategoryItems: FaqEntry[] = [];
  let currentQuestion = '';
  let currentAnswerParagraphs: Paragraph[] = [];

  const flushQuestion = () => {
    if (currentQuestion && currentAnswerParagraphs.length > 0) {
      const answerHtml = currentAnswerParagraphs
        .map((p) => toInlineHtml(p.children))
        .filter(Boolean)
        .join('<br /><br />');

      if (answerHtml) {
        const entry: FaqEntry = {
          category: currentCategory,
          question: currentQuestion,
          answerHtml,
        };
        faq.push(entry);
        currentCategoryItems.push(entry);
      }
    }
    currentQuestion = '';
    currentAnswerParagraphs = [];
  };

  const flushCategory = () => {
    flushQuestion();
    if (currentCategoryItems.length > 0) {
      faqCategories.push({
        category: currentCategory,
        items: [...currentCategoryItems],
      });
      currentCategoryItems = [];
    }
  };

  for (const node of ast.children) {
    if (node.type === 'heading') {
      const headingText = extractPlainText(node.children).trim();
      if (node.depth === 1) {
        continue;
      }
      if (node.depth === 2 && !headingText.startsWith('Q:')) {
        flushCategory();
        currentCategory = headingText;
        continue;
      }
      if (
        (node.depth === 2 || node.depth === 3) &&
        headingText.startsWith('Q:')
      ) {
        flushQuestion();
        currentQuestion = headingText.replace(/^Q:\s*/, '').trim();
        continue;
      }
    }

    if (currentQuestion && node.type === 'paragraph') {
      currentAnswerParagraphs.push(node);
    }
  }

  flushCategory();
  return { faq, faqCategories };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isFormatComparisonArray(
  data: unknown
): data is FormatComparisonItem[] {
  if (!Array.isArray(data) || data.length === 0) return false;
  return data.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      !Array.isArray(item) &&
      isNonEmptyString((item as Record<string, unknown>).format) &&
      VALID_FORMAT_BADGES.has(
        ((item as Record<string, unknown>).format as string).toLowerCase()
      ) &&
      isNonEmptyString((item as Record<string, unknown>).codec) &&
      isNonEmptyString((item as Record<string, unknown>).transparency) &&
      isNonEmptyString((item as Record<string, unknown>).bestFor) &&
      isNonEmptyString((item as Record<string, unknown>).description)
  );
}

export function isPlaygroundCatalogArray(
  data: unknown
): data is PlaygroundCatalogItem[] {
  if (!Array.isArray(data) || data.length === 0) return false;
  return data.every((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return false;
    }
    const record = item as Record<string, unknown>;
    return (
      isNonEmptyString(record.id) &&
      isNonEmptyString(record.name) &&
      isNonEmptyString(record.badge) &&
      isNonEmptyString(record.url) &&
      isAllowedHref(record.url) &&
      isNonEmptyString(record.description)
    );
  });
}

export interface BuildSeoDataInput {
  readme: string;
  faqMarkdown: string;
  formats: unknown;
  playgrounds: unknown;
  now?: Date;
}

export function buildSeoData({
  readme,
  faqMarkdown,
  formats,
  playgrounds,
  now = new Date(),
}: BuildSeoDataInput): SeoDocumentationData {
  if (!isFormatComparisonArray(formats)) {
    throw new Error(
      'Invalid docs/data/formats.json schema: expected non-empty array of supported format comparison entries.'
    );
  }
  if (!isPlaygroundCatalogArray(playgrounds)) {
    throw new Error(
      'Invalid docs/data/playgrounds.json schema: expected non-empty array of valid playground entries.'
    );
  }

  const whyBlock = extractDelimitedBlock(readme, 'why');
  const quickStartBlock = extractDelimitedBlock(
    readme,
    'web-studio-quickstart'
  );
  const cliBlock = extractDelimitedBlock(readme, 'cli');
  const mcpBlock = extractDelimitedBlock(readme, 'mcp');
  const playgroundsBlock = extractDelimitedBlock(readme, 'playgrounds');

  const features = parseWhySection(whyBlock);
  const quickStartSteps = parseQuickStart(quickStartBlock);
  const cliSection = parseCliSection(cliBlock);
  const mcpSection = parseMcpSection(mcpBlock);
  const mcpPlaygroundsSection = parseMcpPlaygroundsSection(
    playgroundsBlock,
    playgrounds
  );
  const { faq, faqCategories } = parseFaq(faqMarkdown);

  const seoData: SeoDocumentationData = {
    // UI headline: concise, display-friendly — intentionally NOT sourced from
    // package.json (which contains technical npm descriptions, not UI copy).
    headline: 'High-Fidelity SVG & Lottie Animation to Video Studio',
    tagline:
      'Transform animated SVGs (CSS & SMIL) and Lottie (.json, .lottie, .tgs) into MP4, WebM, MKV, MOV, aPNG, or GIF with full alpha-channel transparency — directly in your browser or via CLI/MCP.',
    features,
    quickStartSteps,
    cliSnippet: cliSection.rawSnippet,
    mcpSnippet: mcpSection.configSnippet,
    cliSection,
    mcpSection,
    mcpPlaygroundsSection,
    formatComparisons: formats,
    faq,
    faqCategories,
    lastUpdated: now.toISOString(),
  };

  const validationErrors: string[] = [];
  if (!features.length) {
    validationErrors.push('features (README "Why SVG to Video?")');
  }
  if (!quickStartSteps.length) {
    validationErrors.push(
      'quickStartSteps (README "Web Studio > Quick Start")'
    );
  }
  if (!cliSection.rawSnippet || !cliSection.commands.length) {
    validationErrors.push(
      'cliSection / cliSnippet (README "CLI / Docker Tool")'
    );
  }
  if (!mcpSection.configSnippet || !mcpSection.descriptionHtml) {
    validationErrors.push(
      'mcpSection / mcpSnippet (README "AI Agent & MCP Integration")'
    );
  }
  if (
    !mcpPlaygroundsSection.playgrounds.length ||
    !mcpPlaygroundsSection.title ||
    !mcpPlaygroundsSection.descriptionHtml
  ) {
    validationErrors.push(
      'mcpPlaygroundsSection (README "Interactive MCP Playgrounds")'
    );
  }
  if (!faq.length || !faqCategories.length) {
    validationErrors.push('faq / faqCategories (docs/FAQ.md)');
  }

  if (validationErrors.length > 0) {
    throw new Error(
      `Extraction failed for essential documentation section(s): ${validationErrors.join(
        ', '
      )}. Please verify source markdown formatting contracts in CONTRIBUTING.md.`
    );
  }

  return seoData;
}
