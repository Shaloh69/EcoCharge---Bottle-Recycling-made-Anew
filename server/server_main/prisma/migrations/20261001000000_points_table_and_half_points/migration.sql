-- Thesis Table 2.3 (user, 2026-10-01): points per bottle size, 1 point =
-- 1 minute, and a 190 mL bottle earns HALF a point. Credit columns become
-- DOUBLE; every write is rounded to a half point (creditService.roundToHalf),
-- and halves are exact in binary floating point, so the ledger stays exact.
-- Existing whole-number values carry over unchanged.

-- AlterTable
ALTER TABLE `users` MODIFY `credit_balance` DOUBLE NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `bottle_deposits` MODIFY `credits_awarded` DOUBLE NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `credit_transactions` MODIFY `amount` DOUBLE NOT NULL,
    MODIFY `balance_after` DOUBLE NOT NULL;

-- AlterTable
ALTER TABLE `charging_sessions` MODIFY `credits_used` DOUBLE NOT NULL;

-- Settings. Stored rows override the code defaults, and the live system held
-- the old scheme (10 min and 5 Wh per credit, three S/M/L tiers, PHP 11/kWh).
-- The old tier and energy-budget keys no longer exist; the new table is read
-- from the code defaults until an admin edits it.
DELETE FROM `system_settings` WHERE `key` IN (
  'credit_tier_s_max_ml', 'credit_tier_s_credits',
  'credit_tier_m_max_ml', 'credit_tier_m_credits',
  'credit_tier_l_credits', 'energy_budget_wh_per_credit'
);
INSERT INTO `system_settings` (`key`, `value`, `updated_at`) VALUES
  ('base_minutes_per_credit', '1', NOW(3)),
  ('electricity_rate_php_per_kwh', '18', NOW(3))
ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), `updated_at` = NOW(3);
