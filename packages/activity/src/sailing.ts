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

const TURN_GAP_S = 8; // ignore this long either side of the turn itself
const TURN_SPAN_S = 25; // steady-heading windows extend this far from the turn
const MIN_TURN_ANGLE = 50;
const MIN_STEADINESS = 0.9; // mean resultant length of headings in the steady windows
const MIN_TURN_SPEED = 0.8; // m/s
const TURN_SEPARATION_S = 20;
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

// --- types ---------------------------------------------------------------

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
}

// --- entry point -----------------------------------------------------------

export function analyseSailing(track: Types.Position[]): SailingAnalysis {
  const samples = motionSamples(track);
  const sailing = samples.filter((s) => s.speed >= MIN_SAILING_SPEED);
  const turns = detectTurns(samples);

  const overall = estimateWind(turns, sailing);
  if (overall === null) {
    return { windDirection: null, wind: [], manoeuvres: [] };
  }

  const wind = windSeries(turns, overall, samples);
  const manoeuvres = classifyTurns(turns, wind, overall);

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

/** Sustained heading changes between two steady headings (wind not needed). */
function detectTurns(samples: Sample[]): Turn[] {
  interface Candidate {
    i: number;
    delta: number;
    before: { mean: number; speed: number };
    after: { mean: number; speed: number };
    /** Sample indices spanning the turn, from the end of the steady-before window to the start of the steady-after one. */
    from: number;
    to: number;
  }
  const candidates: Candidate[] = [];

  let bLo = 0, bHi = 0, aLo = 0, aHi = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = samples[i].t;
    // Sliding window indices: before = [t-SPAN, t-GAP], after = [t+GAP, t+SPAN]
    while (bLo < samples.length && samples[bLo].t < t - TURN_SPAN_S * 1000) bLo++;
    while (bHi < samples.length && samples[bHi].t <= t - TURN_GAP_S * 1000) bHi++;
    while (aLo < samples.length && samples[aLo].t < t + TURN_GAP_S * 1000) aLo++;
    while (aHi < samples.length && samples[aHi].t <= t + TURN_SPAN_S * 1000) aHi++;

    const before = steadyHeading(samples.slice(bLo, bHi));
    const after = steadyHeading(samples.slice(aLo, aHi));
    if (!before || !after) continue;

    const from = bHi - 1;
    const to = aLo;
    if (from < 0 || to >= samples.length) continue;
    const delta = integratedTurn(samples, from, to, before.mean, after.mean);
    if (Math.abs(delta) >= MIN_TURN_ANGLE) {
      candidates.push({ i, delta, before, after, from, to });
    }
  }

  // Keep the strongest turn in each neighbourhood
  candidates.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const accepted: Candidate[] = [];
  for (const c of candidates) {
    const t = samples[c.i].t;
    if (accepted.every((a) => Math.abs(samples[a.i].t - t) > TURN_SEPARATION_S * 1000)) {
      accepted.push(c);
    }
  }

  return accepted
    .map((c) => {
      const { entry, exit } = turnEntryExit(samples, c.from, c.to, c.before.mean, c.delta);
      const apex = turnApex(samples, c.i, c.before.mean, c.after.mean) ?? samples[Math.round((entry + exit) / 2)];
      return {
        t: apex.t,
        lat: apex.lat,
        lon: apex.lon,
        before: c.before.mean,
        after: c.after.mean,
        delta: c.delta,
        mid: norm(c.before.mean + c.delta / 2),
        speedBefore: pathSpeed(samples, entry, -ENTRY_EXIT_SPEED_S),
        speedAfter: pathSpeed(samples, exit, ENTRY_EXIT_SPEED_S),
      };
    })
    .sort((a, b) => a.t - b.t);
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
function turnApex(samples: Sample[], i: number, before: number, after: number): Sample | null {
  const centre = samples[i];
  const reach = (TURN_GAP_S + 4) * 1000;
  const cosLat = Math.cos(rad(centre.lat));
  const ux = Math.sin(rad(before)) - Math.sin(rad(after)); // east component
  const uy = Math.cos(rad(before)) - Math.cos(rad(after)); // north component
  // Ending up on (nearly) the same heading, e.g. a full circle, has no corner to find
  if (Math.hypot(ux, uy) < 0.3) return null;
  let best = centre;
  let bestProj = 0;
  for (let j = i; j >= 0 && samples[j].t >= centre.t - reach; j--) {
    const p = (samples[j].lon - centre.lon) * cosLat * ux + (samples[j].lat - centre.lat) * uy;
    if (p > bestProj) { bestProj = p; best = samples[j]; }
  }
  for (let j = i + 1; j < samples.length && samples[j].t <= centre.t + reach; j++) {
    const p = (samples[j].lon - centre.lon) * cosLat * ux + (samples[j].lat - centre.lat) * uy;
    if (p > bestProj) { bestProj = p; best = samples[j]; }
  }
  return best;
}

function steadyHeading(samples: Sample[]): { mean: number; speed: number } | null {
  if (samples.length < 3) return null;
  const m = circularMean(samples);
  if (!m || m.r < MIN_STEADINESS) return null;
  const speed = samples.reduce((a, s) => a + s.speed, 0) / samples.length;
  if (speed < MIN_TURN_SPEED) return null;
  return { mean: m.mean, speed };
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

/** Tacks (bow through the wind) and gybes (stern through the wind); other turns are dropped. */
function classifyTurns(turns: Turn[], wind: WindSample[], overallWind: number): Manoeuvre[] {
  const manoeuvres: Manoeuvre[] = [];
  for (const turn of turns) {
    const w = windAt(wind, turn.t, overallWind);
    // True wind angle: + means wind over the port side, - over starboard
    const twaBefore = angleDelta(w, turn.before);
    const twaAfter = twaBefore + turn.delta; // unwrapped along the path the bow took
    const lo = Math.min(twaBefore, twaAfter);
    const hi = Math.max(twaBefore, twaAfter);
    const crosses = (x: number) => lo < x && hi > x;

    const tacked = crosses(0) || crosses(360) || crosses(-360); // bow through the wind
    const gybed = crosses(180) || crosses(-180) || crosses(540) || crosses(-540); // stern through the wind

    let type: Manoeuvre["type"];
    if (tacked && gybed) type = "penalty"; // round in a circle
    else if (tacked) type = "tack";
    else if (gybed) type = "gybe";
    else continue; // a course change on the same tack (mark rounding, bear away...)

    manoeuvres.push({
      type,
      timestamp: turn.t,
      lat: turn.lat,
      lon: turn.lon,
      headingBefore: round1(norm(turn.before)),
      headingAfter: round1(norm(turn.after)),
      turnAngle: round1(turn.delta),
      speedBefore: round2(turn.speedBefore),
      speedAfter: round2(turn.speedAfter),
    });
  }
  return manoeuvres;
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
