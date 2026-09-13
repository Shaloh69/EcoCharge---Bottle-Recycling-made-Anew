-- Load metering: device detection and energy-based credit consumption.
-- Additive only: every column is nullable or defaulted, so existing rows and
-- the currently deployed API are unaffected until the new code ships.
ALTER TABLE `charging_sessions`
  ADD COLUMN `energy_wh` DOUBLE NOT NULL DEFAULT 0,
  ADD COLUMN `peak_watts` DOUBLE NULL,
  ADD COLUMN `device_class` VARCHAR(20) NULL,
  ADD COLUMN `end_reason` VARCHAR(30) NULL,
  ADD COLUMN `last_metered_at` DATETIME(3) NULL,
  ADD COLUMN `over_limit_since` DATETIME(3) NULL;
