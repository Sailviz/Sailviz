import prisma from "@sailviz/db";

// "Upper Thames S.C." becomes "upper-thames-s-c".
function toSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "club";
}

export async function uniqueSlug(name: string): Promise<string> {
  const base = toSlug(name);
  let slug = base;
  for (let n = 2; await isTaken(slug); n++) slug = `${base}-${n}`;
  return slug;
}

async function isTaken(slug: string): Promise<boolean> {
  return (await prisma.organization.count({ where: { slug } })) > 0;
}
