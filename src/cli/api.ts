import type { Login } from "./login-file.js";

export type Location = { env: string; path: string };
export type Secret = {
  id: string;
  key: string;
  version: number;
  value?: string;
  importedFrom: Location | null;
};

export type Import = { source: Location; hidden: boolean };
export type Token = { id: string; name: string; access: string; env: string | null };

export type AuditEvent = {
  at: string;
  token: string;
  action: string;
  env: string | null;
  path: string | null;
  keys: string[];
  detail: string | null;
};

export const createApi = ({ server, token }: Login) => {
  const call = async <T>(method: string, path: string, body?: object): Promise<T> => {
    let response: Response;
    try {
      response = await fetch(new URL(path, server), {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body && { "content-type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
    } catch {
      throw new Error(`Could not reach the server at ${server}`);
    }
    const data = (await response.json().catch(() => undefined)) as
      | (T & { message?: string })
      | undefined;
    if (!response.ok) throw new Error(data?.message ?? `The server answered ${response.status}`);
    if (response.status === 204) return undefined as T;
    if (!data) throw new Error(`${server} does not look like a MiniVault server`);
    return data;
  };

  return {
    // Needs the admin token. The answer is the only time the project token is shown.
    createProject: (name: string) =>
      call<{ project: { name: string }; token: string }>("POST", "/projects", { name }),

    currentProject: () => call<{ project: { name: string }; token: Token }>("GET", "/projects/current"),

    listAudit: async (options: { limit: string; key?: string }) =>
      (await call<{ events: AuditEvent[] }>("GET", `/audit?${new URLSearchParams(options)}`))
        .events,

    listTokens: async () => (await call<{ tokens: Token[] }>("GET", "/tokens")).tokens,

    createToken: async (input: { name: string; access: string; env?: string }) =>
      (await call<{ token: string }>("POST", "/tokens", input)).token,

    cancelToken: (id: string) => call<void>("DELETE", `/tokens/${id}`),

    listSecrets(location: Location, withValues: boolean) {
      const query = new URLSearchParams({ ...location, values: String(withValues) });
      return call<{ secrets: Secret[]; imports: Import[] }>("GET", `/secrets?${query}`);
    },

    createSecret: (location: Location, key: string, value: string) =>
      call<{ secret: Secret }>("POST", "/secrets", { ...location, key, value }),

    updateSecret: (id: string, value: string) =>
      call<{ secret: Secret }>("PATCH", `/secrets/${id}`, { value }),
  };
};
