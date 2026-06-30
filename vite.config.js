import { defineConfig } from "vite";

function githubPagesBase() {
  if (!process.env.GITHUB_ACTIONS) return "/";
  const repositoryName = process.env.GITHUB_REPOSITORY?.split("/").at(-1);
  if (!repositoryName || repositoryName.endsWith(".github.io")) return "/";
  return `/${repositoryName}/`;
}

export default defineConfig({
  base: githubPagesBase(),
});
