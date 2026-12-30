import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createApi, type Environment, type Project, type TokenInfo } from "./api";
import { SecretList } from "./SecretList";

type OpenProject = { token: string; project: Project };

// Tokens stay in this browser tab and are gone when it closes.
const STORAGE_KEY = "minivault-projects";
const loadProjects = (): OpenProject[] => JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");

export const App = () => {
  const [projects, setProjects] = useState(loadProjects);
  const [selectedId, setSelectedId] = useState(projects[0]?.project.id);
  const [adding, setAdding] = useState(false);
  const selected = projects.find((p) => p.project.id === selectedId);

  const open = (added: OpenProject) => {
    const next = [...projects.filter((p) => p.project.id !== added.project.id), added];
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setProjects(next);
    setSelectedId(added.project.id);
    setAdding(false);
  };

  return (
    <main>
      <header>
        <h1>MiniVault</h1>
        {selected && (
          <div className="row">
            <select
              aria-label="Project"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {projects.map(({ project }) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <button onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Open another"}</button>
          </div>
        )}
      </header>
      {(!selected || adding) && <OpenProjectForm onOpen={open} />}
      {selected && <ProjectView key={selected.token} {...selected} />}
      <footer>Learning project. Do not store real secrets in it.</footer>
    </main>
  );
};

const OpenProjectForm = ({ onOpen }: { onOpen: (project: OpenProject) => void }) => {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const { project } = await createApi(token.trim()).current();
      onOpen({ token: token.trim(), project });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <label htmlFor="token">Open a project with its token</label>
      <div className="row">
        <input
          id="token"
          className="grow"
          type="password"
          autoComplete="off"
          placeholder="mv_…"
          required
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <button className="primary">Open</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
};

const ProjectView = ({ token, project }: OpenProject) => {
  const api = useMemo(() => createApi(token), [token]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [access, setAccess] = useState<TokenInfo["access"]>();
  const [env, setEnv] = useState<string>();
  const [path, setPath] = useState("/");
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.current(), api.environments(project.id)]).then(
      ([{ token }, found]) => {
        setAccess(token.access);
        setEnvironments(found);
        // A limited token only gets its own environment here.
        setEnv(found[0]?.slug);
      },
      (e: Error) => setError(e.message),
    );
  }, [api, project.id]);

  return (
    <>
      <div className="row toolbar">
        <div className="tabs" role="group" aria-label="Environment">
          {environments.map(({ slug, name }) => (
            <button key={slug} aria-pressed={slug === env} onClick={() => setEnv(slug)}>
              {name}
            </button>
          ))}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setPath(String(new FormData(e.currentTarget).get("path")).trim() || "/");
          }}
        >
          <label htmlFor="path">Folder</label>
          <input id="path" name="path" className="mono" size={14} defaultValue={path} />
          <button>Go</button>
        </form>
      </div>
      {error && <p role="alert">{error}</p>}
      {/* The key starts fresh for each place, so a revealed value never carries over. */}
      {env && access && (
        <SecretList
          key={`${env}:${path}`}
          api={api}
          env={env}
          path={path}
          canWrite={access !== "read"}
        />
      )}
    </>
  );
};
