-- CreateEnum
CREATE TYPE "batch_status" AS ENUM ('UPLOADED', 'PARSING', 'PARSED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "batch_item_status" AS ENUM ('PENDING', 'PROCESSING', 'MATCHED', 'RESEARCHED', 'SYNCED', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "status" "batch_status" NOT NULL DEFAULT 'UPLOADED',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_items" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "part_number" TEXT NOT NULL,
    "normalized_part_number" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "manufacturer" TEXT,
    "size" TEXT,
    "status" "batch_item_status" NOT NULL DEFAULT 'PENDING',
    "duplicate_flag" BOOLEAN NOT NULL DEFAULT false,
    "matched_erp_id" UUID,
    "match_score" DOUBLE PRECISION,
    "source_row" INTEGER,
    "source_page" INTEGER,
    "source_url" TEXT,
    "fetched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "batch_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erp_products" (
    "id" UUID NOT NULL,
    "part_number" TEXT NOT NULL,
    "normalized_part_number" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "manufacturer" TEXT,
    "size" TEXT,
    "specs" JSONB,
    "image_path" TEXT,
    "datasheet_path" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "erp_products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "batches_created_by_id_idx" ON "batches"("created_by_id");

-- CreateIndex
CREATE INDEX "batches_status_idx" ON "batches"("status");

-- CreateIndex
CREATE INDEX "batches_created_at_idx" ON "batches"("created_at");

-- CreateIndex
CREATE INDEX "batch_items_normalized_part_number_idx" ON "batch_items"("normalized_part_number");

-- CreateIndex
CREATE INDEX "batch_items_batch_id_normalized_part_number_idx" ON "batch_items"("batch_id", "normalized_part_number");

-- CreateIndex
CREATE INDEX "batch_items_batch_id_status_idx" ON "batch_items"("batch_id", "status");

-- CreateIndex
CREATE INDEX "batch_items_batch_id_duplicate_flag_idx" ON "batch_items"("batch_id", "duplicate_flag");

-- CreateIndex
CREATE INDEX "batch_items_status_idx" ON "batch_items"("status");

-- CreateIndex
CREATE INDEX "batch_items_matched_erp_id_idx" ON "batch_items"("matched_erp_id");

-- CreateIndex
CREATE INDEX "erp_products_normalized_part_number_manufacturer_idx" ON "erp_products"("normalized_part_number", "manufacturer");

-- CreateIndex
CREATE INDEX "erp_products_product_name_idx" ON "erp_products"("product_name");

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_items" ADD CONSTRAINT "batch_items_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_items" ADD CONSTRAINT "batch_items_matched_erp_id_fkey" FOREIGN KEY ("matched_erp_id") REFERENCES "erp_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
