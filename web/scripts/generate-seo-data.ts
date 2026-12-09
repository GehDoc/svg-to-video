import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeoData, type SeoDocumentationData } from './seo-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, '../..');
const webDir = path.resolve(__dirname, '..');

export const DEFAULT_PATHS = {
  readmePath: path.resolve(rootDir, 'README.md'),
  faqPath: path.resolve(rootDir, 'docs/FAQ.md'),
  formatsPath: path.resolve(rootDir, 'docs/data/formats.json'),
  playgroundsPath: path.resolve(rootDir, 'docs/data/playgrounds.json'),
  outputPath: path.resolve(webDir, 'src/generated/seoDocumentation.json'),
};

export interface GenerateSeoDataOptions {
  readmePath?: string;
  faqPath?: string;
  formatsPath?: string;
  playgroundsPath?: string;
  outputPath?: string;
}

export function generateSeoDataFile(options: GenerateSeoDataOptions = {}): {
  written: boolean;
  outputPath: string;
  data: SeoDocumentationData;
} {
  const readmePath = options.readmePath ?? DEFAULT_PATHS.readmePath;
  const faqPath = options.faqPath ?? DEFAULT_PATHS.faqPath;
  const formatsPath = options.formatsPath ?? DEFAULT_PATHS.formatsPath;
  const playgroundsPath =
    options.playgroundsPath ?? DEFAULT_PATHS.playgroundsPath;
  const outputPath = options.outputPath ?? DEFAULT_PATHS.outputPath;

  const readme = fs.readFileSync(readmePath, 'utf8');
  const faqMarkdown = fs.readFileSync(faqPath, 'utf8');
  const formats: unknown = JSON.parse(fs.readFileSync(formatsPath, 'utf8'));
  const playgrounds: unknown = JSON.parse(
    fs.readFileSync(playgroundsPath, 'utf8')
  );

  const seoData = buildSeoData({
    readme,
    faqMarkdown,
    formats,
    playgrounds,
  });

  if (fs.existsSync(outputPath)) {
    try {
      const existing = JSON.parse(
        fs.readFileSync(outputPath, 'utf8')
      ) as Partial<SeoDocumentationData>;
      const { lastUpdated: _currentDate, ...currentData } = seoData;
      const { lastUpdated: _existingDate, ...existingData } = existing;
      if (JSON.stringify(currentData) === JSON.stringify(existingData)) {
        return { written: false, outputPath, data: seoData };
      }
    } catch {
      // If reading/parsing fails, proceed to rewrite below
    }
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(seoData, null, 2) + '\n', 'utf8');
  return { written: true, outputPath, data: seoData };
}

function main(): void {
  try {
    const result = generateSeoDataFile();
    if (result.written) {
      console.log(
        `[SEO Data Extractor] Successfully generated ${result.outputPath}`
      );
    } else {
      console.log(
        `[SEO Data Extractor] Content unchanged; skipping write for ${result.outputPath}`
      );
    }
  } catch (error) {
    console.error('[SEO Data Extractor] Error generating SEO data:', error);
    process.exit(1);
  }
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
  main();
}
