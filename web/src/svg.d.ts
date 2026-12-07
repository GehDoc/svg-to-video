/// <reference types="vite-plugin-svgr/client" />

// Raw string imports (e.g. `import foo from './foo.svg?raw'` or `'./anim.json?raw'`)
// Supported via the webpack `resourceQuery: /raw/` rule in next.config.js.
declare module '*.svg?raw' {
  const content: string;
  export default content;
}

declare module '*.json?raw' {
  const content: string;
  export default content;
}
