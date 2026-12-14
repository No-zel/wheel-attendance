import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';
import { unzipSync, strFromU8 } from 'fflate';
import type { Knex } from 'knex';
import {
  participantImportSchema,
  type ParticipantInput,
  type ImportPreview,
  type ImportRowPreview,
} from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';
import { assertEditable, lockEvent } from '../events/management.js';
import { audit } from '../../utils/audit.js';
import { insertParticipant } from './service.js';

// Inspect the ZIP directory before an XLSX parser allocates decompressed XML.
function validateWorkbookZip(buffer: Buffer) {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error('Invalid ZIP');
  const entries = buffer.readUInt16LE(end + 10),
    size = buffer.readUInt32LE(end + 12),
    offset = buffer.readUInt32LE(end + 16);
  if (entries > 200 || entries === 0 || offset + size > end)
    throw new Error('Workbook too complex');
  let cursor = offset,
    total = 0;
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50)
      throw new Error('Invalid ZIP directory');
    const flags = buffer.readUInt16LE(cursor + 8),
      compressed = buffer.readUInt32LE(cursor + 20),
      uncompressed = buffer.readUInt32LE(cursor + 24);
    if (
      flags & 1 ||
      uncompressed === 0xffffffff ||
      uncompressed > 8 * 1024 * 1024 ||
      uncompressed > Math.max(compressed, 1) * 200
    )
      throw new Error('Unsupported ZIP entry');
    total += uncompressed;
    if (total > 16 * 1024 * 1024) throw new Error('Expanded workbook too large');
    cursor +=
      46 +
      buffer.readUInt16LE(cursor + 28) +
      buffer.readUInt16LE(cursor + 30) +
      buffer.readUInt16LE(cursor + 32);
  }
  const sheets = unzipSync(buffer, {
    filter: (file) => /^xl\/worksheets\/[^/]+\.xml$/.test(file.name),
  });
  for (const bytes of Object.values(sheets)) {
    const xml = strFromU8(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XML declarations');
    const cells = xml.match(/<(?:\w+:)?(?:row|c)\b[^>]*>/g) ?? [];
    if (cells.length > 2001 * 31) throw new Error('Too many cells');
    for (const cell of cells) {
      const ref = /\br=["']([A-Z]*)(\d+)["']/.exec(cell);
      if (!ref) continue;
      const column = [...ref[1]!].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0);
      if (Number(ref[2]) > 2001 || column > 30)
        throw new Error('Worksheet exceeds row or column limit');
    }
  }
}
export async function parseImport(buffer: Buffer, filename: string) {
  let rows: unknown[][];
  try {
    if (filename.toLowerCase().endsWith('.csv'))
      rows = parse(buffer, {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: false,
        max_record_size: 8192,
        to: 2002,
      });
    else if (filename.toLowerCase().endsWith('.xlsx')) {
      validateWorkbookZip(buffer);
      rows = await readSheet(buffer, 1);
    } else throw new Error('Unsupported format');
  } catch {
    throw new HttpError(
      400,
      'Upload a valid CSV or XLSX file (2 MB maximum). XLSX must contain a simple first worksheet without excessive expansion.',
    );
  }
  if (rows.length < 2 || rows.length > 2001 || !rows[0]?.length || rows[0].length > 30)
    throw new HttpError(400, 'Use a header row and 1–2,000 data rows, with at most 30 columns.');
  const text = (v: unknown) =>
    v == null ? '' : v instanceof Date ? v.toISOString() : String(v).trim();
  const headers = rows[0].map(text);
  if (headers.some((h) => !h || h.length > 100) || new Set(headers).size !== headers.length)
    throw new HttpError(400, 'Column headers must be unique, nonempty and at most 100 characters.');
  const data = rows.slice(1).map((r) => {
    if (r.length > headers.length)
      throw new HttpError(400, 'A row contains more cells than the header.');
    return headers.map((_, i) => {
      const value = text(r[i]);
      if (value.length > 2000) throw new HttpError(400, 'A cell exceeds 2,000 characters.');
      return value;
    });
  });
  return { headers, rows: data };
}
type PlannedImportRow = ImportRowPreview & { participantId?: string };

