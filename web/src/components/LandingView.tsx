import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FaLock,
  FaCheckCircle,
  FaChevronLeft,
  FaChevronRight,
} from 'react-icons/fa';
import { SAMPLES, type SamplePreset } from '../utils/samples';
import { SampleCard } from './SampleCard';
import './LandingView.scss';

interface LandingViewProps {
  onSelectSample?: (sample: SamplePreset) => void;
}

const SCROLL_TOLERANCE_PX = 2;
const CAROUSEL_GAP_PX = 12;

export const LandingView = ({ onSelectSample }: LandingViewProps) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const { scrollLeft, scrollWidth, clientWidth } = track;
    setCanScrollPrev(scrollLeft > SCROLL_TOLERANCE_PX);
    setCanScrollNext(
      scrollLeft + clientWidth < scrollWidth - SCROLL_TOLERANCE_PX
    );
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    updateScrollButtons();
    track.addEventListener('scroll', updateScrollButtons, { passive: true });
    window.addEventListener('resize', updateScrollButtons);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateScrollButtons();
      });
      observer.observe(track);
    }

    return () => {
      track.removeEventListener('scroll', updateScrollButtons);
      window.removeEventListener('resize', updateScrollButtons);
      observer?.disconnect();
    };
  }, [updateScrollButtons]);

  const handleStep = useCallback(
    (direction: -1 | 1) => {
      const track = trackRef.current;
      if (!track) return;

      const firstCard = track.querySelector<HTMLElement>('.sample-card');
      const computedGap =
        typeof window !== 'undefined' &&
        typeof window.getComputedStyle === 'function'
          ? parseFloat(window.getComputedStyle(track).columnGap)
          : NaN;
      const gapPx =
        Number.isFinite(computedGap) && computedGap >= 0
          ? computedGap
          : CAROUSEL_GAP_PX;
      const step =
        firstCard && firstCard.offsetWidth > 0
          ? firstCard.offsetWidth + gapPx
          : Math.max(200, track.clientWidth * 0.8);
      const delta = direction * step;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (typeof track.scrollBy === 'function') {
        track.scrollBy({
          left: delta,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      } else {
        track.scrollLeft += delta;
        updateScrollButtons();
      }
    },
    [updateScrollButtons]
  );

  return (
    <div className="landing-view">
      <div className="landing-scroll-content">
        {/* Welcome Prompt */}
        <header className="landing-hero">
          <p className="landing-subtitle">
            Upload your animated SVG or Lottie (.json, .lottie, .tgs) on the
            left, or test the engine instantly with one of our sample
            animations.
          </p>
        </header>

        {/* 1-Click Interactive Sample Cards Carousel */}
        <section className="landing-section" aria-label="Interactive Samples">
          <div className="sample-carousel">
            <button
              type="button"
              className="sample-carousel-btn sample-carousel-btn--prev"
              onClick={() => handleStep(-1)}
              disabled={!canScrollPrev}
              aria-label="Previous samples"
            >
              <FaChevronLeft size={13} aria-hidden="true" />
            </button>
            <div
              ref={trackRef}
              className="sample-carousel-track"
              data-testid="sample-carousel-track"
            >
              {SAMPLES.map((sample) => (
                <SampleCard
                  key={sample.id}
                  sample={sample}
                  onSelectSample={onSelectSample}
                />
              ))}
            </div>
            <button
              type="button"
              className="sample-carousel-btn sample-carousel-btn--next"
              onClick={() => handleStep(1)}
              disabled={!canScrollNext}
              aria-label="Next samples"
            >
              <FaChevronRight size={13} aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Value Differentiators */}
        <section className="landing-section" aria-label="Key Capabilities">
          <div className="highlights-grid">
            <div className="highlight-card">
              <div className="highlight-icon privacy-icon">
                <FaLock size={20} />
              </div>
              <div className="highlight-text">
                <h4>100% Local &amp; Private</h4>
                <p>
                  Rendered client-side via WebCodecs. Your files never leave
                  your browser.
                </p>
              </div>
            </div>
            <div className="highlight-card">
              <div className="highlight-icon alpha-icon">
                <FaCheckCircle size={20} />
              </div>
              <div className="highlight-text">
                <h4>Alpha Channel Transparency</h4>
                <p>
                  Full 8-bit alpha support for WebM and aPNG, plus indexed GIF
                  transparency.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Supported Export Formats */}
        <section
          className="landing-section formats-section"
          aria-label="Supported Export Formats"
        >
          <span className="formats-label">Supported Export Formats</span>
          <div className="format-badges">
            <span className="format-pill pill-mp4">
              <strong>MP4</strong>
              <small>H.264</small>
            </span>
            <span className="format-pill pill-webm">
              <strong>WEBM</strong>
              <small>VP9 / Alpha</small>
            </span>
            <span className="format-pill pill-apng">
              <strong>APNG</strong>
              <small>RGBA PNG</small>
            </span>
            <span className="format-pill pill-gif">
              <strong>GIF</strong>
              <small>GIF89a</small>
            </span>
          </div>
        </section>
      </div>

      {/* Repurposed bottom bar acting as a scroll & jump cue */}
      <div className="studio-scroll-cue">
        <span>More guides, format specs &amp; automation below</span>
        <nav
          className="studio-scroll-cue__links"
          aria-label="Quick documentation links"
        >
          <a href="#how-to-convert">How to Convert &darr;</a>
          <a href="#formats">Formats &amp; Specs &darr;</a>
          <a href="#automation">CLI, Docker &amp; MCP &darr;</a>
          <a href="#faq">FAQ &darr;</a>
        </nav>
      </div>
    </div>
  );
};
