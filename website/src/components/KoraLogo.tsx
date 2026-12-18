import { useId, type CSSProperties } from 'react';

interface KoraLogoProps {
  size?: number;
  isLoading?: boolean;
  speed?: number;
  className?: string;
}

export function KoraLogo({
  size = 28,
  isLoading = false,
  speed = 1.0,
  className = '',
}: KoraLogoProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `kora-disc-${uid}`;
  const gradId = `kora-scan-${uid}`;

  const style: CSSProperties = {
    width: `${size}px`,
    height: `${size}px`,
    '--speed': speed,
  } as CSSProperties;

  return (
    <div
      className={`kora-loader ${isLoading ? 'is-loading' : 'is-static'} ${className}`.trim()}
      style={style}
    >
      <svg
        viewBox="0 0 200 200"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Kora AI Logo"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="100" cy="100" r="56" />
          </clipPath>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="50%" stopColor="#93C5FD" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect
          className="kora-squircle"
          x="8"
          y="8"
          width="184"
          height="184"
          rx="48"
          ry="48"
        />
        <g clipPath={`url(#${clipId})`}>
          {Array.from({ length: 11 }, (_, i) => (
            <rect
              key={i}
              className="kora-stripe"
              style={{ '--i': i } as CSSProperties}
              x="40"
              y={(46.0 + i * 10.2).toFixed(1)}
              width="120"
              height="5.4"
              fill="#FFFFFF"
            />
          ))}
          <rect
            className="kora-scanline-overlay"
            x="40"
            y="20"
            width="120"
            height="34"
            fill={`url(#${gradId})`}
          />
        </g>
        <g
          className="kora-k-group"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path
            d="M 82 67 L 82 133 M 120 69 L 85 100 L 120 131"
            stroke="#0B0B0B"
            strokeWidth="25"
          />
          <path
            d="M 82 67 L 82 133 M 120 69 L 85 100 L 120 131"
            stroke="#FFFFFF"
            strokeWidth="12.5"
          />
        </g>
      </svg>
    </div>
  );
}
