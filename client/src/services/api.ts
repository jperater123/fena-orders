import { env } from "../config/env";

export async function apiRequest<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(`${env.apiUrl}${endpoint}`, options);

  if (!response.ok) {
    const error: { message?: unknown } | null = await response.json().catch(() => null);
    throw new Error(
      typeof error?.message === "string" ? error.message : `API request failed: ${response.status}`
    );
  }

  return response.json();
}
