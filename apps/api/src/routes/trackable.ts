import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import {
  adminOnly,
  assertOrgOwns,
  authed,
  base,
  findAuth,
  requireOrg,
  requireOrgOwner,
  type AuthInfo,
} from "../orpc";
import { assertCanRunRace, findRaceAccess } from "../raceAccess";
import { importRaceTracks } from "../raceActivities";
import { findRaceLapTimes } from "../raceLapTimes";
import { ensureWebhook, removeWebhook } from "../trackableWebhook";
import { endPublicViews, watchRace } from "../liveTracking";
import {
  wakeRaceTrackers,
  createRaceEvent,
  findRaceTracks,
  findTrackerStatus,
  startRaceEvent,
  stopRaceEvent,
} from "../raceTracking";
import {
  isKeyRejected,
  trackableClient,
  trackableConnection,
  trackableFor,
} from "../trackable";

async function trackableForParticipant(participantId: string) {
  // Results without a tracker can hold an empty id.
  if (!participantId) {
    throw new ORPCError("NOT_FOUND", { message: "Participant not found" });
  }
  const result = await prisma.result.findFirst({
    where: { trackableParticipantId: participantId },
    select: {
      fleet: {
        select: { race: { select: { series: { select: { orgId: true } } } } },
      },
    },
  });
  if (!result) {
    throw new ORPCError("NOT_FOUND", { message: "Participant not found" });
  }
  return trackableFor(result.fleet.race.series.orgId);
}

// CONNECTION

export const trackable_status = authed.trackable.status.handler(
  async ({ context }) => {
    const orgId = requireOrg(context.auth);
    const { enabled, connection } = await trackableConnection(orgId);
    if (!enabled) return { state: "off" as const };
    if (!connection) return { state: "noKey" as const };
    try {
      await trackableClient(connection.apiKey).device.all();
      return { state: "connected" as const };
    } catch (error) {
      return {
        state: isKeyRejected(error)
          ? ("rejected" as const)
          : ("unreachable" as const),
      };
    }
  },
);

// Never returns the key itself, only enough of it to recognise.
export const trackable_connection_find =
  authed.trackable.connection.find.handler(async ({ context }) => {
    const orgId = requireOrgOwner(context.auth);
    const { enabled, connection } = await trackableConnection(orgId);
    return {
      enabled,
      keyStart: connection?.keyStart ?? null,
      updatedAt: connection?.updatedAt ?? null,
    };
  });

export const trackable_connection_save =
  authed.trackable.connection.save.handler(async ({ input, context }) => {
    const orgId = requireOrgOwner(context.auth);
    const { enabled } = await trackableConnection(orgId);
    if (!enabled) {
      throw new ORPCError("FORBIDDEN", {
        message: "Trackable isn't turned on for this club",
      });
    }
    // Try the key first, so a bad one never replaces one that works.
    try {
      await trackableClient(input.apiKey).device.all();
    } catch (error) {
      if (isKeyRejected(error)) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Trackable doesn't accept this key",
        });
      }
      throw error;
    }
    const data = {
      apiKey: input.apiKey,
      // The same length as Trackable shows in its own list of keys.
      keyStart: input.apiKey.slice(0, 10),
    };
    await removeWebhook(orgId);
    const saved = await prisma.trackableConnection.upsert({
      where: { orgId },
      create: { orgId, ...data },
      update: { ...data, webhookId: null, webhookSecret: null },
    });
    void ensureWebhook(orgId);
    return { enabled, keyStart: saved.keyStart, updatedAt: saved.updatedAt };
  });

export const trackable_connection_remove =
  authed.trackable.connection.remove.handler(async ({ context }) => {
    const orgId = requireOrgOwner(context.auth);
    await removeWebhook(orgId);
    await prisma.trackableConnection.deleteMany({ where: { orgId } });
  });

export const trackable_setWaitToStart = authed.trackable.setWaitToStart.handler(
  async ({ input, context }) => {
    await prisma.orgData.update({
      where: { organizationId: requireOrgOwner(context.auth) },
      data: { trackableWaitToStart: input.wait },
    });
  },
);

