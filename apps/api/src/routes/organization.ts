import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { authed, base, requireOrg } from "../orpc";
import { createStripeCustomer } from "./stripe";
import * as Types from "@sailviz/types";

export async function getOrg(orgId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    include: {
      orgData: {
        include: {
          defaultClassFlag: true,
          defaultPreparatoryFlag: true,
        },
      },
    },
    omit: {
      stripeCustomerId: true,
      createdAt: true,
    },
  });
  console.log("getOrg", org);
  return org as Types.Org; //have to do unknown as settings isn't typed in db
}

export async function updateOrgById(input: any) {
  const org = await prisma.organization.update({
    where: { id: input.id },
    data: input,
  });
  return org as Types.Org;
}

export const org_all = base.organization.all.handler(async ({ input }) => {
  const orgs = await prisma.organization.findMany({
    omit: {
      stripeCustomerId: true,
      createdAt: true,
    },
  });
  console.log(orgs);
  const filteredOrgs = orgs.filter((org) => org.id != "admin-id");
  return filteredOrgs as Types.Org[];
});

export const org_create = base.organization.create.handler(
  async ({ input }) => {
    //create a new org with default settings
    const newOrg = await prisma.organization.create({
      data: {
        name: input.name,
        createdAt: new Date(),
        slug: input.name,
        metadata: "",
      },
    });

    //create stripe customer
    createStripeCustomer(newOrg.id);

    if (newOrg) {
      return newOrg as Types.Org;
    } else {
      throw new ORPCError("Org not created");
    }
  },
);

export const org_find = base.organization.find.handler(async ({ input }) => {
  const org = await prisma.organization.findUnique({
    where: { id: input.orgId },
  });
  if (org) {
    return org as Types.Org;
  } else {
    throw new ORPCError("Org not found");
  }
});

export const org_name = base.organization.name.handler(async ({ input }) => {
  const org = await prisma.organization.findUnique({
    where: { name: input.orgName },
    omit: {
      stripeCustomerId: true,
    },
  });
  if (org) {
    return org as Types.Org;
  } else {
    throw new ORPCError("Org not found");
  }
});

export const org_findByStripeCustomerId =
  base.organization.findByStripeCustomerId.handler(async ({ input }) => {
    const org = await prisma.organization.findFirst({
      where: { stripeCustomerId: input.stripeCustomerId },
    });
    if (org) {
      return org as Types.Org;
    } else {
      throw new ORPCError("Org not found");
    }
  });

export const org_session = authed.organization.session.handler(
  async ({ context }) => {
    const orgId = requireOrg(context.auth);
    const club = await getOrg(orgId);
    if (!club) {
      throw new ORPCError("NOT_FOUND");
    }
    console.log("org session", club);
    return club;
  },
);

export const org_update = authed.organization.update.handler(
  async ({ input, context }) => {
    const updatedClub = updateOrgById(input);
    if (!updatedClub) {
      throw new ORPCError("BAD_REQUEST", { message: "Could not update club" });
    }
    return updatedClub;
  },
);

// ORG DATA
export const orgData_update = base.organization.orgData.update.handler(
  async ({ input }) => {
    const updatedOrgData = await prisma.orgData.update({
      where: {
        id: input.id,
      },
      data: {
        defaultPursuitLength: input.defaultPursuitLength,
        trackableOrgId: input.trackableOrgId,
      },
      include: {
        duties: true,
        defaultClassFlag: true,
        defaultPreparatoryFlag: true,
      },
    });
    if (!updatedOrgData) {
      throw new ORPCError("Failed to update organization data");
    }
    return updatedOrgData;
  },
);

// DUTIES

export const duty_create = authed.organization.duties.create.handler(
  async ({ input, context }) => {
    console.log("Creating duty with input:", input);
    const org = await prisma.organization.findUnique({
      where: { id: requireOrg(context.auth) },
    });
    console.log("orgDataId", org);
    const newDuty = await prisma.duties.create({
      data: {
        orgData: {
          connect: {
            id: org?.orgDataId!,
          },
        },
        name: "Duty",
      },
    });
    if (!newDuty) {
      throw new ORPCError("Failed to create duty");
    }
    return newDuty;
  },
);

export const duty_update = base.organization.duties.update.handler(
  async ({ input }) => {
    const updatedDuty = await prisma.duties.update({
      where: {
        id: input.id,
      },
      data: {
        name: input.name,
      },
    });
    if (!updatedDuty) {
      throw new ORPCError("Failed to update duty");
    }
    return updatedDuty;
  },
);

export const buoy_session = authed.organization.buoys.session.handler(
  async ({ context }) => {
    const orgId = requireOrg(context.auth);
    const buoys = await prisma.buoy.findMany({
      where: { orgId: orgId },
    });
    return buoys as Types.BuoyType[];
  },
);
