/**
 * Conduit logo: two solid circles linked by a thick C-shaped band (connection + flow),
 * then "conduit" in a rounded lowercase geometric sans. Flat, black, no effects.
 */
export function Logo({ height = 24 }: { height?: number }) {
  return (
    <svg viewBox="0 0 232 64" style={{ height }} role="img" aria-label="conduit" className="block text-taupe">
      {/* C-shaped band: from upper-right, around the left, to lower-right */}
      <path d="M 44.86 16.68 A 20 20 0 1 0 44.86 47.32" fill="none" stroke="currentColor" strokeWidth={10} />
      <circle cx="44.86" cy="16.68" r="9" fill="currentColor" />
      <circle cx="44.86" cy="47.32" r="9" fill="currentColor" />
      <text x="70" y="45" fill="currentColor" fontFamily="Quicksand, Geist, sans-serif" fontWeight={700} fontSize={42} letterSpacing={-0.5}>
        conduit
      </text>
    </svg>
  );
}
