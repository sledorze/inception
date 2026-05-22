/**
 * Compile a `TrustDomainEntry` into the single forbidden rule that walls
 * an out-of-band domain off from the rest of the host: only its declared
 * composition root may reach the host's adapters and domain modules.
 * Used by the monitor package (L3.10 cross-trust-domain enforcement).
 */
import type { Forbidden, TrustDomainEntry } from './types.ts'

export const compileTrustDomain = (entry: TrustDomainEntry): Forbidden[] => {
  const { name, root, compositionRoot: crFile, mustNotReach } = entry
  return [
    {
      comment: `${name} is a separate trust domain — only ${crFile} (composition root) may reach host adapters/domain.`,
      from: {
        path: `^${root}/`,
        pathNot: [`^${root}/${crFile.replace('.', String.raw`\.`)}$`],
      },
      name: `${name}-trust-domain`,
      severity: 'error',
      to: { path: mustNotReach.length === 1 ? (mustNotReach[0] as string) : mustNotReach },
    },
  ]
}
