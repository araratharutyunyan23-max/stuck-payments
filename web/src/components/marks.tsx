/** The end of an arrow that has reached the left lane. */
export function ArrowHead() {
  return (
    <svg aria-hidden="true" viewBox="0 0 10 14" className="-me-0.5 h-3.5 w-2.5 shrink-0" fill="currentColor">
      <path d="M10 1 0 7l10 6z" />
    </svg>
  );
}

/** The end of an arrow that has not. */
export function BrokenEnd() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 16"
      className="-me-0.5 h-4 w-3 shrink-0"
      fill="none"
      stroke="currentColor"
    >
      <path d="M5 1 2 6l5 3-3 6M12 8H7" strokeWidth="2" />
    </svg>
  );
}

/** Uneven teeth where the paper was torn off. The pattern repeats, the paper may have any width. */
export function TornEdge() {
  return (
    <svg aria-hidden="true" className="paper-edge">
      <pattern id="torn-edge" width="104" height="8" patternUnits="userSpaceOnUse">
        <path d="M0 0V4L5 7 11 3 16 6 23 2 29 7 35 4 40 6 47 1 53 7 58 4 64 6 70 1 77 6 82 4 88 7 94 2 99 6 104 4V0Z" />
      </pattern>
      <rect width="100%" height="8" fill="url(#torn-edge)" />
    </svg>
  );
}

/** Rubber does not touch the paper everywhere. */
export function StampInk() {
  return (
    <svg aria-hidden="true" className="absolute size-0">
      <filter id="stamp-ink" x="-10%" y="-25%" width="120%" height="150%">
        <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="3" seed="8" result="noise" />
        <feColorMatrix
          in="noise"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.2"
          result="contact"
        />
        <feComposite in="SourceGraphic" in2="contact" operator="in" />
      </filter>
    </svg>
  );
}
