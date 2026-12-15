import { ImageResponse } from 'next/og';
import { SITE_NAME } from '@/config/site';

export const alt = 'TapBridge: open any app on your PC from your phone';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const MINT = '#dbfac4';
const INK = '#080808';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 72,
        background: `radial-gradient(circle at 80% 20%, #1f3a14 0%, ${INK} 60%)`,
        color: '#faf9f5'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 18,
            background: MINT,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <div style={{ width: 22, height: 36, borderRadius: 7, border: `4px solid ${INK}` }} />
        </div>
        <div style={{ fontSize: 36, fontWeight: 600 }}>{SITE_NAME}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 88, fontWeight: 700, lineHeight: 1.05 }}>Tap your phone.</div>
        <div style={{ fontSize: 88, fontWeight: 700, lineHeight: 1.05, color: MINT }}>
          Your PC does the rest.
        </div>
      </div>
      <div style={{ fontSize: 30, opacity: 0.7 }}>
        Private, on your Wi-Fi, no account. Windows, macOS and Linux.
      </div>
    </div>,
    { ...size }
  );
}
