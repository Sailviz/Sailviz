import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { reasonFor, trackableFor } from "./trackable";
import { wakeTrackers } from "./wakeTrackers";

// Moves buoys to where their trackers are. A tracker with its GPS running answers
// at once. One that is asleep has no new position to give, so it is woken instead,
// and the race officer asks again once it has had time to find itself.
const REPLY_WAIT_MS = 8_000;
const POLL_MS = 1_000;
// A tracker's clock and ours can differ a little.
const CLOCK_MARGIN_MS = 5_000;

interface TrackedBuoy {
  id: string;
  name: string;
  trackerId: string;
  positionAt: Date | null;
}

export interface BuoyUpdate {
  name: string;
  // waking and noReply: it is shown at its last known position.
  outcome: "updated" | "waking" | "noReply" | "noTracker" | "unknownTracker";
  // When the position now in use was measured, or typed in. Null if unknown.
  positionAt: Date | null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function updateBuoyPositions(
  orgId: string,
  buoys: TrackedBuoy[],
): Promise<{ gateways: number; buoys: BuoyUpdate[] }> {
  const trackable = await trackableFor(orgId);
  const latestPositions = async () => {
    const trackers = await trackable.tracker.all();
    return new Map(
      trackers
        // 0,0 means it has no GPS fix.
        .filter(({ position }) => position.lat !== 0 || position.lon !== 0)
        .map(({ id, position }) => [
          id,
          { ...position, at: position.timestamp * 1000 },
        ]),
    );
  };

  const before = await latestPositions();
  const asked = Date.now();
  const unknown = new Set<string>();
  let gateways = 0;
  const trackerIds = buoys.map((buoy) => buoy.trackerId).filter(Boolean);
  await Promise.all(
    trackerIds.map(async (id) => {
      try {
        const sent = await trackable.device.command({
          id,
          command: "position",
        });
        gateways = Math.max(gateways, sent.gateways);
      } catch (error) {
        if (!(error instanceof ORPCError) || error.code !== "NOT_FOUND") {
          throw error;
        }
        unknown.add(id);
      }
    }),
  );

  let latest = before;
  const hasReplied = (id: string) => {
    const at = latest.get(id)?.at ?? 0;
    return (
      at > (before.get(id)?.at ?? 0) ||
      (at > 0 && at >= asked - CLOCK_MARGIN_MS)
    );
  };
  const waitingFor = trackerIds.filter((id) => !unknown.has(id));
  while (
    gateways > 0 &&
    !waitingFor.every(hasReplied) &&
    Date.now() - asked < REPLY_WAIT_MS
  ) {
    await wait(POLL_MS);
    latest = await latestPositions();
  }

  let woken = false;
  const silent = waitingFor.filter((id) => !hasReplied(id));
  if (gateways > 0 && silent.length > 0) {
    try {
      woken = (await wakeTrackers(trackable, silent)).gateways > 0;
    } catch (error) {
      // The buoys that did answer are still worth saving.
      console.error("Could not wake the buoys' trackers:", reasonFor(error));
    }
  }

  const updates = await Promise.all(
    buoys.map(async (buoy): Promise<BuoyUpdate> => {
      const { name, trackerId, positionAt } = buoy;
      if (!trackerId) return { name, outcome: "noTracker", positionAt };
      if (unknown.has(trackerId)) {
        return { name, outcome: "unknownTracker", positionAt };
      }
      const outcome = hasReplied(trackerId)
        ? "updated"
        : woken
          ? "waking"
          : "noReply";
      const position = latest.get(trackerId);
      // A position typed in since the tracker was last heard is the better one.
      if (!position || (positionAt && positionAt.getTime() >= position.at)) {
        return { name, outcome, positionAt };
      }
      const measuredAt = new Date(position.at);
      await prisma.buoy.update({
        where: { id: buoy.id },
        data: { lat: position.lat, lon: position.lon, positionAt: measuredAt },
      });
      return { name, outcome, positionAt: measuredAt };
    }),
  );
  return { gateways, buoys: updates };
}
