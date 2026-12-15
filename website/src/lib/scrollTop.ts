/** The button appears once the visitor is a little over one screen down. */
const SHOW_AFTER_VIEWPORTS = 1.1;

export function shouldShowScrollTop(scrollY: number, viewportHeight: number): boolean {
  if (viewportHeight <= 0) return false;
  return scrollY > viewportHeight * SHOW_AFTER_VIEWPORTS;
}
