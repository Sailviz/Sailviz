import { ORPCError } from "@orpc/server";
import * as config from "../config";
import { authed, type AuthInfo } from "../orpc";
import { Client as MinioClient } from "minio";
import prisma, { Prisma } from "@sailviz/db";
import { XMLParser } from "fast-xml-parser";
import { Point } from "@influxdata/influxdb-client";
import { influxQuery, influxWrite } from "./../influx";
import * as Types from "@sailviz/types";
import { analysisQueue, getAnalysisQueueEvents } from "@sailviz/queue";

const ANALYSE_TIMEOUT_MS = 60_000;

const minioClient = new MinioClient({
  endPoint: config.MINIO_ENDPOINT as string,
  useSSL: true,
  accessKey:
    (config.MINIO_ACCESS_KEY as string) || process.env.MINIO_ACCESS_KEY || "",
  secretKey:
    (config.MINIO_SECRET_KEY as string) || process.env.MINIO_SECRET_KEY || "",
});

// The activity, if it's the caller's own. Only its owner can change it.
async function findOwnActivity(auth: AuthInfo, activityId: string) {
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, userId: auth.userId },
  });
  if (!activity) {
    throw new ORPCError("NOT_FOUND", { message: "Activity not found" });
  }
  return activity;
}

// Where an activity's GPX is stored. Never taken from the request, which could
// name someone else's file.
function gpxKey(activity: { id: string; userId: string }) {
  return `activity/${activity.userId}/${activity.id}`;
}

export const activity_createUploadUrl = authed.activity.createUploadUrl.handler(
  async ({ input, context }) => {
    const key = gpxKey(await findOwnActivity(context.auth, input.activityId));

    const presigned = await minioClient.presignedPutObject(
      config.MINIO_BUCKET_SAILVIZ,
      key,
      300, // 5 minutes
    );

    return {
      uploadUrl: presigned,
      key,
    };
  },
);

async function streamToString(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf-8");
}

export const activity_saveMetadata = authed.activity.saveMetadata.handler(
  async ({ context, input }) => {
    const key = gpxKey(await findOwnActivity(context.auth, input.activityId));
    const gpxStream = await minioClient.getObject(
      config.MINIO_BUCKET_SAILVIZ,
      key,
    );

    const gpxString = await streamToString(gpxStream);

    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "",
    });
    const jsonObj = parser.parse(gpxString);
    const trackPoints = jsonObj.gpx.trk.trkseg.trkpt;
    const rows = trackPoints.map((pt: any) => ({
      timestamp: Math.floor(new Date(pt.time).getTime()),
      lat: parseFloat(pt.lat),
      lon: parseFloat(pt.lon),
    }));

    for (const row of rows) {
      const timestamp_ms = new Date(row.timestamp);

      const point = new Point("position")
        .tag("activityId", input.activityId)
        .stringField("pos", `{"lat":${row.lat},"lon":${row.lon}}`)
        .timestamp(timestamp_ms);
      influxWrite.writePoint(point);
    }
    await influxWrite.flush();

    const startTime = rows[0].timestamp / 1000;
    const endTime = rows[rows.length - 1].timestamp / 1000;

    console.log("startTime", startTime, "endTime", endTime);

    const activity = await prisma.activity.update({
      where: {
        id: input.activityId,
      },
      data: {
        s3Key: key,
        startTime: startTime,
        endTime: endTime,
        type: "Sail",
      },
      include: {
        activityAnalysis: true,
        user: true,
        likes: {
          include: {
            user: true,
          },
        },
      },
    });

    await analysisQueue.add(
      "analyseActivity",
      {
        activityId: activity.id,
      },
      { delay: 2000 },
    ); // Delay the job to ensure the data is fully written to database

    return activity;
  },
);

export const activity_analyse = authed.activity.analyse.handler(
  async ({ input, context }) => {
    await findOwnActivity(context.auth, input.activityId);
    return { ok: await analyseAndWait(input.activityId) };
  },
);

