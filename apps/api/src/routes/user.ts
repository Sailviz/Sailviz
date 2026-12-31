import prisma from "@sailviz/db";
import * as Types from "@sailviz/types";
import { ORPCError } from "@orpc/server";
import { findPlace } from "../entries";
import { adminOnly, authed, type AuthInfo } from "../orpc";

// People can only change their own account. Admins manage other accounts
// through better-auth's admin calls.
function assertOwnAccount(auth: AuthInfo, userId: string) {
  if (userId !== auth.userId) {
    throw new ORPCError("NOT_FOUND", { message: "User not found" });
  }
}

async function assertOwnSignOnProfile(auth: AuthInfo, profileId: string) {
  const profile = await prisma.signOnProfile.findUnique({
    where: { id: profileId },
    select: { userId: true },
  });
  if (!profile || profile.userId !== auth.userId) {
    throw new ORPCError("NOT_FOUND", { message: "Sign-on profile not found" });
  }
}

async function createUser(): Promise<Types.UserType> {
  const newUser = await prisma.user.create({
    data: {
      name: "",
      email: null,
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      startPage: "dashboard/me",
    },
  });
  return newUser as Types.UserType;
}

async function deleteUserById(userId: string): Promise<Types.UserType> {
  const deletedUser = await prisma.user.delete({
    where: { id: userId },
  });
  return deletedUser as Types.UserType;
}

export const user_create = adminOnly.user.create.handler(
  async ({ input, context }) => {
    const newUser = await createUser();
    if (!newUser) {
      throw new ORPCError("BAD_REQUEST", { message: "Could not create user" });
    }
    return newUser;
  },
);

export const user_update = authed.user.update.handler(
  async ({ input, context }) => {
    assertOwnAccount(context.auth, input.id);
    // The email isn't copied, because changing it here would skip better-auth's
    // checks (it must be unique, and verified again).
    const updatedUser = await prisma.user.update({
      where: { id: input.id },
      data: {
        name: input.name,
        startPage: input.startPage,
        image: input.image,
      },
    });
    if (!updatedUser) {
      throw new ORPCError("BAD_REQUEST", { message: "Could not update user" });
    }
    return updatedUser;
  },
);

export const user_delete = authed.user.delete.handler(
  async ({ input, context }) => {
    assertOwnAccount(context.auth, input.id);
    const deletedUser = await deleteUserById(input.id);
    if (!deletedUser) {
      throw new ORPCError("BAD_REQUEST", { message: "Could not delete user" });
    }
    return deletedUser;
  },
);

export const user_addFavourite = authed.user.addFavourite.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    const orgId = input.orgId;
    const existingFavourite = await prisma.userFavouriteOrgs.findFirst({
      where: {
        userId,
        orgId,
      },
    });
    if (existingFavourite) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Favourite already exists.",
      });
    }
    await prisma.userFavouriteOrgs.create({
      data: {
        userId,
        orgId,
      },
    });
  },
);

export const user_removeFavourite = authed.user.removeFavourite.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    const orgId = input.orgId;
    const existingFavourite = await prisma.userFavouriteOrgs.findFirst({
      where: {
        userId,
        orgId,
      },
    });
    if (!existingFavourite) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Favourite does not exist.",
      });
    }
    await prisma.userFavouriteOrgs.delete({
      where: {
        id: existingFavourite.id,
      },
    });
  },
);

