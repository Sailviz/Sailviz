import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import dayjs from "dayjs";
import prisma from "@sailviz/db";
import * as Types from "@sailviz/types";
import { createEntry, findPlace, saveSignOnProfile } from "../entries";
import { authed, base, findAuth, requireOrgOwner } from "../orpc";
import { isDemoSeries } from "../raceAccess";
import { findBoats } from "./boats";
import { findTodaysRace } from "./race";

// Signing on from a phone, with or without a login. The club comes from the address on
// its poster, and everything else has to belong to that club.

// Far more than any race has, to limit what someone can do to a club's list.
const MAX_ENTRIES = 300;

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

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

export const signOn_enter = base.signOn.enter.handler(
  async ({ input, context }) => {
    const club = await findClub(input.slug);
    const tokenHash = hash(input.token);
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
    const auth = input.isMine ? await findAuth(context.reqHeaders) : null;
    const userId = auth && !auth.isAnonymous ? auth.userId : undefined;
    const { id } = await createEntry({ ...input, userId, tokenHash });
    if (userId) await saveSignOnProfile(userId, input);
    return { id };
  },
);

export const signOn_entries = base.signOn.entries.handler(async ({ input }) => {
  const club = await findClub(input.slug);
  const claims = await prisma.entryClaim.findMany({
    where: {
      tokenHash: { in: input.tokens.map(hash) },
      claimedAt: null,
      result: {
        isDeleted: false,
        fleet: { race: { series: { orgId: club.id } } },
      },
    },
    include: {
      result: {
        include: {
          boat: true,
          fleet: { include: { race: { include: { series: true } } } },
        },
      },
    },
  });
  const today = dayjs().format("YYYY-MM-DD");
  return input.tokens.flatMap((token) => {
    const result = claims.find(
      (claim) => claim.tokenHash === hash(token),
    )?.result;
    if (!result) return [];
    const { race, startTime } = result.fleet!;
    return {
      token,
      race: `${race.series.name} ${race.number}`,
      isToday: race.Time.startsWith(today),
      helm: result.Helm,
      boat: `${result.boat?.name ?? ""} ${result.SailNumber}`,
      place: findPlace(result, race, startTime),
    };
  });
});

export const signOn_claim = authed.signOn.claim.handler(
  async ({ input, context }) => {
    const { userId, isAnonymous } = context.auth;
    if (isAnonymous) {
      throw new ORPCError("FORBIDDEN", { message: "Create an account first" });
    }
    let claimed = 0;
    for (const token of input.tokens) {
      const result = await prisma.$transaction(async (tx) => {
        const tokenHash = hash(token);
        // Two phones asking at once can't both get it: only one finds it unclaimed.
        const { count } = await tx.entryClaim.updateMany({
          where: { tokenHash, claimedAt: null },
          data: { claimedAt: new Date() },
        });
        if (count === 0) return null;
        const claim = await tx.entryClaim.findUniqueOrThrow({
          where: { tokenHash },
        });
        return tx.result.update({
          where: { id: claim.resultId },
          data: { userId },
          include: {
            fleet: { include: { race: { include: { series: true } } } },
          },
        });
      });
      if (!result) continue;
      claimed++;
      await saveSignOnProfile(userId, {
        helm: result.Helm,
        crew: result.Crew,
        boatId: result.boatId!,
        sailNumber: result.SailNumber,
      });
      // A new account starts with this club. Anyone who has favourites keeps
      // the ones they chose.
      const favourites = await prisma.userFavouriteOrgs.count({
        where: { userId },
      });
      if (favourites === 0) {
        const { orgId } = result.fleet!.race.series;
        await prisma.userFavouriteOrgs.create({ data: { userId, orgId } });
      }
    }
    return { claimed };
  },
);

export const signOn_setEnabled = authed.signOn.setEnabled.handler(
  async ({ input, context }) => {
    await prisma.orgData.update({
      where: { organizationId: requireOrgOwner(context.auth) },
      data: { phoneSignOn: input.enabled },
    });
  },
);