export const activity_setMarks = authed.activity.setMarks.handler(
  async ({ input, context }) => {
    await findOwnActivity(context.auth, input.activityId);
    await prisma.activity.update({
      where: {
        id: input.activityId,
      },
      data: {
        courseMarks: input.marks ?? Prisma.DbNull,
      },
    });
    return { ok: await analyseAndWait(input.activityId) };
  },
);

/**
 * Queue an analysis and wait for the worker to finish it, so the caller can
 * reload the new analysis straight away. False if it failed or timed out.
 */
async function analyseAndWait(activityId: string): Promise<boolean> {
  const job = await analysisQueue.add("analyseActivity", { activityId });
  try {
    await job.waitUntilFinished(getAnalysisQueueEvents(), ANALYSE_TIMEOUT_MS);
    return true;
  } catch (err) {
    console.error(
      `Analysis of activity ${activityId} failed or timed out`,
      err,
    );
    return false;
  }
}

export const activity_create = authed.activity.create.handler(
  async ({ input, context }) => {
    const newActivity = await prisma.activity.create({
      data: {
        createdAt: new Date(),
        userId: context.auth.userId,
        type: "Sail",
      },
    });
    return { id: newActivity.id };
  },
);

// Anyone logged in can see activities and their GPS tracks, but not the public.
export const activity_find = authed.activity.find.handler(async ({ input }) => {
  const activity = await prisma.activity.findUnique({
    where: {
      id: input.activityId,
    },
    include: {
      activityAnalysis: true,
      user: true,
      result: { select: { fleet: { select: { raceId: true } } } },
      likes: {
        include: {
          user: true,
        },
      },
    },
  });
  if (!activity) {
    throw new ORPCError("NOT_FOUND");
  }
  const { result, ...found } = activity;
  return { ...found, raceId: result?.fleet?.raceId ?? null };
});

export const activity_update = authed.activity.update.handler(
  async ({ input, context }) => {
    await findOwnActivity(context.auth, input.id);
    return prisma.activity.update({
      where: {
        id: input.id,
      },
      data: {
        title: input.title,
        description: input.description,
      },
      include: {
        activityAnalysis: true,
        user: true,
        likes: {
          include: {
            user: true,
          },
        },
      },
    });
  },
);

export const activity_positions = authed.activity.positions.handler(
  async ({ input }) => {
    const activity = await prisma.activity.findUnique({
      where: {
        id: input.activityId,
      },
    });
    if (!activity) {
      throw new ORPCError("NOT_FOUND");
    }

    let fluxQuery = `from(bucket: "${config.INFLUXDB_BUCKET}")
                  |> range(start: ${activity.startTime}, stop: ${activity.endTime})
                  |> filter(fn: (r) => r["activityId"] == "${activity.id}")
                  |> filter(fn: (r) => r["_field"] == "pos")`;

    const positions: Types.Position[] = [];
    await new Promise<void>((resolve, reject) => {
      influxQuery.queryRows(fluxQuery, {
        next(row, tableMeta) {
          const o = tableMeta.toObject(row);
          const value = JSON.parse(o._value);
          if (value.lat === 0 && value.lon === 0) return;
          const time = new Date(o._time).getTime();
          positions.push({
            lat: value.lat,
            lon: value.lon,
            timestamp: time,
          });
        },
        error(error) {
          console.log("Error querying InfluxDB:", error);
          reject(error);
        },
        complete() {
          resolve();
        },
      });
    });
    return positions;
  },
);

export const activity_linkToResult = authed.activity.linkToResult.handler(
  async ({ input, context }) => {
    await findOwnActivity(context.auth, input.activityId);
    const result = await prisma.result.findFirst({
      where: { id: input.resultId, userId: context.auth.userId },
      select: { id: true },
    });
    if (!result) {
      throw new ORPCError("NOT_FOUND", { message: "Result not found" });
    }
    await prisma.activity.update({
      where: {
        id: input.activityId,
      },
      data: {
        result: {
          connect: {
            id: input.resultId,
          },
        },
      },
    });
    return {
      activityId: input.activityId,
      resultId: input.resultId,
    };
  },
);
