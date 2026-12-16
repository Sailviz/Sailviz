import type * as Types from "@sailviz/types";
import { angleDelta, windAt, type CourseMark } from "./sailing";

// Lap detection, and inferring course marks from the track.
//
// Lap boundaries come from, in order of preference:
//   1. the start/finish line (IDM + ODM), crossed in the racing direction
//   2. the first course mark: the race's own marks, marks the user placed, or
//      marks inferred from the track, each time the boat rounds it
//
// Time between boundaries that's much longer than a normal lap (sailing
// between races, a break ashore) isn't a lap; it starts a new race instead.
//
// Inferring marks: every lap the boat turns at each mark, and as it rounds the
// same mark the tracks line up within a few metres. Tacks on a beat also
// cluster, but they spread out along the layline; the start area is visited
// often but loosely. So a mark is a spot with big turns on several separate
// visits that sit tightly together.

// --- tuning --------------------------------------------------------------

const MARK_RADIUS = 40; // metres; passing this close counts as passing the mark
const MIN_PASS_GAP_S = 60; // passes closer together than this are one pass
const MIN_LINE_GAP_S = 30; // line crossings closer together than this are one
const CLUSTER_RADIUS = 40; // metres; big turns this close together are at the same spot
const CLUSTER_MIN_TURN = 60; // degrees; smaller turns don't suggest a mark
const MIN_INFERRED_VISITS = 3; // separate visits needed to believe a spot is a mark
const MAX_MARK_SPREAD = 12; // metres; median distance of a mark's turns from its centre
const MIN_VISIT_SHARE = 0.6; // a course mark is visited on most laps: at least this share of the busiest mark's visits
const TYPICAL_LAP_TOLERANCE = 0.3; // laps within this fraction of each other are "the same length"
const BREAK_FACTOR = 1.75; // a "lap" this many times the median lap is a break between races
const SHORT_FACTOR = 0.5; // a "lap" under this fraction of the median is noise (e.g. circling before the start)
const MIN_LAP_S = 60; // shorter is noise, not a lap
const MIN_LEG_S = 20; // shorter "legs" (e.g. two marks rounded together) are merged away
const UPWIND_MAX_ANGLE = 70; // a leg whose marks are within this of the wind is upwind
const DOWNWIND_MIN_ANGLE = 110; // ...beyond this from it, downwind; in between, a reach
const LINE_NAME = "Start/finish";

// --- types ---------------------------------------------------------------

export type Lap = Types.ActivityLap;
export type LapAnalysis = Types.LapAnalysis;
export type MarksSource = Types.LapAnalysis["marksSource"];

interface Point {
  lat: number;
  lon: number;
}

export interface StartLine {
  a: Point;
  b: Point;
}

export interface WindInfo {
  series: Types.WindSample[];
  overall: number | null;
}

// --- entry points ----------------------------------------------------------

/**
 * @param marks Course marks in course order; laps are timed at the first one.
 */
