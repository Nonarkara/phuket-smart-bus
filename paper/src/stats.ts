/**
 * Descriptive statistics for the preprint. The definitions now live in
 * shared/serviceQuality.ts so the console reads the same ones; this file
 * re-exports them so every paper import stays as it was.
 */
export {
  quantile, median, mean, sd, headwayCv, gaps, summarize, matchToSchedule, round,
  type Summary,
} from "../../shared/serviceQuality.js";
