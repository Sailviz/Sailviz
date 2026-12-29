import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { atRacePosition } from "./course";
import { timeLaps, type LapCourse } from "./lapTiming";
import { findRaceTracks } from "./raceTracking";

// The laps of every boat with a tracker, timed from its track. Worked out each
// time it is asked for, and never saved: the results still use the recorded laps.

const NOT_TIMED = {
  laps: [],
  from: null,
  to: null,
  late: false,
  gap: false,
};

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
        select: {
          startTime: true,
          results: {
            where: { isDeleted: false, trackableParticipantId: { not: null } },
            select: { id: true },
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
    return { status: null, problem: course, trackingError: null, boats: [] };
  }

  const { status, trackingError, boats } = await findRaceTracks(raceId);
  const tracks = new Map(boats.map((boat) => [boat.resultId, boat]));
  return {
    status,
    problem: null,
    trackingError,
    boats: race.fleets.flatMap(({ startTime, results }) =>
      results.map(({ id }) => {
        const track = tracks.get(id);
        const timing =
          track && startTime > 0
            ? timeLaps(track.positions, startTime * 1000, course)
            : NOT_TIMED;
        return { resultId: id, source: track?.source ?? null, ...timing };
      }),
    ),
  };
}
