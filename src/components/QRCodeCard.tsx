import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QRCodeCardProps {
  url: string;
  size?: number;
  caption?: string;
}

export function QRCodeCard({ url, size = 200, caption = 'Scan with phone camera' }: QRCodeCardProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 1,
      color: {
        dark: '#081533',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((res) => {
        if (active) setDataUrl(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url, size]);

  return (
    <div className="qr-card">
      {dataUrl ? (
        <img src={dataUrl} alt={`QR code for ${url}`} width={size} height={size} />
      ) : (
        <div style={{ width: size, height: size, background: '#eef2f9', borderRadius: 6 }} />
      )}
      {caption && <span className="qr-caption">{caption}</span>}
    </div>
  );
}
