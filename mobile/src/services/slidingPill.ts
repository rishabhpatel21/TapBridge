export type TabLayout = { x: number; width: number };
export type PillTarget = { x: number; width: number };

/** The slot the pill sits in for the active key, or null until that tab has been measured. */
export const pillTarget = (
  layouts: Readonly<Record<string, TabLayout | undefined>>,
  activeKey: string | null
): PillTarget | null => {
  if (activeKey === null) return null;
  const layout = layouts[activeKey];
  if (!layout || !Number.isFinite(layout.x) || !Number.isFinite(layout.width)) return null;
  if (layout.width <= 0) return null;
  return { x: layout.x, width: layout.width };
};

/** Equal halves of a switch: the slot of option `index` out of `count` in a track `trackWidth` wide. */
export const equalSlot = (index: number, count: number, trackWidth: number): PillTarget | null => {
  if (count <= 0 || trackWidth <= 0 || index < 0 || index >= count) return null;
  const width = trackWidth / count;
  return { x: width * index, width };
};
