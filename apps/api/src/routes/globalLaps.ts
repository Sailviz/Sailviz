import { ORPCError } from "@orpc/server";
import { base } from "../orpc";
import prisma from "@sailviz/db";

export const lap_global = base.lap.global.handler(async ({ context }) => {
  var laps = await prisma.lap.count({});
  console.log(laps);
  if (laps) {
    return laps;
  } else {
    throw new ORPCError("BAD_REQUEST");
  }
});
