import { z } from 'zod';

export const SPIN_DURATION_MS = 5000;
export const WHEEL_SETTLE_MS = 2500;
export const spinDurationSchema = z
  .number()
  .int()
  .min(5000)
  .max(30000)
  .multipleOf(1000)
  .default(SPIN_DURATION_MS);

export const roleSchema = z.enum(['admin', 'registration_staff', 'raffle_operator']);
export type Role = z.infer<typeof roleSchema>;
export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
});
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}
export interface EventSummary {
  id: string;
  code: string;
  name: string;
  startsAt: string;
  venue: string;
  description: string;
  theme: string;
  status: 'draft' | 'active' | 'archived';
  registrationOpen: boolean;
  selfServiceEnabled: boolean;
  logoUrl: string | null;
  presentOnly: boolean;
  excludePreviousWinners: boolean;
  eligibleDepartmentId: string | null;
  requireConfirmation: boolean;
  version: number;
}
export interface ParticipantSummary {
  id: string;
  employeeId: string | null;
  firstName: string;
  middleName: string;
  lastName: string;
  department: string | null;
  position: string | null;
  status: 'active' | 'inactive';
  present: boolean;
  departmentId: string | null;
  version: number;
}
export interface Overview {
  event: EventSummary | null;
  stats: {
    participants: number;
    present: number;
    absent: number;
    eligible: number;
    prizes: number;
    claimed: number;
  };
  recentAttendance: {
    id: string;
    name: string;
    department: string | null;
    checkedInAt: string;
    method: string;
    station: string | null;
  }[];
  recentWinners: { id: string; name: string; prize: string; status: string }[];
  departments: { name: string; total: number; present: number }[];
}
export interface PublicEvent {
  code: string;
  name: string;
  startsAt: string;
  venue: string;
  description: string;
  registrationOpen: boolean;
  selfServiceEnabled: boolean;
  logoUrl: string | null;
  theme: string;
}

export const eventInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(150),
  startsAt: z.iso.datetime({ offset: true }),
  venue: z.string().trim().max(200),
  description: z.string().trim().max(2000),
  theme: z.enum(['christmas', 'classic']).default('christmas'),
  registrationOpen: z.boolean().default(false),
  selfServiceEnabled: z.boolean().default(false),
  presentOnly: z.boolean().default(true),
  excludePreviousWinners: z.boolean().default(true),
  eligibleDepartmentId: z.uuid().nullable().default(null),
  requireConfirmation: z.boolean().default(true),
});
export type EventInput = z.infer<typeof eventInputSchema>;
export const participantInputSchema = z.object({
  employeeId: z
    .string()
    .trim()
    .max(80)
    .transform((v) => (v ? v.toUpperCase() : null))
    .nullable()
    .default(null),
  firstName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).default(''),
  lastName: z.string().trim().min(1).max(100),
  department: z.string().trim().max(100).default(''),
  position: z.string().trim().max(150).default(''),
  status: z.enum(['active', 'inactive']).default('active'),
});
export type ParticipantInput = z.infer<typeof participantInputSchema>;
export const participantImportSchema = participantInputSchema.extend({
  group: z.string().trim().max(100).default(''),
});
export type ParticipantImportInput = z.infer<typeof participantImportSchema>;
export interface Department {
  id: string;
  name: string;
}
export interface Station {
  id: string;
  name: string;
  active: boolean;
}
export interface AttendanceResult {
  alreadyCheckedIn: boolean;
  checkedInAt: string;
}
const manualRegistrationSchema = z.strictObject({
  requestId: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' ')),
  department: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' ')),
});
export const registrationPhotoMaxMB = 10;
export const registrationPhotoMaxBytes = registrationPhotoMaxMB * 1024 * 1024;

export const registrationInputSchema = z.union([
  z.strictObject({ requestId: z.uuid(), rosterId: z.uuid() }),
  manualRegistrationSchema,
]);
export type RegistrationInput = z.infer<typeof registrationInputSchema>;
export type ManualRegistrationInput = z.infer<typeof manualRegistrationSchema>;
export const registrationRosterSearchSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2)
    .max(200)
    .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' ')),
});
export interface RegistrationRosterMatch {
  id: string;
  name: string;
  department: string | null;
}
export const attendanceJoinedSchema = z.object({ id: z.uuid() }).strict();
export type AttendanceJoined = z.infer<typeof attendanceJoinedSchema>;
const welcomeRegistrationSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  photoUrl: z.string().nullable(),
});
export type WelcomeRegistration = z.infer<typeof welcomeRegistrationSchema>;
export const welcomeFeedSchema = z.object({
  eventName: z.string(),
  eventCode: eventInputSchema.shape.code,
  cursor: z.string(),
  registrations: z.array(welcomeRegistrationSchema),
});
export type WelcomeFeed = z.infer<typeof welcomeFeedSchema>;
export interface AttendanceEntry {
  id: string;
  attendanceId: string;
  name: string;
  department: string | null;
  group: string | null;
  checkedInAt: string;
  status: 'present' | 'voided';
  method: 'self_service' | 'staff_assisted';
  photoUrl: string | null;
}
export const importFields = [
  'employeeId',
  'firstName',
  'middleName',
  'lastName',
  'department',
  'group',
  'position',
  'status',
] as const;
export type ImportField = (typeof importFields)[number];
export interface ImportRowPreview {
  row: number;
  data: ParticipantImportInput | null;
  state: 'ready' | 'assign' | 'update-group' | 'invalid' | 'duplicate';
  issues: string[];
}
export interface ImportPreview {
  rows: ImportRowPreview[];
  ready: number;
  rejected: number;
}
export type ServerEvents = {
  'event:updated': () => void;
  'attendance:stats': () => void;
  'attendance:joined': (notice: AttendanceJoined) => void;
  'display:state': (state: { phase: 'waiting'; event: PublicEvent }) => void;
};

