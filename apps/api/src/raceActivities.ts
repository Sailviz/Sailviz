import { createHash } from "node:crypto";
import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import * as config from "./config";
import {
  gpxKey,
  minioClient,
  queueAnalysis,
  toGpx,
  writePositions,
  type TrackPoint,
} from "./activityTrack";
import { withPosition } from "./raceTracking";
import { trackableFor } from "./trackable";

// Turns the logs trackers upload after a race into the sailors' activities, so
// they are analysed like an uploaded GPX. Only for boats entered by someone with
// a SailViz account, and never from the points sent live, which are too far apart
// to find tacks and mark roundings.

export interface ImportOutcome {
  // Boats with a tracker, and how many of their logs Trackable has.
  tracked: number;
  highres: number;
  // Sail numbers of the boats whose logs it doesn't have.
  missing: string[];
  // Activities that were new, or changed because more of the log arrived.
  updated: number;
}

// A longer log is a different file, so files are never overwritten, and the same
// log arriving again is recognised by its name.
const trackerKeyPrefix = (activity: { id: string; userId: string }) =>
  `${gpxKey(activity)}-tracker-`;

interface Entry {
  id: string;
  userId: string | null;
  activity: {
    id: string;
    userId: string;
    s3Key: string | null;
    title: string;
  } | null;
}

const activitySelect = {
  id: true,
  userId: true,
  s3Key: true,
  title: true,
} as const;

// Returns whether the activity changed.
async function saveTrackerActivity(
  entry: Entry,
  title: string,
  track: TrackPoint[],
): Promise<boolean> {
  if (track.length < 2) return false;
  // Sailors who enter themselves already have an empty activity for the race.
  let activity = entry.activity;
  if (!activity) {
    if (!entry.userId) return false;
    activity = await prisma.activity.create({
      data: {
        type: "Sail",
        user: { connect: { id: entry.userId } },
        result: { connect: { id: entry.id } },
      },
      select: activitySelect,
    });
  }

  const prefix = trackerKeyPrefix(activity);
  // They uploaded their own.
  if (activity.s3Key && !activity.s3Key.startsWith(prefix)) return false;
  const gpx = toGpx(track);
  const hash = createHash("sha256").update(gpx).digest("hex").slice(0, 16);
  const key = `${prefix}${hash}.gpx`;
  if (activity.s3Key === key) return false;

  await minioClient.putObject(config.MINIO_BUCKET_SAILVIZ as string, key, gpx);
  await writePositions(activity.id, track);
  const { count } = await prisma.activity.updateMany({
    // Unless they uploaded their own in the meantime.
    where: { id: activity.id, s3Key: activity.s3Key },
    data: {
      s3Key: key,
      startTime: Math.floor(track[0]!.timestamp / 1000),
      endTime: Math.ceil(track[track.length - 1]!.timestamp / 1000),
      title: activity.title || title,
    },
  });
  if (count === 0) return false;
  await queueAnalysis(activity.id);
  return true;
}

async function importTracks(raceId: string): Promise<ImportOutcome> {
  const race = await prisma.race.findUnique({
    where: { id: raceId },
    select: {
      number: true,
      trackableEventId: true,
      series: { select: { name: true, orgId: true } },
      fleets: {
        select: {
          results: {
            where: { isDeleted: false, trackableParticipantId: { not: null } },
            select: {
              id: true,
              SailNumber: true,
              userId: true,
              trackableParticipantId: true,
              activity: { select: activitySelect },
            },
          },
        },
      },
    },
  });
  if (!race?.trackableEventId) {
    throw new ORPCError("NOT_FOUND", {
      message: "This race isn't set up in Trackable",
    });
  }
  const trackable = await trackableFor(race.series.orgId);
  const tracks = new Map(
    (
      await trackable.event.tracks({
        eventId: race.trackableEventId,
        highres: true,
      })
    ).map((track) => [track.participantId, withPosition(track.positions)]),
  );

  const entries = race.fleets.flatMap((fleet) => fleet.results);
  const outcome: ImportOutcome = {
    tracked: entries.length,
    highres: 0,
    missing: [],
    updated: 0,
  };
  for (const entry of entries) {
    const track = tracks.get(entry.trackableParticipantId!) ?? [];
    if (track.length === 0) {
      outcome.missing.push(entry.SailNumber);
      continue;
    }
    outcome.highres++;
    const title = `${race.series.name} - ${race.number}`;
    if (await saveTrackerActivity(entry, title, track)) outcome.updated++;
  }
  outcome.missing.sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  return outcome;
}

// One at a time per race, so two imports can't both make a boat's activity.
const running = new Map<string, Promise<unknown>>();

export async function importRaceTracks(raceId: string): Promise<ImportOutcome> {
  const previous = running.get(raceId) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(() => importTracks(raceId));
  running.set(raceId, current);
  try {
    return await current;
  } finally {
    if (running.get(raceId) === current) running.delete(raceId);
  }
}

// The trackers of a race upload at about the same time, and each fetch gets all
// of them, so wait a little and fetch once.
const COLLECT_MS = 10_000;
const waiting = new Set<string>();

export function importRaceTracksSoon(raceId: string): void {
  if (waiting.has(raceId)) return;
  waiting.add(raceId);
  setTimeout(() => {
    waiting.delete(raceId);
    importRaceTracks(raceId).then(
      ({ highres, tracked, updated }) =>
        console.log(
          `Race ${raceId}: ${highres} of ${tracked} high-res logs, ${updated} activities updated`,
        ),
      (error) =>
        console.error(`Could not import the tracks of race ${raceId}:`, error),
    );
  }, COLLECT_MS);
}
