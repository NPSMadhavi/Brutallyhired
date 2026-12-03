import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Check, Eye, File, Mail, Search, X } from "@/components/ui/icons";

export interface OnboardingTaskItem {
  id: string;
  title: string;
  description: string;
  category: "DOCUMENTS" | "FINANCE" | "LEGAL" | "IT_SETUP" | "ORIENTATION";
  status: "PENDING" | "SUBMITTED" | "VERIFIED" | "REJECTED";
  required: boolean;
  submittedFile?: string;
  submittedAt?: string;
  verifiedAt?: string;
  reviewerNote?: string;
}

export interface NewHireRecord {
  id: string;
  candidateId: string;
  name: string;
  email: string;
  phone: string;
  jobTitle: string;
  department: string;
  startDate: string;
  location: string;
  assignedBuddy: string;
  status: "IN_PROGRESS" | "DOCS_PENDING" | "READY_FOR_DAY_1" | "COMPLETED";
  itHardware: {
    laptopModel: string;
    corporateEmail: string;
    slackInvited: boolean;
    githubProvisioned: boolean;
    laptopShipped: boolean;
    trackingNumber: string;
  };
  orientationNotes: string;
  tasks: OnboardingTaskItem[];
}

interface ApplicationItem {
  id: string;
  candidateName?: string;
  email: string;
  phone?: string;
  city?: string;
  experience?: string;
  jobTitle: string;
  department?: string;
  stage: string;
  score: number;
  submittedAt: string;
  notes?: string;
}

interface JobItem {
  id: string;
  title: string;
  department?: string;
  location?: string;
  experience?: string;
  keywords?: string;
  workplaceType?: string;
  status: string;
  applicantCount: number;
  externalRef: string;
}

interface OnboardingModuleProps {
  applications: ApplicationItem[];
  jobs: JobItem[];
  tenant: { slug: string; name: string };
  onNavigateToOffers?: () => void;
}

interface StoredOffer {
  id: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  department?: string;
  annualCtc?: string;
  joiningDate?: string;
  workLocation?: string;
  referenceNo?: string;
  status: string;
  signedAt?: string;
  signedName?: string;
}

interface OnboardedCandidateRow {
  id: string;
  name: string;
  email: string;
  jobTitle: string;
  department: string;
  annualCtc: string;
  joiningDate: string;
  workLocation: string;
  referenceNo: string;
  signedAt: string;
  signedName: string;
  sourceLabel: string;
}

