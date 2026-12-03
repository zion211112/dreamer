/**
 * Partner marks for the landing strip.
 *
 * The supplied Benben Systems file is cream-on-transparent, built for dark
 * surfaces; on paper it disappears. The prism geometry is kept exactly and the
 * mark inherits page ink, so it sits in the editorial grid instead of on top of it.
 */
export function BenbenSystemsLogo({ solo = false }: { solo?: boolean }) {
  return (
    <span className={`partner-logo${solo ? ' partner-logo-solo' : ''}`} aria-label="Benben Systems">
      <svg width={solo ? 25 : 19} height={solo ? 27 : 21} viewBox="0 0 26 28" fill="none" aria-hidden="true">
        <path d="M13 2L24 14L13 26L2 14L13 2Z" stroke="currentColor" strokeWidth="2.6" />
        <path d="M13 2L24 14L13 17.5V2Z" fill="#D6B26E" />
      </svg>
      <span className="partner-word">
        Benben <span className="partner-word-thin">Systems</span>
      </span>
    </span>
  );
}

/**
 * Kemet Commons — shared centre.
 *
 * Geometry is the supplied lockup's; the palette and the wordmark are set apart
 * from Benben on purpose: patina star, mono caps instead of the serif.
 */
export function KemetCommonsLogo() {
  return (
    <span className="kemet-logo" aria-label="Kemet Commons">
      <svg width={27} height={27} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M16 1L21 6L16 11L11 6Z" fill="var(--lp-kemet, #8faea6)" />
        <path d="M6 11L11 16L6 21L1 16Z" fill="currentColor" fillOpacity="0.86" />
        <path d="M26 11L31 16L26 21L21 16Z" fill="currentColor" fillOpacity="0.86" />
        <path d="M16 21L21 26L16 31L11 26Z" fill="currentColor" fillOpacity="0.46" />
        <path
          d="M11 16H21M16 11V21"
          stroke="var(--lp-kemet, #8faea6)"
          strokeOpacity="0.5"
          strokeWidth="1.4"
        />
      </svg>
      <span className="kemet-word">
        Kemet <span className="kemet-word-thin">Commons</span>
      </span>
    </span>
  );
}
