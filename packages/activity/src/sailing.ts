import type * as Types from "@sailviz/types";

// Wind and manoeuvre analysis derived purely from a GPS track.
//
// Wind: heading totals alone can't tell a beat from two reaching legs that
// happen to be ~90° apart, so the wind is found from the turns instead. When a
// boat tacks, its bow swings through the wind, so the heading halfway through
// the turn points at the wind; halfway through a gybe it points directly
// downwind. Beats contain many tacks, so the halfway headings of turns cluster
// on the wind axis. Which end of that axis is upwind is decided from the
// headings sailed: upwind there's a no-go zone with sailing just either side of
// it; downwind there isn't.
//
// Manoeuvres: a sustained heading change between two steady headings, summed
// along the path actually turned (so turns over 180° keep their direction). If
// the bow swung through the wind it's a tack, if the stern did it's a gybe, and
// if both did (a full circle) it's a penalty turn.

// --- tuning --------------------------------------------------------------

const HEADING_SMOOTH_S = 6; // heading/speed measured over at least this window (s)
const MIN_SAILING_SPEED = 1.0; // m/s (~2 kn); slower samples are ignored for wind
const MAX_SAMPLE_WEIGHT_S = 10; // cap the weight of a single sample across GPS gaps

const LEG_TOLERANCE = 25; // a leg ends when the heading leaves its mean by more than this
const MIN_LEG_S = 6; // shorter steady stretches don't count as a leg
const MIN_LEG_SAMPLES = 2;
const LEG_EDGE_S = 12; // heading into/out of a turn is the mean over this much of the leg
const CHAIN_LEG_S = 10; // legs shorter than this between same-direction turns are part of one turn
const MIN_TURN_ANGLE = 35; // smallest turn considered; downwind gybes can be this small
const MIN_COURSE_CHANGE = 50; // a turn that crosses neither line must be at least this to be a rounding
const MIN_TURN_SPEED = 0.8; // m/s
// The heading must get this far past the wind (or dead downwind) to count as crossing it,
// so jitter while head to wind isn't counted as several tacks
const CROSSING_MARGIN = 10;
// A tack and a gybe in the same direction within one turn of at least this much is a penalty circle
const PENALTY_MIN_TURN = 270;
// The turn starts/ends when this fraction of the heading change has happened
const TURN_START_FRACTION = 0.1;
const TURN_END_FRACTION = 0.9;
const ENTRY_EXIT_SPEED_S = 5; // speed "just before" / "just after" is measured over this long

// Turns whose size looks like a tack or gybe vote for the wind axis
const VOTE_MIN_TURN = 60;
const VOTE_MAX_TURN = 130;
const MIN_VOTES = 3;
const AXIS_KERNEL = 15; // degrees; votes this far from a candidate axis still count a little
const AXIS_MATCH = 25; // votes within this of the chosen wind are used to refine it

// Upwind/downwind check around a candidate wind direction
const NO_GO_HALF_ANGLE = 15; // almost nobody sails this close to the wind
const UPWIND_BAND_MIN = 25;
const UPWIND_BAND_MAX = 60;

const WIND_WINDOW_S = 20 * 60; // window for wind-shift tracking
const WIND_STEP_S = 2 * 60;
const WIND_SHIFT_LIMIT = 40; // a window may differ from the overall wind by at most this
const MIN_WINDOW_VOTES = 3;
const GYBE_VOTE_WEIGHT = 0.5; // gybe angles vary more than tack angles

// Mark roundings
const MARK_RADIUS = 40; // metres; a turn passing this close to a course mark is a rounding of it
const MARK_PASS_S = 90; // turns at the same mark within this of each other are one rounding
const INFERRED_ROUNDING_MIN_TURN = 60; // without marks, smaller course changes aren't called roundings

// --- types ---------------------------------------------------------------

export interface CourseMark {
  name: string;
  lat: number;
  lon: number;
}

export type WindSample = Types.WindSample;
export type Manoeuvre = Types.Manoeuvre;

export interface SailingAnalysis {
  /** Overall direction the wind blows FROM, degrees true. null if there weren't enough tacks/gybes to judge by. */
  windDirection: number | null;
  /** Wind direction over time, to follow shifts. */
  wind: WindSample[];
  manoeuvres: Manoeuvre[];
}

