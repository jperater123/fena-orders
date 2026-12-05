import { Request, Response, NextFunction } from "express";

export function errorHandler(
  error: Error,
  req: Request,
  res: Response,
  next: NextFunction
) {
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

  console.error(error);

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}
