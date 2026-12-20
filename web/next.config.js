import fs from 'node:fs';

const pkg = JSON.parse(
  fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')
);
const homepageBasePath = new URL(pkg.homepage).pathname.replace(/\/+$/, '');
const isProd = process.env.NODE_ENV === 'production';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Disables automatic AGENTS.md generation and updates
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // Disable Next.js UI in development to avoid conflicts
  devIndicators: false,
  // Required for GitHub Pages project site deployment
  basePath: isProd ? homepageBasePath : '',
  assetPrefix: isProd && homepageBasePath ? `${homepageBasePath}/` : '',
  // Keep the Next build/dev cache separate from the static export in `out/`.
  output: 'export',
  distDir: '.next',
  images: {
    unoptimized: true, // Required for 'output: export'
  },
  transpilePackages: ['../../shared'],
  turbopack: {}, // Use webpack config
  webpack(config) {
    config.resolve.extensionAlias = {
      '.js': ['.js', '.ts'],
      '.jsx': ['.jsx', '.tsx'],
    };

    // Ensure test-only @fixtures/* TS paths cannot resolve into production Next.js bundles.
    config.resolve.alias = {
      ...config.resolve.alias,
      '@fixtures': false,
    };

    // SVGR support
    // Find the existing rule that handles SVG imports
    const fileLoaderRule = config.module.rules.find((rule) =>
      rule.test?.test?.('.svg')
    );

    config.module.rules.push(
      // Re-apply the existing rule, but only for svg imports ending in ?url
      {
        ...fileLoaderRule,
        test: /\.svg$/i,
        resourceQuery: /url/, // *.svg?url
      },
      // Raw string import: handles ANY file imported with ?raw (e.g. *.svg?raw,
      // *.html?raw). Must be listed BEFORE the SVGR catch-all so webpack picks
      // it up first for SVG files. Returns the raw file content as a string.
      {
        resourceQuery: /raw/,
        type: 'asset/source',
      },
      // Convert all other *.svg imports to React components.
      // Exclude ?url and ?raw so neither slips through to SVGR.
      {
        test: /\.svg$/i,
        issuer: fileLoaderRule.issuer,
        resourceQuery: {
          not: [...(fileLoaderRule.resourceQuery?.not || []), /url/, /raw/],
        },
        use: ['@svgr/webpack'],
      }
    );

    // Modify the file loader rule to ignore *.svg, since we have it handled now.
    fileLoaderRule.exclude = /\.svg$/i;

    return config;
  },
};

export default nextConfig;