interface Sample {
  t: number; // ms
  lat: number;
  lon: number;
  heading: number;
  speed: number; // m/s
  weight: number; // s
}

interface Turn {
  t: number;
  lat: number;
  lon: number;
  before: number; // steady heading before
  after: number; // steady heading after
  /** Signed total heading change along the path actually turned (+ = to starboard). Can exceed 180, e.g. 360 for a penalty turn. */
  delta: number;
  /** Heading halfway through the turn: the wind for a tack, downwind for a gybe. */
  mid: number;
  /** Speed just before the boat starts turning and just after it finishes, m/s. */
  speedBefore: number;
  speedAfter: number;
  /** Sample indices spanning the turn: last sample of the leg before, first of the leg after. */
  from: number;
  to: number;
}

// --- entry point -----------------------------------------------------------

/**
 * @param marks Course marks of the race, if known. With marks, roundings are the
 * turns at a mark; without, they're guessed from big course changes.
 */
export function analyseSailing(track: Types.Position[], marks: CourseMark[] = []): SailingAnalysis {
  const samples = motionSamples(track);
  const sailing = samples.filter((s) => s.speed >= MIN_SAILING_SPEED);
  const turns = detectTurns(samples);

  const overall = estimateWind(turns, sailing);
  if (overall === null) {
    return { windDirection: null, wind: [], manoeuvres: [] };
  }

  const wind = windSeries(turns, overall, samples);
  const manoeuvres = classifyTurns(turns, wind, overall, samples, marks);

  return { windDirection: round1(overall), wind, manoeuvres };
}

/** Wind direction at a time, interpolated from a wind series. */
export function windAt(
  wind: WindSample[],
  t: number,
  fallback: number,
): number {
  if (wind.length === 0) return fallback;
  if (t <= wind[0].timestamp) return wind[0].direction;
  const last = wind[wind.length - 1];
  if (t >= last.timestamp) return last.direction;
  for (let i = 1; i < wind.length; i++) {
    const b = wind[i];
    if (t <= b.timestamp) {
      const a = wind[i - 1];
      const f = (t - a.timestamp) / (b.timestamp - a.timestamp);
      return norm(a.direction + angleDelta(a.direction, b.direction) * f);
    }
  }
  return fallback;
}

// --- motion ------------------------------------------------------------------

/**
 * Heading and speed at each point, measured across a short window to smooth GPS
 * noise. The window always reaches at least the neighbouring points, so sparse
 * logging (e.g. one point every 4-5 s) still works.
 */
function motionSamples(track: Types.Position[]): Sample[] {
  const samples: Sample[] = [];
  const half = (HEADING_SMOOTH_S * 1000) / 2;
  let lo = 0;
  let hi = 0;

  for (let i = 0; i < track.length; i++) {
    const t = track[i].timestamp;
    // lo: earliest point within the window, but at least the previous point
    while (lo < i - 1 && track[lo].timestamp < t - half) lo++;
    // hi: latest point within the window, but at least the next point
    hi = Math.max(hi, Math.min(i + 1, track.length - 1));
    while (hi < track.length - 1 && track[hi + 1].timestamp <= t + half) hi++;

    const a = track[lo];
    const b = track[hi];
    const dt = (b.timestamp - a.timestamp) / 1000;
    if (hi === lo || dt <= 0) continue;

    const prevT = i > 0 ? track[i - 1].timestamp : t;
    samples.push({
      t,
      lat: track[i].lat,
      lon: track[i].lon,
      heading: bearing(a, b),
      speed: haversine(a, b) / dt,
      weight: i === 0 ? 1 : Math.min((t - prevT) / 1000, MAX_SAMPLE_WEIGHT_S),
    });
  }
  return samples;
}

// --- turns -------------------------------------------------------------------

interface Leg {
  from: number; // first sample index
  to: number; // last sample index (inclusive)
}

/**
 * Turns between legs of steady heading (wind not needed).
 *
 * The track is split into legs wherever the heading leaves the leg's running
 * mean by more than LEG_TOLERANCE. A turn is whatever happens between one leg
 * and the next, so legs of any length work, and so does sparse logging. A slow
 * curve that splits into several small same-direction steps joined by very
 * short legs is chained back into one turn.
 */
