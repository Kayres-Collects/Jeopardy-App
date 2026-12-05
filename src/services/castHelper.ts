// Helpers for Google Cast Web Sender SDK (native Wi-Fi Chromecast/Google TV scanner),
// TV Window opening, Fullscreen, Screen Wake Lock, and Haptics.

export const CAST_NAMESPACE = 'urn:x-cast:com.jeopardylive.board';
const CAST_APP_ID_STORAGE_KEY = 'jeopardy_google_cast_app_id_v1';

// Optional default Google Cast Receiver App ID (can also be set via VITE_GOOGLE_CAST_APP_ID or in-app Cast Modal)
const ENV_CAST_APP_ID = (import.meta.env.VITE_GOOGLE_CAST_APP_ID as string | undefined)?.trim() || '';

interface CastSessionLike {
  sendMessage: (namespace: string, message: unknown) => Promise<void>;
  endSession: (stopCasting: boolean) => void;
  getCastDevice?: () => { friendlyName?: string };
}

interface CastContextLike {
  setOptions: (opts: { receiverApplicationId: string; autoJoinPolicy: string }) => void;
  requestSession: () => Promise<void>;
  getCurrentSession: () => CastSessionLike | null;
}

declare global {
  interface Window {
    __onGCastApiAvailable?: (isAvailable: boolean) => void;
    chrome?: {
      cast?: {
        AutoJoinPolicy?: { ORIGIN_SCOPED: string };
      };
    };
    cast?: {
      framework?: {
        CastContext?: {
          getInstance: () => CastContextLike;
        };
      };
    };
  }
}

let castSdkPromise: Promise<boolean> | null = null;
let configuredAppId: string | null = null;

export function getAppBaseUrl(): string {
  const { origin, pathname } = window.location;
  // Normalize trailing slash cleanly
  return pathname.endsWith('/') ? `${origin}${pathname}` : `${origin}${pathname}/`;
}

export function getCastReceiverUrl(): string {
  return `${getAppBaseUrl()}cast-receiver.html`;
}

export function buildRouteUrl(hashPath: string): string {
  const { origin, pathname } = window.location;
  const clean = hashPath.startsWith('#') ? hashPath : `#${hashPath.startsWith('/') ? '' : '/'}${hashPath}`;
  return `${origin}${pathname}${clean}`;
}

export function getSavedCastAppId(): string {
  try {
    const saved = localStorage.getItem(CAST_APP_ID_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore
  }
  return ENV_CAST_APP_ID;
}

export function saveCastAppId(appId: string): void {
  const clean = appId.trim().toUpperCase();
  if (clean) {
    localStorage.setItem(CAST_APP_ID_STORAGE_KEY, clean);
  } else {
    localStorage.removeItem(CAST_APP_ID_STORAGE_KEY);
  }
  configuredAppId = null;
}

export function loadGoogleCastSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.cast?.framework?.CastContext) return Promise.resolve(true);
  if (castSdkPromise) return castSdkPromise;

  castSdkPromise = new Promise<boolean>((resolve) => {
    const timeout = window.setTimeout(() => resolve(false), 6000);

    window.__onGCastApiAvailable = (isAvailable: boolean) => {
      window.clearTimeout(timeout);
      resolve(Boolean(isAvailable && window.cast?.framework?.CastContext));
    };

    const existing = document.querySelector('script[data-google-cast-sdk="1"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
      script.async = true;
      script.setAttribute('data-google-cast-sdk', '1');
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(false);
      };
      document.head.appendChild(script);
    }
  });

  return castSdkPromise;
}

/**
 * Triggers the REAL native Google Cast Wi-Fi device scanner via the Google Cast Web Sender SDK.
 * Requires a Custom Web Receiver App ID registered in Google Cast Developer Console
 * pointing to this app's cast-receiver.html.
 */
export async function startGoogleCastSession(
  roomCode: string,
  appIdOverride?: string
): Promise<{ deviceName: string; message: string }> {
  const appId = (appIdOverride ?? getSavedCastAppId()).trim().toUpperCase();
  if (!appId) {
    throw new Error('NO_CAST_APP_ID');
  }

  const ready = await loadGoogleCastSdk();
  if (!ready || !window.cast?.framework?.CastContext) {
    throw new Error(
      'Google Cast SDK is only available in Google Chrome (Android or Desktop). On iPhone/Safari, use AirPlay or open the TV code on your Smart TV browser.'
    );
  }

  const ctx = window.cast.framework.CastContext.getInstance();
  if (configuredAppId !== appId) {
    ctx.setOptions({
      receiverApplicationId: appId,
      autoJoinPolicy: window.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED || 'origin_scoped',
    });
    configuredAppId = appId;
  }

  try {
    await ctx.requestSession();
  } catch (err) {
    const code = typeof err === 'string' ? err : (err as { code?: string })?.code || '';
    if (code === 'cancel') {
      throw new Error('Cast device selection canceled.');
    }
    if (code === 'receiver_unavailable') {
      throw new Error(
        'No Google Cast devices responded for this App ID. Make sure your phone and TV are on the same Wi-Fi, and if your Cast App is still unpublished, add your TV serial number under Cast Console → Cast Receiver Devices.'
      );
    }
    throw new Error(`Google Cast error${code ? ` (${code})` : ''}. Check your Cast Receiver App ID and Wi-Fi connection.`);
  }

  const session = ctx.getCurrentSession();
  if (!session) {
    throw new Error('Cast session did not start.');
  }

  await session.sendMessage(CAST_NAMESPACE, {
    type: 'LOAD_ROOM',
    roomCode: roomCode.toUpperCase(),
  });

  const deviceName = session.getCastDevice?.()?.friendlyName || 'Smart TV';
  return {
    deviceName,
    message: `Casting Jeopardy board to ${deviceName}!`,
  };
}

export function stopGoogleCastSession(): void {
  try {
    const session = window.cast?.framework?.CastContext?.getInstance()?.getCurrentSession();
    session?.endSession(true);
  } catch {
    // ignore
  }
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
