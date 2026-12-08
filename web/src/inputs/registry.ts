import SvgRenderer from '../components/SvgRenderer';
import LottieRenderer from '../components/LottieRenderer';
import { SvgSamplePreview } from './SvgSamplePreview';
import { LottieSamplePreview } from './LottieSamplePreview';
import type { WebInputAdapter } from './types';

const WEB_INPUT_ADAPTERS: readonly WebInputAdapter[] = [
  {
    formatId: 'svg',
    testId: 'svg-renderer',
    badgeLabel: 'SVG',
    MonitorViewport: SvgRenderer,
    SamplePreview: SvgSamplePreview,
  },
  {
    formatId: 'lottie-json',
    testId: 'lottie-renderer',
    badgeLabel: 'LOTTIE',
    MonitorViewport: LottieRenderer,
    SamplePreview: LottieSamplePreview,
  },
  {
    formatId: 'dotlottie',
    testId: 'lottie-renderer',
    badgeLabel: 'DOTLOTTIE',
    MonitorViewport: LottieRenderer,
    SamplePreview: LottieSamplePreview,
  },
  {
    formatId: 'tgs',
    testId: 'lottie-renderer',
    badgeLabel: 'TGS',
    MonitorViewport: LottieRenderer,
    SamplePreview: LottieSamplePreview,
  },
];

export const webInputRegistry = new Map<string, WebInputAdapter>(
  WEB_INPUT_ADAPTERS.map((adapter) => [adapter.formatId, adapter])
);

export function getWebInputAdapter(
  formatId: string
): WebInputAdapter | undefined {
  return webInputRegistry.get(formatId);
}
