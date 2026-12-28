import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import ts from 'typescript';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const REQUIRED_FILES = [
  'LICENSE',
  'README.md',
  'THIRD_PARTY_NOTICES.md',
  'package.json',
  'dist/src/index.js',
  'dist/src/mcp.js',
  'dist/src/utils/domParser.js',
  'dist/src/utils/logger.js',
  'dist/src/utils/puppeteerDriver.js',
  'dist/src/utils/mcpConfig.js',
  'dist/src/utils/mcpProcessRunner.js',
  'dist/src/utils/mcpRenderHelpers.js',
  'dist/src/utils/processSignals.js',
  'dist/src/utils/renderSemaphore.js',
  'dist/src/utils/ffmpegResolver.js',
  'dist/src/formats/BaseCLIFormatGenerator.js',
  'dist/src/formats/generators/WebpFormatGenerator.js',
  'dist/src/inputs/index.js',
  'dist/src/inputs/registry.js',
  'dist/src/inputs/LottieCLIStrategy.js',
  'dist/src/inputs/requestInterception.js',
  'dist/src/inputs/SvgCLIStrategy.js',
  'dist/src/inputs/types.js',
  'dist/shared/canvasCompositing.js',
  'dist/shared/cssUtils.js',
  'dist/shared/dimensionUtils.js',
  'dist/shared/formatCapabilities.js',
  'dist/shared/svgSecurity.js',
  'dist/shared/webpMuxer.js',
  'dist/shared/inputFormats/index.js',
  'dist/shared/inputFormats/lottieContainer.js',
  'dist/shared/inputFormats/lottiePlayerUtils.js',
  'dist/shared/inputFormats/registry.js',
  'dist/shared/inputFormats/types.js',
  'dist/shared/inputFormats/providers/DotLottieInputProvider.js',
  'dist/shared/inputFormats/providers/LottieInputProvider.js',
  'dist/shared/inputFormats/providers/SvgInputProvider.js',
  'dist/shared/inputFormats/providers/TgsInputProvider.js',
  'skills/svg-to-video/SKILL.md',
];

const FORBIDDEN_PREFIXES = [
  'web/',
  'specs/',
  'tests/',
  '.github/',
  '.husky/',
  'src/',
  'shared/',
];

const FORBIDDEN_EXACT_FILES = [
  'tsconfig.json',
  'tsconfig.build.json',
  'Dockerfile',
  'docker-compose.yml',
  '.eslintrc.json',
  '.prettierrc.json',
];

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m.slice(5) : m)),
]);

interface PackageManifest {
  name?: string;
  imports?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

function collectJsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (
      entry.isFile() &&
      /\.(js|mjs|cjs)$/.test(entry.name) &&
      !entry.name.endsWith('.test.js')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractModuleSpecifiers(filePath: string): string[] {
  const sourceText = fs.readFileSync(filePath, 'utf-8');
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  );
  const specifiers: string[] = [];

  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node)) {
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        specifiers.push(node.arguments[0].text);
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        specifiers.push(node.arguments[0].text);
      } else if (
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'require' &&
        node.expression.name.text === 'resolve' &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        specifiers.push(node.arguments[0].text);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return specifiers;
}

