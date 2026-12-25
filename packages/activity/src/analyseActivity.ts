import prisma from "@sailviz/db";
import { Client as MinioClient } from "minio";
import { computeAnalysis } from "./computeAnalysis";
import * as config from "./config";
import { XMLParser } from "fast-xml-parser";
import * as Types from "@sailviz/types";

const minioClient = new MinioClient({
  endPoint: config.MINIO_ENDPOINT as string,
  useSSL: true,
  accessKey:
    (config.MINIO_ACCESS_KEY as string) || process.env.MINIO_ACCESS_KEY || "",
  secretKey:
    (config.MINIO_SECRET_KEY as string) || process.env.MINIO_SECRET_KEY || "",
});

async function parseGPX(buffer: Buffer): Promise<Types.Position[]> {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
  });
  const xml = buffer.toString("utf8");
  const gpx = parser.parse(xml);

  const points: Types.Position[] = [];

  const toArray = (x: any) => (Array.isArray(x) ? x : x ? [x] : []);

  const trks = toArray(gpx.gpx?.trk);
  for (const trk of trks) {
    const segs = toArray(trk.trkseg);
    for (const seg of segs) {
      const trkpts = toArray(seg.trkpt);
      for (const p of trkpts) {
        const lat = parseFloat(p.lat);
        const lon = parseFloat(p.lon);
        const timestamp = Math.floor(new Date(p.time).getTime());
        console.log(`Parsing GPX point: time=${p.time}`);
        console.log(
          `Parsed GPX point: lat=${lat}, lon=${lon}, timestamp=${timestamp}`,
        );

        points.push({ lat, lon, timestamp });
      }
    }
  }

  // sort by time just in case
  points.sort((a, b) => a.timestamp - b.timestamp);

  return points;
}

export async function analyseActivity(activityId: string) {
  console.log(`[analysis] Starting analysis for ${activityId}`);

  // Load activity metadata
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    include: {
      result: {
        include: {
          fleet: {
            include: {
              race: {
                include: {
                  courseBuoys: {
                    include: {
                      buoy: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  // Buoys move between races: use where they were for this one, if it was kept.
  const courseBuoys = (activity?.result?.fleet?.race?.courseBuoys || []).map(
    (mark) => ({
      ...mark,
      buoy: {
        ...mark.buoy,
        lat: mark.lat ?? mark.buoy.lat,
        lon: mark.lon ?? mark.buoy.lon,
      },
    }),
  );

  if (!activity) {
    throw new Error(`Activity ${activityId} not found`);
  }

  if (!activity.s3Key) {
    throw new Error(`Activity ${activityId} has no s3Key`);
  }

  // Download GPX file from MinIO
  console.log(`[analysis] Downloading GPX from MinIO: ${activity.s3Key}`);
  const stream = await minioClient.getObject("sailviz", activity.s3Key);
  const gpxBuffer = await streamToBuffer(stream);

  // Parse GPX
  console.log(`[analysis] Parsing GPX…`);
  const track = await parseGPX(gpxBuffer);

  // Compute analysis (VMG, tacks, gybes, segments, stats)
  console.log(`[analysis] Computing analysis…`);
  // Marks the user placed or adjusted for this activity, if any
  const userMarks = Array.isArray(activity.courseMarks)
    ? (activity.courseMarks as unknown as Types.ActivityMark[])
    : null;
  const analysis = computeAnalysis(track, courseBuoys, userMarks);
  console.log(`[analysis] Analysis result:`, analysis);

  // Save ActivityAnalysis to DB
  console.log(`[analysis] Saving analysis to DB…`);
  await prisma.activityAnalysis.upsert({
    where: { id: activityId },
    update: analysis,
    create: {
      id: activityId,
      ...analysis,
    },
  });

  console.log(`[analysis] Completed analysis for ${activityId}`);
}

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