function detectTurns(samples: Sample[]): Turn[] {
  const legs = splitLegs(samples);
  const turns: Turn[] = [];

  let a = 0;
  while (a < legs.length - 1) {
    // Extend the turn across very short legs while it keeps turning the same way
    let b = a + 1;
    let delta = boundaryTurn(samples, legs[a], legs[b]);
    while (
      b < legs.length - 1 &&
      legDuration(samples, legs[b]) < CHAIN_LEG_S &&
      Math.sign(boundaryTurn(samples, legs[b], legs[b + 1])) === Math.sign(delta)
    ) {
      b++;
      delta = boundaryTurn(samples, legs[a], legs[b]);
    }

    const before = legEnd(samples, legs[a]);
    const after = legStart(samples, legs[b]);
    if (Math.abs(delta) >= MIN_TURN_ANGLE && before.speed >= MIN_TURN_SPEED && after.speed >= MIN_TURN_SPEED) {
      const from = legs[a].to;
      const to = legs[b].from;
      const { entry, exit } = turnEntryExit(samples, from, to, before.mean, delta);
      const apex = turnApex(samples, from, to, before.mean, after.mean) ?? samples[Math.round((entry + exit) / 2)];
      turns.push({
        t: apex.t,
        lat: apex.lat,
        lon: apex.lon,
        before: before.mean,
        after: after.mean,
        delta,
        mid: norm(before.mean + delta / 2),
        speedBefore: pathSpeed(samples, entry, -ENTRY_EXIT_SPEED_S),
        speedAfter: pathSpeed(samples, exit, ENTRY_EXIT_SPEED_S),
        from,
        to,
      });
      a = b;
    } else {
      a++;
    }
  }
  return turns;
}

/** Greedy split into legs of steady heading; stretches too short to be a leg are left between legs. */
function splitLegs(samples: Sample[]): Leg[] {
  const legs: Leg[] = [];
  let start = 0;
  let sinSum = 0, cosSum = 0; // heading as a bearing: sin is east, cos is north
  const close = (end: number) => {
    const leg = { from: start, to: end };
    if (end - start + 1 >= MIN_LEG_SAMPLES && legDuration(samples, leg) >= MIN_LEG_S) legs.push(leg);
  };
  for (let i = 0; i < samples.length; i++) {
    const h = rad(samples[i].heading);
    if (i > start) {
      const mean = deg(Math.atan2(sinSum, cosSum));
      if (Math.abs(angleDelta(mean, samples[i].heading)) > LEG_TOLERANCE) {
        close(i - 1);
        start = i;
        sinSum = 0;
        cosSum = 0;
      }
    }
    sinSum += Math.sin(h);
    cosSum += Math.cos(h);
  }
  if (samples.length) close(samples.length - 1);
  return legs;
}

function legDuration(samples: Sample[], leg: Leg): number {
  return (samples[leg.to].t - samples[leg.from].t) / 1000;
}

/** Steady heading and speed over the last part of a leg, going into a turn. */
function legEnd(samples: Sample[], leg: Leg) {
  let i = leg.to;
  while (i > leg.from && samples[leg.to].t - samples[i - 1].t <= LEG_EDGE_S * 1000) i--;
  return headingAndSpeed(samples.slice(Math.min(i, leg.to - 1), leg.to + 1));
}

/** Steady heading and speed over the first part of a leg, coming out of a turn. */
function legStart(samples: Sample[], leg: Leg) {
  let i = leg.from;
  while (i < leg.to && samples[i + 1].t - samples[leg.from].t <= LEG_EDGE_S * 1000) i++;
  return headingAndSpeed(samples.slice(leg.from, Math.max(i, leg.from + 1) + 1));
}

function headingAndSpeed(samples: Sample[]): { mean: number; speed: number } {
  const m = circularMean(samples);
  const speed = samples.reduce((a, s) => a + s.speed, 0) / samples.length;
  return { mean: m ? m.mean : samples[0].heading, speed };
}

/** Heading change from the end of leg `a` to the start of leg `b`, along the path sailed. */
function boundaryTurn(samples: Sample[], a: Leg, b: Leg): number {
  return integratedTurn(samples, a.to, b.from, legEnd(samples, a).mean, legStart(samples, b).mean);
}

/**
 * Heading change along the path actually sailed, from `before` to `after`.
 * Summing the small sample-to-sample changes keeps the direction of the turn,
 * so a 200° turn isn't mistaken for a 160° turn the other way, and a full
 * circle adds up to ~360° instead of ~0°.
 */
