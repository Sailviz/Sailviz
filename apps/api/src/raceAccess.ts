import { ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";
import type { AuthInfo } from "./orpc";

// Who may run a race: any member of its club. Practice mode (/Demo) is the
// exception: anyone logged in, even anonymously, may run races in the demo
// series.

// What the checks need to know about a race.
export const raceAccessSelect = {
  id: true,
  seriesId: true,
  abandoned: true,
  series: { select: { orgId: true } },
  fleets: { select: { startTime: true } },
} as const;

export interface RaceAccess {
  id: string;
  seriesId: string;
  abandoned: boolean;
  series: { orgId: string };
  fleets: { startTime: number }[];
}

export async function isDemoSeries(seriesId: string): Promise<boolean> {
  const config = await prisma.globalConfig.findFirst();
  return config?.demoSeriesId === seriesId;
}

async function isDemoRace(race: RaceAccess): Promise<boolean> {
  const config = await prisma.globalConfig.findFirst();
  // demoDataId is the race each demo is copied from, so it stays protected
  // even if it is in the demo series.
  return (
    config?.demoSeriesId === race.seriesId && config.demoDataId !== race.id
  );
}

export async function canRunRace(
  auth: AuthInfo,
  race: RaceAccess,
): Promise<boolean> {
  return race.series.orgId === auth.orgId || (await isDemoRace(race));
}

export async function assertCanRunRace(
  auth: AuthInfo,
  race: RaceAccess | null | undefined,
  what = "Race",
): Promise<void> {
  if (!race || !(await canRunRace(auth, race))) {
    throw new ORPCError("NOT_FOUND", { message: `${what} not found` });
  }
}

export function findRaceAccess(raceId: string) {
  return prisma.race.findUnique({
    where: { id: raceId },
    select: raceAccessSelect,
  });
}

export async function findFleetRaceAccess(fleetId: string) {
  const fleet = await prisma.fleet.findUnique({
    where: { id: fleetId },
    select: { race: { select: raceAccessSelect } },
  });
  return fleet?.race;
}

// Sailors enter themselves without being members of the club. They need a real
// account, and can't enter or change anything once the start sequence begins
// (which is when the fleets get their start times).
export function assertSignOnOpen(auth: AuthInfo, race: RaceAccess): void {
  if (auth.isAnonymous) {
    throw new ORPCError("FORBIDDEN", { message: "Create an account first" });
  }
  if (race.abandoned) {
    throw new ORPCError("CONFLICT", { message: "This race was abandoned" });
  }
  if (race.fleets.some((fleet) => fleet.startTime !== 0)) {
    throw new ORPCError("CONFLICT", {
      message: "Sign-on has closed for this race",
    });
  }
}
