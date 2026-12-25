import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { trackableConnection, trackableFor } from "./trackable";

// A race's event in Trackable: made with the race, started with its start
// sequence, and stopped when it is scored or abandoned. A finished event can't be
// started again.
//
// Only boats with a tracker are in the event, as its participants. Trackable lets
// trackers change until the event starts.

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

interface Position {
  lat: number;
  lon: number;
  timestamp: number;
}

// High-res logs hold several points a second, more than a replay can show.
function onePerSecond(positions: Position[]): Position[] {
  let second = NaN;
  return positions.filter(({ timestamp }) => {
    const previous = second;
    second = Math.floor(timestamp / 1000);
    return second !== previous;
  });
}

// The best track there is for one boat: its high-res log, with the live points
// from before and after it in case only part of the log was uploaded.
function bestTrack(live: Position[], highres: Position[]): Position[] {
  if (highres.length === 0) return live;
  const from = highres[0].timestamp;
  const to = highres[highres.length - 1].timestamp;
  return [
    ...live.filter((p) => p.timestamp < from),
    ...onePerSecond(highres),
    ...live.filter((p) => p.timestamp > to),
  ];
}

// Every tracked boat's positions, for the replay.
export async function findRaceTracks(raceId: string) {
  const race = await prisma.race.findUnique({
    where: { id: raceId },
    select: {
      trackableEventId: true,
      series: { select: { orgId: true } },
      fleets: {
        select: {
          results: {
            where: { isDeleted: false },
            select: { id: true, trackableParticipantId: true },
          },
        },
      },
    },
  });
  if (!race) throw new ORPCError("NOT_FOUND", { message: "Race not found" });
  const eventId = race.trackableEventId;
  if (!eventId) return { status: null, boats: [] };

  const trackable = await trackableFor(race.series.orgId);
  const { status } = await trackable.event.find({ eventId });
  const [live, highres] =
    status === "DRAFT"
      ? [[], []]
      : await Promise.all([
          trackable.event.tracks({ eventId, highres: false }),
          trackable.event.tracks({ eventId, highres: true }),
        ]);
  const byParticipant = (tracks: typeof live) =>
    new Map(tracks.map((track) => [track.participantId, track.positions]));
  const liveTracks = byParticipant(live);
  const highresTracks = byParticipant(highres);

  const boats = race.fleets
    .flatMap((fleet) => fleet.results)
    .flatMap(({ id, trackableParticipantId }) => {
      if (!trackableParticipantId) return [];
      const boatHighres = highresTracks.get(trackableParticipantId) ?? [];
      return {
        resultId: id,
        highres: boatHighres.length > 0,
        positions: bestTrack(
          liveTracks.get(trackableParticipantId) ?? [],
          boatHighres,
        ),
      };
    });
  return { status, boats };
}

// When each boat's tracker was last heard, for the race officer.
export async function findTrackerStatus(raceId: string) {
  const race = await prisma.race.findUniqueOrThrow({
    where: { id: raceId },
    select: {
      trackableEventId: true,
      series: { select: { orgId: true } },
      fleets: {
        select: {
          results: {
            where: { isDeleted: false },
            select: { id: true, trackableParticipantId: true },
          },
        },
      },
    },
  });
  const eventId = race.trackableEventId;
  if (!eventId) return { status: null, positionRate: 0, boats: [] };

  const trackable = await trackableFor(race.series.orgId);
  const [event, latest] = await Promise.all([
    trackable.event.find({ eventId }),
    trackable.event.latest({ eventId }),
  ]);
  const byParticipant = new Map(latest.map((l) => [l.participantId, l]));
  const now = Date.now();
  const boats = race.fleets
    .flatMap((fleet) => fleet.results)
    .flatMap(({ id, trackableParticipantId }) => {
      const state =
        trackableParticipantId && byParticipant.get(trackableParticipantId);
      if (!state) return [];
      const { lastHeard, battery } = state;
      return {
        resultId: id,
        // An age rather than a time, as the browser's clock may be wrong.
        heardAgo: lastHeard === null ? null : Math.max(0, now - lastHeard),
        battery,
      };
    });
  return { status: event.status, positionRate: event.positionRate, boats };
}

// Trackers answer as soon as they are asked, over the same radio channel, so
// they are asked one at a time.
const ASK_EVERY_MS = 1_000;
const checking = new Set<string>();

