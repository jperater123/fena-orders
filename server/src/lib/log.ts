export function logFailure(
  event: string,
  error: unknown,
  context: Record<string, string> = {}
) {
  const code = typeof error === "object" && error !== null && "code" in error
    && typeof error.code === "string" && /^[A-Z0-9_]{1,32}$/.test(error.code)
    ? error.code
    : undefined;

  console.error(JSON.stringify({
    level: "error",
    event,
    ...context,
    code,
  }));
}
