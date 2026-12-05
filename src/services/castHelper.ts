// Helpers for Google Cast Web Sender SDK (native Wi-Fi Chromecast/Google TV scanner),
// TV Window opening, Fullscreen, Screen Wake Lock, and Haptics.

export const CAST_NAMESPACE = 'urn:x-cast:com.jeopardylive.board';
export const DEFAULT_CAST_APP_ID = 'BF9340C9';
const CAST_APP_ID_STORAGE_KEY = 'jeopardy_google_cast_app_id_v2';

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

let castSdkReady = false;
let configuredAppId: string | null = null;
const sdkReadyWaiters: Array<(ready: boolean) => void> = [];

export function getSavedCastAppId(): string {
  try {
    const saved = localStorage.getItem(CAST_APP_ID_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore
  }
  return ENV_CAST_APP_ID || DEFAULT_CAST_APP_ID;
}

export function saveCastAppId(appId: string): void {
  const clean = appId.trim().toUpperCase();
  if (clean) {
    localStorage.setItem(CAST_APP_ID_STORAGE_KEY, clean);
  } else {
    localStorage.removeItem(CAST_APP_ID_STORAGE_KEY);
  }
  configuredAppId = null;
  if (castSdkReady) {
    applyCastOptions(getSavedCastAppId());
  }
}

function applyCastOptions(appId: string): void {
  const ctx = window.cast?.framework?.CastContext?.getInstance();
  if (!ctx || !appId) return;
  if (configuredAppId === appId) return;
  ctx.setOptions({
    receiverApplicationId: appId,
    autoJoinPolicy: window.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED || 'origin_scoped',
  });
  configuredAppId = appId;
}

// Register Google Cast SDK callback immediately on module load so TV discovery starts in background!
if (typeof window !== 'undefined') {
  const finishReady = (available: boolean) => {
    castSdkReady = Boolean(available && window.cast?.framework?.CastContext);
    if (castSdkReady) {
      applyCastOptions(getSavedCastAppId());
    }
    while (sdkReadyWaiters.length > 0) {
      sdkReadyWaiters.shift()?.(castSdkReady);
    }
  };

  if (window.cast?.framework?.CastContext) {
    finishReady(true);
  } else {
    window.__onGCastApiAvailable = finishReady;
  }
}

export function getAppBaseUrl(): string {
  const { origin, pathname } = window.location;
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

export function waitForGoogleCastSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.cast?.framework?.CastContext) {
    castSdkReady = true;
    applyCastOptions(getSavedCastAppId());
    return Promise.resolve(true);
  }

  return new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => resolve(false), 5000);
    sdkReadyWaiters.push((ready) => {
      window.clearTimeout(timer);
      resolve(ready);
    });

    if (!document.querySelector('script[src*="cast_sender.js"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      document.head.appendChild(script);
    }
  });
}

/**
 * Triggers the native Google Cast Wi-Fi device scanner via the Google Cast Web Sender SDK
 * and sends the room code to the Custom Web Receiver (D7FA9BC2).
 */
export async function startGoogleCastSession(
  roomCode: string,
  appIdOverride?: string
): Promise<{ deviceName: string; message: string }> {
  const appId = (appIdOverride ?? getSavedCastAppId()).trim().toUpperCase();
  if (!appId) {
    throw new Error('Enter a Google Cast Receiver App ID first.');
  }

  const ready = window.cast?.framework?.CastContext ? true : await waitForGoogleCastSdk();
  if (!ready || !window.cast?.framework?.CastContext) {
    throw new Error(
      'Google Cast SDK is only available in Google Chrome (Android or Desktop). On iPhone/Safari, use AirPlay or open the TV code on your Smart TV browser.'
    );
  }

  applyCastOptions(appId);
  const ctx = window.cast.framework.CastContext.getInstance();

  try {
    await ctx.requestSession();
  } catch (err) {
    const code = typeof err === 'string' ? err : (err as { code?: string })?.code || '';
    if (code === 'cancel') {
      throw new Error('Cast device selection canceled.');
    }
    if (code === 'receiver_unavailable') {
      throw new Error(
        'No Google Cast devices responded yet for App ID ' +
          appId +
          '. Make sure your phone and TV are on the same Wi-Fi, and if your Cast app is still unpublished in Google Cast Console, add your TV serial number under Cast Receiver Devices and reboot the TV.'
      );
    }
    throw new Error(`Google Cast error${code ? ` (${code})` : ''}. Check your Wi-Fi connection and Cast Console status.`);
  }

  const session = ctx.getCurrentSession();
  if (!session) {
    throw new Error('Cast session did not start.');
  }

  const payload = {
    type: 'LOAD_ROOM',
    roomCode: roomCode.toUpperCase(),
  };

  await session.sendMessage(CAST_NAMESPACE, payload);
  // Send a gentle backup ping 1.2s later in case the Smart TV receiver finished initializing right after connect
  window.setTimeout(() => {
    try {
      ctx.getCurrentSession()?.sendMessage(CAST_NAMESPACE, payload).catch(() => {});
    } catch {
      // ignore
    }
  }, 1200);

  const deviceName = session.getCastDevice?.()?.friendlyName || 'Smart TV';
  return {
    deviceName,
    message: `Casting Jeopardy board to ${deviceName}!`,
  };
}

export function stopGoogleCastSession(): void {
  try {
    const session = window.cast?.framework?.CastContext?.getInstance()?.getCurrentSession();
    if (!session) return;
    session
      .sendMessage(CAST_NAMESPACE, { type: 'STOP_CAST' })
      .catch(() => {})
      .finally(() => {
        try {
          session.endSession(true);
        } catch {
          // ignore
        }
      });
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
