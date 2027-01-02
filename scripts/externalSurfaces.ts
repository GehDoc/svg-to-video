import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { FORMAT_CAPABILITIES } from '../shared/formatCapabilities.js';

export type ExternalSurfaceName =
  'github' | 'dockerhub' | 'huggingface' | 'gh-profile';

export type SurfaceActionStatus =
  | 'in-sync'
  | 'updated'
  | 'would-update'
  | 'pr-opened'
  | 'pr-updated'
  | 'skipped-missing-token'
  | 'skipped-permission';

export interface SurfaceSyncResult {
  surface: ExternalSurfaceName;
  status: SurfaceActionStatus;
  summary: string;
  warnings: string[];
}

export interface GitHubSurfaceConfig {
  repository: string;
  description: string;
  homepage: string;
  topics: string[];
}

export interface DockerHubSurfaceConfig {
  repository: string;
  shortDescription: string;
  overviewPath: string;
}

export interface HuggingFaceSurfaceConfig {
  spaceId: string;
  readmePath: string;
}

export interface GitHubPagesProfileConfig {
  repository: string;
  branch: string;
  projectUrl: string;
  metaDescription: string;
  ogDescription: string;
  twitterDescription: string;
  keywords: string;
  softwareDescription: string;
  featuredDescriptionHtml: string;
}

export interface ExternalSurfacesManifest {
  github: GitHubSurfaceConfig;
  dockerHub: DockerHubSurfaceConfig;
  huggingFace: HuggingFaceSurfaceConfig;
  githubPagesProfile: GitHubPagesProfileConfig;
}

export interface ValidatedExternalSurfaces {
  manifest: ExternalSurfacesManifest;
  dockerHubOverview: string;
  huggingFaceReadme: string;
  pkgVersion: string;
  pkgName: string;
  pkgHomepage: string;
  pkgEnginesNode: string;
}

export interface SyncRunOptions {
  dryRun: boolean;
  strict: boolean;
  githubToken: string;
  dockerUsername: string;
  dockerPassword: string;
  huggingFaceToken: string;
  portfolioToken: string;
}

export type ExecFileSyncFn = (
  file: string,
  args: readonly string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    encoding: 'utf-8';
    stdio?: ['ignore', 'pipe', 'pipe'];
  }
) => string;

export interface SyncDependencies {
  fetchFn?: typeof fetch;
  execFileSyncFn?: ExecFileSyncFn;
  formatFilesFn?: (repoDir: string, files: readonly string[]) => void;
  nowIsoDateFn?: () => string;
}

const GITHUB_TOPIC_REGEX = /^[a-z0-9][a-z0-9-]{0,49}$/;
const OWNER_REPO_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PORTFOLIO_SYNC_BRANCH = 'chore/sync-svg-to-video';
const SOFTWARE_JSONLD_ID = 'https://gehdoc.github.io/svg-to-video/#software';
const MAX_GITHUB_TOPICS = 20;
const MAX_GITHUB_DESCRIPTION = 350;
const MAX_DOCKERHUB_SHORT_DESC = 100;
const MAX_DOCKERHUB_OVERVIEW_BYTES = 25_000;
const MAX_HF_SHORT_DESC = 60;
const MAX_PORTFOLIO_META_DESC = 160;
const MAX_PORTFOLIO_SOCIAL_DESC = 200;
const MAX_PORTFOLIO_SOFTWARE_DESC = 300;
const MAX_PORTFOLIO_FEATURED_TEXT = 270;

