import { useState } from 'react';
import { isImageMimeType } from '../utils/discoverFormats';
import './SuccessPreview.scss';

export interface SuccessPreviewProps {
  fileName: string;
  renderedUrl: string;
  mimeType: string;
  isTransparent?: boolean;
  loop?: boolean;
}

/** Renders the exported image/video preview or a fallback notice when browser playback fails. */
export const SuccessPreview = ({
  fileName,
  renderedUrl,
  mimeType,
  isTransparent,
  loop,
}: SuccessPreviewProps) => {
  const [previewErrorUrl, setPreviewErrorUrl] = useState<string | null>(null);
  const isImage = isImageMimeType(mimeType);
  const hasPreviewError = !isImage && previewErrorUrl === renderedUrl;

  const renderContent = () => {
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
    <div
      className={`success-preview ${isTransparent ? 'success-preview--transparent' : ''}`.trim()}
    >
      {renderContent()}
    </div>
  );
};
