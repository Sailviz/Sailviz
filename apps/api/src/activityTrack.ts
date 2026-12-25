import { Client as MinioClient } from "minio";
import { Point } from "@influxdata/influxdb-client";
import { analysisQueue } from "@sailviz/queue";
import * as config from "./config";
import { influxWrite } from "./influx";

// Where an activity's track is kept: a GPX file, which the worker analyses, and
// its positions in InfluxDB, which the maps show.

export interface TrackPoint {
  lat: number;
  lon: number;
  timestamp: number; // ms
}

export const minioClient = new MinioClient({
  endPoint: config.MINIO_ENDPOINT as string,
  useSSL: true,
  accessKey:
    (config.MINIO_ACCESS_KEY as string) || process.env.MINIO_ACCESS_KEY || "",
  secretKey:
    (config.MINIO_SECRET_KEY as string) || process.env.MINIO_SECRET_KEY || "",
});

// Where an activity's GPX is stored. Never taken from the request, which could
// name someone else's file.
export function gpxKey(activity: { id: string; userId: string }) {
  return `activity/${activity.userId}/${activity.id}`;
}

export async function writePositions(
  activityId: string,
  positions: TrackPoint[],
): Promise<void> {
  for (const { lat, lon, timestamp } of positions) {
    influxWrite.writePoint(
      new Point("position")
        .tag("activityId", activityId)
        .stringField("pos", `{"lat":${lat},"lon":${lon}}`)
        .timestamp(new Date(timestamp)),
    );
  }
  await influxWrite.flush();
}

export async function queueAnalysis(activityId: string): Promise<void> {
  // Delay the job to ensure the data is fully written to database
  await analysisQueue.add("analyseActivity", { activityId }, { delay: 2000 });
}

export function toGpx(positions: TrackPoint[]): string {
  const points = positions.map(
    ({ lat, lon, timestamp }) =>
      `<trkpt lat="${lat}" lon="${lon}"><time>${new Date(timestamp).toISOString()}</time></trkpt>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="SailViz" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
${points.join("\n")}
</trkseg></trk></gpx>
`;
}
