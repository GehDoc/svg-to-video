'use client';
import { useEffect, useRef, useState } from 'react';
import './BackToTopButton.scss';

export type BackToTopRevealTrigger =
  { elementId: string } | { scrollY: number };

export interface BackToTopButtonProps {
  /** Destination anchor href (e.g. '#top'). */
  href: string;
  /** Visible desktop text and accessible link label. */
  label: string;
  /** Explicit trigger condition determining when the floating link reveals. */
  revealWhen: BackToTopRevealTrigger;
  /** Optional footer element ID; button hides while that element is intersecting the viewport. */
  footerId?: string;
}

export const BackToTopButton = ({
  href,
  label,
  revealWhen,
  footerId,
}: BackToTopButtonProps) => {
  const [pastThreshold, setPastThreshold] = useState(false);
  const [isFooterVisible, setIsFooterVisible] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);

  const triggerElementId =
    'elementId' in revealWhen ? revealWhen.elementId : undefined;
  const triggerScrollY = 'scrollY' in revealWhen ? revealWhen.scrollY : 0;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId: number | null = null;
    const updateScrollVisibility = () => {
      rafId = null;
      if (triggerElementId !== undefined) {
        const triggerEl = document.getElementById(triggerElementId);
        setPastThreshold(
          triggerEl
            ? triggerEl.getBoundingClientRect().bottom <= window.innerHeight
            : false
        );
      } else {
        setPastThreshold(window.scrollY > triggerScrollY);
      }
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
    const footerEl = footerId ? document.getElementById(footerId) : null;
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
  }, [triggerElementId, triggerScrollY, footerId]);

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
      aria-label={label}
      aria-hidden={!isVisible}
      tabIndex={isVisible ? 0 : -1}
    >
      <span className="back-to-top-btn__label">{label}</span>
      <span aria-hidden="true">&uarr;</span>
    </a>
  );
};
