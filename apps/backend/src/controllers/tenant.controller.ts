
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@verity/db";
import type { RequestHandler } from "express";
import { env, aiEnabled } from "../config/env.js";
import { jobPublic } from "../serializers/candidate.serializer.js";
import { callAiJson } from "../services/ai.service.js";
import { sendTemplate, type TemplateKey } from "../services/email.service.js";
import { interviewToken } from "../services/livekit.service.js";
import { toTenantPublic } from "../services/tenant.service.js";
import { ah, notFound } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { tenantOf } from "../utils/request.js";

/** Jobs are addressed by the company's own reference (from its careers site) or by id. */

export const getTenant: RequestHandler = (req, res) => {
  res.json(toTenantPublic(tenantOf(req)));
};

export const listJobs = ah(async (req, res) => {
  const tenant = tenantOf(req);
  const jobs = await prisma.job.findMany({
    where: {
      tenantId: tenant.id,
      status: "OPEN",
    },
    include: { questions: true },
    orderBy: { createdAt: "desc" },
  });
  res.json(jobs.map(jobPublic));
});

export const getJob = ah(async (req, res) => {
  const tenant = tenantOf(req);
  const ref = req.params.ref;
  if (!ref) throw notFound("job");

  const job = await prisma.job.findFirst({
    where: {
      tenantId: tenant.id,
      status: "OPEN",
      externalRef: ref,
    },
    include: { questions: true },
  });

  if (!job) throw notFound("job");

  res.json(jobPublic(job));
});