export class HttpStatusError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(status: number, url: string, message: string) {
    super(`HTTP ${status} from ${url}: ${message}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.url = url;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
  context: string
): string {
  const val = obj[key];
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`${context}.${key} must be a non-empty string`);
  }
  return val;
}

function assertStringArray(
  obj: Record<string, unknown>,
  key: string,
  context: string
): string[] {
  const val = obj[key];
  if (
    !Array.isArray(val) ||
    val.some((item) => typeof item !== 'string' || item.trim().length === 0)
  ) {
    throw new Error(`${context}.${key} must be an array of non-empty strings`);
  }
  return val;
}

function stripHtmlAndDecodeEntities(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function redactSecrets(
  text: string,
  secrets: readonly string[]
): string {
  let output = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      output = output.split(secret).join('***');
    }
  }
  return output;
}

function assertIncludesAllFormatLabels(
  text: string,
  context: string,
  formatLabels: readonly string[]
): void {
  const lower = text.toLowerCase();
  const missing = formatLabels.filter(
    (label) => !lower.includes(label.toLowerCase())
  );
  if (missing.length > 0) {
    throw new Error(
      `${context} is missing output format label(s): ${missing.join(', ')}`
    );
  }
}

function parseYamlFrontmatter(markdown: string): Record<string, string> {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    throw new Error(
      'docs/data/huggingface-readme.md must begin with valid YAML frontmatter (--- ... ---)'
    );
  }
  const fields: Record<string, string> = {};
  for (const rawLine of match[1].split(/\r?\n/)) {
    const kv = rawLine.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (kv) {
      fields[kv[1]] = kv[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return fields;
}

function parseExternalSurfacesManifest(raw: unknown): ExternalSurfacesManifest {
  if (!isRecord(raw)) {
    throw new Error('external-surfaces.json root must be a JSON object');
  }

  if (!isRecord(raw.github)) {
    throw new Error('external-surfaces.json.github must be an object');
  }
  if (!isRecord(raw.dockerHub)) {
    throw new Error('external-surfaces.json.dockerHub must be an object');
  }
  if (!isRecord(raw.huggingFace)) {
    throw new Error('external-surfaces.json.huggingFace must be an object');
  }
  if (!isRecord(raw.githubPagesProfile)) {
    throw new Error(
      'external-surfaces.json.githubPagesProfile must be an object'
    );
  }

  return {
    github: {
      repository: assertNonEmptyString(
        raw.github,
        'repository',
        'external-surfaces.json.github'
      ),
      description: assertNonEmptyString(
        raw.github,
        'description',
        'external-surfaces.json.github'
      ),
      homepage: assertNonEmptyString(
        raw.github,
        'homepage',
        'external-surfaces.json.github'
      ),
      topics: assertStringArray(
        raw.github,
        'topics',
        'external-surfaces.json.github'
      ),
    },
    dockerHub: {
      repository: assertNonEmptyString(
        raw.dockerHub,
        'repository',
        'external-surfaces.json.dockerHub'
      ),
      shortDescription: assertNonEmptyString(
        raw.dockerHub,
        'shortDescription',
        'external-surfaces.json.dockerHub'
      ),
      overviewPath: assertNonEmptyString(
        raw.dockerHub,
        'overviewPath',
        'external-surfaces.json.dockerHub'
      ),
    },
    huggingFace: {
      spaceId: assertNonEmptyString(
        raw.huggingFace,
        'spaceId',
        'external-surfaces.json.huggingFace'
      ),
      readmePath: assertNonEmptyString(
        raw.huggingFace,
        'readmePath',
        'external-surfaces.json.huggingFace'
      ),
    },
    githubPagesProfile: {
      repository: assertNonEmptyString(
        raw.githubPagesProfile,
        'repository',
        'external-surfaces.json.githubPagesProfile'
      ),
      branch: assertNonEmptyString(
        raw.githubPagesProfile,
        'branch',
        'external-surfaces.json.githubPagesProfile'
      ),
      projectUrl: assertNonEmptyString(
        raw.githubPagesProfile,
        'projectUrl',
        'external-surfaces.json.githubPagesProfile'
      ),
      metaDescription: assertNonEmptyString(
        raw.githubPagesProfile,
        'metaDescription',
        'external-surfaces.json.githubPagesProfile'
      ),
      ogDescription: assertNonEmptyString(
        raw.githubPagesProfile,
        'ogDescription',
        'external-surfaces.json.githubPagesProfile'
      ),
      twitterDescription: assertNonEmptyString(
        raw.githubPagesProfile,
        'twitterDescription',
        'external-surfaces.json.githubPagesProfile'
      ),
      keywords: assertNonEmptyString(
        raw.githubPagesProfile,
        'keywords',
        'external-surfaces.json.githubPagesProfile'
      ),
      softwareDescription: assertNonEmptyString(
        raw.githubPagesProfile,
        'softwareDescription',
        'external-surfaces.json.githubPagesProfile'
      ),
      featuredDescriptionHtml: assertNonEmptyString(
        raw.githubPagesProfile,
        'featuredDescriptionHtml',
        'external-surfaces.json.githubPagesProfile'
      ),
    },
  };
}

function readJsonFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
}

export function validateExternalSurfaces(
  repoRoot: string
): ValidatedExternalSurfaces {
  const manifestPath = path.resolve(
    repoRoot,
    'docs/data/external-surfaces.json'
  );
  const pkgPath = path.resolve(repoRoot, 'package.json');
  const mcpPath = path.resolve(repoRoot, 'mcp.json');
  const playgroundsPath = path.resolve(repoRoot, 'docs/data/playgrounds.json');

  const manifest = parseExternalSurfacesManifest(readJsonFile(manifestPath));
  const rawPkg = readJsonFile(pkgPath);
  const rawMcp = readJsonFile(mcpPath);
  const rawPlaygrounds = readJsonFile(playgroundsPath);

  if (!isRecord(rawPkg) || !isRecord(rawPkg.engines)) {
    throw new Error('package.json must contain valid metadata and engines');
  }
  const pkgName = assertNonEmptyString(rawPkg, 'name', 'package.json');
  const pkgVersion = assertNonEmptyString(rawPkg, 'version', 'package.json');
  const pkgHomepage = assertNonEmptyString(rawPkg, 'homepage', 'package.json');
  const pkgEnginesNode = assertNonEmptyString(
    rawPkg.engines,
    'node',
    'package.json.engines'
  );

  if (!isRecord(rawMcp) || !Array.isArray(rawMcp.packages)) {
    throw new Error('mcp.json must contain packages[]');
  }

  const mcpEnvNames = new Set<string>();
  for (const pkgEntry of rawMcp.packages) {
    if (isRecord(pkgEntry) && Array.isArray(pkgEntry.environmentVariables)) {
      for (const envVar of pkgEntry.environmentVariables) {
        if (isRecord(envVar) && typeof envVar.name === 'string') {
          mcpEnvNames.add(envVar.name);
        }
      }
    }
  }

  const formatLabels = Object.values(FORMAT_CAPABILITIES).map(
    (cap) => cap.label
  );

  // 1. Validate GitHub Repository metadata
  if (!OWNER_REPO_REGEX.test(manifest.github.repository)) {
    throw new Error(
      `Invalid github.repository format: ${manifest.github.repository}`
    );
  }
  if (manifest.github.description.length > MAX_GITHUB_DESCRIPTION) {
    throw new Error(
      `github.description exceeds ${MAX_GITHUB_DESCRIPTION} chars (${manifest.github.description.length})`
    );
  }
  for (const surfaceToken of ['Web', 'CLI', 'MCP']) {
    if (!manifest.github.description.includes(surfaceToken)) {
      throw new Error(
        `github.description must highlight primary surface "${surfaceToken}"`
      );
    }
  }
  assertIncludesAllFormatLabels(
    manifest.github.description,
    'github.description',
    formatLabels
  );
  const expectedGithubHomepage = `${pkgHomepage}?utm_source=github_repo_about`;
  if (manifest.github.homepage !== expectedGithubHomepage) {
    throw new Error(
      `github.homepage must equal "${expectedGithubHomepage}" (got "${manifest.github.homepage}")`
    );
  }
  if (
    manifest.github.topics.length === 0 ||
    manifest.github.topics.length > MAX_GITHUB_TOPICS
  ) {
    throw new Error(
      `github.topics must contain 1..${MAX_GITHUB_TOPICS} topics (got ${manifest.github.topics.length})`
    );
  }
  const seenTopics = new Set<string>();
  for (const topic of manifest.github.topics) {
    if (!GITHUB_TOPIC_REGEX.test(topic)) {
      throw new Error(`Invalid GitHub topic slug: "${topic}"`);
    }
    if (seenTopics.has(topic)) {
      throw new Error(`Duplicate GitHub topic: "${topic}"`);
    }
    seenTopics.add(topic);
  }

  // 2. Validate Docker Hub metadata & Overview Markdown
  if (!OWNER_REPO_REGEX.test(manifest.dockerHub.repository)) {
    throw new Error(
      `Invalid dockerHub.repository format: ${manifest.dockerHub.repository}`
    );
  }
  if (manifest.dockerHub.shortDescription.length > MAX_DOCKERHUB_SHORT_DESC) {
    throw new Error(
      `dockerHub.shortDescription exceeds ${MAX_DOCKERHUB_SHORT_DESC} chars (${manifest.dockerHub.shortDescription.length})`
    );
  }
  assertIncludesAllFormatLabels(
    manifest.dockerHub.shortDescription,
    'dockerHub.shortDescription',
    formatLabels
  );

  const dockerOverviewFullPath = path.resolve(
    repoRoot,
    manifest.dockerHub.overviewPath
  );
  if (!fs.existsSync(dockerOverviewFullPath)) {
    throw new Error(
      `Missing Docker Hub overview file: ${manifest.dockerHub.overviewPath}`
    );
  }
  const dockerHubOverview = fs.readFileSync(dockerOverviewFullPath, 'utf-8');
  const overviewBytes = Buffer.byteLength(dockerHubOverview, 'utf-8');
  if (overviewBytes === 0 || overviewBytes > MAX_DOCKERHUB_OVERVIEW_BYTES) {
    throw new Error(
      `dockerhub-overview.md size must be 1..${MAX_DOCKERHUB_OVERVIEW_BYTES} bytes (got ${overviewBytes})`
    );
  }
  if (!dockerHubOverview.includes('utm_source=dockerhub&utm_medium=readme')) {
    throw new Error(
      'dockerhub-overview.md must include canonical UTM utm_source=dockerhub&utm_medium=readme'
    );
  }
  for (const requiredToken of [
    'THIRD_PARTY_NOTICES.md',
    'LICENSE',
    'GPLv3',
    pkgName,
  ]) {
    if (!dockerHubOverview.includes(requiredToken)) {
      throw new Error(
        `dockerhub-overview.md must reference "${requiredToken}"`
      );
    }
  }
  for (const envName of [
    'MCP_HOSTED_MAX_RESPONSE_BYTES',
    'MCP_MAX_CONCURRENCY',
    'MCP_MAX_QUEUE_SIZE',
    'MCP_QUEUE_TIMEOUT_MS',
  ]) {
    if (mcpEnvNames.has(envName) && !dockerHubOverview.includes(envName)) {
      throw new Error(
        `dockerhub-overview.md must document ${envName} from mcp.json`
      );
    }
  }
  assertIncludesAllFormatLabels(
    dockerHubOverview,
    'dockerhub-overview.md',
    formatLabels
  );

  // 3. Validate HuggingFace Space metadata & README.md
  if (!OWNER_REPO_REGEX.test(manifest.huggingFace.spaceId)) {
    throw new Error(
      `Invalid huggingFace.spaceId format: ${manifest.huggingFace.spaceId}`
    );
  }
  if (!Array.isArray(rawPlaygrounds)) {
    throw new Error('docs/data/playgrounds.json must be an array');
  }
  const hfPlayground = rawPlaygrounds.find(
    (item) => isRecord(item) && item.id === 'huggingface'
  );
  const expectedHfUrl = `https://huggingface.co/spaces/${manifest.huggingFace.spaceId}`;
  if (!isRecord(hfPlayground) || hfPlayground.url !== expectedHfUrl) {
    throw new Error(
      `huggingFace.spaceId URL (${expectedHfUrl}) must match docs/data/playgrounds.json`
    );
  }

  const hfReadmeFullPath = path.resolve(
    repoRoot,
    manifest.huggingFace.readmePath
  );
  if (!fs.existsSync(hfReadmeFullPath)) {
    throw new Error(
      `Missing HuggingFace README file: ${manifest.huggingFace.readmePath}`
    );
  }
  const huggingFaceReadme = fs.readFileSync(hfReadmeFullPath, 'utf-8');
  const frontmatter = parseYamlFrontmatter(huggingFaceReadme);
  if (frontmatter.sdk !== 'gradio') {
    throw new Error(
      `huggingface-readme.md frontmatter sdk must be "gradio" (got "${frontmatter.sdk ?? ''}")`
    );
  }
  if (frontmatter.license !== 'mit') {
    throw new Error(
      `huggingface-readme.md frontmatter license must be "mit" (got "${frontmatter.license ?? ''}")`
    );
  }
  if (frontmatter.app_file !== 'app.py') {
    throw new Error(
      `huggingface-readme.md frontmatter app_file must be "app.py" (got "${frontmatter.app_file ?? ''}")`
    );
  }
  if (
    !frontmatter.short_description ||
    frontmatter.short_description.length > MAX_HF_SHORT_DESC
  ) {
    throw new Error(
      `huggingface-readme.md frontmatter short_description must be 1..${MAX_HF_SHORT_DESC} chars`
    );
  }
  if (!huggingFaceReadme.includes('utm_source=huggingface&utm_medium=space')) {
    throw new Error(
      'huggingface-readme.md must include canonical UTM utm_source=huggingface&utm_medium=space'
    );
  }
  for (const requiredToken of [
    pkgName,
    'MCP_MAX_CONCURRENCY=2',
    'MCP_MAX_QUEUE_SIZE=4',
    'MCP_QUEUE_TIMEOUT_MS=30000',
  ]) {
    if (!huggingFaceReadme.includes(requiredToken)) {
      throw new Error(
        `huggingface-readme.md must reference "${requiredToken}"`
      );
    }
  }
  assertIncludesAllFormatLabels(
    huggingFaceReadme,
    'huggingface-readme.md',
    formatLabels
  );

  // 4. Validate Personal GitHub Pages Portfolio config
  const profile = manifest.githubPagesProfile;
  if (!OWNER_REPO_REGEX.test(profile.repository)) {
    throw new Error(
      `Invalid githubPagesProfile.repository format: ${profile.repository}`
    );
  }
  if (profile.projectUrl !== pkgHomepage) {
    throw new Error(
      `githubPagesProfile.projectUrl must equal "${pkgHomepage}" (got "${profile.projectUrl}")`
    );
  }
  if (profile.metaDescription.length > MAX_PORTFOLIO_META_DESC) {
    throw new Error(
      `githubPagesProfile.metaDescription exceeds ${MAX_PORTFOLIO_META_DESC} chars (${profile.metaDescription.length})`
    );
  }
  if (
    !profile.metaDescription.includes('GehDoc') ||
    !profile.metaDescription.includes('SVG to Video')
  ) {
    throw new Error(
      'githubPagesProfile.metaDescription must stay person-first (GehDoc) while featuring SVG to Video'
    );
  }
  if (profile.ogDescription.length > MAX_PORTFOLIO_SOCIAL_DESC) {
    throw new Error(
      `githubPagesProfile.ogDescription exceeds ${MAX_PORTFOLIO_SOCIAL_DESC} chars (${profile.ogDescription.length})`
    );
  }
  if (profile.twitterDescription.length > MAX_PORTFOLIO_SOCIAL_DESC) {
    throw new Error(
      `githubPagesProfile.twitterDescription exceeds ${MAX_PORTFOLIO_SOCIAL_DESC} chars (${profile.twitterDescription.length})`
    );
  }
  if (profile.softwareDescription.length > MAX_PORTFOLIO_SOFTWARE_DESC) {
    throw new Error(
      `githubPagesProfile.softwareDescription exceeds ${MAX_PORTFOLIO_SOFTWARE_DESC} chars (${profile.softwareDescription.length})`
    );
  }
  assertIncludesAllFormatLabels(
    profile.softwareDescription,
    'githubPagesProfile.softwareDescription',
    formatLabels
  );
  const featuredVisibleText = stripHtmlAndDecodeEntities(
    profile.featuredDescriptionHtml
  );
  if (
    featuredVisibleText.length === 0 ||
    featuredVisibleText.length > MAX_PORTFOLIO_FEATURED_TEXT
  ) {
    throw new Error(
      `githubPagesProfile.featuredDescriptionHtml visible text must be 1..${MAX_PORTFOLIO_FEATURED_TEXT} chars (got ${featuredVisibleText.length})`
    );
  }
  assertIncludesAllFormatLabels(
    featuredVisibleText,
    'githubPagesProfile.featuredDescriptionHtml',
    formatLabels
  );

  return {
    manifest,
    dockerHubOverview,
    huggingFaceReadme,
    pkgVersion,
    pkgName,
    pkgHomepage,
    pkgEnginesNode,
  };
}

async function httpRequest(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  secrets: readonly string[]
): Promise<string> {
  const response = await fetchFn(url, init);
  const body = await response.text();
  if (!response.ok) {
    throw new HttpStatusError(
      response.status,
      url,
      redactSecrets(body.slice(0, 400), secrets)
    );
  }
  return body;
}

async function httpJson<T>(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  secrets: readonly string[]
): Promise<T> {
  const body = await httpRequest(fetchFn, url, init, secrets);
  return JSON.parse(body) as T;
}

function normalizeTopics(topics: readonly string[]): string[] {
  return [...new Set(topics.map((t) => t.toLowerCase().trim()))].sort();
}

function topicsEqual(a: readonly string[], b: readonly string[]): boolean {
  const left = normalizeTopics(a);
  const right = normalizeTopics(b);
  return (
    left.length === right.length &&
    left.every((item, idx) => item === right[idx])
  );
}

export async function syncGitHubRepository(
  config: GitHubSurfaceConfig,
  opts: SyncRunOptions,
  deps: SyncDependencies = {}
): Promise<SurfaceSyncResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const secrets = [opts.githubToken];
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'svg-to-video-external-sync',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (opts.githubToken) {
    headers.Authorization = `Bearer ${opts.githubToken}`;
  } else if (!opts.dryRun) {
    if (opts.strict) {
      throw new Error('REPO_SETTINGS_TOKEN is required in strict mode');
    }
    return {
      surface: 'github',
      status: 'skipped-missing-token',
      summary: 'REPO_SETTINGS_TOKEN not configured; skipped GitHub repo sync.',
      warnings: [],
    };
  }

