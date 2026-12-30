import type { Db, Tx } from "../db/connection.js";
import type { Encrypted } from "../lib/crypto.js";

export type Project = {
  id: string;
  name: string;
  slug: string;
  key_ciphertext: Buffer;
  key_iv: Buffer;
  key_auth_tag: Buffer;
  created_at: Date;
};

export const projectDALFactory = (db: Db) => ({
  async create(data: { name: string; slug: string; key: Encrypted }, tx: Tx): Promise<Project> {
    const [project] = await tx("projects")
      .insert({
        name: data.name,
        slug: data.slug,
        key_ciphertext: data.key.ciphertext,
        key_iv: data.key.iv,
        key_auth_tag: data.key.authTag,
      })
      .returning("*");
    return project;
  },

  findById(id: string, tx?: Tx): Promise<Project | undefined> {
    return (tx ?? db)("projects").where({ id }).first();
  },
});

export type ProjectDAL = ReturnType<typeof projectDALFactory>;
