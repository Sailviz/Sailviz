import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import {
  adminOnly,
  assertOrgOwns,
  authed,
  base,
  requireOrg,
  requireOrgOwner,
} from "../orpc";
import { createStripeCustomer } from "./stripe";
import { uniqueSlug } from "../slug";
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
  return org as Types.Org; //have to do unknown as settings isn't typed in db
}

export const org_all = base.organization.all.handler(async ({ input }) => {
  const orgs = await prisma.organization.findMany({
    omit: {
      stripeCustomerId: true,
      createdAt: true,
    },
  });
  const filteredOrgs = orgs.filter((org) => org.id != "admin-id");
  return filteredOrgs as Types.Org[];
});

export const org_create = adminOnly.organization.create.handler(
  async ({ input }) => {
    //create a new org with default settings
    const newOrg = await prisma.organization.create({
      data: {
        name: input.name,
        createdAt: new Date(),
        slug: await uniqueSlug(input.name),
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
  adminOnly.organization.findByStripeCustomerId.handler(async ({ input }) => {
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
    return club;
  },
);

// The name is part of the club's public page addresses, so only platform admins
// can change it. The slug never changes: it is printed on sign-on posters. Clubs change their own settings through orgData.update.
export const org_update = adminOnly.organization.update.handler(
  async ({ input }) => {
    const updatedClub = await prisma.organization.update({
      where: { id: input.id },
      data: { name: input.name, logo: input.logo },
    });
    return updatedClub as Types.Org;
  },
);

// ORG DATA
export const orgData_update = authed.organization.orgData.update.handler(
  async ({ input, context }) => {
    requireOrgOwner(context.auth);
    const orgData = await prisma.orgData.findUnique({
      where: { id: input.id },
      select: { organizationId: true },
    });
    assertOrgOwns(context.auth, orgData?.organizationId, "Club settings");
    const updatedOrgData = await prisma.orgData.update({
      where: {
        id: input.id,
      },
      data: {
        defaultPursuitLength: input.defaultPursuitLength,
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
  async ({ context }) => {
    const newDuty = await prisma.duties.create({
      data: {
        // Found by club, because Organization.orgDataId isn't always filled in.
        orgData: {
          connect: { organizationId: requireOrgOwner(context.auth) },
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

export const duty_update = authed.organization.duties.update.handler(
  async ({ input, context }) => {
    requireOrgOwner(context.auth);
    const duty = await prisma.duties.findUnique({
      where: { id: String(input?.id) },
      select: { orgData: { select: { organizationId: true } } },
    });
    assertOrgOwns(context.auth, duty?.orgData.organizationId, "Duty");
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
