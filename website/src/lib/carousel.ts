/** Index of the slide whose centre is closest to the scroller's centre. 0 for no slides. */
export function nearestIndex(slideCenters: readonly number[], viewportCenter: number): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  slideCenters.forEach((center, index) => {
    const distance = Math.abs(center - viewportCenter);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

/** The scrollLeft that puts a slide in the middle of the scroller, never below 0. */
export function centeredScrollLeft(
  slideLeft: number,
  slideWidth: number,
  viewportWidth: number
): number {
  return Math.max(0, slideLeft - (viewportWidth - slideWidth) / 2);
}