  const baseUrl = `https://api.github.com/repos/${config.repository}`;
  const repoData = await httpJson<unknown>(
    fetchFn,
    baseUrl,
    { method: 'GET', headers },
    secrets
  );
  const topicsData = await httpJson<unknown>(
    fetchFn,
    `${baseUrl}/topics`,
    { method: 'GET', headers },
    secrets
  );

  if (
    !isRecord(repoData) ||
    !isRecord(topicsData) ||
    !Array.isArray(topicsData.names)
  ) {
    throw new Error('Unexpected GitHub API repository/topics response payload');
  }

  const currentDesc =
    typeof repoData.description === 'string' ? repoData.description : '';
  const currentHomepage =
    typeof repoData.homepage === 'string' ? repoData.homepage : '';
  const currentTopics = topicsData.names.filter(
    (item): item is string => typeof item === 'string'
  );

  const metaChanged =
    currentDesc !== config.description || currentHomepage !== config.homepage;
  const topicsChanged = !topicsEqual(currentTopics, config.topics);

  if (!metaChanged && !topicsChanged) {
    return {
      surface: 'github',
      status: 'in-sync',
      summary: `GitHub repo ${config.repository} is already in sync.`,
      warnings: [],
    };
  }

  const diffParts: string[] = [];
  if (currentDesc !== config.description) diffParts.push('description');
  if (currentHomepage !== config.homepage) diffParts.push('homepage');
  if (topicsChanged) diffParts.push('topics');

