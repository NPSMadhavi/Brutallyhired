ALTER TABLE "AssessmentInvite"
ADD COLUMN "candidateOpenedAt" TIMESTAMP(3);

ALTER TABLE "InterviewRound"
ADD COLUMN "emailSentAt" TIMESTAMP(3),
ADD COLUMN "candidateOpenedAt" TIMESTAMP(3);

ALTER TABLE "TechnicalProjectAssessment"
ADD COLUMN "candidateOpenedAt" TIMESTAMP(3);
