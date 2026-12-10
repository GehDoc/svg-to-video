/**
 * Browser-side function to seek all animations to a specific time.
 * Supports both CSS Animations (Web Animations API) and SMIL.
 * This is the core logic shared between the CLI (Puppeteer) and the Web (Iframe) versions.
 * @param timeInMilliseconds
 */
export function seekAnimations(timeInMilliseconds: number): void {
  // 1. Seek CSS Animations (Web Animations API)
  const animations = document.getAnimations();
  animations.forEach((animation) => {
    try {
      animation.pause();
    } catch {
      /* ignored */
    }
    try {
      animation.currentTime = timeInMilliseconds;
    } catch {
      /* ignored */
    }
  });

  // 2. Seek SMIL Animations
  const svgs = document.querySelectorAll('svg');
  svgs.forEach((svg) => {
    try {
      if (svg instanceof SVGSVGElement) {
        if (typeof svg.pauseAnimations === 'function') {
          svg.pauseAnimations();
        }
        if (typeof svg.setCurrentTime === 'function') {
          svg.setCurrentTime(timeInMilliseconds / 1000);
        }
      }
    } catch {
      /* ignored */
    }
  });
}
