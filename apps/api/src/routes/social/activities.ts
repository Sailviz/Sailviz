import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { authed } from "../../orpc";
import * as Types from "@sailviz/types";

export const activity_like_create = authed.activity.like.create.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    //create database entry
    const like = await prisma.activityLike.create({
      data: {
        activityId: input.activityId,
        userId: userId,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
      },
    });
    return like;
  },
);

export const activity_like_delete = authed.activity.like.delete.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    const ownLike = await prisma.activityLike.findFirst({
      where: { id: input.id, userId },
      select: { id: true },
    });
    if (!ownLike) {
      throw new ORPCError("NOT_FOUND", { message: "Like not found" });
    }
    //delete database entry
    const like = await prisma.activityLike.delete({
      where: {
        id: input.id,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            image: true,
          },
        },
      },
    });
    return like;
  },
);
