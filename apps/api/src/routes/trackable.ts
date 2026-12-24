import prisma from "@sailviz/db";
import * as Types from "@sailviz/types";
import { createORPCClient, onError } from "@orpc/client";
import { ORPCError } from "@orpc/server";
import { authed, base, requireOrg } from "../orpc";
import { RPCLink } from "@orpc/client/fetch";
import { TrackableContract } from "./trackable-contract";
import { ContractRouterClient } from "@orpc/contract";

const link = new RPCLink({
  url: "https://api.dev.trackable.uk",
  interceptors: [
    onError((error: any) => {
      console.error(error);
    }),
  ],
});
// The copied TrackableContract no longer matches ours, hence the `any`s below.
// They go when @trackable/contract replaces the copy.
const trackableClient: ContractRouterClient<typeof TrackableContract> =
  createORPCClient(link);

export const trackable_participant_create =
  authed.trackable.participant.create.handler(async ({ input, context }) => {
    if (context.auth.isAnonymous) {
      throw new ORPCError("FORBIDDEN", { message: "Create an account first" });
    }
    // Sailors signing themselves on aren't club members, so only check that the
    // event belongs to one of our races.
    const race = await prisma.race.findFirst({
      where: { trackableEventId: input.eventId },
      select: { id: true },
    });
    if (!race) {
      throw new ORPCError("NOT_FOUND", { message: "Event not found" });
    }
    const res = trackableClient.participant.create(input);
    return res;
  });

export const trackable_participant_find =
  authed.trackable.participant.find.handler(async ({ input, context }) => {
    const res = trackableClient.participant.find(input) as Promise<any>;
    return res;
  });

export const trackable_event_create = authed.trackable.event.create.handler(
  async ({ input, context }) => {
    requireOrg(context.auth);
    // Placeholder implementation
    const res = trackableClient.event.create(input);
    return res;
  },
);

export const trackable_event_update = authed.trackable.event.update.handler(
  async ({ input, context }) => {
    requireOrg(context.auth);
    // Placeholder implementation
    const res = trackableClient.event.update(input);
    return res;
  },
);

export const trackable_event_find = base.trackable.event.find.handler(
  async ({ input, context }) => {
    // Placeholder implementation
    const res = trackableClient.event.find(input as any);
    return res;
  },
);

export const trackable_device_list = authed.trackable.device.list.handler(
  async ({ input, context }) => {
    const res = trackableClient.device.all(input);
    return res;
  },
);

export const trackable_device_positions =
  authed.trackable.device.positions.handler(async ({ input, context }) => {
    const res = trackableClient.device.positions(input as any);
    return res;
  });

export const trackable_waypoint_setEvent =
  authed.trackable.waypoint.setEvent.handler(async ({ input, context }) => {
    requireOrg(context.auth);
    const res = trackableClient.waypoint.setEvent(input);
    return res;
  });

export const trackable_participant_positions =
  authed.trackable.participant.positions.handler(async ({ input, context }) => {
    const res = trackableClient.participant.positions(input);
    return res;
  });
