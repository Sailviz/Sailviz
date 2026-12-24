import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { authed } from "../../orpc";
import * as Types from "@sailviz/types";

export async function findUsers(
  take: number,
  skip: number,
  search: string | null,
) {
  var users = await prisma.user.findMany({
    where: {
      name: search
        ? {
            contains: search,
          }
        : undefined,
    },
    take: take,
    skip: skip,
  });
  return { users };
}

export const social_findUsers = authed.social.find_users.handler(
  async ({ input, context }) => {
    const { userId } = context.auth;
    const users = await findUsers(
      input.pageSize,
      (input.page - 1) * input.pageSize,
      input.search,
    );
    if (users) {
      return users.users;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);
