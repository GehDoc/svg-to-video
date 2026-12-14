import type { Metadata } from 'next';
import Script from 'next/script';
import '../index.scss';
import pkg from '../../package.json';
import {
  UMAMI_HOST_URL,
  UMAMI_WEBSITE_HOSTNAME,
  UMAMI_WEBSITE_ID,
} from '@shared/analytics-schema';

import { ECOSYSTEM_LINKS } from '../utils/constants';
import { Providers } from '../components/Providers';

const siteName = 'SVG to Video';
const title = 'SVG to Video – SVG & Lottie Converter (Web Studio, CLI & MCP)';
const description = pkg.description;
const url = pkg.homepage;
const imageUrl = `${url}assets/social-preview.png`;
const logoUrl = `${url}icon-192x192.png`;
const isProd = process.env.NODE_ENV === 'production';
const basePath = isProd ? '/svg-to-video' : '';
const cspContent = [
  "default-src 'self'",
  isProd
    ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  isProd
    ? `connect-src 'self' blob: data: ${UMAMI_HOST_URL} https://api-gateway.umami.dev https://api.github.com`
    : `connect-src 'self' blob: data: ${UMAMI_HOST_URL} https://api-gateway.umami.dev https://api.github.com ws://localhost:* ws://127.0.0.1:*`,
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

export const metadata: Metadata = {
  metadataBase: new URL(url),
  title,
  description,
  alternates: {
    canonical: url,
  },
  icons: {
    icon: [
      { url: `${basePath}/favicon.ico`, sizes: '48x48' },
      { url: `${basePath}/favicon.svg`, type: 'image/svg+xml' },
      {
        url: `${basePath}/favicon-48x48.png`,
        sizes: '48x48',
        type: 'image/png',
      },
      {
        url: `${basePath}/favicon-96x96.png`,
        sizes: '96x96',
        type: 'image/png',
      },
      {
        url: `${basePath}/icon-192x192.png`,
        sizes: '192x192',
        type: 'image/png',
      },
    ],
    apple: [
      {
        url: `${basePath}/apple-touch-icon.png`,
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  },
  keywords: [
    'animated svg',
    'lottie json',
    'dotlottie',
    'tgs converter',
    'telegram sticker to mp4',
    'lottie to video',
    'lottie to mp4',
    'lottie to webm',
    'lottie to webp',
    'lottie to gif',
    'dotlottie to webp',
    'tgs to webp',
    'svg to video',
    'svg to mp4',
    'svg to webm',
    'svg to webp',
    'animated webp',
    'transparent webp',
    'svg to apng',
    'svg to gif',
    'transparent background',
    'alpha channel',
    'metadata injection',
    'video metadata',
    'cli gif export',
    'cli apng export',
    'animation loop',
    'no loop gif',
    'apng loop',
    'smil animation',
    'svg smil',
    'bitrate control',
    'video quality',
    'crf',
    'web animations api',
    'browser-based converter',
    'mcp server',
    'model context protocol',
    'agent skill',
  ],
  openGraph: {
    title,
    description,
    url,
    siteName,
    images: [{ url: imageUrl, width: 1280, height: 640 }],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: [imageUrl],
  },
  other: { version: pkg.version },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${url}#website`,
      name: siteName,
      alternateName: ['SVG to Video Converter', '@gehdoc/svg-to-video'],
      url,
      inLanguage: 'en',
      publisher: {
        '@type': 'Organization',
        name: siteName,
        url,
        logo: {
          '@type': 'ImageObject',
          url: logoUrl,
          width: 192,
          height: 192,
        },
      },
    },
    {
      '@type': 'WebApplication',
      '@id': `${url}#webapp`,
      isPartOf: { '@id': `${url}#website` },
      name: siteName,
      alternateName: ['SVG to Video Converter', '@gehdoc/svg-to-video'],
      description,
      url,
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'All',
      browserRequirements:
        'Requires JavaScript and HTML5 Canvas / Web Animations API support',
      image: logoUrl,
      screenshot: imageUrl,
      author: {
        '@type': 'Person',
        name: pkg.author,
        url: `https://github.com/${pkg.author}`,
      },
      sameAs: [
        ECOSYSTEM_LINKS.github,
        ECOSYSTEM_LINKS.npm,
        ECOSYSTEM_LINKS.docker,
        ECOSYSTEM_LINKS.huggingface,
        ECOSYSTEM_LINKS.glama,
      ],
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      featureList: [
        'High-fidelity animated SVG (CSS & SMIL) and Lottie (.json, .lottie, .tgs) to video conversion (WebM, MP4, MKV, MOV)',
        'Optimized animated image export (WebP, aPNG, GIF)',
        'Automatic duration, viewport dimension, and native Lottie FPS detection',
        'Configurable animation looping (infinite or play-once for WebP, aPNG, and GIF)',
        'Granular encoding quality & bitrate control (CRF, target bitrate, WebP/GIF/aPNG quality)',
        'Transparent background support (WebM, MKV, WebP, aPNG, GIF89a; plus MOV via CLI/MCP)',
        'Metadata embedding across video and animated images (including WebP XMP)',
        'Frame-accurate Web Animations API, SVG SMIL, and sandboxed Lottie canvas scrubbing',
        'Model Context Protocol (MCP) server & Agent Skill support',
        'HuggingFace hosted MCP server (zero-install demo)',
        '100% Client-side serverless browser rendering',
        'CLI & Docker automation support',
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta httpEquiv="Content-Security-Policy" content={cspContent} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script src="./coi-serviceworker.js" async />
        {process.env.NODE_ENV === 'production' && (
          <Script
            src="./assets/3rd-party/analytics.js"
            data-website-id={UMAMI_WEBSITE_ID}
            data-domains={UMAMI_WEBSITE_HOSTNAME}
            data-host-url={UMAMI_HOST_URL}
            strategy="afterInteractive"
          />
        )}
      </head>
      <body>
        <Providers>
          <div id="root">{children}</div>
        </Providers>
      </body>
    </html>
  );
}
