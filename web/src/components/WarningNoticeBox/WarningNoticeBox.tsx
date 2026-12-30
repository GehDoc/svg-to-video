import type { RenderWarningItem } from '../../utils/renderWarnings';
import './WarningNoticeBox.scss';

export type WarningNoticeBoxVariant = 'source' | 'render' | 'progress';

const VARIANT_LEGACY_CLASS: Record<WarningNoticeBoxVariant, string> = {
  source: 'source-warnings',
  render: 'render-warnings',
  progress: 'progress-warnings',
};

interface WarningNoticeBoxProps {
  title: string;
  warnings: readonly RenderWarningItem[];
  role: 'status' | 'note';
  ariaLabel: string;
  variant: WarningNoticeBoxVariant;
}

export const WarningNoticeBox = ({
  title,
  warnings,
  role,
  ariaLabel,
  variant,
}: WarningNoticeBoxProps) => {
  if (warnings.length === 0) return null;

  return (
    <div
      className={`warning-notice-box warning-notice-box--${variant} ${VARIANT_LEGACY_CLASS[variant]}`}
      role={role}
      aria-label={ariaLabel}
      tabIndex={0}
    >
      <p className="warning-notice-title">{title}</p>
      <ul className="warning-notice-list">
        {warnings.map((warning) => (
          <li key={warning.id}>{warning.message}</li>
        ))}
      </ul>
    </div>
  );
};
