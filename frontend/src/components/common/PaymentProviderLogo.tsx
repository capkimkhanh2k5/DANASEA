import type { PaymentProviderType } from "../../types/order";

interface PaymentProviderLogoProps {
  provider: PaymentProviderType;
  size?: "sm" | "md";
  className?: string;
}

const PROVIDER_ASSETS: Partial<
  Record<
    PaymentProviderType,
    { src: string; alt: string; smClass: string; mdClass: string }
  >
> = {
  VNPAY: {
    src: "/images/payments/vnpay.svg",
    alt: "VNPAY",
    smClass: "h-[20px]",
    mdClass: "h-[26px]",
  },
  PAYPAL: {
    src: "/images/payments/paypal.svg",
    alt: "PayPal",
    smClass: "h-[16px]",
    mdClass: "h-[21px]",
  },
  PAYOS: {
    src: "/images/payments/payos.svg",
    alt: "payOS",
    smClass: "h-[24px]",
    mdClass: "h-[32px]",
  },
  ZALOPAY: {
    src: "/images/payments/zalopay.svg",
    alt: "ZaloPay",
    smClass: "h-[15px]",
    mdClass: "h-[18px]",
  },
};

const PROVIDER_LABELS: Partial<Record<PaymentProviderType, string>> = {
  VNPAY: "VNPAY",
  PAYPAL: "PayPal",
  PAYOS: "payOS",
  ZALOPAY: "ZaloPay",
  MOMO: "MoMo",
  SEPAY: "SePay",
};

const BOX_CLASSES: Record<"sm" | "md", string> = {
  sm: "w-[88px] h-8 px-2",
  md: "w-[120px] h-10 px-2.5",
};

export function PaymentProviderLogo({
  provider,
  size = "sm",
  className = "",
}: PaymentProviderLogoProps) {
  const box = BOX_CLASSES[size];
  const asset = PROVIDER_ASSETS[provider];
  const label = PROVIDER_LABELS[provider] ?? provider;
  const imgSizeClass = asset
    ? size === "md"
      ? asset.mdClass
      : asset.smClass
    : "";

  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg bg-white border border-slate-200/90 shrink-0 ${box} ${className}`.trim()}
    >
      {asset ? (
        <img
          src={asset.src}
          alt={asset.alt}
          loading="lazy"
          decoding="async"
          className={`w-auto max-w-full object-contain ${imgSizeClass}`}
        />
      ) : (
        <span className="text-xs font-extrabold tracking-tight text-slate-900">
          {label}
        </span>
      )}
    </span>
  );
}
