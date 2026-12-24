import { ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";
import { authed } from "../orpc";
import { assertCanRunRace, findFleetRaceAccess } from "../raceAccess";

export const lap_create = authed.lap.create.handler(
  async ({ input, context }) => {
    const result = await prisma.result.findUnique({
      where: { id: input.resultId },
      select: { fleetId: true },
    });
    await assertCanRunRace(
      context.auth,
      result?.fleetId ? await findFleetRaceAccess(result.fleetId) : null,
      "Result",
    );
    const newLap = await prisma.lap.create({
      data: {
        time: input.time,
        isDeleted: false,
        result: {
          connect: {
            id: input.resultId,
          },
        },
      },
    });
    if (newLap) {
      return newLap;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const lap_delete = authed.lap.delete.handler(
  async ({ input, context }) => {
    const lap = await prisma.lap.findUnique({
      where: { id: input.lapId },
      select: { result: { select: { fleetId: true } } },
    });
    await assertCanRunRace(
      context.auth,
      lap?.result.fleetId
        ? await findFleetRaceAccess(lap.result.fleetId)
        : null,
      "Lap",
    );
    const deletedLap = await prisma.lap.delete({
      where: { id: input.lapId },
    });
    if (deletedLap) {
      return deletedLap;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);
