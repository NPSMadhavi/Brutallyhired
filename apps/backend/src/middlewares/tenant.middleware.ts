import { prisma, type StaffRole } from "@verity/db";
import type { NextFunction, Request, Response } from "express";
import { findTenantBySlug } from "../services/tenant.service.js";
import { HttpError, notFound } from "../utils/errors.js";
import { tenantOf } from "../utils/request.js";

/** Resolve the company from /t/:tenantSlug. */
export async function loadTenant(req: Request, _res: Response, next: NextFunction) {
  try {
    const tenant = await findTenantBySlug(String(req.params.tenantSlug ?? ""));
    if (!tenant) throw notFound("tenant");
    req.tenant = tenant;
    next();
  } catch (e) {
    next(e);
  }
}

/** Active internal team member (Admin, Recruiter, or Interviewer) of the current tenant. */
export const requireStaff =
  (...roles: StaffRole[]) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new HttpError(401, "unauthenticated");
      const tenant = tenantOf(req);
      const staff = await prisma.admin.findUnique({
        where: { userId_tenantId: { userId: req.user.id, tenantId: tenant.id } },
      });
      if (!staff || !staff.isActive || (roles.length > 0 && !roles.includes(staff.role))) {
        throw new HttpError(403, "forbidden");
      }
      req.staff = staff;
      next();
    } catch (e) {
      next(e);
    }
  };

/** Strictly enforced ONLY for creating and editing internal team members. */
export const adminOnly = requireStaff("ADMIN");
/** All active team members (Admin, Recruiter, Interviewer) have equal operational access. */
export const recruiterOnly = requireStaff();
