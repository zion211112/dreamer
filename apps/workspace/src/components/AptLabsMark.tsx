/**
 * APT-LABS mark — "Keystone Bridge" (04).
 * Cream pillars (hands / fabrication and capital / industry) locked by a gold
 * keystone. Rendered inline so it inherits crisp scaling and needs no asset load.
 */
export function AptLabsMark({ size = 24, title = 'APT-LABS' }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      shapeRendering="geometricPrecision"
    >
      <rect width="256" height="256" rx="28" fill="#0B0D0C" />
      <path d="M54 198V110L98 66V198H54Z" fill="#F2EFE9" />
      <path d="M202 198V110L158 66V198H202Z" fill="#F2EFE9" />
      <path d="M106 54H150L140 132H116L106 54Z" fill="#D6B26E" />
      <rect x="108" y="154" width="40" height="14" fill="#D6B26E" />
      <rect x="122" y="180" width="12" height="18" fill="#F2EFE9" fillOpacity="0.4" />
    </svg>
  );
}
