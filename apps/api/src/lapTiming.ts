// Times a boat's laps from its track and the race's course. Knows nothing about
// the database or Trackable, so results can use it too.
//
// A lap ends when the boat crosses the start line after going round the course.
// Asking for the marks first leaves out the start itself, boats that drift back
// over the line, and courses that cross the line halfway round. Direction isn't
// checked, as a track may begin on either side of the line.

interface Point {
  lat: number;
  lon: number;
}

export interface TrackPoint extends Point {
  timestamp: number; // ms
}

export interface LapCourse {
  line: [Point, Point];
  // In the order they are sailed, without the line. A mark can be in it twice.
  marks: (Point & { id: string })[];
}

export interface TimedLap {
  // When it ended, in ms.
  time: number;
  // Crossed just past an end of the line, which may only be GPS error.
  wide: boolean;
}

export interface LapTiming {
  laps: TimedLap[];
  // The part of the track after the boat's start, in ms. Null without one.
  from: number | null;
  to: number | null;
  // Began so long after the gun that earlier laps may be missing.
  late: boolean;
  // Has a gap that a crossing could be hidden in.
  gap: boolean;
}

// Passing this close to a mark counts as rounding it, in metres.
const MARK_RADIUS = 40;
// GPS is a few metres out, and club lines can be only 10 metres long.
const LINE_MARGIN = 10;
const LATE_MS = 30_000;
// Straight lines across longer gaps say nothing about where the boat went.
export const MAX_GAP_MS = 30_000;

export type XY = [number, number];

// Metres east and north of a point. Good enough over a race course.
export function metresFrom(origin: Point): (p: Point) => XY {
  const perDegree = 111_320;
  const perDegreeLon = perDegree * Math.cos((origin.lat * Math.PI) / 180);
  return (p) => [
    (p.lon - origin.lon) * perDegreeLon,
    (p.lat - origin.lat) * perDegree,
  ];
}

// Needs the marks: without any, the start can't be told from a lap. A pursuit race
// has an end, after which nothing counts; other boats finish on their last lap.
export function timeLaps(
  track: TrackPoint[],
  gun: number,
  { line, marks }: LapCourse,
  end = Infinity,
): LapTiming {
  const sailed = track.filter((p) => p.timestamp >= gun);
  const first = sailed[0];
  const last = sailed[sailed.length - 1];
  const lastMark = marks[marks.length - 1];
  if (!first || !last || !lastMark) {
    return { laps: [], from: null, to: null, late: false, gap: false };
  }

  const toXY = metresFrom(line[0]);
  const far = toXY(line[1]);
  const length = Math.hypot(...far);
  const along = ([x, y]: XY) => (x * far[0] + y * far[1]) / length;
  const across = ([x, y]: XY) => (x * far[1] - y * far[0]) / length;

  const others = new Map(
    marks.filter((m) => m.id !== lastMark.id).map((m) => [m.id, toXY(m)]),
  );
  const lastMarkAt = toXY(lastMark);
  // One of several may be missed: buoys drift, and their positions are set by hand.
  const needed = others.size < 2 ? others.size : others.size - 1;
  const near = ([x, y]: XY, [mx, my]: XY) =>
    Math.hypot(x - mx, y - my) <= MARK_RADIUS;

  const late = first.timestamp - gun > LATE_MS;
  const laps: TimedLap[] = [];
  let gap = false;
  let visited = new Set<string>();
  // The boat may have rounded the others before a late track began.
  let unknownStart = late;
  let homeward = false;
  let previous: { at: XY; timestamp: number } | null = null;
  for (const point of sailed) {
    if (previous && previous.timestamp >= end) break;
    const at = toXY(point);
    if (previous && point.timestamp - previous.timestamp > MAX_GAP_MS) {
      gap = true;
    } else if (previous && homeward) {
      const before = across(previous.at);
      const after = across(at);
      if (before !== after && before < 0 !== after < 0) {
        const part = before / (before - after);
        const place =
          along(previous.at) + (along(at) - along(previous.at)) * part;
        if (place >= -LINE_MARGIN && place <= length + LINE_MARGIN) {
          const time = Math.round(
            previous.timestamp + (point.timestamp - previous.timestamp) * part,
          );
          if (time > end) break;
          laps.push({ time, wide: place < 0 || place > length });
          visited = new Set();
          unknownStart = false;
          homeward = false;
        }
      }
    }
    for (const [id, mark] of others) {
      if (near(at, mark)) visited.add(id);
    }
    if ((unknownStart || visited.size >= needed) && near(at, lastMarkAt)) {
      homeward = true;
    }
    previous = { at, timestamp: point.timestamp };
  }
  return { laps, from: first.timestamp, to: last.timestamp, late, gap };
}
