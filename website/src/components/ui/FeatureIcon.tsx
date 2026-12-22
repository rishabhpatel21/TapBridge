import type { FeatureIcon as IconName } from '@/content/features';

const PATHS: Record<IconName, string> = {
  apps: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  shield: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6zM9 12l2 2 4-4',
  pcs: 'M3 5h13v9H3zM8 18h3M9.5 14v4M19 8h2v10h-6',
  pages: 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h3',
  theme: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  approve: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9',
  feedback: 'M13 2L4 14h7l-1 8 9-12h-7z',
  network: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01',
  controls: 'M7 5l9 7-9 7zM20 5v14',
  discovery:
    'M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14',
  logs: 'M4 6h16M4 11h16M4 16h9M4 21h6',
  scenes: 'M4 6h10v6H4zM10 12h10v6H10z',
  landscape: 'M3 7h18v10H3zM18 12h.01'
};

export function FeatureIcon({ name }: { name: IconName }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
