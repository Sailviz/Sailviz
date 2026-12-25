import prisma from "@sailviz/db";
import dayjs from "dayjs";
import { ORPCError } from "@orpc/server";
import { assertOrgOwns, authed, base, type AuthInfo } from "../orpc";
import { assertCanRunRace, findRaceAccess, isDemoSeries } from "../raceAccess";
import { atRacePosition, defaultCourse, positionForRace } from "../course";
import { updateBuoyPositions } from "../buoyTracking";
import { createEventForNewRace, stopRaceEvent } from "../raceTracking";
import { ensureWebhook } from "../trackableWebhook";
import * as Types from "@sailviz/types";

export async function findTodaysRace(orgId: string) {
  var result = await prisma.race.findMany({
    where: {
      AND: [
        {
          Time: {
            gte: dayjs()
              .set("hour", 0)
              .set("minute", 0)
              .set("second", 0)
              .format("YYYY-MM-DD HH:ss"),
            lte: dayjs()
              .set("hour", 24)
              .set("minute", 0)
              .set("second", 0)
              .format("YYYY-MM-DD HH:ss"),
          },
        },
        {
          series: {
            orgId: orgId,
          },
        },
      ],
    },
    orderBy: {
      Time: "asc",
    },
    include: {
      fleets: {
        include: {
          fleetSettings: {
            include: {
              classFlag: true,
              preparatoryFlag: true,
              boats: true,
            },
          },
        },
      },
      series: {
        include: {
          tags: true,
        },
      },
    },
  });
  return result;
}

export async function findRaces(
  seriesId: string[],
  skip: number,
  take: number,
  date: string,
  historical: boolean,
) {
  var result = await prisma.race.findMany({
    skip: skip,
    take: take,
    where: {
      seriesId: {
        in: seriesId,
      },
      ...(historical ? { Time: { lte: date } } : { Time: { gte: date } }),
    },
    include: {
      series: true,
      fleets: {
        include: {
          fleetSettings: true,
        },
      },
    },
    orderBy: {
      Time: historical ? "desc" : "asc",
    },
  });
  return result;
}

export async function findRace(id: string) {
  var race = await prisma.race.findUnique({
    where: {
      id: id,
    },
    include: {
      series: {
        include: {
          tags: true,
        },
      },
      courseBuoys: {
        include: {
          buoy: true,
        },
        orderBy: {
          order: "asc",
        },
      },

      fleets: {
        include: {
          fleetSettings: {
            include: {
              boats: true,
              classFlag: true,
              preparatoryFlag: true,
            },
          },
          results: {
            where: {
              isDeleted: false,
            },
            include: {
              boat: true,
              laps: {
                where: {
                  isDeleted: false,
                },
                orderBy: {
                  time: "asc",
                },
              },
            },
          },
        },
        orderBy: {
          id: "asc",
        },
      },
    },
  });

  if (!race) {
    throw new ORPCError("NOT_FOUND");
  }

  var modifications = await prisma.boatOverride.findMany({
    where: {
      orgId: race.series.orgId,
    },
  });
  race.fleets.forEach((fleet, i) => {
    if (!fleet.results) {
      console.error(`Fleet ${i} has no results`);
      return;
    }
    fleet.results.forEach((res, index) => {
      if (!res.boat) {
        console.error(`Result ${index} in fleet ${i} has no boat`);
        return;
      }
      var modifiedBoat = modifications.find(
        (mod) => mod.boatId === res.boat!.id,
      );
      if (modifiedBoat) {
        race!.fleets[i].results[index].boat = {
          ...res.boat,
          py: modifiedBoat.py,
          pursuitStartTime: modifiedBoat.pursuitStartTime,
        } as any;
      } else {
        race!.fleets[i].results[index].boat = {
          ...res.boat,
          pursuitStartTime: 0,
        } as any;
      }
    });
  });
  return race;
}

