type Props = { size?: number; className?: string };

/// 内联品牌标志（与仓库 assets/logo.svg 同构）。
export default function Logo({ size = 28, className }: Props) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="StepLens"
    >
      <defs>
        <linearGradient id="sl-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff7a59" />
          <stop offset="1" stopColor="#e8452c" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#sl-logo-bg)" />
      <g fill="#ffffff">
        <rect x="13" y="16" width="22" height="6" rx="3" opacity="0.98" />
        <rect x="13" y="29" width="18" height="6" rx="3" opacity="0.72" />
        <rect x="13" y="42" width="13" height="6" rx="3" opacity="0.5" />
      </g>
      <circle cx="43" cy="39" r="10.5" fill="none" stroke="#ffffff" strokeWidth="3.2" />
      <line
        x1="50.5"
        y1="46.5"
        x2="57"
        y2="53"
        stroke="#ffffff"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
    </svg>
  );
}