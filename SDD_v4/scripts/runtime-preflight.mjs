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
    "flujo_SDD/etapas/validate_runtime/check-node-version.mjs",
    "flujo_SDD/etapas/validate_host/check-host-capabilities.mjs",
    "flujo_SDD/etapas/prepare_validation_manifest/validation-manifest.mjs",
    "flujo_SDD/etapas/validate_release_integrity/release-integrity.mjs",
  ],
}));