  if (opts.dryRun) {
    return {
      surface: 'github',
      status: 'would-update',
      summary: `Would update GitHub repo ${config.repository}: ${diffParts.join(', ')}.`,
      warnings: [],
    };
  }

  try {
    if (metaChanged) {
      await httpRequest(
        fetchFn,
        baseUrl,
        {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            description: config.description,
            homepage: config.homepage,
          }),
        },
        secrets
      );
    }
    if (topicsChanged) {
      await httpRequest(
        fetchFn,
        `${baseUrl}/topics`,
        {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ names: config.topics }),
        },
        secrets
      );
    }
  } catch (error) {
    if (
      error instanceof HttpStatusError &&
      (error.status === 401 || error.status === 403) &&
      !opts.strict
    ) {
      return {
        surface: 'github',
        status: 'skipped-permission',
        summary: `Skipped GitHub repo ${config.repository} update (HTTP ${error.status}; ensure REPO_SETTINGS_TOKEN has Administration: Read and write).`,
        warnings: [error.message],
      };
    }
    throw error;
  }

  return {
    surface: 'github',
    status: 'updated',
    summary: `Updated GitHub repo ${config.repository}: ${diffParts.join(', ')}.`,
    warnings: [],
  };
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n/g, '\n').trimEnd();
}