async function planImport(
  db: Knex,
  eventId: string,
  inputs: unknown[],
): Promise<Omit<ImportPreview, 'rows'> & { rows: PlannedImportRow[] }> {
  const event = await db('events').where('id', eventId).first();
  if (!event) throw new HttpError(404, 'Event not found.');
  assertEditable(event);
  const existing = await db('participants as p')
    .leftJoin('event_participants as ep', function () {
      this.on('ep.participant_id', '=', 'p.id').andOnVal('ep.event_id', '=', eventId);
    })
    .leftJoin('departments as d', 'd.id', 'p.department_id')
    .select(
      'p.id',
      'p.employee_id',
      'p.first_name',
      'p.middle_name',
      'p.last_name',
      'd.name as department',
      'ep.event_id',
      'ep.group_name',
    );
  const employees = new Map(
    existing.filter((p) => p.employee_id).map((p) => [String(p.employee_id).toUpperCase(), p]),
  );
  const guestKey = (
    p: Pick<ParticipantInput, 'firstName' | 'middleName' | 'lastName' | 'department'>,
  ) =>
    JSON.stringify(
      [[p.firstName, p.middleName, p.lastName].filter(Boolean).join(' '), p.department].map(
        (value) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase(),
      ),
    );
  const assignedGuests = new Map<string, { id: string; group_name: string | null } | null>();
  for (const person of existing.filter((p) => !p.employee_id && p.event_id)) {
    const key = guestKey({
      firstName: person.first_name,
      middleName: person.middle_name,
      lastName: person.last_name,
      department: person.department ?? '',
    });
    assignedGuests.set(key, assignedGuests.has(key) ? null : person);
  }
  const seen = new Set<string>();
  const rows: PlannedImportRow[] = inputs.map((input, i) => {
    const parsed = participantImportSchema.safeParse(input);
    if (!parsed.success)
      return {
        row: i + 2,
        data: null,
        state: 'invalid',
        issues: parsed.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`),
      };
    const p = parsed.data,
      key = p.employeeId ? `employee:${p.employeeId}` : `guest:${guestKey(p)}`;
    if (seen.has(key))
      return {
        row: i + 2,
        data: p,
        state: 'duplicate',
        issues: ['Repeated participant in this file.'],
      };
    seen.add(key);
    const employee = p.employeeId ? employees.get(p.employeeId) : undefined;
    const assigned = p.employeeId
      ? employee?.event_id
        ? employee
        : undefined
      : assignedGuests.get(guestKey(p));
    if (assigned && p.group && assigned.group_name !== p.group)
      return {
        row: i + 2,
        data: p,
        state: 'update-group',
        participantId: assigned.id,
        issues: ['Update the group for this event assignment.'],
      };
    if (assigned !== undefined)
      return {
        row: i + 2,
        data: p,
        state: 'duplicate',
        issues: [
          assigned === null
            ? 'More than one event participant matches this name and department.'
            : 'Already assigned to this event.',
        ],
      };
    return {
      row: i + 2,
      data: p,
      state: employee ? 'assign' : 'ready',
      participantId: employee?.id,
      issues: employee
        ? ['Existing employee profile will be assigned without modifying its details.']
        : [],
    };
  });
  const ready = rows.filter((r) => r.state !== 'invalid' && r.state !== 'duplicate').length;
  return { rows, ready, rejected: rows.length - ready };
}
export async function previewImport(
  db: Knex,
  eventId: string,
  inputs: unknown[],
): Promise<ImportPreview> {
  const { rows, ready, rejected } = await planImport(db, eventId, inputs);
  return {
    rows: rows.map(({ row, data, state, issues }) => ({ row, data, state, issues })),
    ready,
    rejected,
  };
}
export async function commitImport(db: Knex, actor: string, eventId: string, inputs: unknown[]) {
  return db.transaction(async (tx) => {
    assertEditable(await lockEvent(tx, eventId));
    // Revalidate inside the same transaction; the preview is advisory, never trusted.
    const preview = await planImport(tx, eventId, inputs);
    if (preview.rejected)
      throw new HttpError(
        409,
        'Import changed or contains invalid/duplicate rows. Preview again. No rows were imported.',
      );
    for (const row of preview.rows) {
      const input = row.data!;
      const group = input.group || null;
      if (row.state === 'update-group') {
        await tx('event_participants')
          .where({ event_id: eventId, participant_id: row.participantId! })
          .update({ group_name: group });
      } else if (row.state === 'assign') {
        await tx('event_participants').insert({
          event_id: eventId,
          participant_id: row.participantId!,
          group_name: group,
        });
      } else await insertParticipant(tx, eventId, input, group);
    }
    await audit(tx, actor, eventId, 'participants.imported', 'event', eventId, {
      count: preview.ready,
    });
    return { imported: preview.ready };
  });
}
