-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('intern', 'probation', 'permanent');

-- CreateEnum
CREATE TYPE "AccrualMode" AS ENUM ('upfront', 'monthly');

-- AlterTable: User (employmentType, joinedOn, probationEndDate)
ALTER TABLE "User" ADD COLUMN "employmentType" "EmploymentType" NOT NULL DEFAULT 'permanent',
ADD COLUMN "joinedOn" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "probationEndDate" DATE;

-- Backfill: existing users default to permanent and joinedOn = COALESCE(joiningDate, createdAt date in UTC)
UPDATE "User"
SET "employmentType" = 'permanent',
    "joinedOn" = COALESCE("joiningDate", ("createdAt" AT TIME ZONE 'UTC')::date);

-- AlterTable: LeaveType (accrualMode)
ALTER TABLE "LeaveType" ADD COLUMN "accrualMode" "AccrualMode" NOT NULL DEFAULT 'upfront';

-- AlterTable: LeaveBalance (widen allocated to DECIMAL(6,2) for exact 2-decimal monthly accrual storage)
ALTER TABLE "LeaveBalance" ALTER COLUMN "allocated" TYPE DECIMAL(6,2);

-- CreateTable: LeaveTypePolicy
CREATE TABLE "LeaveTypePolicy" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "employmentType" "EmploymentType" NOT NULL,
    "eligible" BOOLEAN NOT NULL DEFAULT true,
    "daysPerYear" DECIMAL(5,1),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "LeaveTypePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable: LeaveAccrual
CREATE TABLE "LeaveAccrual" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "leaveYear" INTEGER NOT NULL,
    "monthIndex" INTEGER NOT NULL,
    "amount" DECIMAL(6,2) NOT NULL,
    "employmentType" "EmploymentType" NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveAccrual_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaveTypePolicy_orgId_leaveTypeId_idx" ON "LeaveTypePolicy"("orgId", "leaveTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveTypePolicy_leaveTypeId_employmentType_key" ON "LeaveTypePolicy"("leaveTypeId", "employmentType");

-- CreateIndex
CREATE INDEX "LeaveAccrual_orgId_leaveYear_monthIndex_idx" ON "LeaveAccrual"("orgId", "leaveYear", "monthIndex");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveAccrual_userId_leaveTypeId_leaveYear_monthIndex_key" ON "LeaveAccrual"("userId", "leaveTypeId", "leaveYear", "monthIndex");

-- AddForeignKey
ALTER TABLE "LeaveTypePolicy" ADD CONSTRAINT "LeaveTypePolicy_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveTypePolicy" ADD CONSTRAINT "LeaveTypePolicy_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAccrual" ADD CONSTRAINT "LeaveAccrual_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAccrual" ADD CONSTRAINT "LeaveAccrual_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAccrual" ADD CONSTRAINT "LeaveAccrual_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
