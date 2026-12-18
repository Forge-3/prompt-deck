// Keeps the version in manifest.json equal to the one in package.json.
//   node scripts/version.ts            writes the manifest ("npm version" runs this)
//   node scripts/version.ts --check    fails when they differ
//   node scripts/version.ts --notes v1.2.3   also checks the tag and prints its release notes
import { readFileSync, writeFileSync } from "node:fs";

const MANIFEST = "com.forge3.prompt-deck.sdPlugin/manifest.json";
const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const text = readFileSync(MANIFEST, "utf8");
const manifest = JSON.parse(text) as { Version: string };
const expected = `${version}.0`; // Stream Deck wants four numbers
const [mode, tag] = process.argv.slice(2);

if (!mode) {
  writeFileSync(MANIFEST, text.replace(`"Version": "${manifest.Version}"`, `"Version": "${expected}"`));
} else {
  if (manifest.Version !== expected) throw new Error(`The manifest has ${manifest.Version}, package.json needs ${expected}.`);
  const section = readFileSync("CHANGELOG.md", "utf8").split(/^## /m).find((part) => part.startsWith(`${version}\n`));
  const notes = section?.slice(version.length).trim();
  if (!notes) throw new Error(`CHANGELOG.md has no notes for ${version}.`);
  if (mode === "--notes") {
    if (tag !== `v${version}`) throw new Error(`The tag is ${tag}, package.json has ${version}.`);
    console.log(notes);
  }
}
