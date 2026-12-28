import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
export const tsxCliPath = require.resolve('tsx/cli');

export type McpToolArgs = Record<string, unknown>;
export type McpToolName = 'render_svg_to_video' | 'inspect_svg_animation';
export type McpToolResult = Awaited<ReturnType<Client['callTool']>>;

export async function withMcpClient(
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

export function parseToolJson(result: McpToolResult): Record<string, unknown> {
  assert.ok(Array.isArray(result.content));
  const first = result.content[0] as { type: string; text: string };
  assert.strictEqual(first.type, 'text');
  return JSON.parse(first.text) as Record<string, unknown>;
}

export async function callInspectSuccess(
  mcpClient: Client,
  args: McpToolArgs
): Promise<Record<string, unknown>> {
  const result = await mcpClient.callTool({
    name: 'inspect_svg_animation',
    arguments: args,
  });
  assert.strictEqual(result.isError, undefined);
  return parseToolJson(result);
}

export async function assertPathOnlyRender(
  mcpClient: Client,
  args: McpToolArgs,
  expectedFormat?: string
): Promise<Record<string, unknown>> {
  const result = await mcpClient.callTool({
    name: 'render_svg_to_video',
    arguments: args,
  });
  assert.strictEqual(result.isError, undefined);
  assert.ok(Array.isArray(result.content));
  assert.strictEqual(result.content.length, 1);

  const data = parseToolJson(result);
  assert.strictEqual(data.success, true);
  if (expectedFormat) {
    assert.strictEqual(data.format, expectedFormat);
  }
  assert.strictEqual(typeof data.outputFile, 'string');
  const outputFile = data.outputFile as string;
  if (typeof args.outDir === 'string') {
    assert.strictEqual(
      path.dirname(path.resolve(outputFile)),
      path.resolve(args.outDir)
    );
  }
  assert.ok(fs.existsSync(outputFile));
  assert.ok(fs.statSync(outputFile).size > 0);
  return data;
}

export async function assertInBandRender(
  mcpClient: Client,
  args: McpToolArgs,
  expected: {
    format?: string;
    blockType: 'image' | 'resource';
    mimeType: string;
  }
): Promise<{ data: Record<string, unknown>; payload: string }> {
  const result = await mcpClient.callTool({
    name: 'render_svg_to_video',
    arguments: args,
  });
  assert.strictEqual(result.isError, undefined);
  assert.ok(Array.isArray(result.content));
  assert.strictEqual(result.content.length, 2);

  const data = parseToolJson(result);
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.outputFile, undefined);
  if (expected.format) {
    assert.strictEqual(data.format, expected.format);
  }

  let payload: string;
  if (expected.blockType === 'image') {
    const block = result.content[1] as {
      type: string;
      data: string;
      mimeType: string;
    };
    assert.strictEqual(block.type, 'image');
    assert.strictEqual(block.mimeType, expected.mimeType);
    payload = block.data;
  } else {
    const block = result.content[1] as {
      type: string;
      resource: { uri: string; mimeType: string; blob: string };
    };
    assert.strictEqual(block.type, 'resource');
    assert.strictEqual(block.resource.uri, 'urn:svg-to-video:media');
    assert.strictEqual(block.resource.mimeType, expected.mimeType);
    payload = block.resource.blob;
  }

  assert.ok(typeof payload === 'string' && payload.length > 0);
  return { data, payload };
}

export async function assertToolError(
  mcpClient: Client,
  toolName: McpToolName,
  args: McpToolArgs,
  pattern: RegExp
): Promise<void> {
  const result = await mcpClient.callTool({
    name: toolName,
    arguments: args,
  });
  assert.strictEqual(result.isError, true);
  assert.ok(Array.isArray(result.content));
  const first = result.content[0] as { type: string; text: string };
  assert.strictEqual(first.type, 'text');
  assert.match(first.text, pattern);
}
