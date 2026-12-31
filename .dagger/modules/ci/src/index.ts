// Scorer CI checks for `dagger check`: docs/ci.md
import { dag as core, Workspace, Directory, Container } from "@dagger.io/core"
import { object, func, check } from "@dagger.io/module"

const NODE_IMAGE = "node:20-trixie-slim" // = release.yml node-version. latest: https://hub.docker.com/_/node (checked 2026-12-31)

@object()
export class Ci {
  source: Directory

  constructor(ws: Workspace) {
    this.source = ws.directory("/", { exclude: ["**/node_modules", "**/.git", ".dagger", "dist", ".expo"], gitignore: true })
  }

  /** The app with its locked npm packages installed. */
  @func()
  app(): Container {
    return core
      .container()
      .from(NODE_IMAGE)
      .withMountedCache("/root/.npm", core.cacheVolume("npm"))
      .withDirectory("/src", this.source)
      .withWorkdir("/src")
      .withExec(["npm", "ci"])
  }

  /** Static web build, as release.yml exports it: docs/ci.md#web-build */
  @func()
  web(): Directory {
    return this.app().withExec(["npx", "expo", "export", "--platform", "web"]).directory("dist")
  }

  /** The web build succeeds. */
  @func()
  @check()
  async webBuild(): Promise<void> {
    await this.web().sync()
  }
}
