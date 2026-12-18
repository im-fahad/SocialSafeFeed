/** Small inline SVG icon set (stroke icons, 16px, currentColor). Decorative unless labelled. */
import type { JSX } from 'react';

const PATHS = {
  shield: 'M8 1.5 2.5 3.5v4c0 3.2 2.3 6 5.5 7 3.2-1 5.5-3.8 5.5-7v-4L8 1.5Z M5.5 8l1.8 1.8L10.8 6.3',
  home: 'M2.5 7.5 8 3l5.5 4.5V13a.5.5 0 0 1-.5.5H10V10H6v3.5H3a.5.5 0 0 1-.5-.5V7.5Z',
  grid: 'M2.5 2.5h4.5V7H2.5zM9 2.5h4.5V7H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z',
  check: 'M3 8.5 6.3 11.8 13 5',
  ban: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM3.4 3.4l9.2 9.2',
  tag: 'M2 2h5.6l6.4 6.4-5.6 5.6L2 7.6V2Z M5 5h.01',
  clock: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM8 4.5V8l2.5 1.5',
  sliders: 'M3 4h6M12 4h1M3 12h1M7 12h6M9 2.5v3M5 10.5v3',
  lock: 'M3.5 7h9v6.5h-9zM5.5 7V5a2.5 2.5 0 0 1 5 0v2',
  plus: 'M8 3v10M3 8h10',
  x: 'M4 4l8 8M12 4l-8 8',
  external: 'M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v4h-9v-9h4',
  info: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM8 7.5v4M8 5h.01',
  alert: 'M8 2 1.5 13.5h13L8 2ZM8 6.5v3.5M8 12h.01',
  globe: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM1.5 8h13M8 1.5c1.7 1.8 2.5 4 2.5 6.5S9.7 12.7 8 14.5M8 1.5C6.3 3.3 5.5 5.5 5.5 8s.8 4.7 2.5 6.5',
  key: 'M10.5 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.4 7.6 2.5 13.5M4.5 11.5l1.5 1.5M6 10l1.5 1.5',
  download: 'M8 2.5v8M4.5 7 8 10.5 11.5 7M2.5 13.5h11',
  users: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4M11 3a2.3 2.3 0 0 1 0 4.4M12.5 9.7c1.3.5 2 1.8 2 3.8',
  timer: 'M8 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM8 6v3.5M6 1.5h4M12.2 4.3l1.1-1.1',
  report: 'M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3M5.5 12V9.5M8 12V7.5M10.5 12v-3.5',
  print: 'M4.5 6V2h7v4M4.5 11.5h-2V6h11v5.5h-2M4.5 9.5h7v4h-7z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, label, size = 16 }: { name: IconName; label?: string; size?: number }): JSX.Element {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
