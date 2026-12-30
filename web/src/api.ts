export type Location = { env: string; path: string };
export type Project = { id: string; name: string };
export type TokenInfo = { access: "read" | "write" | "owner"; env: string | null };
export type Import = { id: string; source: Location; hidden: boolean };
export type Environment = { id: string; name: string; slug: string };
export type Secret = {
  id: string;
  key: string;
  version: number;
  value?: string;
  importedFrom: Location | null;
};
export type Version = { version: number; createdAt: string; value?: string };

export const createApi = (token: string) => {
  const call = async <T,>(method: string, url: string, body?: object): Promise<T> => {
    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { "content-type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    }).catch(() => {
      throw new Error("Could not reach the server");
    });
    const data = await response.json().catch(() => undefined);
    if (!response.ok) throw new Error(data?.message ?? `The server answered ${response.status}`);
    return data;
  };

  return {
    current: () => call<{ project: Project; token: TokenInfo }>("GET", "/projects/current"),
    environments: async (projectId: string) =>
      (await call<{ environments: Environment[] }>("GET", `/projects/${projectId}/environments`))
        .environments,
    list: (location: Location) =>
      call<{ secrets: Secret[]; imports: Import[] }>(
        "GET",
        `/secrets?${new URLSearchParams(location)}`,
      ),
    reveal: async (id: string) =>
      (await call<{ secret: Secret }>("GET", `/secrets/${id}`)).secret.value!,
    create: (location: Location, key: string, value: string) =>
      call("POST", "/secrets", { ...location, key, value }),
    update: (id: string, value: string) => call("PATCH", `/secrets/${id}`, { value }),
    versions: async (id: string) =>
      (await call<{ versions: Version[] }>("GET", `/secrets/${id}/versions?values=true`)).versions,
    rollback: (id: string, version: number) =>
      call("POST", `/secrets/${id}/rollback`, { version }),
  };
};

export type Api = ReturnType<typeof createApi>;
