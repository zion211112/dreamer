/**
 * Partner marks for the landing strip.
 *
 * The supplied Benben Systems file is cream-on-transparent, built for dark
 * surfaces; on paper it disappears. The prism geometry is kept exactly and the
 * mark inherits page ink, so it sits in the editorial grid instead of on top of it.
 */
export function BenbenSystemsLogo() {
  return (
    <span className="partner-logo" aria-label="Benben Systems">
      <svg width="19" height="21" viewBox="0 0 26 28" fill="none" aria-hidden="true">
        <path d="M13 2L24 14L13 26L2 14L13 2Z" stroke="currentColor" strokeWidth="2.6" />
        <path d="M13 2L24 14L13 17.5V2Z" fill="#D6B26E" />
      </svg>
      <span className="partner-word">
        Benben <span className="partner-word-thin">Systems</span>
      </span>
    </span>
  );
}
