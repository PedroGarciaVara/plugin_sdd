import { access } from "node:fs/promises";

const major = Number(process.versions.node.split(".")[0]);
if (major !== 22) {
  console.error(`SDD v4 requiere Node.js 22; recibido ${process.version}.`);
  process.exit(1);
}

await access("package.json");
console.log(JSON.stringify({
  node: process.version,
  platform: process.platform,
  loopbackOnly: true,
  validationSources: [
    "scripts/check-node-version.mjs",
    "scripts/check-host-capabilities.mjs",
    "scripts/validation-manifest.mjs",
    "scripts/release-integrity.mjs",
  ],
}));
