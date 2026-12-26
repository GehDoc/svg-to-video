import { FaLock, FaCheckCircle } from 'react-icons/fa';
import {
  FORMAT_CAPABILITIES,
  type FormatId,
} from '../../../shared/formatCapabilities';
import { SAMPLES, type SamplePreset } from '../utils/samples';
import { Carousel } from './Carousel/Carousel';
import { SampleCard } from './SampleCard';
import './LandingView.scss';

const FORMAT_BADGE_SUBTITLES: Record<FormatId, string> = {
  webm: 'VP9 / Alpha',
  mp4: 'H.264',
  webp: 'Animated / Alpha',
  apng: 'RGBA PNG',
  gif: 'GIF89a',
  mkv: 'Matroska / Alpha',
  mov: 'QuickTime / H.264',
};

const DISPLAY_FORMAT_ORDER: readonly FormatId[] = [
  'webm',
  'mp4',
  'webp',
  'apng',
  'gif',
  'mkv',
  'mov',
];

interface LandingViewProps {
  onSelectSample?: (sample: SamplePreset) => void;
}

export const LandingView = ({ onSelectSample }: LandingViewProps) => {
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
        <div className="landing-section">
          <Carousel
            ariaLabel="Interactive Samples"
            prevLabel="Previous samples"
            nextLabel="Next samples"
            trackTestId="sample-carousel-track"
          >
            {SAMPLES.map((sample) => (
              <SampleCard
                key={sample.id}
                sample={sample}
                onSelectSample={onSelectSample}
              />
            ))}
          </Carousel>
        </div>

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
                  Rendered client-side via WebCodecs and in-browser encoders.
                  Your files never leave your browser.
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
                  Full 8-bit alpha support for WebM, MKV, WebP, and aPNG, plus
                  indexed GIF transparency (transparent MOV via CLI/MCP).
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
            {DISPLAY_FORMAT_ORDER.map((id) => {
              const cap = FORMAT_CAPABILITIES[id];
              return (
                <span key={cap.id} className={`format-pill pill-${cap.id}`}>
                  <strong>{cap.label.toUpperCase()}</strong>
                  <small>{FORMAT_BADGE_SUBTITLES[id]}</small>
                </span>
              );
            })}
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
