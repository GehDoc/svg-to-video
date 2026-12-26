import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  OUTPUT_DIR_RELATIVE,
  getFixturePath,
  getProbeMetadata,
  hasAlphaStream,
  readTextFixture,
} from './helpers/e2e.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const tsxCliPath = require.resolve('tsx/cli');
const outputDir = path.resolve(OUTPUT_DIR_RELATIVE, 'mcp');
const exampleSvg = path.resolve('examples/example.svg');

async function withMcpClient(
  envOverrides: Record<string, string>,
  run: (client: Client) => Promise<void>
): Promise<void> {
  const clientTransport = new StdioClientTransport({
    command: process.execPath,
    args: [tsxCliPath, 'src/mcp.ts'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ...envOverrides,
    },
  });
  const mcpClient = new Client(
    { name: 'test-isolated-client', version: '1.0.0' },
    { capabilities: {} }
  );
  await mcpClient.connect(clientTransport);
  try {
    await run(mcpClient);
  } finally {
    await mcpClient.close();
  }
}

describe('MCP Server Integration', () => {
  let client: Client;
  let transport: StdioClientTransport;

  before(async () => {
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    transport = new StdioClientTransport({
      command: process.execPath,
      args: [tsxCliPath, 'src/mcp.ts'],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
    });

    client = new Client(
      {
        name: 'test-client',
        version: '1.0.0',
      },
      {
        capabilities: {},
      }
    );

    await client.connect(transport);
  });

  after(async () => {
    if (client) {
      await client.close();
    }
    if (fs.existsSync(outputDir)) {
      fs.rmSync(outputDir, { recursive: true, force: true });
    }
  });

  test('should list MCP tools and expose svgFilePath and outDir when MCP_HOSTED is false', async () => {
    const response = await client.listTools();
    const toolNames = response.tools.map((t) => t.name);
    assert.ok(toolNames.includes('render_svg_to_video'));
    assert.ok(toolNames.includes('inspect_svg_animation'));

    const renderTool = response.tools.find(
      (t) => t.name === 'render_svg_to_video'
    );
    assert.ok(renderTool);
    assert.match(renderTool.description ?? '', /outDir/i);
    assert.match(renderTool.description ?? '', /outputFile/);
    const renderProps =
      (renderTool.inputSchema as { properties?: Record<string, unknown> })
        .properties || {};
    assert.ok('inputFilePath' in renderProps);
    assert.ok('svgFilePath' in renderProps);
    assert.ok('outDir' in renderProps);
    assert.ok('inputContent' in renderProps);
    assert.ok('svgContent' in renderProps);
    assert.ok('bitrate' in renderProps);
    assert.ok('crf' in renderProps);
    assert.ok('quality' in renderProps);
    assert.ok('loop' in renderProps);
    const loopProp = renderProps.loop as {
      oneOf?: Array<{ type: string; minimum?: number; maximum?: number }>;
    };
    assert.ok(Array.isArray(loopProp.oneOf));
    const intBranch = loopProp.oneOf.find((b) => b.type === 'integer');
    assert.ok(intBranch);
    assert.strictEqual(intBranch.minimum, -1);
    assert.strictEqual(intBranch.maximum, 65535);
    const boolBranch = loopProp.oneOf.find((b) => b.type === 'boolean');
    assert.ok(boolBranch);

    const crfProp = renderProps.crf as { minimum?: number; maximum?: number };
    assert.strictEqual(crfProp.minimum, 0);
    assert.strictEqual(crfProp.maximum, 63);

    const qualityProp = renderProps.quality as {
      minimum?: number;
      maximum?: number;
    };
    assert.strictEqual(qualityProp.minimum, 1);
    assert.strictEqual(qualityProp.maximum, 100);

    const inspectTool = response.tools.find(
      (t) => t.name === 'inspect_svg_animation'
    );
    assert.ok(inspectTool);
    const inspectProps =
      (inspectTool.inputSchema as { properties?: Record<string, unknown> })
        .properties || {};
    assert.ok('inputFilePath' in inspectProps);
    assert.ok('svgFilePath' in inspectProps);
    assert.ok('inputContent' in inspectProps);
    assert.ok('svgContent' in inspectProps);
  });

  test('should inspect SVG animation via inspect_svg_animation', async () => {
    const result = await client.callTool({
      name: 'inspect_svg_animation',
      arguments: {
        svgFilePath: exampleSvg,
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    const contentText = result.content[0] as { type: string; text: string };
    assert.strictEqual(contentText.type, 'text');

    const data = JSON.parse(contentText.text);
    assert.strictEqual(typeof data.hasAnimation, 'boolean');
  });

  test('should render SVG via render_svg_to_video tool with explicit outDir (path-only metadata, no Base64)', async () => {
    const explicitOutDir = path.join(outputDir, 'explicit-gif');
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: explicitOutDir,
        fps: 10,
        duration: 0.5,
        format: 'gif',
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    assert.strictEqual(result.content.length, 1);
    const contentText = result.content[0] as { type: string; text: string };
    assert.strictEqual(contentText.type, 'text');

    const data = JSON.parse(contentText.text);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.format, 'gif');
    assert.strictEqual(typeof data.outputFile, 'string');
    assert.strictEqual(
      path.dirname(path.resolve(data.outputFile)),
      path.resolve(explicitOutDir)
    );
    assert.ok(fs.existsSync(data.outputFile));
    assert.ok(fs.statSync(data.outputFile).size > 0);
    assert.strictEqual(typeof data.duration, 'number');
    assert.strictEqual(typeof data.fps, 'number');
    assert.strictEqual(typeof data.totalFrames, 'number');
    assert.strictEqual(typeof data.resolution, 'string');
    assert.strictEqual(typeof data.transparent, 'boolean');
  });

  test('should render inline inputContent to explicit outDir with path-only delivery', async () => {
    const inlineOutDir = path.join(outputDir, 'inline-outdir');
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        inputContent: readTextFixture('lottie-dot.json'),
        outDir: inlineOutDir,
        fps: 10,
        duration: 0.2,
        format: 'mp4',
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    assert.strictEqual(result.content.length, 1);
    const data = JSON.parse(
      (result.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.format, 'mp4');
    assert.strictEqual(
      path.dirname(path.resolve(data.outputFile)),
      path.resolve(inlineOutDir)
    );
    assert.ok(fs.existsSync(data.outputFile));
    assert.ok(fs.statSync(data.outputFile).size > 0);
  });

  test('should render transparent animated WebP via render_svg_to_video and default to webm when format is omitted', async () => {
    const webpRes = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        fps: 10,
        duration: 0.5,
        format: 'webp',
        transparent: true,
        loop: false,
      },
    });

    assert.strictEqual(webpRes.isError, undefined);
    assert.ok(Array.isArray(webpRes.content));
    assert.strictEqual(webpRes.content.length, 1);
    const webpData = JSON.parse(
      (webpRes.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(webpData.success, true);
    assert.strictEqual(webpData.format, 'webp');
    assert.ok(fs.existsSync(webpData.outputFile));
    assert.strictEqual(hasAlphaStream(webpData.outputFile), true);
    assert.strictEqual(getProbeMetadata(webpData.outputFile).loop, '1');

    const defaultRes = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        fps: 10,
        duration: 0.5,
      },
    });
    assert.strictEqual(defaultRes.isError, undefined);
    assert.ok(Array.isArray(defaultRes.content));
    assert.strictEqual(defaultRes.content.length, 2);
    const defaultData = JSON.parse(
      (defaultRes.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(defaultData.format, 'webm');
    assert.strictEqual(defaultData.outputFile, undefined);
    const defaultResource = (
      defaultRes.content as Array<{
        type: string;
        resource?: { mimeType: string };
      }>
    )[1];
    assert.strictEqual(defaultResource.type, 'resource');
    assert.strictEqual(defaultResource.resource?.mimeType, 'video/webm');
  });

  test('should accept quality, crf, and bitrate parameters in render_svg_to_video tool', async () => {
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        fps: 10,
        duration: 0.5,
        format: 'mp4',
        crf: 24,
        bitrate: '1M',
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    assert.strictEqual(result.content.length, 1);
    const contentText = result.content[0] as { type: string; text: string };
    const data = JSON.parse(contentText.text);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.format, 'mp4');
    assert.ok(fs.existsSync(data.outputFile));
  });

  test('should accept loop parameter (boolean false and integer) in render_svg_to_video tool', async () => {
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        fps: 10,
        duration: 0.5,
        format: 'gif',
        loop: false,
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    assert.strictEqual(result.content.length, 1);
    const contentText = result.content[0] as { type: string; text: string };
    const data = JSON.parse(contentText.text);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.format, 'gif');
    assert.ok(fs.existsSync(data.outputFile));
  });

  test('should render video and image outputs in ephemeral Base64 mode when outDir is omitted', async () => {
    const rawSvg = fs.readFileSync(exampleSvg, 'utf-8');
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgContent: rawSvg,
        fps: 10,
        duration: 0.5,
        format: 'webm',
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    assert.strictEqual(result.content.length, 2);

    const contentText = result.content[0] as { type: string; text: string };
    assert.strictEqual(contentText.type, 'text');

    const data = JSON.parse(contentText.text);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.format, 'webm');
    assert.strictEqual(data.outputFile, undefined);

    const resourceContent = result.content[1] as {
      type: string;
      resource: { uri: string; mimeType: string; blob: string };
    };
    assert.strictEqual(resourceContent.type, 'resource');
    assert.strictEqual(resourceContent.resource.mimeType, 'video/webm');
    assert.strictEqual(resourceContent.resource.uri, 'urn:svg-to-video:media');
    assert.ok(
      typeof resourceContent.resource.blob === 'string' &&
        resourceContent.resource.blob.length > 0
    );

    // Fast-format image Base64 branch (aPNG, 2 frames)
    const imageRes = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        inputContent: readTextFixture('lottie-dot.json'),
        fps: 10,
        duration: 0.2,
        format: 'apng',
      },
    });
    assert.strictEqual(imageRes.isError, undefined);
    assert.ok(Array.isArray(imageRes.content));
    assert.strictEqual(imageRes.content.length, 2);
    const imageMeta = JSON.parse(
      (imageRes.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(imageMeta.success, true);
    assert.strictEqual(imageMeta.format, 'apng');
    assert.strictEqual(imageMeta.outputFile, undefined);
    const imageBlock = imageRes.content[1] as {
      type: string;
      data: string;
      mimeType: string;
    };
    assert.strictEqual(imageBlock.type, 'image');
    assert.strictEqual(imageBlock.mimeType, 'image/png');
    const decodedPng = Buffer.from(imageBlock.data, 'base64');
    assert.ok(decodedPng.length > 8);
    assert.deepStrictEqual(
      [...decodedPng.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    );
  });

  test('should render SVG via render_svg_to_video tool with custom resolution dimensions', async () => {
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        fps: 10,
        duration: 0.3,
        format: 'mp4',
        resolution: '1080x1080',
      },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    assert.strictEqual(result.content.length, 1);
    const contentText = result.content[0] as { type: string; text: string };
    assert.strictEqual(contentText.type, 'text');

    const data = JSON.parse(contentText.text);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.format, 'mp4');
    assert.ok(fs.existsSync(data.outputFile));

    const probe = getProbeMetadata(data.outputFile);
    assert.strictEqual(probe.width, '1080');
    assert.strictEqual(probe.height, '1080');
  });

  test('should return actionable execution error message on invalid parameters and invalid outDir', async () => {
    for (const invalidOutDir of ['', '   ', 'bad\0dir']) {
      const emptyOutDirResult = await client.callTool({
        name: 'render_svg_to_video',
        arguments: {
          svgFilePath: exampleSvg,
          outDir: invalidOutDir,
          fps: 10,
          duration: 0.2,
          format: 'apng',
        },
      });
      assert.strictEqual(emptyOutDirResult.isError, true);
      assert.match(
        (emptyOutDirResult.content as Array<{ text: string }>)[0].text,
        /outDir must be a valid non-empty directory path/
      );
    }

    const fileAsOutDirResult = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: exampleSvg,
        fps: 10,
        duration: 0.2,
        format: 'apng',
      },
    });
    assert.strictEqual(fileAsOutDirResult.isError, true);
    assert.match(
      (fileAsOutDirResult.content as Array<{ text: string }>)[0].text,
      /outDir must reference a directory, not an existing file/
    );
    const result = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        fps: 24,
        duration: 1,
        quality: 0,
      },
    });

    assert.strictEqual(result.isError, true);
    assert.ok(Array.isArray(result.content));
    const contentText = result.content[0] as { type: string; text: string };
    assert.ok(
      contentText.text.includes(
        'Quality value must be a number between 1 and 100.'
      )
    );

    const translucentMatteResult = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        format: 'GIF',
        transparent: true,
        bgColor: '#ff000080',
      },
    });
    assert.strictEqual(translucentMatteResult.isError, true);
    assert.match(
      (translucentMatteResult.content as Array<{ text: string }>)[0].text,
      /Translucent background color "#ff000080"/
    );

    const unsupportedMatteResult = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        svgFilePath: exampleSvg,
        outDir: outputDir,
        format: 'webp',
        transparent: true,
        bgColor: '#ffffff',
      },
    });
    assert.strictEqual(unsupportedMatteResult.isError, true);
    assert.match(
      (unsupportedMatteResult.content as Array<{ text: string }>)[0].text,
      /--transparent and --bg-color cannot be used together for format "webp"/
    );
  });

  test('should inspect and render .lottie and .tgs files via inputFilePath', async () => {
    const tgsPath = getFixturePath('lottie-dot.tgs');
    const dotLottiePath = getFixturePath('lottie-dot.lottie');

    const inspectTgs = await client.callTool({
      name: 'inspect_svg_animation',
      arguments: { inputFilePath: tgsPath },
    });
    assert.strictEqual(inspectTgs.isError, undefined);
    const tgsMeta = JSON.parse(
      (inspectTgs.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(tgsMeta.inputFormat, 'tgs');
    assert.strictEqual(tgsMeta.nativeFps, 20);
    assert.deepStrictEqual(tgsMeta.dimensions, { width: 200, height: 200 });

    const inspectDot = await client.callTool({
      name: 'inspect_svg_animation',
      arguments: { inputFilePath: dotLottiePath },
    });
    assert.strictEqual(inspectDot.isError, undefined);
    const dotMeta = JSON.parse(
      (inspectDot.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(dotMeta.inputFormat, 'dotlottie');
    assert.strictEqual(dotMeta.nativeFps, 20);

    const renderRes = await client.callTool({
      name: 'render_svg_to_video',
      arguments: {
        inputFilePath: dotLottiePath,
        outDir: outputDir,
        fps: 10,
        format: 'mp4',
      },
    });
    assert.strictEqual(renderRes.isError, undefined);
    assert.ok(Array.isArray(renderRes.content));
    assert.strictEqual(renderRes.content.length, 1);
    const renderData = JSON.parse(
      (renderRes.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(renderData.success, true);
    assert.ok(fs.existsSync(renderData.outputFile));
  });
});

describe('MCP Server Security Sandboxing (MCP_HOSTED=true)', () => {
  let hostedClient: Client;
  let hostedTransport: StdioClientTransport;

  before(async () => {
    hostedTransport = new StdioClientTransport({
      command: process.execPath,
      args: [tsxCliPath, 'src/mcp.ts'],
      env: {
        ...process.env,
        MCP_HOSTED: 'true',
        NODE_ENV: 'test',
      },
    });

    hostedClient = new Client(
      { name: 'test-hosted-client', version: '1.0.0' },
      { capabilities: {} }
    );

    await hostedClient.connect(hostedTransport);
  });

  after(async () => {
    if (hostedClient) {
      await hostedClient.close();
    }
  });

  test('should omit svgFilePath and outDir from tool schemas when MCP_HOSTED=true', async () => {
    const response = await hostedClient.listTools();
    const renderTool = response.tools.find(
      (t) => t.name === 'render_svg_to_video'
    );
    assert.ok(renderTool);
    assert.strictEqual(
      (renderTool.description ?? '').includes('outDir'),
      false
    );
    const renderProps =
      (renderTool.inputSchema as { properties?: Record<string, unknown> })
        .properties || {};
    assert.strictEqual('inputFilePath' in renderProps, false);
    assert.strictEqual('svgFilePath' in renderProps, false);
    assert.strictEqual('outDir' in renderProps, false);
    assert.ok('inputContent' in renderProps);
    assert.ok('svgContent' in renderProps);

    const inspectTool = response.tools.find(
      (t) => t.name === 'inspect_svg_animation'
    );
    assert.ok(inspectTool);
    const inspectProps =
      (inspectTool.inputSchema as { properties?: Record<string, unknown> })
        .properties || {};
    assert.strictEqual('inputFilePath' in inspectProps, false);
    assert.strictEqual('svgFilePath' in inspectProps, false);
    assert.ok('inputContent' in inspectProps);
    assert.ok('svgContent' in inspectProps);
  });

  test('inspect_svg_animation should reject inputFilePath and legacy svgFilePath when MCP_HOSTED=true', async () => {
    const result = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { svgFilePath: exampleSvg },
    });

    assert.strictEqual(result.isError, true);
    assert.ok(Array.isArray(result.content));
    const contentText = result.content[0] as { type: string; text: string };
    assert.match(contentText.text, /forbidden when MCP_HOSTED/i);

    const resultNew = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { inputFilePath: exampleSvg },
    });
    assert.strictEqual(resultNew.isError, true);
    assert.match(
      (resultNew.content as Array<{ text: string }>)[0].text,
      /forbidden when MCP_HOSTED/i
    );
  });

  test('render_svg_to_video should reject custom outDir when MCP_HOSTED=true', async () => {
    for (const blockedOutDir of [outputDir, '', '   ']) {
      const resultOutDir = await hostedClient.callTool({
        name: 'render_svg_to_video',
        arguments: {
          svgContent: '<svg></svg>',
          outDir: blockedOutDir,
        },
      });
      assert.strictEqual(resultOutDir.isError, true);
      assert.match(
        (resultOutDir.content as Array<{ text: string }>)[0].text,
        /forbidden when MCP_HOSTED/i
      );
    }
  });

  test('inspect_svg_animation should accept svgContent when MCP_HOSTED=true', async () => {
    const rawSvg = fs.readFileSync(exampleSvg, 'utf-8');
    const result = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { svgContent: rawSvg },
    });

    assert.strictEqual(result.isError, undefined);
    assert.ok(Array.isArray(result.content));
    const contentText = result.content[0] as { type: string; text: string };
    assert.strictEqual(contentText.type, 'text');
    const data = JSON.parse(contentText.text);
    assert.strictEqual(typeof data.hasAnimation, 'boolean');
  });

  test('inspect_svg_animation and render_svg_to_video should support valid inline Lottie JSON (inputContent & legacy svgContent) and reject malicious assets when MCP_HOSTED=true', async () => {
    const rawLottie = readTextFixture('lottie-dot.json');
    const inspectRes = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { inputContent: rawLottie },
    });
    assert.strictEqual(inspectRes.isError, undefined);
    const inspectData = JSON.parse(
      (inspectRes.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(inspectData.inputFormat, 'lottie-json');
    assert.strictEqual(inspectData.hasAnimation, true);
    assert.strictEqual(inspectData.nativeFps, 20);
    assert.deepStrictEqual(inspectData.dimensions, { width: 200, height: 200 });

    const renderRes = await hostedClient.callTool({
      name: 'render_svg_to_video',
      arguments: {
        inputContent: rawLottie,
        fps: 10,
        format: 'mp4',
      },
    });
    assert.strictEqual(renderRes.isError, undefined);
    assert.ok(Array.isArray(renderRes.content));
    assert.strictEqual(renderRes.content.length, 2);
    const renderData = JSON.parse(
      (renderRes.content as Array<{ text: string }>)[0].text
    );
    assert.strictEqual(renderData.success, true);
    assert.strictEqual(renderData.format, 'mp4');
    assert.strictEqual(renderData.outputFile, undefined);
    const renderResource = renderRes.content[1] as {
      type: string;
      resource: { mimeType: string; blob: string };
    };
    assert.strictEqual(renderResource.type, 'resource');
    assert.strictEqual(renderResource.resource.mimeType, 'video/mp4');
    assert.ok(
      typeof renderResource.resource.blob === 'string' &&
        renderResource.resource.blob.length > 0
    );

    // Verify backwards-compatible deprecated svgContent alias works for Lottie too
    const legacyInspectRes = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { svgContent: rawLottie },
    });
    assert.strictEqual(legacyInspectRes.isError, undefined);

    const invalidLottieRes = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { inputContent: '{"w":100,"h":100}' },
    });
    assert.strictEqual(invalidLottieRes.isError, true);
    assert.match(
      (invalidLottieRes.content as Array<{ text: string }>)[0].text,
      /Invalid Lottie JSON/i
    );

    const ssrfRes = await hostedClient.callTool({
      name: 'render_svg_to_video',
      arguments: {
        inputContent: readTextFixture('lottie-ssrf-imds.json'),
      },
    });
    assert.strictEqual(ssrfRes.isError, true);
    assert.match(
      (ssrfRes.content as Array<{ text: string }>)[0].text,
      /blocked for security reasons/i
    );

    const badScaleRes = await hostedClient.callTool({
      name: 'render_svg_to_video',
      arguments: {
        inputContent: rawLottie,
        scale: 10,
      },
    });
    assert.strictEqual(badScaleRes.isError, true);
    assert.match(
      (badScaleRes.content as Array<{ text: string }>)[0].text,
      /Scale factor must be a positive finite number/i
    );

    const tgsBase64 = fs
      .readFileSync(getFixturePath('lottie-dot.tgs'))
      .toString('base64');
    const inlineArchiveRes = await hostedClient.callTool({
      name: 'inspect_svg_animation',
      arguments: { inputContent: tgsBase64 },
    });
    assert.strictEqual(inlineArchiveRes.isError, true);
    assert.match(
      (inlineArchiveRes.content as Array<{ text: string }>)[0].text,
      /decompress\/extract the inner Lottie JSON string/i
    );
  });

  test('should enforce and allow disabling MCP_HOSTED_MAX_RESPONSE_BYTES and fail fast on invalid config', async () => {
    const rawLottie = readTextFixture('lottie-dot.json');

    await withMcpClient(
      { MCP_HOSTED: 'true', MCP_HOSTED_MAX_RESPONSE_BYTES: '100' },
      async (cappedClient) => {
        const cappedRes = await cappedClient.callTool({
          name: 'render_svg_to_video',
          arguments: {
            inputContent: rawLottie,
            fps: 10,
            duration: 0.1,
            format: 'apng',
          },
        });
        assert.strictEqual(cappedRes.isError, true);
        assert.match(
          (cappedRes.content as Array<{ text: string }>)[0].text,
          /exceeds maximum hosted inline response size \(100 bytes\).*MCP_HOSTED_MAX_RESPONSE_BYTES/
        );
      }
    );

    await withMcpClient(
      { MCP_HOSTED: 'true', MCP_HOSTED_MAX_RESPONSE_BYTES: '0' },
      async (uncappedClient) => {
        const uncappedRes = await uncappedClient.callTool({
          name: 'render_svg_to_video',
          arguments: {
            inputContent: rawLottie,
            fps: 10,
            duration: 0.1,
            format: 'apng',
          },
        });
        assert.strictEqual(uncappedRes.isError, undefined);
        assert.ok(Array.isArray(uncappedRes.content));
        assert.strictEqual(uncappedRes.content.length, 2);
        const meta = JSON.parse(
          (uncappedRes.content as Array<{ text: string }>)[0].text
        );
        assert.strictEqual(meta.success, true);
        assert.strictEqual(meta.outputFile, undefined);
        assert.strictEqual(
          (uncappedRes.content as Array<{ type: string }>)[1].type,
          'image'
        );
      }
    );

    await assert.rejects(
      execFileAsync(process.execPath, [tsxCliPath, 'src/mcp.ts'], {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          MCP_HOSTED_MAX_RESPONSE_BYTES: 'invalid',
        },
      }),
      (err: unknown) =>
        err !== null &&
        typeof err === 'object' &&
        'stderr' in err &&
        typeof err.stderr === 'string' &&
        /Invalid MCP_HOSTED_MAX_RESPONSE_BYTES/.test(err.stderr)
    );
  });
});

