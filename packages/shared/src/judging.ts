import { z } from 'zod';
import type { AudienceAdminState, AudiencePublicState } from './audience-voting.js';

const names = z
  .array(z.string().trim().min(1).max(100))
  .min(1)
  .max(50)
  .refine(
    (items) => new Set(items.map((name) => name.toLowerCase())).size === items.length,
    'Names must be unique.',
  );
export const judgingSetupSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    contestants: names.refine((items) => items.length >= 2, 'Add at least two contestants.'),
    judges: names,
    criteria: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(100),
            weight: z.number().int().min(1).max(100),
          })
          .strict(),
      )
      .min(1)
      .max(10)
      .refine(
        (items) => items.reduce((sum, item) => sum + item.weight, 0) === 100,
        'Weights must total 100%.',
      ),
  })
  .strict();
export const judgingBallotSchema = z
  .object({
    contestant: z.number().int().min(0).max(49),
    scores: z.array(z.number().int().min(1).max(10)).min(1).max(10),
  })
  .strict();
export type JudgingSetup = z.infer<typeof judgingSetupSchema>;
export type JudgingBallot = z.infer<typeof judgingBallotSchema>;
export type JudgingStatus = 'draft' | 'open' | 'closed' | 'published';
export const judgingRevealModeSchema = z.enum(['hidden', 'third', 'second', 'first', 'all']);
export type JudgingRevealMode = z.infer<typeof judgingRevealModeSchema>;
export const judgingRevealSchema = z
  .object({
    mode: judgingRevealModeSchema.exclude(['hidden']),
    action: z.enum(['tease', 'reveal']).default('reveal'),
    version: z.number().int().min(0),
  })
  .strict();
export interface JudgingReveal {
  mode: JudgingRevealMode;
  phase: 'teasing' | 'revealed';
  version: number;
  revealedAt: string | null;
}
export function judgingRevealResults(results: JudgingResult[], mode: JudgingRevealMode) {
  if (mode === 'all') return results;
  const rank = { hidden: 0, third: 3, second: 2, first: 1 }[mode];
  return results.filter((result) => result.rank === rank);
}
export interface JudgingResult {
  name: string;
  score: number;
  rank: number;
}
export interface JudgingState {
  audience: AudienceAdminState;
  title: string;
  status: JudgingStatus;
  contestants: string[];
  criteria: JudgingSetup['criteria'];
  judges: { id: string; name: string; submitted: number }[];
  results: JudgingResult[];
  reveal: JudgingReveal;
  availableRanks: number[];
}
export interface JudgeState {
  title: string;
  status: JudgingStatus;
  name: string;
  contestants: string[];
  criteria: JudgingSetup['criteria'];
  ballots: JudgingBallot[];
}
export interface JudgingPublicState {
  eventCode: string;
  audience: AudiencePublicState;
  title: string;
  status: JudgingStatus;
  results: JudgingResult[];
  reveal: JudgingReveal;
}

// Tenths keep converted historical scores and ties exact before display rounding.
export function judgingResults(
  setup: Pick<JudgingSetup, 'contestants' | 'criteria'>,
  ballots: JudgingBallot[],
  judgeCount: number,
): JudgingResult[] {
  if (judgeCount < 1 || ballots.length !== setup.contestants.length * judgeCount)
    throw new Error('Judging is incomplete.');
  const totals = setup.contestants
    .map((name, contestant) => ({
      name,
      units: ballots
        .filter((b) => b.contestant === contestant)
        .reduce(
          (sum, b) =>
            sum +
            b.scores.reduce(
              (total, score, i) => total + Math.round(score * 10) * setup.criteria[i]!.weight,
              0,
            ),
          0,
        ),
    }))
    .sort((a, b) => b.units - a.units);
  return totals.map((item, i) => ({
    name: item.name,
    score: Math.round(item.units / judgeCount / 10) / 100,
    rank:
      i && item.units === totals[i - 1]!.units
        ? totals.findIndex((other) => other.units === item.units) + 1
        : i + 1,
  }));
}
