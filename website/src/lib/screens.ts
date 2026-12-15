/** `/screens/home.webp` -> `/screens/home-light.webp` (the light-theme export). */
export function lightVariant(src: string): string {
  return src.replace(/\.webp$/, '-light.webp');
}