export async function syncDockerHub(
  config: DockerHubSurfaceConfig,
  overviewMarkdown: string,
  opts: SyncRunOptions,
  deps: SyncDependencies = {}
): Promise<SurfaceSyncResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const secrets = [opts.dockerUsername, opts.dockerPassword];

  if (!opts.dryRun && (!opts.dockerUsername || !opts.dockerPassword)) {
    if (opts.strict) {
      throw new Error(
        'DOCKER_USERNAME and DOCKER_PASSWORD are required in strict mode'
      );
    }
    return {
      surface: 'dockerhub',
      status: 'skipped-missing-token',
      summary:
        'DOCKER_USERNAME / DOCKER_PASSWORD not configured; skipped Docker Hub sync.',
      warnings: [],
    };
  }

  const repoUrl = `https://hub.docker.com/v2/repositories/${config.repository}/`;
  const liveData = await httpJson<unknown>(
    fetchFn,
    repoUrl,
    { method: 'GET', headers: { Accept: 'application/json' } },
    secrets
  );
  if (!isRecord(liveData)) {
    throw new Error('Unexpected Docker Hub repository metadata payload');
  }

  const liveDesc =
    typeof liveData.description === 'string' ? liveData.description : '';
  const liveFullDesc =
    typeof liveData.full_description === 'string'
      ? liveData.full_description
      : '';

  const descChanged = liveDesc !== config.shortDescription;
  const fullDescChanged =
    normalizeNewlines(liveFullDesc) !== normalizeNewlines(overviewMarkdown);

  if (!descChanged && !fullDescChanged) {
    return {
      surface: 'dockerhub',
      status: 'in-sync',
      summary: `Docker Hub ${config.repository} is already in sync.`,
      warnings: [],
    };
  }

  const diffParts: string[] = [];
  if (descChanged) diffParts.push('description');
  if (fullDescChanged) diffParts.push('full_description');

  if (opts.dryRun) {
    return {
      surface: 'dockerhub',
      status: 'would-update',
      summary: `Would update Docker Hub ${config.repository}: ${diffParts.join(', ')}.`,
      warnings: [],
    };
  }

  try {
    const loginPayload = await httpJson<unknown>(
      fetchFn,
      'https://hub.docker.com/v2/users/login/',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: opts.dockerUsername,
          password: opts.dockerPassword,
        }),
      },
      secrets
    );

    if (!isRecord(loginPayload) || typeof loginPayload.token !== 'string') {
      throw new Error('Docker Hub login response missing JWT token');
    }

    await httpRequest(
      fetchFn,
      repoUrl,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `JWT ${loginPayload.token}`,
        },
        body: JSON.stringify({
          description: config.shortDescription,
          full_description: overviewMarkdown,
        }),
      },
      [...secrets, loginPayload.token]
    );
  } catch (error) {
    if (
      error instanceof HttpStatusError &&
      (error.status === 401 || error.status === 403) &&
      !opts.strict
    ) {
      return {
        surface: 'dockerhub',
        status: 'skipped-permission',
        summary: `Skipped Docker Hub ${config.repository} metadata update (HTTP ${error.status}; ensure DOCKER_PASSWORD PAT has Read & Write scope).`,
        warnings: [error.message],
      };
    }
    throw error;
  }

  return {
    surface: 'dockerhub',
    status: 'updated',
    summary: `Updated Docker Hub ${config.repository}: ${diffParts.join(', ')}.`,
    warnings: [],
  };
}

function extractNodeMinVersion(enginesNode: string): string | null {
  const match = enginesNode.match(/(\d+\.\d+\.\d+)/);
  return match ? `v${match[1]}` : null;
}

export async function syncHuggingFaceSpace(
  config: HuggingFaceSurfaceConfig,
  readmeContent: string,
  pkgContext: { name: string; version: string; enginesNode: string },
  opts: SyncRunOptions,
  deps: SyncDependencies = {}
): Promise<SurfaceSyncResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const secrets = [opts.huggingFaceToken];

  if (!opts.dryRun && !opts.huggingFaceToken) {
    if (opts.strict) {
      throw new Error('HF_TOKEN is required in strict mode');
    }
    return {
      surface: 'huggingface',
      status: 'skipped-missing-token',
      summary: 'HF_TOKEN not configured; skipped HuggingFace Space sync.',
      warnings: [],
    };
  }

  const rawBase = `https://huggingface.co/spaces/${config.spaceId}/raw/main`;
  const liveReadme = await httpRequest(
    fetchFn,
    `${rawBase}/README.md`,
    { method: 'GET' },
    secrets
  );

  // Read-only drift check on Python wrapper constants vs package.json
  const warnings: string[] = [];
  const expectedNodeVer = extractNodeMinVersion(pkgContext.enginesNode);
  try {
    const [nodeSetupPy, appPy] = await Promise.all([
      httpRequest(
        fetchFn,
        `${rawBase}/node_setup.py`,
        { method: 'GET' },
        secrets
      ),
      httpRequest(fetchFn, `${rawBase}/app.py`, { method: 'GET' }, secrets),
    ]);
    const nodeMatch = nodeSetupPy.match(
      /DEFAULT_NODE_VERSION\s*=\s*["']([^"']+)["']/
    );
    if (expectedNodeVer && nodeMatch && nodeMatch[1] !== expectedNodeVer) {
      warnings.push(
        `HF Space node_setup.py DEFAULT_NODE_VERSION=${nodeMatch[1]} differs from package.json engines.node (${expectedNodeVer})`
      );
    }
    const pkgMatch = appPy.match(/NPM_PACKAGE\s*=\s*["']([^"']+)["']/);
    if (pkgMatch && pkgMatch[1] !== pkgContext.name) {
      warnings.push(
        `HF Space app.py NPM_PACKAGE=${pkgMatch[1]} differs from package.json name (${pkgContext.name})`
      );
    }
  } catch (error) {
    warnings.push(
      `Could not inspect HF Space Python wrapper files: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  if (opts.strict && warnings.length > 0) {
    throw new Error(warnings.join('; '));
  }

  const readmeChanged =
    normalizeNewlines(liveReadme) !== normalizeNewlines(readmeContent);

  if (!readmeChanged) {
    return {
      surface: 'huggingface',
      status: 'in-sync',
      summary: `HuggingFace Space ${config.spaceId} README.md is already in sync.`,
      warnings,
    };
  }

  if (opts.dryRun) {
    return {
      surface: 'huggingface',
      status: 'would-update',
      summary: `Would update HuggingFace Space ${config.spaceId} README.md.`,
      warnings,
    };
  }

  const commitUrl = `https://huggingface.co/api/spaces/${config.spaceId}/commit/main`;
  const ndjsonBody = [
    JSON.stringify({
      key: 'header',
      value: {
        summary: `docs: sync README.md from ${pkgContext.name} v${pkgContext.version}`,
        description:
          'Automated README synchronization from GehDoc/svg-to-video.',
      },
    }),
    JSON.stringify({
      key: 'file',
      value: {
        path: 'README.md',
        content: readmeContent,
        encoding: 'utf-8',
      },
    }),
  ].join('\n');

  try {
    await httpRequest(
      fetchFn,
      commitUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-ndjson',
          Authorization: `Bearer ${opts.huggingFaceToken}`,
        },
        body: ndjsonBody,
      },
      secrets
    );
  } catch (error) {
    if (
      error instanceof HttpStatusError &&
      (error.status === 401 || error.status === 403) &&
      !opts.strict
    ) {
      return {
        surface: 'huggingface',
        status: 'skipped-permission',
        summary: `Skipped HuggingFace Space ${config.spaceId} update (HTTP ${error.status}; ensure HF_TOKEN has Write access).`,
        warnings: [...warnings, error.message],
      };
    }
    throw error;
  }

  return {
    surface: 'huggingface',
    status: 'updated',
    summary: `Updated HuggingFace Space ${config.spaceId} README.md.`,
    warnings,
  };
}

