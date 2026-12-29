import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { atRacePosition } from "./course";
import { placeBoats, progressAt, type Progress } from "./coursePlace";
import { timeLaps, type LapCourse } from "./lapTiming";
import { findRaceTracks } from "./raceTracking";

// The laps of every boat with a tracker, timed from its track. Worked out each
// time it is asked for, and never saved: the results still use the recorded laps.
// A pursuit race also gets the order its boats were in when time ran out.

const NOT_TIMED = {
  laps: [],
  from: null,
  to: null,
  late: false,
  gap: false,
};

// When the time of a pursuit race runs out, in ms. The first fleet's start counts
// for every boat, as it does on the race screen.
function pursuitEnd(gun: number, settings: unknown): number {
  const { pursuitLength } = settings as { pursuitLength?: number };
  return gun + (pursuitLength ?? 0) * 60_000;
}

// How long after the race's start each class starts, in seconds.
async function pursuitStarts(orgId: string): Promise<Map<string, number>> {
  const overrides = await prisma.boatOverride.findMany({
    where: { orgId },
    select: { boatId: true, pursuitStartTime: true },
  });
  return new Map(overrides.map((o) => [o.boatId, o.pursuitStartTime]));
}

// Returns why laps can't be timed on this course, if they can't.
function lapCourse(
  buoys: { id: string; isStartLine: boolean; lat: number; lon: number }[],
): LapCourse | string {
  // A course can list a buoy twice.
  const ends = [
    ...new Map(buoys.filter((b) => b.isStartLine).map((b) => [b.id, b])),
  ].map(([, buoy]) => buoy);
  const marks = buoys.filter((b) => !b.isStartLine);
  const [a, b] = ends;
  if (ends.length !== 2 || !a || !b) {
    return `Laps can't be timed: the race's course needs two start line buoys, but it has ${ends.length || "none"}.`;
  }
  if (a.lat === b.lat && a.lon === b.lon) {
    return "Laps can't be timed: both start line buoys are in the same place.";
  }
  if (marks.length === 0) {
    return "Laps can't be timed: the race's course has no marks besides the start line.";
  }
  return { line: [a, b], marks };
}

export async function findRaceLapTimes(raceId: string) {
  const race = await prisma.race.findUnique({
    where: { id: raceId },
    select: {
      Type: true,
      series: { select: { orgId: true, settings: true } },
      courseBuoys: {
        orderBy: { order: "asc" },
        select: {
          lat: true,
          lon: true,
          buoy: {
            select: { id: true, isStartLine: true, lat: true, lon: true },
          },
        },
      },
      fleets: {
        orderBy: { id: "asc" },
        select: {
          startTime: true,
          results: {
            where: { isDeleted: false, trackableParticipantId: { not: null } },
            select: { id: true, boatId: true, resultCode: true },
          },
        },
      },
    },
  });
  if (!race) throw new ORPCError("NOT_FOUND", { message: "Race not found" });

  const course = lapCourse(
    race.courseBuoys.map((mark) => atRacePosition(mark).buoy),
  );
  if (typeof course === "string") {
    return {
      status: null,
      problem: course,
      trackingError: null,
      end: null,
      boats: [],
    };
  }

  const { status, trackingError, boats } = await findRaceTracks(raceId);
  const tracks = new Map(boats.map((boat) => [boat.resultId, boat]));

  const pursuitGun =
    race.Type === "Pursuit" ? (race.fleets[0]?.startTime ?? 0) * 1000 : 0;
  const end =
    pursuitGun > 0 ? pursuitEnd(pursuitGun, race.series.settings) : null;
  const starts = end === null ? null : await pursuitStarts(race.series.orgId);

  const timed = race.fleets.flatMap(({ startTime, results }) =>
    results.map(({ id, boatId, resultCode }) => {
      const start = starts
        ? pursuitGun + (starts.get(boatId ?? "") ?? 0) * 1000
        : startTime * 1000;
      const track = tracks.get(id);
      const timing =
        track && start > 0
          ? timeLaps(track.positions, start, course, end ?? undefined)
          : NOT_TIMED;
      // Until time is up there is no order, and retired boats aren't in it.
      const progress =
        track && end !== null && end <= Date.now() && resultCode === ""
          ? progressAt(
              track.positions,
              start,
              end,
              timing.laps.map((lap) => lap.time),
              course,
            )
          : null;
      return { id, start, source: track?.source ?? null, timing, progress };
    }),
  );
  const places = placeBoats(
    timed.flatMap(({ id, progress }): { id: string; progress: Progress }[] =>
      progress ? [{ id, progress }] : [],
    ),
  );
  return {
    status,
    problem: null,
    trackingError,
    end,
    boats: timed.map(({ id, start, source, timing, progress }) => ({
      resultId: id,
      source,
      start,
      ...timing,
      place: places.get(id)?.place ?? null,
      closeTo: places.get(id)?.closeTo ?? [],
      outOfOrder: progress?.outOfOrder ?? false,
    })),
  };
}
