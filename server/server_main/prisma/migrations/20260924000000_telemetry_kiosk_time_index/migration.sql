-- The latest-frame lookups (admin /kiosks/:id/telemetry/latest and the
-- console's live snapshot) filter by kiosk and sort by time. With only a
-- kiosk_id index MySQL read and sorted every row of the kiosk (~69k, TEXT
-- column included) on each call, seconds on this host's slow disk, stalling
-- telemetry writes behind it (2026-09-24). Additive only.
CREATE INDEX `device_telemetry_kiosk_id_timestamp_idx` ON `device_telemetry`(`kiosk_id`, `timestamp`);
