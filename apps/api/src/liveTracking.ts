import prisma from "@sailviz/db";
import { EventPublisher, ORPCError } from "@orpc/server";
import type { LiveRaceMessage } from "./contract";
import { trackableConnection, trackableFor } from "./trackable";

// Where a race's boats are now, for anyone watching. All viewers of a race share
// one stream from Trackable, held here so that the club's key stays on the
// server. Viewers get SailViz's ids only, and nothing from outside the race.

const RETRY_MS = 5_000;
// Reloading the page shouldn't close and reopen the stream.
const CLOSE_AFTER_MS = 10_000;
// How much of each boat's track a new viewer gets.
const TAIL_MS = 60_000;

type Snapshot = Extract<LiveRaceMessage, { type: "snapshot" }>;
type Position = Snapshot["boats"][number]["positions"][number];

interface Feed {
  publisher: EventPublisher<{ update: LiveRaceMessage }>;
  status: Snapshot["status"];
  positionRate: number;
  connected: boolean;
  // By result id.
  tracks: Map<string, Position[]>;
  viewers: number;
  closing: NodeJS.Timeout | undefined;
  stop: AbortController;
  // Resolves once Trackable has answered, or couldn't be reached.
  ready: Promise<void>;
}

const feeds = new Map<string, Feed>();

function snapshotOf(feed: Feed): Snapshot {
  return {
    type: "snapshot",
    status: feed.status,
    positionRate: feed.positionRate,
    connected: feed.connected,
    now: Date.now(),
    boats: [...feed.tracks].map(([resultId, positions]) => ({
      resultId,
      positions: [...positions],
    })),
  };
}

function addPosition(feed: Feed, resultId: string, position: Position) {
  const track = feed.tracks.get(resultId) ?? [];
  const last = track.at(-1);
  if (last && last.timestamp >= position.timestamp) return false;
  feed.tracks.set(resultId, [
    ...track.filter((p) => p.timestamp > position.timestamp - TAIL_MS),
    position,
  ]);
  return true;
}

// Viewers who aren't in the race's club, to send away if it stops sharing.
const publicViews = new Map<AbortController, string>();

export function endPublicViews(orgId: string) {
  for (const [view, viewOrgId] of publicViews) {
    if (viewOrgId === orgId) view.abort();
  }
}

const NOT_TRACKED: Omit<Snapshot, "now"> = {
  type: "snapshot",
  status: null,
  positionRate: 0,
  connected: false,
  boats: [],
};

async function resultsByParticipant(raceId: string) {
  const results = await prisma.result.findMany({
    where: { fleet: { raceId }, isDeleted: false },
    select: { id: true, trackableParticipantId: true },
  });
  return new Map(
    results.flatMap(({ id, trackableParticipantId }) =>
      trackableParticipantId ? [[trackableParticipantId, id] as const] : [],
    ),
  );
}

