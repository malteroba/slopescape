-- The archive of GeoSphere Austria is imported again (ADR-0055): the current winter mixed the values of observers and sensors, and a few
-- stations those of two places. Values from the archive are those of exactly 6:00 UTC.

DELETE FROM snow_depth
WHERE measured_at % 86400 = 21600 AND station_id IN (SELECT id FROM station WHERE network = 'geosphere');

DELETE FROM snow_depth_archive WHERE network = 'geosphere';
