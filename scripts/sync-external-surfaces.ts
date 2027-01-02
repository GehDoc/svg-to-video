import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type ExternalSurfaceName,
  type SyncRunOptions,
  runExternalSurfaceSync,
  validateExternalSurfaces,
} from './externalSurfaces.js';

const ALL_SURFACES: readonly ExternalSurfaceName[] = [
  'github',
  'dockerhub',
  'huggingface',
  'gh-profile',
];

function parseCliArgs(argv: readonly string[]): {
  validateOnly: boolean;
  surfaces: ExternalSurfaceName[];
  dryRun: boolean;
  strict: boolean;
} {
  let validateOnly = false;
  let dryRun = false;
  let strict = false;
  let surfaceArg = 'all';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--validate') {
      validateOnly = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--surface') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error('--surface requires a value');
      }
      surfaceArg = value;
      i++;
    } else if (arg.startsWith('--surface=')) {
      surfaceArg = arg.slice('--surface='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  const surfaces: ExternalSurfaceName[] =
    surfaceArg === 'all'
      ? [...ALL_SURFACES]
      : surfaceArg.split(',').map((part) => {
          const trimmed = part.trim() as ExternalSurfaceName;
          if (!ALL_SURFACES.includes(trimmed)) {
            throw new Error(
              `Invalid surface "${trimmed}". Expected one of: all, ${ALL_SURFACES.join(', ')}`
            );
          }
          return trimmed;
        });

  return { validateOnly, surfaces, dryRun, strict };
}

async function main(): Promise<void> {
  const { validateOnly, surfaces, dryRun, strict } = parseCliArgs(
    process.argv.slice(2)
  );
  const repoRoot = path.resolve(process.cwd());

  if (validateOnly) {
    const validated = validateExternalSurfaces(repoRoot);
    console.log(
      `[external-surfaces] Validated manifests for ${validated.pkgName} v${validated.pkgVersion} (github, dockerhub, huggingface, gh-profile).`
    );
    return;
  }

  const opts: SyncRunOptions = {
    dryRun,
    strict,
    githubToken: process.env.REPO_SETTINGS_TOKEN?.trim() ?? '',
    dockerUsername: process.env.DOCKER_USERNAME?.trim() ?? '',
    dockerPassword: process.env.DOCKER_PASSWORD?.trim() ?? '',
    huggingFaceToken: process.env.HF_TOKEN?.trim() ?? '',
    portfolioToken: process.env.PORTFOLIO_SYNC_TOKEN?.trim() ?? '',
  };

  const results = await runExternalSurfaceSync(repoRoot, surfaces, opts);
  for (const result of results) {
    if (
      result.status === 'skipped-missing-token' &&
      process.env.GITHUB_ACTIONS === 'true'
    ) {
      console.log(`::notice::[${result.surface}] ${result.summary}`);
    } else if (result.status === 'skipped-permission') {
      console.warn(
        process.env.GITHUB_ACTIONS === 'true'
          ? `::warning::[${result.surface}] ${result.summary}`
          : `[WARN][${result.surface}] ${result.summary}`
      );
    } else {
      console.log(`[${result.surface}] (${result.status}) ${result.summary}`);
    }

    for (const warning of result.warnings) {
      console.warn(
        process.env.GITHUB_ACTIONS === 'true'
          ? `::warning::[${result.surface}] ${warning}`
          : `[WARN][${result.surface}] ${warning}`
      );
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main().catch((err) => {
    console.error(
      `[external-surfaces] Error: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
}
