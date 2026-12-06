import type { Request, Response, NextFunction } from "express";
import { logFailure } from "../lib/log";

export function errorHandler(
  error: Error,
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (res.headersSent) {
    next(error);
    return;
  }

  const errorType = (error as Error & { type?: string })?.type;

  if (errorType === "entity.parse.failed") {
    res.status(400).json({
      success: false,
      message: "Request body must contain valid JSON.",
    });
    return;
  }

  if (errorType === "entity.too.large") {
    res.status(413).json({
      success: false,
      message: "Request body is too large.",
    });
    return;
  }

  logFailure("http_request_failed", error, {
    requestId: String(res.getHeader("X-Request-Id")),
    method: req.method,
  });

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}
