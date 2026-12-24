import prisma from "@sailviz/db";
import { ORPCError } from "@orpc/server";
import { adminOnly, base } from "../orpc";

export const globalConfig_find = base.globalConfig.find.handler(async () => {
  const result = await prisma.globalConfig.findFirst();
  if (result) {
    return result;
  } else {
    throw new ORPCError("Global config not found");
  }
});

export const globalConfig_update = adminOnly.globalConfig.update.handler(
  async ({ input }) => {
    await prisma.globalConfig.updateMany({
      where: { active: true },
      data: {
        demoClubId: input.demoClubId,
        demoSeriesId: input.demoSeriesId,
        demoDataId: input.demoDataId,
        demoUUID: input.demoUUID,
      },
    });
    // updateMany only returns a count, so read the saved settings back.
    const updatedConfig = await prisma.globalConfig.findFirst({
      where: { active: true },
    });
    if (!updatedConfig) {
      throw new ORPCError("NOT_FOUND", { message: "Global config not found" });
    }
    return updatedConfig;
  },
);
