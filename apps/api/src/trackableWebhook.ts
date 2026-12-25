import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type Express } from "express";
import prisma from "@sailviz/db";
import { API_URL } from "@sailviz/auth/auth";
import { WebhookPayloadSchema } from "@trackable/contract";
import { importRaceTracksSoon } from "./raceActivities";
import { reasonFor, trackableClient, trackableConnection } from "./trackable";

// Trackable tells SailViz when a tracker has uploaded its log. Each club's
// webhook is made with its own key, and has its own address and secret. If a
// message is missed, the button on the race's page does the same.

const PATH = "/webhooks/trackable";
const MAX_AGE_S = 300;

const webhookUrl = (orgId: string) => `${API_URL}${PATH}/${orgId}`;

// Makes the club's webhook if it isn't there, which includes one that was removed
// in Trackable. Never fails: races can do without it.
export async function ensureWebhook(orgId: string): Promise<void> {
  // Trackable can't reach a development computer.
  if (!API_URL.startsWith("https://")) return;
  try {
    const { enabled, connection } = await trackableConnection(orgId);
    if (!enabled || !connection) return;
    const trackable = trackableClient(connection.apiKey);
    const url = webhookUrl(orgId);
    const ours = (await trackable.webhook.all()).filter((h) => h.url === url);
    if (ours.some((hook) => hook.id === connection.webhookId)) return;

    // Without its secret an old one is no use, and it can't be shown again.
    for (const { id } of ours) await trackable.webhook.remove({ id });
    const { id, secret } = await trackable.webhook.create({
      url,
      events: ["highres.received"],
    });
    const { count } = await prisma.trackableConnection.updateMany({
      where: {
        orgId,
        apiKey: connection.apiKey,
        webhookId: connection.webhookId,
      },
      data: { webhookId: id, webhookSecret: secret },
    });
    // The key changed meanwhile, or someone else was doing this too.
    if (count === 0) await trackable.webhook.remove({ id });
  } catch (error) {
    console.error(`Club ${orgId} has no webhook:`, reasonFor(error));
  }
}

// Before the club's key is replaced or removed, as only that key can do it.
export async function removeWebhook(orgId: string): Promise<void> {
  const { connection } = await trackableConnection(orgId);
  if (!connection?.webhookId) return;
  try {
    await trackableClient(connection.apiKey).webhook.remove({
      id: connection.webhookId,
    });
  } catch (error) {
    // Its messages are refused from now on, so it does no harm.
    console.error(`Club ${orgId}'s webhook wasn't removed:`, reasonFor(error));
  }
}

// The header is "t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${body}`>".
function isSigned(body: Buffer, header: string, secret: string): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((part) => part.split("=")),
  );
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > MAX_AGE_S) return false;
  const expected = createHmac("sha256", secret)
    .update(`${parts.t}.`)
    .update(body)
    .digest();
  const given = Buffer.from(parts.v1 ?? "", "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Before express.json(), because the signature is over the body as it was sent.
export function registerTrackableWebhook(app: Express) {
  app.post(
    `${PATH}/:orgId`,
    express.raw({ type: () => true, limit: "100kb" }),
    async (req, res) => {
      const orgId = String(req.params.orgId);
      const connection = await prisma.trackableConnection.findUnique({
        where: { orgId },
        select: { webhookSecret: true },
      });
      const header = req.get("x-trackable-signature") ?? "";
      const secret = connection?.webhookSecret;
      if (
        !secret ||
        !Buffer.isBuffer(req.body) ||
        !isSigned(req.body, header, secret)
      ) {
        res.sendStatus(401);
        return;
      }
      // Trackable only waits 10 seconds, so the work is done afterwards.
      res.sendStatus(200);

      let json: unknown;
      try {
        json = JSON.parse(req.body.toString("utf8"));
      } catch {
        return;
      }
      // Types added to Trackable later are ignored.
      const payload = WebhookPayloadSchema.safeParse(json).data;
      if (payload?.type !== "highres.received") return;
      const race = await prisma.race.findFirst({
        where: { trackableEventId: payload.data.eventId, series: { orgId } },
        select: { id: true },
      });
      // Events made in Trackable itself have no race.
      if (race) importRaceTracksSoon(race.id);
    },
  );
}
