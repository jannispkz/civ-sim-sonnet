export type EventType =
  | 'birth'
  | 'death'
  | 'union'
  | 'discovery'
  | 'settlement'
  | 'war'
  | 'disaster'
  | 'disease'
  | 'faith'
  | 'rule'
  | 'trade'
  | 'lost';

export interface ChronicleEvent {
  id: number;
  day: number;
  text: string;
  type: EventType;
  /** 0: everyday, 1: notable, 2: history-making. */
  weight: 0 | 1 | 2;
  x: number;
  y: number;
  personId: number;
  settlementId: number;
}

export class Chronicle {
  events: ChronicleEvent[] = [];
  nextId = 1;

  add(
    day: number,
    type: EventType,
    weight: 0 | 1 | 2,
    text: string,
    at: { x?: number; y?: number; personId?: number; settlementId?: number } = {},
  ): void {
    this.events.push({
      id: this.nextId++,
      day,
      type,
      weight,
      text,
      x: at.x ?? -1,
      y: at.y ?? -1,
      personId: at.personId ?? -1,
      settlementId: at.settlementId ?? -1,
    });
    if (this.events.length > 3000) this.trim();
  }

  /** Drop the oldest everyday entries first so history survives. */
  private trim(): void {
    let drop = 600;
    this.events = this.events.filter((e) => {
      if (drop > 0 && e.weight === 0) {
        drop--;
        return false;
      }
      return true;
    });
    if (this.events.length > 2800) this.events.splice(0, this.events.length - 2800);
  }
}
