import { useState } from 'react';
import { FaPlay } from 'react-icons/fa';
import type { SamplePreset } from '../utils/samples';
import { getWebInputAdapter } from '../inputs/registry';
import { Button } from './Button/Button';
import './SampleCard.scss';

export interface SampleCardProps {
  sample: SamplePreset;
  onSelectSample?: (sample: SamplePreset) => void;
}

export const SampleCard = ({ sample, onSelectSample }: SampleCardProps) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const adapter = getWebInputAdapter(sample.formatId);

  return (
    <div
      className="sample-card"
      onMouseEnter={() => setIsPlaying(true)}
      onMouseLeave={() => setIsPlaying(false)}
      onFocus={() => setIsPlaying(true)}
      onBlur={() => setIsPlaying(false)}
    >
      <div
        className={`sample-preview${sample.isTransparent ? ' sample-preview--transparent' : ''}`}
        data-playing={isPlaying ? 'true' : 'false'}
        aria-hidden="true"
      >
        {adapter && (
          <adapter.SamplePreview
            data={sample.data}
            formatId={sample.formatId}
            isPlaying={isPlaying}
          />
        )}
      </div>
      <div className="sample-info">
        <div className="sample-header">
          <h3 className="sample-name">{sample.name}</h3>
          <div className="sample-tags">
            <span className="sample-input-tag">
              {adapter?.badgeLabel ?? sample.formatId.toUpperCase()}
            </span>
            <span className="sample-tag">{sample.format.toUpperCase()}</span>
          </div>
        </div>
        <p className="sample-desc">{sample.description}</p>
        <Button
          variant="outline"
          className="sample-btn"
          onClick={() => onSelectSample?.(sample)}
          aria-label={`Test ${sample.name} sample`}
        >
          <FaPlay size={10} className="btn-icon" /> Try This Sample
        </Button>
      </div>
    </div>
  );
};
