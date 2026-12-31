import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import prisma from "@sailviz/db";
import {
  admin,
  anonymous,
  bearer,
  organization,
  username,
} from "better-auth/plugins";
import * as config from "./config.js";
import { myPlugin } from "./plugin.js";

// Where this API is reached from outside.
export const API_URL = config.BASE_URL as string;

export const auth = betterAuth({
  trustedOrigins: [
    "http://localhost:3000",
    "http://localhost:5173",
    "https://dev.sailviz.com",
    "https://api.dev.sailviz.com",
    "https://sailviz.com",
    "https://api.sailviz.com",
    "http://tauri.localhost",
  ],
  plugins: [
    organization({
      teams: {
        enabled: true,
      },
      organizationHooks: {
        // The slug is printed on sign-on posters, so it never changes.
        beforeUpdateOrganization: async ({ organization }) => ({
          data: { ...organization, slug: undefined },
        }),
      },
    }),
    admin(),
    myPlugin(),
    bearer(),
    anonymous(),
  ],
  session: {
    // Long enough that sailors who race once a month are still logged in.
    expiresIn: 60 * 60 * 24 * 90,
    cookieCache: {
      enabled: true,
      // A login is only renewed, and one that was ended is only noticed, when
      // this runs out.
      maxAge: 60 * 60 * 24 * 7,
    },
  },
  user: {
    additionalFields: {
      startPage: {
        type: "string",
        defaultValue: "/dashboard/me",
        required: true,
      },
    },
  },
  database: prismaAdapter(prisma, {
    provider: "mysql", // or "mysql", "postgresql", ...etc
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 4,
  },
  socialProviders: {
    github: {
      clientId: config.AUTH_GITHUB_ID as string,
      clientSecret: config.AUTH_GITHUB_SECRET as string,
    },
  },
  advanced: {
    cookies: {
      state: {
        attributes: {
          sameSite: "none",
          secure: true,
        },
      },
    },
  },
}) as ReturnType<typeof betterAuth>;
