ALTER TABLE "batches"
ADD COLUMN "idempotency_key" UUID,
ADD COLUMN "request_hash" TEXT;

CREATE UNIQUE INDEX "batches_created_by_id_idempotency_key_key"
ON "batches"("created_by_id", "idempotency_key");
