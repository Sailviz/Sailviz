import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { adminOnly, authed, base, requireOrg, requireOrgOwner } from "../orpc";
import * as Types from "@sailviz/types";

export async function findFlags(orgId: string) {
  // Fetch standard flags from the database
  var standardFlags = await prisma.flag.findMany({
    where: {
      orgId: null,
    },
  });
  var customFlags = await prisma.flag.findMany({
    where: {
      orgId: orgId,
    },
    omit: { orgId: true },
  });
  // Combine standard and custom flags
  const result = [...standardFlags, ...customFlags];
  return result;
}

export async function findFlag(flagId: string): Promise<Types.Flag> {
  var flag = await prisma.flag.findUnique({
    where: {
      id: flagId,
    },
  });
  if (!flag) {
    throw new ORPCError("NOT_FOUND", { message: "Flag not found" });
  }

  return flag;
}

export const flag_create = adminOnly.flag.standard.create.handler(
  async ({ input }) => {
    const newFlag = await prisma.flag.create({
      data: {
        name: input.name,
        s3key: input.s3key,
      },
    });
    if (newFlag) {
      return newFlag;
    } else {
      throw new ORPCError("Flag not created");
    }
  },
);

export const flag_delete = adminOnly.flag.standard.delete.handler(
  async ({ input }) => {
    const deletedFlag = await prisma.flag.delete({
      where: { id: input.flagId },
    });
    if (deletedFlag) {
      return deletedFlag;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const flag_update = adminOnly.flag.standard.update.handler(
  async ({ input }) => {
    const updatedFlag = await prisma.flag.update({
      where: { id: input.id },
      data: input,
    });
    if (!updatedFlag) {
      throw new ORPCError("BAD_REQUEST", { message: "Could not update flag" });
    }
    return updatedFlag;
  },
);

export const flag_find = authed.flag.standard.find.handler(
  async ({ input }) => {
    const flag = await prisma.flag.findUnique({
      where: {
        id: input.flagId,
        orgId: null, // Ensure it's a standard flag
      },
    });
    if (flag) {
      return flag;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);

export const flag_org_custom = authed.flag.org.custom.handler(
  async ({ context }) => {
    const orgId = requireOrg(context.auth);
    const flagsList = await prisma.flag.findMany({
      where: {
        orgId: orgId,
      },
      orderBy: {
        name: "asc",
      },
    });
    if (flagsList) {
      return flagsList;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);

export const flag_org_all = authed.flag.org.all.handler(async ({ context }) => {
  const orgId = requireOrg(context.auth);
  const flagsList = await findFlags(orgId);
  if (flagsList) {
    return flagsList;
  } else {
    throw new ORPCError("NOT_FOUND");
  }
});

export const flag_standard_all = base.flag.standard.all.handler(async () => {
  const flagsList = await prisma.flag.findMany({
    where: {
      orgId: null,
    },
    orderBy: {
      name: "asc",
    },
  });
  if (flagsList) {
    return flagsList;
  } else {
    throw new ORPCError("NOT_FOUND");
  }
});

export const flag_custom_update = authed.flag.org.update.handler(
  async ({ input, context }) => {
    const clubId = requireOrgOwner(context.auth);
    const flagToUpdate = await prisma.flag.findFirst({
      where: {
        id: input.id,
        orgId: clubId,
      },
    });
    if (flagToUpdate) {
      await prisma.flag.update({
        where: {
          id: flagToUpdate.id,
        },
        data: {
          name: input.name,
          s3key: input.s3key,
        },
      });
    } else {
      throw new ORPCError("NOT_FOUND", {
        message: "No flag found to update",
      });
    }
    const flag = await findFlag(input.id);
    if (flag) {
      return flag;
    } else {
      throw new ORPCError("NOT_FOUND");
    }
  },
);

export const flag_custom_delete = authed.flag.org.delete.handler(
  async ({ input, context }) => {
    const clubId = requireOrgOwner(context.auth);
    const flagToDelete = await prisma.flag.findFirst({
      where: {
        id: input.flagId,
        orgId: clubId,
      },
    });
    if (!flagToDelete) {
      throw new ORPCError("NOT_FOUND", {
        message: "No customisation found for this flag",
      });
    }
    await prisma.flag.delete({
      where: {
        id: flagToDelete.id,
      },
    });
    return flagToDelete;
  },
);

export const flag_custom_create = authed.flag.org.create.handler(
  async ({ input, context }) => {
    const clubId = requireOrgOwner(context.auth);
    const newFlag = await prisma.flag.create({
      data: {
        name: input.name,
        s3key: input.s3key,
        orgId: clubId,
      },
    });
    if (newFlag) {
      return newFlag;
    } else {
      throw new ORPCError("Flag not created");
    }
  },
);