export function detectLaps(
  track: Types.Position[],
  startLine: StartLine | null,
  marks: CourseMark[],
  marksSource: MarksSource,
  manoeuvres: Types.Manoeuvre[],
  wind: WindInfo = { series: [], overall: null },
): LapAnalysis {
  const marksOut = marks.map((m) => ({ name: m.name, lat: round6(m.lat), lon: round6(m.lon) }));
  const result = (method: LapAnalysis["method"], mark: CourseMark | null, laps: Lap[]): LapAnalysis => ({
    method,
    mark: mark ? { name: mark.name, lat: round6(mark.lat), lon: round6(mark.lon) } : null,
    laps,
    marks: marksOut,
    marksSource,
  });
  if (track.length < 2) return result("none", null, []);

  // When each mark was rounded (or failing that, passed), to check laps go round the course
  const visitsOf = (mark: CourseMark) => {
    const roundings = manoeuvres
      .filter((m) => m.type === "rounding" && m.markName === mark.name)
      .map((m) => m.timestamp);
    return roundings.length >= 2 ? roundings : markPasses(track, mark);
  };

  // 1. Start/finish line
  if (startLine) {
    const boundaries = lineCrossings(track, startLine.a, startLine.b);
    if (boundaries.length >= 2) {
      const laps = buildLaps(track, boundaries, manoeuvres, marks.map(visitsOf));
      const linePoint = { lat: (startLine.a.lat + startLine.b.lat) / 2, lon: (startLine.a.lon + startLine.b.lon) / 2 };
      return result("startLine", null, addLegs(laps, track, manoeuvres, marks, { name: LINE_NAME, ...linePoint }, wind));
    }
  }

  // 2. First course mark
  const lapMark = marks[0];
  if (lapMark) {
    const boundaries = visitsOf(lapMark);
    if (boundaries.length >= 2) {
      const laps = buildLaps(track, boundaries, manoeuvres, marks.slice(1).map(visitsOf));
      return result(
        marksSource === "inferred" ? "inferredMark" : "courseMark",
        lapMark,
        addLegs(laps, track, manoeuvres, marks, lapMark, wind),
      );
    }
  }

  return result("none", null, []);
}

/**
 * Course marks inferred from where the boat keeps turning, in course order
 * (the order the boat usually visits them), named "Mark 1", "Mark 2"... The
 * first is the mark visited most regularly, which laps are timed at.
 */
