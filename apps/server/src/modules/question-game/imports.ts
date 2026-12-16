import { parse } from 'csv-parse/sync';
import { questionCsvHeaders, questionPresetLimit, questionSchema } from '@wheel/shared';
import { HttpError } from '../../middleware/errors.js';

export function parseQuestionCsv(file: Express.Multer.File | undefined) {
  if (!file?.originalname.toLowerCase().endsWith('.csv'))
    throw new HttpError(400, 'Choose a CSV file.');

  let records: string[][];
  try {
    records = parse(new TextDecoder('utf-8', { fatal: true }).decode(file.buffer), {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 10000,
      to: questionPresetLimit + 2,
    });
  } catch {
    throw new HttpError(400, 'Read a valid UTF-8 CSV with one question and six columns per row.');
  }
  const [header, ...rows] = records;
  const names = header?.map((column) => column.trim().toLowerCase());
  if (
    names?.length !== questionCsvHeaders.length ||
    !questionCsvHeaders.every((name) => names.includes(name))
  )
    throw new HttpError(400, `Use these CSV headers: ${questionCsvHeaders.join(', ')}.`);
  if (!rows.length || rows.length > questionPresetLimit)
    throw new HttpError(400, `Include 1 to ${questionPresetLimit} questions in the CSV.`);
  return rows.map((row, index) => {
    const { question, a, b, c, d, correct_answer } = Object.fromEntries(
      names.map((name, column) => [name, row[column]]),
    );
    const validated = questionSchema.safeParse({
      question,
      answers: [a, b, c, d],
      correctAnswer: correct_answer?.trim().toUpperCase(),
    });
    if (!validated.success)
      throw new HttpError(
        400,
        `CSV row ${index + 2} needs a question (up to 500 characters), four answers (up to 180 each), and a correct answer of A, B, C, or D.`,
      );
    return validated.data;
  });
}
