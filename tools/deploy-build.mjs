import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { copy, ensureDir, pathExists } from "fs-extra";

// Release builds on CI only need `dist/`; there is no Foundry to deploy into.
if (process.env.CI) {
    console.log("CI detected, skipping deployment to a local Foundry.");
    process.exit(0);
}

const sourceDir = path.resolve(process.cwd(), "dist");
const targetDir = process.env.FOUNDRY_SYSTEM_PATH ?? "D:/FoundryVTT/FoundryData/Data/systems/escalation";

if (!(await pathExists(sourceDir))) {
    console.error(`Build output not found at ${sourceDir}. Run the build first.`);
    process.exit(1);
}

await ensureDir(targetDir);

// Deploy the code and assets first. A running Foundry holds its compendium databases open, so pack copying
// can fail — but that must not stop a plain code change from reaching the world, which only needs a reload.
const packsDir = path.join(sourceDir, "packs");
await copy(sourceDir, targetDir, {
    overwrite: true,
    filter: (src) => src !== packsDir && !src.startsWith(packsDir + path.sep),
});
console.log(`Copied build output from ${sourceDir} to ${targetDir}`);

const packs = await fs.readdir(packsDir).catch(() => []);
const locked = [];
for (const pack of packs) {
    try {
        // LevelDB names its manifest and log files by generation number, so merging a fresh database over an
        // older one leaves orphaned files behind and corrupts the pack. Replace it wholesale instead.
        await fs.rm(path.join(targetDir, "packs", pack), { recursive: true, force: true });
        await copy(path.join(packsDir, pack), path.join(targetDir, "packs", pack), { overwrite: true });
    } catch (error) {
        if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
        locked.push(pack);
    }
}

if (packs.length > locked.length) console.log(`Deployed ${packs.length - locked.length} of ${packs.length} pack(s).`);
if (locked.length) {
    console.error(
        `Could not deploy pack(s) ${locked.join(", ")} — the database is locked by a running Foundry. ` +
            `The code was deployed; shut Foundry down and re-run \`npm run build:packs && node ./tools/deploy-build.mjs\` to update the packs.`,
    );
    process.exit(1);
}
