import type { HeadscaleConnectionError } from "./error";

/**
 * Represents an error returned by the Headscale API.
 */
export interface HeadscaleAPIError {
  requestUrl: `${string} ${string}`;
  statusCode: number;
  rawData: string;
  data: Record<string, unknown> | null;
}

/**
 * Type guard to check if an error is a HeadscaleAPIError.
 * @param error - The error to check.
 * @returns True if the error is a HeadscaleAPIError, false otherwise.
 */
export function isApiError(error: unknown): error is HeadscaleAPIError {
  return (
    error != null &&
    typeof error === "object" &&
    "requestUrl" in error &&
    "statusCode" in error &&
    "rawData" in error &&
    "data" in error
  );
}

/**
 * Type guard to check if an error is a HeadscaleConnectionError.
 * @param error - The error to check.
 * @returns True if the error is a HeadscaleConnectionError, false otherwise.
 */
export function isConnectionError(error: unknown): error is HeadscaleConnectionError {
  return (
    error != null &&
    typeof error === "object" &&
    "requestUrl" in error &&
    "errorCode" in error &&
    "errorMessage" in error &&
    "extraData" in error
  );
}

/**
 * Type guard to check if an error is a DataUnauthorizedError.
 * This checks if the error has a `data` property with a `statusCode` of 401.
 *
 * @param error - The error to check.
 * @returns True if the error is a DataUnauthorizedError, false otherwise.
 */
export function isDataUnauthorizedError(error: unknown): boolean {
  return (
    error != null &&
    typeof error === "object" &&
    "data" in error &&
    typeof error.data === "object" &&
    error.data != null &&
    "statusCode" in error.data &&
    error.data.statusCode === 401
  );
}

/**
 * Type guard to check if an error is a DataWithResponseInit wrapping a
 * HeadscaleAPIError. This is used in loaders/actions to handle errors thrown by
 * `data()` before they reach the ErrorBoundary.
 *
 * @param error - The error to check.
 * @returns True if the error is a DataWithResponseInit containing a
 * HeadscaleAPIError, false otherwise.
 */
export function isDataWithApiError(error: unknown): error is { data: HeadscaleAPIError } {
  return error != null && typeof error === "object" && "data" in error && isApiError(error.data);
}

/**
 * True when something in front of Headscale refused the key, since Headscale
 * answers 401 itself. Only signing in again can help.
 */
export function isForbidden(error: { data: HeadscaleAPIError }): boolean {
  return error.data.statusCode === 403;
}

/** Headplane's refusal of a change made with a key it couldn't check. */
export const UNCHECKED_KEY_MESSAGE =
  "Can't reach Headscale, so nothing was changed. Try again once it's back.";

/** True when Headscale couldn't answer, as opposed to refusing the request. */
export function isHeadscaleUnavailable(error: unknown): boolean {
  if (error == null || typeof error !== "object" || !("data" in error)) return false;
  // Only what a proxy answers for a server it can't reach. A 500 may be
  // Headscale failing to accept the key.
  return (
    isConnectionError(error.data) ||
    (isApiError(error.data) && [502, 503, 504].includes(error.data.statusCode))
  );
}

export function headscaleErrorMessage(error: unknown): string | undefined {
  if (error == null || typeof error !== "object" || !("data" in error)) {
    return undefined;
  }

  if (isConnectionError(error.data)) {
    return "Couldn't reach Headscale. Check that it's running and try again.";
  }

  if (!isApiError(error.data)) {
    return undefined;
  }

  const { data, rawData, statusCode } = error.data;
  if (statusCode === 429) {
    return "Headscale is getting too many requests. Wait a few seconds and try again.";
  }

  const message =
    data != null && typeof data.message === "string" && data.message.length > 0
      ? data.message
      : rawData;

  if (message.length === 0) {
    return `Headscale rejected the change (${statusCode}).`;
  }

  return message.charAt(0).toUpperCase() + message.slice(1);
}
