import { implement, ORPCError } from "@orpc/server";
import type { RequestHeadersPluginContext } from "@orpc/server/plugins";
import prisma from "@sailviz/db";
import { auth } from "@sailviz/auth/auth";
import { ORPCcontract } from "./contract";

// Login and club checks, laid out like Trackable's packages/api/src/orpc.ts so
// both APIs work the same way. This is the only
// place that implements the contract; route files import from here.

// Who is making the request, worked out once per request by `authed`.
export interface AuthInfo {
  userId: string;
  // A practice-mode (Demo) login, not a real account.
  isAnonymous: boolean;
  // The session's active club, only if the user is still a member of it.
  orgId: string | null;
  // The user's role in that club: owner or member.
  orgRole: string | null;
}

// Public procedures start from here. The request headers come from the
// RequestHeadersPlugin registered in server.ts.
export const base =
  implement(ORPCcontract).$context<RequestHeadersPluginContext>();

// Who is logged in, or null. Works for cookie sessions (web) and bearer tokens
// (Tauri). For public procedures that show members more; others use `authed`.
export async function findAuth(
  headers: Headers | undefined,
): Promise<AuthInfo | null> {
  const session = (await auth.api.getSession({
    headers: headers ?? new Headers(),
  })) as any; // the auth export's type leaves out the plugins' fields
  if (!session) return null;

  // The active club is stored on the session; confirm the user is still a
  // member, so removing someone from a club takes effect immediately.
  const activeOrgId: string | null = session.session.activeOrganizationId;
  const member = activeOrgId
    ? await prisma.member.findFirst({
        where: { organizationId: activeOrgId, userId: session.user.id },
        select: { role: true },
      })
    : null;

  return {
    userId: session.user.id,
    isAnonymous: session.user.isAnonymous === true,
    orgId: member ? activeOrgId : null,
    orgRole: member?.role ?? null,
  };
}

// Requires a login.
export const authed = base.use(async ({ context, next }) => {
  const authInfo = await findAuth(context.reqHeaders);
  if (!authInfo) {
    throw new ORPCError("UNAUTHORIZED", { message: "Login required" });
  }
  return next({ context: { auth: authInfo } });
});

// Platform admins only (better-auth's admin role), as in Trackable. The role is
// read from the database because the session can be cached in the browser's
// cookie, so taking the role away takes effect immediately.
export const adminOnly = authed.use(async ({ context, next }) => {
  await assertAdmin(context.auth);
  return next();
});

// The same check, for procedures where only some requests need an admin.
export async function assertAdmin(auth: AuthInfo): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.userId },
    select: { role: true },
  });
  const roles = (user.role ?? "").split(",").map((role) => role.trim());
  if (!roles.includes("admin")) {
    throw new ORPCError("FORBIDDEN", { message: "Admin only" });
  }
}

// The caller's active club, or an error if none is selected.
export function requireOrg(auth: AuthInfo): string {
  if (!auth.orgId) {
    throw new ORPCError("FORBIDDEN", { message: "Select a club first" });
  }
  return auth.orgId;
}

// The caller's active club, or an error if they don't own it. Members can run
// races, but only owners change settings: the shared clubhouse login is a member.
export function requireOrgOwner(auth: AuthInfo): string {
  const orgId = requireOrg(auth);
  const roles = (auth.orgRole ?? "").split(",").map((role) => role.trim());
  if (!roles.includes("owner")) {
    throw new ORPCError("FORBIDDEN", {
      message: "Only club owners can change settings",
    });
  }
  return orgId;
}

// Throws unless the record belongs to the caller's active club. Uses NOT_FOUND
// rather than FORBIDDEN so other clubs' IDs can't be probed.
export function assertOrgOwns(
  auth: AuthInfo,
  recordOrgId: string | null | undefined,
  what = "Record",
): void {
  if (!recordOrgId || recordOrgId !== requireOrg(auth)) {
    throw new ORPCError("NOT_FOUND", { message: `${what} not found` });
  }
}
