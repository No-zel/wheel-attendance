import { useState } from 'react';
import {
  answerLetters,
  questionCsvHeaders,
  questionPresetLimit,
  type GameQuestion,
  type QuestionGameAdminState,
} from '@wheel/shared';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { newRequestId } from '../../lib/requestId';
import { api } from '../../services/api';

export function QuestionCsvImport({
  path,
  version,
  savedCount,
  onClose,
  onImport,
}: {
  path: string;
  version: number;
  savedCount: number;
  onClose: () => void;
  onImport: (state: QuestionGameAdminState, count: number) => void;
}) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<{
    questions: GameQuestion[];
    version: number;
    id: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const available = questionPresetLimit - savedCount;
  const stale = !!preview && preview.version !== version;
  const tooMany = !!preview && preview.questions.length > available;

  async function read() {
    if (!file || busy) return;
    setPreview(undefined);
    setError('');
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api<{ questions: GameQuestion[] }>(`${path}/presets/import/preview`, {
        method: 'POST',
        body,
      });
      setPreview({ questions: result.questions, version, id: newRequestId() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!file || !preview || busy || stale || tooMany) return;
    setError('');
    setBusy(true);
    try {
      const query = new URLSearchParams({
        version: String(preview.version),
        requestId: preview.id,
      });
      const body = new FormData();
      body.append('file', file);
      const state = await api<QuestionGameAdminState>(`${path}/presets/import?${query}`, {
        method: 'POST',
        body,
      });
      onImport(state, preview.questions.length);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Import question CSV"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p>Use these headers and enter A, B, C, or D in the correct answer column.</p>
      <p>
        <code>{questionCsvHeaders.join(',')}</code>
      </p>
      <label>
        Question CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0]);
            setPreview(undefined);
            setError('');
          }}
        />
      </label>
      <div className="inline-actions wrap">
        <Button
          type="button"
          variant="outline"
          disabled={!file || busy}
          onClick={() => void read()}
        >
          Preview CSV
        </Button>
        <Button
          type="button"
          disabled={!preview || busy || stale || tooMany}
          onClick={() => void commit()}
        >
          {preview
            ? `Import ${preview.questions.length} ${preview.questions.length === 1 ? 'question' : 'questions'}`
            : 'Import questions'}
        </Button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <>
          {stale && <p role="status">Presets changed. Preview the CSV again to import it.</p>}
          {tooMany && <p role="status">Only {available} preset slots are available.</p>}
          <ol aria-label="Question CSV preview" className="question-csv-preview">
            {preview.questions.map((item, index) => (
              <li key={index}>
                <strong>{item.question}</strong>
                <p>
                  Correct answer {item.correctAnswer} ·{' '}
                  {item.answers[answerLetters.indexOf(item.correctAnswer)]}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </Modal>
  );
}
