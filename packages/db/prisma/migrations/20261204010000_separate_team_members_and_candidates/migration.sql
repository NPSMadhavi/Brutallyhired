CREATE TABLE "TeamMember" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "role" "StaffRole" NOT NULL DEFAULT 'RECRUITER',
    "title" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Candidate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "displayName" TEXT,
    "phone" TEXT,
    "city" TEXT,
    "experience" TEXT,
    "noticePeriod" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TeamMember_userId_tenantId_key" ON "TeamMember"("userId", "tenantId");
CREATE UNIQUE INDEX "TeamMember_email_tenantId_key" ON "TeamMember"("email", "tenantId");
CREATE INDEX "TeamMember_tenantId_idx" ON "TeamMember"("tenantId");

CREATE UNIQUE INDEX "Candidate_userId_tenantId_key" ON "Candidate"("userId", "tenantId");
CREATE UNIQUE INDEX "Candidate_email_tenantId_key" ON "Candidate"("email", "tenantId");
CREATE INDEX "Candidate_tenantId_idx" ON "Candidate"("tenantId");

ALTER TABLE "TeamMember"
ADD CONSTRAINT "TeamMember_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TeamMember"
ADD CONSTRAINT "TeamMember_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Candidate"
ADD CONSTRAINT "Candidate_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Candidate"
ADD CONSTRAINT "Candidate_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "TeamMember" ("id", "userId", "tenantId", "email", "displayName", "role", "title", "createdAt", "updatedAt")
SELECT
    'tm_' || sm."id",
    sm."userId",
    sm."tenantId",
    u."email",
    u."displayName",
    sm."role",
    sm."title",
    sm."createdAt",
    CURRENT_TIMESTAMP
FROM "StaffMembership" sm
JOIN "User" u ON u."id" = sm."userId"
ON CONFLICT ("userId", "tenantId") DO NOTHING;

INSERT INTO "Candidate" ("id", "userId", "tenantId", "email", "firstName", "lastName", "displayName", "phone", "city", "experience", "noticePeriod", "createdAt", "updatedAt")
SELECT DISTINCT ON (src."userId", src."tenantId")
    'cand_' || src."userId" || '_' || src."tenantId",
    src."userId",
    src."tenantId",
    u."email",
    cp."firstName",
    cp."lastName",
    COALESCE(u."displayName", NULLIF(TRIM(CONCAT(cp."firstName", ' ', cp."lastName")), '')),
    cp."phone",
    cp."city",
    cp."experience",
    cp."noticePeriod",
    COALESCE(cp."createdAt", u."createdAt"),
    CURRENT_TIMESTAMP
FROM (
    SELECT "userId", "tenantId" FROM "CandidateProfile"
    UNION
    SELECT "userId", "tenantId" FROM "Application"
) src
JOIN "User" u ON u."id" = src."userId"
LEFT JOIN "CandidateProfile" cp ON cp."userId" = src."userId" AND cp."tenantId" = src."tenantId"
ON CONFLICT ("userId", "tenantId") DO NOTHING;
