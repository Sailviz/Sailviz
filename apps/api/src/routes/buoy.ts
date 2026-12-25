import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import {
  assertOrgOwns,
  authed,
  requireOrg,
  requireOrgOwner,
  type AuthInfo,
} from "../orpc";

async function assertCanEditBuoy(auth: AuthInfo, buoyId: string) {
  requireOrgOwner(auth);
  const buoy = await prisma.buoy.findUnique({
    where: { id: buoyId },
    select: { orgId: true },
  });
  assertOrgOwns(auth, buoy?.orgId, "Buoy");
}

export const buoy_create = authed.buoy.create.handler(
  async ({ context, input }) => {
    const orgId = requireOrgOwner(context.auth);

    const newBuoy = await prisma.buoy.create({
      data: {
        name: input.name,
        isMoveable: input.isMoveable,
        isStartLine: input.isStartLine,
        lat: 0,
        lon: 0,
        trackerId: "",
        organization: {
          connect: { id: orgId },
        },
      },
    });
    return newBuoy;
  },
);

export const buoy_session = authed.buoy.session.handler(async ({ context }) => {
  const orgId = requireOrg(context.auth);
  var result = await prisma.buoy.findMany({
    where: {
      orgId,
    },
  });
  return result;
});

export const buoy_update = authed.buoy.update.handler(
  async ({ context, input }) => {
    await assertCanEditBuoy(context.auth, input.id);
    const current = await prisma.buoy.findUniqueOrThrow({
      where: { id: input.id },
    });
    // Only moveable buoys carry a tracker.
    const trackerId = (input.isMoveable && input.trackerId) || "";
    if (trackerId) {
      const other = await prisma.buoy.findFirst({
        where: { orgId: current.orgId, trackerId, id: { not: input.id } },
      });
      if (other) {
        throw new ORPCError("CONFLICT", {
          message: `This tracker is already on buoy ${other.name}`,
        });
      }
    }
    const moved = input.lat !== current.lat || input.lon !== current.lon;
    const updatedBuoy = await prisma.buoy.update({
      where: {
        id: input.id,
      },
      data: {
        name: input.name,
        isMoveable: input.isMoveable,
        isStartLine: input.isStartLine,
        lat: input.lat,
        lon: input.lon,
        trackerId,
        positionAt: moved ? new Date() : undefined,
      },
    });
    return updatedBuoy;
  },
);

export const buoy_delete = authed.buoy.delete.handler(
  async ({ context, input }) => {
    await assertCanEditBuoy(context.auth, input.boatId);
    const uses = await prisma.courseBuoy.count({
      where: { buoyId: input.boatId },
    });
    if (uses > 0) {
      throw new ORPCError("CONFLICT", {
        message: "This buoy is part of a race's course, so it can't be deleted",
      });
    }
    const deletedBuoy = await prisma.buoy.delete({
      where: {
        id: input.boatId,
      },
    });
    return deletedBuoy;
  },
);
