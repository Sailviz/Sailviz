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
        ? { create: { tokenHash: entry.tokenHash } }
        : undefined,
      laps: {},
      numberLaps: 0,
      resultCode: "",
    },
    include: { laps: true, fleet: true },
  });
}
