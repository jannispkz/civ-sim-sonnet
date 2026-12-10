/** The speaker among the tools: a click turns sound off and on, and the volume hangs below it. */
import type { Sound } from '../sound/sound.ts';
import { useStore } from './hooks.ts';
import { SoundIcon } from './icons.tsx';

export function SoundControl({ sound }: { sound: Sound }) {
  useStore(sound);
  const off = sound.muted || sound.volume === 0;
  const label = off ? 'Turn sound on' : 'Turn sound off';
  return (
    <div class="sound">
      <button class="square" onClick={() => (off && sound.volume === 0 ? sound.setVolume(0.7) : sound.setMuted(!off))} title={`${label} (M)`} aria-label={label} aria-pressed={!off}>
        <SoundIcon off={off} />
      </button>
      <label class="sound-volume panel">
        <span>Volume</span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={off ? 0 : Math.round(sound.volume * 100)}
          onInput={(event) => sound.setVolume(Number(event.currentTarget.value) / 100)}
          // The keys go back to the map once the slider has been set.
          onPointerUp={(event) => event.currentTarget.blur()}
        />
      </label>
    </div>
  );
}
