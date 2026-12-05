// Helpers for TV Casting (Web Presentation API network scan, Pop-out TV Window, Fullscreen, Screen Wake Lock, Haptics)

interface PresentationConnection {
  state: string;
  terminate: () => void;
}

interface PresentationRequestCtor {
  new (urls: string[]): {
    start: () => Promise<PresentationConnection>;
    getAvailability?: () => Promise<{ value: boolean }>;
  };
}

let activePresentation: PresentationConnection | null = null;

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

/**
 * Triggers the browser's native local-network Cast device scanner (Chromecast, Google TV,
 * Android TV, and Cast-compatible Smart TVs on the Wi-Fi network) via the Web Presentation API.
 */
export async function scanNetworkAndCast(roomCode: string): Promise<{
  connected: boolean;
  message: string;
}> {
  if (!supportsPresentationApi()) {
    throw new Error(
      'Your current browser does not support direct network Cast scanning (supported in Chrome on Android/Desktop and Edge). Use AirPlay/Screen Mirror or open the TV code on your Smart TV browser below.'
    );
  }

  const tvUrl = buildRouteUrl(`/tv/${roomCode}`);
  const PresentationRequest = (window as unknown as { PresentationRequest: PresentationRequestCtor })
    .PresentationRequest;
  const request = new PresentationRequest([tvUrl]);

  try {
    activePresentation = await request.start();
    return {
      connected: true,
      message: 'Casting TV Board to your selected Smart TV!',
    };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'AbortError' || errName === 'NotAllowedError') {
      throw new Error('TV selection canceled.');
    }
    if (errName === 'NotFoundError') {
      throw new Error(
        'No Cast-compatible Smart TVs found on your Wi-Fi network. Make sure your phone and TV are on the same Wi-Fi, or open the TV code directly on your TV browser.'
      );
    }
    throw new Error('Could not start network Cast scan. Try opening the TV link on your Smart TV or mirroring your screen.');
  }
}

export function stopNetworkCast(): void {
  try {
    activePresentation?.terminate();
  } catch {
    // ignore
  }
  activePresentation = null;
}

export function openTvWindow(roomCode: string): void {
  const tvUrl = buildRouteUrl(`/tv/${roomCode}`);
  const win = window.open(
    tvUrl,
    `jeopardy-tv-${roomCode}`,
    'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no'
  );
  if (!win) {
    throw new Error('Pop-up blocked — allow pop-ups or copy the TV Board link below.');
  }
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
      // ignore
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
      // ignore
    }
  }
}
