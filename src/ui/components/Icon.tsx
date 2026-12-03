import React from 'react';

export type IconName =
  | 'book'
  | 'books'
  | 'cards'
  | 'notes'
  | 'settings'
  | 'search'
  | 'plus'
  | 'more'
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'close'
  | 'translate'
  | 'sparkles'
  | 'bookmark'
  | 'list'
  | 'type'
  | 'volume'
  | 'sun'
  | 'moon'
  | 'cloud'
  | 'check'
  | 'trash'
  | 'download'
  | 'upload'
  | 'refresh'
  | 'play'
  | 'grid'
  | 'rows'
  | 'star'
  | 'edit'
  | 'copy'
  | 'external'
  | 'chevron-right'
  | 'panel'
  | 'info'
  | 'languages'
  | 'target'
  | 'folder'
  | 'wifi'
  | 'eye'
  | 'clock';

const PATHS: Record<IconName, string> = {
  book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z M4 18.5A2.5 2.5 0 0 1 6.5 16H19',
  books: 'M4 4h5v16H4z M10 4h4v16h-4z M15.2 5.2l4.2-1 3.6 15.4-4.2 1z',
  cards: 'M3 8.5A2.5 2.5 0 0 1 5.5 6h9A2.5 2.5 0 0 1 17 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 17.5z M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17',
  notes: 'M5 3h9l5 5v13H5z M14 3v5h5 M8 13h8 M8 17h5',
  settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.09a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z M21 21l-4.35-4.35',
  plus: 'M12 5v14 M5 12h14',
  more: 'M12 6.5h.01 M12 12h.01 M12 17.5h.01',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 6l6 6-6 6',
  up: 'M18 15l-6-6-6 6',
  down: 'M6 9l6 6 6-6',
  close: 'M18 6L6 18 M6 6l12 12',
  translate: 'M4 5h10 M9 3v2 M6.5 5c0 5-2 8-4 9 M4.5 9.5c1 2.5 3 4.5 6 5.5 M13 19l4-10 4 10 M14.5 16h5',
  sparkles: 'M12 3l1.6 4.6L18 9.2l-4.4 1.6L12 15.4l-1.6-4.6L6 9.2l4.4-1.6L12 3Z M18.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z M5.5 14.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6.6-1.6Z',
  bookmark: 'M6 3h12v18l-6-4.5L6 21V3Z',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3.5 6h.01 M3.5 12h.01 M3.5 18h.01',
  type: 'M4 6V4h16v2 M12 4v16 M8 20h8',
  volume: 'M11 5L6 9H3v6h3l5 4V5Z M15.5 8.5a5 5 0 0 1 0 7 M18.5 5.5a9 9 0 0 1 0 13',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  cloud: 'M18 18a4 4 0 0 0 .6-7.96A6 6 0 0 0 7 9.5 4.25 4.25 0 0 0 7.5 18H18Z M12 12v6 M9.5 14.5L12 12l2.5 2.5',
  check: 'M20 6L9 17l-5-5',
  trash: 'M3 6h18 M8 6V4h8v2 M6 6l1 15h10l1-15 M10 11v6 M14 11v6',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  upload: 'M12 21V9 M7 14l5-5 5 5 M4 3h16',
  refresh: 'M21 12a9 9 0 1 1-3.2-6.9 M21 3v6h-6',
  play: 'M7 4l13 8-13 8V4Z',
  grid: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  rows: 'M4 5h16 M4 12h16 M4 19h16',
  star: 'M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9L12 3Z',
  edit: 'M4 20h4l10.5-10.5a2.8 2.8 0 0 0-4-4L4 16v4Z M13.5 6.5l4 4',
  copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
  external: 'M14 4h6v6 M20 4l-9 9 M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5',
  'chevron-right': 'M9 6l6 6-6 6',
  panel: 'M3 5h18v14H3z M15 5v14',
  info: 'M12 16v-5 M12 8h.01 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  languages: 'M3 5h9 M7.5 3v2 M5 5c0 4.5-1.8 7-3.5 8 M3.2 8.6c.9 2.2 2.6 4 5.3 5 M12 20l4-9 4 9 M13.6 17h4.8',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  folder: 'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6.5Z',
  wifi: 'M5 12.5a10 10 0 0 1 14 0 M8 16a6 6 0 0 1 8 0 M12 19.5h.01 M2 9a15 15 0 0 1 20 0',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2',
};

interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  filled?: boolean;
}

export function Icon({ name, size = 20, strokeWidth = 1.6, filled, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" fill="none" aria-hidden="true">
      <rect x="0" y="0" width="512" height="512" rx="112" fill="#131F2A" />
      <g fill="#CFA24B">
        <path d="M256 96 L300 166 Q304 175 294 177 L269 183 Q259 186 256 200 Q253 186 243 183 L218 177 Q208 175 212 166 Z" />
        <path d="M205 196 L189 244 Q186 253 195 255 L237 265 Q249 269 256 247 Q263 269 275 265 L317 255 Q326 253 323 244 L307 196 Q305 190 297 193 L269 204 Q260 208 256 224 Q252 208 243 204 L215 193 Q207 190 205 196 Z" />
        <path d="M177 270 L158 326 Q155 335 164 337 L224 351 Q244 357 256 325 Q268 357 288 351 L348 337 Q357 335 354 326 L335 270 Q333 264 325 267 L273 286 Q262 291 256 309 Q250 291 239 286 L187 267 Q179 264 177 270 Z" />
        <path d="M149 344 L127 402 Q124 411 133 413 L216 431 Q242 437 256 399 Q270 437 296 431 L379 413 Q388 411 385 402 L363 344 Q361 338 353 341 L282 368 Q264 375 256 391 Q248 375 230 368 L159 341 Q151 338 149 344 Z" />
        <path d="M122 410 Q256 362 390 410 L390 425 Q256 382 122 425 Z" />
        <path d="M92 438 Q256 388 420 438 L420 458 Q256 412 92 458 Z" />
      </g>
    </svg>
  );
}
