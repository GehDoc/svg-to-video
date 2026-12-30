import { useEffect } from 'react';
import { Button } from './Button/Button';
import './ErrorView.scss';

interface ErrorViewProps {
  message: string;
  detail?: string;
  onClose: () => void;
}

export const ErrorView = ({ message, detail, onClose }: ErrorViewProps) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div className="error-container">
      <div className="error-card" role="alert">
        <h3>Error</h3>
        <p className="error-message">{message}</p>
        {detail && <p className="error-detail">{detail}</p>}
        <Button variant="secondary" onClick={onClose} autoFocus>
          Close
        </Button>
      </div>
    </div>
  );
};
