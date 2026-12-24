import { ORPCError } from "@orpc/server";
import * as config from "../config";
import {
  assertAdmin,
  authed,
  base,
  requireOrgOwner,
  type AuthInfo,
} from "../orpc";
import { randomUUID } from "crypto";
import { Client as MinioClient } from "minio";
import prisma from "@sailviz/db";

const minioClient = new MinioClient({
  endPoint: config.MINIO_ENDPOINT as string,
  useSSL: true,
  accessKey:
    (config.MINIO_ACCESS_KEY as string) || process.env.MINIO_ACCESS_KEY || "",
  secretKey:
    (config.MINIO_SECRET_KEY as string) || process.env.MINIO_SECRET_KEY || "",
});

type NewImage = {
  ownerType: "user" | "organisation" | "public";
  category: string;
};

// Whose image this is, if the caller may upload it: their own, their club's, or
// a public one (the standard flags), which only platform admins can add.
async function imageOwner(
  auth: AuthInfo,
  ownerType: NewImage["ownerType"],
): Promise<string | null> {
  if (ownerType === "user") return auth.userId;
  if (ownerType === "organisation") return requireOrgOwner(auth);
  await assertAdmin(auth);
  return null;
}

function imageKey(image: NewImage, ownerId: string | null, id: string) {
  return `${image.ownerType}/${ownerId ?? "global"}/${image.category}/${id}`;
}

export const image_createUploadUrl = authed.image.createUploadUrl.handler(
  async ({ input, context }) => {
    const id = randomUUID();
    const ownerId = await imageOwner(context.auth, input.ownerType);
    const key = imageKey(input, ownerId, id);

    const presigned = await minioClient.presignedPutObject(
      config.MINIO_BUCKET_SAILVIZ,
      key,
      300, // 5 minutes
    );

    return {
      uploadUrl: presigned,
      id,
      key,
    };
  },
);

export const image_saveMetadata = authed.image.saveMetadata.handler(
  async ({ input, context }) => {
    const ownerId = await imageOwner(context.auth, input.ownerType);
    const newImage = await prisma.image.create({
      data: {
        id: input.id,
        ownerType: input.ownerType,
        s3Key: imageKey(input, ownerId, input.id),
        category: input.category,
        ownerId,
      },
    });

    return newImage;
  },
);

export const image_orgBanner = base.image.orgBanner.handler(
  async ({ input }) => {
    const image = await prisma.image.findFirst({
      where: {
        ownerType: "organisation",
        ownerId: input.orgId,
        category: "banner",
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (!image) {
      return null;
    }

    const presignedUrl = await minioClient.presignedGetObject(
      config.MINIO_BUCKET_SAILVIZ,
      image.s3Key,
    );

    return presignedUrl;
  },
);

// Public, because results pages show flags. The bucket also holds people's GPX
// files, so this only gives links to images.
const IMAGE_KEY =
  /^(user|organisation|public)\/[\w-]+\/(flag|banner|logo)\/[\w-]+$/;

export const image_getURL = base.image.getURL.handler(async ({ input }) => {
  if (!IMAGE_KEY.test(input.s3key)) {
    throw new ORPCError("NOT_FOUND", { message: "Image not found" });
  }
  const presignedUrl = await minioClient.presignedGetObject(
    config.MINIO_BUCKET_SAILVIZ,
    input.s3key,
  );
  return presignedUrl;
});
