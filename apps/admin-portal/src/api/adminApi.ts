import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, tp } from "@/lib/api";
import type {
  AdminApplication,
  AdminInterview,
  AdminJob,
  AdminStaff,
} from "./mockData";

type AdminJobRecord = Omit<AdminJob, "description" | "updatedAt" | "department" | "workplaceType"> & {
  summary: string;
  experienceText: string | null;
  employmentType: string;
  department: string | null;
  workplaceType: AdminJob["workplaceType"] | null;
  updatedAt: string;
};

function mapJob(job: AdminJobRecord): AdminJob {
  return {
    ...job,
    department: job.department || "",
    workplaceType: job.workplaceType || "HYBRID",
    description: job.summary,
  };
}

export function useAdminJobs(slug: string) {
  return useQuery<{ items: AdminJob[] }>({
    queryKey: ["admin", slug, "jobs"],
    queryFn: async () => {
      const response = await api<{ items: AdminJobRecord[] }>(tp(slug, "/admin/jobs"));
      return { items: response.items.map(mapJob) };
    },
  });
}

export function useAdminApplications(slug: string, stage?: string) {
  return useQuery<{ items: AdminApplication[] }>({
    queryKey: ["admin", slug, "applications", stage],
    queryFn: async () => {
      const query = stage && stage !== "ALL" ? `?${new URLSearchParams({ stage })}` : "";
      return api<{ items: AdminApplication[] }>(tp(slug, `/admin/applications${query}`));
    },
  });
}

export function useAdminInterviews(slug: string) {
  return useQuery<{ items: AdminInterview[] }>({
    queryKey: ["admin", slug, "interviews"],
    queryFn: () => api<{ items: AdminInterview[] }>(tp(slug, "/admin/interviews")),
  });
}

export function useAdminStaff(slug: string) {
  return useQuery<{ items: AdminStaff[] }>({
    queryKey: ["admin", slug, "staff"],
    queryFn: () => api<{ items: AdminStaff[] }>(tp(slug, "/admin/staff")),
  });
}

export function useInviteStaff(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (member: { email: string; role: "ADMIN" | "RECRUITER" | "INTERVIEWER"; title?: string }) =>
      api(tp(slug, "/admin/staff"), { json: member }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", slug, "staff"] });
    },
  });
}

export function useChangeApplicationStage(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, stage, note }: { id: string; stage: string; note?: string }) =>
      api(tp(slug, `/admin/applications/${encodeURIComponent(id)}/stage`), {
        json: { stage, note },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", slug, "applications"] });
    },
  });
}

type AdminJobDraft = Pick<AdminJob, "title" | "department" | "location" | "workplaceType" | "description"> & {
  experience?: string;
};

export function useCreateJob(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobData: AdminJobDraft) => {
      const externalRef = `${jobData.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "job"}-${Date.now()}`;
      return api(tp(slug, "/admin/jobs"), {
        json: {
          externalRef,
          title: jobData.title,
          department: jobData.department || undefined,
          location: jobData.location,
          employmentType: "FULL_TIME",
          workplaceType: jobData.workplaceType,
          experienceText: jobData.experience || undefined,
          summary: jobData.description,
          status: "OPEN",
          requirements: [],
          questions: [],
        },
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", slug, "jobs"] });
    },
  });
}
