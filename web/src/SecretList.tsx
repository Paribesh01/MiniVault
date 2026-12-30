import { type FormEvent, Fragment, useCallback, useEffect, useState } from "react";
import type { Api, Import, Location, Secret, Version } from "./api";

const HIDDEN = "••••••••";

type ListProps = { api: Api; canWrite: boolean } & Location;

export const SecretList = ({ api, env, path, canWrite }: ListProps) => {
  const [found, setFound] = useState<{ secrets: Secret[]; imports: Import[] }>();
  const [error, setError] = useState("");

  const reload = useCallback(
    () => api.list({ env, path }).then(setFound, (e: Error) => setError(e.message)),
    [api, env, path],
  );
  useEffect(() => void reload(), [reload]);

  if (error) return <p role="alert">{error}</p>;
  if (!found) return <p>Loading…</p>;
  const { secrets, imports } = found;
  return (
    <>
      {!canWrite && <p className="note">This token is read-only.</p>}
      {imports
        .filter((i) => i.hidden)
        .map(({ id, source }) => (
          <p key={id} className="note">
            Secrets imported from {source.env}:{source.path} are left out, because this token can't
            read them.
          </p>
        ))}
      <div className="card table">
        {secrets.length === 0 ? (
          <p className="empty">No secrets here yet.{canWrite && " Add the first one below."}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Key</th>
                <th>Value</th>
                <th>Version</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {secrets.map((secret) => (
                // A new version gets a new row, which hides the value again.
                <SecretRow
                  key={`${secret.id}:${secret.version}`}
                  api={api}
                  secret={secret}
                  canEdit={canWrite && !secret.importedFrom}
                  onChange={reload}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
      {canWrite && <AddSecret api={api} location={{ env, path }} onAdd={reload} />}
    </>
  );
};

type RowProps = { api: Api; secret: Secret; canEdit: boolean; onChange: () => void };

const SecretRow = ({ api, secret, canEdit, onChange }: RowProps) => {
  const [value, setValue] = useState<string>();
  const [draft, setDraft] = useState<string>();
  const [versions, setVersions] = useState<Version[]>();
  const [error, setError] = useState("");

  const attempt = (action: () => Promise<void>) => async () => {
    setError("");
    await action().catch((e: Error) => setError(e.message));
  };
  const toggleValue = attempt(async () =>
    setValue(value === undefined ? await api.reveal(secret.id) : undefined),
  );
  const toggleVersions = attempt(async () =>
    setVersions(versions ? undefined : await api.versions(secret.id)),
  );
  const edit = attempt(async () => setDraft(await api.reveal(secret.id)));
  const save = attempt(async () => {
    await api.update(secret.id, draft!);
    onChange();
  });

  return (
    <Fragment>
      <tr>
        <td className="mono">
          {secret.key}
          {secret.importedFrom && (
            <small>
              from {secret.importedFrom.env}:{secret.importedFrom.path}
            </small>
          )}
        </td>
        <td className="mono value">
          {draft === undefined ? (
            (value ?? HIDDEN)
          ) : (
            <textarea
              aria-label={`New value for ${secret.key}`}
              autoFocus
              rows={Math.min(8, draft.split("\n").length)}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          )}
          {error && <p role="alert">{error}</p>}
        </td>
        <td>v{secret.version}</td>
        <td className="actions">
          {draft === undefined ? (
            <>
              <button onClick={toggleValue}>{value === undefined ? "Reveal" : "Hide"}</button>
              {/* An imported secret is edited in the folder it comes from. */}
              {canEdit && <button onClick={edit}>Edit</button>}
              <button aria-expanded={!!versions} onClick={toggleVersions}>
                Versions
              </button>
            </>
          ) : (
            <>
              <button className="primary" onClick={save}>
                Save
              </button>
              <button onClick={() => setDraft(undefined)}>Cancel</button>
            </>
          )}
        </td>
      </tr>
      {versions?.map((version) => (
        <VersionRow
          key={version.version}
          version={version}
          isCurrent={version.version === secret.version}
          onRollback={
            canEdit
              ? attempt(async () => {
                  await api.rollback(secret.id, version.version);
                  onChange();
                })
              : undefined
          }
        />
      ))}
    </Fragment>
  );
};

type VersionProps = { version: Version; isCurrent: boolean; onRollback?: () => void };

const VersionRow = ({ version, isCurrent, onRollback }: VersionProps) => {
  const [shown, setShown] = useState(false);
  return (
    <tr className="version">
      <td>{new Date(version.createdAt).toLocaleString()}</td>
      <td className="mono value">{shown ? version.value : HIDDEN}</td>
      <td>v{version.version}</td>
      <td className="actions">
        <button onClick={() => setShown(!shown)}>{shown ? "Hide" : "Reveal"}</button>
        {isCurrent ? (
          <span className="current">Current</span>
        ) : (
          onRollback && <button onClick={onRollback}>Roll back</button>
        )}
      </td>
    </tr>
  );
};

type AddProps = { api: Api; location: Location; onAdd: () => void };

const AddSecret = ({ api, location, onAdd }: AddProps) => {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api.create(location, key, value);
      setKey("");
      setValue("");
      setError("");
      onAdd();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="row top">
        <input
          aria-label="Key"
          className="mono"
          placeholder="DATABASE_URL"
          required
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <textarea
          aria-label="Value"
          className="mono grow"
          placeholder="Value"
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="primary">Add secret</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
};