function integratedTurn(samples: Sample[], from: number, to: number, before: number, after: number): number {
  let total = angleDelta(before, samples[from].heading);
  for (let k = from + 1; k <= to; k++) {
    total += angleDelta(samples[k - 1].heading, samples[k].heading);
  }
  return total + angleDelta(samples[to].heading, after);
}

/** Last sample before the boat starts turning, and first sample after it finishes. */
function turnEntryExit(samples: Sample[], from: number, to: number, before: number, delta: number) {
  const sign = Math.sign(delta) || 1;
  const size = Math.abs(delta);
  let entry = from;
  let exit = to;
  let turned = angleDelta(before, samples[from].heading) * sign;
  let started = false;
  for (let k = from + 1; k <= to; k++) {
    turned += angleDelta(samples[k - 1].heading, samples[k].heading) * sign;
    if (!started && turned >= TURN_START_FRACTION * size) {
      entry = k - 1;
      started = true;
    }
    if (turned >= TURN_END_FRACTION * size) {
      exit = k;
      break;
    }
  }
  return { entry, exit: Math.max(exit, entry + 1) };
}

/** Speed along the track over `seconds` ending at (negative) or starting at (positive) sample `i`. */
function pathSpeed(samples: Sample[], i: number, seconds: number): number {
  const step = seconds < 0 ? -1 : 1;
  const limit = samples[i].t + seconds * 1000;
  let j = i;
  // Always use at least one neighbouring point, however sparse the logging
  do {
    j += step;
  } while (
    j + step >= 0 &&
    j + step < samples.length &&
    (step < 0 ? samples[j + step].t >= limit : samples[j + step].t <= limit)
  );
  if (j < 0 || j >= samples.length) return samples[i].speed;

  const [a, b] = step < 0 ? [j, i] : [i, j];
  let distance = 0;
  for (let k = a + 1; k <= b; k++) distance += haversine(samples[k - 1], samples[k]);
  const dt = (samples[b].t - samples[a].t) / 1000;
  return dt > 0 ? distance / dt : samples[i].speed;
}

/**
 * The tip of the corner. Moving along the old heading `before` takes the boat
 * further in the direction (before - after); moving along the new heading takes
 * it back, so the corner is the point furthest in that direction. The turn
 * detector's own timing is only approximate, because the heading change it
 * measures plateaus across the turn.
 */
function turnApex(samples: Sample[], from: number, to: number, before: number, after: number): Sample | null {
  const ux = Math.sin(rad(before)) - Math.sin(rad(after)); // east component
  const uy = Math.cos(rad(before)) - Math.cos(rad(after)); // north component
  // Ending up on (nearly) the same heading, e.g. a full circle, has no corner to find
  if (Math.hypot(ux, uy) < 0.3) return null;
  const ref = samples[from];
  const cosLat = Math.cos(rad(ref.lat));
  let best = ref;
  let bestProj = -Infinity;
  for (let j = Math.max(0, from - 1); j <= Math.min(samples.length - 1, to + 1); j++) {
    const p = (samples[j].lon - ref.lon) * cosLat * ux + (samples[j].lat - ref.lat) * uy;
    if (p > bestProj) { bestProj = p; best = samples[j]; }
  }
  return best;
}

// --- wind ------------------------------------------------------------------

function isVote(turn: Turn) {
  const a = Math.abs(turn.delta);
  return a >= VOTE_MIN_TURN && a <= VOTE_MAX_TURN;
}

/** Overall wind direction from the turns, or null if there's too little to go on. */
function estimateWind(turns: Turn[], sailing: Sample[]): number | null {
  const votes = turns.filter(isVote).map((t) => t.mid);
  if (votes.length < MIN_VOTES) return null;

  // 1. Find the wind axis: tacks vote for W, gybes for W+180, so work modulo 180
  let bestAxis = 0;
  let bestScore = -1;
  for (let axis = 0; axis < 180; axis++) {
    let score = 0;
    for (const v of votes) {
      const d = axialDistance(axis, v);
      if (d < AXIS_KERNEL) score += 1 - d / AXIS_KERNEL;
    }
    if (score > bestScore) {
      bestScore = score;
      bestAxis = axis;
    }
  }

  // 2. Which end is upwind? Upwind has sailing either side of an empty no-go zone
  const a = upwindScore(bestAxis, sailing);
  const b = upwindScore(bestAxis + 180, sailing);
  const rough = a >= b ? bestAxis : norm(bestAxis + 180);

  // 3. Refine using the tacks and gybes that agree with it
  return orientedMean(votes, rough, AXIS_MATCH) ?? rough;
}

