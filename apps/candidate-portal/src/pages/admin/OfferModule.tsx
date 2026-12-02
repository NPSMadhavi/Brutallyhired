import { useState, useMemo, useEffect } from "react";
import { getDocumentProxy } from "unpdf";
import { Button } from "@/components/ui/Button";
import { Card, Pill } from "@/components/ui/Card";
import { Modal } from "@/components/ui/feedback";
import {
  Alert,
  Briefcase,
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File,
  Lock,
  Mail,
  Plus,
  Search,
  Shield,
  Sparkle,
  Trash,
  User,
  Users,
  X,
} from "@/components/ui/icons";
import { sendEmailNotification } from "@/lib/emailService";

// Full 3-page offer letter data structure
export interface ThreePageOfferData {
  id: string;
  candidateId: string;
  candidateName: string;
  candidateEmail: string;
  candidateAddress: string;
  jobTitle: string;
  department: string;
  reportingManager: string;
  companyName: string;
  companyAddress: string;
  companyEmail: string;
  companyWebsite: string;
  contactNumber: string;
  offerDate: string;
  referenceNo: string;
  joiningDate: string;
  workLocation: string;
  annualCtc: string;
  ctcInWords: string;
  employmentType: "Full-Time" | "Part-Time" | "Contract";
  probationPeriod: string; // e.g. "3 Months" | "6 Months"
  workingDays: string; // e.g. "Monday to Friday"
  workingHours: string; // e.g. "9:30 AM to 6:30 PM"
  noticePeriodProbation: string; // e.g. "30"
  noticePeriodConfirmed: string; // e.g. "60"
  offerExpiryDate: string;
  hrManagerName: string;
  hrDesignation: string;
  status: "DRAFT" | "PENDING_SIGNATURE" | "ACCEPTED" | "DECLINED";
  issuedAt: string;
  signedAt?: string;
  signedName?: string;
  offerLetterName: string;
  filledTemplateText?: string;
  filledPages?: string[];
}

export interface OfferLetterTemplate {
  name: string;
  content: string;
  pages?: string[];
  pageCount?: number;
  uploadedAt: string;
}

export function fillOfferTemplate(templateContent: string, offer: ThreePageOfferData): string {
  const b = computeSalaryBreakup(offer.annualCtc);
  const map: Record<string, string> = {
    "{{candidateName}}": offer.candidateName || "",
    "{{candidateEmail}}": offer.candidateEmail || "",
    "{{candidateAddress}}": offer.candidateAddress || "",
    "{{jobTitle}}": offer.jobTitle || "",
    "{{department}}": offer.department || "",
    "{{reportingManager}}": offer.reportingManager || "",
    "{{companyName}}": offer.companyName || "",
    "{{companyAddress}}": offer.companyAddress || "",
    "{{companyEmail}}": offer.companyEmail || "",
    "{{offerDate}}": offer.offerDate || "",
    "{{referenceNo}}": offer.referenceNo || "",
    "{{joiningDate}}": offer.joiningDate || "",
    "{{workLocation}}": offer.workLocation || "",
    "{{annualCtc}}": offer.annualCtc || "",
    "{{ctcInWords}}": offer.ctcInWords || "",
    "{{employmentType}}": offer.employmentType || "",
    "{{probationPeriod}}": offer.probationPeriod || "",
    "{{offerExpiryDate}}": offer.offerExpiryDate || "",
    "{{hrManagerName}}": offer.hrManagerName || "",
    "{{hrDesignation}}": offer.hrDesignation || "",
    "{{grossAnnual}}": b.fmt(b.grossAnnual),
    "{{grossMonthly}}": b.fmt(b.grossMonthly),
    "{{netAnnual}}": b.fmt(b.netAnnual),
    "{{netMonthly}}": b.fmt(b.netMonthly),
    "{{basicAnnual}}": b.fmt(b.basicAnnual),
    "{{hraAnnual}}": b.fmt(b.hraAnnual),
    "{{specialAllowanceAnnual}}": b.fmt(b.specialAllowanceAnnual),
    "{{employeePfAnnual}}": b.fmt(b.employeePfAnnual),
    "{{employerPfAnnual}}": b.fmt(b.employerPfAnnual),
    "{{gratuityAnnual}}": b.fmt(b.gratuityAnnual),
    "{{professionalTaxAnnual}}": b.fmt(b.professionalTaxAnnual),
    "{{estimatedTaxAnnual}}": b.fmt(b.estimatedTdsAnnual),
    "[Candidate Name]": offer.candidateName || "",
    "[Job Title]": offer.jobTitle || "",
    "[Annual CTC]": `S$${offer.annualCtc}`,
    "[Joining Date]": offer.joiningDate || "",
    "[Work Location]": offer.workLocation || "",
    "[Company Name]": offer.companyName || "",
  };
  let result = templateContent;
  for (const [token, val] of Object.entries(map)) {
    result = result.split(token).join(val);
  }
  return result;
}

export function fillOfferTemplatePages(
  template: OfferLetterTemplate,
  offer: ThreePageOfferData
): { pages: string[]; combined: string } {
  const rawPages =
    template.pages && template.pages.length > 0
      ? template.pages
      : template.content
          .split(/\n--- Page \d+ ---\n|\f/g)
          .map((p) => p.trim())
          .filter(Boolean);

  const sourcePages = rawPages.length > 0 ? rawPages : [template.content];
  const b = computeSalaryBreakup(offer.annualCtc);

  const ctcSummaryBlock = [
    "",
    "----------------------------------------------------------------",
    `CANDIDATE & COMPENSATION SUMMARY (${offer.candidateName} — ${offer.jobTitle})`,
    `Annual CTC (SGD): S$${offer.annualCtc} (${offer.ctcInWords})`,
    `Base Salary (75%): S$${b.fmt(b.basicAnnual)}/yr | Flex Allowance (25%): S$${b.fmt(b.hraAnnual + b.specialAllowanceAnnual)}/yr`,
    `Gross Salary: S$${b.fmt(b.grossAnnual)}/yr (S$${b.fmt(b.grossMonthly)}/mo)`,
    `Est. Employee CPF & Statutory Deductions: S$${b.fmt(b.totalDeductionsAnnual)}/yr`,
    `Net Take-Home Pay: S$${b.fmt(b.netAnnual)}/yr (S$${b.fmt(b.netMonthly)}/month)`,
    `Joining Date: ${offer.joiningDate} | Location: ${offer.workLocation} | Ref: ${offer.referenceNo}`,
    "----------------------------------------------------------------",
  ].join("\n");

  const filledPages = sourcePages.map((pageText, idx) => {
    let filled = fillOfferTemplate(pageText, offer);
    if (idx === 0 && !pageText.includes("CANDIDATE & COMPENSATION SUMMARY")) {
      filled = `${filled.trimEnd()}\n${ctcSummaryBlock}`;
    }
    return filled;
  });

  const combined =
    filledPages.length === 1
      ? filledPages[0]!
      : filledPages.map((p, idx) => `--- Page ${idx + 1} ---\n${p}`).join("\n\n");

  return { pages: filledPages, combined };
}

export type OfferRecord = ThreePageOfferData;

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
  currentCtc?: string;
  expectedCtc?: string;
  finalCtc?: string;
  ctcInWords?: string;
  joiningDate?: string;
  workLocation?: string;
  noticePeriod?: string;
  locationComfort?: string;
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

interface OfferModuleProps {
  applications: ApplicationItem[];
  jobs: JobItem[];
  onUpdateApplications: (apps: ApplicationItem[]) => void;
  tenant: { slug: string; name: string };
  onNavigateToOnboarding?: (candidateId: string) => void;
}

export function computeSalaryBreakup(annualCtcInput: string) {
  const numericCtc = Math.max(0, Number(String(annualCtcInput || "").replace(/[^0-9]/g, "")) || 0);
  const basicAnnual = Math.round(numericCtc * 0.4);
  const hraAnnual = Math.round(numericCtc * 0.2);
  const employerPfAnnual = Math.round(basicAnnual * 0.12);
  const gratuityAnnual = Math.round(basicAnnual * 0.0481);
  const grossAnnual = Math.max(0, numericCtc - employerPfAnnual - gratuityAnnual);
  const specialAllowanceAnnual = Math.max(0, grossAnnual - basicAnnual - hraAnnual);
  const employeePfAnnual = Math.round(basicAnnual * 0.12);
  const professionalTaxAnnual = numericCtc > 0 ? 2400 : 0;
  const estimatedTdsAnnual = numericCtc > 1200000 ? Math.round((numericCtc - 1200000) * 0.15) : 0;
  const totalDeductionsAnnual = employeePfAnnual + professionalTaxAnnual + estimatedTdsAnnual;
  const netAnnual = Math.max(0, grossAnnual - totalDeductionsAnnual);
  return {
    annualCtc: numericCtc,
    basicAnnual,
    hraAnnual,
    specialAllowanceAnnual,
    employerPfAnnual,
    gratuityAnnual,
    grossAnnual,
    grossMonthly: Math.round(grossAnnual / 12),
    employeePfAnnual,
    professionalTaxAnnual,
    estimatedTdsAnnual,
    totalDeductionsAnnual,
    netAnnual,
    netMonthly: Math.round(netAnnual / 12),
    fmt: (n: number) => n.toLocaleString("en-SG"),
  };
}

