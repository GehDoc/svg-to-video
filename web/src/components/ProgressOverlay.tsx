import { Button } from './Button/Button';
import type { RenderWarningItem } from '../utils/renderWarnings';
import './ProgressOverlay.scss';

interface ProgressOverlayProps {
  status?: string;
  progress?: number;
  onCancel?: () => void;
  children?: React.ReactNode;
  warnings: readonly RenderWarningItem[];
}

export const ProgressOverlay = ({
  status,
  progress,
  onCancel,
  children,
  warnings,
}: ProgressOverlayProps) => {
  return (
    <div className="progress-overlay">
      <div className="progress-header">
        <span className="status-text">{status || 'Ready'}</span>
        <div className="progress-actions">
          <Button
            variant="error"
            disabled={!onCancel}
            onClick={onCancel || (() => {})}
            aria-label="Cancel render process"
          >
            Cancel
          </Button>
        </div>
        <span className="progress-percentage">
          {progress !== undefined ? `${progress}%` : '--%'}
        </span>
      </div>

      <div className="progress-bar-container">
        <div
          className="progress-bar-fill"
          style={{ width: `${progress ?? 0}%` }}
        ></div>
      </div>

      <div className="children-container">{children}</div>

      {warnings.length > 0 && (
        <div
          className="progress-warnings"
          role="note"
          aria-label="Active render warnings"
          tabIndex={0}
        >
          <p className="warning-notice-title">Active warnings</p>
          <ul className="warning-notice-list">
            {warnings.map((warning) => (
              <li key={warning.id}>{warning.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
