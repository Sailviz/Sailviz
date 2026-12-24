import { ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";
import { authed } from "../orpc";
import {
  assertCanRunRace,
  assertSignOnOpen,
  canRunRace,
  findFleetRaceAccess,
} from "../raceAccess";

export const createResult = authed.result.create.handler(
  async ({ input, context }) => {
    const race = await findFleetRaceAccess(input.fleetId);
    if (!race) {
      throw new ORPCError("NOT_FOUND", { message: "Fleet not found" });
    }
    // Anyone who isn't running the race can only enter themselves.
    const isOwnEntry = !(await canRunRace(context.auth, race));
    if (isOwnEntry) assertSignOnOpen(context.auth, race);

    // check that a similar result doesn't already exist for the same fleet and boat
    const existingResult = await prisma.result.findFirst({
      where: {
        fleetId: input.fleetId,
        boatId: input.boat.id,
        SailNumber: input.sailNumber,
        isDeleted: false,
      },
    });
    if (existingResult) {
      throw new ORPCError("CONFLICT");
    }
    const newResult = await prisma.result.create({
      data: {
        Helm: input.helm,
        Crew: input.crew,
        SailNumber: input.sailNumber,
        finishTime: 0,
        CorrectedTime: 0,
        PursuitPosition: 0,
        HandicapPosition: 0,
        isDeleted: false,
        fleet: {
          connect: {
            id: input.fleetId,
          },
        },
        boat: {
          connect: {
            id: input.boat.id,
          },
        },
        user: isOwnEntry ? { connect: { id: context.auth.userId } } : undefined,
        laps: {},
        numberLaps: 0,
        resultCode: "",
      },
      include: {
        laps: true,
        fleet: true,
      },
    });
    if (newResult) {
      return newResult;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const updateResult = authed.result.update.handler(
  async ({ input, context }) => {
    const current = await prisma.result.findUnique({
      where: { id: input.id },
      select: { fleetId: true, userId: true },
    });
    const race = current?.fleetId
      ? await findFleetRaceAccess(current.fleetId)
      : null;
    if (!current || !race) {
      throw new ORPCError("NOT_FOUND", { message: "Result not found" });
    }
    const canRun = await canRunRace(context.auth, race);
    if (!canRun) {
      if (current.userId !== context.auth.userId) {
        throw new ORPCError("NOT_FOUND", { message: "Result not found" });
      }
      assertSignOnOpen(context.auth, race);
    } else if (input.fleetId !== current.fleetId) {
      await assertCanRunRace(
        context.auth,
        await findFleetRaceAccess(input.fleetId),
        "Fleet",
      );
    }

    await prisma.result.update({
      where: {
        id: input.id,
      },
      data: {
        boat: {
          connect: {
            id: input.boat.id,
          },
        },
      },
    });
    const updatedResult = await prisma.result.update({
      where: { id: input.id },
      data: {
        SailNumber: input.SailNumber,
        Crew: input.Crew,
        Helm: input.Helm,
        trackableParticipantId: input.trackableParticipantId,
        // Sailors editing their own entry can't touch the scoring.
        ...(canRun
          ? {
              CorrectedTime: input.CorrectedTime,
              finishTime: input.finishTime,
              resultCode: input.resultCode,
              PursuitPosition: input.PursuitPosition,
              HandicapPosition: input.HandicapPosition,
              fleetId: input.fleetId,
              numberLaps: input.numberLaps,
              userId: input.userId,
            }
          : {}),
      },
      include: {
        laps: true,
        fleet: true,
      },
    });
    if (updatedResult) {
      return updatedResult;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const deleteResult = authed.result.delete.handler(
  async ({ input, context }) => {
    const current = await prisma.result.findUnique({
      where: { id: input.id },
      select: { fleetId: true },
    });
    await assertCanRunRace(
      context.auth,
      current?.fleetId ? await findFleetRaceAccess(current.fleetId) : null,
      "Result",
    );
    const res = await prisma.result.delete({
      where: {
        id: input.id,
      },
      include: {
        laps: true,
        fleet: true,
      },
    });
    if (res) {
      return res;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);
