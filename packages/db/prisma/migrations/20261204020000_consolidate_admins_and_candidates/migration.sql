-- 1. Create unified Admin table consolidating StaffMembership + TeamMember
CREATE TABLE "Admin" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "role" "StaffRole" NOT NULL DEFAULT 'RECRUITER',
    "title" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Admin_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Admin_userId_tenantId_key" ON "Admin"("userId", "tenantId");
CREATE UNIQUE INDEX "Admin_email_tenantId_key" ON "Admin"("email", "tenantId");
CREATE INDEX "Admin_tenantId_idx" ON "Admin"("tenantId");

ALTER TABLE "Admin"
ADD CONSTRAINT "Admin_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Admin"
ADD CONSTRAINT "Admin_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Migrate all existing StaffMembership + TeamMember + User data into Admin, preserving StaffMembership.id
INSERT INTO "Admin" ("id", "userId", "tenantId", "email", "displayName", "role", "title", "isActive", "createdAt", "updatedAt")
SELECT
    sm."id",
    sm."userId",
    sm."tenantId",
    u."email",
    COALESCE(tm."displayName", u."displayName"),
    sm."role",
    COALESCE(sm."title", tm."title"),
    true,
    sm."createdAt",
    CURRENT_TIMESTAMP
FROM "StaffMembership" sm
JOIN "User" u ON u."id" = sm."userId"
LEFT JOIN "TeamMember" tm ON tm."userId" = sm."userId" AND tm."tenantId" = sm."tenantId"
ON CONFLICT ("userId", "tenantId") DO NOTHING;

-- Also migrate any TeamMember rows that did not have a StaffMembership row
INSERT INTO "Admin" ("id", "userId", "tenantId", "email", "displayName", "role", "title", "isActive", "createdAt", "updatedAt")
SELECT
    tm."id",
    tm."userId",
    tm."tenantId",
    tm."email",
    COALESCE(tm."displayName", u."displayName"),
    tm."role",
    tm."title",
    true,
    tm."createdAt",
    tm."updatedAt"
FROM "TeamMember" tm
JOIN "User" u ON u."id" = tm."userId"
ON CONFLICT ("userId", "tenantId") DO NOTHING;

-- 2. Consolidate CandidateProfile into Candidate
UPDATE "Candidate" c
SET
    "firstName" = COALESCE(NULLIF(c."firstName", ''), cp."firstName", ''),
    "lastName" = COALESCE(NULLIF(c."lastName", ''), cp."lastName", ''),
    "phone" = COALESCE(c."phone", cp."phone"),
    "city" = COALESCE(c."city", cp."city"),
    "experience" = COALESCE(c."experience", cp."experience"::text),
    "noticePeriod" = COALESCE(c."noticePeriod", cp."noticePeriod"::text)
FROM "CandidateProfile" cp
WHERE cp."userId" = c."userId" AND cp."tenantId" = c."tenantId";

INSERT INTO "Candidate" ("id", "userId", "tenantId", "email", "firstName", "lastName", "displayName", "phone", "city", "experience", "noticePeriod", "createdAt", "updatedAt")
SELECT
    cp."id",
    cp."userId",
    cp."tenantId",
    u."email",
    cp."firstName",
    cp."lastName",
    COALESCE(u."displayName", NULLIF(TRIM(CONCAT(cp."firstName", ' ', cp."lastName")), '')),
    cp."phone",
    cp."city",
    cp."experience"::text,
    cp."noticePeriod"::text,
    cp."createdAt",
    cp."updatedAt"
FROM "CandidateProfile" cp
JOIN "User" u ON u."id" = cp."userId"
ON CONFLICT ("userId", "tenantId") DO NOTHING;

UPDATE "Candidate" SET "firstName" = '' WHERE "firstName" IS NULL;
UPDATE "Candidate" SET "lastName" = '' WHERE "lastName" IS NULL;

ALTER TABLE "Candidate"
    ALTER COLUMN "firstName" SET NOT NULL,
    ALTER COLUMN "firstName" SET DEFAULT '',
    ALTER COLUMN "lastName" SET NOT NULL,
    ALTER COLUMN "lastName" SET DEFAULT '',
    ALTER COLUMN "experience" TYPE "ExperienceBand" USING (
        CASE
            WHEN "experience" IN ('LT_2', 'Y2_5', 'Y6_10', 'GT_10')
            THEN "experience"::"ExperienceBand"
            ELSE NULL
        END
    ),
    ALTER COLUMN "noticePeriod" TYPE "NoticePeriod" USING (
        CASE
            WHEN "noticePeriod" IN ('IMMEDIATE', 'D15', 'D30', 'D60', 'D90', 'OVER_90')
            THEN "noticePeriod"::"NoticePeriod"
            ELSE NULL
        END
    );

-- 3. Link Application -> Candidate
ALTER TABLE "Application" ADD COLUMN "candidateId" TEXT;
CREATE INDEX "Application_candidateId_idx" ON "Application"("candidateId");
ALTER TABLE "Application"
ADD CONSTRAINT "Application_candidateId_fkey"
FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "Application" a
SET "candidateId" = c."id"
FROM "Candidate" c
WHERE c."userId" = a."userId" AND c."tenantId" = a."tenantId";

-- 4. Drop consolidated redundant tables after data migration
DROP TABLE "TeamMember";
DROP TABLE "StaffMembership";
DROP TABLE "CandidateProfile";