export function OnboardingModule({
  applications,
  onNavigateToOffers,
}: OnboardingModuleProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState<OnboardedCandidateRow | null>(null);

  const onboardedCandidates = useMemo<OnboardedCandidateRow[]>(() => {
    let storedOffers: StoredOffer[] = [];
    try {
      const raw = localStorage.getItem("bh_offers_list");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) storedOffers = parsed;
      }
    } catch {
      storedOffers = [];
    }

    const signedOffers = storedOffers.filter(
      (o) => o.status === "ACCEPTED" || Boolean(o.signedAt)
    );

    const rowsByKey = new Map<string, OnboardedCandidateRow>();

    for (const o of signedOffers) {
      const key = o.candidateId || o.candidateEmail.toLowerCase();
      rowsByKey.set(key, {
        id: o.id || key,
        name: o.candidateName || o.candidateEmail.split("@")[0] || o.candidateEmail,
        email: o.candidateEmail,
        jobTitle: o.jobTitle || "Role",
        department: o.department || "Technology",
        annualCtc: o.annualCtc ? `S$ ${o.annualCtc}` : "—",
        joiningDate: o.joiningDate || "—",
        workLocation: o.workLocation || "—",
        referenceNo: o.referenceNo || "—",
        signedAt: o.signedAt || "Signed",
        signedName: o.signedName || o.candidateName || "Candidate",
        sourceLabel: "Offer Signed & Submitted",
      });
    }

    for (const app of applications) {
      if (app.stage !== "HIRED" && app.stage !== "ONBOARDING") continue;
      const key = app.id || app.email.toLowerCase();
      if (rowsByKey.has(key) || rowsByKey.has(app.email.toLowerCase())) continue;

      rowsByKey.set(key, {
        id: app.id,
        name: app.candidateName || app.email.split("@")[0] || app.email,
        email: app.email,
        jobTitle: app.jobTitle || "Role",
        department: app.department || "Technology",
        annualCtc: "—",
        joiningDate: "—",
        workLocation: app.city || "—",
        referenceNo: "—",
        signedAt: app.submittedAt || "Verified",
        signedName: app.candidateName || app.email.split("@")[0] || app.email,
        sourceLabel: "Onboarded",
      });
    }

    return Array.from(rowsByKey.values());
  }, [applications]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return onboardedCandidates;
    return onboardedCandidates.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.jobTitle.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q)
    );
  }, [onboardedCandidates, searchQuery]);

  return (
    <div className="space-y-6">
      {!selectedCandidate ? (
        <>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Onboarded Candidates
          </h1>
          <p className="text-sm text-ink-muted">
            Candidates whose offer letter has been signed and submitted via email or candidate portal.
          </p>
        </div>

        {onNavigateToOffers && (
          <Button
            variant="ghost"
            onClick={onNavigateToOffers}
            className="text-xs font-semibold flex items-center gap-1.5 border border-line self-start sm:self-auto"
          >
            <File size={14} />
            <span>View Offers</span>
          </Button>
        )}
      </div>

      {/* Onboarded Candidates List */}
      <Card className="p-5 space-y-4 border-line">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-ink">
              Signed &amp; Onboarded List
            </h3>
            <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[11px] font-bold">
              {filteredCandidates.length} Onboarded
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search size={13} className="absolute left-2.5 top-2.5 text-ink-muted" />
            <input
              type="text"
              placeholder="Search candidate, email, or role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface pl-8 pr-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        {filteredCandidates.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-ink">No onboarded candidates yet</p>
            <p className="text-xs text-ink-muted">
              Once a candidate signs and submits their offer letter, they will automatically appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-canvas/60 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="py-2.5 px-3">Candidate</th>
                  <th className="py-2.5 px-3">Role &amp; Dept</th>
                  <th className="py-2.5 px-3">Annual CTC</th>
                  <th className="py-2.5 px-3">Joining Date</th>
                  <th className="py-2.5 px-3">Offer Sign Status</th>
                  <th className="py-2.5 px-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {filteredCandidates.map((cand) => (
                  <tr key={cand.id} className="hover:bg-canvas/40 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white font-bold text-xs">
                          {(cand.name || cand.email)[0]?.toUpperCase()}
                        </span>
                        <div>
                          <strong className="block font-semibold text-ink text-xs">{cand.name}</strong>
                          <span className="text-[11px] text-ink-muted flex items-center gap-1">
                            <Mail size={10} /> {cand.email}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <strong className="font-semibold text-ink block text-xs">{cand.jobTitle}</strong>
                      <span className="text-[11px] text-ink-muted">{cand.department}</span>
                    </td>

                    <td className="py-3 px-3 font-semibold text-ink">
                      {cand.annualCtc}
                    </td>

                    <td className="py-3 px-3 text-ink">
                      {cand.joiningDate}
                    </td>

                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold border border-emerald-300">
                        <Check size={11} /> {cand.sourceLabel} ({cand.signedAt})
                      </span>
                    </td>

                    <td className="py-3 px-3 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedCandidate(cand)}
                        aria-label={`View ${cand.name}`}
                        title="View"
                        className="!h-8 !w-8 !min-h-0 !px-0 border border-line"
                      >
                        <Eye size={15} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
        </>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedCandidate(null)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-ink transition-colors cursor-pointer"
              title="Go back"
              aria-label="Go back"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </button>
            <div className="min-w-0 space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-ink">{selectedCandidate.name}</h1>
              <p className="text-xs text-ink-muted">{selectedCandidate.email}</p>
            </div>
          </div>

          <Card className="max-w-2xl p-6 space-y-5 border-line">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Role</span>
                <strong className="text-ink">{selectedCandidate.jobTitle}</strong>
              </div>
              <div className="rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Department</span>
                <strong className="text-ink">{selectedCandidate.department}</strong>
              </div>
              <div className="rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Annual CTC</span>
                <strong className="text-ink">{selectedCandidate.annualCtc}</strong>
              </div>
              <div className="rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Joining Date</span>
                <strong className="text-ink">{selectedCandidate.joiningDate}</strong>
              </div>
              <div className="rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Signed By</span>
                <strong className="text-ink">{selectedCandidate.signedName}</strong>
              </div>
              <div className="rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Signed On</span>
                <strong className="text-ink">{selectedCandidate.signedAt}</strong>
              </div>
              <div className="col-span-2 rounded-lg bg-canvas/60 p-2.5 border border-line/60">
                <span className="text-[10px] font-semibold text-ink-muted uppercase block">Work Location / Ref</span>
                <strong className="text-ink">
                  {selectedCandidate.workLocation} • Ref: {selectedCandidate.referenceNo}
                </strong>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-line">
              <Button variant="primary" onClick={() => setSelectedCandidate(null)} className="text-xs font-semibold">
                Back to List
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
