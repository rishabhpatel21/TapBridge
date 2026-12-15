import { describe, expect, it } from 'vitest';
import { FAQ } from './faq';
import { FEATURES } from './features';
import { FOOTER_COLUMNS, NAV_LINKS } from './navigation';
import { SCREENS } from './screens';

describe('content integrity', () => {
  it('has unique, non-empty FAQ entries', () => {
    const questions = FAQ.items.map((item) => item.question);
    expect(new Set(questions).size).toBe(questions.length);
    for (const item of FAQ.items) expect(item.answer.length).toBeGreaterThan(20);
  });

  it('keeps feature titles unique', () => {
    const titles = FEATURES.items.map((item) => item.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('only links to known anchors, pages or external URLs', () => {
    const allowed = /^(\/#[a-z-]+|\/coming-soon|https:\/\/|mailto:)/;
    const links = [...NAV_LINKS, ...FOOTER_COLUMNS.flatMap((column) => column.links)];
    for (const link of links) expect(link.href).toMatch(allowed);
  });

  it('points every screen slide at a bundled image', () => {
    for (const slide of SCREENS.slides) expect(slide.src).toMatch(/^\/screens\/.+\.webp$/);
  });
});
