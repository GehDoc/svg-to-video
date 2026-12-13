import { useState } from 'react';
import { Button } from './Button/Button';
import { StarButton } from './StarButton';
import { FaHeart, FaCopy, FaCheck, FaTimes } from 'react-icons/fa';
import { trackEvent } from '../utils/analytics';
import pkg from '../../package.json';
import { copyDataUrl } from '../utils/clipboard';
import { isImageMimeType } from '../utils/discoverFormats';
import './SuccessView.scss';

interface SuccessViewProps {
  fileName: string;
  fileSize: string | null;
  renderedUrl: string;
  mimeType: string;
  format?: string;
  inputFormat: string;
  isTransparent?: boolean;
  loop?: boolean;
  onDownload: () => void;
  onBack: () => void;
  onCopyOverride?: (url: string) => Promise<boolean>;
}

export const SuccessView = ({
  fileName,
  fileSize,
  renderedUrl,
  mimeType,
  format,
  inputFormat,
  isTransparent,
  loop,
  onDownload,
  onBack,
  onCopyOverride,
}: SuccessViewProps) => {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'success' | 'error'>(
    'idle'
  );
  const [previewErrorUrl, setPreviewErrorUrl] = useState<string | null>(null);

  const handleCopy = async () => {
    setCopyStatus('idle');

    const copyFn = onCopyOverride || copyDataUrl;
    const success = await copyFn(renderedUrl);

    trackEvent('copy-data-url', {
      success,
      ...(format ? { format } : {}),
      inputFormat,
      ...(typeof isTransparent === 'boolean' ? { isTransparent } : {}),
    });

    if (success) {
      setCopyStatus('success');
      setTimeout(() => setCopyStatus('idle'), 2000);
    } else {
      setCopyStatus('error');
      setTimeout(() => setCopyStatus('idle'), 2000);
    }
  };

  const getCopyIcon = () => {
    if (copyStatus === 'success') return <FaCheck className="icon-success" />;
    if (copyStatus === 'error') return <FaTimes className="icon-error" />;
    return <FaCopy />;
  };

  const isImage = isImageMimeType(mimeType);
  const hasPreviewError = !isImage && previewErrorUrl === renderedUrl;

  const renderPreview = () => {
    if (isImage) {
      return <img src={renderedUrl} alt="Rendered animation preview" />;
    }

    if (hasPreviewError) {
      return (
        <div className="success-preview__fallback" role="status">
          <p className="success-preview__fallback-title">
            Browser preview is unavailable for this video format.
          </p>
          <p className="success-preview__fallback-text">
            <strong>{fileName}</strong> rendered successfully—click{' '}
            <strong>Download</strong> to play it in a local media player or
            video editor.
          </p>
        </div>
      );
    }

    return (
      <video
        src={renderedUrl}
        controls
        autoPlay
        loop={loop !== false}
        preload="none"
        data-testid="video-preview"
        onError={() => setPreviewErrorUrl(renderedUrl)}
      >
        <track kind="captions" srcLang="en" label="English" default />
        Your browser does not support the video tag.
      </video>
    );
  };

  return (
    <div className="success-card">
      <header className="success-header">
        <div className="success-icon" aria-hidden="true">
          <FaCheck />
        </div>
        <h3>Render Complete</h3>
        <p className="success-meta">
          {fileName} • {fileSize}
        </p>
      </header>
      <div
        className={`success-preview ${isTransparent ? 'success-preview--transparent' : ''}`.trim()}
      >
        {renderPreview()}
      </div>
      <div className="success-actions">
        <Button variant="primary" onClick={onDownload}>
          Download
        </Button>
        <Button
          variant="outline"
          onClick={handleCopy}
          className={`copy-button copy-button--${copyStatus}`}
        >
          {getCopyIcon()}
          Copy Data URL
        </Button>
        <Button variant="secondary" onClick={onBack}>
          Back to Studio
        </Button>
      </div>
      <div className="success-support">
        <span className="success-support__prompt">Enjoying SVG to Video?</span>
        <div className="success-support__actions">
          <StarButton size="small" location="success-view" celebrate />
          <a
            href={pkg.funding.url}
            target="_blank"
            rel="noopener noreferrer"
            className="success-sponsor-btn"
            onClick={() => {
              trackEvent('click-sponsor', { location: 'success-view' });
            }}
          >
            <FaHeart className="icon-heart" aria-hidden="true" />
            <span>Sponsor me on GitHub ↗</span>
          </a>
        </div>
      </div>
    </div>
  );
};