/** Sailing time either side of the candidate's no-go zone, minus time inside it. */
function upwindScore(wind: number, sailing: Sample[]): number {
  let port = 0, starboard = 0, noGo = 0;
  for (const s of sailing) {
    const twa = angleDelta(wind, s.heading);
    const abs = Math.abs(twa);
    if (abs < NO_GO_HALF_ANGLE) noGo += s.weight;
    else if (abs >= UPWIND_BAND_MIN && abs <= UPWIND_BAND_MAX) {
      if (twa > 0) port += s.weight;
      else starboard += s.weight;
    }
  }
  return Math.min(port, starboard) - 2 * noGo;
}

/**
 * Mean wind direction from turn mid-headings: those near `wind` are tacks and
 * count directly, those near the opposite direction are gybes and are flipped.
 */
function orientedMean(mids: number[], wind: number, tolerance: number): number | null {
  let x = 0, y = 0, n = 0;
  for (const m of mids) {
    let dir: number;
    let weight: number;
    if (Math.abs(angleDelta(wind, m)) <= tolerance) {
      dir = m;
      weight = 1;
    } else if (Math.abs(angleDelta(wind + 180, m)) <= tolerance) {
      dir = m + 180;
      weight = GYBE_VOTE_WEIGHT;
    } else continue;
    x += Math.cos(rad(dir)) * weight;
    y += Math.sin(rad(dir)) * weight;
    n++;
  }
  if (n === 0) return null;
  return norm(deg(Math.atan2(y, x)));
}

/** Wind direction over time, from the turns in sliding windows around the overall wind. */
function windSeries(turns: Turn[], overall: number, samples: Sample[]): WindSample[] {
  if (samples.length === 0) return [];
  const start = samples[0].t;
  const end = samples[samples.length - 1].t;
  const votes = turns.filter(isVote);
  const series: WindSample[] = [];

  for (let centre = start; centre <= end; centre += WIND_STEP_S * 1000) {
    const from = centre - (WIND_WINDOW_S * 1000) / 2;
    const to = centre + (WIND_WINDOW_S * 1000) / 2;
    const mids = votes.filter((v) => v.t >= from && v.t <= to).map((v) => v.mid);
    const agreeing = mids.filter(
      (m) =>
        Math.abs(angleDelta(overall, m)) <= WIND_SHIFT_LIMIT ||
        Math.abs(angleDelta(overall + 180, m)) <= WIND_SHIFT_LIMIT,
    );
    const direction =
      agreeing.length >= MIN_WINDOW_VOTES ? orientedMean(agreeing, overall, WIND_SHIFT_LIMIT) : null;
    series.push({ timestamp: centre, direction: direction ?? NaN });
  }

  // Fill windows without enough tacks/gybes from their neighbours (or the overall wind)
  const known = series.filter((s) => !Number.isNaN(s.direction));
  if (known.length === 0) {
    return [{ timestamp: start, direction: round1(overall) }];
  }
  for (const s of series) {
    if (Number.isNaN(s.direction)) s.direction = windAt(known, s.timestamp, overall);
  }

  // Light smoothing to take out window-to-window jitter
  return series.map((s, i) => {
    const neighbours = series.slice(Math.max(0, i - 1), i + 2);
    const ref = s.direction;
    const avg =
      ref + neighbours.reduce((acc, n) => acc + angleDelta(ref, n.direction), 0) / neighbours.length;
    return { timestamp: s.timestamp, direction: round1(norm(avg)) };
  });
}

// --- manoeuvres ------------------------------------------------------------

interface Crossing {
  type: "tack" | "gybe";
  /** Sample index where the line was crossed. */
  at: number;
  /** +1 turning to starboard, -1 to port. */
  direction: number;
}

/**
 * Tacks (bow through the wind) and gybes (stern through the wind), found by
 * following the heading through each turn. A turn can hold more than one, e.g.
 * a tack and an immediate tack back that never settled on the new heading, or
 * a penalty circle. Turns that cross neither are course changes and dropped.
 */
