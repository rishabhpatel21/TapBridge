import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAQ } from './faq';
import { FEATURES } from './features';
import { HOW_IT_WORKS, SCREEN_SEQUENCE, screenPose, sequenceIndex } from './howItWorks';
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

  it('lists every screen once, in step order', () => {
    expect(SCREEN_SEQUENCE).toHaveLength(steps.reduce((sum, step) => sum + step.screens.length, 0));
    expect(SCREEN_SEQUENCE[0]).toMatchObject({ stepIndex: 0, screenIndex: 0 });
    expect(SCREEN_SEQUENCE[SCREEN_SEQUENCE.length - 1]?.stepIndex).toBe(steps.length - 1);
  });

  it('maps a step and screen to its position in the sequence', () => {
    expect(sequenceIndex(0, 0)).toBe(0);
    expect(sequenceIndex(1, 0)).toBe(steps[0]!.screens.length);
    expect(sequenceIndex(9, 9)).toBe(0);
  });

  it('turns the opposite way on every other screen', () => {
    const pose = steps[0]!.pose;
    expect(screenPose(pose, 0).yaw).toBe(pose.yaw);
    expect(screenPose(pose, 1).yaw).toBe(-pose.yaw);
    expect(screenPose(pose, 1).pitch).toBe(pose.pitch);
  });

  it('shows a companion card only on a screen the step has', () => {
    for (const step of steps) {
      const at = step.companion?.appearsAtScreen ?? 0;
      if (step.companion) expect(at).toBeLessThan(step.screens.length);
    }
  });

  it('covers the type-a-code pairing fallback in the pair step', () => {
    expect(steps[0]?.note).toMatch(/can.t scan/i);
  });
});
