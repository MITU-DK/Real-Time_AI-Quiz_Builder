import { ApiError } from './api';

// A plain sentence for the report page when asking for the weak-spots summary fails.
const FALLBACK = 'The summary could not be written. Please try again.';

export function summaryNotice(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'You have asked for several summaries in a row. Please wait a few minutes and try again.';
    if ([409, 422, 502].includes(error.status) && error.message) return error.message;
  }
  return FALLBACK;
}
