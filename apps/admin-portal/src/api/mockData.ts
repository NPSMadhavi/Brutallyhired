export interface AdminJob {
  id: string;
  externalRef: string;
  title: string;
  department: string;
  location: string;
  workplaceType: "REMOTE" | "HYBRID" | "ONSITE";
  status: "OPEN" | "DRAFT" | "CLOSED";
  description: string;
  updatedAt: string;
  _count?: { applications: number };
}

export interface AdminApplication {
  id: string;
  stage: string;
  jobId: string;
  job: { title: string; department?: string | null };
  user: { email: string; displayName?: string | null };
  submittedAt: string | null;
  scores: Array<{
    id: string;
    total: number;
    hardScore?: number;
    preferredScore?: number;
    notes?: string;
  }>;
  recruiterUserId?: string | null;
}

export interface AdminInterview {
  id: string;
  roundName: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  scheduledAt: string;
  durationMinutes: number;
  interviewerName: string;
  status: "AWAITING_BOOKING" | "SCHEDULED" | "COMPLETED" | "CANCELLED";
}

export interface AdminStaff {
  id: string;
  role: "ADMIN" | "RECRUITER" | "INTERVIEWER";
  title: string | null;
  user: { email: string; displayName: string | null };
  createdAt: string;
}
