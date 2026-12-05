import { access, readdir, readFile, rm } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { dts } from "rolldown-plugin-dts";

// Keep SDK, React, and runtime dependencies external: consumers supply their own instances.
const external = (id) => !id.startsWith(".") && !isAbsolute(id) && !id.startsWith("\0");

async function discoverLocaleEntries(srcDir) {
  const localeDir = join(srcDir, "locale");
  try {
    await access(localeDir);
  } catch {
    return {};
  }
  const files = (await readdir(localeDir)).filter((f) => f.endsWith(".ts")).sort();
  const entries = {};
  for (const file of files) {
    const base = file.slice(0, -3);
    entries[`locale/${base}`] = join(localeDir, file);
  }
  return entries;
}

export async function buildPackage(root = process.cwd()) {
  root = resolve(root);
  const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const srcDir = join(root, "src");
  const entry = join(srcDir, "index.ts");
  const localeEntries = await discoverLocaleEntries(srcDir);
  const allEntries = { index: entry, ...localeEntries };

  await rm(join(root, "lib"), { recursive: true, force: true });
  await rm(join(root, "dist"), { recursive: true, force: true });

  const boundary = {
    name: "package-source-boundary",
    moduleParsed({ id }) {
      if (!isAbsolute(id)) return;
      const path = relative(root, id.split("?")[0]);
      if (path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) {
        throw new Error(`${manifest.name} bundles source outside its package: ${id}`);
      }
    },
  };

  const common = {
    root,
    configFile: false,
    envDir: false,
    logLevel: "warn",
    build: {
      copyPublicDir: false,
      emptyOutDir: false,
      sourcemap: false,
      target: "es2022",
      minify: false,
    },
  };

  // 1. ESM output -> lib/es/ (preserveModules for optimal tree-shaking)
  await build({
    ...common,
    plugins: [boundary],
    build: {
      ...common.build,
      outDir: join(root, "lib/es"),
      lib: {
        entry: allEntries,
        formats: ["es"],
      },
      rolldownOptions: {
        external,
        output: {
          preserveModules: true,
          preserveModulesRoot: srcDir,
          entryFileNames: "[name].js",
        },
      },
    },
  });

  // 2. CJS output -> lib/cjs/ (preserveModules with .cjs extension under "type": "module")
  await build({
    ...common,
    plugins: [boundary],
    build: {
      ...common.build,
      outDir: join(root, "lib/cjs"),
      lib: {
        entry: allEntries,
        formats: ["cjs"],
      },
      rolldownOptions: {
        external,
        output: {
          preserveModules: true,
          preserveModulesRoot: srcDir,
          entryFileNames: "[name].cjs",
          exports: "named",
        },
      },
    },
  });

  // 3. TypeScript declarations -> lib/types/ (single dedicated directory)
  await build({
    ...common,
    plugins: [
      boundary,
      dts({
        cwd: root,
        tsconfig: "tsconfig.build.json",
        emitDtsOnly: true,
        generator: "oxc",
        sourcemap: false,
        compilerOptions: { declarationMap: false, sourceMap: false, removeComments: false },
      }),
    ],
    oxc: { exclude: [/\.js$/u, /\.d\.[cm]?ts$/u] },
    build: {
      ...common.build,
      outDir: join(root, "lib/types"),
      lib: { entry: allEntries, formats: ["es"] },
      rolldownOptions: { external, output: { entryFileNames: "[name].js" } },
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildPackage();
}