export async function findRacesForUser(
  userId: string,
  skip = 0,
  take = 50,
  date = dayjs().toISOString(),
  historical = false,
) {
  const where: any = {
    fleets: {
      some: {
        results: {
          some: {
            userId: userId,
          },
        },
      },
    },
    ...(historical ? { Time: { lte: date } } : { Time: { gte: date } }),
  };

  const result = await prisma.race.findMany({
    skip,
    take,
    where,
    include: {
      series: true,
      fleets: {
        include: {
          fleetSettings: true,
          results: {
            include: {
              boat: true,
              laps: true,
            },
          },
        },
      },
    },
    orderBy: {
      Time: historical ? "desc" : "asc",
    },
  });
  return result;
}

export async function findTodaysRacesScoped(scope: {
  type: string;
  clubId?: string;
  userId?: string;
}) {
  if (scope.type === "club") {
    if (!scope.clubId) return [];
    return await findTodaysRace(scope.clubId);
  }
  if (scope.type === "personal") {
    if (!scope.userId) return [];
    // use start/end of today
    const start = dayjs()
      .set("hour", 0)
      .set("minute", 0)
      .set("second", 0)
      .format("YYYY-MM-DD HH:ss");
    const end = dayjs()
      .set("hour", 24)
      .set("minute", 0)
      .set("second", 0)
      .format("YYYY-MM-DD HH:ss");
    const result = await prisma.race.findMany({
      where: {
        AND: [
          { Time: { gte: start, lte: end } },
          {
            fleets: {
              some: {
                results: {
                  some: {
                    userId: scope.userId,
                  },
                },
              },
            },
          },
        ],
      },
      orderBy: { Time: "asc" },
      include: {
        fleets: {
          include: {
            fleetSettings: true,
            results: { include: { boat: true, laps: true } },
          },
        },
        series: true,
      },
    });
    return result;
  }
  return [];
}

export async function countRaces(
  seriesId: string[],
  date: string,
  historical: boolean,
) {
  var result = await prisma.race.count({
    where: {
      seriesId: {
        in: seriesId,
      },
      ...(historical ? { Time: { lte: date } } : { Time: { gte: date } }),
    },
  });
  return result;
}

