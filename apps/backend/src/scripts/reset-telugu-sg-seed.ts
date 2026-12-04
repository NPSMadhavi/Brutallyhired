import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@verity/db";

async function main() {
  const tenant = await prisma.tenant.findFirst({ where: { slug: "demo" } }) ?? await prisma.tenant.findFirst();
  if (!tenant) {
    throw new Error("No tenant found in database. Create a tenant first.");
  }

  console.log(`Resetting data for tenant "${tenant.slug}" (${tenant.id})...`);

  // Clear candidate & job data while preserving Tenant and Staff accounts
  await prisma.technicalProjectAssessment.deleteMany({ where: { tenantId: tenant.id } });
  await prisma.application.deleteMany({ where: { tenantId: tenant.id } });
  await prisma.job.deleteMany({ where: { tenantId: tenant.id } });
  await prisma.emailLog.deleteMany({ where: { tenantId: tenant.id } });

  // Create 2 Singapore Jobs
  const jobMl = await prisma.job.create({
    data: {
      tenantId: tenant.id,
      externalRef: "senior-machine-learning-engineer",
      title: "Senior Machine Learning Engineer",
      department: "Engineering – AI/ML",
      location: "Singapore",
      employmentType: "Full-time",
      workplaceType: "HYBRID",
      experienceText: "6-10 years",
      summary: "Design and productionize scalable ML, NLP, and LLM systems in Singapore.",
      status: "OPEN",
      version: 1,
    },
  });

  const jobSwe = await prisma.job.create({
    data: {
      tenantId: tenant.id,
      externalRef: "senior-software-developer",
      title: "Senior Software Developer",
      department: "Platform Engineering",
      location: "Singapore",
      employmentType: "Full-time",
      workplaceType: "ONSITE",
      experienceText: "4-7 years",
      summary: "Build high-throughput TypeScript, React, Node.js, and PostgreSQL platform services in Singapore.",
      status: "OPEN",
      version: 1,
    },
  });

  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000);
  const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3600 * 1000);

  const candidates = [
    {
      name: "Sai Kiran Reddy",
      email: "saikiran.reddy@gmail.com",
      phone: "+65 9123 4501",
      city: "Singapore",
      job: jobMl,
      stage: "IN_REVIEW" as const,
      score: 88,
      submittedAt: hoursAgo(3),
      ref: "SG-4901",
      skills: ["Python", "PyTorch", "Machine Learning", "NLP", "AWS", "MLOps"],
      missing: ["Kubernetes"],
      summary: "Strong AI/ML background with 7 years building NLP & computer vision pipelines in Python and PyTorch.",
      extraJson: {
        screeningTestSent: true,
        screeningTestSubmitted: false,
        screeningSentAt: hoursAgo(2).toISOString(),
        screeningExpiresAt: new Date(now.getTime() + 3 * 24 * 3600 * 1000).toISOString(),
      },
    },
    {
      name: "Lakshmi Narayana Rao",
      email: "lakshmi.narayana@gmail.com",
      phone: "+65 9123 4502",
      city: "Singapore",
      job: jobSwe,
      stage: "SHORTLISTED" as const,
      score: 86,
      submittedAt: daysAgo(1),
      ref: "SG-4902",
      skills: ["React", "TypeScript", "Node.js", "PostgreSQL", "Docker", "REST APIs"],
      missing: ["GraphQL"],
      summary: "Full-stack engineer with 5+ years in React, TypeScript, Node.js, and PostgreSQL.",
      extraJson: {
        screeningTestSent: true,
        screeningTestSubmitted: true,
        screeningSubmittedAt: hoursAgo(18).toISOString(),
        round1Status: "PENDING",
      },
    },
    {
      name: "Divya Srikanth Chowdary",
      email: "divya.srikanth@gmail.com",
      phone: "+65 9123 4503",
      city: "Singapore",
      job: jobMl,
      stage: "INTERVIEW" as const,
      score: 92,
      submittedAt: daysAgo(2),
      ref: "SG-4903",
      skills: ["Python", "Deep Learning", "LLM", "TensorFlow", "GCP", "Vector DB"],
      missing: [],
      summary: "Passed Round 1 Technical Assessment (92/100) and Round 2 Practical Task. Scheduled for Round 3 Panel Interview.",
      extraJson: {
        screeningTestSent: true,
        screeningTestSubmitted: true,
        round1Passed: true,
        round1Score: 92,
        round1Submitted: true,
        round1SubmittedAt: daysAgo(1).toISOString(),
        round2Submitted: true,
        round2Score: 90,
        round2SubmittedAt: hoursAgo(12).toISOString(),
        round3Status: "SCHEDULED",
      },
    },
    {
      name: "Venkatesh Babu Naidu",
      email: "venkatesh.naidu@gmail.com",
      phone: "+65 9123 4504",
      city: "Singapore",
      job: jobMl,
      stage: "OFFER" as const,
      score: 91,
      submittedAt: daysAgo(4),
      ref: "SG-4904",
      skills: ["Python", "Machine Learning", "AWS", "Spark", "MLOps", "System Design"],
      missing: [],
      summary: "Cleared all 3 rounds with strong scores. Formal SGD offer (S$144,000/yr) prepared for signature.",
      extraJson: {
        screeningTestSent: true,
        screeningTestSubmitted: true,
        round1Passed: true,
        round1Score: 90,
        round1Submitted: true,
        round2Submitted: true,
        round2Score: 89,
        round3Status: "COMPLETED",
        round3Score: 91,
        round3CompletedAt: hoursAgo(6).toISOString(),
        finalCtc: "144,000",
        ctcInWords: "One Hundred Forty-Four Thousand Singapore Dollars Only",
        joiningDate: "1st of next month",
        workLocation: "Singapore (Hybrid)",
      },
    },
    {
      name: "Anusha Devi Varma",
      email: "anusha.varma@gmail.com",
      phone: "+65 9123 4505",
      city: "Singapore",
      job: jobSwe,
      stage: "ONBOARDING" as const,
      score: 94,
      submittedAt: daysAgo(6),
      ref: "SG-4905",
      skills: ["React", "TypeScript", "Node.js", "AWS", "Microservices", "PostgreSQL"],
      missing: [],
      summary: "Accepted formal offer (S$108,000/yr) and actively completing Singapore onboarding verification.",
      extraJson: {
        screeningTestSent: true,
        screeningTestSubmitted: true,
        round1Passed: true,
        round1Score: 94,
        round1Submitted: true,
        round2Submitted: true,
        round2Score: 92,
        round3Status: "COMPLETED",
        round3Score: 93,
        round3CompletedAt: daysAgo(2).toISOString(),
        finalCtc: "108,000",
        ctcInWords: "One Hundred Eight Thousand Singapore Dollars Only",
        joiningDate: "15th of next month",
        workLocation: "Singapore (On-site)",
        offerAccepted: true,
      },
    },
  ];

  const adminApps: any[] = [];

  for (const c of candidates) {
    let user = await prisma.user.findUnique({ where: { email: c.email } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: c.email,
          displayName: c.name,
        },
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { displayName: c.name },
      });
    }

    await prisma.candidate.upsert({
      where: { userId_tenantId: { userId: user.id, tenantId: tenant.id } },
      update: {
        email: user.email,
        displayName: c.name,
        firstName: c.name.split(" ")[0] || "Candidate",
        lastName: c.name.split(" ").slice(1).join(" "),
        phone: c.phone,
        city: c.city,
      },
      create: {
        userId: user.id,
        tenantId: tenant.id,
        email: user.email,
        displayName: c.name,
        firstName: c.name.split(" ")[0] || "Candidate",
        lastName: c.name.split(" ").slice(1).join(" "),
        phone: c.phone,
        city: c.city,
      },
    });

    const app = await prisma.application.create({
      data: {
        reference: c.ref,
        tenantId: tenant.id,
        jobId: c.job.id,
        userId: user.id,
        stage: c.stage,
        jobVersion: 1,
        resumeReadStatus: "READ",
        consentAccuracy: true,
        consentPrivacy: true,
        submittedAt: c.submittedAt,
        screeningResult: {
          suitable: true,
          score: c.score,
          matchedSkills: c.skills,
          missingSkills: c.missing,
          summary: c.summary,
        },
      },
    });

    await prisma.applicationScore.create({
      data: {
        applicationId: app.id,
        jobVersion: 1,
        total: c.score,
        confidence: 0.92,
        rubricVersion: "v1",
        belowThreshold: false,
        missingInformation: c.missing,
        breakdown: { summary: c.summary },
      },
    });

    await prisma.applicationEvent.create({
      data: {
        applicationId: app.id,
        type: "APPLICATION_SUBMITTED",
        visibility: "PUBLIC",
        data: { reference: c.ref, jobTitle: c.job.title },
        createdAt: c.submittedAt,
      },
    });

    adminApps.push({
      id: app.id,
      reference: c.ref,
      candidateName: c.name,
      email: c.email,
      phone: c.phone,
      city: c.city,
      jobId: c.job.id,
      jobTitle: c.job.title,
      department: c.job.department,
      stage: c.stage,
      score: c.score,
      resumeAiSuitable: true,
      resumeAiSummary: c.summary,
      resumeMatchedSkills: c.skills,
      resumeMissingSkills: c.missing,
      submittedAt: c.submittedAt.toISOString(),
      notes: c.summary,
      hardScore: Math.round(c.score * 0.6),
      preferredScore: Math.round(c.score * 0.4),
      ...c.extraJson,
    });
  }

  // Upcoming interview for Divya Srikanth Chowdary starting in 3 minutes (tests 5-min early join!)
  const interviewStart = new Date(now.getTime() + 3 * 60 * 1000);
  const interviewEnd = new Date(interviewStart.getTime() + 45 * 60 * 1000);
  const divyaApp = adminApps[2];

  const sharedInterviews = [
    {
      id: "int-telugu-1",
      applicationId: divyaApp.id,
      candidateName: divyaApp.candidateName,
      candidateEmail: divyaApp.email,
      jobTitle: divyaApp.jobTitle,
      roundNumber: 3,
      roundName: "Round 3: Manager & Architecture Panel",
      scheduledDate: interviewStart.toISOString().slice(0, 10),
      startTime: interviewStart.toTimeString().slice(0, 5),
      endTime: interviewEnd.toTimeString().slice(0, 5),
      scheduledStartIso: interviewStart.toISOString(),
      scheduledEndIso: interviewEnd.toISOString(),
      interviewerName: "Praveen",
      interviewerEmail: "admin@brutallyhired.com",
      roomName: `bh-int-${divyaApp.id}-r3`,
      status: "SCHEDULED",
      mode: "LIVEKIT",
      notes: "",
    },
  ];

  const venkateshApp = adminApps[3];
  const anushaApp = adminApps[4];

  const sharedOffers = [
    {
      id: `offer-${venkateshApp.id}`,
      applicationId: venkateshApp.id,
      candidateName: venkateshApp.candidateName,
      candidateEmail: venkateshApp.email,
      jobTitle: venkateshApp.jobTitle,
      annualCtc: "S$144,000",
      ctcInWords: "One Hundred Forty-Four Thousand Singapore Dollars Only",
      joiningDate: "1st of next month",
      workLocation: "Singapore (Hybrid)",
      status: "SENT",
      issuedAt: hoursAgo(4).toISOString(),
    },
    {
      id: `offer-${anushaApp.id}`,
      applicationId: anushaApp.id,
      candidateName: anushaApp.candidateName,
      candidateEmail: anushaApp.email,
      jobTitle: anushaApp.jobTitle,
      annualCtc: "S$108,000",
      ctcInWords: "One Hundred Eight Thousand Singapore Dollars Only",
      joiningDate: "15th of next month",
      workLocation: "Singapore (On-site)",
      status: "ACCEPTED",
      issuedAt: daysAgo(2).toISOString(),
      signedAt: daysAgo(1).toISOString(),
    },
  ];

  const sharedJobs = [
    {
      id: jobMl.id,
      externalRef: jobMl.externalRef,
      title: jobMl.title,
      department: jobMl.department,
      location: jobMl.location,
      experience: jobMl.experienceText,
      keywords: "Python, PyTorch, Machine Learning, Deep Learning, NLP, LLM, AWS, MLOps",
      compensationRange: "S$120,000 – S$160,000",
      publishedChannels: ["Brutallyhired Portal", "LinkedIn", "MyCareersFuture SG"],
      workplaceType: "HYBRID",
      status: "OPEN",
      description: `<h2>About the Position</h2><p>Join our AI/ML engineering team in <strong>Singapore</strong> to build production ML and LLM systems.</p>`,
      applicantCount: 3,
      jdVersion: 1,
    },
    {
      id: jobSwe.id,
      externalRef: jobSwe.externalRef,
      title: jobSwe.title,
      department: jobSwe.department,
      location: jobSwe.location,
      experience: jobSwe.experienceText,
      keywords: "React, TypeScript, Node.js, PostgreSQL, Docker, AWS",
      compensationRange: "S$84,000 – S$114,000",
      publishedChannels: ["Brutallyhired Portal", "LinkedIn", "MyCareersFuture SG"],
      workplaceType: "ONSITE",
      status: "OPEN",
      description: `<h2>About the Position</h2><p>Join our Platform Engineering team in <strong>Singapore</strong> to build scalable web applications and APIs.</p>`,
      applicantCount: 2,
      jdVersion: 1,
    },
  ];

  const storageDir = path.resolve(process.cwd(), "apps/backend/storage");
  await fs.mkdir(storageDir, { recursive: true });
  const stateFile = path.join(storageDir, `admin_state_${tenant.slug}.json`);
  let existingState: Record<string, unknown> = {};
  try {
    existingState = JSON.parse(await fs.readFile(stateFile, "utf8")) || {};
  } catch {}

  const nextState = {
    ...existingState,
    bh_admin_jobs: sharedJobs,
    bh_admin_applications: adminApps,
    bh_admin_interviews: sharedInterviews,
    bh_offers_list: sharedOffers,
  };

  await fs.writeFile(stateFile, JSON.stringify(nextState, null, 2), "utf8");
  if (tenant.slug !== "demo") {
    const demoStateFile = path.join(storageDir, "admin_state_demo.json");
    await fs.writeFile(demoStateFile, JSON.stringify(nextState, null, 2), "utf8");
  }
  console.log(`Seeded 2 Singapore jobs & 5 Telugu Indian candidates into PostgreSQL and ${stateFile}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
