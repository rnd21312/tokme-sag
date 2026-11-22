import { useEffect, useState } from 'react';
import { isMobileUserAgentOrViewport } from '../utils/lifeLogic';

export function useIsMobileOnly() {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return isMobileUserAgentOrViewport({
      viewportWidth: window.innerWidth,
      userAgent: navigator.userAgent,
    });
  });

  useEffect(() => {
    const check = () => {
      // Strict viewport rule: desktop screens (>768px) are always blocked,
      // even if user resized or spoofed UA, and narrow viewports <=768px work on mobile.
      const widthAllowed = window.innerWidth <= 768;
      setIsMobile(widthAllowed);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return isMobile;
}
