import { z } from 'zod';

export const bingoPatternSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    cells: z
      .array(z.number().int().min(0).max(24))
      .min(1)
      .max(25)
      .refine((cells) => new Set(cells).size === cells.length, 'Pattern cells must be unique.')
      .refine((cells) => cells.some((cell) => cell !== 12), 'Choose at least one non-free square.'),
  })
  .strict();
const command = { requestId: z.uuid(), version: z.number().int().min(0) };
export const bingoCommandSchema = z.discriminatedUnion('type', [
  z.object({ ...command, type: z.literal('undo') }).strict(),
  z.object({ ...command, type: z.literal('round'), pattern: bingoPatternSchema }).strict(),
  z
    .object({
      ...command,
      type: z.literal('call'),
      number: z.number().int().min(1).max(75).optional(),
    })
    .strict(),
  z
    .object({
      ...command,
      type: z.literal('winner'),
      name: z.string().trim().min(1).max(120),
      cardLabel: z.string().trim().min(1).max(80),
    })
    .strict(),
]);
export type BingoCommand = z.infer<typeof bingoCommandSchema>;
export type BingoPattern = z.infer<typeof bingoPatternSchema>;
export const bingoPatterns: BingoPattern[] = [
  { name: 'Middle row', cells: [10, 11, 12, 13, 14] },
  { name: 'Diagonal', cells: [0, 6, 12, 18, 24] },
  { name: 'Four corners', cells: [0, 4, 20, 24] },
  { name: 'X pattern', cells: [0, 4, 6, 8, 12, 16, 18, 20, 24] },
  { name: 'Blackout', cells: Array.from({ length: 25 }, (_, i) => i) },
];
export function bingoBall(number: number) {
  return `${'BINGO'[Math.floor((number - 1) / 15)]}-${number}`;
}
export interface BingoState {
  version: number;
  round: { id: string; number: number; pattern: BingoPattern } | null;
  calls: { number: number; calledAt: string }[];
  winners: {
    id: string;
    name: string;
    cardLabel: string;
    roundNumber: number;
    pattern: string;
    calledAt: string;
    lastBall: number;
  }[];
}
