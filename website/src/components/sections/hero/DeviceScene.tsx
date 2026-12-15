'use client';

import Image from 'next/image';
import { useEffect, useRef, type CSSProperties } from 'react';
import { HERO_SCENE } from '@/content/hero';
import { parallaxOffset } from '@/lib/scene';
import { Keyboard } from './Keyboard';
import styles from './DeviceScene.module.css';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
/** Scroll distance over which the layers drift apart. */
/** Share of the scene that must be visible before the sequence starts. */
const PLAY_AT_RATIO = 0.3;
const PARALLAX_SCROLL_MAX_PX = 900;
const LAUNCHED_INDEX = HERO_SCENE.ipadTiles.findIndex(
  (tile) => tile.label === HERO_SCENE.launched.label
);
const LAPTOP_SIZES = '(max-width: 700px) 92vw, 840px';
const PHONE_SIZES = '(max-width: 700px) 28vw, 200px';

const INITIAL_STYLE = { '--sy': 0 } as CSSProperties;

function Notice({ className }: { className?: string }) {
  return (
    <span className={[styles.notice, className].filter(Boolean).join(' ')} aria-hidden="true">
      <span className={styles.noticeMark}>{HERO_SCENE.launched.letter}</span>
      <span className={styles.noticeText}>
        <strong>{HERO_SCENE.notice.title}</strong>
        {HERO_SCENE.notice.body}
      </span>
    </span>
  );
}

/**
 * A laptop, phone and iPad that rise into place, then show one launch on every screen:
 * the phone taps Spotify, the PC opens it, and each screen confirms.
 */
export function DeviceScene() {
  const sceneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || window.matchMedia(REDUCED_MOTION_QUERY).matches) return;

    // Hold the scene until it is on screen, then play the sequence; replay on return.
    scene.dataset.play = 'pending';
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.intersectionRatio >= PLAY_AT_RATIO) scene.dataset.play = 'true';
        else if (entry.intersectionRatio === 0) scene.dataset.play = 'pending';
      },
      { threshold: [0, PLAY_AT_RATIO] }
    );
    observer.observe(scene);

    let frame = 0;
    const update = () => {
      frame = 0;
      scene.style.setProperty(
        '--sy',
        parallaxOffset(window.scrollY, 1, PARALLAX_SCROLL_MAX_PX).toFixed(1)
      );
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      delete scene.dataset.play;
    };
  }, []);

  return (
    <div ref={sceneRef} className={styles.scene} style={INITIAL_STYLE}>
      <div className={`${styles.slot} ${styles.slotLaptop}`}>
        <div className={`${styles.device} ${styles.laptop}`}>
          <div className={styles.lid}>
            <div className={styles.display}>
              <Image
                src="/screens/desktop-pair-dark.webp"
                alt="The TapBridge desktop app on a laptop"
                width={1024}
                height={640}
                priority
                sizes={LAPTOP_SIZES}
                className={`${styles.shot} ${styles.shotDark}`}
              />
              <Image
                src="/screens/desktop-pair-light.webp"
                alt=""
                aria-hidden="true"
                width={1024}
                height={640}
                priority
                sizes={LAPTOP_SIZES}
                className={`${styles.shot} ${styles.shotLight}`}
              />
              <span className={styles.camera} aria-hidden="true" />
              <div className={styles.appWindow} aria-hidden="true">
                <span className={styles.appMark}>{HERO_SCENE.launched.letter}</span>
                <strong>{HERO_SCENE.launched.label}</strong>
                <span className={styles.equalizer}>
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </div>
              <Notice className={styles.noticeLaptop} />
            </div>
          </div>
          <div className={styles.hinge} aria-hidden="true" />
          <div className={styles.deck} aria-hidden="true">
            <Keyboard className={styles.keys} />
            <span className={styles.trackpad} />
          </div>
        </div>
      </div>

      <div className={`${styles.slot} ${styles.slotPhone}`}>
        <div className={`${styles.device} ${styles.phone}`}>
          <div className={styles.phoneBody}>
            <div className={styles.phoneScreen}>
              <Image
                src="/screens/home.webp"
                alt="The TapBridge phone app home screen"
                width={780}
                height={1688}
                priority
                sizes={PHONE_SIZES}
                className={`${styles.phoneShot} ${styles.shotDark}`}
              />
              <Image
                src="/screens/home-light.webp"
                alt=""
                aria-hidden="true"
                width={780}
                height={1688}
                priority
                sizes={PHONE_SIZES}
                className={`${styles.phoneShot} ${styles.shotLight}`}
              />
              <span className={styles.island} aria-hidden="true" />
              <span className={styles.tapSpot} aria-hidden="true">
                <span className={styles.ripple} />
              </span>
              <Notice className={styles.noticePhone} />
            </div>
          </div>
        </div>
      </div>

      <div className={`${styles.slot} ${styles.slotIpad}`}>
        <div className={`${styles.device} ${styles.ipad}`}>
          <div className={styles.ipadBody} role="img" aria-label={HERO_SCENE.ipadLabel}>
            <span className={styles.ipadCamera} aria-hidden="true" />
            <div className={styles.ipadScreen} aria-hidden="true">
              <aside className={styles.side}>
                <span className={styles.sideStatus}>
                  <i />
                  {HERO_SCENE.pcName}
                </span>
                {HERO_SCENE.tabs.map((tab, index) => (
                  <span key={tab} className={index === 0 ? styles.tabOn : styles.tab}>
                    {tab}
                  </span>
                ))}
              </aside>
              <div className={styles.tileGrid}>
                {HERO_SCENE.ipadTiles.map((tile, index) => (
                  <span
                    key={tile.label}
                    className={index === LAUNCHED_INDEX ? styles.tileHot : styles.tile}
                  >
                    <b>{tile.letter}</b>
                    {tile.label}
                  </span>
                ))}
              </div>
              <Notice className={styles.noticeIpad} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
