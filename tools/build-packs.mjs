/**
 * Compiles the JSON pack sources under `packs/<pack-name>/` into the LevelDB databases Foundry expects
 * at `dist/packs/<pack-name>/`, so they land in the deployed system directory via `deploy-build.mjs`.
 *
 * `classic-level` is a dev dependency pinned to the major version Foundry itself ships (3.x), so the
 * databases match what Foundry reads and the packs build anywhere, including the release workflow.
 */
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { ClassicLevel } from "classic-level";

const sourceRoot = path.resolve(process.cwd(), "packs");
const outputRoot = path.resolve(process.cwd(), "dist", "packs");

/**
 * The document collection a pack holds, derived from the pack's `type` in system.json. Only the types
 * this system actually ships are listed; extend as new packs are added.
 *
 * @type {Record<string, string>}
 */
const COLLECTIONS = {
    ActiveEffect: "effects",
    Item: "items",
    Actor: "actors",
    JournalEntry: "journal",
    RollTable: "tables",
    Macro: "macros",
};

/**
 * The embedded collections Foundry keeps in their own sublevel rather than inline in the parent document,
 * keyed by the sublevel the parent lives in. A parent record stores only the ids of its embedded documents,
 * and each embedded document gets its own key `!<parent sublevel>.<field>!<parent id>.<embedded id>`, so a
 * journal whose pages were written inline would open with no pages at all. Only the nestings this system
 * ships are listed; extend as new packs are added.
 *
 * @type {Record<string, string[]>}
 */
const EMBEDDED_COLLECTIONS = {
    journal: ["pages", "categories"],
    items: ["effects"],
    actors: ["items", "effects"],
    "actors.items": ["effects"],
    tables: ["results"],
};

/**
 * Turn one source document into the LevelDB records it is stored as, splitting embedded collections out of
 * the parent and replacing them with the ids Foundry expects to find there.
 *
 * @param {object} document - The document source, with its embedded collections still inline.
 * @param {string} sublevel - The sublevel the document belongs to, e.g. `journal` or `journal.pages`.
 * @param {string} key - The document's key within that sublevel: its id, prefixed by its parent's key.
 * @param {{type: "put", key: string, value: object}[]} records - The batch the records are collected into.
 * @returns {{type: "put", key: string, value: object}[]} The same batch, for convenience.
 */
function collectRecords(document, sublevel, key, records = []) {
    const source = { ...document };

    for (const field of EMBEDDED_COLLECTIONS[sublevel] ?? []) {
        const embedded = source[field];
        if (!Array.isArray(embedded)) continue;

        source[field] = embedded.map((child) => {
            if (!child._id) throw new Error(`An entry in "${sublevel}.${field}" of document ${key} has no _id.`);
            collectRecords(child, `${sublevel}.${field}`, `${key}.${child._id}`, records);
            return child._id;
        });
    }

    const fullKey = `!${sublevel}!${key}`;
    records.push({ type: "put", key: fullKey, value: { ...source, _key: fullKey } });
    return records;
}

const manifest = JSON.parse(await fs.readFile(path.resolve(process.cwd(), "static", "system.json"), "utf8"));

const packDirectories = await fs.readdir(sourceRoot, { withFileTypes: true }).catch(() => []);
let builtPacks = 0;

for (const entry of packDirectories) {
    if (!entry.isDirectory()) continue;

    const packName = entry.name;
    const declaration = manifest.packs.find((pack) => pack.name === packName);
    if (!declaration) {
        console.warn(`Skipping packs/${packName}: no matching entry in static/system.json.`);
        continue;
    }

    const collection = COLLECTIONS[declaration.type];
    if (!collection) throw new Error(`Pack "${packName}" has unsupported type "${declaration.type}".`);

    const files = (await fs.readdir(path.join(sourceRoot, packName))).filter((file) => file.endsWith(".json"));
    const documents = await Promise.all(
        files.map(async (file) => JSON.parse(await fs.readFile(path.join(sourceRoot, packName, file), "utf8"))),
    );

    const duplicates = documents.map((document) => document._id).filter((id, index, ids) => ids.indexOf(id) !== index);
    if (duplicates.length) throw new Error(`Pack "${packName}" has duplicate _id values: ${duplicates.join(", ")}`);

    // A stale database would keep documents that were deleted from the sources, so rebuild from scratch.
    const outputDirectory = path.join(outputRoot, packName);
    await fs.rm(outputDirectory, { recursive: true, force: true });
    await fs.mkdir(outputDirectory, { recursive: true });

    const database = new ClassicLevel(outputDirectory, { keyEncoding: "utf8", valueEncoding: "json" });
    const records = documents.flatMap((document) => collectRecords(document, collection, document._id));
    await database.batch(records);
    await database.close();

    console.log(`Built pack "${packName}" with ${documents.length} ${collection} (${records.length} records).`);
    builtPacks++;
}

console.log(`Compiled ${builtPacks} pack(s) into ${outputRoot}`);