export const prizeInputSchema = z.object({
  spinDurationMs: spinDurationSchema,
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000).default(''),
  category: z.enum(['Minor Prize', 'Major Prize', 'Grand Prize', 'Special Prize']),
  quantity: z.number().int().min(1).max(10000),
  drawOrder: z.number().int().min(0).max(10000).default(0),
  allowPreviousWinners: z.boolean().default(false),
  status: z.enum(['active', 'inactive']).default('active'),
});
export type PrizeInput = z.infer<typeof prizeInputSchema>;
export interface PrizeSummary extends PrizeInput {
  id: string;
  eventId: string;
  version: number;
  awarded: number;
  remaining: number;
  claimed: number;
  imageUrl: string | null;
}
export interface PoolEntry {
  participantId: string;
  name: string;
  department: string | null;
  employeeId: string | null;
}
export interface WinnerSummary {
  id: string;
  participantId: string;
  name: string;
  department: string | null;
  employeeId: string | null;
  status: 'pending' | 'confirmed' | 'claimed' | 'redrawn';
  claimedAt: string | null;
}
export interface RaffleDraw {
  id: string;
  eventId: string;
  prizeId: string;
  prize: { name: string; description: string; category: string };
  status: 'spinning' | 'revealed' | 'confirmed' | 'redrawn';
  startsAt: string;
  revealAt: string;
  poolSize: number;
  segments: number;
  targetSegment: number;
  wheelNames: string[];
  winner:
    | (Pick<WinnerSummary, 'name' | 'department' | 'status' | 'claimedAt'> & { segment: number })
    | null;
  imageUrl: string | null;
  previousDrawId: string | null;
  redrawReason: string | null;
  requireConfirmation: boolean;
}
export interface RaffleState {
  serverTime: string;
  selectedPrizeId?: string | null;
  draw: RaffleDraw | null;
  waiting?: {
    eligibleCount: number;
    wheelNames: string[];
    prize: { name: string; description: string; category: string; imageUrl: string | null } | null;
  };
}
export const raffleSelectionSchema = z.object({ prizeId: z.uuid() }).strict();

export const namePickerListSchema = z
  .object({
    spinDurationMs: spinDurationSchema,
    title: z.string().trim().min(1).max(150).default('Name Picker'),
    names: z.array(z.string().trim().min(1).max(120)).min(1).max(500),
    removePicked: z.boolean(),
    version: z.number().int().min(0),
  })
  .strict();
export const namePickerPickSchema = z
  .object({
    requestId: z.uuid(),
    version: z.number().int().min(1),
    decision: z.object({ drawId: z.uuid(), remove: z.boolean() }).strict().optional(),
  })
  .strict();
export type NamePickerDecision = NonNullable<z.infer<typeof namePickerPickSchema>['decision']>;
export function parsePickerNames(text: string, separator: 'lines' | 'spaces' = 'lines'): string[] {
  const names = text.split(separator === 'spaces' ? /[\s,;]+/u : /[,;\r\n]+/u);
  const unique = new Map<string, string>();
  for (const entry of names) {
    const name = entry.trim().replace(/\s+/gu, ' ');
    if (name && !unique.has(name.toLowerCase())) unique.set(name.toLowerCase(), name);
  }
  return [...unique.values()];
}
export interface NamePickerDraw {
  id: string;
  startsAt: string;
  revealAt: string;
  wheelNames: string[];
  targetSegment: number;
  winner: { name: string; segment: number } | null;
}
export interface NamePickerState {
  serverTime: string;
  title: string;
  names: string[];
  draw: NamePickerDraw | null;
}
export interface NamePickerAdminState extends NamePickerState {
  list: { names: string[]; removePicked: boolean; version: number; spinDurationMs: number };
  history: { id: string; name: string; pickedAt: string }[];
}
export * from './bingo.js';
export * from './judging.js';
export * from './audience-voting.js';

export * from './question-game.js';
