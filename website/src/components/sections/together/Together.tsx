'use client';

import Image from 'next/image';
import { useEffect, useRef, type CSSProperties } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { TOGETHER } from '@/content/together';
import { FINAL_SCENE, pinnedProgress, sceneState, type SceneState } from '@/lib/together';
import styles from './Together.module.css';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const LAUNCHED_TILE_INDEX = TOGETHER.tiles.findIndex(
  (tile) => tile.label === TOGETHER.launched.label
);

const INITIAL_STYLE = { '--p': FINAL_SCENE.converge } as CSSProperties;

/** Writes the scene state straight to the DOM so scrolling never re-renders React. */
function paintScene(stage: HTMLElement, state: SceneState) {
  stage.style.setProperty('--p', state.converge.toFixed(3));
  stage.dataset.tap = String(state.tap);
  stage.dataset.link = String(state.link);
  stage.dataset.open = String(state.open);
}

/**
 * Phone, PC and iPad that slide together as you scroll, then play one launch: the phone taps a
 * tile, a signal runs to the other screens, and the app opens on the PC.
 */
export function Together() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;
    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = section.getBoundingClientRect();
      paintScene(stage, sceneState(pinnedProgress(rect.top, rect.height, window.innerHeight)));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <section
      id={TOGETHER.id}
      ref={sectionRef}
      className={styles.section}
      aria-labelledby="together-title"
    >
      <div className={styles.pin}>
        <header className={styles.heading}>
          <p className={styles.eyebrow}>{TOGETHER.eyebrow}</p>
          <h2 id="together-title" className={styles.title}>
            {TOGETHER.title}
          </h2>
          <p className={styles.description}>{TOGETHER.description}</p>
        </header>

        <div
          ref={stageRef}
          className={styles.stage}
          style={INITIAL_STYLE}
          data-tap="true"
          data-link="true"
          data-open="true"
        >
          <svg className={styles.lines} viewBox="0 0 100 52" aria-hidden="true">
            <path className={styles.line} pathLength={1} d="M14 30 C 14 8, 40 2, 50 16" />
            <path className={styles.line} pathLength={1} d="M14 33 C 24 54, 66 54, 80 38" />
          </svg>

          <div className={`${styles.device} ${styles.laptop}`}>
            <div className={styles.lid}>
              <Image
                src="/screens/desktop-pair-dark.webp"
                alt="The TapBridge desktop app on a laptop"
                width={1024}
                height={640}
                sizes="(max-width: 700px) 84vw, 640px"
                className={`${styles.shot} ${styles.shotDark}`}
              />
              <Image
                src="/screens/desktop-pair-light.webp"
                alt=""
                aria-hidden="true"
                width={1024}
                height={640}
                sizes="(max-width: 700px) 84vw, 640px"
                className={`${styles.shot} ${styles.shotLight}`}
              />
              <div className={styles.appWindow} aria-hidden="true">
                <div className={styles.windowBar}>
                  <span />
                  <span />
                  <span />
                </div>
                <div className={styles.windowBody}>
                  <span className={styles.appMark}>{TOGETHER.launched.letter}</span>
                  <strong>{TOGETHER.launched.label}</strong>
                  <span className={styles.equalizer}>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              </div>
            </div>
            <div className={styles.base} aria-hidden="true" />
          </div>

          <div className={`${styles.device} ${styles.phone}`}>
            <PhoneFrame src="/screens/home.webp" alt="The TapBridge phone app home screen" />
            <span className={styles.tapSpot} aria-hidden="true">
              <span className={styles.ripple} />
            </span>
            <span className={styles.toast} aria-hidden="true">
              <span className={styles.check}>✓</span>
              {TOGETHER.toast}
            </span>
          </div>

          <div
            className={`${styles.device} ${styles.ipad}`}
            role="img"
            aria-label="The TapBridge app on an iPad"
          >
            <div className={styles.ipadBody} aria-hidden="true">
              <aside className={styles.side}>
                <span className={styles.sideStatus}>
                  <i />
                  {TOGETHER.pcName}
                </span>
                {TOGETHER.tabs.map((tab, index) => (
                  <span key={tab} className={index === 0 ? styles.tabOn : styles.tab}>
                    {tab}
                  </span>
                ))}
                <span className={styles.ipadChip}>Playing on {TOGETHER.pcName}</span>
              </aside>
              <div className={styles.tileGrid}>
                {TOGETHER.tiles.map((tile, index) => (
                  <span
                    key={`${tile.label}`}
                    className={index === LAUNCHED_TILE_INDEX ? styles.tileHot : styles.tile}
                  >
                    <b>{tile.letter}</b>
                    {tile.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <ul className={styles.captions}>
          {TOGETHER.devices.map((device) => (
            <li key={device.name}>
              <strong>{device.name}</strong>
              <span>{device.caption}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
