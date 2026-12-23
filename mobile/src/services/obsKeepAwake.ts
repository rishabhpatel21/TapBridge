/**
 * Counts who wants the screen kept on. Switching the option off and on quickly makes two holds
 * overlap, and the first one's late activation must not switch the second one off.
 */
export type KeepAwakeHolders = {
  acquire: () => void;
  /** Gives one hold back. True when nobody holds the screen any more, so it may be released. */
  release: () => boolean;
  isIdle: () => boolean;
};

export const createKeepAwakeHolders = (): KeepAwakeHolders => {
  let count = 0;
  return {
    acquire: () => {
      count += 1;
    },
    release: () => {
      count = Math.max(0, count - 1);
      return count === 0;
    },
    isIdle: () => count === 0
  };
};
