// One error shape for the whole API: { error: { code, message, hint } }.
export function apiError(code: string, message: string, hint: string) {
  return { error: { code, message, hint } };
}

/** An Error that the global error handler turns into { error: { code, message, hint } } with this status. */
export interface HttpError extends Error {
  statusCode: number;
  apiCode: string;
  apiHint: string;
}

export function httpError(statusCode: number, apiCode: string, message: string, apiHint: string): HttpError {
  const err = new Error(message) as HttpError;
  err.statusCode = statusCode;
  err.apiCode = apiCode;
  err.apiHint = apiHint;
  return err;
}