// Asks each of the race's trackers for its status, which they answer even with
// their GPS off. The replies show up in findTrackerStatus. Returns after asking
// the first one.
export async function checkTrackers(
  raceId: string,
): Promise<{ asked: number; gateways: number }> {
  const race = await findTrackedRace(raceId);
  if (!race.trackableEventId) return { asked: 0, gateways: 0 };
  const trackable = await trackableFor(race.series.orgId);
  const event = await trackable.event.find({ eventId: race.trackableEventId });
  if (event.status !== "DRAFT") {
    throw new ORPCError("CONFLICT", {
      message: "Tracking has started, so the trackers report by themselves",
    });
  }
  if (checking.has(raceId)) {
    throw new ORPCError("CONFLICT", {
      message: "The trackers are already being checked",
    });
  }
  const ids = event.participants.flatMap((p) => (p.Device ? p.Device.id : []));
  const [first, ...rest] = ids;
  if (!first) return { asked: 0, gateways: 0 };

  const ask = (id: string) =>
    trackable.device.command({ id, command: "status" });
  checking.add(raceId);
  try {
    const { gateways } = await ask(first);
    if (gateways === 0) {
      checking.delete(raceId);
      return { asked: 0, gateways };
    }
    void (async () => {
      for (const id of rest) {
        await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
        await ask(id).catch((error) =>
          console.error(`Could not check tracker ${id}:`, reasonFor(error)),
        );
      }
      checking.delete(raceId);
    })();
    return { asked: ids.length, gateways };
  } catch (error) {
    checking.delete(raceId);
    throw error;
  }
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

function findTrackedEntry(resultId: string) {
  return prisma.result.findUniqueOrThrow({
    where: { id: resultId },
    select: {
      Helm: true,
      SailNumber: true,
      trackableParticipantId: true,
      fleet: {
        select: {
          race: {
            select: {
              trackableEventId: true,
              series: { select: { orgId: true } },
            },
          },
        },
      },
    },
  });
}

function linkEntry(resultId: string, participantId: string | null) {
  return prisma.result.update({
    where: { id: resultId },
    data: { trackableParticipantId: participantId },
  });
}

async function addParticipant(
  resultId: string,
  trackerId: string,
): Promise<void> {
  const entry = await findTrackedEntry(resultId);
  const race = entry.fleet?.race;
  if (!race?.trackableEventId) {
    throw new ORPCError("CONFLICT", {
      message: "This race isn't set up in Trackable",
    });
  }
  const trackable = await trackableFor(race.series.orgId);
  const participant = await trackable.participant.create({
    eventId: race.trackableEventId,
    name: participantName(entry),
    deviceId: trackerId,
    externalId: resultId,
  });
  await linkEntry(resultId, participant.id);
}

const participantName = (entry: { SailNumber: string; Helm: string }) =>
  `${entry.SailNumber} ${entry.Helm}`;

const isNotFound = (error: unknown) =>
  error instanceof ORPCError && error.code === "NOT_FOUND";

async function removeParticipant(
  orgId: string,
  participantId: string,
): Promise<void> {
  const trackable = await trackableFor(orgId);
  try {
    await trackable.participant.remove({ participantId });
  } catch (error) {
    // Already deleted in Trackable.
    if (!isNotFound(error)) throw error;
  }
}

async function usesTrackable(orgId: string): Promise<boolean> {
  const { enabled, connection } = await trackableConnection(orgId);
  return enabled && connection !== null;
}

// The functions below run after the entry itself is saved, and never undo it: a
// boat can race without being tracked. They return what went wrong, or null.

export async function trackNewEntry(
  resultId: string,
  trackerId: string,
): Promise<string | null> {
  try {
    await addParticipant(resultId, trackerId);
    return null;
  } catch (error) {
    return reasonFor(error);
  }
}

export interface EntryChange {
  renamed: boolean;
  // The club and race it was in before, if it moved to another race.
  movedFrom: { orgId: string } | null;
  // Undefined leaves the tracker alone, null takes it off the boat.
  trackerId: string | null | undefined;
}

export async function updateEntryTracking(
  resultId: string,
  change: EntryChange,
): Promise<string | null> {
  try {
    const entry = await findTrackedEntry(resultId);
    const participantId = entry.trackableParticipantId;
    const orgId = entry.fleet!.race.series.orgId;
    if (!participantId) {
      if (change.trackerId) await addParticipant(resultId, change.trackerId);
      return null;
    }
    // Without a new tracker to set up, a club that stopped using Trackable
    // shouldn't hear about it.
    if (!change.trackerId && !(await usesTrackable(orgId))) return null;

    if (change.movedFrom) {
      const { orgId: oldOrgId } = change.movedFrom;
      let trackerId = change.trackerId;
      if (trackerId === undefined) {
        trackerId = await findTracker(oldOrgId, participantId);
      }
      await removeParticipant(oldOrgId, participantId);
      await linkEntry(resultId, null);
      if (trackerId) await addParticipant(resultId, trackerId);
      return null;
    }

    const trackable = await trackableFor(orgId);
    try {
      // On its own, so that a refused tracker doesn't stop the new name.
      if (change.renamed) {
        await trackable.participant.update({
          participantId,
          name: participantName(entry),
        });
      }
      if (change.trackerId !== undefined) {
        // Also when clearing: Trackable refuses this once the event has started,
        // but would still allow the boat to be removed.
        await trackable.participant.update({
          participantId,
          deviceId: change.trackerId,
        });
      }
    } catch (error) {
      // Either the new tracker doesn't exist, or the participant was deleted in
      // Trackable. Only the second is put right here.
      if (!isNotFound(error)) throw error;
      if (await participantExists(orgId, participantId)) throw error;
      await linkEntry(resultId, null);
      if (change.trackerId) await addParticipant(resultId, change.trackerId);
      return null;
    }
    if (change.trackerId === null) {
      await removeParticipant(orgId, participantId);
      await linkEntry(resultId, null);
    }
    return null;
  } catch (error) {
    return reasonFor(error);
  }
}

async function findTracker(
  orgId: string,
  participantId: string,
): Promise<string | null> {
  const trackable = await trackableFor(orgId);
  try {
    const participant = await trackable.participant.find({ participantId });
    return participant.Device?.id ?? null;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function participantExists(
  orgId: string,
  participantId: string,
): Promise<boolean> {
  const trackable = await trackableFor(orgId);
  try {
    await trackable.participant.find({ participantId });
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

export async function untrackDeletedEntry(
  orgId: string,
  participantId: string,
): Promise<string | null> {
  try {
    if (await usesTrackable(orgId)) {
      await removeParticipant(orgId, participantId);
    }
    return null;
  } catch (error) {
    return reasonFor(error);
  }
}
