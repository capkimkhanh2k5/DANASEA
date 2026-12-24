import { useEffect, useEffectEvent } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { scrollToHashAnchor } from "./scrollAnchor";

/**
 * ScrollToTop Component
 * Resets scroll position on route transitions, or observes lazy-loaded routes to scroll to a valid #hash anchor.
 */
export function ScrollToTop() {
  const { pathname, search, hash, state } = useLocation();
  const navigation = useNavigationType();
  // Only the filter action owns scrolling, never a later Back/Forward visit.
  const isFilterUpdate = useEffectEvent(() =>
    pathname === "/search" && navigation === "PUSH" && state?.revealSearchResults === true
  );

  // Filters update the URL in place. Pagination handles its own scroll.
  const scrollSearch = pathname === "/search" && !hash
    ? new URLSearchParams(search).get("q")
    : search;

  useEffect(() => {
    if (hash) {
      return scrollToHashAnchor(hash);
    }
    if (isFilterUpdate()) return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    return undefined;
  }, [pathname, scrollSearch, hash]);

  return null;
}

export default ScrollToTop;
