-- Dataset gathering (2026-10-12): admin takes the kiosk out of service, the belt
-- runs, the kiosk camera records one uncut video, the API turns it into frames.

-- CreateTable
CREATE TABLE `dataset_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kiosk_id` INTEGER NOT NULL,
    `label` VARCHAR(120) NOT NULL,
    `notes` TEXT NULL,
    `fps` DOUBLE NOT NULL DEFAULT 2,
    `conveyor` BOOLEAN NOT NULL DEFAULT true,
    `status` ENUM('recording', 'processing', 'ready', 'failed') NOT NULL DEFAULT 'recording',
    `started_by` INTEGER NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ended_at` DATETIME(3) NULL,
    `processed_at` DATETIME(3) NULL,
    `video_count` INTEGER NOT NULL DEFAULT 0,
    `frame_count` INTEGER NOT NULL DEFAULT 0,
    `video_bytes` DOUBLE NOT NULL DEFAULT 0,
    `zip_bytes` DOUBLE NULL,
    `error` TEXT NULL,

    INDEX `dataset_sessions_status_idx`(`status`),
    INDEX `dataset_sessions_started_at_idx`(`started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `dataset_videos` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `session_id` INTEGER NOT NULL,
    `index` INTEGER NOT NULL,
    `bytes` DOUBLE NOT NULL DEFAULT 0,
    `duration_s` DOUBLE NULL,
    `frame_count` INTEGER NOT NULL DEFAULT 0,
    `complete` BOOLEAN NOT NULL DEFAULT false,
    `error` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `dataset_videos_session_id_index_key`(`session_id`, `index`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `dataset_sessions` ADD CONSTRAINT `dataset_sessions_kiosk_id_fkey` FOREIGN KEY (`kiosk_id`) REFERENCES `kiosks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dataset_videos` ADD CONSTRAINT `dataset_videos_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `dataset_sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
