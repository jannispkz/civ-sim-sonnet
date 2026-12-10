/**
 * Reads the view as it stands: which towns are on screen and where, what land lies under the middle
 * of it, and whom it is following. It only ever looks.
 */
import type { Camera } from '../atlas/camera.ts';
import type { NearView } from '../street/near.ts';
import { conditions, type Weather } from '../street/place.ts';
import { deadAt, livesAt } from '../street/lives.ts';
import { Flag, type Earth } from '../shared/earth.ts';
import { geographyOf, nearest, type Segment } from '../shared/geography.ts';
import { cellAt } from '../shared/grid.ts';
import type { PlaceContext, WorldSnapshot } from '../shared/world.ts';
import { heard, type Land, type View } from './mix.ts';
import type { Followed } from './person.ts';

export interface Listening {
  readonly earth: Earth;
  readonly camera: Camera;
  readonly near: NearView;
  readonly shown: WorldSnapshot;
}

export class Ear {
  private land: Land | null = null;
  private landAt = -1e9;
  /** The sky over country with no town anywhere in view. */
  private sky: Weather | null = null;
  /** Where the followed one was when last seen to have moved. */
  private seen = { id: '', u: 0, v: 0, moved: -1e9 };

  private under(source: Listening, view: Pick<View, 'width' | 'height' | 'focus'>): Land {
    const { earth, camera, shown } = source;
    const [lon, lat] = camera.toWorld(view.focus[0], view.focus[1]);
    const cell = cellAt(lon, lat);
    const geography = geographyOf(earth);
    const reach = Math.max(0.02, Math.min(0.3, Math.max(view.width, view.height) / camera.px));
    const find = (segments: Segment[]) => {
      const hit = nearest({ lon, lat }, segments);
      if (!hit) return null;
      const [x, y] = camera.toScreen(hit.lon, hit.lat);
      const spot = heard(view, x, y, 1.1);
      return spot.gain > 0.03 ? { ...spot, size: hit.segment.size } : null;
    };
    const river = find(geography.riversNear(lon, lat, reach));
    const shore = find(geography.shores(lon, lat, reach));
    return {
      biome: earth.biome[cell],
      forest: (shown.cells.forest[cell] ?? 0) / 255,
      farmed: (shown.cells.farmed[cell] ?? 0) / 255,
      river: river && { pan: river.pan, gain: river.gain * Math.min(1, 0.45 + river.size * 0.2) },
      shore: shore && { pan: shore.pan, gain: shore.gain, lake: !(earth.flags[cell] & Flag.Coast) },
      open: !shore && !geography.onLand(lon, lat),
    };
  }

  private followed(source: Listening, paused: boolean, now: number): Followed | null {
    const near = source.near;
    const following = near.following;
    const stage = near.followed;
    // Dragged away from them, or the years racing, or they are gone: the world comes back up.
    if (!following || !stage || !near.tracking || near.speed.years > 0) return null;
    if (deadAt(following.p, near.date) || livesAt(following.p, near.date) !== following.cell) return null;
    const walker = stage.people.get(following.p.id);
    if (!walker) return null;
    const seen = this.seen;
    if (seen.id !== following.p.id) this.seen = { id: following.p.id, u: walker.u, v: walker.v, moved: -1e9 };
    else if (Math.hypot(walker.u - seen.u, walker.v - seen.v) > 0.008) {
      seen.u = walker.u;
      seen.v = walker.v;
      seen.moved = now;
    }
    return { stage, walker, paused, moving: !paused && now - this.seen.moved < 650 };
  }

  /** The view now. `now` is the page's clock in milliseconds. */
  view(source: Listening, now: number): View {
    const { camera, near } = source;
    const px = camera.curl > 0 ? 0 : camera.px;
    const frame = { width: camera.width, height: camera.height, focus: camera.focus };
    const speed = near.speed;
    const paused = near.close && !speed.minutes && !speed.years;
    const close = px >= 2200;
    if (close && now - this.landAt > 250) {
      this.landAt = now;
      this.land = this.under(source, frame);
      const [lon, lat] = camera.toWorld(frame.focus[0], frame.focus[1]);
      // No town, no weather drawn: only the season, the warmth and the length of the day.
      const place = { seed: '', cell: cellAt(lon, lat), year: near.date } as PlaceContext;
      this.sky = { ...conditions(place, source.earth), sky: 'Clear' };
    }
    return {
      ...frame,
      px,
      minute: near.minute,
      paused,
      lapse: near.close && speed.years > 0,
      warTime: near.warClock,
      towns: close ? near.sight() : [],
      fields: close ? near.fieldsInSight() : [],
      weather: close ? (near.focus?.stage.weather ?? this.sky) : null,
      land: close ? this.land : null,
      follow: close ? this.followed(source, paused, now) : null,
    };
  }
}
