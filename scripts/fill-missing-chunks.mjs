// Write an empty module for every script the build lists but did not write.
//
// A shared chunk that holds only CSS (app/site.css, imported by the website
// pages) has an empty JavaScript half. The bundler drops that empty file but
// the RSC asset manifest still lists it as a dependency of those pages, so
// every page asked for /_next/static/chunks/site-<hash>.js and got a 404.
// An empty ES module is exactly what that chunk would contain.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BUILDS = [path.join(ROOT, "dist"), path.join(ROOT, "dist", "standalone", "dist")];

let filled = 0;
for (const build of BUILDS) {
  for (const manifest of ["server/__vite_rsc_assets_manifest.js", "server/ssr/__vite_rsc_assets_manifest.js"]) {
    const file = path.join(build, manifest);
    if (!existsSync(file)) continue;
    const refs = new Set(readFileSync(file, "utf8").match(/\/_next\/static\/[\w./-]+\.js/g) ?? []);
    for (const ref of refs) {
      const target = path.join(build, "client", ref);
      if (existsSync(target)) continue;
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, "export {};\n");
      console.log(`Filled missing chunk ${path.relative(ROOT, target)}`);
      filled++;
    }
  }
}
if (!filled) console.log("No missing chunks.");
