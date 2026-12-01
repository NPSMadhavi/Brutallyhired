import { useState, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { Card, Pill } from "@/components/ui/Card";
import {
  Alert,
  Briefcase,
  Check,
  Clock,
  Eye,
  Plus,
  Shield,
  Sparkle,
  Trash,
  User,
  X,
} from "@/components/ui/icons";

export type ScreeningQuestionType = "NUMBER" | "MCQ" | "SHORT_ANSWER" | "YES_NO";

export interface ScreeningQuestion {
  id: string;
  prompt: string;
  type: ScreeningQuestionType;
  options: string[];
  correctOptionIndex?: number;
  placeholder?: string;
  maxExpectedValue?: number;
  expectedAnswer?: string;
  points: number;
  category?: string;
  required?: boolean;
}

export interface RoleThresholdPolicy {
  jobId: string;
  jobTitle: string;
  resumeScoreThreshold: number; // e.g. 75
  screeningScoreThreshold: number; // e.g. 70
  screeningDeadlineDays: number; // e.g. 3
  autoShortlistOnPass: boolean;
  strictProctoring: boolean;
  lastUpdated?: string;
}

interface JobItem {
  id: string;
  title: string;
  department?: string;
  location?: string;
  experience?: string;
  keywords?: string;
  compensationRange?: string;
  workplaceType?: string;
  status: string;
  applicantCount: number;
  externalRef: string;
}

function extractMaxLpaFromRange(compRange?: string): number | undefined {
  if (!compRange) return undefined;
  const matches = compRange.match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return undefined;
  const nums = matches.map(Number).filter((n) => !Number.isNaN(n) && n > 0 && n < 500);
  return nums.length > 0 ? Math.max(...nums) : undefined;
}

interface BrutallyScoreModuleProps {
  jobs: JobItem[];
  tenant: { slug: string; name: string };
  applications?: Array<{ id?: string; score?: number; jobId?: string; jobTitle?: string }>;
}

// Standard Universal Candidate Screening Questions:
// Basic candidate information questions applicable to all applicants:
// 1. Current CTC (₹ LPA)
// 2. Expected CTC (₹ LPA)
// 3. What is your official notice period?
// 4. Are you comfortable with the specified work location?
// 5. Total Experience
export function getStandardGlobalScreeningQuestions(): ScreeningQuestion[] {
  return [
    {
      id: "q-current-ctc",
      prompt: "Current CTC (₹ LPA)",
      type: "NUMBER",
      options: [],
      placeholder: "e.g. 8.5",
      expectedAnswer: "Current annualized CTC in Lakhs Per Annum (₹ LPA)",
      points: 20,
      category: "Compensation",
      required: true,
    },
    {
      id: "q-expected-ctc",
      prompt: "Expected CTC (₹ LPA)",
      type: "NUMBER",
      options: [],
      placeholder: "e.g. 14.0",
      expectedAnswer: "Expected annual compensation in Lakhs Per Annum (₹ LPA)",
      points: 20,
      category: "Compensation",
      required: true,
    },
    {
      id: "q-notice-period",
      prompt: "What is your official notice period?",
      type: "MCQ",
      options: [
        "Immediate Joiner (< 15 days / Serving Notice)",
        "30 Days",
        "60 Days",
        "90 Days (Standard official notice)",
      ],
      correctOptionIndex: 0,
      expectedAnswer: "Preferred: Immediate to 30 days joining window",
      points: 20,
      category: "Availability",
      required: true,
    },
    {
      id: "q-work-location",
      prompt: "Are you comfortable with the specified work location?",
      type: "MCQ",
      options: [
        "Yes, completely comfortable with the work location & hybrid schedule",
        "Yes, open to relocation",
        "Prefer 100% remote work only",
        "No, location is not feasible",
      ],
      correctOptionIndex: 0,
      expectedAnswer: "Candidate must be open to location requirements",
      points: 20,
      category: "Workplace & Relocation",
      required: true,
    },
    {
      id: "q-total-experience",
      prompt: "Total Experience",
      type: "MCQ",
      options: [
        "< 1 Year (Fresher / Entry Level)",
        "1 - 3 Years",
        "3 - 5 Years",
        "5+ Years (Mid to Senior)",
      ],
      correctOptionIndex: 1,
      placeholder: "e.g. 3 years 6 months in relevant industry role",
      expectedAnswer: "Relevant full-time professional experience",
      points: 20,
      category: "Experience",
      required: true,
    },
  ];
}

export function buildExperienceConfig(exp?: string): { options: string[]; correctOptionIndex: number; expectedAnswer: string } {
  const nums = (exp || "").match(/\d+/g)?.map(Number).filter((n) => !Number.isNaN(n)) || [];
  const minYears = nums.length > 0 ? Math.min(...nums) : 1;
  if (minYears >= 10) {
    return {
      options: ["1 - 3 Years", "3 - 5 Years", "5 - 10 Years", "10+ Years"],
      correctOptionIndex: 3,
      expectedAnswer: "10+ Years required for this role",
    };
  }
  if (minYears >= 5) {
    return {
      options: ["< 1 Year (Fresher / Entry Level)", "1 - 3 Years", "3 - 5 Years", "5+ Years (Mid to Senior)"],
      correctOptionIndex: 3,
      expectedAnswer: "5+ Years required for this role",
    };
  }
  if (minYears >= 3) {
    return {
      options: ["< 1 Year (Fresher / Entry Level)", "1 - 3 Years", "3 - 5 Years", "5+ Years (Mid to Senior)"],
      correctOptionIndex: 2,
      expectedAnswer: "3 - 5 Years required for this role",
    };
  }
  return {
    options: ["< 1 Year (Fresher / Entry Level)", "1 - 3 Years", "3 - 5 Years", "5+ Years (Mid to Senior)"],
    correctOptionIndex: 1,
    expectedAnswer: "1 - 3 Years relevant experience",
  };
}

export function buildRoleScreeningQuestions(job: {
  id: string;
  title: string;
  keywords?: string;
  experience?: string;
  compensationRange?: string;
}): ScreeningQuestion[] {
  const base = getStandardGlobalScreeningQuestions();
  const lpaMatches = (job.compensationRange || "").match(/\d+(?:\.\d+)?/g);
  const roleLpa = lpaMatches ? Math.max(...lpaMatches.map(Number).filter((n) => !Number.isNaN(n) && n > 0 && n < 500)) : undefined;
  const expCfg = buildExperienceConfig(job.experience);

  const synced = base.map((q) => {
    if (q.id === "q-expected-ctc" && roleLpa && Number.isFinite(roleLpa)) {
      return {
        ...q,
        placeholder: `e.g. ${roleLpa}`,
        maxExpectedValue: roleLpa,
        expectedAnswer: `Up to ₹${roleLpa} LPA (matching role budget)`,
      };
    }
    if (q.id === "q-total-experience") {
      return {
        ...q,
        options: expCfg.options,
        correctOptionIndex: expCfg.correctOptionIndex,
        expectedAnswer: expCfg.expectedAnswer,
      };
    }
    return q;
  });

  const skillText = job.keywords || job.title;
  const roleQuestion: ScreeningQuestion = {
    id: `q-role-${job.id}`,
    prompt: `Describe your hands-on production experience with ${skillText} for the ${job.title} role.`,
    type: "SHORT_ANSWER",
    options: [],
    placeholder: "Summarize key projects, scale, and ownership...",
    expectedAnswer: `Relevant hands-on experience in ${skillText} matching ${job.experience || "role"} requirements.`,
    points: 20,
    category: "Role Fit",
    required: true,
  };

  return [...synced, roleQuestion];
}

// Helper to read current screening deadline (configurable, default 3 days = 72 hours)
export function getScreeningDeadlineDays(): number {
  const saved = localStorage.getItem("bh_screening_expiry_days");
  if (saved && !Number.isNaN(Number(saved)) && Number(saved) > 0) {
    return Number(saved);
  }
  return 3;
}

export function getScreeningCutoffThreshold(jobId?: string): number {
  if (typeof window === "undefined") return 70;
  if (jobId && jobId !== "ALL") {
    try {
      const saved = localStorage.getItem(`bh_role_threshold_${jobId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.screeningScoreThreshold === "number" && parsed.screeningScoreThreshold > 0) {
          return parsed.screeningScoreThreshold;
        }
      }
    } catch {}
  }
  try {
    const globalVal = localStorage.getItem("bh_screening_cutoff_threshold");
    if (globalVal) {
      const num = Number(globalVal);
      if (!isNaN(num) && num > 0) return num;
    }
  } catch {}
  return 70; // Default from Brutally Score module
}

export function BrutallyScoreModule({ jobs, tenant, applications = [] }: BrutallyScoreModuleProps) {
  // ── 1. SECTION 1: ROLE-SPECIFIC THRESHOLDS STATE ──
  const [selectedJobId, setSelectedJobId] = useState<string>(() => {
    return jobs[0]?.id || "default";
  });

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobs[0] || {
    id: "default",
    title: "Software Developer",
    department: "Engineering",
    location: "Visakhapatnam (Hybrid)",
    experience: "1+ years",
    keywords: "TypeScript, React, Node.js, Distributed Systems",
    workplaceType: "HYBRID",
    status: "OPEN",
    applicantCount: 1,
    externalRef: "software-developer",
  };

  const [resumeThreshold, setResumeThreshold] = useState<number>(75);
  const [screeningThreshold, setScreeningThreshold] = useState<number>(70);
  const [screeningDeadlineDays, setScreeningDeadlineDays] = useState<number>(() => getScreeningDeadlineDays());
  const [autoShortlist, setAutoShortlist] = useState<boolean>(true);
  const [strictProctoring, setStrictProctoring] = useState<boolean>(true);
  const [roleNotice, setRoleNotice] = useState<string>("");

  // Load role thresholds when selected role changes
  useEffect(() => {
    const thresholdKey = `bh_role_threshold_${selectedJob.id}`;
    const savedThreshold = localStorage.getItem(thresholdKey);
    if (savedThreshold) {
      try {
        const parsed: RoleThresholdPolicy = JSON.parse(savedThreshold);
        setResumeThreshold(parsed.resumeScoreThreshold ?? 75);
        setScreeningThreshold(parsed.screeningScoreThreshold ?? 70);
        setScreeningDeadlineDays(parsed.screeningDeadlineDays ?? 3);
        setAutoShortlist(parsed.autoShortlistOnPass ?? true);
        setStrictProctoring(parsed.strictProctoring ?? true);
      } catch {
        // use defaults
      }
    } else {
      setResumeThreshold(75);
      setScreeningThreshold(70);
      setScreeningDeadlineDays(getScreeningDeadlineDays());
      setAutoShortlist(true);
      setStrictProctoring(true);
    }
  }, [selectedJob.id]);

  const dispatchToast = (message: string, type: "success" | "error" = "success") => {
    window.dispatchEvent(new CustomEvent("bh_admin_toast", { detail: { message, type } }));
  };

  const handleSaveRoleThresholds = () => {
    const policy: RoleThresholdPolicy = {
      jobId: selectedJob.id,
      jobTitle: selectedJob.title,
      resumeScoreThreshold: resumeThreshold,
      screeningScoreThreshold: screeningThreshold,
      screeningDeadlineDays,
      autoShortlistOnPass: autoShortlist,
      strictProctoring,
      lastUpdated: new Date().toISOString(),
    };
    localStorage.setItem(`bh_role_threshold_${selectedJob.id}`, JSON.stringify(policy));
    localStorage.setItem("bh_screening_cutoff_threshold", String(screeningThreshold));
    localStorage.setItem("bh_screening_expiry_days", String(screeningDeadlineDays));
    window.dispatchEvent(new Event("storage"));
    const msg = `Scoring policy saved for ${selectedJob.title} (${screeningThreshold}/100 cutoff).`;
    setRoleNotice(msg);
    dispatchToast(msg, "success");
    setTimeout(() => setRoleNotice(""), 3000);
  };

  // ── 2. SECTION 2: PER-ROLE SCREENING QUESTIONS STATE ──
  const [screeningQuestions, setScreeningQuestions] = useState<ScreeningQuestion[]>(() => {
    const roleKey = `bh_role_screening_questions_${selectedJob.id}`;
    const savedRole = localStorage.getItem(roleKey);
    if (savedRole) {
      try {
        const parsed = JSON.parse(savedRole);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return buildRoleScreeningQuestions(selectedJob);
  });

  const [questionsNotice, setQuestionsNotice] = useState<string>("");

  // Load or generate role-specific screening questions when selected role changes
  useEffect(() => {
    const roleKey = `bh_role_screening_questions_${selectedJob.id}`;
    const savedRole = localStorage.getItem(roleKey);
    let nextQuestions: ScreeningQuestion[];
    if (savedRole) {
      try {
        const parsed = JSON.parse(savedRole);
        nextQuestions = Array.isArray(parsed) && parsed.length > 0 ? parsed : buildRoleScreeningQuestions(selectedJob);
      } catch {
        nextQuestions = buildRoleScreeningQuestions(selectedJob);
      }
    } else {
      nextQuestions = buildRoleScreeningQuestions(selectedJob);
    }

    // Always keep Expected CTC & Total Experience synced to the role's configured budget & experience
    const roleLpa = extractMaxLpaFromRange((selectedJob as JobItem).compensationRange);
    const expCfg = buildExperienceConfig((selectedJob as JobItem).experience);
    nextQuestions = nextQuestions.map((q) => {
      if (q.id === "q-expected-ctc" && roleLpa !== undefined) {
        return {
          ...q,
          placeholder: `e.g. ${roleLpa}`,
          maxExpectedValue: roleLpa,
          expectedAnswer: `Up to ₹${roleLpa} LPA (matching role budget)`,
        };
      }
      if (q.id === "q-total-experience" && (selectedJob as JobItem).experience) {
        return {
          ...q,
          options: expCfg.options,
          correctOptionIndex: expCfg.correctOptionIndex,
          expectedAnswer: expCfg.expectedAnswer,
        };
      }
      return q;
    });

    setScreeningQuestions(nextQuestions);
    localStorage.setItem(roleKey, JSON.stringify(nextQuestions));
    localStorage.setItem("bh_global_screening_questions", JSON.stringify(nextQuestions));
  }, [selectedJob.id, (selectedJob as JobItem).compensationRange, (selectedJob as JobItem).experience]);

  const handleSaveScreeningQuestions = () => {
    const emptyPrompt = screeningQuestions.find((q) => !q.prompt.trim());
    if (emptyPrompt) {
      dispatchToast("Every screening question must have a prompt.", "error");
      return;
    }
    const invalidPoints = screeningQuestions.find((q) => Number(q.points) < 1);
    if (invalidPoints) {
      dispatchToast("Question points must be at least 1.", "error");
      return;
    }
    localStorage.setItem(`bh_role_screening_questions_${selectedJob.id}`, JSON.stringify(screeningQuestions));
    localStorage.setItem("bh_global_screening_questions", JSON.stringify(screeningQuestions));
    const msg = `Saved ${screeningQuestions.length} screening questions for ${selectedJob.title}.`;
    setQuestionsNotice(msg);
    dispatchToast(msg, "success");
    setTimeout(() => setQuestionsNotice(""), 3000);
  };

  const handleResetScreeningQuestions = () => {
    const synced = buildRoleScreeningQuestions(selectedJob);
    setScreeningQuestions(synced);
    localStorage.setItem(`bh_role_screening_questions_${selectedJob.id}`, JSON.stringify(synced));
    localStorage.setItem("bh_global_screening_questions", JSON.stringify(synced));
    const msg = `Generated JD-based screening questions for ${selectedJob.title}.`;
    setQuestionsNotice(msg);
    dispatchToast(msg, "success");
    setTimeout(() => setQuestionsNotice(""), 3000);
  };

  const persistQuestions = (updated: ScreeningQuestion[]) => {
    setScreeningQuestions(updated);
    localStorage.setItem(`bh_role_screening_questions_${selectedJob.id}`, JSON.stringify(updated));
    localStorage.setItem("bh_global_screening_questions", JSON.stringify(updated));
  };

  const handleAddScreeningQuestion = () => {
    const newQ: ScreeningQuestion = {
      id: `q-custom-${Date.now()}`,
      prompt: "New Candidate Question",
      type: "SHORT_ANSWER",
      options: [],
      placeholder: "Enter placeholder text...",
      expectedAnswer: "Candidate response details",
      points: 20,
      category: "General",
      required: true,
    };
    persistQuestions([...screeningQuestions, newQ]);
  };

  const handleDeleteScreeningQuestion = (id: string) => {
    persistQuestions(screeningQuestions.filter((q) => q.id !== id));
  };

  const handleUpdateScreeningQuestion = (id: string, updates: Partial<ScreeningQuestion>) => {
    persistQuestions(
      screeningQuestions.map((q) => {
        if (q.id !== id) return q;
        const next = { ...q, ...updates };
        if (typeof updates.correctOptionIndex === "number" && next.options[updates.correctOptionIndex]) {
          next.expectedAnswer = next.options[updates.correctOptionIndex];
        }
        return next;
      }),
    );
  };

  const handleUpdateOption = (questionId: string, optionIndex: number, newValue: string) => {
    persistQuestions(
      screeningQuestions.map((q) => {
        if (q.id === questionId) {
          const nextOpts = [...q.options];
          nextOpts[optionIndex] = newValue;
          const expectedAnswer = q.correctOptionIndex === optionIndex ? newValue : q.expectedAnswer;
          return { ...q, options: nextOpts, expectedAnswer };
        }
        return q;
      }),
    );
  };

  const handleAddOption = (questionId: string) => {
    persistQuestions(
      screeningQuestions.map((q) => {
        if (q.id === questionId) {
          return { ...q, options: [...q.options, `New Option ${q.options.length + 1}`] };
        }
        return q;
      }),
    );
  };

  const handleRemoveOption = (questionId: string, optIdx: number) => {
    persistQuestions(
      screeningQuestions.map((q) => {
        if (q.id === questionId) {
          return { ...q, options: q.options.filter((_, i) => i !== optIdx) };
        }
        return q;
      }),
    );
  };

  const totalPoints = screeningQuestions.reduce((sum, q) => sum + (q.points || 0), 0);

  return (
    <div className="space-y-8">
      {/* ── MODULE HEADER WITH TOP ROLE SELECTOR ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">
            Talentra Score
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            Configure per-role cutoffs and JD-based screening questions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            id="role-select"
            value={selectedJob.id}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="rounded-xl border border-line bg-white px-3.5 py-2 text-xs font-bold text-ink shadow-xs focus:border-brand focus:outline-none cursor-pointer min-w-[240px]"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
                {(j as JobItem).experience ? ` • ${j.experience}` : ""}
                {(j as JobItem).compensationRange ? ` (${(j as JobItem).compensationRange})` : ""}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const msg = `Rescored ${applications.length} applications against ${resumeThreshold} threshold.`;
              setRoleNotice(msg);
              dispatchToast(msg, "success");
              setTimeout(() => setRoleNotice(""), 3000);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:border-brand hover:text-brand transition-colors shadow-xs cursor-pointer"
          >
            <span>↻</span>
            <span>Rescore all</span>
          </button>
        </div>
      </div>

      {/* ── SECTION 1: CLEAN SCORING & CUTOFF POLICY ── */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Scoring &amp; Cutoff — {selectedJob.title}
            </h2>
            <p className="text-xs text-ink-muted">
              Set minimum resume and screening test scores for this role.
            </p>
          </div>
          <span className="text-xs font-semibold text-ink-muted">
            {selectedJob.experience || "Standard Experience"}
            {(selectedJob as JobItem).compensationRange ? ` • ${(selectedJob as JobItem).compensationRange}` : ""}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2 rounded-xl border border-line-soft bg-canvas/40 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Resume Review Threshold</span>
              <span className="rounded-lg bg-white border border-line px-2.5 py-0.5 text-xs font-bold text-ink">
                {resumeThreshold} / 100
              </span>
            </div>
            <input
              type="range"
              min="40"
              max="95"
              step="1"
              value={resumeThreshold}
              onChange={(e) => setResumeThreshold(Number(e.target.value))}
              className="w-full accent-brand cursor-pointer"
            />
            <p className="text-[11px] text-ink-muted">
              Applications below this score are flagged for human review.
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-line-soft bg-canvas/40 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Screening Test Pass Cutoff</span>
              <span className="rounded-lg bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-bold text-teal-800">
                {screeningThreshold} / 100
              </span>
            </div>
            <input
              type="range"
              min="40"
              max="95"
              step="1"
              value={screeningThreshold}
              onChange={(e) => setScreeningThreshold(Number(e.target.value))}
              className="w-full accent-teal-600 cursor-pointer"
            />
            <p className="text-[11px] text-ink-muted">
              Minimum screening score required to advance to assessments &amp; interviews.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <span className="text-ink-muted font-medium">Deadline:</span>
              <select
                value={screeningDeadlineDays}
                onChange={(e) => setScreeningDeadlineDays(Number(e.target.value))}
                className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink"
              >
                <option value={1}>1 Day</option>
                <option value={2}>2 Days</option>
                <option value={3}>3 Days</option>
                <option value={5}>5 Days</option>
                <option value={7}>7 Days</option>
              </select>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoShortlist}
                onChange={(e) => setAutoShortlist(e.target.checked)}
                className="h-4 w-4 rounded border-line text-brand focus:ring-brand cursor-pointer"
              />
              <span className="font-semibold text-ink">Auto-advance on pass</span>
            </label>
          </div>

          <Button variant="primary" onClick={handleSaveRoleThresholds} className="text-xs font-bold">
            Save Scoring Policy
          </Button>
        </div>
      </Card>

      {/* ────────────────────────────────────────────────────────── */}
      {/* SECTION 2: SCREENING QUESTIONS                             */}
      {/* ────────────────────────────────────────────────────────── */}
      <section className="space-y-4 pt-4 border-t border-line">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-ink">Candidate Screening Questions</h2>
            <p className="text-xs text-ink-muted">
              Universal candidate eligibility &amp; compensation questions (editable below).
            </p>
          </div>

          <div className="flex items-center gap-2">
            {questionsNotice && (
              <span className="flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                <Check size={13} />
                {questionsNotice}
              </span>
            )}
            <Button
              variant="ghost"
              onClick={handleResetScreeningQuestions}
              className="flex items-center gap-1.5 text-xs font-semibold"
              title="Reset to default screening questions list"
            >
              <Sparkle size={13} className="text-brand" />
              <span>Reset to Standard 5 Questions</span>
            </Button>
            <Button
              variant="ghost"
              onClick={handleAddScreeningQuestion}
              className="flex items-center gap-1.5 text-xs font-semibold"
            >
              <Plus size={14} />
              <span>Add Question</span>
            </Button>
            <Button
              variant="primary"
              onClick={handleSaveScreeningQuestions}
              className="flex items-center gap-1.5 text-xs font-bold"
            >
              <Check size={14} />
              <span>Save Screening Questions</span>
            </Button>
          </div>
        </div>

        {/* Screening Questions List */}
        <div className="space-y-4">
          {screeningQuestions.map((q, index) => (
            <Card key={q.id} className="p-4 sm:p-5 border-line hover:border-line-2 transition-all">
              {/* Question Header */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-600 text-xs font-bold text-white">
                    #{index + 1}
                  </span>
                  <select
                    value={q.type}
                    onChange={(e) =>
                      handleUpdateScreeningQuestion(q.id, {
                        type: e.target.value as ScreeningQuestionType,
                        options:
                          e.target.value === "MCQ" && q.options.length === 0
                            ? ["Option 1", "Option 2", "Option 3", "Option 4"]
                            : q.options,
                      })
                    }
                    className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink"
                  >
                    <option value="NUMBER">Number / Currency (₹ LPA)</option>
                    <option value="MCQ">Multiple Choice (Dropdown / Radio)</option>
                    <option value="SHORT_ANSWER">Short Text Answer</option>
                    <option value="YES_NO">Yes / No Radio</option>
                  </select>

                  <input
                    type="text"
                    value={q.category || "General"}
                    onChange={(e) => handleUpdateScreeningQuestion(q.id, { category: e.target.value })}
                    placeholder="Category"
                    className="rounded-md border border-line-soft bg-canvas px-2 py-0.5 text-[11px] font-semibold text-ink-2 w-28 focus:border-brand focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-3 text-xs">
                  <div className="flex items-center gap-1">
                    <span className="text-ink-muted text-[11px]">Weight / Points:</span>
                    <input
                      type="number"
                      min="5"
                      max="100"
                      step="5"
                      value={q.points}
                      onChange={(e) =>
                        handleUpdateScreeningQuestion(q.id, { points: Number(e.target.value) })
                      }
                      className="w-14 rounded-lg border border-line bg-canvas px-2 py-1 text-xs font-bold text-teal-800 text-center"
                    />
                  </div>

                  <label className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={q.required ?? true}
                      onChange={(e) =>
                        handleUpdateScreeningQuestion(q.id, { required: e.target.checked })
                      }
                      className="rounded border-line text-brand focus:ring-brand h-3.5 w-3.5"
                    />
                    <span>Required</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => handleDeleteScreeningQuestion(q.id)}
                    className="text-ink-muted hover:text-rose-600 p-1 transition-colors"
                    title="Delete question"
                  >
                    <Trash size={14} />
                  </button>
                </div>
              </div>

              {/* Editable Question Prompt */}
              <div className="mt-3 space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                  Question Prompt (Directly Editable)
                </label>
                <input
                  type="text"
                  value={q.prompt}
                  onChange={(e) => handleUpdateScreeningQuestion(q.id, { prompt: e.target.value })}
                  placeholder="e.g. Current CTC (₹ LPA)"
                  className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-bold text-ink focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                />
              </div>

              {/* Number / Currency Preview, Expected Answer & Max Cap */}
              {q.type === "NUMBER" && (() => {
                const isCurrentCtc = q.id === "q-current-ctc" || q.prompt.toLowerCase().includes("current ctc");
                return (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                      Candidate Input Format / Placeholder
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={q.placeholder || ""}
                        onChange={(e) =>
                          handleUpdateScreeningQuestion(q.id, { placeholder: e.target.value })
                        }
                        placeholder="Placeholder (e.g. 8.5)"
                        className="w-40 rounded-lg border border-line bg-canvas/60 px-3 py-1.5 text-xs text-ink font-mono focus:border-brand focus:outline-none"
                      />
                      <span className="text-xs font-semibold text-ink-muted">₹ LPA</span>
                    </div>
                  </div>
                  {isCurrentCtc ? (
                    <div className="sm:col-span-2 flex items-center rounded-xl border border-line bg-canvas/50 px-3.5 py-2 text-xs text-ink-muted">
                      Informational compensation field — no max cap or ideal answer grading applied.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                          Expected / Ideal Answer
                        </label>
                        <input
                          type="text"
                          value={q.expectedAnswer || ""}
                          onChange={(e) =>
                            handleUpdateScreeningQuestion(q.id, { expectedAnswer: e.target.value })
                          }
                          placeholder="e.g. 8 - 14 LPA"
                          className="w-full rounded-lg border border-line bg-white px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                          Max Allowed Cap (Optional)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={q.maxExpectedValue ?? ""}
                            onChange={(e) => {
                              const raw = e.target.value;
                              handleUpdateScreeningQuestion(q.id, {
                                maxExpectedValue: raw === "" ? undefined : Number(raw),
                              });
                            }}
                            placeholder="e.g. 14"
                            className="w-32 rounded-lg border border-line bg-white px-3 py-1.5 text-xs text-ink font-mono focus:border-brand focus:outline-none"
                          />
                          <span className="text-[11px] font-semibold text-ink-muted">
                            {q.maxExpectedValue !== undefined
                              ? `≤ ${q.maxExpectedValue} Pass · > ${q.maxExpectedValue} Hold`
                              : "No cap"}
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
                );
              })()}

              {/* Short Answer & Ideal Answer Editor */}
              {q.type === "SHORT_ANSWER" && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                      Candidate Placeholder
                    </label>
                    <input
                      type="text"
                      value={q.placeholder || ""}
                      onChange={(e) =>
                        handleUpdateScreeningQuestion(q.id, { placeholder: e.target.value })
                      }
                      placeholder="e.g. 3 years 6 months in relevant software development"
                      className="w-full rounded-lg border border-line bg-canvas/60 px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                      Expected / Ideal Answer (Editable)
                    </label>
                    <input
                      type="text"
                      value={q.expectedAnswer || ""}
                      onChange={(e) =>
                        handleUpdateScreeningQuestion(q.id, { expectedAnswer: e.target.value })
                      }
                      placeholder="Enter expected answer criteria..."
                      className="w-full rounded-lg border border-line bg-white px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Yes / No Preferred Answer Editor */}
              {q.type === "YES_NO" && (
                <div className="mt-3 space-y-1.5">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                    Preferred / Expected Answer (Click to select)
                  </label>
                  <div className="flex items-center gap-2">
                    {["Yes", "No"].map((choice) => {
                      const active = (q.expectedAnswer || "Yes").toLowerCase() === choice.toLowerCase();
                      return (
                        <button
                          key={choice}
                          type="button"
                          onClick={() => handleUpdateScreeningQuestion(q.id, { expectedAnswer: choice })}
                          className={`rounded-lg border px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                              : "border-line bg-white text-ink-muted hover:bg-canvas"
                          }`}
                        >
                          {active ? "✓ " : ""}{choice}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Multiple Choice Options Editor */}
              {q.type === "MCQ" && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                      Options & Preferred Response (Click circle to set preferred answer)
                    </label>
                    <button
                      type="button"
                      onClick={() => handleAddOption(q.id)}
                      className="text-[11px] font-semibold text-brand hover:underline flex items-center gap-1"
                    >
                      <Plus size={11} />
                      <span>Add Option</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = q.correctOptionIndex === optIdx;

                      return (
                        <div
                          key={optIdx}
                          className={`flex items-center gap-2 rounded-xl border p-2 text-xs transition-colors ${
                            isCorrect
                              ? "border-emerald-300 bg-emerald-50/70"
                              : "border-line bg-canvas/40 hover:bg-canvas"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScreeningQuestion(q.id, { correctOptionIndex: optIdx })
                            }
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold transition-all ${
                              isCorrect
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-line-2 bg-surface text-ink-muted hover:border-brand"
                            }`}
                            title={isCorrect ? "Preferred Option" : "Click to set as preferred"}
                          >
                            {isCorrect ? "✓" : String.fromCharCode(65 + optIdx)}
                          </button>
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => handleUpdateOption(q.id, optIdx, e.target.value)}
                            className="flex-1 rounded-lg border border-line/80 bg-white px-2.5 py-1 text-xs text-ink font-medium focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                            placeholder={`Edit Option ${String.fromCharCode(65 + optIdx)}`}
                          />
                          {q.options.length > 2 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveOption(q.id, optIdx)}
                              className="text-ink-muted hover:text-rose-600 p-0.5"
                              title="Remove option"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>

        {/* Global Save Footer */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-line bg-surface p-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-ink">
              {screeningQuestions.length} Global Screening Questions Configured
            </span>
            <span className="text-ink-muted">• Asked to all candidates during the screening stage</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={handleResetScreeningQuestions} className="text-xs">
              <Sparkle size={13} className="text-brand" />
              <span>Reset Standard Questions</span>
            </Button>
            <Button variant="primary" onClick={handleSaveScreeningQuestions} className="text-xs">
              <Check size={13} />
              <span>Save Screening Questions</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
