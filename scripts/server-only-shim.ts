import Module from "node:module";

type ModuleLoader = (request: string, parent: unknown, isMain: boolean) => unknown;
const moduleInternals = Module as unknown as { _load: ModuleLoader };
const originalLoad = moduleInternals._load;
moduleInternals._load = function load(this: unknown, request: string, parent: unknown, isMain: boolean): unknown {
  if (request === "server-only" || request.includes(`${process.platform === "win32" ? "\\" : "/"}server-only`)) return {};
  return originalLoad.call(this, request, parent, isMain);
} as ModuleLoader;