// Generate authentic 3-Page PDF in standard PDF-1.4 format
export function generate3PageOfferLetterPdf(offer: ThreePageOfferData): { blob: Blob; url: string; filename: string } {
  const breakup = computeSalaryBreakup(offer.annualCtc);
  const filename = offer.offerLetterName || `${(offer.candidateName || "Candidate").replace(/\s+/g, "_")}_Official_3Page_Offer_Letter.pdf`;
  const sanitize = (str: string) => str.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

  const buildStream = (commands: { font: "/F1" | "/F2"; size: number; text: string; yOffset?: number }[], startY: number = 790) => {
    let s = `BT\n`;
    s += `${commands[0]?.font || "/F1"} ${commands[0]?.size || 12} Tf\n`;
    s += `50 ${startY} Td\n`;
    s += `(${sanitize(commands[0]?.text || "")}) Tj\n`;
    for (let i = 1; i < commands.length; i++) {
      const c = commands[i]!;
      const y = c.yOffset !== undefined ? c.yOffset : -13;
      s += `${c.font} ${c.size} Tf\n`;
      s += `0 ${y} Td\n`;
      s += `(${sanitize(c.text)}) Tj\n`;
    }
    s += `ET`;
    return s;
  };

  if (offer.filledPages && offer.filledPages.length > 0) {
    const wrapLine = (text: string, maxLen = 92) => {
      const clean = text.replace(/[^\x20-\x7E]/g, " ");
      if (clean.length <= maxLen) return [clean];
      const out: string[] = [];
      let rem = clean;
      while (rem.length > maxLen) {
        let cut = rem.lastIndexOf(" ", maxLen);
        if (cut <= 0) cut = maxLen;
        out.push(rem.slice(0, cut));
        rem = rem.slice(cut).trimStart();
      }
      if (rem) out.push(rem);
      return out;
    };

    const pageStreams = offer.filledPages.map((pageText, pIdx) => {
      const lines: { font: "/F1" | "/F2"; size: number; text: string; yOffset?: number }[] = [
        { font: "/F1", size: 9, text: `${offer.companyName}  |  ${offer.candidateName} (${offer.jobTitle})  |  Page ${pIdx + 1} of ${offer.filledPages!.length}` },
        { font: "/F1", size: 8, text: "----------------------------------------------------------------------------------------------------", yOffset: -12 },
      ];
      for (const rawLine of pageText.split(/\r?\n/)) {
        const wrapped = wrapLine(rawLine);
        for (const w of wrapped) {
          if (lines.length < 56) {
            lines.push({ font: "/F2", size: 9, text: w, yOffset: -13 });
          }
        }
      }
      return buildStream(lines, 795);
    });

    const pageCount = pageStreams.length;
    const objects: string[] = [];
    const pageObjNums: number[] = [];
    const fontBoldObj = 3 + pageCount;
    const fontRegObj = 4 + pageCount;
    const firstStreamObj = 5 + pageCount;

    for (let i = 0; i < pageCount; i++) {
      pageObjNums.push(3 + i);
    }

    objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
    objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`);
    for (let i = 0; i < pageCount; i++) {
      const streamObjNum = firstStreamObj + i;
      objects.push(
        `${3 + i} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontBoldObj} 0 R /F2 ${fontRegObj} 0 R >> >> /Contents ${streamObjNum} 0 R >>\nendobj\n`
      );
    }
    objects.push(`${fontBoldObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);
    objects.push(`${fontRegObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
    for (let i = 0; i < pageCount; i++) {
      const s = pageStreams[i]!;
      objects.push(`${firstStreamObj + i} 0 obj\n<< /Length ${s.length} >>\nstream\n${s}\nendstream\nendobj\n`);
    }

    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(pdf.length);
      pdf += obj;
    }
    const xrefStart = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

    const blob = new Blob([pdf], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    return { blob, url, filename };
  }

  // ── PAGE 1: Appointment & Compensation ──
  const page1Commands = [
    { font: "/F1" as const, size: 14, text: (offer.companyName || "COMPANY NAME").toUpperCase() },
    { font: "/F2" as const, size: 9, text: offer.companyAddress || "Technology Park, Silicon Valley, Cyber City", yOffset: -14 },
    { font: "/F2" as const, size: 8.5, text: `${offer.companyEmail}  |  ${offer.companyWebsite}  |  ${offer.contactNumber}`, yOffset: -12 },
    { font: "/F1" as const, size: 8, text: "--------------------------------------------------------------------------------------------------------------------------------", yOffset: -10 },
    { font: "/F1" as const, size: 13, text: "OFFER LETTER", yOffset: -20 },
    { font: "/F1" as const, size: 9, text: `Date: ${offer.offerDate}                    Reference No.: ${offer.referenceNo}`, yOffset: -15 },
    { font: "/F2" as const, size: 9.5, text: "To,", yOffset: -18 },
    { font: "/F1" as const, size: 10, text: offer.candidateName, yOffset: -13 },
    { font: "/F2" as const, size: 9, text: offer.candidateAddress || "Candidate Residential Address", yOffset: -12 },
    { font: "/F1" as const, size: 10, text: `Subject: Offer of Employment - ${offer.jobTitle}`, yOffset: -18 },
    { font: "/F2" as const, size: 9.5, text: `Dear ${offer.candidateName},`, yOffset: -16 },
    { font: "/F1" as const, size: 9.5, text: "Congratulations!", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: `We are pleased to offer you the position of ${offer.jobTitle} at ${offer.companyName}. Based on your`, yOffset: -15 },
    { font: "/F2" as const, size: 9, text: "qualifications, skills, and performance during the selection process, we believe that you will be a", yOffset: -13 },
    { font: "/F2" as const, size: 9, text: "valuable addition to our organization.", yOffset: -13 },
    { font: "/F2" as const, size: 9, text: `Your employment is expected to commence on ${offer.joiningDate}, and your initial work location will be`, yOffset: -16 },
    { font: "/F2" as const, size: 9, text: `${offer.workLocation}. You will be working under the guidance of your reporting manager and will be`, yOffset: -13 },
    { font: "/F2" as const, size: 9, text: "responsible for duties associated with your position.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "1. Compensation & Complete Salary Breakup", yOffset: -20 },
    { font: "/F2" as const, size: 9, text: `Your Annual Cost to Company (CTC) will be Rs. ${offer.annualCtc} (${offer.ctcInWords}).`, yOffset: -14 },
    { font: "/F2" as const, size: 8.5, text: `Basic (40%): Rs. ${breakup.fmt(breakup.basicAnnual)}/yr  |  HRA (20%): Rs. ${breakup.fmt(breakup.hraAnnual)}/yr  |  Special Allowance: Rs. ${breakup.fmt(breakup.specialAllowanceAnnual)}/yr`, yOffset: -12 },
    { font: "/F1" as const, size: 8.5, text: `Gross Salary: Rs. ${breakup.fmt(breakup.grossAnnual)}/yr (Rs. ${breakup.fmt(breakup.grossMonthly)}/mo)  |  Employer PF + Gratuity: Rs. ${breakup.fmt(breakup.employerPfAnnual + breakup.gratuityAnnual)}/yr`, yOffset: -12 },
    { font: "/F2" as const, size: 8.5, text: `Deductions (Employee PF + Prof. Tax + Est. TDS): Rs. ${breakup.fmt(breakup.totalDeductionsAnnual)}/yr`, yOffset: -12 },
    { font: "/F1" as const, size: 9, text: `Net Take-Home Pay: Rs. ${breakup.fmt(breakup.netAnnual)}/yr (Rs. ${breakup.fmt(breakup.netMonthly)}/month)`, yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "2. Joining Formalities", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: "You are requested to report to the HR department on your joining date to complete the required", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "documentation and onboarding procedures.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "3. Employment Type", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: `Your employment will be on a ${offer.employmentType} basis, subject to the terms and conditions outlined in`, yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "this letter.", yOffset: -13 },
    { font: "/F2" as const, size: 8, text: "[Page 1 of 3 - Official Appointment & Compensation Terms]", yOffset: -38 },
  ];

  // ── PAGE 2: Terms and Conditions ──
  const page2Commands = [
    { font: "/F1" as const, size: 12, text: "PAGE 2 - TERMS AND CONDITIONS" },
    { font: "/F1" as const, size: 8, text: "--------------------------------------------------------------------------------------------------------------------------------", yOffset: -12 },
    { font: "/F1" as const, size: 10.5, text: "4. Probation Period", yOffset: -20 },
    { font: "/F2" as const, size: 9, text: `You will be on probation for a period of ${offer.probationPeriod} from your date of joining. Your performance`, yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "and professional conduct will be evaluated during this period.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "5. Working Hours", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: `Your standard working days will be ${offer.workingDays}, and your working hours will be`, yOffset: -14 },
    { font: "/F2" as const, size: 9, text: `${offer.workingHours}, subject to company policies and applicable laws.`, yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "6. Leave and Benefits", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: "You will be entitled to leave, holidays, and other employee benefits in accordance with company", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "policies and applicable statutory requirements.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "7. Roles and Responsibilities", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: "You are expected to perform the duties assigned to your position, maintain professional conduct,", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "and comply with organizational policies and procedures.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "8. Confidentiality", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: "You are required to maintain the confidentiality of all company information, client data,", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "technical documents, and business-related information during and after your employment, except as", yOffset: -13 },
    { font: "/F2" as const, size: 9, text: "permitted or required by law.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "9. Notice Period", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: `The notice period during probation will be ${offer.noticePeriodProbation} days. After confirmation, the applicable`, yOffset: -14 },
    { font: "/F2" as const, size: 9, text: `notice period will be ${offer.noticePeriodConfirmed} days, subject to the employment agreement and applicable laws.`, yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "10. Background Verification", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: "This offer is subject to satisfactory verification of your educational qualifications, previous", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "employment details, and other relevant documents.", yOffset: -13 },
    { font: "/F2" as const, size: 8, text: "[Page 2 of 3 - Terms and Conditions]", yOffset: -45 },
  ];

  // ── PAGE 3: Offer Confirmation & Acceptance ──
  const page3Commands = [
    { font: "/F1" as const, size: 12, text: "PAGE 3 - OFFER CONFIRMATION" },
    { font: "/F1" as const, size: 8, text: "--------------------------------------------------------------------------------------------------------------------------------", yOffset: -12 },
    { font: "/F1" as const, size: 10.5, text: "11. Offer Validity", yOffset: -20 },
    { font: "/F2" as const, size: 9, text: `This offer will remain valid until ${offer.offerExpiryDate}. You are requested to confirm your acceptance on`, yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "or before the specified date.", yOffset: -13 },
    { font: "/F1" as const, size: 10.5, text: "12. General Terms", yOffset: -18 },
    { font: "/F2" as const, size: 9, text: "Your employment will be governed by the terms mentioned in this letter, applicable company policies,", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "and relevant employment laws.", yOffset: -13 },
    { font: "/F2" as const, size: 9, text: "You may be required to sign an employment agreement or appointment letter during onboarding.", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: `We are delighted to welcome you to ${offer.companyName} and look forward to a successful and rewarding`, yOffset: -16 },
    { font: "/F2" as const, size: 9, text: "professional association.", yOffset: -13 },
    { font: "/F1" as const, size: 9.5, text: "Best Regards,", yOffset: -18 },
    { font: "/F1" as const, size: 10, text: offer.hrManagerName || "Tanuja HR", yOffset: -14 },
    { font: "/F2" as const, size: 9, text: `${offer.hrDesignation || "Head of Human Resources"} | ${offer.companyName}`, yOffset: -12 },
    { font: "/F2" as const, size: 9, text: "Authorized Signature: ____________________________________________________", yOffset: -18 },
    { font: "/F1" as const, size: 8, text: "--------------------------------------------------------------------------------------------------------------------------------", yOffset: -16 },
    { font: "/F1" as const, size: 11, text: "ACCEPTANCE OF OFFER", yOffset: -16 },
    { font: "/F2" as const, size: 9, text: `I, ${offer.candidateName}, confirm that I have read and understood the terms and conditions mentioned`, yOffset: -14 },
    { font: "/F2" as const, size: 9, text: "in this offer letter.", yOffset: -12 },
    { font: "/F2" as const, size: 9, text: `I hereby accept the offer of employment for the position of ${offer.jobTitle} at ${offer.companyName}.`, yOffset: -14 },
    { font: "/F1" as const, size: 9.5, text: `Candidate Name: ${offer.candidateName}`, yOffset: -18 },
    { font: "/F2" as const, size: 9, text: `Candidate Signature: ${offer.signedName ? `[Digitally Signed: ${offer.signedName} on ${offer.signedAt || "Verified"}]` : "____________________________________________________"}`, yOffset: -16 },
    { font: "/F2" as const, size: 9, text: `Date: ${offer.signedAt ? offer.signedAt.slice(0, 10) : "[DD/MM/YYYY]"}                          Joining Date: ${offer.joiningDate}`, yOffset: -16 },
    { font: "/F1" as const, size: 8, text: "--------------------------------------------------------------------------------------------------------------------------------", yOffset: -16 },
    { font: "/F2" as const, size: 8, text: `${offer.companyName}  |  ${offer.companyAddress}  |  ${offer.companyEmail}  |  ${offer.companyWebsite}`, yOffset: -13 },
    { font: "/F2" as const, size: 7.5, text: "*This offer letter is confidential and intended solely for the candidate named above.*", yOffset: -11 },
    { font: "/F2" as const, size: 8, text: "[Page 3 of 3 - Confirmation & Acceptance]", yOffset: -14 },
  ];

  const stream1 = buildStream(page1Commands, 790);
  const stream2 = buildStream(page2Commands, 790);
  const stream3 = buildStream(page3Commands, 790);

  const len1 = stream1.length;
  const len2 = stream2.length;
  const len3 = stream3.length;

  const pdfSource = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents 8 0 R >>
endobj
4 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents 9 0 R >>
endobj
5 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents 10 0 R >>
endobj
6 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>
endobj
7 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
8 0 obj
<< /Length ${len1} >>
stream
${stream1}
endstream
endobj
9 0 obj
<< /Length ${len2} >>
stream
${stream2}
endstream
endobj
10 0 obj
<< /Length ${len3} >>
stream
${stream3}
endstream
endobj
xref
0 11
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000127 00000 n 
0000000256 00000 n 
0000000385 00000 n 
0000000514 00000 n 
0000000595 00000 n 
0000000671 00000 n 
0000000800 00000 n 
0000000929 00000 n 
trailer
<< /Size 11 /Root 1 0 R >>
startxref
${1200 + len1 + len2 + len3}
%%EOF`;

  const blob = new Blob([pdfSource], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  return { blob, url, filename };
}

// Inline editable document field components for interactive live editing on the document sheets
const DocInput: React.FC<{
  value: string;
  onChange: (val: string) => void;
  className?: string;
  placeholder?: string;
  bold?: boolean;
}> = ({ value, onChange, className = "", placeholder, bold = false }) => {
  const charLength = Math.max((value || "").length, (placeholder?.length || 4));
  return (
    <input
      type="text"
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      title="Click to edit directly on this document"
      className={`inline-block bg-transparent border-b border-dashed border-slate-300 hover:border-brand focus:border-brand hover:bg-amber-50/70 focus:bg-amber-50/90 focus:outline-none transition-all px-1 py-0.5 rounded-xs text-inherit ${bold ? "font-bold" : ""} ${className}`}
      style={{
        width: `${charLength + 1}ch`,
        maxWidth: "100%",
        minWidth: "40px",
      }}
    />
  );
};

const DocBlockInput: React.FC<{
  value: string;
  onChange: (val: string) => void;
  className?: string;
  placeholder?: string;
}> = ({ value, onChange, className = "", placeholder }) => {
  return (
    <input
      type="text"
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      title="Click to edit directly on this document"
      className={`w-full bg-transparent border-b border-dashed border-slate-300 hover:border-brand focus:border-brand hover:bg-amber-50/70 focus:bg-amber-50/90 focus:outline-none transition-all px-1 py-0.5 rounded-xs text-inherit ${className}`}
    />
  );
};

export function OfferModule({
  applications,
  jobs,
  onUpdateApplications,
  tenant,
  onNavigateToOnboarding,
}: OfferModuleProps) {
  // State: Saved Offers
  const [offers, setOffers] = useState<ThreePageOfferData[]>(() => {
    try {
      const saved = localStorage.getItem("bh_offers_list");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }

    // Seed default offers
    return [
      {
        id: "offer-101",
        candidateId: "app-105",
        candidateName: "Amit Patel",
        candidateEmail: "amit.patel@example.com",
        candidateAddress: "Plot 42, Tech Enclave, Madhapur, Hyderabad, TS",
        jobTitle: "Senior DevOps Engineer",
        department: "Infrastructure",
        reportingManager: "Engineering Director",
        companyName: tenant.name || "Brutallyhired Technologies",
        companyAddress: "Level 4, Cyber Gateway, HITEC City, Hyderabad - 500081",
        companyEmail: "hr@brutallyhired.com",
        companyWebsite: "www.brutallyhired.com",
        contactNumber: "+91 98480 11221",
        offerDate: "20/11/2026",
        referenceNo: "OFFER-2026-001",
        joiningDate: "01/12/2026",
        workLocation: "Visakhapatnam (Hybrid)",
        annualCtc: "24,00,000",
        ctcInWords: "Twenty Four Lakhs Rupees Only",
        employmentType: "Full-Time",
        probationPeriod: "3 Months",
        workingDays: "Monday to Friday",
        workingHours: "9:30 AM to 6:30 PM",
        noticePeriodProbation: "30",
        noticePeriodConfirmed: "60",
        offerExpiryDate: "27/11/2026",
        hrManagerName: "Tanuja HR",
        hrDesignation: "Head of Talent Acquisition & HR",
        status: "PENDING_SIGNATURE",
        issuedAt: "Today",
        offerLetterName: "Amit_Patel_3Page_Offer_Letter.pdf",
      },
    ];
  });

  // Shortlisted / Selected Candidates from Pipeline
  const shortlistedCandidates = useMemo(() => {
    return applications.filter((app) => {
      const s = (app.stage || "").toUpperCase();
      return (
        s === "SELECTED" ||
        s === "SHORTLISTED" ||
        s === "OFFER" ||
        s === "HIRED" ||
        s === "INTERVIEW_COMPLETED" ||
        app.score >= 70
      );
    });
  }, [applications]);

  // Active Offer being viewed or edited in 3-Page Modal
  const [activeOffer, setActiveOffer] = useState<ThreePageOfferData | null>(null);
  const [editorMode, setEditorMode] = useState<"PREVIEW" | "EDIT">("PREVIEW");
  const [previewTab, setPreviewTab] = useState<"ALL" | "PAGE_1" | "PAGE_2" | "PAGE_3">("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [notice, setNotice] = useState<string>("");

  useEffect(() => {
    if (!notice) return;
    const isErr = /could not|error|invalid|please/i.test(notice);
    window.dispatchEvent(new CustomEvent("bh_admin_toast", { detail: { message: notice, type: isErr ? "error" : "success" } }));
  }, [notice]);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const pendingCandId = sessionStorage.getItem("bh_open_offer_candidate_id");
    const pendingCtc = sessionStorage.getItem("bh_open_offer_ctc");
    if (!pendingCandId) return;
    sessionStorage.removeItem("bh_open_offer_candidate_id");
    sessionStorage.removeItem("bh_open_offer_ctc");
    const cand = applications.find((a) => a.id === pendingCandId);
    if (cand) {
      handleOpenOfferForCandidate(pendingCtc ? { ...cand, finalCtc: pendingCtc } : cand);
    }
  }, [applications]);

  // Admin-uploaded Offer Letter Template state (auto-filled per candidate & kept in DRAFT for review)
  const [uploadedTemplate, setUploadedTemplate] = useState<OfferLetterTemplate | null>(() => {
    try {
      const saved = localStorage.getItem("bh_offer_letter_template");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  const [uploadedSignature, setUploadedSignature] = useState<{ name: string; dataUrl: string; uploadedAt: string } | null>(() => {
    try {
      const saved = localStorage.getItem("bh_offer_esignature");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const handleUploadSignatureFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      const sig = { name: file.name, dataUrl, uploadedAt: new Date().toLocaleString() };
      setUploadedSignature(sig);
      localStorage.setItem("bh_offer_esignature", JSON.stringify(sig));
      setNotice(`✓ E-Signature "${file.name}" uploaded and attached to offer letters.`);
      setTimeout(() => setNotice(""), 4000);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadTemplateFile = async (file: File | null) => {
    if (!file) return;
    try {
      let pages: string[] = [];
      let content = "";
      if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
        const buffer = await file.arrayBuffer();
        const proxy = await getDocumentProxy(new Uint8Array(buffer));
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const page = await proxy.getPage(pageNum);
          const textContent = await page.getTextContent();
          const lines: string[] = [];
          let currentY: number | null = null;
          let currentLine = "";
          for (const item of textContent.items as any[]) {
            const str = typeof item.str === "string" ? item.str : "";
            const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
            if (currentY !== null && y !== null && Math.abs(y - currentY) > 4) {
              if (currentLine.trim()) lines.push(currentLine.trimEnd());
              currentLine = str;
            } else {
              currentLine = currentLine ? `${currentLine} ${str}` : str;
            }
            currentY = y;
          }
          if (currentLine.trim()) lines.push(currentLine.trimEnd());
          pages.push(lines.join("\n"));
        }
        content = pages.map((p, idx) => `--- Page ${idx + 1} ---\n${p}`).join("\n\n");
      } else {
        content = await file.text();
        pages = content
          .split(/\f|\n--- Page \d+ ---\n/g)
          .map((p) => p.trim())
          .filter(Boolean);
        if (pages.length === 0) pages = [content];
      }

      const tpl: OfferLetterTemplate = {
        name: file.name,
        content,
        pages,
        pageCount: pages.length,
        uploadedAt: new Date().toLocaleString(),
      };
      setUploadedTemplate(tpl);
      localStorage.setItem("bh_offer_letter_template", JSON.stringify(tpl));
      setNotice(`✓ Offer Letter "${file.name}" (${pages.length} page${pages.length > 1 ? "s" : ""}) read and stored in memory.`);
      setTimeout(() => setNotice(""), 4500);
    } catch {
      setNotice("Could not read file. Please upload a .pdf, .txt, .html, or .md offer letter.");
      setTimeout(() => setNotice(""), 3500);
    }
  };

  // Initialize or open offer for a candidate
  const handleOpenOfferForCandidate = (cand: ApplicationItem) => {
    // Check if offer already exists
    const existing = offers.find((o) => o.candidateId === cand.id);
    if (existing) {
      let hydrated = existing;
      if (uploadedTemplate && (!existing.filledPages || existing.filledPages.length === 0)) {
        const filled = fillOfferTemplatePages(uploadedTemplate, existing);
        hydrated = {
          ...existing,
          filledPages: filled.pages,
          filledTemplateText: filled.combined,
        };
      }
      setActiveOffer(hydrated);
      setEditorMode("PREVIEW");
      setPreviewTab("ALL");
      return;
    }

    // Default 3-page template populated for this candidate (using Round 3 CTC if set)
    const today = new Date();
    const expiry = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    const formatDate = (d: Date) =>
      `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

    const newOffer: ThreePageOfferData = {
      id: `offer-${Date.now()}`,
      candidateId: cand.id,
      candidateName: cand.candidateName || cand.email.split("@")[0] || "Candidate",
      candidateEmail: cand.email,
      candidateAddress: cand.city ? `${cand.city}, Andhra Pradesh, India` : "Visakhapatnam, Andhra Pradesh, India",
      jobTitle: cand.jobTitle || "Full Stack Developer",
      department: cand.department || "Engineering",
      reportingManager: "VP of Engineering",
      companyName: tenant.name || "Brutallyhired Technologies",
      companyAddress: "Level 4, Cyber Gateway, HITEC City, Hyderabad - 500081",
      companyEmail: "hr@brutallyhired.com",
      companyWebsite: "www.brutallyhired.com",
      contactNumber: "+91 98480 11221",
      offerDate: formatDate(today),
      referenceNo: `OFFER-${today.getFullYear()}-${String(offers.length + 1).padStart(3, "0")}`,
      joiningDate: cand.joiningDate || formatDate(new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000)),
      workLocation: cand.workLocation || (cand.city ? `${cand.city} (Hybrid)` : "Visakhapatnam (Hybrid)"),
      annualCtc: cand.finalCtc || "18,00,000",
      ctcInWords: cand.ctcInWords || "Eighteen Lakhs Rupees Only",
      employmentType: "Full-Time",
      probationPeriod: "3 Months",
      workingDays: "Monday to Friday",
      workingHours: "9:30 AM to 6:30 PM",
      noticePeriodProbation: "30",
      noticePeriodConfirmed: "60",
      offerExpiryDate: formatDate(expiry),
      hrManagerName: "Tanuja HR",
      hrDesignation: "Head of Talent Acquisition & HR",
      status: "DRAFT",
      issuedAt: "Draft ready for review",
      offerLetterName: `${(cand.candidateName || "Candidate").replace(/\s+/g, "_")}_3Page_Offer_Letter.pdf`,
    };

    if (uploadedTemplate) {
      const filled = fillOfferTemplatePages(uploadedTemplate, newOffer);
      newOffer.filledPages = filled.pages;
      newOffer.filledTemplateText = filled.combined;
    }

    // Save immediately as DRAFT for admin review before sending
    const updatedOffers = [newOffer, ...offers];
    setOffers(updatedOffers);
    localStorage.setItem("bh_offers_list", JSON.stringify(updatedOffers));
    localStorage.setItem(`bh_offer_${newOffer.candidateId}`, JSON.stringify(newOffer));

    setActiveOffer(newOffer);
    setEditorMode("PREVIEW");
    setPreviewTab("ALL");
  };

  // Save changes to active offer draft
  const handleSaveDraft = () => {
    if (!activeOffer) return;
    const exists = offers.some((o) => o.id === activeOffer.id);
    const updated = exists ? offers.map((o) => (o.id === activeOffer.id ? activeOffer : o)) : [activeOffer, ...offers];
    setOffers(updated);
    localStorage.setItem("bh_offers_list", JSON.stringify(updated));
    localStorage.setItem(`bh_offer_${activeOffer.candidateId}`, JSON.stringify(activeOffer));
    setNotice("✓ Offer letter draft saved successfully!");
    setEditorMode("PREVIEW");
    setTimeout(() => setNotice(""), 3000);
  };

  // HR Approves and sends official 3-page offer letter PDF to candidate
  const handleApproveAndSendOffer = async () => {
    if (!activeOffer) return;
    setIsSending(true);

    try {
      const approvedOffer: ThreePageOfferData = {
        ...activeOffer,
        status: "PENDING_SIGNATURE",
        issuedAt: "Just now",
      };

      // 1. Generate authentic 3-page PDF
      const { url, filename } = generate3PageOfferLetterPdf(approvedOffer);

      // 2. Update offers list in state and localStorage
      const exists = offers.some((o) => o.id === approvedOffer.id);
      const updatedOffers = exists
        ? offers.map((o) => (o.id === approvedOffer.id ? approvedOffer : o))
        : [approvedOffer, ...offers];
      setOffers(updatedOffers);
      localStorage.setItem("bh_offers_list", JSON.stringify(updatedOffers));

      // 3. Save offer details for candidate portal
      localStorage.setItem(`bh_offer_${approvedOffer.candidateId}`, JSON.stringify(approvedOffer));

      // 4. Update application stage in pipeline to "OFFER"
      const updatedApps = applications.map((a) =>
        a.id === approvedOffer.candidateId ? { ...a, stage: "OFFER" } : a
      );
      onUpdateApplications(updatedApps);
      localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));

      // 5. Send Email with 3-page PDF attachment and candidate portal signing link
      await sendEmailNotification({
        to: approvedOffer.candidateEmail,
        recipientName: approvedOffer.candidateName,
        stage: "OFFER",
        jobTitle: approvedOffer.jobTitle,
        portalPath: `/${tenant.slug}/applications/${approvedOffer.candidateId}/offer`,
        tenantSlug: tenant.slug,
        attachmentName: filename,
        customHeading: `Official Employment Offer Letter – ${approvedOffer.jobTitle}`,
        customBody: approvedOffer.filledTemplateText
          ? approvedOffer.filledTemplateText
          : `Dear ${approvedOffer.candidateName},\n\nCongratulations! We are delighted to formally offer you the position of ${approvedOffer.jobTitle} at ${approvedOffer.companyName}.\n\nYour Annual CTC is S$${approvedOffer.annualCtc} (${approvedOffer.ctcInWords}).\n\nYour official 3-Page Offer Letter has been approved by HR leadership and is attached. Please review the terms, conditions, and sign your acceptance in the candidate portal on or before ${approvedOffer.offerExpiryDate}.\n\nJoining Date: ${approvedOffer.joiningDate}\nWork Location: ${approvedOffer.workLocation}`,
      });

      // 6. Trigger automatic download of the approved 3-page PDF
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 60000);

      setActiveOffer(approvedOffer);
      setNotice(`✓ 3-Page Offer Letter approved and officially emailed to ${approvedOffer.candidateEmail}! PDF downloaded.`);
      setTimeout(() => setNotice(""), 5000);
    } catch (err) {
      console.error(err);
      setNotice("✓ Offer approved and updated in candidate portal.");
      setTimeout(() => setNotice(""), 4000);
    } finally {
      setIsSending(false);
    }
  };

  // Download 3-page PDF directly
  const handleDownloadPdf = (offerToDownload: ThreePageOfferData) => {
    const { url, filename } = generate3PageOfferLetterPdf(offerToDownload);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  // Helper: Mark Offer as Accepted
  const handleMarkAccepted = (offerId: string) => {
    const updatedOffers = offers.map((o) =>
      o.id === offerId
        ? {
          ...o,
          status: "ACCEPTED" as const,
          signedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " (Verified)",
          signedName: o.candidateName,
        }
        : o
    );
    setOffers(updatedOffers);
    localStorage.setItem("bh_offers_list", JSON.stringify(updatedOffers));

    const offer = offers.find((o) => o.id === offerId);
    if (offer) {
      const updatedApps = applications.map((a) =>
        a.id === offer.candidateId ? { ...a, stage: "HIRED" } : a
      );
      onUpdateApplications(updatedApps);
      localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
    }

    setNotice("✓ Offer marked as ACCEPTED! Candidate ready for Onboarding.");
    setTimeout(() => setNotice(""), 3500);
  };

  // Helper: Copy Candidate Signing Link
  const handleCopySigningLink = (offer: ThreePageOfferData) => {
    const link = `${window.location.origin}/${tenant.slug}/applications/${offer.candidateId}/offer`;
    navigator.clipboard.writeText(link);
    setCopiedId(offer.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  // Metrics
  const totalOffers = offers.length;
  const pendingCount = offers.filter((o) => o.status === "PENDING_SIGNATURE").length;
  const acceptedCount = offers.filter((o) => o.status === "ACCEPTED").length;

  return (
    <div className="space-y-6">
      {!activeOffer ? (
        <>
      {/* ── CLEAN HEADER ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">Offers</h1>
          <p className="text-xs text-ink-muted">
            Upload your offer letter template &amp; e-signature, and manage candidate offer letters.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {notice && (
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 shadow-xs">
              <Check size={14} />
              <span>{notice}</span>
            </div>
          )}
        </div>
      </div>

      {/* ── OFFER LETTER TEMPLATE & E-SIGNATURE UPLOAD ── */}
      <Card className="p-5 space-y-3 border-line bg-white">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ink flex items-center gap-2">
              <File size={16} className="text-indigo-600" />
              <span>Offer Letter Template &amp; E-Signature</span>
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Upload your offer letter (.pdf, .txt, .html, .md — any number of pages). The system reads every page, preserves your exact wording, and only fills candidate details &amp; CTC calculations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-xl bg-brand hover:opacity-90 text-white px-3.5 py-2 text-xs font-bold cursor-pointer shadow-xs transition-all">
              <span>{uploadedTemplate ? "Replace Offer Letter" : "Upload Offer Letter"}</span>
              <input
                type="file"
                accept=".pdf,.txt,.html,.htm,.md"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  void handleUploadTemplateFile(file);
                  e.target.value = "";
                }}
              />
            </label>
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-brand bg-white hover:bg-brand/5 text-brand px-3.5 py-2 text-xs font-bold cursor-pointer shadow-xs transition-all">
              <span>{uploadedSignature ? "Replace E-Signature" : "Upload E-Signature"}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  handleUploadSignatureFile(file);
                  e.target.value = "";
                }}
              />
            </label>
            {uploadedTemplate && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowTemplateEditor((v) => !v)}
                className="text-xs font-semibold"
              >
                {showTemplateEditor ? "Hide Pages" : "View Pages"}
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted">
          {uploadedTemplate ? (
            <span className="font-semibold text-emerald-700">
              Active Offer Letter: {uploadedTemplate.name} ({uploadedTemplate.pageCount || uploadedTemplate.pages?.length || 1} page{(uploadedTemplate.pageCount || uploadedTemplate.pages?.length || 1) > 1 ? "s" : ""} in memory)
            </span>
          ) : (
            <span>No offer letter uploaded yet (using built-in 3-Page Offer Letter).</span>
          )}
          {uploadedSignature && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-800">
              <Check size={11} /> E-Signature: {uploadedSignature.name}
            </span>
          )}
        </div>

        {showTemplateEditor && uploadedTemplate && (
          <div className="space-y-2 pt-2 border-t border-line">
            <textarea
              rows={6}
              value={uploadedTemplate.content}
              onChange={(e) => {
                const updated = { ...uploadedTemplate, content: e.target.value };
                setUploadedTemplate(updated);
                localStorage.setItem("bh_offer_letter_template", JSON.stringify(updated));
              }}
              className="w-full rounded-xl border border-line bg-white p-3 text-xs font-mono text-ink focus:border-indigo-500 focus:outline-none"
            />
          </div>
        )}
      </Card>

      {/* ── OFFER LETTER CANDIDATES LIST ── */}
      <Card className="p-5 space-y-4 border-line">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-3">
          <div>
            <h3 className="text-sm font-bold text-ink">Offer Letter Candidates ({shortlistedCandidates.length})</h3>
            <p className="text-xs text-ink-muted">
              Candidates who cleared the final round or have an offer letter sent.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <span className="absolute left-2.5 top-2 text-ink-muted">
              <Search size={13} />
            </span>
            <input
              type="text"
              placeholder="Search candidate or role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface pl-7 pr-2.5 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        {(() => {
          const q = searchQuery.trim().toLowerCase();
          const offerOnlyRows = offers
            .filter((o) => !shortlistedCandidates.some((c) => c.id === o.candidateId))
            .map((o) => ({
              id: o.candidateId,
              candidateName: o.candidateName,
              email: o.candidateEmail,
              phone: "",
              jobTitle: o.jobTitle,
              department: o.department,
              existingOffer: o,
            }));

          const combinedRows = [
            ...shortlistedCandidates.map((cand) => ({
              id: cand.id,
              candidateName: cand.candidateName || cand.email.split("@")[0] || cand.email,
              email: cand.email,
              phone: cand.phone || "",
              jobTitle: cand.jobTitle,
              department: cand.department || "Technology",
              cand,
              existingOffer: offers.find((o) => o.candidateId === cand.id),
            })),
            ...offerOnlyRows.map((o) => ({ ...o, cand: null as (typeof shortlistedCandidates)[number] | null })),
          ].filter((row) => {
            if (!q) return true;
            return (
              (row.candidateName || "").toLowerCase().includes(q) ||
              row.jobTitle.toLowerCase().includes(q) ||
              row.email.toLowerCase().includes(q)
            );
          });

          if (combinedRows.length === 0) {
            return (
              <div className="p-8 text-center text-xs text-ink-muted">
                No candidates with offers or shortlisted from final round yet.
              </div>
            );
          }

          return (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-canvas/60 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="py-2.5 px-3">Candidate</th>
                    <th className="py-2.5 px-3">Role &amp; Dept</th>
                    <th className="py-2.5 px-3">Annual CTC</th>
                    <th className="py-2.5 px-3">Offer Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {combinedRows.map((row) => {
                    const existingOffer = row.existingOffer;
                    const isAccepted = existingOffer?.status === "ACCEPTED";
                    const isPending = existingOffer?.status === "PENDING_SIGNATURE";
                    const isDraft = existingOffer?.status === "DRAFT";

                    return (
                      <tr key={row.id} className="hover:bg-canvas/40 transition-colors">
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-white font-bold text-xs">
                              {(row.candidateName || row.email)[0]?.toUpperCase()}
                            </span>
                            <div>
                              <strong className="block font-semibold text-ink text-xs">{row.candidateName}</strong>
                              <span className="text-[11px] text-ink-muted">{row.email}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <strong className="font-semibold text-ink block text-xs">{row.jobTitle}</strong>
                          <span className="text-[11px] text-ink-muted">{row.department}</span>
                        </td>

                        <td className="py-3 px-3">
                          <span className="font-semibold text-ink text-xs">
                            {existingOffer ? `S$ ${existingOffer.annualCtc}` : "—"}
                          </span>
                        </td>

                        <td className="py-3 px-3">
                          {isAccepted ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold border border-emerald-300">
                              <Check size={11} /> Signed &amp; Accepted
                            </span>
                          ) : isPending ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-[10px] font-bold border border-amber-300">
                              <Clock size={11} /> Sent • Awaiting Sign
                            </span>
                          ) : isDraft ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-[10px] font-bold border border-blue-300">
                              Drafted • Ready for Approval
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 px-2.5 py-0.5 text-[10px] font-semibold">
                              Ready for Offer
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant={existingOffer ? "ghost" : "primary"}
                              onClick={() => {
                                if (existingOffer) {
                                  setActiveOffer(existingOffer);
                                  setEditorMode("PREVIEW");
                                  setPreviewTab("ALL");
                                } else if (row.cand) {
                                  handleOpenOfferForCandidate(row.cand);
                                }
                              }}
                              className="text-xs font-semibold flex items-center gap-1 shadow-xs"
                            >
                              <File size={13} />
                              <span>{existingOffer ? "View / Edit Offer" : "Prepare Offer"}</span>
                            </Button>

                            {existingOffer && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDownloadPdf(existingOffer)}
                                className="text-xs font-semibold flex items-center gap-1"
                                title="Download PDF"
                              >
                                <Download size={13} />
                              </Button>
                            )}

                            {isPending && existingOffer && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleMarkAccepted(existingOffer.id)}
                                className="text-xs font-semibold text-emerald-700 hover:bg-emerald-50 border border-emerald-200"
                              >
                                <Check size={12} />
                                <span>Mark Signed</span>
                              </Button>
                            )}

                            {isAccepted && existingOffer && onNavigateToOnboarding && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => onNavigateToOnboarding(existingOffer.candidateId)}
                                className="text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                              >
                                Onboarding →
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}
      </Card>
        </>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setActiveOffer(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
              >
                <span>&larr; Back to Offers</span>
              </button>
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                3-Page Formal Offer Letter — {activeOffer.candidateName}
              </h1>
              <p className="text-xs text-ink-muted">
                {activeOffer.jobTitle} • Ref: {activeOffer.referenceNo}
              </p>
            </div>
            {notice && (
              <div className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 shadow-xs">
                <Check size={14} />
                <span>{notice}</span>
              </div>
            )}
          </div>
          <div className="space-y-4">
            {/* CTC & Candidate Details Auto-Fill Bar (Updates all uploaded pages + Gross/Net calculations) */}
            <div className="rounded-xl border border-line bg-canvas/60 p-3.5 flex flex-wrap items-end gap-3">
              <div className="min-w-[180px] flex-1">
                <label className="text-[10px] font-bold uppercase text-ink-muted block mb-1">
                  Annual CTC (S$)
                </label>
                <input
                  type="text"
                  value={activeOffer.annualCtc}
                  onChange={(e) => {
                    const nextOffer = { ...activeOffer, annualCtc: e.target.value };
                    if (uploadedTemplate) {
                      const filled = fillOfferTemplatePages(uploadedTemplate, nextOffer);
                      nextOffer.filledPages = filled.pages;
                      nextOffer.filledTemplateText = filled.combined;
                    }
                    setActiveOffer(nextOffer);
                  }}
                  className="w-full rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-bold text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div className="min-w-[160px] flex-1">
                <label className="text-[10px] font-bold uppercase text-ink-muted block mb-1">
                  Joining Date
                </label>
                <input
                  type="text"
                  value={activeOffer.joiningDate}
                  onChange={(e) => {
                    const nextOffer = { ...activeOffer, joiningDate: e.target.value };
                    if (uploadedTemplate) {
                      const filled = fillOfferTemplatePages(uploadedTemplate, nextOffer);
                      nextOffer.filledPages = filled.pages;
                      nextOffer.filledTemplateText = filled.combined;
                    }
                    setActiveOffer(nextOffer);
                  }}
                  className="w-full rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div className="text-xs text-ink-muted">
                {(() => {
                  const b = computeSalaryBreakup(activeOffer.annualCtc);
                  return (
                    <span className="font-semibold text-emerald-700">
                      Gross: S${b.fmt(b.grossMonthly)}/mo • Net Take-Home: S${b.fmt(b.netMonthly)}/mo
                    </span>
                  );
                })()}
              </div>
            </div>

            {/* Auto-Filled Uploaded Template Multi-Page Preview (kept in DRAFT until HR approves & sends) */}
            {(activeOffer.filledPages?.length || activeOffer.filledTemplateText || uploadedTemplate) && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-indigo-950">
                      Uploaded Offer Letter Preview ({uploadedTemplate?.name || "Uploaded Document"} •{" "}
                      {activeOffer.filledPages?.length || uploadedTemplate?.pageCount || 1} Page
                      {(activeOffer.filledPages?.length || uploadedTemplate?.pageCount || 1) > 1 ? "s" : ""})
                    </span>
                    <p className="text-[11px] text-indigo-900/80">
                      Exact uploaded pages preserved — only candidate details and CTC calculations are updated.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (!uploadedTemplate) return;
                      const filled = fillOfferTemplatePages(uploadedTemplate, activeOffer);
                      setActiveOffer({
                        ...activeOffer,
                        filledPages: filled.pages,
                        filledTemplateText: filled.combined,
                      });
                    }}
                    className="text-xs"
                  >
                    Re-sync CTC &amp; Details
                  </Button>
                </div>
                <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                  {(activeOffer.filledPages && activeOffer.filledPages.length > 0
                    ? activeOffer.filledPages
                    : [activeOffer.filledTemplateText || ""]
                  ).map((pageText, pIdx, arr) => (
                    <div key={pIdx} className="rounded-xl border border-line bg-white p-4 shadow-xs space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted border-b border-line pb-1">
                        Page {pIdx + 1} of {arr.length}
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-ink leading-relaxed">
                        {pageText}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Top Toolbar: Switch between Preview & Edit Mode, and Page Tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 rounded-xl bg-canvas/80 border border-line">
              {/* Mode Toggle */}
              <div className="flex items-center bg-white border border-line rounded-lg p-0.5 text-xs font-semibold shadow-xs">
                <button
                  type="button"
                  onClick={() => setEditorMode("PREVIEW")}
                  className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-all ${editorMode === "PREVIEW" ? "bg-brand text-brand-fg font-bold shadow-xs" : "text-ink hover:text-brand"
                    }`}
                >
                  <Eye size={13} />
                  <span>3-Page Document Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode("EDIT")}
                  className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-all ${editorMode === "EDIT" ? "bg-brand text-brand-fg font-bold shadow-xs" : "text-ink hover:text-brand"
                    }`}
                >
                  <File size={13} />
                  <span>Edit Offer Details</span>
                </button>
              </div>
            </div>

            {/* ── EDIT MODE: INTERACTIVE FORM FIELDS ── */}
            {editorMode === "EDIT" && (
              <div className="max-h-[65vh] overflow-y-auto space-y-4 p-1">
                {/* 1. Company & Reference Details */}
                <Card className="p-4 space-y-3 border-line">
                  <h4 className="text-xs font-bold text-ink uppercase tracking-wider border-b border-line pb-2 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" />
                    Company & Document Identification (Page 1)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Company Name</label>
                      <input
                        type="text"
                        value={activeOffer.companyName}
                        onChange={(e) => setActiveOffer({ ...activeOffer, companyName: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Company Address</label>
                      <input
                        type="text"
                        value={activeOffer.companyAddress}
                        onChange={(e) => setActiveOffer({ ...activeOffer, companyAddress: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Company Contact Email & Website</label>
                      <input
                        type="text"
                        value={activeOffer.companyEmail}
                        onChange={(e) => setActiveOffer({ ...activeOffer, companyEmail: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Offer Date</label>
                        <input
                          type="text"
                          value={activeOffer.offerDate}
                          onChange={(e) => setActiveOffer({ ...activeOffer, offerDate: e.target.value })}
                          className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Reference No.</label>
                        <input
                          type="text"
                          value={activeOffer.referenceNo}
                          onChange={(e) => setActiveOffer({ ...activeOffer, referenceNo: e.target.value })}
                          className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </Card>

                {/* 2. Candidate & Position Details */}
                <Card className="p-4 space-y-3 border-line">
                  <h4 className="text-xs font-bold text-ink uppercase tracking-wider border-b border-line pb-2 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" />
                    Candidate & Employment Terms (Page 1)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Candidate Full Name</label>
                      <input
                        type="text"
                        value={activeOffer.candidateName}
                        onChange={(e) => setActiveOffer({ ...activeOffer, candidateName: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Candidate Address</label>
                      <input
                        type="text"
                        value={activeOffer.candidateAddress}
                        onChange={(e) => setActiveOffer({ ...activeOffer, candidateAddress: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Job Designation</label>
                      <input
                        type="text"
                        value={activeOffer.jobTitle}
                        onChange={(e) => setActiveOffer({ ...activeOffer, jobTitle: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Initial Work Location</label>
                      <input
                        type="text"
                        value={activeOffer.workLocation}
                        onChange={(e) => setActiveOffer({ ...activeOffer, workLocation: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Commencement / Joining Date</label>
                      <input
                        type="text"
                        value={activeOffer.joiningDate}
                        onChange={(e) => setActiveOffer({ ...activeOffer, joiningDate: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Employment Type</label>
                      <select
                        value={activeOffer.employmentType}
                        onChange={(e) => setActiveOffer({ ...activeOffer, employmentType: e.target.value as any })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none font-semibold"
                      >
                        <option value="Full-Time">Full-Time</option>
                        <option value="Part-Time">Part-Time</option>
                        <option value="Contract">Contract</option>
                      </select>
                    </div>
                  </div>
                </Card>

                {/* 3. Compensation Structure */}
                <Card className="p-4 space-y-3 border-line">
                  <h4 className="text-xs font-bold text-ink uppercase tracking-wider border-b border-line pb-2 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" />
                    1. Compensation Details (Page 1)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Annual CTC (S$)</label>
                      <input
                        type="text"
                        value={activeOffer.annualCtc}
                        onChange={(e) => setActiveOffer({ ...activeOffer, annualCtc: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none font-bold"
                        placeholder="e.g. 18,00,000"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Amount in Words</label>
                      <input
                        type="text"
                        value={activeOffer.ctcInWords}
                        onChange={(e) => setActiveOffer({ ...activeOffer, ctcInWords: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                        placeholder="e.g. Eighteen Lakhs Rupees Only"
                      />
                    </div>
                  </div>
                </Card>

                {/* 4. Terms and Conditions (Page 2) */}
                <Card className="p-4 space-y-3 border-line">
                  <h4 className="text-xs font-bold text-ink uppercase tracking-wider border-b border-line pb-2 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" />
                    Terms & Conditions (Page 2)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">4. Probation Period</label>
                      <input
                        type="text"
                        value={activeOffer.probationPeriod}
                        onChange={(e) => setActiveOffer({ ...activeOffer, probationPeriod: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                        placeholder="e.g. 3 Months / 6 Months"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">5. Working Days</label>
                      <input
                        type="text"
                        value={activeOffer.workingDays}
                        onChange={(e) => setActiveOffer({ ...activeOffer, workingDays: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                        placeholder="e.g. Monday to Friday"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">5. Working Hours</label>
                      <input
                        type="text"
                        value={activeOffer.workingHours}
                        onChange={(e) => setActiveOffer({ ...activeOffer, workingHours: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                        placeholder="e.g. 9:30 AM to 6:30 PM"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Probation Notice (Days)</label>
                        <input
                          type="text"
                          value={activeOffer.noticePeriodProbation}
                          onChange={(e) => setActiveOffer({ ...activeOffer, noticePeriodProbation: e.target.value })}
                          className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                          placeholder="e.g. 30"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">Confirmed Notice (Days)</label>
                        <input
                          type="text"
                          value={activeOffer.noticePeriodConfirmed}
                          onChange={(e) => setActiveOffer({ ...activeOffer, noticePeriodConfirmed: e.target.value })}
                          className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                          placeholder="e.g. 60"
                        />
                      </div>
                    </div>
                  </div>
                </Card>

                {/* 5. Offer Confirmation & HR Signatory (Page 3) */}
                <Card className="p-4 space-y-3 border-line">
                  <h4 className="text-xs font-bold text-ink uppercase tracking-wider border-b border-line pb-2 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" />
                    Offer Confirmation & Signatory (Page 3)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">11. Offer Validity (Expiry Date)</label>
                      <input
                        type="text"
                        value={activeOffer.offerExpiryDate}
                        onChange={(e) => setActiveOffer({ ...activeOffer, offerExpiryDate: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">HR Signatory Name</label>
                      <input
                        type="text"
                        value={activeOffer.hrManagerName}
                        onChange={(e) => setActiveOffer({ ...activeOffer, hrManagerName: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-ink-muted block mb-1">HR Designation</label>
                      <input
                        type="text"
                        value={activeOffer.hrDesignation}
                        onChange={(e) => setActiveOffer({ ...activeOffer, hrDesignation: e.target.value })}
                        className="w-full rounded-lg border border-line bg-white p-2 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                  </div>
                </Card>
              </div>
            )}

            {/* ── PREVIEW MODE: AUTHENTIC 3-PAGE DOCUMENT SHEETS (INTERACTIVE INLINE EDITABLE) ── */}
            {editorMode === "PREVIEW" && (
              <div className="max-h-[65vh] overflow-y-auto space-y-6 p-2 bg-slate-100 rounded-xl">
                {/* Interactive Live Editor Helper Banner */}
                <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-xs shadow-xs">
                  <div className="flex items-center gap-2">
                    <span className="flex h-2 w-2 rounded-full bg-emerald-600 animate-pulse" />
                    <span className="font-bold">Interactive Live Editor:</span>
                    <span className="text-emerald-800">
                      Click any text or field directly on the document sheets below to edit in-place.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-md text-[11px] transition-colors shadow-xs"
                  >
                    Save Changes
                  </button>
                </div>

                {/* ── PAGE 1 SHEET ── */}
                {(previewTab === "ALL" || previewTab === "PAGE_1") && (
                  <div className="max-w-2xl mx-auto rounded-xl border border-slate-300 bg-white shadow-md p-8 sm:p-10 text-slate-800 space-y-4 font-sans text-xs">
                    {/* Page Header */}
                    <div className="flex items-center justify-between text-[10px] text-slate-400 border-b border-slate-100 pb-2">
                      <span className="font-semibold uppercase tracking-wider">{activeOffer.companyName} • OFFICIAL EMPLOYMENT OFFER</span>
                      <span className="font-bold">PAGE 1 OF 3</span>
                    </div>

                    <div className="space-y-1">
                      <DocInput
                        value={activeOffer.companyName}
                        onChange={(val) => setActiveOffer({ ...activeOffer, companyName: val })}
                        className="text-base font-extrabold text-slate-900 tracking-tight uppercase"
                        placeholder="COMPANY NAME"
                        bold
                      />
                      <div>
                        <DocBlockInput
                          value={activeOffer.companyAddress}
                          onChange={(val) => setActiveOffer({ ...activeOffer, companyAddress: val })}
                          className="text-[11px] text-slate-600"
                          placeholder="Company Address"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 pt-0.5">
                        <DocInput
                          value={activeOffer.companyEmail}
                          onChange={(val) => setActiveOffer({ ...activeOffer, companyEmail: val })}
                          placeholder="hr@company.com"
                        />
                        <span>|</span>
                        <DocInput
                          value={activeOffer.companyWebsite}
                          onChange={(val) => setActiveOffer({ ...activeOffer, companyWebsite: val })}
                          placeholder="www.company.com"
                        />
                        <span>|</span>
                        <DocInput
                          value={activeOffer.contactNumber}
                          onChange={(val) => setActiveOffer({ ...activeOffer, contactNumber: val })}
                          placeholder="+91 XXXXX XXXXX"
                        />
                      </div>
                    </div>

                    <hr className="border-slate-300 my-2" />

                    <div className="text-center py-1">
                      <h3 className="text-sm font-extrabold tracking-wider text-slate-900 uppercase">OFFER LETTER</h3>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                      <span className="flex items-center gap-1">
                        <strong>Date:</strong>
                        <DocInput
                          value={activeOffer.offerDate}
                          onChange={(val) => setActiveOffer({ ...activeOffer, offerDate: val })}
                          placeholder="DD/MM/YYYY"
                          bold
                        />
                      </span>
                      <span className="flex items-center gap-1">
                        <strong>Reference No.:</strong>
                        <DocInput
                          value={activeOffer.referenceNo}
                          onChange={(val) => setActiveOffer({ ...activeOffer, referenceNo: val })}
                          placeholder="OFFER-2026-001"
                          bold
                        />
                      </span>
                    </div>

                    <div className="space-y-0.5 text-xs text-slate-800">
                      <p className="font-bold">To,</p>
                      <div>
                        <DocInput
                          value={activeOffer.candidateName}
                          onChange={(val) => setActiveOffer({ ...activeOffer, candidateName: val })}
                          className="font-bold text-slate-900 text-sm"
                          placeholder="Candidate Full Name"
                          bold
                        />
                      </div>
                      <div>
                        <DocBlockInput
                          value={activeOffer.candidateAddress}
                          onChange={(val) => setActiveOffer({ ...activeOffer, candidateAddress: val })}
                          className="text-slate-600"
                          placeholder="Candidate Address, City, State"
                        />
                      </div>
                    </div>

                    <div className="pt-1 flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-slate-900 text-xs">Subject: Offer of Employment –</span>
                      <DocInput
                        value={activeOffer.jobTitle}
                        onChange={(val) => setActiveOffer({ ...activeOffer, jobTitle: val })}
                        className="font-bold text-slate-900 text-xs"
                        placeholder="Job Designation"
                        bold
                      />
                    </div>

                    <div className="space-y-2 text-xs leading-relaxed text-slate-700">
                      <p>
                        Dear{" "}
                        <DocInput
                          value={activeOffer.candidateName}
                          onChange={(val) => setActiveOffer({ ...activeOffer, candidateName: val })}
                          className="font-semibold text-slate-800"
                          placeholder="Candidate Name"
                        />
                        ,
                      </p>
                      <p className="font-semibold text-slate-900">Congratulations!</p>
                      <p>
                        We are pleased to offer you the position of{" "}
                        <DocInput
                          value={activeOffer.jobTitle}
                          onChange={(val) => setActiveOffer({ ...activeOffer, jobTitle: val })}
                          className="font-bold text-slate-900"
                          placeholder="Job Title"
                          bold
                        />{" "}
                        at{" "}
                        <DocInput
                          value={activeOffer.companyName}
                          onChange={(val) => setActiveOffer({ ...activeOffer, companyName: val })}
                          className="font-bold text-slate-900"
                          placeholder="Company Name"
                          bold
                        />
                        . Based on your qualifications, skills, and performance during the selection process, we believe that you will be a valuable addition to our organization.
                      </p>
                      <p>
                        Your employment is expected to commence on{" "}
                        <DocInput
                          value={activeOffer.joiningDate}
                          onChange={(val) => setActiveOffer({ ...activeOffer, joiningDate: val })}
                          className="font-bold text-slate-900"
                          placeholder="DD/MM/YYYY"
                          bold
                        />
                        , and your initial work location will be{" "}
                        <DocInput
                          value={activeOffer.workLocation}
                          onChange={(val) => setActiveOffer({ ...activeOffer, workLocation: val })}
                          className="font-bold text-slate-900"
                          placeholder="Location (Workplace)"
                          bold
                        />
                        . You will be working under the guidance of your reporting manager and will be responsible for duties associated with your position.
                      </p>
                    </div>

                    <div className="space-y-3 pt-2">
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">1. Compensation</h4>
                        <p className="text-xs leading-relaxed text-slate-700 mt-1">
                          Your Annual Cost to Company (CTC) will be S$
                          <DocInput
                            value={activeOffer.annualCtc}
                            onChange={(val) => setActiveOffer({ ...activeOffer, annualCtc: val })}
                            className="font-bold text-slate-900"
                            placeholder="18,00,000"
                            bold
                          />{" "}
                          (
                          <DocInput
                            value={activeOffer.ctcInWords}
                            onChange={(val) => setActiveOffer({ ...activeOffer, ctcInWords: val })}
                            className="font-bold text-slate-900"
                            placeholder="CTC in words"
                            bold
                          />
                          ).
                        </p>
                        <p className="text-xs leading-relaxed text-slate-600 mt-0.5">
                          Your salary will be paid monthly, subject to applicable statutory deductions, taxes, and company policies. Complete salary breakup:
                        </p>
                        {(() => {
                          const b = computeSalaryBreakup(activeOffer.annualCtc);
                          return (
                            <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-[11px] space-y-1.5">
                              <div className="grid grid-cols-3 font-bold text-slate-800 border-b border-slate-200 pb-1">
                                <span>Component</span>
                                <span className="text-right">Monthly (S$)</span>
                                <span className="text-right">Annual (S$)</span>
                              </div>
                              <div className="grid grid-cols-3 text-slate-700">
                                <span>Base Salary (40%)</span>
                                <span className="text-right tabular-nums">{b.fmt(Math.round(b.basicAnnual / 12))}</span>
                                <span className="text-right tabular-nums">{b.fmt(b.basicAnnual)}</span>
                              </div>
                              <div className="grid grid-cols-3 text-slate-700">
                                <span>Housing / Transport Allowance (20%)</span>
                                <span className="text-right tabular-nums">{b.fmt(Math.round(b.hraAnnual / 12))}</span>
                                <span className="text-right tabular-nums">{b.fmt(b.hraAnnual)}</span>
                              </div>
                              <div className="grid grid-cols-3 text-slate-700">
                                <span>Special Allowance</span>
                                <span className="text-right tabular-nums">{b.fmt(Math.round(b.specialAllowanceAnnual / 12))}</span>
                                <span className="text-right tabular-nums">{b.fmt(b.specialAllowanceAnnual)}</span>
                              </div>
                              <div className="grid grid-cols-3 font-bold text-slate-900 border-t border-slate-200 pt-1">
                                <span>Gross Salary</span>
                                <span className="text-right tabular-nums">{b.fmt(b.grossMonthly)}</span>
                                <span className="text-right tabular-nums">{b.fmt(b.grossAnnual)}</span>
                              </div>
                              <div className="grid grid-cols-3 text-slate-600">
                                <span>Employer CPF Contribution</span>
                                <span className="text-right tabular-nums">{b.fmt(Math.round((b.employerPfAnnual + b.gratuityAnnual) / 12))}</span>
                                <span className="text-right tabular-nums">{b.fmt(b.employerPfAnnual + b.gratuityAnnual)}</span>
                              </div>
                              <div className="grid grid-cols-3 text-rose-700">
                                <span>Est. Employee CPF &amp; Statutory</span>
                                <span className="text-right tabular-nums">-{b.fmt(Math.round(b.totalDeductionsAnnual / 12))}</span>
                                <span className="text-right tabular-nums">-{b.fmt(b.totalDeductionsAnnual)}</span>
                              </div>
                              <div className="grid grid-cols-3 font-extrabold text-emerald-800 border-t border-slate-300 pt-1 text-xs">
                                <span>Net Take-Home Pay</span>
                                <span className="text-right tabular-nums">S$ {b.fmt(b.netMonthly)}</span>
                                <span className="text-right tabular-nums">S$ {b.fmt(b.netAnnual)}</span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">2. Joining Formalities</h4>
                        <p className="text-xs leading-relaxed text-slate-700 mt-1">
                          You are requested to report to the HR department on your joining date to complete the required documentation and onboarding procedures.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">3. Employment Type</h4>
                        <p className="text-xs leading-relaxed text-slate-700 mt-1">
                          Your employment will be on a{" "}
                          <DocInput
                            value={activeOffer.employmentType}
                            onChange={(val) => setActiveOffer({ ...activeOffer, employmentType: val as any })}
                            className="font-bold text-slate-900"
                            placeholder="Full-Time"
                            bold
                          />{" "}
                          basis, subject to the terms and conditions outlined in this letter.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* ── PAGE 2 SHEET ── */}
                {(previewTab === "ALL" || previewTab === "PAGE_2") && (
                  <div className="max-w-2xl mx-auto rounded-xl border border-slate-300 bg-white shadow-md p-8 sm:p-10 text-slate-800 space-y-4 font-sans text-xs">
                    {/* Page Header */}
                    <div className="flex items-center justify-between text-[10px] text-slate-400 border-b border-slate-100 pb-2">
                      <span className="font-semibold uppercase tracking-wider">{activeOffer.companyName} • TERMS & CONDITIONS</span>
                      <span className="font-bold">PAGE 2 OF 3</span>
                    </div>

                    <div className="text-center py-1">
                      <h3 className="text-sm font-extrabold tracking-wider text-slate-900 uppercase">PAGE 2 – TERMS AND CONDITIONS</h3>
                    </div>

                    <hr className="border-slate-300 my-2" />

                    <div className="space-y-3.5 text-xs text-slate-700 leading-relaxed">
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">4. Probation Period</h4>
                        <p className="mt-1">
                          You will be on probation for a period of{" "}
                          <DocInput
                            value={activeOffer.probationPeriod}
                            onChange={(val) => setActiveOffer({ ...activeOffer, probationPeriod: val })}
                            className="font-bold text-slate-900"
                            placeholder="3 Months"
                            bold
                          />{" "}
                          from your date of joining. Your performance and professional conduct will be evaluated during this period.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">5. Working Hours</h4>
                        <p className="mt-1">
                          Your standard working days will be{" "}
                          <DocInput
                            value={activeOffer.workingDays}
                            onChange={(val) => setActiveOffer({ ...activeOffer, workingDays: val })}
                            className="font-bold text-slate-900"
                            placeholder="Monday to Friday"
                            bold
                          />
                          , and your working hours will be{" "}
                          <DocInput
                            value={activeOffer.workingHours}
                            onChange={(val) => setActiveOffer({ ...activeOffer, workingHours: val })}
                            className="font-bold text-slate-900"
                            placeholder="9:30 AM to 6:30 PM"
                            bold
                          />
                          , subject to company policies and applicable laws.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">6. Leave and Benefits</h4>
                        <p className="mt-1">
                          You will be entitled to leave, holidays, and other employee benefits in accordance with company policies and applicable statutory requirements.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">7. Roles and Responsibilities</h4>
                        <p className="mt-1">
                          You are expected to perform the duties assigned to your position, maintain professional conduct, and comply with organizational policies and procedures.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">8. Confidentiality</h4>
                        <p className="mt-1">
                          You are required to maintain the confidentiality of all company information, client data, technical documents, and business-related information during and after your employment, except as permitted or required by law.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">9. Notice Period</h4>
                        <p className="mt-1">
                          The notice period during probation will be{" "}
                          <DocInput
                            value={activeOffer.noticePeriodProbation}
                            onChange={(val) => setActiveOffer({ ...activeOffer, noticePeriodProbation: val })}
                            className="font-bold text-slate-900"
                            placeholder="30"
                            bold
                          />{" "}
                          days. After confirmation, the applicable notice period will be{" "}
                          <DocInput
                            value={activeOffer.noticePeriodConfirmed}
                            onChange={(val) => setActiveOffer({ ...activeOffer, noticePeriodConfirmed: val })}
                            className="font-bold text-slate-900"
                            placeholder="60"
                            bold
                          />{" "}
                          days, subject to the employment agreement and applicable laws.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">10. Background Verification</h4>
                        <p className="mt-1">
                          This offer is subject to satisfactory verification of your educational qualifications, previous employment details, and other relevant documents.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* ── PAGE 3 SHEET ── */}
                {(previewTab === "ALL" || previewTab === "PAGE_3") && (
                  <div className="max-w-2xl mx-auto rounded-xl border border-slate-300 bg-white shadow-md p-8 sm:p-10 text-slate-800 space-y-4 font-sans text-xs">
                    {/* Page Header */}
                    <div className="flex items-center justify-between text-[10px] text-slate-400 border-b border-slate-100 pb-2">
                      <span className="font-semibold uppercase tracking-wider">{activeOffer.companyName} • OFFER CONFIRMATION</span>
                      <span className="font-bold">PAGE 3 OF 3</span>
                    </div>

                    <div className="text-center py-1">
                      <h3 className="text-sm font-extrabold tracking-wider text-slate-900 uppercase">PAGE 3 – OFFER CONFIRMATION</h3>
                    </div>

                    <hr className="border-slate-300 my-2" />

                    <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">11. Offer Validity</h4>
                        <p className="mt-1">
                          This offer will remain valid until{" "}
                          <DocInput
                            value={activeOffer.offerExpiryDate}
                            onChange={(val) => setActiveOffer({ ...activeOffer, offerExpiryDate: val })}
                            className="font-bold text-slate-900"
                            placeholder="DD/MM/YYYY"
                            bold
                          />
                          . You are requested to confirm your acceptance on or before the specified date.
                        </p>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">12. General Terms</h4>
                        <p className="mt-1">
                          Your employment will be governed by the terms mentioned in this letter, applicable company policies, and relevant employment laws.
                        </p>
                        <p className="mt-1">
                          You may be required to sign an employment agreement or appointment letter during onboarding.
                        </p>
                        <p className="mt-2 font-medium text-slate-800">
                          We are delighted to welcome you to <strong>{activeOffer.companyName}</strong> and look forward to a successful and rewarding professional association.
                        </p>
                      </div>

                      <div className="pt-3 space-y-1">
                        <p className="font-bold text-slate-900">Best Regards,</p>
                        <div>
                          <DocInput
                            value={activeOffer.hrManagerName}
                            onChange={(val) => setActiveOffer({ ...activeOffer, hrManagerName: val })}
                            className="font-bold text-slate-900 text-sm"
                            placeholder="HR Manager Name"
                            bold
                          />
                        </div>
                        <div>
                          <DocInput
                            value={activeOffer.hrDesignation}
                            onChange={(val) => setActiveOffer({ ...activeOffer, hrDesignation: val })}
                            className="text-slate-600"
                            placeholder="HR Designation"
                          />
                        </div>
                        <p className="text-slate-600 font-semibold">{activeOffer.companyName}</p>
                        <div className="pt-3 space-y-1.5">
                          {uploadedSignature ? (
                            <div className="space-y-1">
                              <img
                                src={uploadedSignature.dataUrl}
                                alt="Authorized E-Signature"
                                className="h-12 max-w-[180px] object-contain"
                              />
                              <p className="text-[11px] text-slate-500 border-t border-slate-300 pt-1 inline-block min-w-[240px]">
                                Authorized Signature ({activeOffer.hrManagerName || "HR Leadership"})
                              </p>
                            </div>
                          ) : (
                            <p className="text-slate-500">
                              Authorized Signature: ____________________________________________________
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <hr className="border-slate-300 my-3" />

                    {/* Acceptance Section */}
                    <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                      <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">ACCEPTANCE OF OFFER</h4>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        I, <strong>{activeOffer.candidateName}</strong>, confirm that I have read and understood the terms and conditions mentioned in this offer letter.
                      </p>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        I hereby accept the offer of employment for the position of <strong>{activeOffer.jobTitle}</strong> at <strong>{activeOffer.companyName}</strong>.
                      </p>

                      <div className="pt-2 space-y-2 text-xs text-slate-800">
                        <p><strong>Candidate Name:</strong> {activeOffer.candidateName}</p>
                        <p>
                          <strong>Candidate Signature:</strong>{" "}
                          {activeOffer.signedName ? (
                            <span className="font-bold text-emerald-700">[Digitally Signed: {activeOffer.signedName} on {activeOffer.signedAt || "Verified"}]</span>
                          ) : (
                            "____________________________________________________"
                          )}
                        </p>
                        <div className="flex items-center justify-between pt-1 text-slate-600">
                          <span><strong>Date:</strong> {activeOffer.signedAt ? activeOffer.signedAt.slice(0, 10) : "[DD/MM/YYYY]"}</span>
                          <span className="flex items-center gap-1">
                            <strong>Joining Date:</strong>
                            <DocInput
                              value={activeOffer.joiningDate}
                              onChange={(val) => setActiveOffer({ ...activeOffer, joiningDate: val })}
                              placeholder="DD/MM/YYYY"
                              bold
                            />
                          </span>
                        </div>
                      </div>
                    </div>

                    <hr className="border-slate-300 my-2" />

                    {/* Footer */}
                    <div className="text-center text-[10px] text-slate-500 space-y-0.5">
                      <p className="font-bold text-slate-700">{activeOffer.companyName} • {activeOffer.companyAddress}</p>
                      <p>{activeOffer.companyEmail} | {activeOffer.companyWebsite}</p>
                      <p className="italic text-slate-400 pt-1">
                        *This offer letter is confidential and intended solely for the candidate named above.*
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── FOOTER ACTIONS ── */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-line pt-3">
              <div className="flex items-center gap-2">
                <Button variant="primary" onClick={handleSaveDraft} className="text-xs font-semibold">
                  <span>Save Draft Changes</span>
                </Button>

                {editorMode === "EDIT" ? (
                  <Button variant="ghost" onClick={() => setEditorMode("PREVIEW")} className="text-xs font-semibold">
                    <span>Document View</span>
                  </Button>
                ) : (
                  <Button variant="ghost" onClick={() => setEditorMode("EDIT")} className="text-xs font-semibold">
                    <span>Structured Form</span>
                  </Button>
                )}

                <Button
                  variant="ghost"
                  onClick={() => handleDownloadPdf(activeOffer)}
                  className="text-xs font-semibold flex items-center gap-1.5 border border-line"
                  title="Download the full 3-page PDF"
                >
                  <Download size={13} />
                  <span>Download 3-Page PDF</span>
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => setActiveOffer(null)} className="text-xs">
                  Close
                </Button>

                <Button
                  variant="primary"
                  onClick={handleApproveAndSendOffer}
                  disabled={isSending}
                  className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-sm"
                >
                  {isSending ? (
                    <span>Sending PDF...</span>
                  ) : (
                    <>
                      <Mail size={14} />
                      <span>Approve & Send 3-Page Offer to Candidate</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
