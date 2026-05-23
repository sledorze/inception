/**
 * Pearson product-moment correlation coefficient (R9 §3.5).
 *
 * Pure domain helper — no effects, no IO. Used by checkFitnessDrift to detect
 * Goodhart drift between a fitness proxy (e.g. successRate) and User acceptance
 * (georgesAcceptanceRate).
 *
 * Returns null when correlation is undefined:
 *   - sample size < 2 (need at least two points to define a line)
 *   - either series has zero variance (constant value → division-by-zero)
 *
 * Returns a number in [-1, 1] otherwise. Caller compares against the R9 threshold.
 */
export const pearsonCorrelation = (xs: readonly number[], ys: readonly number[]): number | null => {
  if (xs.length !== ys.length) {
    return null
  }
  const n = xs.length
  if (n < 2) {
    return null
  }

  let sumX = 0
  let sumY = 0
  for (let i = 0; i < n; i++) {
    sumX += xs[i]!
    sumY += ys[i]!
  }
  const meanX = sumX / n
  const meanY = sumY / n

  let cov = 0
  let varX = 0
  let varY = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - meanX
    const dy = ys[i]! - meanY
    cov += dx * dy
    varX += dx * dx
    varY += dy * dy
  }

  if (varX === 0 || varY === 0) {
    return null
  }
  return cov / Math.sqrt(varX * varY)
}
