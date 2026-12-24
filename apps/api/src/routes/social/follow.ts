import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { authed } from "../../orpc";
import * as Types from "@sailviz/types";

export const follow_create = authed.social.follow.create.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    if (userId === input.followingId) {
      throw new ORPCError("BAD_REQUEST", {
        message: "User cannot follow themselves",
      });
    }
    //create database entry
    const follow = await prisma.follow.create({
      data: {
        followerId: userId,
        followingId: input.followingId,
      },
    });
    return follow;
  },
);

export const follow_delete = authed.social.follow.delete.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    //delete database entry
    const follow = await prisma.follow.delete({
      where: {
        followerId_followingId: {
          followerId: input.followerId,
          followingId: input.followingId,
        },
      },
    });
    return follow;
  },
);

export const follow_getFollowers = authed.social.follow.getFollowers.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    //get followers from database
    const followers = await prisma.follow.findMany({
      where: {
        followingId: input.userId,
      },
      include: {
        follower: true,
      },
    });
    //convert to array of ReducedUserType
    const reducedFollowers: Types.ReducedUserType[] = followers.map((f) => {
      return {
        id: f.follower.id,
        name: f.follower.name,
        image: f.follower.image,
      };
    });
    return reducedFollowers;
  },
);

export const follow_getFollowing = authed.social.follow.getFollowing.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    //get following from database
    const following = await prisma.follow.findMany({
      where: {
        followerId: input.userId,
      },
      include: {
        following: true,
      },
    });
    //convert to array of ReducedUserType
    const reducedFollowing: Types.ReducedUserType[] = following.map((f) => {
      return {
        id: f.following.id,
        name: f.following.name,
        image: f.following.image,
      };
    });
    return reducedFollowing;
  },
);
