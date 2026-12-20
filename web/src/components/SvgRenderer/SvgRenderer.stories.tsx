import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type Ref,
} from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { within, expect, waitFor } from 'storybook/test';
import './SvgRenderer.stories.scss';
import { RendererMonitor } from '../RendererMonitor';
import type { AnimationRendererHandle } from '../../types/renderer';
import storyBackgroundTestSvg from '@fixtures/story-background-test.svg?raw';
import storyTransparentBgSvg from '@fixtures/story-transparent-bg.svg?raw';
import storySmilAnimationSvg from '@fixtures/story-smil-animation.svg?raw';
import storyCssAnimationSvg from '@fixtures/story-css-animation.svg?raw';
import storyMaliciousXssSvg from '@fixtures/story-malicious-xss.svg?raw';
import storyAnimationStressSvg from '@fixtures/story-animation-stress.svg?raw';
import storyFilterFidelitySvg from '@fixtures/story-filter-fidelity.svg?raw';
import storyStrippedTagsSvg from '@fixtures/story-stripped-tags.svg?raw';

interface WrapperProps {
  backgroundColor: string;
  svgContent: string;
  width: number;
  height: number;
  seekTime: number;
  isTransparent?: boolean;
  ref?: Ref<AnimationRendererHandle>;
}

const Wrapper = ({
  backgroundColor,
  svgContent,
  width,
  height,
  seekTime,
  isTransparent,
  ref,
}: WrapperProps) => {
  const rendererRef = useRef<AnimationRendererHandle>(null);
  const inputSource = useMemo(
    () => ({ formatId: 'svg' as const, data: svgContent }),
    [svgContent]
  );

  useImperativeHandle(ref, () => ({
    loadSource: (s, w, h) => rendererRef.current!.loadSource(s, w, h),
    seek: (t) => rendererRef.current!.seek(t),
    capture: (m, t) => rendererRef.current!.capture(m, t),
    isReady: () => rendererRef.current!.isReady(),
  }));

  useEffect(() => {
    if (rendererRef.current && seekTime > 0) {
      void rendererRef.current.seek(seekTime).catch(() => {});
    }
  }, [seekTime]);

  return (
    <div className="svg-renderer-story-wrapper">
      <RendererMonitor
        rendererRef={rendererRef}
        inputSource={inputSource}
        width={width}
        height={height}
        backgroundColor={backgroundColor}
        isTransparent={isTransparent}
      />
    </div>
  );
};

const meta = {
  title: 'Components/SvgRenderer',
  component: Wrapper,
  args: {
    backgroundColor: '#0f172a',
    width: 500,
    height: 500,
    seekTime: 0,
    isTransparent: false,
    svgContent: storyBackgroundTestSvg,
  },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BackgroundTest: Story = {
  name: 'Background Color Test',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const renderer = canvas.getByTestId('svg-renderer');
    await expect(renderer).toBeInTheDocument();
  },
};

export const TransparentBackgroundTest: Story = {
  args: {
    backgroundColor: '#0f172a',
    isTransparent: true,
    svgContent: storyTransparentBgSvg,
  },
};

export const SMILAnimation: Story = {
  args: {
    backgroundColor: '#f0f0f0',
    svgContent: storySmilAnimationSvg,
    width: 400,
    height: 100,
  },
};

export const CSSAnimation: Story = {
  args: {
    backgroundColor: '#ffffff',
    width: 400,
    height: 100,
    svgContent: storyCssAnimationSvg,
  },
};

type WindowExtensionXss = Window & { xss_executed?: boolean };

export const MaliciousXSS: Story = {
  args: {
    backgroundColor: '#ffffff',
    width: 400,
    height: 200,
    svgContent: storyMaliciousXssSvg,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const renderer = canvas.getByTestId('svg-renderer');

    // Wait until the renderer has injected the iframe with the blob src
    await waitFor(
      () => {
        const iframe = renderer.querySelector('iframe');
        if (!iframe || !iframe.src.startsWith('blob:')) {
          throw new Error('Renderer not ready');
        }
      },
      { timeout: 2000 }
    );

    // Wait for internal script execution
    await new Promise((resolve) => setTimeout(resolve, 2000));

    await expect((window as WindowExtensionXss).xss_executed).toBeUndefined();

    // Teardown
    (window as WindowExtensionXss).xss_executed = undefined;
  },
};

export const AnimationStressTest: Story = {
  args: {
    backgroundColor: '#ffffff',
    width: 600,
    height: 600,
    svgContent: storyAnimationStressSvg,
  },
};

export const FilterFidelity: Story = {
  args: {
    backgroundColor: '#ffffff',
    width: 500,
    height: 300,
    svgContent: storyFilterFidelitySvg,
  },
};

export const StrippedTagsAnimation: Story = {
  args: {
    backgroundColor: '#ffffff',
    width: 400,
    height: 200,
    svgContent: storyStrippedTagsSvg,
  },
};