function replaceMetaContentAttribute(
  html: string,
  attrKey: 'name' | 'property',
  attrValue: string,
  newContent: string
): string {
  const escapedAttr = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagRegex = new RegExp(
    `(<meta\\b[^>]*\\b${attrKey}="${escapedAttr}"[^>]*>)`,
    'g'
  );
  const matches = [...html.matchAll(tagRegex)];
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 <meta ${attrKey}="${attrValue}"> tag in portfolio index.html (found ${matches.length})`
    );
  }
  const tag = matches[0][1];
  const contentRegex = /(\bcontent=")([^"]*)(")/;
  if (!contentRegex.test(tag)) {
    throw new Error(
      `<meta ${attrKey}="${attrValue}"> is missing content="..." attribute`
    );
  }
  const updatedTag = tag.replace(
    contentRegex,
    (_match, prefix: string, _oldVal: string, suffix: string) =>
      `${prefix}${escapeHtmlAttr(newContent)}${suffix}`
  );
  return html.replace(tag, () => updatedTag);
}

function updatePortfolioSoftwareJsonLd(
  html: string,
  softwareDescription: string
): string {
  const jsonLdRegex =
    /(<script\s+type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g;
  const matches = [...html.matchAll(jsonLdRegex)];
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 <script type="application/ld+json"> block in portfolio index.html (found ${matches.length})`
    );
  }
  const [fullMatch, openTag, jsonBody, closeTag] = matches[0];
  const parsed = JSON.parse(jsonBody) as unknown;
  if (!isRecord(parsed) || !Array.isArray(parsed['@graph'])) {
    throw new Error('Portfolio JSON-LD must contain an @graph array');
  }

  let updatedNodes = 0;
  let changed = false;
  for (const node of parsed['@graph']) {
    if (isRecord(node) && node['@id'] === SOFTWARE_JSONLD_ID) {
      if (node.description !== softwareDescription) {
        node.description = softwareDescription;
        changed = true;
      }
      updatedNodes++;
    }
  }
  if (updatedNodes !== 1) {
    throw new Error(
      `Expected exactly 1 JSON-LD node with @id="${SOFTWARE_JSONLD_ID}" (found ${updatedNodes})`
    );
  }
  if (!changed) {
    return html;
  }

  const indentMatch = jsonBody.match(/^\r?\n([ \t]*)\{/);
  const baseIndent = indentMatch ? indentMatch[1] : '';
  const indentedJson = JSON.stringify(parsed, null, 2)
    .replace(/</g, '\\u003c')
    .split('\n')
    .map((line) => `${baseIndent}${line}`)
    .join('\n');
  const closingIndent = baseIndent.length >= 2 ? baseIndent.slice(2) : '';
  const serialized = `${openTag}\n${indentedJson}\n${closingIndent}${closeTag}`;
  return html.replace(fullMatch, () => serialized);
}

function updateFeaturedDescriptionHtml(
  html: string,
  featuredDescriptionHtml: string
): string {
  const sectionRegex =
    /(<section\s+class="project"\s+aria-labelledby="featured-heading"[^>]*>[\s\S]*?<p\s+class="description">)([\s\S]*?)(<\/p>)/g;
  const matches = [...html.matchAll(sectionRegex)];
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 Featured Project <p class="description"> in portfolio index.html (found ${matches.length})`
    );
  }
  const [fullMatch, prefix, oldBody, suffix] = matches[0];
  const normalizeWs = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (normalizeWs(oldBody) === normalizeWs(featuredDescriptionHtml)) {
    return html;
  }
  const replacement = `${prefix}\n            ${featuredDescriptionHtml}\n          ${suffix}`;
  return html.replace(fullMatch, () => replacement);
}

function updateSitemapLastmod(
  sitemapXml: string,
  projectUrl: string,
  todayIsoDate: string
): string {
  const escapedUrl = projectUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const urlBlockRegex = new RegExp(
    `(<url>\\s*<loc>${escapedUrl}</loc>[\\s\\S]*?<lastmod>)(\\d{4}-\\d{2}-\\d{2})(</lastmod>[\\s\\S]*?</url>)`,
    'g'
  );
  const matches = [...sitemapXml.matchAll(urlBlockRegex)];
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 <url> with <loc>${projectUrl}</loc> and <lastmod> in sitemap.xml (found ${matches.length})`
    );
  }
  const [fullMatch, prefix, _oldDate, suffix] = matches[0];
  return sitemapXml.replace(
    fullMatch,
    () => `${prefix}${todayIsoDate}${suffix}`
  );
}

export function validatePortfolioHtmlIntegrity(html: string): void {
  if (!/<title>\s*[^<]+\s*<\/title>/i.test(html)) {
    throw new Error('Portfolio index.html missing non-empty <title>');
  }
  if (
    !/<link\s[^>]*rel="canonical"[^>]*href="https:\/\/gehdoc\.github\.io\/"/i.test(
      html
    )
  ) {
    throw new Error('Portfolio index.html missing canonical link');
  }
  const match = html.match(
    /<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i
  );
  if (!match) {
    throw new Error('Portfolio index.html missing JSON-LD block');
  }
  const parsed = JSON.parse(match[1]) as unknown;
  if (!isRecord(parsed) || !Array.isArray(parsed['@graph'])) {
    throw new Error('Portfolio JSON-LD @graph invalid after patching');
  }
}

export function patchPortfolioFiles(
  indexHtml: string,
  sitemapXml: string,
  profile: GitHubPagesProfileConfig,
  todayIsoDate: string
): { indexHtml: string; sitemapXml: string; changed: boolean } {
  let nextHtml = indexHtml;
  nextHtml = replaceMetaContentAttribute(
    nextHtml,
    'name',
    'description',
    profile.metaDescription
  );
  nextHtml = replaceMetaContentAttribute(
    nextHtml,
    'name',
    'keywords',
    profile.keywords
  );
  nextHtml = replaceMetaContentAttribute(
    nextHtml,
    'property',
    'og:description',
    profile.ogDescription
  );
  nextHtml = replaceMetaContentAttribute(
    nextHtml,
    'name',
    'twitter:description',
    profile.twitterDescription
  );
  nextHtml = updatePortfolioSoftwareJsonLd(
    nextHtml,
    profile.softwareDescription
  );
  nextHtml = updateFeaturedDescriptionHtml(
    nextHtml,
    profile.featuredDescriptionHtml
  );

  validatePortfolioHtmlIntegrity(nextHtml);

  const htmlChanged =
    normalizeNewlines(nextHtml) !== normalizeNewlines(indexHtml);
  const nextSitemap = htmlChanged
    ? updateSitemapLastmod(sitemapXml, profile.projectUrl, todayIsoDate)
    : sitemapXml;
  const sitemapChanged =
    normalizeNewlines(nextSitemap) !== normalizeNewlines(sitemapXml);

  return {
    indexHtml: nextHtml,
    sitemapXml: nextSitemap,
    changed: htmlChanged || sitemapChanged,
  };
}

function defaultExecFileSync(
  file: string,
  args: readonly string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    encoding: 'utf-8';
    stdio?: ['ignore', 'pipe', 'pipe'];
  }
): string {
  return execFileSync(file, [...args], options);
}