function getPackageName(specifier: string): string {
  const parts = specifier.split('/');
  if (specifier.startsWith('@') && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

function isBuiltinSpecifier(specifier: string): boolean {
  if (specifier.startsWith('node:')) {
    return true;
  }
  return (
    NODE_BUILTINS.has(specifier) || NODE_BUILTINS.has(specifier.split('/')[0])
  );
}

function runNpm(args: string[], cwd?: string): string {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && fs.existsSync(npmExecPath)) {
    return execFileSync(process.execPath, [npmExecPath, ...args], {
      cwd,
      encoding: 'utf-8',
    });
  }
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return execFileSync(npmBin, args, {
    cwd,
    encoding: 'utf-8',
    shell: process.platform === 'win32',
  });
}

describe('npm pack & compiled dist smoke verification', () => {
  it('published npm package contains all required runtime files and zero extra files', () => {
    const rawOutput = runNpm([
      'pack',
      '--dry-run',
      '--json',
      '--ignore-scripts',
    ]);

    const jsonStart = rawOutput.search(/[{[]/);
    assert.ok(
      jsonStart !== -1,
      `Could not find JSON start in npm pack output:\n${rawOutput}`
    );
    const parsed: unknown = JSON.parse(rawOutput.slice(jsonStart));

    const fileList: Array<{ path?: unknown }> = [];
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (entry && typeof entry === 'object') {
          if ('files' in entry && Array.isArray(entry.files)) {
            fileList.push(...entry.files);
          } else if ('path' in entry) {
            fileList.push(entry);
          }
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const value of Object.values(parsed)) {
        if (
          value &&
          typeof value === 'object' &&
          'files' in value &&
          Array.isArray(value.files)
        ) {
          fileList.push(...(value.files as Array<{ path?: unknown }>));
        }
      }
    }

    const shippedPaths = fileList
      .map((f) => f.path)
      .filter((p): p is string => typeof p === 'string')
      .sort();

    // 1. Assert all required files are present
    for (const requiredFile of REQUIRED_FILES) {
      assert.ok(
        shippedPaths.includes(requiredFile),
        `Required runtime file missing from npm package: ${requiredFile}`
      );
    }

    // 2. Assert no forbidden directories or files are present
    for (const shippedPath of shippedPaths) {
      for (const forbiddenPrefix of FORBIDDEN_PREFIXES) {
        assert.strictEqual(
          shippedPath.startsWith(forbiddenPrefix),
          false,
          `Forbidden directory file found in npm package: ${shippedPath}`
        );
      }

      assert.strictEqual(
        FORBIDDEN_EXACT_FILES.includes(shippedPath),
        false,
        `Forbidden file found in npm package: ${shippedPath}`
      );
    }

    // 3. Assert exact match against expected file count
    assert.strictEqual(
      shippedPaths.length,
      59,
      `Expected exactly 59 files in npm package, found ${shippedPaths.length}: ${JSON.stringify(shippedPaths)}`
    );
  });

  it('declares all external runtime imports in dependencies or optionalDependencies', () => {
    const pkg = JSON.parse(
      fs.readFileSync('package.json', 'utf-8')
    ) as PackageManifest;

    assert.ok(
      pkg.dependencies?.['@modelcontextprotocol/sdk'],
      '@modelcontextprotocol/sdk must be declared in package.json dependencies'
    );
    assert.strictEqual(
      pkg.devDependencies?.['@modelcontextprotocol/sdk'],
      undefined,
      '@modelcontextprotocol/sdk must not be declared in package.json devDependencies'
    );

    const runtimeDeps = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.optionalDependencies ?? {}),
    ]);
    const devDeps = new Set(Object.keys(pkg.devDependencies ?? {}));

    const compiledFiles = [
      ...collectJsFiles(path.resolve('dist/src')),
      ...collectJsFiles(path.resolve('dist/shared')),
    ];
    assert.ok(compiledFiles.length > 0, 'Expected compiled JS files in dist/');

    for (const filePath of compiledFiles) {
      const specifiers = extractModuleSpecifiers(filePath);
      for (const specifier of specifiers) {
        if (
          specifier.startsWith('./') ||
          specifier.startsWith('../') ||
          specifier.startsWith('/') ||
          isBuiltinSpecifier(specifier)
        ) {
          continue;
        }

        if (specifier.startsWith('#shared/')) {
          const targetRel = specifier.slice('#shared/'.length);
          const resolvedTarget = path.resolve('dist/shared', targetRel);
          assert.ok(
            pkg.imports?.['#shared/*'] === './dist/shared/*' &&
              fs.existsSync(resolvedTarget),
            `Unresolved internal subpath import ${specifier} in ${filePath}`
          );
          continue;
        }

        const pkgName = getPackageName(specifier);
        assert.ok(
          runtimeDeps.has(pkgName),
          `Runtime import "${specifier}" (package "${pkgName}") in ${path.relative(process.cwd(), filePath)} is missing from dependencies/optionalDependencies${devDeps.has(pkgName) ? ' (currently only in devDependencies)' : ''}`
        );
      }
    }
  });

  it('compiled CLI artifact (dist/src/index.js) executes cleanly without ESM module errors', () => {
    const result = spawnSync(
      process.execPath,
      ['dist/src/index.js', '--version'],
      {
        encoding: 'utf-8',
      }
    );

    assert.strictEqual(
      result.status,
      0,
      `CLI execution failed with stderr: ${result.stderr}`
    );
    assert.match(result.stdout, /\d+\.\d+\.\d+/);
  });

  it('compiled MCP server artifact (dist/src/mcp.js) starts cleanly without ESM module errors', () => {
    const proc = spawnSync(process.execPath, ['dist/src/mcp.js'], {
      encoding: 'utf-8',
      input: '',
      timeout: 2000,
    });

    // Node process for MCP server listens on stdio and exits 0 when stdin closes
    assert.ok(
      proc.status === 0 ||
        (proc.error as { code?: string } | undefined)?.code === 'ETIMEDOUT',
      `MCP server failed to start: ${proc.stderr}`
    );
    assert.strictEqual(
      proc.stderr.includes('ERR_MODULE_NOT_FOUND'),
      false,
      `ERR_MODULE_NOT_FOUND thrown by dist/src/mcp.js: ${proc.stderr}`
    );
  });

  it('isolated --omit=dev tarball install starts CLI and MCP server cleanly with tool discovery', async () => {
    const tmpRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'svg-to-video-pack-')
    );
    try {
      const packDir = path.join(tmpRoot, 'pack');
      const installDir = path.join(tmpRoot, 'install');
      fs.mkdirSync(packDir, { recursive: true });
      fs.mkdirSync(installDir, { recursive: true });

      runNpm(['pack', '--ignore-scripts', '--pack-destination', packDir]);
      const tgzName = fs
        .readdirSync(packDir)
        .find((entry) => entry.endsWith('.tgz'));
      assert.ok(tgzName, `Expected a .tgz file in ${packDir}`);
      const tgzPath = path.join(packDir, tgzName);

      fs.writeFileSync(
        path.join(installDir, 'package.json'),
        JSON.stringify({ name: 'pack-smoke-test', private: true }, null, 2)
      );

      try {
        runNpm(
          [
            'install',
            '--omit=dev',
            '--ignore-scripts',
            '--no-audit',
            '--no-fund',
            '--prefer-offline',
            tgzPath,
          ],
          installDir
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Isolated --omit=dev tarball install failed (note: offline environments without a populated npm cache cannot resolve transitive dependencies): ${message}`,
          { cause: err }
        );
      }

      const binSuffix = process.platform === 'win32' ? '.cmd' : '';
      const cliBin = path.join(
        installDir,
        'node_modules',
        '.bin',
        `svg-to-video${binSuffix}`
      );
      const mcpBin = path.join(
        installDir,
        'node_modules',
        '.bin',
        `svg-to-video-mcp${binSuffix}`
      );
      assert.ok(fs.existsSync(cliBin), `Missing installed CLI bin: ${cliBin}`);
      assert.ok(fs.existsSync(mcpBin), `Missing installed MCP bin: ${mcpBin}`);

      const installedPkgDir = path.join(
        installDir,
        'node_modules',
        '@gehdoc',
        'svg-to-video'
      );
      const installedNoticePath = path.join(
        installedPkgDir,
        'THIRD_PARTY_NOTICES.md'
      );
      assert.ok(
        fs.existsSync(installedNoticePath),
        `Missing THIRD_PARTY_NOTICES.md in installed package: ${installedNoticePath}`
      );

      const cliScript = path.join(installedPkgDir, 'dist/src/index.js');
      const cliResult = spawnSync(process.execPath, [cliScript, '--version'], {
        cwd: installDir,
        encoding: 'utf-8',
      });
      assert.strictEqual(
        cliResult.status,
        0,
        `Installed CLI failed in isolated --omit=dev install: ${cliResult.stderr}`
      );
      assert.match(cliResult.stdout, /\d+\.\d+\.\d+/);

      const mcpScript = path.join(installedPkgDir, 'dist/src/mcp.js');
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [mcpScript],
        cwd: installDir,
        env: {
          ...process.env,
          DO_NOT_TRACK: '1',
        },
      });
      const client = new Client(
        { name: 'pack-smoke-client', version: '1.0.0' },
        { capabilities: {} }
      );

      try {
        await client.connect(transport);
        const toolsResponse = await client.listTools();
        const toolNames = toolsResponse.tools.map((tool) => tool.name);
        assert.ok(
          toolNames.includes('render_svg_to_video'),
          `Expected render_svg_to_video tool, got: ${JSON.stringify(toolNames)}`
        );
        assert.ok(
          toolNames.includes('inspect_svg_animation'),
          `Expected inspect_svg_animation tool, got: ${JSON.stringify(toolNames)}`
        );
      } finally {
        await client.close();
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