function classifyTurns(
  turns: Turn[],
  wind: WindSample[],
  overallWind: number,
  samples: Sample[],
  marks: CourseMark[],
): Manoeuvre[] {
  const crossings = turns.map((turn) => windCrossings(turn, samples, windAt(wind, turn.t, overallWind)));
  const roundings = findRoundings(turns, crossings, samples, marks);

  const manoeuvres: Manoeuvre[] = [];
  turns.forEach((turn, i) => {
    const rounding = roundings.get(i);
    if (rounding) {
      manoeuvres.push(roundingManoeuvre(turn, crossings[i], rounding));
      // A rounding that also held several tacks/gybes in quick succession keeps them too
      if (crossings[i].length > 1) manoeuvres.push(...turnManoeuvres(turn, crossings[i], samples));
    } else {
      manoeuvres.push(...turnManoeuvres(turn, crossings[i], samples));
    }
  });
  return manoeuvres.sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Which turns are mark roundings. With course marks: per pass of a mark, the
 * turn that came closest to it. Without: big course changes that crossed
 * neither the wind nor dead downwind (heading up or bearing away round a mark).
 */
function findRoundings(
  turns: Turn[],
  crossings: Crossing[][],
  samples: Sample[],
  marks: CourseMark[],
): Map<number, { mark: CourseMark | null }> {
  const roundings = new Map<number, { mark: CourseMark | null }>();

  if (marks.length === 0) {
    turns.forEach((turn, i) => {
      if (crossings[i].length === 0 && Math.abs(turn.delta) >= INFERRED_ROUNDING_MIN_TURN) {
        roundings.set(i, { mark: null });
      }
    });
    return roundings;
  }

  // Closest mark to each turn, measured over the turn's own path
  const near = turns.map((turn, i) => {
    if (crossings[i].length === 0 && Math.abs(turn.delta) < MIN_COURSE_CHANGE) return null;
    let best: { mark: CourseMark; distance: number } | null = null;
    for (const mark of marks) {
      for (let k = Math.max(0, turn.from - 1); k <= Math.min(samples.length - 1, turn.to + 1); k++) {
        const d = haversine(samples[k], mark);
        if (d <= MARK_RADIUS && (!best || d < best.distance)) best = { mark, distance: d };
      }
    }
    return best;
  });

  // Group consecutive turns at the same mark into one pass; the closest turn is the rounding
  let i = 0;
  while (i < turns.length) {
    const here = near[i];
    if (!here) {
      i++;
      continue;
    }
    let closest = i;
    let j = i + 1;
    while (j < turns.length && near[j]?.mark === here.mark && turns[j].t - turns[j - 1].t <= MARK_PASS_S * 1000) {
      if (near[j]!.distance < near[closest]!.distance) closest = j;
      j++;
    }
    roundings.set(closest, { mark: here.mark });
    i = j;
  }
  return roundings;
}

function roundingManoeuvre(turn: Turn, crossings: Crossing[], rounding: { mark: CourseMark | null }): Manoeuvre {
  return {
    type: "rounding",
    timestamp: turn.t,
    lat: turn.lat,
    lon: turn.lon,
    headingBefore: round1(norm(turn.before)),
    headingAfter: round1(norm(turn.after)),
    turnAngle: round1(turn.delta),
    speedBefore: round2(turn.speedBefore),
    speedAfter: round2(turn.speedAfter),
    ...(rounding.mark ? { markName: rounding.mark.name } : { inferred: true }),
    ...(crossings.length === 1 ? { via: crossings[0].type } : {}),
  };
}

/** The tacks, gybes or penalty turn in one turn; none if it crossed neither line. */
function turnManoeuvres(turn: Turn, crossings: Crossing[], samples: Sample[]): Manoeuvre[] {
  const manoeuvres: Manoeuvre[] = [];
  if (crossings.length === 0) return manoeuvres; // a course change on the same tack

  const types = new Set(crossings.map((c) => c.type));
  const oneWay = crossings.every((c) => c.direction === crossings[0].direction);
  if (crossings.length === 1 || (types.size === 2 && oneWay && Math.abs(turn.delta) >= PENALTY_MIN_TURN)) {
    // One manoeuvre for the whole turn, at its corner
    manoeuvres.push({
      type: crossings.length === 1 ? crossings[0].type : "penalty",
      timestamp: turn.t,
      lat: turn.lat,
      lon: turn.lon,
      headingBefore: round1(norm(turn.before)),
      headingAfter: round1(norm(turn.after)),
      turnAngle: round1(turn.delta),
      speedBefore: round2(turn.speedBefore),
      speedAfter: round2(turn.speedAfter),
    });
    return manoeuvres;
  }

  // Several manoeuvres in quick succession: place each where the line was crossed
  crossings.forEach((c, n) => {
    const s = samples[c.at];
    manoeuvres.push({
      type: c.type,
      timestamp: s.t,
      lat: s.lat,
      lon: s.lon,
      headingBefore: round1(norm(n === 0 ? turn.before : samples[Math.max(turn.from, c.at - 1)].heading)),
      headingAfter: round1(norm(n === crossings.length - 1 ? turn.after : samples[Math.min(turn.to, c.at + 1)].heading)),
      speedBefore: round2(n === 0 ? turn.speedBefore : pathSpeed(samples, c.at, -ENTRY_EXIT_SPEED_S)),
      speedAfter: round2(n === crossings.length - 1 ? turn.speedAfter : pathSpeed(samples, c.at, ENTRY_EXIT_SPEED_S)),
    });
  });
  return manoeuvres;
}

/**
 * Follow the true wind angle through a turn and record each time it crosses
 * 0° (bow through the wind: tack) or 180° (stern through the wind: gybe).
 * The angle is unwrapped, so the 180° lines sit at odd multiples of 180 and
 * the 0° lines at even ones.
 */
function windCrossings(turn: Turn, samples: Sample[], wind: number): Crossing[] {
  const path: { twa: number; at: number }[] = [];
  let twa = angleDelta(wind, turn.before);
  path.push({ twa, at: turn.from });
  twa += angleDelta(turn.before, samples[turn.from].heading);
  path.push({ twa, at: turn.from });
  for (let k = turn.from + 1; k <= turn.to; k++) {
    twa += angleDelta(samples[k - 1].heading, samples[k].heading);
    path.push({ twa, at: k });
  }
  twa += angleDelta(samples[turn.to].heading, turn.after);
  path.push({ twa, at: turn.to });

  // Which 180°-wide band the angle is in, only changing once it's clearly inside the next one
  const band = (x: number) => Math.floor(x / 180);
  const settled = (x: number) => {
    const into = x - band(x) * 180;
    return into >= CROSSING_MARGIN && into <= 180 - CROSSING_MARGIN;
  };
  const crossings: Crossing[] = [];
  let current = band(path[0].twa);
  let lastAt = path[0].at;
  for (const p of path) {
    const b = band(p.twa);
    if (b !== current && settled(p.twa)) {
      const step = b > current ? 1 : -1;
      for (let line = current; line !== b; line += step) {
        const boundary = step > 0 ? line + 1 : line; // the line crossed, in multiples of 180
        crossings.push({
          type: boundary % 2 === 0 ? "tack" : "gybe",
          // the crossing happened between the last settled sample and this one
          at: Math.round((lastAt + p.at) / 2),
          direction: step,
        });
      }
      current = b;
    }
    if (settled(p.twa)) lastAt = p.at;
  }
  return crossings;
}

function axialDistance(axis: number, angle: number): number {
  const d = Math.abs(angleDelta(axis, angle));
  return Math.min(d, 180 - d);
}

// --- maths -----------------------------------------------------------------

function circularMean(samples: Sample[]): { mean: number; r: number } | null {
  let x = 0, y = 0, w = 0;
  for (const s of samples) {
    const weight = s.weight || 1;
    x += Math.cos(rad(s.heading)) * weight;
    y += Math.sin(rad(s.heading)) * weight;
    w += weight;
  }
  if (w === 0) return null;
  return { mean: norm(deg(Math.atan2(y, x))), r: Math.hypot(x, y) / w };
}

/** Signed shortest difference b - a in degrees, -180..180. */
export function angleDelta(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

function norm(d: number): number {
  return ((d % 360) + 360) % 360;
}

function rad(d: number) {
  return (d * Math.PI) / 180;
}

function deg(r: number) {
  return (r * 180) / Math.PI;
}

function round1(x: number) {
  return Math.round(x * 10) / 10;
}

function round2(x: number) {
  return Math.round(x * 100) / 100;
}

function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function bearing(a: Types.Position, b: Types.Position): number {
  const dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLon);
  return norm(deg(Math.atan2(y, x)));
}
