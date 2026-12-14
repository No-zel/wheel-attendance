import { z } from 'zod';

const versions = {
  version: z.number().int().nonnegative(),
  displayVersion: z.number().int().nonnegative(),
  requestId: z.uuid(),
};
export const audienceCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...versions, action: z.enum(['open', 'close', 'tease', 'reveal']) }),
  z.strictObject({ ...versions, action: z.literal('nominate'), participantId: z.uuid() }),
  z.strictObject({
    ...versions,
    action: z.literal('remove-nominee'),
    nomination: z.number().int().min(0).max(49),
  }),
]);
export const audienceNameSearchSchema = z.string().trim().min(2).max(320);
export const audienceVoteSchema = z
  .object({
    employeeName: z
      .string()
      .trim()
      .min(1)
      .max(320)
      .transform((name) => name.replace(/\s+/g, ' ')),
    nomination: z.number().int().min(0).max(49),
    requestId: z.uuid(),
  })
  .strict();
export type AudienceCommand = z.infer<typeof audienceCommandSchema>;
export type AudienceVote = z.infer<typeof audienceVoteSchema>;
export interface AudienceWinner {
  name: string;
  votes: number;
}
export interface AudiencePublicState {
  status: 'draft' | 'open' | 'closed';
  phase: 'hidden' | 'teasing' | 'revealed';
  version: number;
  display: boolean;
  revealedAt: string | null;
  winners: AudienceWinner[];
}
export interface AudienceAdminState extends AudiencePublicState {
  nominations: string[];
  totalVotes: number;
}
export interface AudienceNomineeCandidate {
  id: string;
  name: string;
  department: string | null;
}
export interface AudiencePhoneState {
  eventCode: string;
  status: AudiencePublicState['status'];
  nominations: { name: string; photoUrl: string | null }[];
  recorded: boolean;
}
