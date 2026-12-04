import { useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { FirebaseModal } from './components/FirebaseModal';
import { BoardStudioPage } from './pages/BoardStudioPage';
import { HomePage, type BeforeInstallPromptEvent } from './pages/HomePage';
import { HostPage } from './pages/HostPage';
import { PlayerPage } from './pages/PlayerPage';
import { TvPage } from './pages/TvPage';
import { subscribeAuth } from './services/authService';
import { initFirebaseIfConfigured } from './services/firebaseConfig';
import type { AuthUser } from './types/game';

function parseHashRoute(): { pathname: string; params: URLSearchParams } {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart] = raw.split('?');
  const normalized = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  return {
    pathname: normalized,
    params: new URLSearchParams(queryPart || ''),
  };
}

export function App() {
  const [route, setRoute] = useState(parseHashRoute);
  const [showFirebaseModal, setShowFirebaseModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [backendVersion, setBackendVersion] = useState(0);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    initFirebaseIfConfigured();
    const onHashChange = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onHashChange);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, [backendVersion]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [route.pathname]);

  const navigate = (path: string) => {
    const clean = path.startsWith('/') ? path : `/${path}`;
    window.location.hash = `#${clean}`;
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  const segments = route.pathname.split('/').filter(Boolean);
  const first = segments[0] || '';
  const second = segments[1] || '';

  return (
    <>
      {first === 'host' && second ? (
        <HostPage roomCode={second} onNavigate={navigate} />
      ) : first === 'tv' && second ? (
        <TvPage roomCode={second} onNavigate={navigate} />
      ) : first === 'play' && second ? (
        <PlayerPage roomCode={second} onNavigate={navigate} />
      ) : first === 'studio' ? (
        <BoardStudioPage
          initialEditId={route.params.get('edit')}
          user={user}
          authReady={authReady}
          onOpenAuthModal={() => setShowAuthModal(true)}
          onNavigate={navigate}
        />
      ) : (
        <HomePage
          user={user}
          onNavigate={navigate}
          onOpenAuthModal={() => setShowAuthModal(true)}
          onOpenFirebaseModal={() => setShowFirebaseModal(true)}
          backendVersion={backendVersion}
          installPromptEvent={installPrompt}
          onTriggerInstall={handleInstallPwa}
        />
      )}

      {showFirebaseModal && (
        <FirebaseModal
          onClose={() => setShowFirebaseModal(false)}
          onChanged={() => setBackendVersion((v) => v + 1)}
        />
      )}

      {showAuthModal && <AuthModal onClose={() => setShowAuthModal(false)} />}
    </>
  );
}

export default App;
