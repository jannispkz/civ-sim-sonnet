/** What the user has done to the world, newest last: each act in its family's colour, its year, and a way to undo it by branching. */
import { formatYear } from '../shared/time.ts';
import { beforeAct, branchFromCheckpoint } from './branch.ts';
import { groupOf } from './powers.ts';
import type { Session } from './session.ts';

export function ActList({ session, last, leave }: { session: Session; last: number; leave?: () => void }) {
  const acts = session.acts.slice(-last);
  return (
    <ul>
      {acts.map((record) => {
        const event = session.eventOf(record);
        const before = beforeAct(session, record);
        return (
          <li key={record.event} class={`g-${groupOf(record.act.kind)}`}>
            <button
              class="link"
              disabled={!event}
              title={record.result}
              onClick={() => {
                leave?.();
                session.visit(event!);
              }}
            >
              {record.title}
            </button>
            <span>{formatYear(record.year)}</span>
            <button
              class="link ask"
              title="Run the history again without it, and compare the two"
              onClick={() => {
                leave?.();
                session.askOtherwise(record);
              }}
            >
              What otherwise?
            </button>
            {before && (
              <button
                class="link undo"
                title="Start a new world from the moment just before you did this, and leave this one as it is"
                onClick={() => {
                  leave?.();
                  void branchFromCheckpoint(session.shell, before, record);
                }}
              >
                Undo: branch from just before it
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
