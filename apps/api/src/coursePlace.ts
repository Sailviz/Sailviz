import {
  MAX_GAP_MS,
  metresFrom,
  type LapCourse,
  type TrackPoint,
  type XY,
} from "./lapTiming";

// Who is ahead when a pursuit race's time runs out: most laps, then most marks
// rounded on the lap they are on, then least far to the next one. Like the lap
// timing, it knows nothing about the database, so results can use it too.

export interface Progress {
  laps: number;
  // Marks rounded on this lap, in the order they are sailed.
  rounded: number;
  // Metres to the next mark, or to the line after the last one.
  toNext: number;
  // Has been past a mark further on, so it may have missed one and be ahead of
  // where this says it is.
  outOfOrder: boolean;
}

export interface Placed {
  place: number;
  // The boats next to it in the order that are too close to be sure about.
  closeTo: string[];
}

// A boat within this distance of a mark is rounding it, in metres. It has to go
// a bit further away to be done, as GPS wanders in and out.
const MARK_RADIUS = 40;
const LEFT_MARK = 55;
// Two boats this close on the same leg can't be told apart: GPS is a few metres
// out, and upwind the distance to the mark isn't the distance left to sail.
const CLOSE = 20;
// How old a track's last point may be to stand for where the boat was.
const RECENT_MS = 10_000;

// Where the boat was at a time. Null if its track doesn't say.
function placeAt(track: TrackPoint[], time: number): TrackPoint | null {
  const after = track.findIndex((p) => p.timestamp > time);
  const from = track[after === -1 ? track.length - 1 : after - 1];
  if (!from) return null;
  const to = after === -1 ? undefined : track[after];
  if (!to) return time - from.timestamp <= RECENT_MS ? from : null;
  const gap = to.timestamp - from.timestamp;
  if (gap > MAX_GAP_MS) return null;
  const part = (time - from.timestamp) / gap;
  return {
    lat: from.lat + (to.lat - from.lat) * part,
    lon: from.lon + (to.lon - from.lon) * part,
    timestamp: time,
  };
}

// When the boat rounded a mark: its closest approach on each visit. Going by when
// it came near instead would put a boat on the next leg before it had turned.
function roundings(points: { at: XY; timestamp: number }[], mark: XY) {
  const times: number[] = [];
  let closest: { distance: number; timestamp: number } | null = null;
  for (const { at, timestamp } of points) {
    const distance = Math.hypot(at[0] - mark[0], at[1] - mark[1]);
    if (closest ? distance < closest.distance : distance <= MARK_RADIUS) {
      closest = { distance, timestamp };
    } else if (closest && distance > LEFT_MARK) {
      times.push(closest.timestamp);
      closest = null;
    }
  }
  if (closest) times.push(closest.timestamp);
  return times;
}

function distanceToLine([x, y]: XY, [ex, ey]: XY): number {
  const part = (x * ex + y * ey) / (ex * ex + ey * ey);
  const nearest = Math.min(1, Math.max(0, part));
  return Math.hypot(x - ex * nearest, y - ey * nearest);
}

// How far round the course the boat was at the end. `laps` are when it finished
// each lap, up to the end. Null if its track doesn't say where it was. The track
// should go on past the end, to tell a boat that is turning at a mark from one
// that hasn't got there yet.
export function progressAt(
  track: TrackPoint[],
  start: number,
  end: number,
  laps: number[],
  { line, marks }: LapCourse,
): Progress | null {
  const place = placeAt(track, end);
  if (!place || place.timestamp < start) return null;

  const toXY = metresFrom(line[0]);
  const lapStart = laps[laps.length - 1] ?? start;
  const points = track
    .filter((p) => p.timestamp >= lapStart)
    .map((p) => ({ at: toXY(p), timestamp: p.timestamp }));
  const visits = new Map(
    marks.map((mark) => [
      mark.id,
      roundings(points, toXY(mark)).filter((time) => time <= end),
    ]),
  );
  const visitAfter = (id: string, time: number) =>
    visits.get(id)?.find((visit) => visit > time);

  let rounded = 0;
  let time = lapStart;
  for (const mark of marks) {
    const visit = visitAfter(mark.id, time);
    if (visit === undefined) break;
    time = visit;
    rounded++;
  }

  const at = toXY(place);
  const next = marks[rounded];
  let toNext: number;
  if (next) {
    const [x, y] = toXY(next);
    toNext = Math.hypot(at[0] - x, at[1] - y);
  } else {
    toNext = distanceToLine(at, toXY(line[1]));
  }
  // A course can have the same mark twice, so one it has rounded isn't further on.
  const done = new Set(marks.slice(0, rounded + 1).map((mark) => mark.id));
  const outOfOrder = marks
    .slice(rounded + 1)
    .some(({ id }) => !done.has(id) && visitAfter(id, time) !== undefined);
  return { laps: laps.length, rounded, toNext, outOfOrder };
}

export function placeBoats(
  boats: { id: string; progress: Progress }[],
): Map<string, Placed> {
  const order = [...boats].sort(
    ({ progress: a }, { progress: b }) =>
      b.laps - a.laps || b.rounded - a.rounded || a.toNext - b.toNext,
  );
  const areClose = (a: Progress, b: Progress) =>
    a.laps === b.laps &&
    a.rounded === b.rounded &&
    Math.abs(a.toNext - b.toNext) < CLOSE;
  return new Map(
    order.map(({ id, progress }, i) => [
      id,
      {
        place: i + 1,
        closeTo: [order[i - 1], order[i + 1]].flatMap((other) =>
          other && areClose(progress, other.progress) ? [other.id] : [],
        ),
      },
    ]),
  );
}