export const updateRace = authed.race.update.handler(
  async ({ input, context }) => {
    await assertCanRunRace(context.auth, await findRaceAccess(input.id));
    const updatedRace = await prisma.race.update({
      where: { id: input.id },
      data: {
        Duties: input.Duties,
        Time: input.Time,
        Type: input.Type,
        sequenceStartTime: input.sequenceStartTime,
      },
      include: {
        series: {
          include: {
            tags: true,
          },
        },
        fleets: {
          include: {
            fleetSettings: {
              include: {
                boats: true,
                classFlag: true,
                preparatoryFlag: true,
              },
            },
          },
        },
      },
    });
    if (updatedRace) {
      return updatedRace;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const race_delete = authed.race.delete.handler(
  async ({ input, context }) => {
    const race = await findRaceAccess(input.id);
    assertOrgOwns(context.auth, race?.series.orgId, "Race");
    // Otherwise its event would run on, holding its trackers, with no race to
    // stop it from.
    await stopRaceEvent(input.id);
    // The database refuses to delete a race that still has a course.
    const [, deletedRace] = await prisma.$transaction([
      prisma.courseBuoy.deleteMany({ where: { raceId: input.id } }),
      prisma.race.delete({
        where: { id: input.id },
        include: {
          fleets: {
            include: {
              fleetSettings: {
                include: {
                  classFlag: true,
                  preparatoryFlag: true,
                  boats: true,
                },
              },
            },
          },
          series: {
            include: {
              tags: true,
            },
          },
        },
      }),
    ]);
    if (deletedRace) {
      return deletedRace;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

// An abandoned race can't be run again: its Trackable event is finished for good.
export const race_abandon = authed.race.abandon.handler(
  async ({ input, context }) => {
    const race = await findRaceAccess(input.id);
    assertOrgOwns(context.auth, race?.series.orgId, "Race");
    await prisma.race.update({
      where: { id: input.id },
      data: { abandoned: true },
    });
    return { stopError: await stopRaceEvent(input.id) };
  },
);

export const race_today = base.race.today.handler(async ({ input }) => {
  const races = await findTodaysRace(input.orgId);
  return races;
});

export const race_create = authed.race.create.handler(
  async ({ input, context }) => {
    const series = await prisma.series.findUnique({
      where: { id: input.seriesId },
    });
    if (!series) {
      throw new ORPCError("NOT_FOUND", { message: "Series not found" });
    }
    const isDemo = await isDemoSeries(series.id);
    if (!isDemo) {
      assertOrgOwns(context.auth, series.orgId, "Series");
    }
    const club = await prisma.organization.findUnique({
      where: { id: series.orgId },
      include: {
        orgData: true,
      },
    });

    if (!club) {
      throw new ORPCError("Club not found");
    }

    let duties = await prisma.duties.findMany({
      where: { orgDataId: club.orgData!.id },
    });
    //create json with key value pairs of duty name and duty id
    let dutiesJson: { [key: string]: string } = {};
    duties.forEach((d) => {
      dutiesJson[d.name] = "";
    });

    var races: Types.RaceType[] = await prisma.race.findMany({
      where: {
        seriesId: input.seriesId,
      },
      include: {
        series: {
          include: {
            tags: true,
          },
        },
        fleets: {
          include: {
            fleetSettings: {
              include: {
                classFlag: true,
                preparatoryFlag: true,
                boats: true,
              },
            },
          },
        },
      },
    });
    var number = 1;
    //this numbers the race with the lowest number that is not being used.
    while (races.some((object) => object.number === number)) {
      number++;
    }

    const newRace = await prisma.race.create({
      data: {
        number: number,
        Time: dayjs().format("YYYY-MM-DD HH:mm:ss.SSS"),
        Type: "Handicap",
        Duties: dutiesJson,
        series: {
          connect: {
            id: input.seriesId,
          },
        },
        courseBuoys: { create: await defaultCourse(series.orgId) },
      },
      include: {
        series: {
          include: {
            tags: true,
          },
        },
        fleets: {
          include: {
            fleetSettings: true,
          },
        },
      },
    });
    var fleets = await prisma.fleetSettings.findMany({
      where: {
        seriesId: input.seriesId,
      },
    });
    console.log("fleets in series:");
    console.log(fleets);
    // create fleet for each fleet setting
    await Promise.all(
      fleets.map(async (fleet) => {
        console.log("creating fleet for fleet setting: " + fleet.id);
        const newFleet = await prisma.fleet.create({
          data: {
            startTime: 0,
            fleetSettings: {
              connect: {
                id: fleet.id,
              },
            },
            race: {
              connect: {
                id: newRace.id,
              },
            },
          },
        });
        console.log("created fleet: ");
        console.log(newFleet);
      }),
    );

    if (!isDemo) {
      await createEventForNewRace(newRace.id, series.orgId);
      void ensureWebhook(series.orgId);
    }

    const race = await findRace(newRace.id);
    console.log(race);

    if (race) {
      return race as Types.RaceType;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const race_org = base.race.org.handler(async ({ input }) => {
  const races = await prisma.race.findMany({
    skip: (input.page - 1) * input.pageSize,
    take: input.pageSize,
    where: {
      series: {
        orgId: input.orgId,
      },
      ...(input.historical
        ? { Time: { lte: input.date } }
        : { Time: { gte: input.date } }),
    },
    orderBy: {
      Time: input.historical ? "desc" : "asc",
    },
    include: {
      series: {
        include: {
          tags: true,
        },
      },
      fleets: {
        include: {
          fleetSettings: {
            include: {
              classFlag: true,
              preparatoryFlag: true,
              boats: true,
            },
          },
        },
      },
    },
  });
  const count = await prisma.race.count({
    where: {
      series: {
        orgId: input.orgId,
      },
      ...(input.historical
        ? { Time: { lte: input.date } }
        : { Time: { gte: input.date } }),
    },
  });
  return { races, count };
});

export const race_find = base.race.find.handler(async ({ input }) => {
  const race = await findRace(input.raceId);
  if (race) {
    return {
      ...race,
      courseBuoys: race.courseBuoys.map(atRacePosition),
    } as Types.RaceType;
  } else {
    throw new ORPCError("NOT_FOUND");
  }
});

// A course can only use the club's own buoys.
async function assertOwnsBuoy(auth: AuthInfo, buoyId: string) {
  const buoy = await prisma.buoy.findUnique({
    where: { id: buoyId },
    select: { orgId: true },
  });
  assertOrgOwns(auth, buoy?.orgId, "Buoy");
}

async function assertOwnsCourseBuoy(auth: AuthInfo, courseBuoyId: string) {
  const courseBuoy = await prisma.courseBuoy.findUnique({
    where: { id: courseBuoyId },
    select: { race: { select: { series: { select: { orgId: true } } } } },
  });
  assertOrgOwns(auth, courseBuoy?.race.series.orgId, "Course buoy");
}

export const race_course_add = authed.race.course.add.handler(
  async ({ input, context }) => {
    const race = await findRaceAccess(input.raceId);
    assertOrgOwns(context.auth, race?.series.orgId, "Race");
    await assertOwnsBuoy(context.auth, input.buoyId);
    const newCourseBuoy = await prisma.courseBuoy.create({
      data: {
        side: input.side,
        order: input.order,
        buoy: {
          connect: {
            id: input.buoyId,
          },
        },
        race: {
          connect: {
            id: input.raceId,
          },
        },
        ...(await positionForRace(input.raceId, input.buoyId)),
      },
      include: {
        buoy: true,
      },
    });
    return newCourseBuoy;
  },
);

export const race_course_update = authed.race.course.update.handler(
  async ({ input, context }) => {
    await assertOwnsCourseBuoy(context.auth, input.id);
    await assertOwnsBuoy(context.auth, input.buoy.id);
    const current = await prisma.courseBuoy.findUniqueOrThrow({
      where: { id: input.id },
      select: { raceId: true, buoyId: true },
    });
    const swapped = current.buoyId !== input.buoy.id;
    const updatedCourseBuoy = await prisma.courseBuoy.update({
      where: {
        id: input.id,
      },
      data: {
        side: input.side,
        order: input.order,
        buoy: {
          connect: {
            id: input.buoy.id,
          },
        },
        ...(swapped
          ? await positionForRace(current.raceId, input.buoy.id)
          : {}),
      },
      include: {
        buoy: true,
      },
    });
    return updatedCourseBuoy;
  },
);

export const race_course_delete = authed.race.course.delete.handler(
  async ({ input, context }) => {
    await assertOwnsCourseBuoy(context.auth, input.courseBuoyId);
    const deletedCourseBuoy = await prisma.courseBuoy.delete({
      where: {
        id: input.courseBuoyId,
      },
      include: {
        buoy: true,
      },
    });
    return deletedCourseBuoy;
  },
);

export const race_course_updatePositions =
  authed.race.course.updatePositions.handler(async ({ input, context }) => {
    const race = await findRaceAccess(input.raceId);
    assertOrgOwns(context.auth, race?.series.orgId, "Race");
    if (race!.fleets.some((fleet) => fleet.startTime !== 0)) {
      throw new ORPCError("CONFLICT", {
        message: "This race has started, so its buoys can't be moved",
      });
    }
    const buoys = await prisma.buoy.findMany({
      where: {
        isMoveable: true,
        courseBuoys: { some: { raceId: input.raceId } },
      },
      orderBy: { name: "asc" },
    });
    return updateBuoyPositions(race!.series.orgId, buoys);
  });
