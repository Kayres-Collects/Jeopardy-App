import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QRCodeCardProps {
  url: string;
  size?: number;
  caption?: string;
  fluid?: boolean;
}

export function QRCodeCard({
  url,
  size = 200,
  caption = 'Scan with phone camera',
  fluid = false,
}: QRCodeCardProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: Math.max(size * 2, 480),
      margin: 2, // Generous white quiet zone for reliable across-the-room TV camera scanning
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
    <div className={`qr-card ${fluid ? 'qr-card-fluid' : ''}`}>
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={`QR code for ${url}`}
          width={fluid ? undefined : size}
          height={fluid ? undefined : size}
          className={fluid ? 'qr-img-fluid' : undefined}
        />
      ) : (
        <div
          className={fluid ? 'qr-img-fluid' : undefined}
          style={fluid ? { background: '#eef2f9', borderRadius: 6 } : { width: size, height: size, background: '#eef2f9', borderRadius: 6 }}
        />
      )}
      {caption && <span className="qr-caption">{caption}</span>}
    </div>
  );
}
