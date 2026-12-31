import { ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";

interface NewEntry {
  fleetId: string;
  helm: string;
  crew: string;
  boatId: string;
  sailNumber: string;
  userId?: string;
  // Only for entries made on a phone without a login.
  tokenHash?: string;
}

// Adds a boat to a race, however it was signed on. Whether the caller may enter
// it is up to them to check first.
export async function createEntry(entry: NewEntry) {
  const existing = await prisma.result.findFirst({
    where: {
      fleetId: entry.fleetId,
      boatId: entry.boatId,
      SailNumber: entry.sailNumber,
      isDeleted: false,
    },
  });
  if (existing) {
    throw new ORPCError("CONFLICT", {
      message: "This boat is already entered",
    });
  }
  return prisma.result.create({
    data: {
      Helm: entry.helm,
      Crew: entry.crew,
      SailNumber: entry.sailNumber,
      finishTime: 0,
      CorrectedTime: 0,
      PursuitPosition: 0,
      HandicapPosition: 0,
      isDeleted: false,
      fleet: { connect: { id: entry.fleetId } },
      boat: { connect: { id: entry.boatId } },
      user: entry.userId ? { connect: { id: entry.userId } } : undefined,
      claim: entry.tokenHash
        ? {
            create: {
              tokenHash: entry.tokenHash,
              claimedAt: entry.userId ? new Date() : null,
            },
          }
        : undefined,
      laps: {},
      numberLaps: 0,
      resultCode: "",
    },
    include: { laps: true, fleet: true },
  });
}

// Keeps the names and boat of a sailor's entry, to fill them in next time.
export async function saveSignOnProfile(
  userId: string,
  entry: { helm: string; crew: string; boatId: string; sailNumber: string },
) {
  const boat = {
    userId,
    Helm: entry.helm,
    SailNumber: entry.sailNumber,
    boatId: entry.boatId,
  };
  const saved = await prisma.signOnProfile.findFirst({ where: boat });
  if (!saved) {
    await prisma.signOnProfile.create({ data: { ...boat, Crew: entry.crew } });
  }
}

// A sailor's position or result code, or null until the race has a result.
export function findPlace(
  result: {
    resultCode: string;
    HandicapPosition: number;
    PursuitPosition: number;
  },
  race: { Type: string; abandoned: boolean; series: { settings: unknown } },
  startTime: number,
): string | null {
  if (race.abandoned) return null;
  if (result.resultCode !== "") return result.resultCode;
  if (race.Type !== "Pursuit") {
    // set when the results are calculated
    return result.HandicapPosition > 0 ? String(result.HandicapPosition) : null;
  }
  // Pursuit positions change all through the race, so wait until it is over.
  const { pursuitLength } = race.series.settings as { pursuitLength: number };
  const isOver =
    startTime !== 0 && startTime + pursuitLength * 60 < Date.now() / 1000;
  return isOver && result.PursuitPosition > 0
    ? String(result.PursuitPosition)
    : null;
}