export const trackable_setPublicLiveMap =
  authed.trackable.setPublicLiveMap.handler(async ({ input, context }) => {
    const orgId = requireOrgOwner(context.auth);
    await prisma.orgData.update({
      where: { organizationId: orgId },
      data: { publicLiveMap: input.isPublic },
    });
    if (!input.isPublic) endPublicViews(orgId);
  });

export const trackable_setEnabled = adminOnly.trackable.setEnabled.handler(
  async ({ input }) => {
    const { count } = await prisma.orgData.updateMany({
      where: { organizationId: input.orgId },
      data: { trackableEnabled: input.enabled },
    });
    if (count === 0) {
      throw new ORPCError("NOT_FOUND", {
        message: "This club has no settings record",
      });
    }
  },
);

// PARTICIPANTS

export const trackable_participant_find =
  authed.trackable.participant.find.handler(async ({ input }) => {
    const trackable = await trackableForParticipant(input.participantId);
    const participant = await trackable.participant.find(input);
    return { ...participant, trackerId: participant.Device?.id ?? null };
  });

// EVENTS

// Any member of the club can run its races. Practice races aren't tracked.
async function findOwnRace(auth: AuthInfo, raceId: string) {
  const race = await findRaceAccess(raceId);
  assertOrgOwns(auth, race?.series.orgId, "Race");
  return race!;
}

export const trackable_event_create = authed.trackable.event.create.handler(
  async ({ input, context }) => {
    const race = await findOwnRace(context.auth, input.raceId);
    if (race.fleets.some((fleet) => fleet.startTime !== 0)) {
      throw new ORPCError("CONFLICT", {
        message: "This race has already started",
      });
    }
    await createRaceEvent(input.raceId);
  },
);

export const trackable_event_start = authed.trackable.event.start.handler(
  async ({ input, context }) => {
    await findOwnRace(context.auth, input.raceId);
    return startRaceEvent(input.raceId);
  },
);

export const trackable_event_stop = authed.trackable.event.stop.handler(
  async ({ input, context }) => {
    await findOwnRace(context.auth, input.raceId);
    return { stopError: await stopRaceEvent(input.raceId) };
  },
);

// GPS tracks are for anyone who is logged in.
export const trackable_event_tracks = authed.trackable.event.tracks.handler(
  ({ input }) => findRaceTracks(input.raceId),
);

// As open as the tracks they are timed from.
export const trackable_event_lapTimes = authed.trackable.event.lapTimes.handler(
  ({ input }) => findRaceLapTimes(input.raceId),
);

export const trackable_event_fetchTracks =
  authed.trackable.event.fetchTracks.handler(async ({ input, context }) => {
    const race = await findOwnRace(context.auth, input.raceId);
    // Being pressed may mean that the webhook is missing.
    void ensureWebhook(race.series.orgId);
    return importRaceTracks(input.raceId);
  });

export const trackable_event_live = base.trackable.event.live.handler(
  async function* ({ input, context, signal }) {
    const auth = await findAuth(context.reqHeaders);
    yield* watchRace(input.raceId, auth?.orgId ?? null, signal);
  },
);

export const trackable_event_trackers = authed.trackable.event.trackers.handler(
  async ({ input, context }) => {
    await assertCanRunRace(context.auth, await findRaceAccess(input.raceId));
    return findTrackerStatus(input.raceId);
  },
);

export const trackable_event_wakeTrackers =
  authed.trackable.event.wakeTrackers.handler(async ({ input, context }) => {
    await assertCanRunRace(context.auth, await findRaceAccess(input.raceId));
    return wakeRaceTrackers(input.raceId);
  });

// DEVICES

// For picking a tracker at sign-on, so sailors who aren't members can list them
// too. Empty for clubs that don't use Trackable.
export const trackable_device_list = authed.trackable.device.list.handler(
  async ({ input }) => {
    const { enabled, connection } = await trackableConnection(input.orgId);
    if (!enabled || !connection) return [];
    const [trackers, buoys] = await Promise.all([
      trackableClient(connection.apiKey).device.all(),
      input.withBuoys
        ? []
        : prisma.buoy.findMany({
            where: { orgId: input.orgId },
            select: { trackerId: true },
          }),
    ]);
    const onBuoys = new Set(buoys.map((buoy) => buoy.trackerId));
    return trackers.filter((tracker) => !onBuoys.has(tracker.id));
  },
);
