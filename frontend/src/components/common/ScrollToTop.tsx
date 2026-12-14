import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { scrollToHashAnchor } from "./scrollAnchor";

/**
 * ScrollToTop Component
 * Resets scroll position on route transitions, or observes lazy-loaded routes to scroll to a valid #hash anchor.
 */
export function ScrollToTop() {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      return scrollToHashAnchor(hash);
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    return undefined;
  }, [pathname, search, hash]);

  return null;
}

export default ScrollToTop;
