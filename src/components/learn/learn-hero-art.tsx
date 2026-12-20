// Decorative hero art for the Learn page: a seat slides in, a play button gets pressed, a progress bar fills,
// code marks drift across. Inline SVG, CSS motion only (see [data-learn-art] in globals.css). The resting
// state is the finished frame, so reduced-motion visitors see it still.
export function LearnHeroArt() {
  return (
    <svg data-learn-art viewBox="0 0 480 270" fill="none" aria-hidden="true" focusable="false">
      <g data-art-glyphs stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        <path data-art-glyph="0" d="M60 28 L44 40 L60 52" />
        <path data-art-glyph="1" d="M150 28 L166 40 L150 52" />
        <path data-art-glyph="2" d="M250 52 L262 28" />
      </g>
      <g data-art-chair stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M42 70 V206 M42 100 H76 M146 134 V206 M64 206 H42" />
        <rect x="42" y="126" width="104" height="16" rx="3" fill="#E8F94B" stroke="#E8F94B" />
      </g>
      <g data-art-frame>
        <rect x="196" y="70" width="248" height="136" rx="6" stroke="#fff" strokeWidth="6" />
        <g data-art-play>
          <circle cx="320" cy="138" r="36" fill="#E8F94B" />
          <path d="M310 120 L338 138 L310 156 Z" fill="#000" />
        </g>
      </g>
      <rect x="196" y="232" width="248" height="14" rx="7" stroke="#fff" strokeWidth="4" />
      <rect data-art-bar x="200" y="236" width="240" height="6" rx="3" fill="#E8F94B" />
    </svg>
  );
}
