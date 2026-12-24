import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { authed, base, requireOrg } from "../orpc";
import * as Types from "@sailviz/types";

export async function findBoats(orgId: string) {
  var standardBoats = await prisma.boat.findMany({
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
  standardBoats.forEach((boat) => {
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
  var standard = await prisma.boat.findUnique({
    where: {
      id: boatId,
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
    organizationId: orgId,
  } as Types.BoatType;

  return boat;
}

export const boat_standard_create = base.boat.standard.create.handler(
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

export const boat_standard_delete = base.boat.standard.delete.handler(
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

export const boat_standard_update = authed.boat.standard.update.handler(
  async ({ input, context }) => {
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

export const boat_org_update = authed.boat.org.update.handler(
  async ({ input, context }) => {
    const clubId = requireOrg(context.auth);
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

export const boat_org_delete = authed.boat.org.delete.handler(
  async ({ input, context }) => {
    const clubId = requireOrg(context.auth);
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
