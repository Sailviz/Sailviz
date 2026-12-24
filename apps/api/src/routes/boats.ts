import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { adminOnly, authed, base, requireOrg, requireOrgOwner } from "../orpc";
import * as Types from "@sailviz/types";

// The standard boats plus the club's own, with the club's handicaps applied.
export async function findBoats(orgId: string) {
  var boats = await prisma.boat.findMany({
    where: { OR: [{ orgId: null }, { orgId }] },
    orderBy: {
      name: "asc",
    },
  });
  var modifications = await prisma.boatOverride.findMany({
    where: {
      orgId: orgId,
    },
  });
  //go through boats, and apply any modifications
  var result: Types.BoatType[] = [];
  boats.forEach((boat) => {
    var modifiedBoat = modifications.find((mod) => mod.boatId === boat.id);
    if (modifiedBoat) {
      result.push({
        ...boat,
        py: modifiedBoat.py,
        pursuitStartTime: modifiedBoat.pursuitStartTime,
      });
    } else {
      result.push({ ...boat, pursuitStartTime: 0 });
    }
  });
  return result;
}

export async function findBoat(
  boatId: string,
  orgId: string,
): Promise<Types.BoatType> {
  var standard = await prisma.boat.findFirst({
    where: {
      id: boatId,
      OR: [{ orgId: null }, { orgId }],
    },
  });
  if (!standard) {
    throw new ORPCError("NOT_FOUND");
  }
  var modification = await prisma.boatOverride.findFirst({
    where: {
      orgId: orgId,
      boatId: boatId,
    },
  });
  const boat = {
    ...standard,
    py: modification ? modification.py : standard.py,
    crew: modification ? modification.crew : standard.crew,
    pursuitStartTime: modification ? modification.pursuitStartTime : 0,
  } as Types.BoatType;

  return boat;
}

export const boat_standard_create = adminOnly.boat.standard.create.handler(
  async ({ input }) => {
    const newBoat = await prisma.boat.create({
      data: {
        name: input.name,
        crew: input.crew,
        py: input.py,
      },
    });
    if (newBoat) {
      return newBoat;
    } else {
      throw new ORPCError("Boat not created");
    }
  },
);

export const boat_standard_delete = adminOnly.boat.standard.delete.handler(
  async ({ input }) => {
    const deletedBoat = await prisma.boat.delete({
      where: { id: input.boatId },
    });
    if (deletedBoat) {
      return deletedBoat;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const boat_standard_update = adminOnly.boat.standard.update.handler(
  async ({ input }) => {
    const updatedBoat = await prisma.boat.update({
      where: { id: input.id },
      data: input,
    });
    if (!updatedBoat) {
      throw new ORPCError("BAD_REQUEST", { message: "Could not update boat" });
    }
    return updatedBoat;
  },
);

export const boat_standard_find = authed.boat.standard.find.handler(
  async ({ input }) => {
    const boat = await prisma.boat.findUnique({
      where: {
        id: input.boatId,
        orgId: null,
      },
    });
    if (boat) {
      return boat;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);

export const boat_org_session = authed.boat.org.session.handler(
  async ({ context }) => {
    const orgId = requireOrg(context.auth);
    const boatsList = await findBoats(orgId);
    if (boatsList) {
      return boatsList;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);

export const boat_org_all = authed.boat.org.all.handler(async ({ input }) => {
  const boatsList = await findBoats(input.orgId);
  if (boatsList) {
    return boatsList;
  } else {
    throw new ORPCError("NOT_FOUND");
  }
});

export const boat_standard_all = base.boat.standard.all.handler(async () => {
  const boatsList = await prisma.boat.findMany({
    where: { orgId: null },
    orderBy: {
      name: "asc",
    },
  });
  if (boatsList) {
    return boatsList;
  } else {
    throw new ORPCError("NOT_FOUND");
  }
});

export const boat_org_create = authed.boat.org.create.handler(
  async ({ input, context }) => {
    const orgId = requireOrgOwner(context.auth);
    const newBoat = await prisma.boat.create({
      data: { name: input.name, crew: input.crew, py: input.py, orgId },
    });
    return { ...newBoat, pursuitStartTime: 0 };
  },
);

export const boat_org_update = authed.boat.org.update.handler(
  async ({ input, context }) => {
    const clubId = requireOrgOwner(context.auth);
    // Not found for another club's boat.
    const current = await findBoat(input.id, clubId);
    if (current.orgId) {
      await prisma.boat.update({
        where: { id: input.id },
        data: { name: input.name, crew: input.crew, py: input.py },
      });
    }
    const boatOverride = await prisma.boatOverride.findFirst({
      where: {
        boatId: input.id,
        orgId: clubId,
      },
    });
    if (boatOverride) {
      const updatedOverride = await prisma.boatOverride.update({
        where: {
          id: boatOverride.id,
        },
        data: {
          py: input.py,
          // Only a club's own boat can change its crew.
          crew: current.orgId ? input.crew : undefined,
          pursuitStartTime: input.pursuitStartTime,
        },
      });
    } else {
      const newOverride = await prisma.boatOverride.create({
        data: {
          boat: {
            connect: {
              id: input.id,
            },
          },
          organization: {
            connect: {
              id: clubId,
            },
          },
          py: input.py,
          pursuitStartTime: input.pursuitStartTime,
          crew: input.crew,
        },
      });
    }
    const boat = await findBoat(input.id, clubId);
    if (boat) {
      return boat;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);

// Deletes a club's own boat. For a standard boat, removes the club's changes to it.
export const boat_org_delete = authed.boat.org.delete.handler(
  async ({ input, context }) => {
    const clubId = requireOrgOwner(context.auth);
    const current = await findBoat(input.boatId, clubId);
    if (current.orgId) {
      // Deleting the boat would leave its results without one.
      const [results, profiles] = await Promise.all([
        prisma.result.count({ where: { boatId: input.boatId } }),
        prisma.signOnProfile.count({ where: { boatId: input.boatId } }),
      ]);
      if (results + profiles > 0) {
        throw new ORPCError("CONFLICT", {
          message: "This boat has been used, so it can't be deleted",
        });
      }
      await prisma.boat.delete({ where: { id: input.boatId } });
      return current;
    }
    const boatOverride = await prisma.boatOverride.findFirst({
      where: {
        boatId: input.boatId,
        orgId: clubId,
      },
    });
    if (!boatOverride) {
      throw new ORPCError("NOT_FOUND", {
        message: "No customisation found for this boat",
      });
    }
    await prisma.boatOverride.delete({
      where: {
        id: boatOverride.id,
      },
    });
    const boat = await findBoat(input.boatId, clubId);
    if (boat) {
      return boat;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);
