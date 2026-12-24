-- Clubs have two roles: owners can change settings, members can only run races.
-- Turns the old club admins into owners. Safe to run more than once.
--
-- Run order, on each database:
--   1. prisma db push (also adds Boat.orgId)
--   2. this script
--   3. deploy the API and web

UPDATE `member` SET role = 'owner' WHERE role = 'admin';

-- Clubs that still have no owner, with their members. Nobody can change these
-- clubs' settings until someone is made an owner:
--   UPDATE `member` SET role = 'owner' WHERE id = '<member id>';
SELECT o.name AS club, m.id AS memberId, u.name AS person, m.role
FROM `Organization` o
LEFT JOIN `member` m ON m.organizationId = o.id
LEFT JOIN `user` u ON u.id = m.userId
WHERE o.id <> 'admin-id'
  AND NOT EXISTS (
    SELECT 1 FROM `member` owners
    WHERE owners.organizationId = o.id AND FIND_IN_SET('owner', owners.role)
  )
ORDER BY o.name;