export function inferMarks(manoeuvres: Types.Manoeuvre[]): CourseMark[] {
  const big = manoeuvres.filter(isBigTurn);
  const clusters: { lat: number; lon: number; members: Types.Manoeuvre[] }[] = [];
  for (const m of big) {
    const c = clusters.find((c) => haversine(c, m) <= CLUSTER_RADIUS);
    if (c) {
      c.members.push(m);
      c.lat = c.members.reduce((a, x) => a + x.lat, 0) / c.members.length;
      c.lon = c.members.reduce((a, x) => a + x.lon, 0) / c.members.length;
    } else {
      clusters.push({ lat: m.lat, lon: m.lon, members: [m] });
    }
  }

  const candidates = clusters
    .map((c) => {
      const visits = separateVisits(c.members.map((m) => m.timestamp));
      const spreads = c.members.map((m) => haversine(m, c)).sort((a, b) => a - b);
      return { point: { lat: c.lat, lon: c.lon }, visits, spread: spreads[Math.floor(spreads.length / 2)] };
    })
    .filter((c) => c.visits.length >= MIN_INFERRED_VISITS && c.spread <= MAX_MARK_SPREAD);
  if (candidates.length === 0) return [];
  // A course mark gets visited on most laps; a spot visited much less often (e.g. between races) isn't one
  const mostVisits = Math.max(...candidates.map((c) => c.visits.length));
  const marks = candidates.filter((c) => c.visits.length >= MIN_VISIT_SHARE * mostVisits);

  // Lap mark: most visits, then the most regular gaps between visits
  const regularity = (visits: number[]) => {
    const gaps = visits.slice(1).map((t, i) => t - visits[i]);
    const mean = gaps.reduce((a, g) => a + g, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
    return mean > 0 ? sd / mean : Infinity; // lower is more regular
  };
  const lapMark = [...marks].sort(
    (a, b) => b.visits.length - a.visits.length || regularity(a.visits) - regularity(b.visits),
  )[0];

  // Course order: follow the most common next mark from each mark, starting at the lap mark
  const sequence = marks
    .flatMap((c, i) => c.visits.map((t) => ({ t, i })))
    .sort((a, b) => a.t - b.t)
    .map((v) => v.i);
  const transitions = new Map<string, number>();
  for (let k = 1; k < sequence.length; k++) {
    if (sequence[k] === sequence[k - 1]) continue;
    const key = `${sequence[k - 1]}>${sequence[k]}`;
    transitions.set(key, (transitions.get(key) ?? 0) + 1);
  }
  const order = [marks.indexOf(lapMark)];
  while (order.length < marks.length) {
    const current = order[order.length - 1];
    let next = -1;
    let best = 0;
    marks.forEach((_, i) => {
      const n = transitions.get(`${current}>${i}`) ?? 0;
      if (!order.includes(i) && n > best) {
        best = n;
        next = i;
      }
    });
    if (next < 0) {
      // No clear successor: take the remaining marks in order of first visit
      const rest = marks
        .map((c, i) => ({ i, first: c.visits[0] }))
        .filter((x) => !order.includes(x.i))
        .sort((a, b) => a.first - b.first);
      order.push(...rest.map((x) => x.i));
      break;
    }
    order.push(next);
  }

  return order.map((i, n) => ({ name: `Mark ${n + 1}`, lat: marks[i].point.lat, lon: marks[i].point.lon }));
}

/** Times that are at least MIN_PASS_GAP_S apart, i.e. separate visits. */
function separateVisits(times: number[]): number[] {
  const visits: number[] = [];
  for (const t of [...times].sort((a, b) => a - b)) {
    if (visits.length === 0 || t - visits[visits.length - 1] >= MIN_PASS_GAP_S * 1000) visits.push(t);
  }
  return visits;
}

// --- boundaries --------------------------------------------------------------

/**
 * Times the track crosses the line between the two marks, in the racing
 * direction. As before, the first point is assumed to be on the pre-start
 * (downwind) side, so crossings away from it are the ones that count.
 */
function lineCrossings(track: Types.Position[], a: Point, b: Point): number[] {
  const side = (p: Point) => (b.lon - a.lon) * (p.lat - a.lat) - (b.lat - a.lat) * (p.lon - a.lon);
  const startSide = Math.sign(side(track[0])) || 1;
  const times: number[] = [];
  for (let i = 1; i < track.length; i++) {
    const s0 = side(track[i - 1]);
    const s1 = side(track[i]);
    if (Math.sign(s0) === startSide && Math.sign(s1) === -startSide && withinSegment(track[i - 1], track[i], a, b)) {
      const f = s0 / (s0 - s1);
      const t = track[i - 1].timestamp + (track[i].timestamp - track[i - 1].timestamp) * f;
      if (times.length === 0 || t - times[times.length - 1] >= MIN_LINE_GAP_S * 1000) times.push(t);
    }
  }
  return times;
}

/** Whether the crossing point of p→q with the infinite line a–b lies between a and b. */
function withinSegment(p: Point, q: Point, a: Point, b: Point): boolean {
  const r = { x: q.lon - p.lon, y: q.lat - p.lat };
  const s = { x: b.lon - a.lon, y: b.lat - a.lat };
  const denom = r.x * s.y - r.y * s.x;
  if (denom === 0) return false;
  const u = ((a.lon - p.lon) * r.y - (a.lat - p.lat) * r.x) / denom;
  return u >= 0 && u <= 1;
}

/** Each time the track passes within MARK_RADIUS of the mark: the time of closest approach. */
function markPasses(track: Types.Position[], mark: Point): number[] {
  const passes: number[] = [];
  let inside = false;
  let best = { d: Infinity, t: 0 };
  for (const p of track) {
    const d = haversine(p, mark);
    if (d <= MARK_RADIUS) {
      if (!inside) best = { d: Infinity, t: 0 };
      inside = true;
      if (d < best.d) best = { d, t: p.timestamp };
    } else if (inside) {
      inside = false;
      addPass(passes, best.t);
    }
  }
  if (inside) addPass(passes, best.t);
  return passes;
}

function addPass(passes: number[], t: number) {
  if (passes.length && t - passes[passes.length - 1] < MIN_PASS_GAP_S * 1000) return;
  passes.push(t);
}

function isBigTurn(m: Types.Manoeuvre): boolean {
  return m.type === "rounding" || Math.abs(m.turnAngle ?? 0) >= CLUSTER_MIN_TURN;
}

// --- laps --------------------------------------------------------------------

/**
 * @param otherMarkVisits Visit times of the course's other marks. A lap goes
 * round the course, so an interval that visits fewer than half of them is
 * too short to be a lap (e.g. circling near the lap mark before the start).
 */
function buildLaps(
  track: Types.Position[],
  boundaries: number[],
  manoeuvres: Types.Manoeuvre[],
  otherMarkVisits: number[][] = [],
): Lap[] {
  const intervals = boundaries
    .slice(1)
    .map((end, i) => ({ start: boundaries[i], end }))
    .filter((iv) => iv.end - iv.start >= MIN_LAP_S * 1000);
  if (intervals.length === 0) return [];

  const goesRoundCourse = (iv: { start: number; end: number }) => {
    if (otherMarkVisits.length === 0) return true;
    const visited = otherMarkVisits.filter((visits) => visits.some((t) => t > iv.start && t < iv.end)).length;
    return visited >= Math.ceil(otherMarkVisits.length / 2);
  };

  // Intervals much longer than a typical lap are breaks between races; much shorter ones are noise
  const typical = typicalDuration(intervals.filter(goesRoundCourse).map((iv) => iv.end - iv.start));
  const judge = intervals.length >= 3 && typical !== null;
  const kindOf = (iv: { start: number; end: number }): "lap" | "break" | "short" => {
    const d = iv.end - iv.start;
    if (!goesRoundCourse(iv)) return "short";
    if (judge && d > BREAK_FACTOR * typical!) return "break";
    if (judge && d < SHORT_FACTOR * typical!) return "short";
    return "lap";
  };
  const kinds = intervals.map(kindOf);

  // A short interval between two laps is a pass of the mark mid-lap: join it onto the next lap.
  // At the start or end of a race (e.g. circling before the start) it's simply dropped.
  const merged: { start: number; end: number; kind: "lap" | "break" }[] = [];
  for (let i = 0; i < intervals.length; i++) {
    const kind = kinds[i];
    if (kind !== "short") {
      merged.push({ ...intervals[i], kind });
      continue;
    }
    const prevIsLap = merged.length > 0 && merged[merged.length - 1].kind === "lap";
    const nextIsLap = i + 1 < intervals.length && kinds[i + 1] === "lap";
    if (prevIsLap && nextIsLap) {
      const joined = { start: intervals[i].start, end: intervals[i + 1].end };
      if (kindOf(joined) === "lap") {
        merged.push({ ...joined, kind: "lap" });
        i++;
      }
    }
  }

  const laps: Lap[] = [];
  let race = 1;
  let number = 0;
  let previousWasBreak = false;
  for (const iv of merged) {
    if (iv.kind === "break") {
      previousWasBreak = true;
      continue;
    }
    if (previousWasBreak && laps.length > 0) {
      race++;
      number = 0;
    }
    previousWasBreak = false;
    number++;

    laps.push({ race, number, ...intervalStats(track, manoeuvres, iv.start, iv.end) });
  }
  return laps;
}

/** Time, distance, speed and manoeuvres between two times. */
function intervalStats(track: Types.Position[], manoeuvres: Types.Manoeuvre[], start: number, end: number) {
  const distance = trackDistance(track, start, end);
  const duration = end - start;
  const inside = manoeuvres.filter((m) => m.timestamp >= start && m.timestamp < end);
  return {
    start: Math.round(start),
    end: Math.round(end),
    duration: Math.round(duration),
    distance: Math.round(distance),
    avgSpeed: duration > 0 ? Math.round((distance / (duration / 1000)) * 100) / 100 : 0,
    tacks: inside.filter((m) => m.type === "tack" || (m.type === "rounding" && m.via === "tack")).length,
    gybes: inside.filter((m) => m.type === "gybe" || (m.type === "rounding" && m.via === "gybe")).length,
  };
}

/**
 * Split each lap into legs at the mark roundings inside it. A lap runs from
 * the lap boundary (Mark 1 or the start/finish line) round the course and back.
 */
function addLegs(
  laps: Lap[],
  track: Types.Position[],
  manoeuvres: Types.Manoeuvre[],
  marks: CourseMark[],
  boundary: CourseMark,
  wind: WindInfo,
): Lap[] {
  const byName = new Map(marks.map((m) => [m.name, m] as const));
  byName.set(boundary.name, boundary);

  return laps.map((lap) => {
    const roundings = manoeuvres
      .filter(
        (m) =>
          m.type === "rounding" &&
          m.markName &&
          m.timestamp > lap.start + MIN_LEG_S * 1000 &&
          m.timestamp < lap.end - MIN_LEG_S * 1000 &&
          // the lap boundary mark itself is where the lap starts and ends
          m.markName !== boundary.name,
      )
      .sort((a, b) => a.timestamp - b.timestamp);

    const waypoints = [
      { name: boundary.name, t: lap.start },
      ...roundings.map((r) => ({ name: r.markName!, t: r.timestamp })),
      { name: boundary.name, t: lap.end },
    ];
    // Drop waypoints too close to the previous one (e.g. two marks rounded together)
    const kept = waypoints.filter(
      (w, i) => i === 0 || i === waypoints.length - 1 || w.t - waypoints[i - 1].t >= MIN_LEG_S * 1000,
    );

    const legs: Types.ActivityLeg[] = kept.slice(1).map((to, i) => {
      const from = kept[i];
      const a = byName.get(from.name);
      const b = byName.get(to.name);
      return {
        from: from.name,
        to: to.name,
        ...intervalStats(track, manoeuvres, from.t, to.t),
        courseDistance: a && b ? Math.round(haversine(a, b)) : null,
        kind: legKind(a, b, from.t, to.t, wind),
      };
    });
    return { ...lap, legs };
  });
}

/** Upwind, reach or downwind, from the direction between the marks relative to the wind at the time. */
function legKind(
  a: Point | undefined,
  b: Point | undefined,
  start: number,
  end: number,
  wind: WindInfo,
): Types.ActivityLeg["kind"] {
  if (!a || !b || wind.overall === null || haversine(a, b) < 20) return "unknown";
  const w = windAt(wind.series, (start + end) / 2, wind.overall);
  const angle = Math.abs(angleDelta(w, bearing(a, b)));
  if (angle <= UPWIND_MAX_ANGLE) return "upwind";
  if (angle >= DOWNWIND_MIN_ANGLE) return "downwind";
  return "reach";
}

/**
 * The lap length most intervals agree with (within TYPICAL_LAP_TOLERANCE),
 * preferring the shorter when two lengths tie, since breaks between races are
 * long. A plain median fails when half the intervals are breaks.
 */
function typicalDuration(durations: number[]): number | null {
  if (durations.length === 0) return null;
  let best: { duration: number; count: number } | null = null;
  for (const d of durations) {
    const near = durations.filter((x) => Math.abs(x - d) <= TYPICAL_LAP_TOLERANCE * d);
    const centre = near.sort((a, b) => a - b)[Math.floor(near.length / 2)];
    if (!best || near.length > best.count || (near.length === best.count && centre < best.duration)) {
      best = { duration: centre, count: near.length };
    }
  }
  return best!.duration;
}

/** Distance sailed between two times, in metres. */
function trackDistance(track: Types.Position[], start: number, end: number): number {
  let distance = 0;
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    if (b.timestamp <= start || a.timestamp >= end) continue;
    // Count only the part of the segment inside [start, end]
    const span = b.timestamp - a.timestamp;
    const from = span > 0 ? Math.max(0, (start - a.timestamp) / span) : 0;
    const to = span > 0 ? Math.min(1, (end - a.timestamp) / span) : 1;
    distance += haversine(a, b) * Math.max(0, to - from);
  }
  return distance;
}

// --- maths -----------------------------------------------------------------

function haversine(a: Point, b: Point): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function bearing(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function round6(x: number) {
  return Math.round(x * 1e6) / 1e6;
}
