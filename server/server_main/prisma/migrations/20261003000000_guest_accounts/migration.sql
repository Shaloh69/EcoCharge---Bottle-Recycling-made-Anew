-- Temporary kiosk accounts (prompt 19, user 2026-10-03): one row per person,
-- each tied to its own users row and balance. Not the old shared guest pool.

-- CreateTable
CREATE TABLE `guest_accounts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `guest_number` VARCHAR(8) NULL,
    `issued_number` VARCHAR(8) NOT NULL,
    `pin_hash` VARCHAR(255) NOT NULL,
    `status` ENUM('active', 'claimed', 'expired') NOT NULL DEFAULT 'active',
    `created_kiosk_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_active_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closed_at` DATETIME(3) NULL,
    `claimed_by_user_id` INTEGER NULL,
    `closed_credits` DOUBLE NULL,

    UNIQUE INDEX `guest_accounts_user_id_key`(`user_id`),
    UNIQUE INDEX `guest_accounts_guest_number_key`(`guest_number`),
    INDEX `guest_accounts_status_last_active_at_idx`(`status`, `last_active_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `guest_accounts` ADD CONSTRAINT `guest_accounts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