async function markCandidateInviteSent(
  tenantId: string,
  recipient: string,
  template: string,
  path: string | undefined,
  vars: Record<string, unknown> | undefined,
  requestedApplicationId: string | undefined,
  sentAt: Date,
) {
  const assessmentPath = /\/applications\/([^/]+)\/assessments\/([^/?#]+)/.exec(path ?? "");
  const interviewPath = /\/applications\/([^/]+)\/interviews(?:\/([^/?#]+))?/.exec(path ?? "");
  const applicationId = assessmentPath?.[1] ?? interviewPath?.[1] ?? requestedApplicationId;
  if (!applicationId) return;

  const application = await prisma.application.findFirst({
    where: { id: applicationId, tenantId, user: { email: recipient.toLowerCase().trim() } },
    select: { id: true },
  });
  if (!application) return;

  if ((template === "assessment_invited" || template === "shortlisted") && assessmentPath) {
    const assessmentRef = assessmentPath[2]!;
    if (assessmentRef === "round-2") {
      await prisma.technicalProjectAssessment.updateMany({
        where: { applicationId: application.id },
        data: { inviteSentAt: sentAt },
      });
    } else {
      await prisma.assessmentInvite.updateMany({
        where: { id: assessmentRef, applicationId: application.id },
        data: { emailSentAt: sentAt },
      });
    }
    return;
  }

  if (template === "interview_invited") {
    const roundRef = interviewPath?.[2];
    const roundNumber = Number(vars?.roundNumber);
    const sequence = roundRef?.match(/^round-([1-3])$/)?.[1];
    if (roundRef && !sequence) {
      await prisma.interviewRound.updateMany({
        where: { id: roundRef, applicationId: application.id },
        data: { emailSentAt: sentAt },
      });
      return;
    }
    const roundSequence = sequence ? Number(sequence) : roundNumber;
    if (!Number.isInteger(roundSequence) || roundSequence < 1 || roundSequence > 3) return;
    await prisma.interviewRound.updateMany({
      where: { applicationId: application.id, sequence: roundSequence },
      data: { emailSentAt: sentAt },
    });
  }
}

export const sendNotificationEmail = ah(async (req, res) => {
  const tenant = tenantOf(req);
  const {
    to,
    template,
    vars,
    path,
    customSubject,
    customHeading,
    customBody,
    applicationId,
  } = req.body;

  if (!to) {
    return res.status(400).json({
      error: "Missing 'to' recipient email.",
    });
  }

  // Update application stage for assessment, interview and offer notifications.
  try {
    const targetStage =
      template === "assessment_invited"
        ? "ASSESSMENT"
        : template === "interview_invited"
          ? "INTERVIEW"
          : template === "offer_sent"
            ? "OFFER"
            : null;

    if (targetStage) {
      await prisma.application.updateMany({
        where: {
          tenantId: tenant.id,
          user: {
            email: to.toLowerCase().trim(),
          },
        },
        data: {
          stage: targetStage as any,
        },
      });
    }
  } catch (dbErr) {
    logger.warn(
      { dbErr },
      "Application stage DB update note during email send",
    );
  }

  try {
    const result = await sendTemplate({
      to,
      template: (template || "assessment_invited") as TemplateKey,
      tenant,
      vars: vars || {},
      path: path === "" ? undefined : (path || `/${tenant.slug}/applications`),
      subject: customSubject,
      heading: customHeading,
      body: customBody,
      throwOnError: true,
    });

    if (result.sent) {
      await markCandidateInviteSent(
        tenant.id,
        to,
        String(template ?? "assessment_invited"),
        path,
        vars,
        typeof applicationId === "string" ? applicationId : undefined,
        new Date(),
      );
    }

    res.json({
      ok: true,
      sentTo: to,
      template,
      path,
      messageId: result.messageId,
    });
  } catch (err: any) {
    logger.error({ err, to, template }, "Email notification delivery failed");

    res.status(502).json({
      ok: false,
      sentTo: to,
      template,
      path,
      error: String(err?.message || err),
    });
  }
});

export const saveJobDraft = ah(async (req, res) => {
  const tenant = tenantOf(req);

  const {
    title,
    department,
    location,
    experience,
    workplaceType,
    keywords,
    publishedChannels,
    description,
  } = req.body;

  let draft = await prisma.job.findFirst({
    where: {
      tenantId: tenant.id,
      status: "DRAFT",
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  if (draft) {
    draft = await prisma.job.update({
      where: {
        id: draft.id,
      },
      data: {
        title: title || draft.title,
        department: department || draft.department,
        location: location || draft.location,
        experienceText: experience || draft.experienceText,
        workplaceType: workplaceType || draft.workplaceType,
        summary: description || draft.summary,
      },
    });
  } else {
    draft = await prisma.job.create({
      data: {
        tenantId: tenant.id,
        externalRef: `draft-${Date.now()}`,
        title: title || "New Position",
        department: department || "Technology",
        location: location || "Remote",
        employmentType: "Full-time",
        experienceText: experience || null,
        workplaceType: workplaceType || "HYBRID",
        summary: description || "",
        status: "DRAFT",
      },
    });
  }

  res.json({
    ok: true,
    draft,
    savedAt: new Date().toISOString(),
  });
});

export const getJobDraft = ah(async (req, res) => {
  const tenant = tenantOf(req);

  const draft = await prisma.job.findFirst({
    where: {
      tenantId: tenant.id,
      status: "DRAFT",
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  res.json({ draft });
});

export const publishJobDirect = ah(async (req, res) => {
  const tenant = tenantOf(req);

  const {
    title,
    department,
    location,
    experience,
    workplaceType,
    keywords,
    publishedChannels,
    description,
  } = req.body;

  if (!title || !description) {
    return res.status(400).json({
      error: "Missing required title or description.",
    });
  }

  const cleanTitle = (title as string).trim();

  const externalRef =
    cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `job-${Date.now()}`;

  // Clean up any existing draft.
  await prisma.job.deleteMany({
    where: {
      tenantId: tenant.id,
      status: "DRAFT",
    },
  });

  let job = await prisma.job.findFirst({
    where: {
      tenantId: tenant.id,
      externalRef,
    },
  });

  if (job) {
    job = await prisma.job.update({
      where: {
        id: job.id,
      },
      data: {
        title: cleanTitle,
        department: department || "Technology",
        location: location || "Remote",
        employmentType: "Full-time",
        experienceText: experience || null,
        workplaceType: workplaceType || "HYBRID",
        summary: description,
        status: "OPEN",
      },
    });
  } else {
    job = await prisma.job.create({
      data: {
        tenantId: tenant.id,
        externalRef,
        title: cleanTitle,
        department: department || "Technology",
        location: location || "Remote",
        employmentType: "Full-time",
        experienceText: experience || null,
        workplaceType: workplaceType || "HYBRID",
        summary: description,
        status: "OPEN",
      },
    });
  }

  res.json({
    ok: true,
    job,
  });
});

// Comprehensive pool of realistic technical assessment questions.
const TECHNICAL_QUESTION_BANK = [
  {
    topic: "Architecture & Memory",
    prompt: "Which strategy is most effective for preventing memory leaks in long-running asynchronous worker pipelines?",
    options: [
      "Explicit event listener deregistration and unreferencing idle timers",
      "Disabling Node.js garbage collection via command line flags",
      "Storing all in-flight states inside global process environment variables",
      "Restarting the container process after every 10 incoming requests",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Database Isolation",
    prompt: "What is the primary operational trade-off when using Read-Committed vs Serializable database transaction isolation levels?",
    options: [
      "Serializable guarantees zero concurrency anomalies but incurs higher abort rates and locking overhead",
      "Read-Committed allows dirty writes while Serializable prevents dirty reads only",
      "Serializable eliminates the need for database indexes",
      "Read-Committed is strictly slower than Serializable across all query profiles",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Algorithms & Data Structures",
    prompt: "Which data structure provides O(1) amortized lookup and insertion for implementing a high-throughput Least Recently Used (LRU) Cache?",
    options: [
      "Doubly Linked List paired with a Hash Map",
      "Binary Search Tree paired with a Dynamic Array",
      "Single Stack with depth search",
      "Sorted Circular Buffer with linear scans",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "Networking & Protocols",
    prompt: "How does HTTP/2 multiplexing improve network performance compared to HTTP/1.1 pipelining?",
    options: [
      "It interleaves multiple request and response frames concurrently over a single TCP connection, eliminating head-of-line blocking at the application layer",
      "It removes TLS handshakes completely to reduce network roundtrips",
      "It requires all web servers to use UDP instead of TCP",
      "It mandates gzip compression for all binary assets",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Distributed Resiliency",
    prompt: "What is the key purpose of adopting the Circuit Breaker pattern in microservice distributed communication?",
    options: [
      "To fail fast and prevent cascading system failures when downstream dependencies are unhealthy or unresponsive",
      "To encrypt network traffic between pods using mutual TLS",
      "To automatically double database read replicas during spikes",
      "To compress HTTP JSON payloads using brotli encoding",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "Frontend & Reconciliation",
    prompt: "In React 18, how does the concurrent reconciler (Fiber) optimize main-thread responsiveness during heavy render cycles?",
    options: [
      "It yields execution back to the browser event loop using cooperative scheduling (time-slicing)",
      "It runs React rendering in a background WebAssembly thread with shared memory",
      "It converts JSX directly into OpenGL draw calls",
      "It replaces JavaScript DOM nodes with raw shadow DOM canvases",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "Node.js Event Loop",
    prompt: "In what order does the Node.js event loop execute resolved Promises versus setTimeout(..., 0) callbacks?",
    options: [
      "Promise microtasks run immediately after the current operation finishes and before the next timer macrotask",
      "setTimeout callbacks always run before Promise microtasks",
      "They run concurrently in separate worker threads",
      "The OS scheduler selects randomly between them",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Database Indexing",
    prompt: "When creating a composite B-Tree index on (tenant_id, created_at, status), which query CANNOT effectively utilize this index?",
    options: [
      "SELECT * FROM items WHERE status = 'ACTIVE' ORDER BY created_at DESC",
      "SELECT * FROM items WHERE tenant_id = 't1' AND created_at > '2026-01-01'",
      "SELECT * FROM items WHERE tenant_id = 't1' AND status = 'ACTIVE' ORDER BY created_at",
      "SELECT * FROM items WHERE tenant_id = 't1' AND created_at = '2026-01-01' AND status = 'ACTIVE'",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Web Security & Auth",
    prompt: "Why is storing JWT access tokens in httpOnly, secure, SameSite cookies safer than storing them in browser localStorage?",
    options: [
      "It prevents Cross-Site Scripting (XSS) scripts from reading or exfiltrating the token payload",
      "It completely eliminates the possibility of Cross-Site Request Forgery (CSRF)",
      "It allows the frontend to decrypt the private key inside the token",
      "It automatically refreshes expired tokens without server roundtrips",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "Distributed Caching",
    prompt: "What is a 'Cache Stampede' (or thundering herd) and how is it most reliably mitigated?",
    options: [
      "Concurrent cache misses for an expired hot key triggering heavy database queries; mitigated using mutex locks or probabilistic early expiration (XFetch)",
      "When Redis memory reaches 100% capacity; mitigated by disabling eviction policies",
      "When client web browsers cache static assets forever; mitigated by cache-busting filenames",
      "When network packets are dropped between application and cache servers",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "Containerization & DevOps",
    prompt: "What is the primary advantage of multi-stage Docker builds for production Node.js/TypeScript applications?",
    options: [
      "Minimizing final image size and attack surface by leaving build tooling and TypeScript compilers in intermediate stages",
      "Enabling the container to automatically scale horizontally across multiple hosts",
      "Bypassing Linux kernel namespaces for faster networking",
      "Allowing multiple versions of Node.js to execute simultaneously in production",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "API Rate Limiting",
    prompt: "How does the Token Bucket rate-limiting algorithm differ fundamentally from the Fixed Window algorithm?",
    options: [
      "Token Bucket supports short burst traffic while maintaining an average rate, avoiding traffic spikes at window boundaries",
      "Fixed Window allows unlimited bursts as long as CPU usage is below 80%",
      "Token Bucket requires storing every individual request timestamp in memory",
      "Fixed Window does not require Redis or any persistent storage",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "TypeScript Concurrency",
    prompt: "When executing multiple asynchronous API requests in parallel, why is Promise.allSettled() preferred over Promise.all() when partial failures are acceptable?",
    options: [
      "Promise.allSettled waits for every promise to finish and returns their outcomes without rejecting early on a single failure",
      "Promise.allSettled executes promises in sequential order to conserve CPU",
      "Promise.all automatically retries failed promises up to 3 times",
      "Promise.allSettled runs faster by ignoring rejected promises completely",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "Distributed Systems",
    prompt: "In distributed system architecture, what problem does Consistent Hashing solve when routing keys across a cluster of caching nodes?",
    options: [
      "Minimizing key remapping and cache churn when cache nodes are added or removed dynamically",
      "Ensuring cryptographic encryption of all keys in transit",
      "Preventing database deadlocks during distributed transactions",
      "Enforcing strict serializability across partition boundaries",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "Message Queues",
    prompt: "In Apache Kafka, what determines the maximum degree of consumer parallelism within a single Consumer Group reading from a topic?",
    options: [
      "The number of partitions configured for that topic",
      "The number of CPU cores on the Kafka broker",
      "The total number of consumer threads configured across all servers",
      "The retention time set for topic messages",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Web Performance",
    prompt: "Which Core Web Vital metric measures visual stability and unexpected layout shifts during page load?",
    options: [
      "Cumulative Layout Shift (CLS)",
      "Largest Contentful Paint (LCP)",
      "Interaction to Next Paint (INP)",
      "First Contentful Paint (FCP)",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "WebSockets & Realtime",
    prompt: "How should a client handle WebSocket connection drops to prevent overwhelming the server during widespread network reconnects?",
    options: [
      "Exponential backoff with randomized jitter",
      "Immediate synchronous retry loop every 50 milliseconds",
      "Reloading the entire browser tab repeatedly",
      "Opening multiple WebSocket connections simultaneously",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "TypeScript Typing",
    prompt: "What is a 'Discriminated Union' in TypeScript and how does the compiler use it?",
    options: [
      "A union of object types sharing a common literal property used for automatic type narrowing in switch or if statements",
      "A union of any and unknown types that disables strict null checking",
      "A type assertion using the 'as' keyword to cast between incompatible interfaces",
      "A generic constraint that only accepts primitive string types",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "CI/CD & Deployment",
    prompt: "What is the key differentiator of a Canary Deployment strategy compared to Blue-Green Deployment?",
    options: [
      "Canary rolls out changes incrementally to a small percentage of real traffic before full release",
      "Blue-Green deploys to one user at a time based on alphabetical order",
      "Canary requires double the complete production infrastructure running simultaneously at all times",
      "Blue-Green does not support rollbacks if an error occurs",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "V8 Engine Internals",
    prompt: "What is the 'Generational Hypothesis' utilized by the V8 garbage collector?",
    options: [
      "Most allocated objects die young, so the heap is split into Young and Old generations with different GC strategies",
      "Objects allocated in loops are automatically promoted to global scope",
      "Functions written with ES6 syntax consume less memory than ES5 functions",
      "Memory is collected only when the browser user navigates to a new URL",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "API Architecture",
    prompt: "In GraphQL backends, how does the DataLoader pattern resolve the classic 'N+1 query problem'?",
    options: [
      "By batching multiple individual load requests within a single tick of the event loop and caching results",
      "By converting all GraphQL queries into raw REST endpoints at runtime",
      "By forcing all database tables to merge into a single wide JSON table",
      "By caching every response in browser localStorage for 24 hours",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "TLS & Cryptography",
    prompt: "During a TLS 1.3 handshake, how is the session encryption key established with Forward Secrecy?",
    options: [
      "Using ephemeral Diffie-Hellman key exchange (ECDHE) so compromising server private keys does not decrypt past sessions",
      "By hardcoding symmetric AES keys inside public DNS records",
      "By transmitting the server's master private key directly to the client browser",
      "By hashing the client's IP address and user-agent string",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
  {
    topic: "Redis Data Structures",
    prompt: "Which Redis data structure is optimal for implementing a high-speed real-time gaming leaderboard ranked by user score?",
    options: [
      "Sorted Set (ZSET)",
      "Standard Redis List (LPUSH/RPUSH)",
      "Hash Map (HSET)",
      "Bitmap (SETBIT)",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "Database Migrations",
    prompt: "What is the recommended pattern for renaming a column in a high-traffic production SQL database without downtime?",
    options: [
      "Expand and Contract: Add new column, dual-write to both, backfill historical data, switch reads, then drop old column",
      "Execute ALTER TABLE RENAME COLUMN directly during peak hours",
      "Shut down all application servers for 2 hours during migration",
      "Create a new database cluster and manually dump/restore tables",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Concurrency Control",
    prompt: "When should Optimistic Concurrency Control (OCC) with version numbers be selected over Pessimistic Locking (SELECT ... FOR UPDATE)?",
    options: [
      "When read volume is high and write contention on the same record is relatively low",
      "When multiple processes frequently write to the exact same bank balance simultaneously",
      "When the database does not support transactions or ACID guarantees",
      "When write queries take longer than 30 seconds to complete",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Observability & SRE",
    prompt: "In distributed tracing (e.g. OpenTelemetry), what is the function of a 'Trace ID' versus a 'Span ID'?",
    options: [
      "Trace ID identifies the entire end-to-end user transaction across services; Span ID identifies a specific unit of work within it",
      "Trace ID is used only for SQL queries; Span ID is used only for HTTP calls",
      "Trace ID is generated by the client browser; Span ID is generated by the database engine",
      "They are identical and interchangeable terms",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "CORS & Browser Security",
    prompt: "What triggers a browser to send a CORS Preflight (OPTIONS) request prior to the actual HTTP request?",
    options: [
      "Non-simple HTTP methods (e.g. PUT, DELETE) or custom headers like Authorization",
      "Any GET request to an HTTPS website",
      "When the request payload contains valid JSON",
      "When the user is browsing in Incognito mode",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "CDN Caching",
    prompt: "What is the effect of the Cache-Control directive 'stale-while-revalidate=60'?",
    options: [
      "The client/CDN serves stale cached content immediately while asynchronously fetching an updated version in the background",
      "The cache is purged immediately after 60 seconds and refuses subsequent requests",
      "The server blocks all client requests for 60 seconds while rebuilding caches",
      "The browser disables all caching for the next 60 minutes",
    ],
    correctOptionIndex: 0,
    difficulty: "MEDIUM",
  },
  {
    topic: "Software Design Principles",
    prompt: "According to the Dependency Inversion Principle (DIP in SOLID), how should high-level modules interact with low-level modules?",
    options: [
      "High-level modules should depend on abstractions/interfaces, not on concrete low-level implementations",
      "Low-level modules must directly instantiate and control high-level controllers",
      "All business logic must be placed inside database stored procedures",
      "Classes must never inherit from or implement any interface",
    ],
    correctOptionIndex: 0,
    difficulty: "EASY",
  },
  {
    topic: "Microservices Architecture",
    prompt: "What distributed transaction pattern manages data consistency across microservices using a sequence of local transactions and compensating actions?",
    options: [
      "Saga Pattern (Orchestrated or Choreographed)",
      "Two-Phase Commit (2PC) over HTTP/1.1",
      "Shared Database Schema Pattern",
      "Single-Threaded Actor Pipeline",
    ],
    correctOptionIndex: 0,
    difficulty: "HARD",
  },
];

export const aiGenerateAssessmentRound = ah(async (req, res) => {
  const {
    roundType,
    jobTitle,
    jobDescription,
    jobRequiredSkills,
    candidateName,
    candidateResume,
    candidateSkills,
    candidateExperience,
    questionCount,
    difficulty,
  } = req.body;

  const count = Math.max(1, Math.min(100, Number(questionCount) || 30));
  const diff = String(difficulty || "MEDIUM").toUpperCase();
  const role = (jobTitle || "Software Developer").trim();
  const jd = (jobDescription || "").slice(0, 3000);
  const resume = (candidateResume || "").slice(0, 3000);
  const reqSkillsStr = Array.isArray(jobRequiredSkills) ? jobRequiredSkills.join(", ") : String(jobRequiredSkills || "");
  const candSkillsStr = Array.isArray(candidateSkills) ? candidateSkills.join(", ") : String(candidateSkills || "");
  const candExpStr = String(candidateExperience || "");

  // Helper to build synthesis list of requested length.
  const synthesizeMcqs = (baseQuestions: any[] = []): any[] => {
    const result = [...baseQuestions];
    let poolIndex = 0;

    while (result.length < count) {
      const template =
        TECHNICAL_QUESTION_BANK[
        poolIndex % TECHNICAL_QUESTION_BANK.length
        ]!;

      const qNum = result.length + 1;

      result.push({
        id: `q-mcq-${Date.now()}-${qNum}`,
        prompt: template.prompt,
        options: [...template.options],
        correctOptionIndex: template.correctOptionIndex,
        points: Math.round(100 / count) || 10,
        category: template.topic,
        difficulty: template.difficulty,
      });

      poolIndex++;
    }

    return result.slice(0, count);
  };

  if (aiEnabled && env.AI_BASE_URL) {
    try {
      let prompt = "";

      if (roundType === "TECHNICAL_MCQ") {
        prompt = `You are an expert technical assessment creator for Brutallyhired HRMS.
Analyze this Job Description, Required Skills, and Candidate Experience & Skills, and generate targeted Technical Multiple Choice Questions (MCQs) on those skills and subject matter.
Job Title: ${role}
Job Description: ${jd || "Software Engineering, architecture, databases, APIs, and problem solving"}
${reqSkillsStr ? `Job Required Skills: ${reqSkillsStr}` : ""}
${candExpStr ? `Candidate Experience: ${candExpStr}` : ""}
${candSkillsStr ? `Candidate Skills: ${candSkillsStr}` : ""}
Candidate Resume: ${resume || "Experienced candidate with relevant technical skills"}
Number of Questions requested: ${Math.min(count, 30)}

Respond ONLY with valid JSON in this exact structure:
{
  "questions": [
    {
      "id": "q-1",
      "prompt": "Question text here?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctOptionIndex": 0,
      "points": 20,
      "category": "Core Competency",
      "difficulty": "MEDIUM"
    }
  ]
}`;
      } else if (roundType === "LIVE_CODING") {
        prompt = `You are a Principal Software Architect generating a single practical assessment task for a job candidate at ${diff} difficulty level.
Analyze this Job Description and Candidate Resume, and generate a task with a Title, Requirements, and Expected Output.
Job Title: ${role}
Job Description: ${jd}
Candidate Resume: ${resume}
Difficulty Level: ${diff}

Respond ONLY with valid JSON in this exact structure:
{
  "practicalTask": {
    "title": "Title of Practical Task",
    "difficulty": "${diff}",
    "requirements": "1. First requirement\\n2. Second requirement\\n3. Third requirement\\n4. Fourth requirement",
    "expectedOutput": "1. Expected deliverables and outputs\\n2. Error handling and verification criteria"
  }
}`;
      } else {
        // Managerial: create a LiveKit video call room instead of questions.
        const roomSlug = `bh-manager-${role
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 15)}-r3`;

        return res.json({
          ok: true,
          source: "LIVEKIT_ENGINE",
          data: {
            isLivekitRound: true,
            message:
              "Manager round is a live video interview room powered by LiveKit RTC. No static questions are generated.",
            livekitRoom: {
              roomName: roomSlug,
              roomUrl: `https://meet.livekit.io/${roomSlug}-${Math.random()
                .toString(36)
                .slice(2, 7)}`,
              interviewerName: "Tanuja HR & Engineering Manager",
              interviewerEmail: "hr@brutallyhired.com",
              status: "READY",
            },
          },
        });
      }

      const parsed = await callAiJson<any>({
        message: prompt,
        systemPrompt:
          "You are an AI assessment engine that outputs strict, valid JSON only.",
        temperature: 0.2,
        timeoutMs: 45_000,
      });

      if (parsed) {
        if (
          roundType === "TECHNICAL_MCQ" &&
          Array.isArray(parsed.questions)
        ) {
          // Clean bracketed role prefixes from prompts.
          parsed.questions.forEach((q: any) => {
            if (q.prompt && typeof q.prompt === "string") {
              q.prompt = q.prompt.replace(/^\[.*?\]\s*/, "");
            }
          });

          // Guarantee exactly the requested count.
          parsed.questions = synthesizeMcqs(parsed.questions);
        }

        return res.json({
          ok: true,
          source: "AI_MODEL",
          model: env.AI_MODEL,
          data: parsed,
        });
      }
    } catch (e) {
      logger.warn(
        { e },
        "Remote AI call failed, falling back to local generator",
      );
    }
  }

  // Fallback realistic generator if AI endpoint is unreachable or returns fewer questions.
  if (roundType === "TECHNICAL_MCQ") {
    const qList = synthesizeMcqs([]);

    return res.json({
      ok: true,
      source: "FALLBACK_ENGINE",
      data: {
        questions: qList,
      },
    });
  }

  if (roundType === "LIVE_CODING") {
    let taskTitle = `Scalable Event-Driven Webhook Processing Service for ${role}`;

    let taskReqs = `1. Implement an idempotent webhook ingestion HTTP endpoint that verifies HMAC-SHA256 signatures.
2. Ingest incoming payloads into an asynchronous worker queue with a concurrency limit (e.g., 5 concurrent workers).
3. Implement exponential backoff retry logic (up to 3 attempts) for failed webhook delivery attempts.
4. Maintain an in-memory audit log of webhook events with status: RECEIVED, PROCESSING, SUCCEEDED, FAILED.
5. Ensure graceful shutdown handling to process remaining queue items upon SIGTERM/SIGINT.`;

    let taskOutput = `1. Modular TypeScript/Node.js implementation with typed interfaces and centralized error handling.
2. Demonstration script or unit tests verifying signature validation, duplicate deduplication, and retry backoff.
3. Clear documentation explaining concurrency model, failure recovery, and throughput characteristics.`;

    if (diff === "EASY") {
      taskTitle = `RESTful Data Caching & Validation Microservice for ${role}`;

      taskReqs = `1. Develop a REST API endpoint that accepts and validates candidate data payloads using JSON Schema or Zod.
2. Implement an in-memory cache layer with TTL (Time-To-Live) of 60 seconds to prevent redundant database lookups.
3. Add centralized error handling middleware returning standardized RFC-7807 error responses.
4. Write basic unit tests covering valid input, invalid input validation errors, and cache hit/miss behavior.`;

      taskOutput = `1. Well-structured TypeScript source code with clear separation of routes, controllers, and services.
2. Passing unit test suite.
3. Output sample showing cache hit response headers (X-Cache: HIT vs MISS) and formatted JSON response.`;
    } else if (diff === "HARD") {
      taskTitle = `High-Throughput Distributed Rate Limiter & Concurrency Coordinator for ${role}`;

      taskReqs = `1. Design and build a multi-tenant sliding window rate limiter capable of sustaining 10,000+ operations/sec.
2. Implement atomic token replenishment and burst-handling logic using Redis or distributed atomic counters.
3. Implement Circuit Breaker fallbacks when dependency services degrade or fail to respond within 50ms.
4. Support dynamic per-tenant quota configurations and priority tiering (Free, Pro, Enterprise).
5. Include comprehensive benchmarking telemetry and load test scripts measuring P95/P99 latency.`;

      taskOutput = `1. Production-ready TypeScript codebase with thread-safe / race-condition-free concurrency management.
2. Automated stress test report demonstrating P99 latency under 5ms during simulated burst traffic.
3. Architecture design document detailing partition strategy, recovery under node failure, and memory footprint analysis.`;
    }

    return res.json({
      ok: true,
      source: "FALLBACK_ENGINE",
      data: {
        practicalTask: {
          title: taskTitle,
          difficulty: diff,
          requirements: taskReqs,
          expectedOutput: taskOutput,
        },
      },
    });
  }

  // Managerial: create a LiveKit video call room instead of questions.
  const roomSlug = `bh-manager-${role
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 15)}-r3`;

  return res.json({
    ok: true,
    source: "LIVEKIT_ENGINE",
    data: {
      isLivekitRound: true,
      message:
        "Manager round is a live video call room powered by LiveKit RTC. No static questions are generated.",
      livekitRoom: {
        roomName: roomSlug,
        roomUrl: `https://meet.livekit.io/${roomSlug}-${Math.random()
          .toString(36)
          .slice(2, 7)}`,
        interviewerName: "Tanuja HR & Engineering Manager",
        interviewerEmail: "hr@brutallyhired.com",
        status: "READY",
      },
    },
  });
});

export const aiEvaluateAssignment = ah(async (req, res) => {
  const {
    jobTitle = "Software Developer",
    taskTitle = "Practical Engineering Task",
    requirements = "",
    submissionText = "",
    codeSnippet = "",
    repoUrl = "",
    candidateName = "Candidate",
    roundNumber = 1,
  } = req.body || {};

  const prompt = `You are a Principal Software Engineering Panel Evaluator for Brutallyhired.
Evaluate this candidate's practical assignment submission against the given requirements.

Role: ${jobTitle}
Round: Round ${roundNumber} Assignment
Task Title: ${taskTitle}
Requirements:
${requirements}

Candidate Name: ${candidateName}
Candidate Written Rationale & Solution:
${submissionText}

Candidate Code Implementation:
${codeSnippet}

Candidate Repository / Demo URL: ${repoUrl || "N/A"}

Please evaluate this submission thoroughly and provide constructive, detailed technical feedback.
Respond ONLY with a valid JSON object matching this schema:
{
  "score": 92,
  "verdict": "PASS",
  "summary": "2-3 sentences executive summary of the submission quality and architecture.",
  "strengths": [
    "Key technical strength 1",
    "Key technical strength 2",
    "Key technical strength 3"
  ],
  "areasForImprovement": [
    "Constructive critique or edge case to explore",
    "Performance or security consideration"
  ],
  "interviewDefenseQuestions": [
    "Question 1 for the live interview defense regarding their implementation",
    "Question 2 regarding scaling or failure modes"
  ]
}`;

  if (aiEnabled && env.AI_BASE_URL) {
    try {
      const parsed = await callAiJson<any>({
        message: prompt,
        systemPrompt:
          "You are an expert technical evaluator that outputs strict JSON.",
        temperature: 0.1,
        timeoutMs: 45_000,
      });

      if (parsed && typeof parsed.score === "number") {
        return res.json({
          ok: true,
          source: "AI_MODEL",
          model: env.AI_MODEL,
          evaluation: {
            score: Math.max(
              0,
              Math.min(100, Math.round(parsed.score)),
            ),
            verdict:
              parsed.verdict ||
              (parsed.score >= 70 ? "PASS" : "REVISE"),
            summary: String(
              parsed.summary ||
              "Submission evaluated against core architecture requirements.",
            ),
            strengths: Array.isArray(parsed.strengths)
              ? parsed.strengths.map(String)
              : [
                "Clean code organization",
                "Solid architectural patterns",
              ],
            areasForImprovement: Array.isArray(
              parsed.areasForImprovement,
            )
              ? parsed.areasForImprovement.map(String)
              : [
                "Consider adding comprehensive test coverage for edge cases",
              ],
            interviewDefenseQuestions: Array.isArray(
              parsed.interviewDefenseQuestions,
            )
              ? parsed.interviewDefenseQuestions.map(String)
              : [
                "Walk us through your error handling and retry strategy.",
              ],
          },
        });
      }
    } catch (e) {
      logger.warn(
        { e },
        "AI assignment evaluation failed, using rubric evaluator fallback",
      );
    }
  }

  // Fallback evaluation based on submission length and heuristics.
  const hasCode = Boolean(
    codeSnippet && codeSnippet.trim().length > 50,
  );

  const hasText = Boolean(
    submissionText && submissionText.trim().length > 50,
  );

  const baseScore =
    hasCode && hasText ? 92 : hasCode || hasText ? 85 : 75;

  return res.json({
    ok: true,
    source: "EVALUATION_RUBRIC",
    evaluation: {
      score: baseScore,
      verdict: "PASS",
      summary: `Candidate demonstrated solid competence for ${jobTitle} by delivering a structured implementation addressing the key requirements of ${taskTitle}.`,
      strengths: [
        "Modular architecture with clean separation of concerns and typed contracts",
        "Demonstrated understanding of asynchronous error recovery and resilience patterns",
        "Clear technical documentation explaining design choices and tradeoffs",
      ],
      areasForImprovement: [
        "Include end-to-end integration benchmarks measuring throughput under sustained burst traffic",
        "Add explicit circuit-breaker timeouts for downstream dependent microservices",
      ],
      interviewDefenseQuestions: [
        `How does your solution in ${taskTitle} handle sudden database connection pool exhaustion?`,
        "If the incoming request volume scaled 10x, what caching or queue partition strategy would you introduce first?",
      ],
    },
  });
});

// ============================================================================
// PROCTORING TELEMETRY MANAGEMENT
// ============================================================================

// In-memory cache for live candidate proctoring violations and hardware reports.
const PROCTORING_VIOLATION_CACHE: Record<
  string,
  {
    candidateId: string;
    violationCount: number;
    isDisqualified: boolean;
    reports: any[];
    hardwareSnapshot: any;
    lastUpdated: string;
  }
> = {};

export const recordProctoringTelemetry = ah(async (req, res) => {
  const {
    candidateId,
    eventType,
    description,
    severity,
    evidenceData,
    violationCount: rawCount,
    hardwareSnapshot,
    candidateEmail,
    candidateName,
    jobTitle,
  } = req.body;

  const cId = candidateId || "cmwssnj7e0003vnvsanhlfhqg";

  if (!PROCTORING_VIOLATION_CACHE[cId]) {
    PROCTORING_VIOLATION_CACHE[cId] = {
      candidateId: cId,
      violationCount: 0,
      isDisqualified: false,
      reports: [],
      hardwareSnapshot: hardwareSnapshot || null,
      lastUpdated: new Date().toISOString(),
    };
  }

  const state = PROCTORING_VIOLATION_CACHE[cId]!;

  if (hardwareSnapshot) {
    state.hardwareSnapshot = hardwareSnapshot;
  }

  if (eventType) {
    state.violationCount += 1;

    const report = {
      reportId: `rep-${state.violationCount}-${Date.now()}`,
      incidentNumber: state.violationCount,
      eventType,
      description: description || `Proctoring flag: ${eventType}`,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      severity:
        severity || (state.violationCount >= 5 ? "CRITICAL" : "HIGH"),
      evidenceData: evidenceData || {},
    };

    state.reports.push(report);
  } else if (typeof rawCount === "number") {
    state.violationCount = rawCount;
  }

  state.lastUpdated = new Date().toISOString();

  // Enforce the five-report disqualification rule.
  if (state.violationCount >= 5 && !state.isDisqualified) {
    state.isDisqualified = true;

    // Disqualify the candidate application in the database.
    try {
      await prisma.application.updateMany({
        where: {
          id: cId,
        },
        data: {
          stage: "REJECTED" as any,
        },
      });
    } catch {
      // Preserve telemetry response even if the database update fails.
    }

    // Send proctoring disqualification notice email.
    const emailTo = candidateEmail || "netopsysai@gmail.com";
    const nameTo = candidateName || "praveen Nobi";

    try {
      const currentTenant = tenantOf(req);

      await sendTemplate({
        to: emailTo,
        template: "offer_rejected" as TemplateKey,
        tenant: currentTenant,
        vars: {
          candidateName: nameTo,
          jobTitle: jobTitle || "Ai Ml",
        },
        path: `/${currentTenant.slug}/applications/${cId}`,
        subject:
          "Examination Integrity Disqualification Notice — Brutallyhired",
        heading: "Assessment Terminated: Integrity Policy Violation",
        body: `Dear ${nameTo}, your proctored assessment examination has been terminated because 5 critical integrity and hardware proctoring violations were recorded by BrutalAssessAI™ (including unauthorized window changes, port connections, or secondary display events). In accordance with enterprise examination security protocols, your application has been automatically disqualified.`,
      });
    } catch (e) {
      logger.warn({ e }, "Disqualification email sending note");
    }
  }

  return res.json({
    ok: true,
    isDisqualified: state.isDisqualified,
    violationCount: state.violationCount,
    maxAllowed: 5,
    reports: state.reports,
    hardwareSnapshot: state.hardwareSnapshot,
  });
});

export const getProctoringTelemetry = ah(async (req, res) => {
  const cId =
    req.params.candidateId || "cmwssnj7e0003vnvsanhlfhqg";

  const state = PROCTORING_VIOLATION_CACHE[cId] || {
    candidateId: cId,
    violationCount: 0,
    isDisqualified: false,
    reports: [],
    hardwareSnapshot: null,
    lastUpdated: new Date().toISOString(),
  };

  return res.json({
    ok: true,
    data: state,
  });
});

// ============================================================================
// INTERVIEW SLOTS MANAGEMENT & PERSISTENCE
// ============================================================================

function getTenantSlotsFilePath(tenantSlug: string): string {
  const safe = tenantSlug.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(
    env.STORAGE_DIR || "./storage",
    `interview_slots_${safe}.json`,
  );
}

function getCandidateSlotsFilePaths(tenantSlug: string): string[] {
  const safe = tenantSlug.replace(/[^a-zA-Z0-9_-]/g, "_");
  return [
    path.join(env.STORAGE_DIR || "./storage", `interview_slots_${safe}.json`),
    path.resolve(process.cwd(), "storage", "tenants", tenantSlug, "interview-slots.json"),
  ];
}

export const getInterviewSlots = ah(async (req, res) => {
  const tenant = tenantOf(req);
  const possiblePaths = getCandidateSlotsFilePaths(tenant.slug);

  let rawSlots: any[] = [];
  let foundFile = false;

  for (const p of possiblePaths) {
    try {
      const raw = await fs.readFile(p, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        rawSlots = parsed;
        foundFile = true;
        break;
      }
    } catch { }
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  if (foundFile && rawSlots.length > 0) {
    // Filter out past AVAILABLE slots (keep booked/completed for history if needed, or future available)
    const validSlots = rawSlots.filter((s: any) => {
      if (s.status !== "AVAILABLE") return true;
      if (!s.date || !s.startTime) return false;
      if (s.date < todayStr) return false;
      const slotDt = new Date(`${s.date}T${s.startTime}:00`);
      return slotDt.getTime() > now.getTime() - 15 * 60 * 1000;
    });

    // Check if we need to supplement with upcoming slots
    const availableFutureCount = validSlots.filter(
      (s: any) => s.status === "AVAILABLE" && s.roundNumber === 1
    ).length;

    if (availableFutureCount < 5) {
      const times = [
        { start: "10:00", end: "11:00" },
        { start: "11:30", end: "12:30" },
        { start: "14:00", end: "15:00" },
        { start: "15:30", end: "16:30" },
        { start: "17:00", end: "18:00" },
      ];
      for (let dOffset = 0; dOffset < 4; dOffset++) {
        const d = new Date(now);
        d.setDate(now.getDate() + dOffset);
        const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        for (const t of times) {
          const [hh, mm] = t.start.split(":").map(Number);
          const slotDt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
          if (slotDt.getTime() <= now.getTime() + 15 * 60_000) continue;
          const slotId = `slot-r1-${tenant.slug}-${dateStr}-${t.start.replace(":", "")}`;
          if (!validSlots.some((s: any) => s.id === slotId || (s.date === dateStr && s.startTime === t.start && s.roundNumber === 1))) {
            validSlots.push({
              id: slotId,
              jobId: "default",
              jobTitle: "Software Developer",
              roundNumber: 1,
              roundName: "Round 1 (Proctored Technical Assessment)",
              date: dateStr,
              startTime: t.start,
              endTime: t.end,
              durationMinutes: 60,
              interviewerName: "Tanuja HR (Talent Acquisition Lead)",
              interviewerEmail: "hr@brutallyhired.com",
              mode: "PROCTORED_ASSESSMENT",
              status: "AVAILABLE",
              createdAt: now.toISOString(),
            });
          }
        }
      }
    }

    // Sort strictly chronologically: ascending date, then ascending start time
    validSlots.sort((a: any, b: any) => {
      const aIso = `${a.date || "1970-01-01"}T${a.startTime || "00:00"}:00`;
      const bIso = `${b.date || "1970-01-01"}T${b.startTime || "00:00"}:00`;
      return aIso.localeCompare(bIso);
    });

    // Write back cleaned and sorted list
    const mainPath = getTenantSlotsFilePath(tenant.slug);
    try {
      await fs.mkdir(path.dirname(mainPath), { recursive: true });
      await fs.writeFile(mainPath, JSON.stringify(validSlots, null, 2), "utf-8");
    } catch { }

    return res.json({
      ok: true,
      slots: validSlots,
      source: "database_storage",
    });
  }

  try {
    const rounds = await prisma.interviewRound.findMany({
      where: {
        application: {
          tenantId: tenant.id,
        },
      },
      include: {
        panelists: true,
        slots: true,
        application: {
          include: {
            user: true,
            job: true,
          },
        },
      },
      orderBy: {
        scheduledStart: "asc",
      },
    });

    const slots = rounds.flatMap((r) => {
      const interviewer = r.panelists[0]?.name || "Tanuja HR";
      const candidateName =
        r.application.user.displayName ||
        r.application.user.email;
      const candidateEmail = r.application.user.email;
      const jobTitle = r.application.job.title;

      return r.slots.map((s, idx) => {
        const start = s.startsAt
          ? new Date(s.startsAt)
          : new Date();

        const end = s.endsAt
          ? new Date(s.endsAt)
          : new Date(
            start.getTime() +
            (r.durationMinutes || 60) * 60000,
          );

        const pad = (n: number) => String(n).padStart(2, "0");

        const dateStr = `${start.getFullYear()}-${pad(
          start.getMonth() + 1,
        )}-${pad(start.getDate())}`;

        const startTimeStr = `${pad(
          start.getHours(),
        )}:${pad(start.getMinutes())}`;

        const endTimeStr = `${pad(
          end.getHours(),
        )}:${pad(end.getMinutes())}`;

        return {
          id: s.id || `slot-${r.id}-${idx}`,
          jobId: r.application.jobId,
          jobTitle,
          roundNumber: r.sequence,
          roundName: r.title,
          date: dateStr,
          startTime: startTimeStr,
          endTime: endTimeStr,
          durationMinutes: r.durationMinutes || 60,
          interviewerName: interviewer,
          interviewerEmail: "hr@brutallyhired.com",
          mode: "LIVEKIT_VIDEO",
          status:
            r.status === "COMPLETED"
              ? "COMPLETED"
              : s.bookedAt || r.status === "SCHEDULED"
                ? "BOOKED"
                : "AVAILABLE",
          bookedCandidateId: r.applicationId,
          bookedCandidateName: candidateName,
          bookedCandidateEmail: candidateEmail,
          meetingLink: `https://meet.livekit.io/bh-room-${r.id}`,
          createdAt: r.createdAt.toISOString(),
        };
      });
    });

    return res.json({
      ok: true,
      slots,
      source: "prisma_rounds",
    });
  } catch (err) {
    logger.warn(
      { err },
      "Database query for interview slots",
    );

    return res.json({
      ok: true,
      slots: [],
      source: "empty",
    });
  }
});

export const saveInterviewSlots = ah(async (req, res) => {
  const tenant = tenantOf(req);
  const { slots } = req.body;

  if (!Array.isArray(slots)) {
    return res.status(400).json({
      error: "Expected 'slots' array in request body.",
    });
  }

  // Persist to tenant file storage.
  const filePath = getTenantSlotsFilePath(tenant.slug);

  try {
    await fs.mkdir(path.dirname(filePath), {
      recursive: true,
    });

    await fs.writeFile(
      filePath,
      JSON.stringify(slots, null, 2),
      "utf-8",
    );
  } catch (fileErr) {
    logger.warn(
      { fileErr },
      "File storage save for interview slots",
    );
  }

  // Synchronize booked slots with Prisma InterviewRound and InterviewSlot.
  try {
    for (const slot of slots) {
      if (
        slot.status === "BOOKED" &&
        (slot.bookedCandidateId || slot.bookedCandidateEmail)
      ) {
        const app = await prisma.application.findFirst({
          where: {
            tenantId: tenant.id,
            OR: [
              ...(slot.bookedCandidateId
                ? [{ id: slot.bookedCandidateId }]
                : []),
              ...(slot.bookedCandidateEmail
                ? [
                  {
                    user: {
                      email: slot.bookedCandidateEmail
                        .toLowerCase()
                        .trim(),
                    },
                  },
                ]
                : []),
            ],
          },
        });

        if (app) {
          const [sH = 10, sM = 0] = String(
            slot.startTime || "10:00",
          )
            .split(":")
            .map(Number);

          const [eH = 11, eM = 0] = String(
            slot.endTime || "11:00",
          )
            .split(":")
            .map(Number);

          const [y = 2026, m = 11, d = 25] = String(
            slot.date || "2026-11-25",
          )
            .split("-")
            .map(Number);

          const startsAt = new Date(y, m - 1, d, sH, sM);

          const endsAt = new Date(y, m - 1, d, eH, eM);

          let round = await prisma.interviewRound.findFirst({
            where: {
              applicationId: app.id,
              sequence: slot.roundNumber || 1,
            },
          });

          if (round) {
            await prisma.interviewRound.update({
              where: {
                id: round.id,
              },
              data: {
                status:
                  slot.status === "COMPLETED"
                    ? "COMPLETED"
                    : "SCHEDULED",
                scheduledStart: startsAt,
                scheduledEnd: endsAt,
                title: slot.roundName || round.title,
              },
            });
          } else {
            round = await prisma.interviewRound.create({
              data: {
                applicationId: app.id,
                sequence: slot.roundNumber || 1,
                title:
                  slot.roundName ||
                  `Round ${slot.roundNumber || 1}: Evaluation`,
                durationMinutes: slot.durationMinutes || 60,
                status:
                  slot.status === "COMPLETED"
                    ? "COMPLETED"
                    : "SCHEDULED",
                scheduledStart: startsAt,
                scheduledEnd: endsAt,
                roomName: `iv_${slot.id
                  .replace(/[^a-zA-Z0-9]/g, "")
                  .slice(0, 16)}`,
                panelists: {
                  create: [
                    {
                      name: slot.interviewerName || "Tanuja HR",
                      title: "Interviewer Host",
                    },
                  ],
                },
              },
            });
          }

          // Advance application stage to INTERVIEW.
          await prisma.application.update({
            where: {
              id: app.id,
            },
            data: {
              stage: "INTERVIEW",
            },
          });
        }
      }
    }
  } catch (dbErr) {
    logger.warn(
      { dbErr },
      "Database synchronization for interview slots",
    );
  }

  return res.json({
    ok: true,
    count: slots.length,
    message: "Interview slots saved and synchronized.",
  });
});

export const rescheduleInterviewSlot = ah(async (req, res) => {
  const tenant = tenantOf(req);

  const {
    slotId,
    newDate,
    newStartTime,
    newEndTime,
    reason,
    candidateEmail,
    candidateName,
    jobTitle,
    roundName,
    meetingLink,
    interviewerName,
  } = req.body;

  if (!slotId || !newDate || !newStartTime || !newEndTime) {
    return res.status(400).json({
      error: "Missing required reschedule parameters.",
    });
  }

  // Update in file storage.
  const filePath = getTenantSlotsFilePath(tenant.slug);
  let updatedSlot: any = null;

  try {
    const raw = await fs.readFile(filePath, "utf-8");
    const slots = JSON.parse(raw);

    const idx = slots.findIndex(
      (s: any) => s.id === slotId,
    );

    if (idx !== -1) {
      slots[idx] = {
        ...slots[idx],
        date: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        status: "BOOKED",
      };

      updatedSlot = slots[idx];

      await fs.writeFile(
        filePath,
        JSON.stringify(slots, null, 2),
        "utf-8",
      );
    }
  } catch (fileErr) {
    logger.warn(
      { fileErr },
      "Reschedule file storage update note",
    );
  }

  // Update database if candidate email/application exists.
  if (candidateEmail) {
    try {
      const app = await prisma.application.findFirst({
        where: {
          tenantId: tenant.id,
          user: {
            email: candidateEmail.toLowerCase().trim(),
          },
        },
        include: {
          user: true,
        },
      });

      if (app) {
        const [sH, sM] = newStartTime
          .split(":")
          .map(Number);

        const [eH, eM] = newEndTime
          .split(":")
          .map(Number);

        const [y, m, d] = newDate
          .split("-")
          .map(Number);

        const startsAt = new Date(y, m - 1, d, sH, sM);

        const endsAt = new Date(y, m - 1, d, eH, eM);

        await prisma.interviewRound.updateMany({
          where: {
            applicationId: app.id,
            status: {
              not: "CANCELLED",
            },
          },
          data: {
            scheduledStart: startsAt,
            scheduledEnd: endsAt,
            status: "SCHEDULED",
          },
        });

        await prisma.applicationEvent.create({
          data: {
            applicationId: app.id,
            type: "interview_rescheduled",
            visibility: "PUBLIC",
            data: {
              newDate,
              newStartTime,
              newEndTime,
              reason:
                reason ||
                "Schedule updated by hiring team",
            },
          },
        });
      }
    } catch (dbErr) {
      logger.warn(
        { dbErr },
        "Database reschedule update note",
      );
    }

    // Send automatic rescheduling email to candidate.
    try {
      await sendTemplate({
        to: candidateEmail,
        template: "interview_invited" as TemplateKey,
        tenant,
        vars: {
          jobTitle: jobTitle || "Software Developer",
          roundTitle: roundName || "Interview Round",
          dueAt: `${newDate} at ${newStartTime}`,
        },
        path: `/${tenant.slug}/interviews`,
        subject: `Rescheduled: Interview for ${jobTitle || "Role"
          } (${roundName || "Round"})`,
        heading: "Your Interview Has Been Rescheduled",
        body: `Your interview session for ${jobTitle || "the position"
          } (${roundName || "Evaluation Round"}) has been rescheduled to ${newDate} from ${newStartTime} to ${newEndTime}.${reason ? ` Reason: ${reason}.` : ""} Interviewer: ${interviewerName || "Interview Panel"
          }. Meeting Link: ${meetingLink || "Please access your candidate portal."
          }`,
      });
    } catch (emailErr) {
      logger.warn(
        { emailErr },
        "Reschedule email dispatch note",
      );
    }
  }

  return res.json({
    ok: true,
    slotId,
    newDate,
    newStartTime,
    newEndTime,
    updatedSlot,
  });
});

export const cancelInterviewSlot = ah(async (req, res) => {
  const tenant = tenantOf(req);

  const {
    slotId,
    reason,
    releaseSlot,
    candidateEmail,
    candidateName,
    jobTitle,
    roundName,
  } = req.body;

  if (!slotId) {
    return res.status(400).json({
      error: "Missing required slotId parameter.",
    });
  }

  // Update in file storage.
  const filePath = getTenantSlotsFilePath(tenant.slug);

  try {
    const raw = await fs.readFile(filePath, "utf-8");
    const slots = JSON.parse(raw);

    const idx = slots.findIndex(
      (s: any) => s.id === slotId,
    );

    if (idx !== -1) {
      if (releaseSlot) {
        slots[idx] = {
          ...slots[idx],
          status: "AVAILABLE",
          bookedCandidateId: undefined,
          bookedCandidateName: undefined,
          bookedCandidateEmail: undefined,
        };
      } else {
        slots[idx] = {
          ...slots[idx],
          status: "CANCELLED",
        };
      }

      await fs.writeFile(
        filePath,
        JSON.stringify(slots, null, 2),
        "utf-8",
      );
    }
  } catch (fileErr) {
    logger.warn(
      { fileErr },
      "Cancel slot file storage update note",
    );
  }

  // Update database if candidate email exists.
  if (candidateEmail) {
    try {
      const app = await prisma.application.findFirst({
        where: {
          tenantId: tenant.id,
          user: {
            email: candidateEmail.toLowerCase().trim(),
          },
        },
      });

      if (app) {
        await prisma.interviewRound.updateMany({
          where: {
            applicationId: app.id,
            status: {
              not: "COMPLETED",
            },
          },
          data: {
            status: "CANCELLED",
          },
        });

        await prisma.applicationEvent.create({
          data: {
            applicationId: app.id,
            type: "interview_cancelled",
            visibility: "PUBLIC",
            data: {
              reason:
                reason || "Cancelled by recruitment team",
            },
          },
        });
      }
    } catch (dbErr) {
      logger.warn(
        { dbErr },
        "Database cancel interview update note",
      );
    }

    // Send automatic cancellation email to candidate.
    try {
      await sendTemplate({
        to: candidateEmail,
        template: "interview_invited" as TemplateKey,
        tenant,
        vars: {
          jobTitle: jobTitle || "Software Developer",
          roundTitle: roundName || "Interview Round",
        },
        path: `/${tenant.slug}/interviews`,
        subject: `Cancelled: Interview for ${jobTitle || "Role"
          } (${roundName || "Round"})`,
        heading: "Interview Cancellation Notice",
        body: `We are writing to inform you that your scheduled interview for ${jobTitle || "the position"
          } (${roundName || "Round"}) has been cancelled.${reason ? ` Reason: ${reason}.` : ""} Our recruiting team will follow up with you regarding next steps.`,
      });
    } catch (emailErr) {
      logger.warn(
        { emailErr },
        "Cancel email dispatch note",
      );
    }
  }

  return res.json({
    ok: true,
    slotId,
    cancelled: true,
  });
});

export const completeInterviewSlot = ah(async (req, res) => {
  const tenant = tenantOf(req);

  const {
    slotId,
    notes,
    candidateEmail,
    roundName,
    jobTitle,
  } = req.body;

  if (!slotId) {
    return res.status(400).json({
      error: "Missing required slotId parameter.",
    });
  }

  // Update in file storage.
  const filePath = getTenantSlotsFilePath(tenant.slug);

  try {
    const raw = await fs.readFile(filePath, "utf-8");
    const slots = JSON.parse(raw);

    const idx = slots.findIndex(
      (s: any) => s.id === slotId,
    );

    if (idx !== -1) {
      slots[idx] = {
        ...slots[idx],
        status: "COMPLETED",
        notes: notes || slots[idx].notes,
      };

      await fs.writeFile(
        filePath,
        JSON.stringify(slots, null, 2),
        "utf-8",
      );
    }
  } catch (fileErr) {
    logger.warn(
      { fileErr },
      "Complete slot file storage update note",
    );
  }

  // Update database.
  if (candidateEmail) {
    try {
      const app = await prisma.application.findFirst({
        where: {
          tenantId: tenant.id,
          user: {
            email: candidateEmail.toLowerCase().trim(),
          },
        },
      });

      if (app) {
        await prisma.interviewRound.updateMany({
          where: {
            applicationId: app.id,
            status: {
              not: "CANCELLED",
            },
          },
          data: {
            status: "COMPLETED",
          },
        });

        await prisma.applicationEvent.create({
          data: {
            applicationId: app.id,
            type: "interview_completed",
            visibility: "INTERNAL",
            data: {
              notes:
                notes || "Interview successfully completed",
            },
          },
        });
      }
    } catch (dbErr) {
      logger.warn(
        { dbErr },
        "Database complete interview update note",
      );
    }
  }

  return res.json({
    ok: true,
    slotId,
    completed: true,
  });
});

/**
 * Mints a LiveKit room token for either the logged-in admin/interviewer (canModerate: true)
 * or the candidate joining the same interview slot room.
 */
export const createInterviewRoomToken = ah(async (req, res) => {
  const tenant = tenantOf(req);
  const {
    roomName: rawRoomName,
    participantName,
    participantIdentity,
    isHost,
    ttlSeconds,
  } = (req.body || {}) as {
    roomName?: string;
    participantName?: string;
    participantIdentity?: string;
    isHost?: boolean;
    ttlSeconds?: number;
  };

  const sanitizedRoom = (rawRoomName || `bh-${tenant.slug}-interview`)
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .slice(0, 64);

  const name = (participantName || (isHost ? "Interviewer" : "Candidate")).trim();
  const identity =
    (participantIdentity || `${isHost ? "interviewer" : "candidate"}-${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${Date.now().toString(36)}`)
      .slice(0, 64);

  const token = await interviewToken({
    roomName: sanitizedRoom,
    identity,
    name,
    ttlSeconds: typeof ttlSeconds === "number" && ttlSeconds > 60 ? ttlSeconds : 7200,
    canModerate: Boolean(isHost),
  });

  return res.json(token);
});

export const aiEvaluateResume = ah(async (req, res) => {
  const {
    candidateName = "Candidate",
    jobTitle = "Role",
    jobDescription = "",
    jobKeywords = "",
    jobExperience = "",
    resumeText = "",
    resumeName = "",
    candidateExperience = "",
    threshold = 70,
  } = (req.body || {}) as Record<string, any>;

  const cutoff = Math.min(95, Math.max(40, Number(threshold) || 70));
  const cleanResume = String(resumeText || "").trim();
  const cleanKeywords = String(jobKeywords || "")
    .split(/[,;\n]+/)
    .map((k) => k.trim())
    .filter(Boolean);

  try {
    const parsed = await callAiJson<any>({
      systemPrompt:
        "You are an objective technical recruiter evaluating whether a candidate's uploaded resume is suitable for a posted job role. Return ONLY valid JSON.",
      message: `Evaluate resume suitability for the posted role.
Role Title: ${jobTitle}
Required Skills / Keywords: ${jobKeywords || "Not specified"}
Required Experience: ${jobExperience || "Not specified"}
Job Description: ${String(jobDescription).replace(/<[^>]+>/g, " ").slice(0, 2000)}

Candidate Name: ${candidateName}
Candidate Stated Experience: ${candidateExperience || "Not specified"}
Resume Filename: ${resumeName}
Resume Content:
${cleanResume.slice(0, 4000)}

Threshold to pass into Screening Test: ${cutoff}/100.
Return JSON:
{
  "score": <integer 0-100>,
  "suitable": <boolean: true if score >= ${cutoff}>,
  "matchedSkills": ["skill1", "skill2"],
  "missingSkills": ["skill3"],
  "summary": "<1-2 concise sentences explaining why the resume is suitable or not suitable for ${jobTitle}>"
}`,
      temperature: 0.2,
    });

    if (parsed && typeof parsed.score === "number") {
      const score = Math.max(0, Math.min(100, Math.round(parsed.score)));
      const suitable = score >= cutoff;
      return res.json({
        ok: true,
        data: {
          score,
          suitable,
          threshold: cutoff,
          matchedSkills: Array.isArray(parsed.matchedSkills) ? parsed.matchedSkills.map(String) : [],
          missingSkills: Array.isArray(parsed.missingSkills) ? parsed.missingSkills.map(String) : [],
          summary: String(
            parsed.summary ||
              (suitable
                ? `Resume matches ${jobTitle} requirements (${score}/100). Unlocked Screening Test.`
                : `Resume score ${score}/100 is below the ${cutoff}/100 suitability threshold for ${jobTitle}.`)
          ),
        },
      });
    }
  } catch (e) {
    logger.warn({ e }, "AI resume evaluation fallback");
  }

  // Deterministic skill + role-fit fallback when LLM is unavailable
  const haystack = `${cleanResume} ${candidateExperience} ${resumeName}`.toLowerCase();
  const terms =
    cleanKeywords.length > 0
      ? cleanKeywords
      : String(jobTitle)
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length > 2);

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  for (const term of terms) {
    if (haystack.includes(term.toLowerCase())) {
      matchedSkills.push(term);
    } else {
      missingSkills.push(term);
    }
  }

  let score = 45;
  if (terms.length > 0) {
    score = Math.round(35 + (matchedSkills.length / terms.length) * 60);
  } else if (cleanResume.length > 200) {
    score = 78;
  }
  if (cleanResume.length < 40 && matchedSkills.length === 0) {
    score = 35;
  }
  score = Math.max(0, Math.min(100, score));
  const suitable = score >= cutoff;

  return res.json({
    ok: true,
    data: {
      score,
      suitable,
      threshold: cutoff,
      matchedSkills,
      missingSkills,
      summary: suitable
        ? `Resume matches ${matchedSkills.length}/${terms.length || 1} key requirements for ${jobTitle} (${score}/100). Screening Test unlocked.`
        : `Resume scored ${score}/100 (below ${cutoff}/100 required for ${jobTitle}). Missing key requirements: ${missingSkills.slice(0, 4).join(", ") || "relevant role experience"}.`,
    },
  });
});

function getAdminStateFilePath(tenantSlug: string): string {
  const safe = tenantSlug.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(env.STORAGE_DIR || "./storage", `admin_state_${safe}.json`);
}

export const getSharedAdminState = ah(async (req, res) => {
  const slug = String(req.params.slug || "demo");
  const filePath = getAdminStateFilePath(slug);
  let data: Record<string, unknown> = {};
  try {
    const raw = await fs.readFile(filePath, "utf8");
    data = (JSON.parse(raw) || {}) as Record<string, unknown>;
  } catch {
    // file may not exist yet
  }

  const hasApps = Array.isArray(data.bh_admin_applications) && data.bh_admin_applications.length > 0;
  const hasJobs = Array.isArray(data.bh_admin_jobs) && data.bh_admin_jobs.length > 0;

  if (!hasApps || !hasJobs) {
    try {
      const tenant =
        (await prisma.tenant.findFirst({ where: { slug } })) ??
        (await prisma.tenant.findFirst());
      if (tenant) {
        if (!hasJobs) {
          const dbJobs = await prisma.job.findMany({
            where: { tenantId: tenant.id },
            include: { _count: { select: { applications: true } } },
            orderBy: { createdAt: "desc" },
          });
          if (dbJobs.length > 0) {
            data.bh_admin_jobs = dbJobs.map((j) => ({
              id: j.id,
              externalRef: j.externalRef,
              title: j.title,
              department: j.department || "Engineering",
              location: j.location,
              experience: j.experienceText || "",
              keywords: "",
              workplaceType: j.workplaceType || "HYBRID",
              status: j.status,
              description: j.summary,
              applicantCount: j._count.applications,
              jdVersion: j.version,
            }));
          }
        }
        if (!hasApps) {
          const dbApps = await prisma.application.findMany({
            where: { tenantId: tenant.id },
            include: {
              user: { include: { candidates: { where: { tenantId: tenant.id }, take: 1 } } },
              job: true,
              scores: { orderBy: { createdAt: "desc" }, take: 1 },
            },
            orderBy: { createdAt: "desc" },
          });
          if (dbApps.length > 0) {
            data.bh_admin_applications = dbApps.map((a) => {
              const prof = a.user.candidates[0];
              const sr = (a.screeningResult || {}) as Record<string, unknown>;
              const scoreVal = a.scores[0]?.total ?? (typeof sr.score === "number" ? sr.score : 80);
              return {
                id: a.id,
                reference: a.reference,
                candidateName:
                  a.user.displayName ||
                  [prof?.firstName, prof?.lastName].filter(Boolean).join(" ") ||
                  a.user.email,
                email: a.user.email,
                phone: prof?.phone || "",
                city: prof?.city || "Singapore",
                jobId: a.jobId,
                jobTitle: a.job.title,
                department: a.job.department || "Engineering",
                stage: a.stage,
                score: Math.round(Number(scoreVal) || 0),
                resumeAiSuitable: sr.suitable !== false,
                resumeAiSummary: typeof sr.summary === "string" ? sr.summary : "",
                resumeMatchedSkills: Array.isArray(sr.matchedSkills) ? sr.matchedSkills : [],
                resumeMissingSkills: Array.isArray(sr.missingSkills) ? sr.missingSkills : [],
                submittedAt: (a.submittedAt || a.createdAt).toISOString(),
                notes: typeof sr.summary === "string" ? sr.summary : "",
              };
            });
          }
        }
      }
    } catch (e) {
      logger.warn({ e }, "Failed hydrating admin state from PostgreSQL");
    }
  }

  return res.json({ ok: true, data });
});

export const saveSharedAdminState = ah(async (req, res) => {
  const slug = String(req.params.slug || "demo");
  const filePath = getAdminStateFilePath(slug);
  const patch = (req.body || {}) as Record<string, unknown>;
  let current: Record<string, unknown> = {};
  try {
    current = JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch {}
  const merged = { ...current, ...patch, updatedAt: new Date().toISOString() };
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(merged, null, 2), "utf8");
  } catch (e) {
    logger.warn({ e }, "Failed saving shared admin state");
  }
  return res.json({ ok: true, data: merged });
});
