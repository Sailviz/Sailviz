import { ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";
import { authed } from "../orpc";
import {
  assertCanRunRace,
  assertSignOnOpen,
  canRunRace,
  findFleetRaceAccess,
} from "../raceAccess";
import {
  trackNewEntry,
  untrackDeletedEntry,
  updateEntryTracking,
} from "../raceTracking";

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
      throw new ORPCError("CONFLICT", {
        message: "This boat is already entered",
      });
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
    if (!input.trackerId) return { ...newResult, trackingError: null };
    const trackingError = await trackNewEntry(newResult.id, input.trackerId);
    const { trackableParticipantId } = await prisma.result.findUniqueOrThrow({
      where: { id: newResult.id },
      select: { trackableParticipantId: true },
    });
    return { ...newResult, trackableParticipantId, trackingError };
  },
);

export const updateResult = authed.result.update.handler(
  async ({ input, context }) => {
    const current = await prisma.result.findUnique({
      where: { id: input.id },
      select: {
        fleetId: true,
        userId: true,
        Helm: true,
        SailNumber: true,
        trackableParticipantId: true,
      },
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
    }
    let moved = false;
    if (canRun && input.fleetId !== current.fleetId) {
      const newRace = await findFleetRaceAccess(input.fleetId);
      await assertCanRunRace(context.auth, newRace, "Fleet");
      moved = newRace?.id !== race.id;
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

    // This runs for every pursuit position during a race, so only go to
    // Trackable when something it knows about has changed.
    const renamed =
      input.Helm !== current.Helm || input.SailNumber !== current.SailNumber;
    if (
      input.trackerId === undefined &&
      !(current.trackableParticipantId && (renamed || moved))
    ) {
      return { ...updatedResult, trackingError: null };
    }
    const trackingError = await updateEntryTracking(input.id, {
      renamed,
      movedFrom: moved ? { orgId: race.series.orgId } : null,
      trackerId: input.trackerId,
    });
    const { trackableParticipantId } = await prisma.result.findUniqueOrThrow({
      where: { id: input.id },
      select: { trackableParticipantId: true },
    });
    return { ...updatedResult, trackableParticipantId, trackingError };
  },
);

// Saves the finishing lap and the finish time together. Saved one after the other,
// a race loaded in between has a boat with an extra lap that hasn't finished.
export const finishResult = authed.result.finish.handler(
  async ({ input, context }) => {
    const result = await prisma.result.findUnique({
      where: { id: input.id },
      select: { fleetId: true },
    });
    await assertCanRunRace(
      context.auth,
      result?.fleetId ? await findFleetRaceAccess(result.fleetId) : null,
      "Result",
    );
    await prisma.$transaction([
      prisma.lap.create({
        data: { time: input.time, isDeleted: false, resultId: input.id },
      }),
      prisma.result.update({
        where: { id: input.id },
        data: { finishTime: input.time },
      }),
    ]);
    return { id: input.id };
  },
);

export const deleteResult = authed.result.delete.handler(
  async ({ input, context }) => {
    const current = await prisma.result.findUnique({
      where: { id: input.id },
      select: { fleetId: true },
    });
    const race = current?.fleetId
      ? await findFleetRaceAccess(current.fleetId)
      : null;
    await assertCanRunRace(context.auth, race, "Result");
    const res = await prisma.result.delete({
      where: {
        id: input.id,
      },
      include: {
        laps: true,
        fleet: true,
      },
    });
    const trackingError = res.trackableParticipantId
      ? await untrackDeletedEntry(
          race!.series.orgId,
          res.trackableParticipantId,
        )
      : null;
    return { ...res, trackingError };
  },
);
