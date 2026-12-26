'use client';
import { useEffect, useRef, useState } from 'react';
import { BACK_TO_TOP_LABEL } from '../../utils/constants';
import './BackToTopButton.scss';

export interface BackToTopButtonProps {
  /** Element ID whose visibility on screen reveals the button (falls back to thresholdPx when absent). */
  triggerId?: string;
  /** Minimum vertical scroll offset (px) before the button appears when triggerId is absent. */
  thresholdPx?: number;
  /** Optional href target (defaults to '#top'). */
  href?: string;
}

export const BackToTopButton = ({
  triggerId = 'why-title',
  thresholdPx = 400,
  href = '#top',
}: BackToTopButtonProps) => {
  const [pastThreshold, setPastThreshold] = useState(false);
  const [isFooterVisible, setIsFooterVisible] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId: number | null = null;
    const updateScrollVisibility = () => {
      rafId = null;
      const triggerEl = triggerId ? document.getElementById(triggerId) : null;
      const nextPastThreshold = triggerEl
        ? triggerEl.getBoundingClientRect().bottom <= window.innerHeight
        : window.scrollY > thresholdPx;
      setPastThreshold(nextPastThreshold);
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateScrollVisibility);
    };

    // Evaluate immediately on mount (supports deep links like /#faq)
    updateScrollVisibility();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);

    let footerObserver: IntersectionObserver | null = null;
    const footerEl = document.getElementById('site-footer');
    if (footerEl && typeof IntersectionObserver !== 'undefined') {
      footerObserver = new IntersectionObserver(
        (entries) => {
          const anyIntersecting = entries.some((entry) => entry.isIntersecting);
          setIsFooterVisible(anyIntersecting);
        },
        { threshold: 0 }
      );
      footerObserver.observe(footerEl);
    }

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (footerObserver) {
        footerObserver.disconnect();
      }
    };
  }, [triggerId, thresholdPx]);

  const isVisible = pastThreshold && !isFooterVisible;

  useEffect(() => {
    if (!isVisible && document.activeElement === linkRef.current) {
      linkRef.current?.blur();
    }
  }, [isVisible]);

  return (
    <a
      ref={linkRef}
      href={href}
      className={`back-to-top-btn ${isVisible ? 'is-visible' : ''}`.trim()}
      aria-label={BACK_TO_TOP_LABEL}
      aria-hidden={!isVisible}
      tabIndex={isVisible ? 0 : -1}
    >
      <span className="back-to-top-btn__label">{BACK_TO_TOP_LABEL}</span>
      <span aria-hidden="true">&uarr;</span>
    </a>
  );
};
