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
    const updatedBuoy = await prisma.buoy.update({
      where: {
        id: input.id,
      },
      data: {
        name: input.name,
        isMoveable: input.isMoveable,
        lat: input.lat,
        lon: input.lon,
      },
    });
    return updatedBuoy;
  },
);

export const buoy_delete = authed.buoy.delete.handler(
  async ({ context, input }) => {
    await assertCanEditBuoy(context.auth, input.boatId);
    const deletedBuoy = await prisma.buoy.delete({
      where: {
        id: input.boatId,
      },
    });
    return deletedBuoy;
  },
);
