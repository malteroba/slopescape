-- The archive of SNOTEL is read again (ADR-0055): now with the stations up to 80 km from the ski areas instead of 30 km.

DELETE FROM snow_depth_archive WHERE network = 'snotel';