export const user_results_all = authed.user.results.all.handler(
  async ({ context, input }) => {
    const where = {
      userId: context.auth.userId,
      isDeleted: false,
      fleet: { isNot: null },
    };
    const resultCount = await prisma.result.count({ where });
    const results = await prisma.result.findMany({
      where,
      orderBy: { fleet: { race: { Time: "desc" } } },
      take: input.pageSize,
      skip: (input.page - 1) * input.pageSize,
      include: {
        boat: true,
        fleet: {
          include: {
            race: {
              include: {
                series: {
                  include: {
                    organization: { select: { name: true, slug: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    return {
      resultCount,
      results: results.map((result) => {
        const { race, startTime } = result.fleet!;
        return {
          id: result.id,
          raceId: race.id,
          race: `${race.series.name} ${race.number}`,
          time: race.Time,
          club: race.series.organization,
          boat: `${result.boat?.name ?? ""} ${result.SailNumber}`,
          place: findPlace(result, race, startTime),
        };
      }),
    };
  },
);

export const user_signOnProfile_create =
  authed.user.signOnProfile.create.handler(async ({ context, input }) => {
    const { userId } = context.auth;
    const newSignOnProfile = await prisma.signOnProfile.create({
      data: {
        user: {
          connect: {
            id: userId,
          },
        },
        Helm: input.Helm,
        Crew: input.Crew,
        SailNumber: input.sailNumber,
        Boat: {
          connect: {
            id: input.boatId,
          },
        },
      },
      include: {
        Boat: true,
      },
    });
    if (!newSignOnProfile) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Could not create user profile",
      });
    }
    return newSignOnProfile as Types.SignOnProfile;
  });
export const user_signOnProfile_update =
  authed.user.signOnProfile.update.handler(async ({ input, context }) => {
    await assertOwnSignOnProfile(context.auth, input.id);
    const updatedUserProfile = await prisma.signOnProfile.update({
      where: { id: input.id },
      data: {
        Helm: input.Helm,
        Crew: input.Crew,
        SailNumber: input.SailNumber,
        Boat: {
          connect: {
            id: input.Boat.id,
          },
        },
      },
      include: {
        Boat: true,
      },
    });
    if (!updatedUserProfile) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Could not update user profile",
      });
    }
    return updatedUserProfile as Types.SignOnProfile;
  });

export const user_signOnProfile_delete =
  authed.user.signOnProfile.delete.handler(async ({ input, context }) => {
    await assertOwnSignOnProfile(context.auth, input.id);
    const deletedUserProfile = await prisma.signOnProfile.delete({
      where: { id: input.id },
      include: {
        Boat: true,
      },
    });
    if (!deletedUserProfile) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Could not delete user profile",
      });
    }
    return deletedUserProfile as Types.SignOnProfile;
  });

export const user_signOnProfile_all = authed.user.signOnProfile.all.handler(
  async ({ context }) => {
    const { userId } = context.auth;
    const profiles = await prisma.signOnProfile.findMany({
      where: {
        userId,
      },
      include: {
        Boat: true,
      },
    });
    return profiles as Types.SignOnProfile[];
  },
);

export const user_favouriteOrgs = authed.user.favouriteOrgs.handler(
  async ({ context }) => {
    const { userId } = context.auth;
    const favouriteOrgs = await prisma.userFavouriteOrgs.findMany({
      where: {
        userId,
      },
      include: {
        organization: {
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
          },
        },
      },
    });
    return favouriteOrgs as Types.userFavouriteOrgsType[];
  },
);

export const user_feed_get = authed.user.feed.get.handler(
  async ({ context, input }) => {
    const { userId } = context.auth;
    const cursor = input.cursor || null;

    const following = await prisma.follow.findMany({
      where: {
        followerId: userId,
      },
      include: {
        following: true,
      },
    });

    const followedUserIds = following.map((f) => f.followingId);

    const activities = await prisma.activity.findMany({
      where: { userId: { in: [userId, ...followedUserIds] } },
      orderBy: { createdAt: "desc" },
      take: 2,
      cursor: cursor ? { id: cursor } : undefined,
      skip: cursor ? 1 : 0,
      include: {
        activityAnalysis: true,
        user: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
        likes: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                image: true,
              },
            },
          },
        },
      },
    });

    return activities;
  },
);

export const user_activities_all = authed.user.activities.all.handler(
  async ({ context, input }) => {
    const { userId } = context.auth;
    const activities = await prisma.activity.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: input.pageSize,
      skip: (input.page - 1) * input.pageSize,
      include: {
        likes: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                image: true,
              },
            },
          },
        },
        user: true,
      },
    });

    const activityCount = await prisma.activity.count({
      where: { userId },
    });

    return { activities, activityCount };
  },
);
