import * as Types from "@sailviz/types";
import { analyseSailing, type CourseMark } from "./sailing";
import { detectLaps, inferMarks, type MarksSource, type StartLine } from "./laps";

export interface ActivityAnalysis {
  distance: number;
  maxSpeed: number;
  segments: any;
  laps: Types.LapAnalysis;
  windDirection: number | null;
  wind: Types.WindSample[];
  manoeuvres: Types.Manoeuvre[];
}

/**
 * @param courseBuoys The race's course, if the activity is linked to one
 * @param userMarks Marks the user placed or adjusted for this activity, if any
 */
export function computeAnalysis(
  track: Types.Position[],
  courseBuoys: Types.CourseBuoyType[],
  userMarks: CourseMark[] | null = null,
): ActivityAnalysis {
  if (track.length < 2) {
    return {
      distance: 0,
      maxSpeed: 0,
      segments: {},
      laps: { method: "none", mark: null, laps: [], marks: [], marksSource: "none" },
      windDirection: null,
      wind: [],
      manoeuvres: [],
    };
  }

  let distance = 0;
  let maxSpeed = 0;
  let segments = {};

  const result = calculateDistanceAndSpeed(track);
  console.log(
    `[analysis] Calculated distance: ${result.distance}, maxSpeed: ${result.maxSpeed}`,
  );
  distance = result.distance;
  maxSpeed = result.maxSpeed;

  // Course marks, in order of preference: the race's own (not the start/finish line ends),
  // ones the user placed, or ones inferred from where the boat keeps turning
  const raceMarks: CourseMark[] = courseBuoys
    .filter((cb) => !cb.buoy.isStartLine)
    .sort((a, b) => a.order - b.order)
    .map((cb) => ({ name: cb.buoy.name, lat: cb.buoy.lat, lon: cb.buoy.lon }));
  let marks: CourseMark[];
  let marksSource: MarksSource;
  let sailing: ReturnType<typeof analyseSailing>;
  if (raceMarks.length > 0) {
    marks = raceMarks;
    marksSource = "race";
    sailing = analyseSailing(track, marks);
  } else if (userMarks && userMarks.length > 0) {
    marks = userMarks;
    marksSource = "user";
    sailing = analyseSailing(track, marks);
  } else {
    // First pass without marks finds the turns; marks are inferred from them, then roundings are matched to those
    const firstPass = analyseSailing(track, []);
    marks = inferMarks(firstPass.manoeuvres);
    marksSource = marks.length > 0 ? "inferred" : "none";
    sailing = marks.length > 0 ? analyseSailing(track, marks) : firstPass;
  }
  console.log(
    `[analysis] Wind: ${sailing.windDirection ?? "unknown"}, tacks: ${sailing.manoeuvres.filter((m) => m.type === "tack").length}, gybes: ${sailing.manoeuvres.filter((m) => m.type === "gybe").length}, roundings: ${sailing.manoeuvres.filter((m) => m.type === "rounding").length}, marks (${marksSource}): ${marks.length}`,
  );

  const { startLine, error } = findStartLine(courseBuoys);
  if (error) console.error(`[analysis] ${error}`);

  // Without its line a race's laps aren't timed at all, rather than somewhere else. The rest is still saved.
  const laps: Types.LapAnalysis = error
    ? { method: "none", mark: null, laps: [], marks, marksSource, error }
    : detectLaps(track, startLine, marks, marksSource, sailing.manoeuvres, {
        series: sailing.wind,
        overall: sailing.windDirection,
      });
  console.log(
    `[analysis] Laps (${laps.method}): ${laps.laps.map((l) => `R${l.race}L${l.number} ${(l.duration / 1000).toFixed(0)}s`).join(", ") || "none"}`,
  );

  return {
    distance,
    maxSpeed,
    segments,
    laps,
    ...sailing,
  };
}

// The ends of the line are the course's two buoys marked "Start line". A course can list a buoy twice (start and
// finish), which counts once. Without a course there is no line to expect.
function findStartLine(courseBuoys: Types.CourseBuoyType[]): { startLine: StartLine | null; error?: string } {
  if (courseBuoys.length === 0) return { startLine: null };
  const ends = [...new Map(courseBuoys.filter((cb) => cb.buoy.isStartLine).map((cb) => [cb.buoy.id, cb.buoy])).values()];
  if (ends.length !== 2) {
    return {
      startLine: null,
      error: `Laps can't be timed: the race's course needs two start line buoys, but it has ${ends.length || "none"}.`,
    };
  }
  return { startLine: { a: ends[0], b: ends[1] } };
}

function calculateDistanceAndSpeed(points: Types.Position[]): {
  distance: number;
  maxSpeed: number;
} {
  let distance = 0;
  let maxSpeed = 0;

  // Total distance
  for (let i = 1; i < points.length; i++) {
    distance += haversine(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon,
    );
  }

  // Max speed kept up for at least 5 seconds, however many points that is
  let end = 0;
  let windowDistance = 0;
  const step = (i: number) =>
    haversine(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon,
    );
  for (let start = 0; start < points.length; start++) {
    if (start > 0) windowDistance -= step(start);
    while (
      end < points.length - 1 &&
      points[end].timestamp - points[start].timestamp < 5000
    ) {
      windowDistance += step(++end);
    }
    if (points[end].timestamp - points[start].timestamp < 5000) break;

    const dt = (points[end].timestamp - points[start].timestamp) / 1000;

    if (dt <= 0) continue;

    const speed = windowDistance / dt;

    maxSpeed = Math.max(maxSpeed, speed);
  }

  return {
    distance,
    maxSpeed,
  };
}

//
// Utility functions
//

function degToRad(d: number): number {
  return (d * Math.PI) / 180;
}

function haversine(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000; // meters
  const dLat = degToRad(lat2 - lat1);
  const dLon = degToRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(degToRad(lat1)) *
      Math.cos(degToRad(lat2)) *
      Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
