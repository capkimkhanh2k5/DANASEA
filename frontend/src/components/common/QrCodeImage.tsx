import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode } from 'lucide-react';

interface QrCodeImageProps {
  value: string;
  size?: number;
  alt: string;
  className?: string;
}

/**
 * Generates a check-in QR code PNG data URL strictly on the client using `qrcode`,
 * avoiding transmitting signed HMAC check-in tokens to third-party QR image hosts.
 */
export function QrCodeImage({ value, size = 280, alt, className = 'w-56 h-56 object-contain' }: QrCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setDataUrl('');
      setFailed(true);
      return;
    }
    setFailed(false);
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`${className} flex flex-col items-center justify-center bg-slate-50 text-slate-400 rounded-lg border border-slate-200 p-4 text-center`}
      >
        <QrCode className="w-8 h-8 mb-1.5" />
        <span className="text-[11px] font-medium text-slate-500">QR</span>
      </div>
    );
  }

  if (!dataUrl) {
    return <div className={`${className} bg-slate-100 rounded-lg`} aria-hidden="true" />;
  }

  return <img src={dataUrl} alt={alt} width={size} height={size} className={className} />;
}
