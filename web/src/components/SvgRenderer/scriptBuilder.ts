/**
 * Dynamic inline-script builder utilities for serializing functions,
 * primitive configuration constants, and runtime iframe expressions into
 * standalone HTML `<script>` blocks without closing over host state.
 */

export interface RawScriptExpr {
  readonly rawExpr: string;
}

export type ScriptArgValue =
  | ((...args: never[]) => unknown)
  | string
  | number
  | boolean
  | null
  | RawScriptExpr;

/**
 * Marks a string as a verbatim JavaScript expression (for example `'window.seekAnimations'`)
 * rather than a JSON string literal when serialized into a script invocation.
 */
export function rawExpr(expr: string): RawScriptExpr {
  return { rawExpr: expr };
}

/**
 * Serializes a single argument for injection into an inline `<script>` block.
 */
export function serializeScriptArg(arg: ScriptArgValue): string {
  if (typeof arg === 'function') {
    return arg.toString();
  }
  if (typeof arg === 'object' && arg !== null && 'rawExpr' in arg) {
    return arg.rawExpr;
  }
  return JSON.stringify(arg);
}

/**
 * Builds `(<entryFn.toString()>)(arg1, arg2, ...);` dynamically from an entry
 * function and an ordered list of function/variable arguments.
 */
export function buildScriptInvocation<TArgs extends unknown[]>(
  entryFn: (...args: TArgs) => unknown,
  args: readonly ScriptArgValue[]
): string {
  if (args.length !== entryFn.length) {
    throw new Error(
      `Script invocation argument count mismatch for ${entryFn.name || 'anonymous'}: expected ${entryFn.length}, received ${args.length}.`
    );
  }
  const serializedArgs = args.map((arg) => serializeScriptArg(arg)).join(', ');
  return `(${entryFn.toString()})(${serializedArgs});`;
}

/**
 * Builds a complete inline script body from optional `window.<key>` bindings
 * and an entry function invocation.
 */
export function buildScriptBundle<TArgs extends unknown[]>(options: {
  windowGlobals?: Record<string, ScriptArgValue>;
  entryFn: (...args: TArgs) => unknown;
  args: readonly ScriptArgValue[];
}): string {
  const lines: string[] = ["'use strict';"];
  if (options.windowGlobals) {
    for (const [key, value] of Object.entries(options.windowGlobals)) {
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) {
        throw new Error(`Invalid window global identifier: "${key}".`);
      }
      lines.push(`window.${key} = ${serializeScriptArg(value)};`);
    }
  }
  lines.push(buildScriptInvocation(options.entryFn, options.args));
  return lines.join('\n');
}
