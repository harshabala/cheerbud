// Errors that carry an HTTP status so the Express error handler can return
// a meaningful response instead of a generic 500.
export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}
