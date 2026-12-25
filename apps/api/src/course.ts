import prisma from "@sailviz/db";

// Clubs reuse their buoys, and moveable ones are somewhere else each time. So a
// race keeps its own copy of its buoys' positions from when it starts. Before
// that, it shows wherever the buoys are now.

async function hasStarted(raceId: string): Promise<boolean> {
  const started = await prisma.fleet.count({
    where: { raceId, startTime: { not: 0 } },
  });
  return started > 0;
}

interface Position {
  lat: number;
  lon: number;
}

// Shows the buoy where it was for this race.
export function atRacePosition<
  T extends { lat: number | null; lon: number | null; buoy: Position },
>(mark: T): T {
  const { lat, lon, buoy } = mark;
  if (lat === null || lon === null) return mark;
  return { ...mark, buoy: { ...buoy, lat, lon } };
}

// Called when a fleet's start time changes: at the start, and when a race is
// reset, which lets its buoys move again.
export async function keepCoursePositions(raceId: string): Promise<void> {
  if (!(await hasStarted(raceId))) {
    await prisma.courseBuoy.updateMany({
      where: { raceId },
      data: { lat: null, lon: null },
    });
    return;
  }
  const marks = await prisma.courseBuoy.findMany({
    where: { raceId, lat: null },
    select: { id: true, buoy: { select: { lat: true, lon: true } } },
  });
  await prisma.$transaction(
    marks.map(({ id, buoy }) =>
      prisma.courseBuoy.update({
        where: { id },
        data: { lat: buoy.lat, lon: buoy.lon },
      }),
    ),
  );
}

// The course every new race begins with: the club's start line. Empty if the club
// doesn't have exactly two start line buoys, as there is no telling which to use.
export async function defaultCourse(
  orgId: string,
): Promise<{ buoyId: string; order: number; side: string }[]> {
  const ends = await prisma.buoy.findMany({
    where: { orgId, isStartLine: true },
    orderBy: { name: "asc" },
    select: { id: true },
  });
  if (ends.length !== 2) return [];
  return ends.map(({ id }, order) => ({ buoyId: id, order, side: "port" }));
}

// The position to keep for a buoy put into a race's course. Null before the start.
export async function positionForRace(
  raceId: string,
  buoyId: string,
): Promise<{ lat: number | null; lon: number | null }> {
  if (!(await hasStarted(raceId))) return { lat: null, lon: null };
  return prisma.buoy.findUniqueOrThrow({
    where: { id: buoyId },
    select: { lat: true, lon: true },
  });
}
