import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { adminOnly, authed, requireOrg, requireOrgOwner } from "../orpc";
import { connectedHorns, isHornConnected, soundHorns } from "../horns";

export const horn_list = authed.horn.list.handler(async ({ context }) => {
  const horns = await prisma.horn.findMany({
    where: { orgId: requireOrg(context.auth) },
    orderBy: { name: "asc" },
  });
  return horns.map(({ serialNumber, name }) => ({
    serialNumber,
    name,
    connected: isHornConnected(serialNumber),
  }));
});

// Any member of the club, as they can run its races.
export const horn_sound = authed.horn.sound.handler(
  async ({ input, context }) => {
    const owned = await prisma.horn.findMany({
      where: {
        serialNumber: { in: input.serialNumbers },
        orgId: requireOrg(context.auth),
      },
      select: { serialNumber: true },
    });
    // A horn that isn't the club's any more must not stop the others sounding.
    const serialNumbers = owned.map((horn) => horn.serialNumber);
    const notOwned = input.serialNumbers.filter(
      (serialNumber) => !serialNumbers.includes(serialNumber),
    );
    const missed = [...soundHorns(serialNumbers, input.duration), ...notOwned];
    console.log(
      `[horn] ${input.duration} ms on ${input.serialNumbers.join(", ")}` +
        (missed.length ? `; not connected: ${missed.join(", ")}` : ""),
    );
    return { missed };
  },
);

export const horn_adopt = authed.horn.adopt.handler(
  async ({ input, context }) => {
    const orgId = requireOrgOwner(context.auth);
    const { serialNumber, name } = input;
    const existing = await prisma.horn.findUnique({ where: { serialNumber } });
    if (existing) {
      throw new ORPCError("CONFLICT", {
        message:
          existing.orgId === orgId
            ? `This is already your horn "${existing.name}"`
            : "This horn belongs to another club, which has to remove it first",
      });
    }
    // Catches mistyped serial numbers.
    if (!isHornConnected(serialNumber)) {
      throw new ORPCError("NOT_FOUND", {
        message:
          "No horn with this serial number is connected. Check the number, and that the horn is switched on and online.",
      });
    }
    await prisma.horn.create({ data: { serialNumber, name, orgId } });
    return { serialNumber, name, connected: true };
  },
);

export const horn_remove = authed.horn.remove.handler(
  async ({ input, context }) => {
    const { count } = await prisma.horn.deleteMany({
      where: {
        serialNumber: input.serialNumber,
        orgId: requireOrgOwner(context.auth),
      },
    });
    if (count === 0) {
      throw new ORPCError("NOT_FOUND", { message: "Horn not found" });
    }
  },
);

export const horn_all = adminOnly.horn.all.handler(async () => {
  const adopted = await prisma.horn.findMany({
    select: {
      serialNumber: true,
      name: true,
      organization: { select: { name: true } },
    },
    orderBy: { name: "asc" },
  });
  const connected = connectedHorns();
  const connections = new Map(connected.map((c) => [c.serialNumber, c]));
  const adoptedSerials = new Set(adopted.map((horn) => horn.serialNumber));
  return [
    ...adopted.map((horn) => ({
      serialNumber: horn.serialNumber,
      name: horn.name,
      clubName: horn.organization.name,
      address: connections.get(horn.serialNumber)?.address ?? null,
      connectedAt: connections.get(horn.serialNumber)?.connectedAt ?? null,
    })),
    ...connected
      .filter((c) => !c.serialNumber || !adoptedSerials.has(c.serialNumber))
      .map((c) => ({ ...c, name: null, clubName: null })),
  ];
});
