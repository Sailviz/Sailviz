import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { readPositions, trackerKeyPrefix } from "./activityTrack";
import { reasonFor, trackableConnection, trackableFor } from "./trackable";
import { wakeTrackers } from "./wakeTrackers";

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

// Every measurement is used, twice a second. A log's 0,0 rows only have its other
// sensors, from when the GPS didn't know where it was.
export function withPosition(positions: Position[]): Position[] {
  return positions
    .filter(({ lat, lon }) => lat !== 0 || lon !== 0)
    .map(({ lat, lon, timestamp }) => ({ lat, lon, timestamp }));
}

type TrackSource = "highres" | "upload" | "live";

// A tracker's own track: its high-res log, with the live points from before and
// after it in case only part of the log was uploaded.
function trackerTrack(live: Position[], highres: Position[]): Position[] {
  if (highres.length === 0) return live;
  const from = highres[0].timestamp;
  const to = highres[highres.length - 1].timestamp;
  return [
    ...live.filter((p) => p.timestamp < from),
    ...highres,
    ...live.filter((p) => p.timestamp > to),
  ];
}

async function findTrackerTracks(orgId: string, eventId: string) {
  const trackable = await trackableFor(orgId);
  const { status } = await trackable.event.find({ eventId });
  const [live, highres] =
    status === "DRAFT"
      ? [[], []]
      : await Promise.all([
          trackable.event.tracks({ eventId, highres: false }),
          trackable.event.tracks({ eventId, highres: true }),
        ]);
  const byParticipant = (tracks: typeof live) =>
    new Map(
      tracks.map((track) => [
        track.participantId,
        withPosition(track.positions),
      ]),
    );
  return {
    status,
    live: byParticipant(live),
    highres: byParticipant(highres),
  };
}

const PRE_START_MS = 5 * 60_000;
const AFTER_FINISH_MS = 5 * 60_000;
const LONGEST_RACE_MS = 3 * 60 * 60_000;

// The part of the uploaded tracks to show, which may include the way to the club
// and home: as long as the trackers were on, or until everyone had finished.
function raceWindow(
  fleets: { startTime: number; results: { finishTime: number }[] }[],
  trackerTracks: Position[][],
): { from: number; to: number } {
  const starts = fleets.map((f) => f.startTime * 1000).filter((t) => t > 0);
  // Never started in SailViz, so there is nothing to go by.
  if (starts.length === 0) return { from: 0, to: Date.now() };
  const gun = Math.min(...starts);
  // Finishes are 0 or -1 for boats that didn't. Anything before the gun is from
  // before the race was reset and run again.
  const lastAfterGun = (times: number[]) =>
    times.filter((t) => t > gun).reduce((a, b) => Math.max(a, b), 0);
  const tracked = lastAfterGun(
    trackerTracks.map((track) => track.at(-1)?.timestamp ?? 0),
  );
  const finished = lastAfterGun(
    fleets.flatMap((f) => f.results.map((r) => r.finishTime * 1000)),
  );
  return {
    from: gun - PRE_START_MS,
    to:
      tracked ||
      (finished ? finished + AFTER_FINISH_MS : gun + LONGEST_RACE_MS),
  };
}

// The positions of every boat with a tracker or an uploaded track, for the replay.
// Without Trackable the uploaded ones can still be shown.
export async function findRaceTracks(raceId: string) {
  const race = await prisma.race.findUnique({
    where: { id: raceId },
    select: {
      trackableEventId: true,
      series: { select: { orgId: true } },
      fleets: {
        select: {
          startTime: true,
          results: {
            where: { isDeleted: false },
            select: {
              id: true,
              finishTime: true,
              trackableParticipantId: true,
              activity: { select: { id: true, userId: true, s3Key: true } },
            },
          },
        },
      },
    },
  });
  if (!race) throw new ORPCError("NOT_FOUND", { message: "Race not found" });

  let trackers: Awaited<ReturnType<typeof findTrackerTracks>> | null = null;
  let trackingError: string | null = null;
  if (race.trackableEventId) {
    try {
      trackers = await findTrackerTracks(
        race.series.orgId,
        race.trackableEventId,
      );
    } catch (error) {
      trackingError = reasonFor(error);
    }
  }

  const entries = race.fleets
    .flatMap((fleet) => fleet.results)
    .map(({ id, trackableParticipantId, activity }) => {
      const participantId = trackableParticipantId ?? "";
      const highres = trackers?.highres.get(participantId) ?? [];
      return {
        resultId: id,
        hasTracker: trackableParticipantId !== null,
        // Signing on makes an empty activity.
        activity: activity?.s3Key
          ? { ...activity, s3Key: activity.s3Key }
          : null,
        fullLog: highres.length > 0,
        track: trackerTrack(trackers?.live.get(participantId) ?? [], highres),
      };
    })
    .filter(({ hasTracker, activity }) => hasTracker || activity);

  const { from, to } = raceWindow(
    race.fleets,
    entries.map(({ track }) => track),
  );
  const boats = await Promise.all(
    entries.map(async ({ resultId, activity, fullLog, track }) => {
      const boat = (source: TrackSource | null, positions: Position[]) => ({
        resultId,
        activityId: activity?.id ?? null,
        source,
        positions,
      });
      if (fullLog) return boat("highres", track);
      const uploaded = activity
        ? await readPositions(activity.id, from, to)
        : [];
      if (uploaded.length > 0) {
        // It may be the tracker's log after all, if Trackable can't be asked.
        const fromTracker = activity!.s3Key.startsWith(
          trackerKeyPrefix(activity!),
        );
        return boat(fromTracker ? "highres" : "upload", uploaded);
      }
      return boat(track.length > 0 ? "live" : null, track);
    }),
  );
  return { status: trackers?.status ?? null, trackingError, boats };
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

const waking = new Set<string>();

// Before the start: turns on the GPS of the race's trackers, and of the course's
// moveable buoys. The boats' answers show up in findTrackerStatus.
export async function wakeRaceTrackers(
  raceId: string,
): Promise<{ asked: number; gateways: number }> {
  const race = await findTrackedRace(raceId);
  if (!race.trackableEventId) return { asked: 0, gateways: 0 };
  const trackable = await trackableFor(race.series.orgId);
  const event = await trackable.event.find({ eventId: race.trackableEventId });
  if (event.status !== "DRAFT") {
    throw new ORPCError("CONFLICT", {
      message: "Tracking has started, so the trackers are already awake",
    });
  }
  if (waking.has(raceId)) {
    throw new ORPCError("CONFLICT", {
      message: "The trackers are already being woken",
    });
  }
  waking.add(raceId);
  try {
    const buoys = await prisma.buoy.findMany({
      where: {
        isMoveable: true,
        trackerId: { not: "" },
        courseBuoys: { some: { raceId } },
      },
      select: { trackerId: true },
    });
    const boats = event.participants.flatMap((p) =>
      p.Device ? p.Device.id : [],
    );
    const ids = [...new Set([...boats, ...buoys.map((b) => b.trackerId)])];
    const { gateways, done } = await wakeTrackers(trackable, ids);
    void done.finally(() => waking.delete(raceId));
    return { asked: gateways === 0 ? 0 : ids.length, gateways };
  } catch (error) {
    waking.delete(raceId);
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
