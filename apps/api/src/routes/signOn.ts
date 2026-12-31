import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";
import * as Types from "@sailviz/types";
import { createEntry } from "../entries";
import { base } from "../orpc";
import { isDemoSeries } from "../raceAccess";
import { findBoats } from "./boats";
import { findTodaysRace } from "./race";

// Signing on from a phone, without a login. The club comes from the address on
// its poster, and everything else has to belong to that club.

// Far more than any race has, to limit what someone can do to a club's list.
const MAX_ENTRIES = 300;

async function findClub(slug: string) {
  // The database client always adds orgData to this.
  const club = (await prisma.organization.findUnique({
    where: { slug },
  })) as Types.Org | null;
  if (!club) throw new ORPCError("NOT_FOUND", { message: "Club not found" });
  return club;
}

// Today's races that haven't started, if the club has phone sign-on turned on.
// Practice races are left out.
async function findOpenRaces(club: Types.Org) {
  if (!club.orgData?.phoneSignOn) return [];
  const races = await findTodaysRace(club.id);
  const open: typeof races = [];
  for (const race of races) {
    const started = race.fleets.some((fleet) => fleet.startTime !== 0);
    if (started || race.abandoned || race.fleets.length === 0) continue;
    if (await isDemoSeries(race.seriesId)) continue;
    open.push(race);
  }
  return open;
}

export const signOn_club = base.signOn.club.handler(async ({ input }) => {
  const club = await findClub(input.slug);
  const races = await findOpenRaces(club);
  const boats = races.length > 0 ? await findBoats(club.id) : [];
  return {
    name: club.name,
    enabled: club.orgData?.phoneSignOn === true,
    races: races.map((race) => ({
      id: race.id,
      name: `${race.series.name} ${race.number}`,
      time: race.Time,
      type: race.Type,
      fleets: race.fleets.map((fleet) => ({
        id: fleet.id,
        name: fleet.fleetSettings.name,
      })),
    })),
    boats: boats.map(({ id, name, pursuitStartTime }) => ({
      id,
      name,
      pursuitStartTime,
    })),
  };
});

export const signOn_enter = base.signOn.enter.handler(async ({ input }) => {
  const club = await findClub(input.slug);
  const tokenHash = createHash("sha256").update(input.token).digest("hex");
  const saved = await prisma.entryClaim.findFirst({
    where: { tokenHash, result: { fleetId: input.fleetId } },
  });
  if (saved) return { id: saved.resultId };

  const race = (await findOpenRaces(club)).find((race) =>
    race.fleets.some((fleet) => fleet.id === input.fleetId),
  );
  if (!race) {
    throw new ORPCError("FORBIDDEN", {
      message: "This race isn't open for sign-on",
    });
  }
  const boats = await findBoats(club.id);
  if (!boats.some((boat) => boat.id === input.boatId)) {
    throw new ORPCError("BAD_REQUEST", { message: "Choose a class" });
  }
  const entries = await prisma.result.count({
    where: { fleet: { raceId: race.id }, isDeleted: false },
  });
  if (entries >= MAX_ENTRIES) {
    throw new ORPCError("FORBIDDEN", { message: "This race is full" });
  }
  const { id } = await createEntry({ ...input, tokenHash });
  return { id };
});
