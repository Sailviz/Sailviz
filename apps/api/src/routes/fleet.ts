import { implement, ORPCError } from "@orpc/server";
import prisma from "@sailviz/db";
import { ORPCcontract } from "../contract";
import { FleetSettingsType } from "@sailviz/types";
import { findSeries } from "./series";
import { authMiddleware } from "../middleware";

const os = implement(ORPCcontract);

export async function findFleet(id: string) {
  var result = await prisma.fleet.findUnique({
    where: {
      id: id,
    },
    include: {
      results: {
        include: {
          laps: {
            orderBy: {
              time: "asc",
            },
          },
          boat: true,
        },
      },
      fleetSettings: {
        include: {
          boats: true,
          classFlag: true,
          preparatoryFlag: true,
        },
      },
    },
  });
  return result;
}

export async function findFleetandRace(id: string) {
  var result = await prisma.fleet.findUnique({
    where: {
      id: id,
    },
    include: {
      race: {
        include: {
          series: true,
        },
      },
      results: {
        include: {
          laps: {
            orderBy: {
              time: "asc",
            },
          },
          boat: true,
        },
      },
      fleetSettings: {
        include: {
          boats: true,
          classFlag: true,
          preparatoryFlag: true,
        },
      },
    },
  });
  return result;
}

async function createFleet(raceId: string, fleetSettingsId: string) {
  var res = await prisma.fleet.create({
    data: {
      startTime: 0,
      race: {
        connect: {
          id: raceId,
        },
      },
      fleetSettings: {
        connect: {
          id: fleetSettingsId,
        },
      },
    },
  });
  return res;
}

export const fleet_update = os.fleet.update.handler(async ({ input }) => {
  const updatedFleet = await prisma.fleet.update({
    where: { id: input.id },
    data: {
      startTime: input.startTime,
      recalls: input.recalls,
    },
    include: {
      fleetSettings: {
        include: {
          boats: true,
          classFlag: true,
          preparatoryFlag: true,
        },
      },
    },
  });
  if (updatedFleet) {
    return updatedFleet;
  } else {
    throw new ORPCError("BAD_REQUEST");
  }
});

export const createFleetSettings = os.fleet.settings.create
  .use(authMiddleware)
  .handler(async ({ input, context }) => {
    const session = context.session as any;
    const clubId = session?.session.activeOrganizationId as string;
    const orgData = await prisma.orgData.findUnique({
      where: {
        organizationId: clubId,
      },
    });
    if (!orgData) {
      throw new ORPCError("NOT_FOUND");
    }
    const newFleetSettings = await prisma.fleetSettings.create({
      data: {
        name: "Fleet",
        series: {
          connect: {
            id: input.seriesId,
          },
        },
        start: 1,
        classFlag: {
          connect: {
            id: orgData.defaultClassFlagId,
          },
        },
        preparatoryFlag: {
          connect: {
            id: orgData.defaultPreparatoryFlagId,
          },
        },
      },
    });
    if (newFleetSettings) {
      // we then need to add a new fleet to each race in the series
      const series = await findSeries(input.seriesId, true);
      series.races.forEach((race) => {
        createFleet(race.id, newFleetSettings.id);
      });
      return newFleetSettings;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  });

export const fleet_settings_find = os.fleet.settings.find.handler(
  async ({ input }) => {
    const fleetSettings = await prisma.fleetSettings.findMany({
      where: {
        seriesId: input.seriesId,
      },
      include: {
        boats: true,
        classFlag: true,
        preparatoryFlag: true,
      },
    });
    return fleetSettings;
  },
);

export const fleet_settings_delete = os.fleet.settings.delete.handler(
  async ({ input }) => {
    const deletedFleetSettings = await prisma.fleetSettings.delete({
      where: { id: input.fleetSettingsId },
    });
    if (deletedFleetSettings) {
      return deletedFleetSettings;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const fleet_settings_update = os.fleet.settings.update.handler(
  async ({ input }) => {
    const updatedFleetSettings = await prisma.fleetSettings.update({
      where: { id: input.id },
      data: {
        name: input.name,
        start: input.start,
        boats: {
          set: [
            ...input.boats.map((boat) => ({
              id: boat.id,
            })),
          ],
        },
        classFlag: {
          connect: {
            id: input.classFlag?.id,
          },
        },
        preparatoryFlag: {
          connect: {
            id: input.preparatoryFlag?.id,
          },
        },
      },
      include: {
        boats: true,
        classFlag: true,
        preparatoryFlag: true,
      },
    });
    if (updatedFleetSettings) {
      return updatedFleetSettings as FleetSettingsType;
    } else {
      throw new ORPCError("BAD_REQUEST");
    }
  },
);

export const fleet_find = os.fleet.find.handler(async ({ input }) => {
  const fleet = await findFleet(input.fleetId);
  if (fleet) {
    return fleet;
  } else {
    throw new ORPCError("NOT_FOUND");
  }
});

export const fleet_export_results = os.fleet.exportResults.handler(
  async ({ input }) => {
    const fleet = await findFleetandRace(input.fleetId);
    if (fleet == undefined || fleet == null) {
      throw new ORPCError("NOT_FOUND");
    }

    var csvRows: string[] = [];

    const csvheaders =
      fleet.race.Type == "Handicap"
        ? [
            "HelmName",
            "CrewName",
            "Class",
            "SailNo",
            "Laps",
            "Elapsed",
            "Corrected",
            "HandicapPosition",
            "Code",
          ]
        : [
            "HelmName",
            "CrewName",
            "Class",
            "SailNo",
            "Laps",
            "PursuitPosition",
            "Code",
          ];

    csvRows.push(csvheaders.join(","));

    fleet.results.forEach((result) => {
      if (fleet == undefined || result.boat == undefined) return;
      var time = new Date((result.finishTime - fleet.startTime) * 1000)
        .toISOString()
        .substring(11, 19);
      var values =
        fleet.race.Type == "Handicap"
          ? [
              result.Helm,
              result.Crew,
              result.boat.name,
              result.SailNumber,
              result.laps.length,
              result.finishTime == -1 ? "" : time,
              result.CorrectedTime,
              result.HandicapPosition,
              result.resultCode,
            ]
          : [
              result.Helm,
              result.Crew,
              result.boat.name,
              result.SailNumber,
              result.laps.length,
              result.PursuitPosition,
              result.resultCode,
            ];
      //join values with comma
      csvRows.push(values.join(","));
    });

    let data = csvRows.join("\n");

    // Creating a Blob for having a csv file format
    // and passing the data with type
    const blob = new Blob([data], { type: "text/csv" });

    const fileName = `${fleet.race.series.name}-${fleet.race.number}-${fleet.fleetSettings.name}_Results.csv`;

    return new File([data], fileName, { type: "text/csv" });
  },
);
