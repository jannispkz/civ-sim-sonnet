import { render } from 'preact';
import { useState } from 'preact/hooks';
import { fetchEarth } from '../earth/fetch.ts';
import type { Earth } from '../shared/earth.ts';
import { formatYear } from '../shared/time.ts';
import { exampleHistory, examples } from './examples.ts';
import { createRegister, StreetScreen } from './index.ts';

const study = (index: number) => {
  const history = exampleHistory(index);
  return { history, book: createRegister(history.seed) };
};

function Demo({ earth, index, session }: { earth: Earth; index: number; session: ReturnType<typeof study> }) {
  const { history, book } = session;
  const [visit, setVisit] = useState<{ cell: number; follow?: string } | null>({ cell: examples[index].cell });
  return visit
    ? <StreetScreen earth={earth} cell={visit.cell} follow={visit.follow} register={book} history={history} onExit={() => setVisit(null)} />
    : (
      <div class='hs-demo-return'>
        <section>
          <button onClick={() => setVisit({ cell: examples[index].cell })}>Return to {examples[index].name}</button>
          {book.followed().map((p) => <button key={p.id} onClick={() => setVisit({ cell: p.cell, follow: p.id })}>{p.name} · {p.note}</button>)}
        </section>
      </div>
    );
}
function Workbench({ earth }: { earth: Earth }) {
  const [sessions] = useState(() => examples.map((_, i) => study(i)));
  const [index, setIndex] = useState(() => Math.max(0, Math.min(5, Math.floor(Number(new URLSearchParams(location.search).get('scene') ?? 1)) || 0)));
  return (
    <main class='hs-workbench'>
      <nav aria-label='Example settlements'>
        <b>Hearth</b>
        <label>
          Street studies{' '}
          <select
            value={index}
            onChange={(e) => {
              const i = Number(e.currentTarget.value);
              setIndex(i);
              history.replaceState(null, '', '?scene=' + i);
            }}
          >
            {examples.map((x, i) => <option value={i} key={x.cell}>{x.title} · {formatYear(x.year)}</option>)}
          </select>
        </label>
      </nav>
      <div class='hs-demo-stage'>
        <Demo key={index} index={index} earth={earth} session={sessions[index]} />
      </div>
    </main>
  );
}
fetchEarth().then((earth) => render(<Workbench earth={earth} />, document.getElementById('street')!)).catch((e) => {
  document.getElementById('street')!.textContent = String(e);
});
