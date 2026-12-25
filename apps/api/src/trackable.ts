import prisma from "@sailviz/db";
import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import type { contract } from "@trackable/contract";
import { TRACKABLE_URL } from "./config";

// Calls to Trackable. SailViz is an ordinary client of its API: each club has its
// own key, which acts as that club's Trackable organisation.

export type TrackableClient = ContractRouterClient<typeof contract>;

// Long enough for a slow reply, short enough that a race officer isn't left waiting.
const TIMEOUT_MS = 8000;

// Refusals that make sense to whoever asked. Anything else is a fault between the
// two systems.
const PASSED_ON = ["NOT_FOUND", "CONFLICT", "BAD_REQUEST"];

function toOurError(error: unknown): ORPCError<string, unknown> {
  if (error instanceof ORPCError) {
    if (PASSED_ON.includes(error.code)) {
      return new ORPCError(error.code, { message: error.message });
    }
    // Not passed on as UNAUTHORIZED: that would tell the browser that the user's
    // own SailViz login is bad.
    if (error.code === "UNAUTHORIZED") {
      return new ORPCError("BAD_GATEWAY", {
        message: "Trackable doesn't accept this club's API key",
        data: { reason: "rejected" },
      });
    }
  }
  console.error("Trackable request failed:", error);
  return new ORPCError("BAD_GATEWAY", {
    message: "Can't reach Trackable",
    data: { reason: "unreachable" },
  });
}

// Whether the failure was Trackable refusing the key.
export function isKeyRejected(error: unknown): boolean {
  return (
    error instanceof ORPCError &&
    (error.data as { reason?: string } | undefined)?.reason === "rejected"
  );
}

// A stream stays open for the whole race, so only connecting has a time limit.
// `signal` ends it. It's passed separately because Node can lose the signal
// inside a Request (garbage collection), which would leave the stream open.
async function openStream(
  request: Request,
  init: RequestInit,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const stop = new AbortController();
  signal.addEventListener("abort", () => stop.abort(signal.reason), {
    once: true,
  });
  const limit = setTimeout(
    () => stop.abort(new Error("Trackable didn't answer in time")),
    TIMEOUT_MS,
  );
  try {
    return await fetch(request, {
      ...init,
      signal: stop.signal,
    });
  } finally {
    clearTimeout(limit);
  }
}

export function trackableClient(
  apiKey: string,
  { stream }: { stream?: AbortSignal } = {},
): TrackableClient {
  return createORPCClient(
    new RPCLink({
      url: TRACKABLE_URL,
      headers: { "x-api-key": apiKey },
      fetch: (request, init) =>
        stream
          ? openStream(request, init, stream)
          : fetch(request, {
              ...init,
              signal: AbortSignal.timeout(TIMEOUT_MS),
            }),
      interceptors: [
        async ({ next }) => {
          try {
            return await next();
          } catch (error) {
            throw toOurError(error);
          }
        },
      ],
    }),
  );
}

// Whether a platform admin has turned Trackable on for the club, and its key.
export async function trackableConnection(orgId: string) {
  const [orgData, connection] = await Promise.all([
    prisma.orgData.findUnique({
      where: { organizationId: orgId },
      select: { trackableEnabled: true, publicLiveMap: true },
    }),
    prisma.trackableConnection.findUnique({ where: { orgId } }),
  ]);
  return {
    enabled: orgData?.trackableEnabled ?? false,
    publicLiveMap: orgData?.publicLiveMap ?? false,
    connection,
  };
}

// Trackable as this club, or an error if the club isn't set up for it.
export async function trackableFor(
  orgId: string,
  options?: { stream?: AbortSignal },
): Promise<TrackableClient> {
  const { enabled, connection } = await trackableConnection(orgId);
  if (!enabled) {
    throw new ORPCError("FORBIDDEN", {
      message: "Trackable isn't turned on for this club",
    });
  }
  if (!connection) {
    throw new ORPCError("FORBIDDEN", {
      message: "This club hasn't added its Trackable API key",
    });
  }
  return trackableClient(connection.apiKey, options);
}

export function reasonFor(error: unknown): string {
  if (error instanceof ORPCError) return error.message;
  console.error("Race tracking failed:", error);
  return "Something went wrong in SailViz";
}
