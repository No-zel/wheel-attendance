import { z } from 'zod';

export const answerLetters = ['A', 'B', 'C', 'D'] as const;
export const questionSchema = z.object({
  question: z.string().trim().min(1).max(500),
  answers: z.tuple([
    z.string().trim().min(1).max(180),
    z.string().trim().min(1).max(180),
    z.string().trim().min(1).max(180),
    z.string().trim().min(1).max(180),
  ]),
  correctAnswer: z.enum(answerLetters),
});
export type GameQuestion = z.infer<typeof questionSchema>;
const base = z.object({ requestId: z.uuid(), version: z.number().int().nonnegative() });
export const questionPresetCommandSchema = z.discriminatedUnion('type', [
  base.extend({ type: z.literal('save'), id: z.uuid(), content: questionSchema }),
  base.extend({ type: z.literal('remove'), id: z.uuid() }),
]);
export type QuestionPresetCommand = z.infer<typeof questionPresetCommandSchema>;
export interface QuestionPreset {
  id: string;
  content: GameQuestion;
}
export const questionGameCommandSchema = z.discriminatedUnion('type', [
  base.extend({ type: z.literal('question'), content: questionSchema }),
  base.extend({ type: z.literal('choices') }),
  base.extend({ type: z.literal('next-choice') }),
  base.extend({ type: z.literal('countdown'), seconds: z.number().int().min(1).max(120) }),
  base.extend({ type: z.literal('reveal') }),
  base.extend({ type: z.literal('clear') }),
]);
export type QuestionGameCommand = z.infer<typeof questionGameCommandSchema>;
export type QuestionGamePhase = 'idle' | 'question' | 'choices' | 'countdown' | 'revealed';
export interface QuestionGameState {
  choiceReveal: { id: string; letter: GameQuestion['correctAnswer'] } | null;
  version: number;
  serverTime: string;
  phase: QuestionGamePhase;
  question: string | null;
  answers: string[] | null;
  correctAnswer: GameQuestion['correctAnswer'] | null;
  revealAt: string | null;
}
export interface QuestionGameAdminState extends QuestionGameState {
  presets: { version: number; items: QuestionPreset[] };
  content: GameQuestion | null;
  history: { id: string; content: GameQuestion }[];
}
