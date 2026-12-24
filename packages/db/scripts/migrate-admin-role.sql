-- Gives better-auth's admin role to everyone in the old admin club, which is
-- how platform admins were marked before. Safe to run more than once.
--
-- Run order, on each database:
--   1. prisma db push (adds user.role and the other admin columns)
--   2. this script
--   3. deploy the API and web
-- Admins then need to log out and back in: sessions cache the user's role.

UPDATE `user` u
JOIN `member` m ON m.userId = u.id
SET u.role = 'admin'
WHERE m.organizationId = 'admin-id';

-- Check who is now an admin.
SELECT id, name, email, role FROM `user` WHERE role = 'admin';
