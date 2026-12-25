-- Gives races that have already started their own copy of their buoys' positions,
-- so that moving a buoy doesn't change them. Uses where each buoy is now, which is
-- all that is known about past races.
--
-- Run once, after `prisma db push` and before anyone moves a buoy. Running it again
-- changes nothing.
UPDATE CourseBuoy cb
JOIN Buoy b ON b.id = cb.buoyId
JOIN (SELECT DISTINCT raceId FROM Fleet WHERE startTime <> 0) started ON started.raceId = cb.raceId
SET cb.lat = b.lat, cb.lon = b.lon
WHERE cb.lat IS NULL;