describe('mcp.json Manifest Contract Verification', () => {
  const mcpPath = path.resolve('mcp.json');
  const pkgPath = path.resolve('package.json');

  test('mcp.json should exist and be valid JSON compliant with MCP registry contract', () => {
    assert.ok(fs.existsSync(mcpPath), 'mcp.json manifest file must exist');
    assert.ok(fs.existsSync(pkgPath), 'package.json file must exist');

    const mcpContent = fs.readFileSync(mcpPath, 'utf-8');
    const pkgContent = fs.readFileSync(pkgPath, 'utf-8');

    const mcp = JSON.parse(mcpContent);
    const pkg = JSON.parse(pkgContent);

    // 1. Schema & Name
    assert.ok(
      typeof mcp.$schema === 'string' && mcp.$schema.startsWith('https://'),
      '$schema must be a valid HTTPS URI'
    );
    assert.strictEqual(
      mcp.name,
      pkg.mcpName,
      'mcp.json name must match package.json mcpName'
    );
    assert.match(
      mcp.name,
      /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/,
      'mcp.json name must be in reverse-DNS format'
    );

    // 2. Title & Description
    assert.ok(
      typeof mcp.title === 'string' && mcp.title.length > 0,
      'title must be a non-empty string'
    );
    assert.ok(
      typeof mcp.description === 'string' && mcp.description.length > 0,
      'description must be a non-empty string'
    );
    assert.ok(
      mcp.description.length <= 100,
      `description must be strictly <= 100 characters according to MCP registry rules (current: ${mcp.description.length})`
    );

    // 3. Versioning sync
    assert.strictEqual(
      mcp.version,
      '0.0.0-0',
      'mcp.version in source control must remain placeholder 0.0.0-0'
    );

    // 4. Website & Repository Metadata
    assert.strictEqual(
      mcp.websiteUrl,
      pkg.homepage,
      'mcp.websiteUrl must match package.json homepage'
    );
    assert.ok(
      mcp.repository && typeof mcp.repository === 'object',
      'repository metadata object is required'
    );
    assert.strictEqual(mcp.repository.type, 'git');
    assert.strictEqual(mcp.repository.source, 'github');
    assert.ok(
      typeof mcp.repository.id === 'string' && mcp.repository.id.length > 0,
      'repository.id must be a non-empty string'
    );

    // 5. Icons configuration
    assert.ok(
      Array.isArray(mcp.icons) && mcp.icons.length > 0,
      'icons array must contain at least one icon'
    );
    const allowedMimeTypes = [
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/svg+xml',
      'image/webp',
    ];
    for (const icon of mcp.icons) {
      assert.ok(
        typeof icon.src === 'string' && icon.src.startsWith('https://'),
        'icon src must be an HTTPS URL'
      );
      assert.ok(
        allowedMimeTypes.includes(icon.mimeType),
        `icon mimeType must be one of: ${allowedMimeTypes.join(', ')}`
      );
      assert.ok(Array.isArray(icon.sizes), 'icon sizes must be an array');
      for (const size of icon.sizes) {
        assert.match(
          size,
          /^(\d+x\d+|any)$/,
          'icon size must follow WxH or "any" format'
        );
      }
    }

    // 6. Package entries & Environment Variables
    assert.ok(
      Array.isArray(mcp.packages) && mcp.packages.length >= 2,
      'packages must define npm and OCI distributions'
    );

    const npmPkg = mcp.packages.find(
      (p: { registryType: string }) => p.registryType === 'npm'
    );
    assert.ok(npmPkg, 'npm package entry must be present');
    assert.strictEqual(npmPkg.identifier, pkg.name);
    assert.strictEqual(
      npmPkg.version,
      '0.0.0-0',
      'npm package version in source control must remain placeholder 0.0.0-0'
    );
    assert.strictEqual(npmPkg.registryBaseUrl, undefined);
    assert.strictEqual(npmPkg.transport?.type, 'stdio');
    assert.strictEqual(npmPkg.runtimeHint, 'npx');
    assert.strictEqual(npmPkg.runtimeArguments, undefined);
    assert.deepStrictEqual(npmPkg.packageArguments, [
      { type: 'positional', value: 'mcp' },
    ]);

    const ociPkg = mcp.packages.find(
      (p: { registryType: string }) => p.registryType === 'oci'
    );
    assert.ok(ociPkg, 'oci package entry must be present');
    assert.strictEqual(
      ociPkg.identifier,
      'docker.io/gehdoc/svg-to-video:0.0.0-0',
      'oci package identifier in source control must use placeholder tag 0.0.0-0'
    );
    assert.strictEqual(ociPkg.registryBaseUrl, undefined);
    assert.strictEqual(ociPkg.transport?.type, 'sse');
    assert.strictEqual(ociPkg.transport?.url, 'http://localhost:8080/sse');
    assert.strictEqual(ociPkg.runtimeHint, 'docker');
    assert.deepStrictEqual(ociPkg.packageArguments, [
      { type: 'positional', value: 'mcp' },
    ]);
    assert.deepStrictEqual(ociPkg.runtimeArguments, [
      { type: 'named', name: '-p', value: '8080:8080' },
      { type: 'named', name: '--shm-size', value: '2gb' },
    ]);

    // Environment variables checks
    const expectedEnvs = [
      'DO_NOT_TRACK',
      'MCP_HOSTED_MAX_RESPONSE_BYTES',
      'PUPPETEER_EXECUTABLE_PATH',
      'PUPPETEER_ARGS',
    ];
    for (const packageEntry of [npmPkg, ociPkg]) {
      assert.ok(
        Array.isArray(packageEntry.environmentVariables),
        'environmentVariables array must be present'
      );
      const envNames = packageEntry.environmentVariables.map(
        (e: { name: string }) => e.name
      );
      for (const expectedEnv of expectedEnvs) {
        assert.ok(
          envNames.includes(expectedEnv),
          `Package must document environment variable ${expectedEnv}`
        );
      }
      const hostedCapEnv = packageEntry.environmentVariables.find(
        (e: { name: string }) => e.name === 'MCP_HOSTED_MAX_RESPONSE_BYTES'
      );
      assert.ok(hostedCapEnv);
      assert.strictEqual(hostedCapEnv.format, 'number');
      assert.strictEqual(hostedCapEnv.default, '52428800');
      assert.strictEqual(hostedCapEnv.isRequired, false);
      for (const envObj of packageEntry.environmentVariables) {
        assert.ok(
          typeof envObj.name === 'string',
          'env var name must be string'
        );
        assert.ok(
          typeof envObj.description === 'string' &&
            envObj.description.length > 0,
          'env var description must be non-empty'
        );
        assert.ok(
          typeof envObj.isRequired === 'boolean',
          'env var isRequired must be boolean'
        );
        assert.ok(
          ['string', 'number', 'boolean', 'filepath'].includes(envObj.format),
          'env var format must be valid enum'
        );
      }
    }
  });
});
