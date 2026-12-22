/*
  Warnings:

  - A unique constraint covering the columns `[matchId,cycleNumber,inningsNumber]` on the table `Innings` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "BallEvent_inningsId_overNumber_idx";

-- DropIndex
DROP INDEX "Innings_matchId_inningsNumber_key";

-- DropIndex
DROP INDEX "Match_status_idx";

-- DropIndex
DROP INDEX "User_role_idx";

-- AlterTable
ALTER TABLE "BallEvent" ADD COLUMN     "cycleNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Innings" ADD COLUMN     "cycleNumber" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE INDEX "BallEvent_inningsId_idx" ON "BallEvent"("inningsId");

-- CreateIndex
CREATE UNIQUE INDEX "Innings_matchId_cycleNumber_inningsNumber_key" ON "Innings"("matchId", "cycleNumber", "inningsNumber");
