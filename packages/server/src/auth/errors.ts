// One error shape for the whole API: { error: { code, message, hint } }.
export function apiError(code: string, message: string, hint: string) {
  return { error: { code, message, hint } };
}
