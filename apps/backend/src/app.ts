import cookieParser from "cookie-parser";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env, isProd } from "./config/env.js";
import { csrfGuard, loadSession } from "./middlewares/auth.middleware.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { apiLimiter } from "./middlewares/rateLimit.middleware.js";
import { apiRouter } from "./routes/index.js";
import { authRoutes } from "./routes/auth.routes.js";
import { logger } from "./utils/logger.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  if (isProd) app.set("trust proxy", 1);

  app.use(helmet());
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === "/api/health" } }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use("/api", apiLimiter, loadSession, csrfGuard);

  app.use("/api", apiRouter);
  // Also mount /auth and /health at root for compatibility with external provider redirects
  app.use("/auth", apiLimiter, loadSession, csrfGuard, authRoutes);
  app.get("/health", (_req, res) => res.json({ ok: true }));

  app.use("/api", notFoundHandler);

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidateDistDir = path.resolve(__dirname, "../../candidate-portal/dist");
  const adminDistDir = path.join(candidateDistDir, "admin");
  const candidateIndex = path.join(candidateDistDir, "index.html");
  const adminIndex = path.join(adminDistDir, "index.html");

  if (fs.existsSync(adminDistDir)) {
    app.get("/admin", (_req, res) => res.redirect(301, "/admin/"));
    app.use("/admin", express.static(adminDistDir, { index: "index.html" }));
    app.get("/admin/*", (req, res, next) => {
      if (req.path.startsWith("/admin/assets/")) return next();
      if (!fs.existsSync(adminIndex)) return next();
      res.sendFile(adminIndex);
    });
  }

  if (fs.existsSync(candidateDistDir)) {
    app.use(express.static(candidateDistDir, { index: "index.html" }));
    app.get("*", (req, res, next) => {
      if (
        req.path.startsWith("/api") ||
        req.path.startsWith("/auth") ||
        req.path.startsWith("/admin") ||
        req.path.startsWith("/assets/")
      ) {
        return next();
      }
      if (!fs.existsSync(candidateIndex)) return next();
      res.sendFile(candidateIndex);
    });
  }

  app.use(errorHandler);

  logger.info({ web: env.WEB_ORIGIN }, "app configured");
  return app;
}
