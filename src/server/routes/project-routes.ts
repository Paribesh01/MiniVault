import type { FastifyInstance } from "fastify";
import type { Environment } from "../dal/environment-dal.js";
import type { Project } from "../dal/project-dal.js";
import { notFound } from "../lib/errors.js";
import type { Services } from "../services/index.js";
import { bearerToken } from "./auth.js";
import { createProjectBody, idParams } from "./schemas.js";

const showProject = ({ id, name, slug }: Project) => ({ id, name, slug });
const showEnvironment = ({ id, name, slug }: Environment) => ({ id, name, slug });

export const projectRoutes = (app: FastifyInstance, { auth, projects }: Services) => {
  app.post("/projects", async (request, reply) => {
    auth.checkAdmin(bearerToken(request));
    const created = await projects.create(createProjectBody.parse(request.body));
    return reply.status(201).send({
      project: showProject(created.project),
      environments: created.environments.map(showEnvironment),
      token: created.token,
    });
  });

  // Lets the CLI and web page find out which project a token opens.
  app.get("/projects/current", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    return { project: showProject(await projects.getProject(projectId)) };
  });

  app.get("/projects/:id/environments", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { id } = idParams.parse(request.params);
    if (id !== projectId) throw notFound("Project");
    return { environments: (await projects.listEnvironments(id)).map(showEnvironment) };
  });
};
