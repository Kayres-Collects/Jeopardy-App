// Helpers for TV Casting (Web Presentation API, Pop-out TV Window, Fullscreen, Screen Wake Lock)

interface PresentationRequestCtor {
  new (urls: string[]): {
    start: () => Promise<{
      state: string;
      terminate: () => void;
    }>;
  };
}

export function getAppBaseUrl(): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}`;
}

export function buildRouteUrl(hashPath: string): string {
  const clean = hashPath.startsWith('#') ? hashPath : `#${hashPath.startsWith('/') ? '' : '/'}${hashPath}`;
  return `${getAppBaseUrl()}${clean}`;
}

export function supportsPresentationApi(): boolean {
  return typeof window !== 'undefined' && 'PresentationRequest' in window;
}

export async function castTvDisplay(roomCode: string): Promise<{
  method: 'presentation' | 'popup';
  message: string;
}> {
  const tvUrl = buildRouteUrl(`/tv/${roomCode}`);

  // Try native Web Presentation API (Chromecast / external display casting in Chrome/Edge)
  if (supportsPresentationApi()) {
    try {
      const PresentationRequest = (window as unknown as { PresentationRequest: PresentationRequestCtor })
        .PresentationRequest;
      const request = new PresentationRequest([tvUrl]);
      await request.start();
      return {
        method: 'presentation',
        message: 'Casting TV Board to your external display!',
      };
    } catch (err) {
      // User canceled or no Cast device discovered — gracefully fall back to a dedicated TV window
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'AbortError') {
        throw new Error('Cast dialog closed.');
      }
    }
  }

  // Fallback: Open a dedicated clean TV window suitable for HDMI / AirPlay / Chromecast Tab Cast
  const win = window.open(
    tvUrl,
    `jeopardy-tv-${roomCode}`,
    'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no'
  );
  if (!win) {
    throw new Error('Pop-up blocked — copy the TV Board link or allow pop-ups to open the TV window.');
  }
  return {
    method: 'popup',
    message: 'Opened TV Board window — drag to your TV display or use Chrome Cast Tab / AirPlay!',
  };
}

export async function toggleFullscreen(element?: HTMLElement | null): Promise<boolean> {
  const target = element || document.documentElement;
  if (!document.fullscreenElement) {
    await target.requestFullscreen();
    return true;
  } else {
    await document.exitFullscreen();
    return false;
  }
}

export async function requestScreenWakeLock(): Promise<(() => void) | null> {
  if (!('wakeLock' in navigator)) return null;
  let sentinel: WakeLockSentinel | null = null;
  let released = false;

  const acquire = async () => {
    if (released || document.visibilityState !== 'visible') return;
    try {
      sentinel = await navigator.wakeLock.request('screen');
    } catch {
      // ignore if battery saver or browser disallows
    }
  };

  await acquire();
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      acquire();
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    released = true;
    document.removeEventListener('visibilitychange', handleVisibility);
    sentinel?.release().catch(() => {});
  };
}

export function triggerHaptic(pattern: number | number[] = 35): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported devices
    }
  }
}
