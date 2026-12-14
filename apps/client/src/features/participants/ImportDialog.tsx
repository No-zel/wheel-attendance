import { useState } from 'react';
import { importFields, type ImportField, type ImportPreview } from '@wheel/shared';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { api } from '../../services/api';
import { useWorkspaceRefresh } from '../../hooks/useWorkspaceRefresh';
export function ImportDialog({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const [file, setFile] = useState<{ headers: string[]; rows: string[][] } | null>(null),
    [mapping, setMapping] = useState<Partial<Record<ImportField, string>>>({}),
    [preview, setPreview] = useState<ImportPreview | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    refresh = useWorkspaceRefresh();
  async function upload(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError('');
    try {
      const result = await api<{ headers: string[]; rows: string[][] }>(
        '/participants/import/file',
        { method: 'POST', body: new FormData(e.currentTarget) },
      );
      setFile(result);
      const map: Partial<Record<ImportField, string>> = {};
      for (const field of importFields) {
        const header = result.headers.find(
          (h) => h.toLowerCase().replace(/[^a-z]/g, '') === field.toLowerCase(),
        );
        if (header) map[field] = header;
      }
      setMapping(map);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function validate() {
    if (!file) return;
    setPending(true);
    setError('');
    try {
      const rows = file.rows.map((row) =>
        Object.fromEntries(
          importFields.map((field) => [
            field,
            mapping[field]
              ? row[file.headers.indexOf(mapping[field]!)]
              : field === 'status'
                ? 'active'
                : '',
          ]),
        ),
      );
      setPreview(
        await api<ImportPreview>('/participants/import/preview', {
          method: 'POST',
          body: JSON.stringify({ eventId, rows }),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function commit() {
    if (!preview) return;
    setPending(true);
    setError('');
    try {
      const rows = preview.rows.flatMap(({ state, data }) =>
        data && state !== 'invalid' && state !== 'duplicate' ? [data] : [],
      );
      await api('/participants/import/commit', {
        method: 'POST',
        body: JSON.stringify({ eventId, rows }),
      });
      await refresh();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal title="Import participants" onClose={onClose} wide>
      <div className="editor-form">
        <ol className="import-steps">
          <li className={!file ? 'current' : ''}>1. Upload</li>
          <li className={file && !preview ? 'current' : ''}>2. Map columns</li>
          <li className={preview ? 'current' : ''}>3. Review & import</li>
        </ol>
        {!file ? (
          <form
            onSubmit={(e) => {
              void upload(e);
            }}
          >
            <label>
              CSV or XLSX file
              <input type="file" name="file" accept=".csv,.xlsx" required />
            </label>
            <p className="muted">
              Header row required. Maximum 2 MB, 2,000 participants and 30 columns. XLSX uses the
              first worksheet. Employee ID is optional. Keep IDs as text to preserve leading zeros.
            </p>
            <div className="modal-actions">
              <Button disabled={pending}>{pending ? 'Reading…' : 'Read file'}</Button>
            </div>
          </form>
        ) : !preview ? (
          <>
            <p>
              {file.rows.length} rows found. Map first and last name; leave other columns unused
              when appropriate.
            </p>
            <div className="form-grid">
              {importFields.map((field) => (
                <label key={field}>
                  {
                    {
                      employeeId: 'Employee ID',
                      firstName: 'First name',
                      middleName: 'Middle name',
                      lastName: 'Last name',
                      department: 'Department',
                      group: 'Group',
                      position: 'Position',
                      status: 'Status',
                    }[field]
                  }
                  <select
                    value={mapping[field] ?? ''}
                    onChange={(e) => setMapping({ ...mapping, [field]: e.target.value })}
                  >
                    <option value="">
                      Not mapped{field === 'status' ? ' · defaults to active' : ''}
                    </option>
                    {file.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <Button
                variant="outline"
                onClick={() => {
                  setFile(null);
                  setError('');
                }}
              >
                Change file
              </Button>
              <Button
                disabled={pending || !mapping.firstName || !mapping.lastName}
                onClick={() => {
                  void validate();
                }}
              >
                {pending ? 'Validating…' : 'Preview import'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="notice">
              {preview.ready} rows ready · {preview.rejected} excluded. Review new assignments and
              event group updates before importing.
            </div>
            <div className="import-preview table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>ROW</th>
                    <th>PARTICIPANT</th>
                    <th>EMPLOYEE ID</th>
                    <th>DEPARTMENT</th>
                    <th>GROUP</th>
                    <th>RESULT</th>
                    <th>DETAILS</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={row.row}>
                      <td>{row.row}</td>
                      <td>
                        {row.data ? `${row.data.firstName} ${row.data.lastName}` : 'Invalid data'}
                      </td>
                      <td>{row.data?.employeeId ?? 'No ID'}</td>
                      <td>{row.data?.department || '—'}</td>
                      <td>{row.data?.group || '—'}</td>
                      <td>{row.state === 'update-group' ? 'Update group' : row.state}</td>
                      <td className="wrap-cell">{row.issues.join(' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions">
              <Button variant="outline" onClick={() => setPreview(null)}>
                Back to mapping
              </Button>
              <Button
                disabled={pending || !preview.ready}
                onClick={() => {
                  void commit();
                }}
              >
                {pending ? 'Importing…' : `Import ${preview.ready} valid rows`}
              </Button>
            </div>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
