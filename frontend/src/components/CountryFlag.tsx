import React from 'react';
import { flagUrl, countryName, toAlpha2 } from '../lib/country';

/**
 * Renders a country flag as an <img> (flagcdn.com). Emoji flags are avoided
 * because Windows/Chrome renders them as two letters. Falls back to the ISO
 * code text when the country can't be resolved to a flag.
 */
export function CountryFlag({
  country,
  width = 24,
  showName = false,
  className = '',
}: {
  country?: string | null;
  width?: 20 | 24 | 40 | 80;
  showName?: boolean;
  className?: string;
}) {
  const src = flagUrl(country, width);
  const name = countryName(country);
  const code = toAlpha2(country);

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {src ? (
        <img
          src={src}
          alt={name || code || 'flag'}
          width={width}
          className="inline-block rounded-[2px] object-cover align-middle"
          loading="lazy"
        />
      ) : (
        code && <span className="font-mono text-[10px] opacity-70">{code}</span>
      )}
      {showName && name && <span>{name}</span>}
    </span>
  );
}
