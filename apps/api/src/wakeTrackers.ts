import { reasonFor, type TrackableClient } from "./trackable";

// Long enough for a delayed start. The tracker counts this down itself, so it
// goes back to sleep even if it's out of range by then.
const WAKE_MINUTES = 30;
// Trackers answer as soon as they are asked, over the same radio channel, so
// they are asked one at a time.
const ASK_EVERY_MS = 1_000;

// Turns the GPS of sleeping trackers on. Each answers with its status, as do
// trackers with older firmware, which stay asleep. Returns after asking the
// first one; `done` is when all have been asked.
export async function wakeTrackers(
  trackable: TrackableClient,
  ids: string[],
): Promise<{ gateways: number; done: Promise<void> }> {
  const wake = (id: string) =>
    trackable.device.command({ id, command: "warm", minutes: WAKE_MINUTES });
  const [first, ...rest] = ids;
  if (!first) return { gateways: 0, done: Promise.resolve() };

  const { gateways } = await wake(first);
  if (gateways === 0) return { gateways, done: Promise.resolve() };
  const wakeRest = async () => {
    for (const id of rest) {
      await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
      await wake(id).catch((error) =>
        console.error(`Could not wake tracker ${id}:`, reasonFor(error)),
      );
    }
  };
  return { gateways, done: wakeRest() };
}