const SENSITIVE_SYNC_ENV_VARS = [
  'REPO_SETTINGS_TOKEN',
  'DOCKER_USERNAME',
  'DOCKER_PASSWORD',
  'HF_TOKEN',
  'PORTFOLIO_SYNC_TOKEN',
  'SVG_TO_VIDEO_GIT_TOKEN',
] as const;

function buildSanitizedChildEnv(
  extraEnv: Record<string, string> = {}
): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = { ...process.env };
  for (const key of SENSITIVE_SYNC_ENV_VARS) {
    delete sanitized[key];
  }
  return { ...sanitized, ...extraEnv };
}

function defaultFormatPortfolioFiles(
  repoDir: string,
  files: readonly string[]
): void {
  const require = createRequire(import.meta.url);
  const prettierCli = require.resolve('prettier/bin/prettier.cjs');
  execFileSync(process.execPath, [prettierCli, '--write', ...files], {
    cwd: repoDir,
    env: buildSanitizedChildEnv(),
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function throwRedactedGitError(
  error: unknown,
  secrets: readonly string[]
): never {
  if (error instanceof Error) {
    error.message = redactSecrets(error.message, secrets);
    const errRecord = error as unknown as Record<string, unknown>;
    if (typeof errRecord.stderr === 'string') {
      errRecord.stderr = redactSecrets(errRecord.stderr, secrets);
    }
    if (typeof errRecord.stdout === 'string') {
      errRecord.stdout = redactSecrets(errRecord.stdout, secrets);
    }
    if (Array.isArray(errRecord.output)) {
      errRecord.output = errRecord.output.map((chunk) =>
        typeof chunk === 'string' ? redactSecrets(chunk, secrets) : chunk
      );
    }
    throw error;
  }
  throw new Error(redactSecrets(String(error), secrets), { cause: error });
}

function runGit(
  execFn: ExecFileSyncFn,
  args: readonly string[],
  opts: { cwd?: string; secretsToRedact: readonly string[] }
): string {
  try {
    return execFn('git', ['-c', 'credential.helper=', ...args], {
      cwd: opts.cwd,
      env: buildSanitizedChildEnv({
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
      }),
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error: unknown) {
    throwRedactedGitError(error, opts.secretsToRedact);
  }
}

export async function syncGitHubPagesProfile(
  profile: GitHubPagesProfileConfig,
  pkgVersion: string,
  opts: SyncRunOptions,
  deps: SyncDependencies = {}
): Promise<SurfaceSyncResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const execFn = deps.execFileSyncFn ?? defaultExecFileSync;
  const formatFilesFn = deps.formatFilesFn ?? defaultFormatPortfolioFiles;
  const nowIsoDateFn =
    deps.nowIsoDateFn ?? (() => new Date().toISOString().slice(0, 10));
  const secrets = [opts.portfolioToken];

  if (opts.dryRun) {
    const rawBase = `https://raw.githubusercontent.com/${profile.repository}/${profile.branch}`;
    const [liveHtml, liveSitemap] = await Promise.all([
      httpRequest(fetchFn, `${rawBase}/index.html`, { method: 'GET' }, secrets),
      httpRequest(
        fetchFn,
        `${rawBase}/sitemap.xml`,
        { method: 'GET' },
        secrets
      ),
    ]);
    const patched = patchPortfolioFiles(
      liveHtml,
      liveSitemap,
      profile,
      nowIsoDateFn()
    );
    return {
      surface: 'gh-profile',
      status: patched.changed ? 'would-update' : 'in-sync',
      summary: patched.changed
        ? `Would open/update PR on ${profile.repository} (${PORTFOLIO_SYNC_BRANCH} -> ${profile.branch}) with updated SVG to Video metadata.`
        : `Portfolio ${profile.repository} is already in sync.`,
      warnings: [],
    };
  }

  if (!opts.portfolioToken) {
    if (opts.strict) {
      throw new Error('PORTFOLIO_SYNC_TOKEN is required in strict mode');
    }
    return {
      surface: 'gh-profile',
      status: 'skipped-missing-token',
      summary:
        'PORTFOLIO_SYNC_TOKEN not configured; skipped gehdoc.github.io portfolio sync.',
      warnings: [],
    };
  }

  const tmpDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'gehdoc-portfolio-sync-')
  );
  try {
    const askpassPath = path.join(tmpDir, 'git-askpass.sh');
    fs.writeFileSync(
      askpassPath,
      '#!/bin/sh\ncase "$1" in\n  *Username*) printf "%s\\n" "x-access-token" ;;\n  *) printf "%s\\n" "$SVG_TO_VIDEO_GIT_TOKEN" ;;\nesac\n',
      { mode: 0o700 }
    );
    const repoDir = path.join(tmpDir, 'repo');

    const runAuthedGit = (args: readonly string[], cwd?: string): string => {
      try {
        return execFn('git', ['-c', 'credential.helper=', ...args], {
          cwd,
          env: buildSanitizedChildEnv({
            GIT_ASKPASS: askpassPath,
            GIT_TERMINAL_PROMPT: '0',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: '/dev/null',
            SVG_TO_VIDEO_GIT_TOKEN: opts.portfolioToken,
          }),
          encoding: 'utf-8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
      } catch (error: unknown) {
        throwRedactedGitError(error, secrets);
      }
    };

    const cloneUrl = `https://github.com/${profile.repository}.git`;
    runAuthedGit(['clone', '--no-tags', cloneUrl, repoDir]);
    runGit(execFn, ['config', 'user.name', 'github-actions[bot]'], {
      cwd: repoDir,
      secretsToRedact: secrets,
    });
    runGit(
      execFn,
      [
        'config',
        'user.email',
        '41898282+github-actions[bot]@users.noreply.github.com',
      ],
      { cwd: repoDir, secretsToRedact: secrets }
    );
    runGit(
      execFn,
      ['checkout', '-B', PORTFOLIO_SYNC_BRANCH, `origin/${profile.branch}`],
      { cwd: repoDir, secretsToRedact: secrets }
    );

    const indexPath = path.join(repoDir, 'index.html');
    const sitemapPath = path.join(repoDir, 'sitemap.xml');
    const currentHtml = fs.readFileSync(indexPath, 'utf-8');
    const currentSitemap = fs.readFileSync(sitemapPath, 'utf-8');

    const patched = patchPortfolioFiles(
      currentHtml,
      currentSitemap,
      profile,
      nowIsoDateFn()
    );
    if (!patched.changed) {
      return {
        surface: 'gh-profile',
        status: 'in-sync',
        summary: `Portfolio ${profile.repository} is already in sync.`,
        warnings: [],
      };
    }

    fs.writeFileSync(indexPath, patched.indexHtml, 'utf-8');
    fs.writeFileSync(sitemapPath, patched.sitemapXml, 'utf-8');
    formatFilesFn(repoDir, ['index.html']);

    const formattedHtml = fs.readFileSync(indexPath, 'utf-8');
    validatePortfolioHtmlIntegrity(formattedHtml);

    const statusOut = runGit(execFn, ['status', '--porcelain'], {
      cwd: repoDir,
      secretsToRedact: secrets,
    });
    const changedFiles = statusOut
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/^\S+\s+/, ''));
    if (changedFiles.length === 0) {
      return {
        surface: 'gh-profile',
        status: 'in-sync',
        summary: `Portfolio ${profile.repository} is already in sync after formatting.`,
        warnings: [],
      };
    }
    const unexpectedFiles = changedFiles.filter(
      (f) => f !== 'index.html' && f !== 'sitemap.xml'
    );
    if (unexpectedFiles.length > 0) {
      throw new Error(
        `Unexpected modified files in portfolio repo: ${unexpectedFiles.join(', ')}`
      );
    }

    // Skip push if remote sync branch already holds identical index.html & sitemap.xml
    let remoteBranchExists = false;
    try {
      runAuthedGit(
        ['rev-parse', '--verify', `origin/${PORTFOLIO_SYNC_BRANCH}`],
        repoDir
      );
      remoteBranchExists = true;
    } catch {
      remoteBranchExists = false;
    }

    let pushNeeded = true;
    if (remoteBranchExists) {
      try {
        runGit(
          execFn,
          [
            'diff',
            '--quiet',
            `origin/${PORTFOLIO_SYNC_BRANCH}`,
            '--',
            'index.html',
            'sitemap.xml',
          ],
          { cwd: repoDir, secretsToRedact: secrets }
        );
        pushNeeded = false;
      } catch {
        pushNeeded = true;
      }
    }

    if (pushNeeded) {
      runGit(execFn, ['add', 'index.html', 'sitemap.xml'], {
        cwd: repoDir,
        secretsToRedact: secrets,
      });
      runGit(
        execFn,
        [
          'commit',
          '-m',
          `chore(seo): sync SVG to Video metadata for v${pkgVersion}`,
        ],
        { cwd: repoDir, secretsToRedact: secrets }
      );
      runAuthedGit(
        ['push', '--force-with-lease', 'origin', PORTFOLIO_SYNC_BRANCH],
        repoDir
      );
    }

    const [repoOwner] = profile.repository.split('/');
    const apiHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${opts.portfolioToken}`,
      'Content-Type': 'application/json',
      'User-Agent': 'svg-to-video-external-sync',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const pullsApiBase = `https://api.github.com/repos/${profile.repository}/pulls`;
    const openPulls = await httpJson<unknown>(
      fetchFn,
      `${pullsApiBase}?head=${encodeURIComponent(`${repoOwner}:${PORTFOLIO_SYNC_BRANCH}`)}&base=${encodeURIComponent(profile.branch)}&state=open`,
      { method: 'GET', headers: apiHeaders },
      secrets
    );

    const prTitle = `chore(seo): sync SVG to Video metadata (v${pkgVersion})`;
    const prBody = [
      '## Summary',
      `- Synchronizes \`SVG to Video\` metadata, SEO descriptions, JSON-LD \`SoftwareApplication\`, and \`sitemap.xml\` \`<lastmod>\` from \`GehDoc/svg-to-video\` (\`v${pkgVersion}\`).`,
      '- Automated PR generated from `docs/data/external-surfaces.json`; preserves `googleccacb5bf30ac42a1.html` and runs repository CI checks before merge.',
    ].join('\n');

    if (
      Array.isArray(openPulls) &&
      openPulls.length > 0 &&
      isRecord(openPulls[0]) &&
      typeof openPulls[0].number === 'number'
    ) {
      const prNumber = openPulls[0].number;
      await httpRequest(
        fetchFn,
        `${pullsApiBase}/${prNumber}`,
        {
          method: 'PATCH',
          headers: apiHeaders,
          body: JSON.stringify({ title: prTitle, body: prBody }),
        },
        secrets
      );
      return {
        surface: 'gh-profile',
        status: 'pr-updated',
        summary: `Updated open PR #${prNumber} on ${profile.repository}.`,
        warnings: [],
      };
    }

    const createdPr = await httpJson<unknown>(
      fetchFn,
      pullsApiBase,
      {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({
          title: prTitle,
          head: PORTFOLIO_SYNC_BRANCH,
          base: profile.branch,
          body: prBody,
        }),
      },
      secrets
    );
    const prNumber =
      isRecord(createdPr) && typeof createdPr.number === 'number'
        ? createdPr.number
        : '?';
    return {
      surface: 'gh-profile',
      status: 'pr-opened',
      summary: `Opened PR #${prNumber} on ${profile.repository} (${PORTFOLIO_SYNC_BRANCH} -> ${profile.branch}).`,
      warnings: [],
    };
  } catch (error) {
    if (
      error instanceof HttpStatusError &&
      (error.status === 401 || error.status === 403) &&
      !opts.strict
    ) {
      return {
        surface: 'gh-profile',
        status: 'skipped-permission',
        summary: `Skipped ${profile.repository} PR sync (HTTP ${error.status}; ensure PORTFOLIO_SYNC_TOKEN has Contents + Pull requests Read and write).`,
        warnings: [error.message],
      };
    }
    throw error;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function runExternalSurfaceSync(
  repoRoot: string,
  surfaces: readonly ExternalSurfaceName[],
  opts: SyncRunOptions,
  deps: SyncDependencies = {}
): Promise<SurfaceSyncResult[]> {
  const validated = validateExternalSurfaces(repoRoot);
  const results: SurfaceSyncResult[] = [];

  for (const surface of surfaces) {
    switch (surface) {
      case 'github':
        results.push(
          await syncGitHubRepository(validated.manifest.github, opts, deps)
        );
        break;
      case 'dockerhub':
        results.push(
          await syncDockerHub(
            validated.manifest.dockerHub,
            validated.dockerHubOverview,
            opts,
            deps
          )
        );
        break;
      case 'huggingface':
        results.push(
          await syncHuggingFaceSpace(
            validated.manifest.huggingFace,
            validated.huggingFaceReadme,
            {
              name: validated.pkgName,
              version: validated.pkgVersion,
              enginesNode: validated.pkgEnginesNode,
            },
            opts,
            deps
          )
        );
        break;
      case 'gh-profile':
        results.push(
          await syncGitHubPagesProfile(
            validated.manifest.githubPagesProfile,
            validated.pkgVersion,
            opts,
            deps
          )
        );
        break;
    }
  }

  return results;
}
