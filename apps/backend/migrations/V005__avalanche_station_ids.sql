-- The stations of the avalanche warning services of Salzburg and Styria get new ids within the hour (ADR-0055), so each one was
-- stored as many stations with a day each. They are collected again under an id that stays; the network is due at once.

DELETE FROM snow_depth WHERE station_id IN (
    SELECT id FROM station WHERE network = 'avalanche-report' AND provider_name IN ('LWD Salzburg', 'LWD Steiermark')
);

DELETE FROM station WHERE network = 'avalanche-report' AND provider_name IN ('LWD Salzburg', 'LWD Steiermark');

DELETE FROM snow_depth_collection WHERE network = 'avalanche-report';
