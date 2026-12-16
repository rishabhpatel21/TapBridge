import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAQ } from './faq';
import { FEATURES } from './features';
import { HOW_IT_WORKS, SCREEN_COUNTS } from './howItWorks';
import { FOOTER_COLUMNS, NAV_LINKS } from './navigation';
import { lightVariant } from '../lib/screens';
import { SCREENS } from './screens';

const PUBLIC_DIR = join(__dirname, '..', '..', 'public');
const bundled = (src: string) => existsSync(join(PUBLIC_DIR, src));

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

  it('ships a dark and a light image for every screen slide', () => {
    for (const slide of SCREENS.slides) {
      expect(bundled(slide.src), slide.src).toBe(true);
      expect(bundled(lightVariant(slide.src)), lightVariant(slide.src)).toBe(true);
    }
  });

  it('keeps screen slide captions unique', () => {
    const captions = SCREENS.slides.map((slide) => slide.caption);
    expect(new Set(captions).size).toBe(captions.length);
  });
});

describe('how it works steps', () => {
  const { steps } = HOW_IT_WORKS;

  it('has at least one screen per step, each with a dark and a light image', () => {
    for (const step of steps) {
      expect(step.screens.length).toBeGreaterThan(0);
      for (const screen of step.screens) {
        expect(screen.alt.length).toBeGreaterThan(10);
        expect(bundled(screen.src), screen.src).toBe(true);
        expect(bundled(lightVariant(screen.src)), lightVariant(screen.src)).toBe(true);
      }
    }
  });

  it('keeps screen captions unique within a step, for the progress dots', () => {
    for (const step of steps) {
      const captions = step.screens.map((screen) => screen.caption);
      expect(new Set(captions).size).toBe(captions.length);
    }
  });

  it('reports the screen count of each step', () => {
    expect(SCREEN_COUNTS).toEqual(steps.map((step) => step.screens.length));
  });

  it('shows a companion card only on a screen the step has', () => {
    for (const step of steps) {
      const at = step.companion?.appearsAtScreen ?? 0;
      if (step.companion) expect(at).toBeLessThan(step.screens.length);
    }
  });

  it('covers the manual pairing fallback in the pair step', () => {
    expect(steps[0]?.note).toMatch(/manual/i);
  });
});
