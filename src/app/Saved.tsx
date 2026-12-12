/** The saved worlds on the start screen: going on with the last one, the list, and what can be done with each. */
import { useRef, useState } from 'preact/hooks';
import { TODAY, formatYear } from '../shared/time.ts';
import { inFamilies, worldTitle } from './branches.ts';
import { ago, count } from './format.ts';
import { useMountEffect } from './hooks.ts';
import { MoreIcon } from './icons.tsx';
import type { Shell } from './session.ts';
import { SEED_LENGTH, copy, linkTo } from './share.ts';
import type { WorldMeta } from './storage.ts';

/** The most recent worlds with their branches under them, as many as asked for. */
function listed(worlds: readonly WorldMeta[], families: number) {
  let roots = 0;
  return inFamilies(worlds).filter((row) => (roots += row.depth === 0 ? 1 : 0) <= families);
}

const dateOf = (world: WorldMeta): string => (world.finished && world.year < TODAY + 1 ? 'Reached today' : formatYear(world.year));

/** Goes on with the world last played. */
export function Continue({ shell }: { shell: Shell }) {
  const world = shell.worlds[0];
  return (
    <button class="primary large continue" onClick={() => void shell.resume(world.id)} disabled={shell.busy !== null}>
      {shell.busy ?? `Continue ${worldTitle(world, shell.worlds)}, ${formatYear(world.year)}`}
    </button>
  );
}

/** A field for another name. Empty gives the seed back. */
export function RenameForm({ world, busy, done, rename }: { world: { id: string; seed: string; name?: string }; busy: boolean; done: () => void; rename: (id: string, name: string) => Promise<void> }) {
  const field = useRef<HTMLInputElement>(null);
  useMountEffect(() => field.current?.select());
  return (
    <form
      class="rename"
      onSubmit={(e) => {
        e.preventDefault();
        void rename(world.id, field.current!.value).then(done);
      }}
    >
      <input
        ref={field}
        defaultValue={world.name ?? world.seed}
        placeholder={world.seed}
        maxLength={SEED_LENGTH}
        aria-label="Name of the world"
        autocomplete="off"
        spellcheck={false}
        onKeyDown={(e) => {
          if (e.key === 'Escape') done();
        }}
      />
      <button type="submit" class="small" disabled={busy}>
        Save name
      </button>
    </form>
  );
}

/** Copies a link to a world, and says what it carries. Where the clipboard is closed to the page the link is shown to be copied by hand. */
export function CopyLink({ seed, mode, small = true }: { seed: string; mode: WorldMeta['mode']; small?: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = linkTo({ seed, mode: mode ?? 'real' });
  return (
    <>
      <button class={small ? 'quiet small' : ''} onClick={() => void copy(link).then(setCopied)}>
        {copied ? 'Link copied' : 'Copy a link'}
      </button>
      {copied !== null && (
        <p class="hint told" role="status">
          {copied ? 'It begins the same history from the start. What you did in it yourself is not part of it.' : 'Copy it from here:'}
          {!copied && <input readOnly value={link} aria-label="Link to this world" onFocus={(e) => e.currentTarget.select()} />}
        </p>
      )}
    </>
  );
}

function World({ shell, world, depth }: { shell: Shell; world: WorldMeta; depth: number }) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const busy = shell.busy !== null;
  const title = world.name ?? (world.parent && depth > 0 ? `Branch from ${formatYear(world.parent.year)}` : worldTitle(world, shell.worlds));
  return (
    <li class={depth > 0 ? 'branch' : ''} style={depth > 0 ? { marginLeft: `${Math.min(depth, 4) * 18}px` } : undefined}>
      <div class="world-row">
        <button class="world" onClick={() => void shell.resume(world.id)} disabled={busy}>
          {world.picture ? <img class="world-picture" src={world.picture} alt="" /> : <span class="world-picture" />}
          <span class="world-text">
            <strong>{title}</strong>
            <span>
              {dateOf(world)}
              {world.age ? `, ${world.age[0].toLowerCase()}${world.age.slice(1)}` : ''}
            </span>
            <span>
              {count(world.population)} people
              {world.states > 0 ? ` in ${world.states} ${world.states === 1 ? 'state' : 'states'}` : ''}
              {world.largest && world.states > 1 ? `, the largest ${world.largest}` : ''}
            </span>
            <span class="minor">
              {(world.mode ?? 'real') === 'wild' ? 'Anything can happen' : 'Like real history'}. <span class="when">Saved {ago(world.savedAt)}</span>
            </span>
          </span>
        </button>
        <button class="square" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`More for ${title}`} title="Rename, share, save to a file or delete">
          <MoreIcon />
        </button>
      </div>
      {open && (
        <div class="world-more">
          {naming ? (
            <RenameForm world={world} busy={busy} done={() => setNaming(false)} rename={(id, name) => shell.rename(id, name)} />
          ) : (
            <button class="quiet small" onClick={() => setNaming(true)} disabled={busy}>
              Rename
            </button>
          )}
          <button class="quiet small" onClick={() => void shell.exportWorld(world.id)} disabled={busy}>
            Save to a file
          </button>
          <button class="quiet small" onClick={() => void shell.discard(world.id)} disabled={busy} aria-label={`Delete the saved world ${title}`}>
            Delete
          </button>
          <CopyLink seed={world.seed} mode={world.mode} />
        </div>
      )}
    </li>
  );
}

export function SavedWorlds({ shell }: { shell: Shell }) {
  const [showAll, setShowAll] = useState(false);
  const recent = listed(shell.worlds, 5);
  const older = shell.worlds.length - recent.length;
  return (
    <section class="saved">
      <h3>Your worlds</h3>
      <ul>
        {(showAll ? listed(shell.worlds, Infinity) : recent).map(({ world, depth }) => (
          <World key={world.id} shell={shell} world={world} depth={depth} />
        ))}
      </ul>
      {older > 0 && (
        <button class="quiet small all" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}>
          {showAll ? 'Show fewer' : `Show all ${shell.worlds.length} worlds`}
        </button>
      )}
    </section>
  );
}

/** A world just deleted, and the way back. */
export function Discarded({ shell }: { shell: Shell }) {
  const world = shell.discarded;
  if (!world) return null;
  return (
    <p class="discarded" role="status">
      <span>Deleted "{worldTitle(world, shell.worlds)}".</span>
      <button class="small" onClick={() => void shell.restore()}>
        Undo
      </button>
    </p>
  );
}

/** Brings in a world that was saved to a file. */
export function OpenFile({ shell }: { shell: Shell }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" class="quiet" onClick={() => field.current?.click()} disabled={shell.busy !== null} title="Bring in a world that was saved to a file">
        Open a file
      </button>
      <input
        ref={field}
        type="file"
        accept=".hearth"
        hidden
        onChange={(e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          // The same file can be chosen again.
          input.value = '';
          if (file) void shell.importWorld(file);
        }}
      />
    </>
  );
}
