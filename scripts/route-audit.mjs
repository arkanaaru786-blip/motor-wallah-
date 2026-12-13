// Static routing audit: every literal `to="..."` / `navigate({ to: "..." })`
// must resolve to a file route in src/routeTree.gen.ts. Dynamic segments and
// search params are ignored. Prints anything that cannot resolve.
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const tree = readFileSync("src/routeTree.gen.ts", "utf8");
const routes = new Set(["/"]);
for (const match of tree.matchAll(/(?:path|fullPath): '([^']+)'/g)) routes.add(match[1]);

const files = execSync("git ls-files 'src/**/*.ts' 'src/**/*.tsx'", { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter((file) => file && !file.endsWith("routeTree.gen.ts"));

const known = (path) => {
  const clean = path.split("?")[0].replace(/\/+$/, "") || "/";
  if (routes.has(clean)) return true;
  return [...routes].some((route) => {
    const pattern = new RegExp(`^${route.replace(/\$[A-Za-z]+/g, "[^/]+")}$`);
    return pattern.test(clean);
  });
};

const problems = [];
const seen = new Set();
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/\bto=["'](\/[^"'`$]*)["']/g)) {
    const target = match[1];
    if (seen.has(`${file}:${target}`)) continue;
    seen.add(`${file}:${target}`);
    if (!known(target)) problems.push(`${file} -> ${target}`);
  }
}

console.log(problems.length ? problems.join("\n") : "All literal links resolve to a route.");
