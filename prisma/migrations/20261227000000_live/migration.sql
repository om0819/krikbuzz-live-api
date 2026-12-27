ALTER TABLE "Match" ADD COLUMN "simulating" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "nextTick" TIMESTAMP(3);
ALTER TABLE "BallEvent" ADD COLUMN "commentary" TEXT;
ALTER TABLE "Innings" ADD COLUMN "summary" TEXT;
CREATE INDEX "ChatMessage_matchId_createdAt_id_idx" ON "ChatMessage"("matchId","createdAt","id");
