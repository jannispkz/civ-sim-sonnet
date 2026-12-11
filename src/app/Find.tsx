/** The box for finding a town, a state, a real place or a year, and going there. */
import { useRef, useState } from 'preact/hooks';
import { useMountEffect, useStore } from './hooks.ts';
import { search } from './search.ts';
import type { Session } from './session.ts';

function Box({ session }: { session: Session }) {
  // Towns and states come and go while history runs.
  useStore(session.world);
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useMountEffect(() => input.current?.focus());
  const hits = search(session.shown, session.shell.earth, text);
  const at = Math.min(chosen, Math.max(0, hits.length - 1));

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') session.toggleFind(false);
    else if (event.key === 'Enter') {
      if (hits[at]) session.go(hits[at]);
    } else if (event.key === 'ArrowDown') setChosen(Math.min(hits.length - 1, at + 1));
    else if (event.key === 'ArrowUp') setChosen(Math.max(0, at - 1));
    else return;
    event.preventDefault();
  };

  return (
    <div class="find-holder" onPointerDown={(e) => e.target === e.currentTarget && session.toggleFind(false)}>
      <div class="find panel" role="dialog" aria-label="Find a place or a year">
        <input
          ref={input}
          value={text}
          onInput={(e) => {
            setText((e.target as HTMLInputElement).value);
            setChosen(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="A town, state, people, river or a year like 500 BCE"
          aria-label="A town, state, people, region or year"
          spellcheck={false}
          autocomplete="off"
        />
        {hits.length > 0 && (
          <ul>
            {hits.map((hit, i) => (
              <li key={`${hit.kind}${'id' in hit ? hit.id : hit.name}${hit.detail}`}>
                <button class={i === at ? 'on' : ''} onClick={() => session.go(hit)}>
                  <strong>{hit.name}</strong>
                  <span>{hit.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {text.trim() !== '' && hits.length === 0 && <p class="note">Nothing by that name in {session.replay ? 'that year' : 'the world now'}.</p>}
      </div>
    </div>
  );
}

export function Find({ session }: { session: Session }) {
  useStore(session.ui);
  return session.finding ? <Box session={session} /> : null;
}
