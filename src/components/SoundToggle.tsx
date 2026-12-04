import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from '../services/soundEngine';

export function SoundToggle() {
  const [muted, setMuted] = useState(() => soundEngine.isMuted());

  const toggle = () => {
    const next = !muted;
    soundEngine.setMuted(next);
    if (!next) {
      soundEngine.unlock();
      soundEngine.playClueOpen();
    }
    setMuted(next);
  };

  return (
    <button
      type="button"
      id="sound-toggle-btn"
      className="btn btn-ghost btn-icon"
      onClick={toggle}
      title={muted ? 'Unmute studio audio' : 'Mute studio audio'}
      aria-label={muted ? 'Unmute studio audio' : 'Mute studio audio'}
    >
      {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
    </button>
  );
}
