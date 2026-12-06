import fs from "node:fs";
import path from "node:path";
import { transform } from "lightningcss";

const root = "src";
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".css")) files.push(full);
  }
}

walk(root);

let failed = false;

for (const file of files) {
  try {
    transform({
      filename: file,
      code: Buffer.from(fs.readFileSync(file)),
      minify: true
    });
    console.log("PASS:", file);
  } catch (error) {
    failed = true;
    console.log("\nCSS ERROR:", file);
    console.log(error.message);
  }
}

if (!failed) console.log("\nAll individual CSS files passed.");
