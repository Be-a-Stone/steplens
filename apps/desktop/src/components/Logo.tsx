import logoUrl from "../assets/logo.png";

type Props = { size?: number; className?: string };

/// 产品主 Logo：来自仓库最新品牌资源 `apps/landing/assets/icon-animal.png`（动物形象）。
export default function Logo({ size = 28, className }: Props) {
  return (
    <img
      className={className}
      src={logoUrl}
      width={size}
      height={size}
      alt="StepLens"
      draggable={false}
      style={{
        display: "block",
        flex: "0 0 auto",
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.22),
        objectFit: "cover",
        background: "#ffffff",
      }}
    />
  );
}