async function follow(
  feed: Feed,
  raceId: string,
  eventId: string,
  orgId: string,
  onReady: () => void,
) {
  const { signal } = feed.stop;
  let answered = false;
  const announce = () => feed.publisher.publish("update", snapshotOf(feed));

  while (!signal.aborted) {
    try {
      const { positionRate } = await (
        await trackableFor(orgId)
      ).event.find({ eventId });
      feed.positionRate = positionRate;
      const trackable = await trackableFor(orgId, { stream: signal });
      const messages = await trackable.event.live({ eventId }, { signal });
      let results = await resultsByParticipant(raceId);

      for await (const message of messages) {
        if (message.type === "snapshot") {
          feed.status = message.status;
          feed.connected = true;
          if (message.status === "RUNNING") {
            for (const { participantId, position } of message.latest) {
              const resultId = results.get(participantId);
              if (resultId && position) addPosition(feed, resultId, position);
            }
          }
          // Viewers waiting for the first answer take their own snapshot.
          if (answered) announce();
          answered = true;
          onReady();
        } else if (message.type === "event") {
          // Trackers can change until the event starts.
          results = await resultsByParticipant(raceId);
          feed.status = message.status;
          announce();
        } else if (message.type === "position" && feed.status === "RUNNING") {
          const { participantId, position } = message;
          const resultId = results.get(participantId);
          if (resultId && addPosition(feed, resultId, position)) {
            feed.publisher.publish("update", {
              type: "position",
              resultId,
              position,
            });
          }
        }
        if (feed.status === "FINISHED") {
          if (feeds.get(raceId) === feed) feeds.delete(raceId);
          return;
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      console.warn(
        `Live tracking of race ${raceId} dropped; reconnecting:`,
        error instanceof Error ? error.message : error,
      );
    }
    if (feed.connected) {
      feed.connected = false;
      announce();
    }
    answered = true;
    onReady();
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}

function openFeed(raceId: string, eventId: string, orgId: string): Feed {
  const existing = feeds.get(raceId);
  if (existing) return existing;
  let onReady = () => {};
  const feed: Feed = {
    // A viewer this far behind loses the oldest updates.
    publisher: new EventPublisher({ maxBufferedEvents: 1000 }),
    status: "DRAFT",
    positionRate: 5,
    connected: false,
    tracks: new Map(),
    viewers: 0,
    closing: undefined,
    stop: new AbortController(),
    ready: new Promise((resolve) => (onReady = resolve)),
  };
  feeds.set(raceId, feed);
  void follow(feed, raceId, eventId, orgId, onReady);
  return feed;
}

function closeFeed(raceId: string, feed: Feed) {
  feed.stop.abort();
  if (feeds.get(raceId) === feed) feeds.delete(raceId);
}

// One viewer's stream: where the boats are, then each change, until tracking
// ends or the viewer leaves. A club can keep its live maps to its members;
// anyone else is told the race isn't tracked.
export async function* watchRace(
  raceId: string,
  viewerOrgId: string | null,
  viewerSignal: AbortSignal | undefined,
): AsyncGenerator<LiveRaceMessage> {
  const race = await prisma.race.findUnique({
    where: { id: raceId },
    select: { trackableEventId: true, series: { select: { orgId: true } } },
  });
  if (!race) throw new ORPCError("NOT_FOUND", { message: "Race not found" });

  const { orgId } = race.series;
  const isMember = viewerOrgId === orgId;
  const { enabled, publicLiveMap, connection } =
    await trackableConnection(orgId);
  if (
    !race.trackableEventId ||
    !enabled ||
    !connection ||
    !(publicLiveMap || isMember)
  ) {
    yield { ...NOT_TRACKED, now: Date.now() };
    return;
  }

  const sharingEnded = new AbortController();
  if (!isMember) publicViews.set(sharingEnded, orgId);
  const signal = viewerSignal
    ? AbortSignal.any([viewerSignal, sharingEnded.signal])
    : sharingEnded.signal;

  const feed = openFeed(raceId, race.trackableEventId, orgId);
  feed.viewers++;
  clearTimeout(feed.closing);
  // Listen before taking the snapshot, so nothing in between is missed.
  const updates = feed.publisher.subscribe("update", { signal });
  try {
    await feed.ready;
    signal.throwIfAborted();
    yield snapshotOf(feed);
    if (feed.status === "FINISHED") return;
    for await (const update of updates) {
      yield update;
      if (update.type === "snapshot" && update.status === "FINISHED") return;
    }
  } catch (error) {
    if (!signal.aborted) throw error;
    if (sharingEnded.signal.aborted && !viewerSignal?.aborted) {
      yield { ...NOT_TRACKED, now: Date.now() };
    }
  } finally {
    publicViews.delete(sharingEnded);
    await updates.return?.(undefined);
    feed.viewers--;
    if (feed.viewers === 0) {
      feed.closing = setTimeout(() => closeFeed(raceId, feed), CLOSE_AFTER_MS);
    }
  }
}
