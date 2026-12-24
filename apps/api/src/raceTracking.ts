import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { trackableConnection, trackableFor } from "./trackable";

// A race's event in Trackable: made with the race, started with its start
// sequence, and stopped when it is scored or abandoned. A finished event can't be
// started again.

function findTrackedRace(raceId: string) {
  return prisma.race.findUniqueOrThrow({
    where: { id: raceId },
    select: {
      id: true,
      number: true,
      trackableEventId: true,
      abandoned: true,
      series: { select: { name: true, orgId: true } },
    },
  });
}

const eventName = (race: { number: number; series: { name: string } }) =>
  `${race.series.name} - ${race.number}`;

function reasonFor(error: unknown): string {
  if (error instanceof ORPCError) return error.message;
  console.error("Race tracking failed:", error);
  return "Something went wrong in SailViz";
}

export async function createRaceEvent(raceId: string): Promise<void> {
  const race = await findTrackedRace(raceId);
  if (race.trackableEventId) return;
  const trackable = await trackableFor(race.series.orgId);
  const event = await trackable.event.create({ name: eventName(race) });
  // If two people did this at once, keep the first event.
  await prisma.race.updateMany({
    where: { id: raceId, trackableEventId: null },
    data: { trackableEventId: event.id },
  });
}

// For a new race, which is added whether or not Trackable can be reached. The
// race's page offers to create the event later.
export async function createEventForNewRace(
  raceId: string,
  orgId: string,
): Promise<void> {
  try {
    const { enabled, connection } = await trackableConnection(orgId);
    if (enabled && connection) await createRaceEvent(raceId);
  } catch (error) {
    console.error(`Race ${raceId} has no Trackable event:`, reasonFor(error));
  }
}

export interface StartOutcome {
  // Why tracking didn't start; null if it did.
  reason: string | null;
  // Earlier races of this club that still hold one of this race's trackers.
  blockedBy: { raceId: string; name: string }[];
}

// Starting an event that is already running (after a reset) only repeats the
// command to its trackers.
export async function startRaceEvent(raceId: string): Promise<StartOutcome> {
  const race = await findTrackedRace(raceId);
  const eventId = race.trackableEventId;
  if (race.abandoned) {
    return { reason: "This race was abandoned", blockedBy: [] };
  }
  if (!eventId) {
    return { reason: "This race isn't set up in Trackable", blockedBy: [] };
  }
  try {
    const trackable = await trackableFor(race.series.orgId);
    try {
      await trackable.event.start({ eventId });
      return { reason: null, blockedBy: [] };
    } catch (error) {
      if (!(error instanceof ORPCError) || error.code !== "CONFLICT") {
        throw error;
      }
      return {
        reason: error.message,
        blockedBy: await findBlockingRaces(eventId, race.series.orgId),
      };
    }
  } catch (error) {
    return { reason: reasonFor(error), blockedBy: [] };
  }
}

// A tracker can only be in one running event. Finds the races whose events hold
// this event's trackers. Events made in Trackable itself have no race, so they
// are left out: they aren't SailViz's to stop.
async function findBlockingRaces(eventId: string, orgId: string) {
  const trackable = await trackableFor(orgId);
  const [event, { events }] = await Promise.all([
    trackable.event.find({ eventId }),
    // Newest first.
    trackable.event.all({ page: 1, pageSize: 100, search: null }),
  ]);
  const trackers = new Set(event.participants.map((p) => p.Device?.id));
  trackers.delete(undefined);
  const holding = events.filter(
    (other) =>
      other.id !== eventId &&
      other.status === "RUNNING" &&
      other.participants.some((p) => trackers.has(p.Device?.id)),
  );
  const races = await prisma.race.findMany({
    where: {
      trackableEventId: { in: holding.map((other) => other.id) },
      series: { orgId },
    },
    select: { id: true, number: true, series: { select: { name: true } } },
  });
  return races.map((race) => ({ raceId: race.id, name: eventName(race) }));
}

// Returns why tracking couldn't be stopped, or null if it isn't running now.
export async function stopRaceEvent(raceId: string): Promise<string | null> {
  const race = await findTrackedRace(raceId);
  if (!race.trackableEventId) return null;
  try {
    const { enabled } = await trackableConnection(race.series.orgId);
    if (!enabled) return null;
    const trackable = await trackableFor(race.series.orgId);
    await trackable.event.stop({ eventId: race.trackableEventId });
    return null;
  } catch (error) {
    // Never started, already finished, or deleted in Trackable.
    if (
      error instanceof ORPCError &&
      ["CONFLICT", "NOT_FOUND"].includes(error.code)
    ) {
      return null;
    }
    return reasonFor(error);
  }
}
