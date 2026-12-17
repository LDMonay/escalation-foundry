/**
 * @module barks
 *
 * Runtime behavior for "barks" — sound effects bound to triggers (the term comes from RTS games). A bark
 * is a reusable wrapper: the `bark` item type ({@link module:data/bark}) holds the sounds and can be
 * stored in a compendium, embedded on an actor, or copied into another item's private `system.bark`.
 *
 * Sound files are loaded lazily, only when a bark is played. This trades a slight delay at playback for
 * not preloading every sound when a sheet opens.
 *
 * Triggers are wired to game events by {@link registerBarkTriggers}. Every bark is played *locally* on
 * each client and gated by that client's `barkTriggers` setting (Never / Controlled pawns / All) plus the
 * rule that a hidden pawn never barks. "For all players" triggers (Dying/Revived, item Using/Reloading/
 * Wielding) therefore rely on document hooks that fire on every client — not on broadcast playback, which
 * could not respect each listener's own setting. "Player making the action" triggers (Selected/Clicked/
 * Targeted/Moving) are driven by UI interaction and play only on the acting client.
 */

import { SYSTEM } from "./const.mjs";

/**
 * Resolve the sound entries a document contributes, wherever its bark lives:
 * - a `bark` item stores them at `system.sounds`;
 * - an actor embeds a bark item, reached via {@link ESCActor#bark};
 * - any other item keeps a private copy at `system.bark.sounds`.
 *
 * @param {ClientDocument} document - The bark item, actor, or bark-bearing item.
 * @returns {Array<{ trigger: string, path: string, volume: number }>} The document's sound entries.
 */
export function resolveBarkSounds(document) {
    if (!document) return [];
    if (document.type === "bark") return document.system?.sounds ?? [];
    if (document.documentName === "Actor") return document.bark?.system?.sounds ?? [];
    return document.system?.bark?.sounds ?? [];
}

/**
 * The playable sound entries a document contributes for a given trigger (those referencing a file).
 *
 * @param {ClientDocument} document - The bark item, actor, or bark-bearing item.
 * @param {string} trigger - The trigger id to filter by.
 * @returns {Array<{ trigger: string, path: string, volume: number }>} Matching, playable sound entries.
 */
export function getBarkSounds(document, trigger) {
    return resolveBarkSounds(document).filter((sound) => sound.trigger === trigger && sound.path);
}

/**
 * Play one of a document's barks for the given trigger. When several sounds share the trigger, one is
 * chosen at random. Does nothing if the document has no matching sound.
 *
 * @param {ClientDocument} document - The bark item, actor, or bark-bearing item.
 * @param {string} trigger - The trigger id that fired.
 * @param {object} [options]
 * @param {TokenDocument|foundry.canvas.placeables.Token} [options.token] - The pawn the sound is tied to.
 *   When given (and on-canvas), the bark plays from that pawn's position and fades with the listener's
 *   distance, out to the trigger's configured radius; otherwise it plays flat, at full volume.
 * @param {boolean} [options.broadcast=false] - Whether to play for all connected clients. Defaults to
 *   local-only playback.
 * @returns {Promise<foundry.audio.Sound|null>} The played sound, or `null` if nothing matched.
 */
export async function playBark(document, trigger, { token = null, broadcast = false } = {}) {
    const candidates = getBarkSounds(document, trigger);
    if (!candidates.length) return null;
    const sound = candidates[Math.floor(Math.random() * candidates.length)];
    return playSound(sound.path, { volume: sound.volume, broadcast, token, radius: barkRadiusFor(trigger) });
}

/** The world setting holding each radius group's value, in grid squares. */
const BARK_RADIUS_SETTINGS = {
    itemUse: "barkRadiusItemUse",
    clicked: "barkRadiusClicked",
    death: "barkRadiusDeath",
};

/** Radius used by triggers that belong to no group; they only ever play for the pawn's own controller. */
const DEFAULT_BARK_RADIUS = 20;

/**
 * How far a trigger's bark carries, in grid squares. The group comes from
 * {@link ESCALATION.barkRadiusGroups} and its distance from the matching world setting.
 *
 * @param {string} trigger - The trigger id that fired.
 * @returns {number} The audible radius in grid squares.
 */
export function barkRadiusFor(trigger) {
    const setting = BARK_RADIUS_SETTINGS[CONFIG.ESCALATION.barkRadiusGroups[trigger]];
    return setting ? game.settings.get(SYSTEM.ID, setting) : DEFAULT_BARK_RADIUS;
}

/**
 * Play a single sound file, loading it on demand. Local-only by default so the sheet's preview button
 * only plays for the client that clicked it. When a `token` on the active canvas is supplied and the sound
 * is not broadcast, playback is positional — emitted from the token's centre and attenuated by the
 * listener's distance from it, out to `radius` — so a bark fades with how far away the pawn is. Foundry's
 * positional audio is volume-only: there is no stereo panning, so a bark carries no sense of direction.
 *
 * A listener is a controlled token, or (for non-GMs with nothing selected) any owned, visible token. A
 * player with no pawn on the scene has no listener and hears nothing. The `barkGmAlways` setting keeps a GM
 * exempt from all of that, hearing every bark at full volume.
 *
 * @param {string} path - The audio file path.
 * @param {object} [options]
 * @param {number} [options.volume=0.8] - Playback volume, 0–1.
 * @param {boolean} [options.broadcast=false] - Whether to broadcast to other clients.
 * @param {TokenDocument|foundry.canvas.placeables.Token} [options.token] - The pawn to emit the sound from.
 * @param {number} [options.radius] - Audible radius in grid squares. Defaults to {@link DEFAULT_BARK_RADIUS}.
 * @returns {Promise<foundry.audio.Sound|null>} The played sound, or `null` if no path was given.
 */
export async function playSound(path, { volume = 0.8, broadcast = false, token = null, radius } = {}) {
    if (!path) return null;
    if (!broadcast && token && canvas?.ready) {
        const placeable = token instanceof foundry.canvas.placeables.Token ? token : (token.object ?? null);
        const origin = placeable?.center;
        if (origin) {
            // `playAtPosition` measures its radius in the scene's distance units (feet, metres, ...), so
            // convert from grid squares using the scene's own distance-per-square.
            const distance = (radius ?? DEFAULT_BARK_RADIUS) * (canvas.grid?.distance ?? 1);
            const gmAlways = game.settings.get(SYSTEM.ID, "barkGmAlways");
            return canvas.sounds.playAtPosition(path, origin, distance, { volume, walls: false, gmAlways });
        }
    }
    return foundry.audio.AudioHelper.play({ src: path, volume, autoplay: true, loop: false }, broadcast);
}

/**
 * Append a new, empty sound entry to a document's sounds array and persist it.
 *
 * @param {ClientDocument} document - The document to update (a bark item or a bark-bearing item).
 * @param {string} path - The dot-path of the sounds array (e.g. `"system.sounds"` or `"system.bark.sounds"`).
 * @param {Record<string, string>} triggers - The valid triggers; the first is the new entry's default.
 * @returns {Promise<ClientDocument>} The updated document.
 */
export async function createBarkSound(document, path, triggers) {
    const sounds = foundry.utils.deepClone(foundry.utils.getProperty(document.toObject(), path) ?? []);
    sounds.push({ trigger: Object.keys(triggers)[0], path: "", volume: 0.8 });
    return document.update({ [path]: sounds });
}

/**
 * Remove the sound entry at the given index from a document's sounds array and persist it.
 *
 * @param {ClientDocument} document - The document to update.
 * @param {string} path - The dot-path of the sounds array.
 * @param {number} index - The index of the entry to remove.
 * @returns {Promise<ClientDocument>} The updated document.
 */
export async function deleteBarkSound(document, path, index) {
    const sounds = foundry.utils.deepClone(foundry.utils.getProperty(document.toObject(), path) ?? []);
    if (Number.isNaN(index) || index < 0 || index >= sounds.length) return document;
    sounds.splice(index, 1);
    return document.update({ [path]: sounds });
}

/**
 * Preview the sound configured in a bark editor row, reading the current (possibly unsaved) path and
 * volume straight from the row's inputs so a just-picked file plays without waiting for a re-render.
 * Plays locally only.
 *
 * @param {HTMLElement} row - The `.bark-row` element.
 * @returns {Promise<foundry.audio.Sound|null>} The played sound, or `null` if the row has no file.
 */
export function previewBarkRow(row) {
    const pathEl = row?.querySelector("file-picker") ?? row?.querySelector("[name$='.path']");
    const path = pathEl?.value;
    const volume = Number(row?.querySelector("[name$='.volume']")?.value ?? 0.8);
    return playSound(path, { volume });
}

/* -------------------------------------------- */
/*  Trigger wiring                              */
/* -------------------------------------------- */

/** The status ids whose application/removal fires the Dying/Revived actor triggers. */
const DYING_STATUSES = new Set(["dead", "unconscious"]);

/**
 * Whether this client should play a bark for the given pawn, per its `barkTriggers` setting and the
 * "a hidden pawn never barks" rule. "Controlled pawns" restricts playback to pawns this client owns.
 *
 * @param {ESCActor|null} actor - The pawn's actor, used as the ownership fallback when no token is known.
 * @param {TokenDocument|foundry.canvas.placeables.Token|null} token - The pawn's token, if one is known.
 * @returns {boolean} Whether the bark may play on this client.
 */
function barkAllowed(actor, token) {
    const mode = game.settings.get(SYSTEM.ID, "barkTriggers");
    if (mode === "never") return false;
    const doc = token?.document ?? token ?? null; // normalize placeable -> TokenDocument
    if (doc?.hidden) return false; // a hidden pawn plays no barks, for any trigger
    if (mode === "all") return true;
    // "controlled": only pawns this client controls (owns) bark.
    return Boolean(doc?.isOwner ?? actor?.isOwner);
}

/**
 * Resolve a representative token for an actor when a trigger did not supply one, so ownership and the
 * hidden check have something to key off. Prefers the actor's own token (unlinked) then its first active
 * token on the canvas.
 *
 * @param {ESCActor|null} actor
 * @param {TokenDocument|foundry.canvas.placeables.Token|null} token
 * @returns {TokenDocument|foundry.canvas.placeables.Token|null}
 */
function resolveBarkToken(actor, token) {
    if (token) return token;
    return actor?.token ?? actor?.getActiveTokens?.()[0] ?? null;
}

/**
 * Play an actor's bark for a trigger on this client, subject to the client's gating and the
 * "Odds of actor barks" chance (which applies only to actor triggers, never item ones).
 *
 * @param {ESCActor|null} actor - The actor whose bark should play.
 * @param {string} trigger - The trigger id that fired.
 * @param {object} [options]
 * @param {TokenDocument|foundry.canvas.placeables.Token} [options.token] - The specific pawn token, if known.
 * @returns {Promise<foundry.audio.Sound|null>}
 */
export async function triggerActorBark(actor, trigger, { token } = {}) {
    if (!actor) return null;
    token = resolveBarkToken(actor, token);
    if (!barkAllowed(actor, token)) return null;
    // Per-client "Odds of actor barks": 0 never fires, 1 always fires (Math.random() is in [0, 1)).
    if (!(Math.random() < game.settings.get(SYSTEM.ID, "actorBarkOdds"))) return null;
    return playBark(actor, trigger, { token });
}

/**
 * Play an item's bark for a trigger on this client, gated on the item's owning actor/pawn.
 *
 * @param {ESCItem|null} item - The item whose private bark should play.
 * @param {string} trigger - The trigger id that fired.
 * @param {object} [options]
 * @param {TokenDocument|foundry.canvas.placeables.Token} [options.token] - The specific pawn token, if known.
 * @returns {Promise<foundry.audio.Sound|null>}
 */
export async function triggerItemBark(item, trigger, { token } = {}) {
    if (!item) return null;
    const actor = item.actor ?? null;
    token = resolveBarkToken(actor, token);
    if (!barkAllowed(actor, token)) return null;
    return playBark(item, trigger, { token });
}

/**
 * Map a token's disposition to the matching "Clicked" trigger. Secret is grouped with Neutral.
 *
 * @param {TokenDocument} tokenDoc
 * @returns {string} The clicked-trigger id.
 */
export function clickedTriggerFor(tokenDoc) {
    const D = CONST.TOKEN_DISPOSITIONS;
    switch (tokenDoc?.disposition) {
        case D.FRIENDLY:
            return "clickedFriendly";
        case D.HOSTILE:
            return "clickedHostile";
        default:
            // Neutral and Secret both read as "Neutral".
            return "clickedNeutral";
    }
}

/**
 * The "Selected" trigger for an actor: the injured variant when the actor is below half health and has an
 * injured-variant sound configured, otherwise the standard "Selected".
 *
 * @param {ESCActor} actor
 * @returns {string} `"selectedInjured"` or `"selected"`.
 */
export function selectedTriggerFor(actor) {
    const health = actor?.system?.health;
    const injured = health && health.max > 0 && health.value < health.max * 0.5;
    if (injured && getBarkSounds(actor, "selectedInjured").length) return "selectedInjured";
    return "selected";
}

/**
 * Actor ids whose Dying/Revived barks are currently suppressed because the pawn or actor is mid teardown.
 * Deleting a token/actor cascades effect deletions that would otherwise fire a stray "Revived"; bracketing
 * the deletion with these hooks skips them. Keyed by actor id (a synthetic token actor's id is unique to it,
 * so a stray leftover entry is harmless).
 *
 * @type {Set<string>}
 */
const _suppressedActorIds = new Set();

/** @param {ESCActor} [actor] - The actor being deleted (directly or via its token). */
function suppressActorBarks(actor) {
    if (actor?.id) _suppressedActorIds.add(actor.id);
}

/** @param {ESCActor} [actor] - The actor whose deletion has completed. */
function unsuppressActorBarks(actor) {
    if (actor?.id) _suppressedActorIds.delete(actor.id);
}

/**
 * Applying or removing a "Dead"/"Unconscious" status fires Dying/Revived for all players (each client
 * runs this hook and plays locally, gated by its own setting). Suppressed while the actor/token is being
 * torn down, so a cascade of effect deletions does not emit a stray "Revived".
 *
 * @param {ActiveEffect} effect - The created or deleted effect.
 * @param {boolean} applied - True when the status was applied (created), false when removed (deleted).
 */
function onStatusChange(effect, applied) {
    const actor = effect?.parent;
    if (actor?.documentName !== "Actor") return;
    if (_suppressedActorIds.has(actor.id)) return;
    const statuses = effect.statuses;
    if (!statuses?.size) return;
    if (!statuses.intersection(DYING_STATUSES).size) return;
    triggerActorBark(actor, applied ? "dying" : "revived");
}

/**
 * Making an item active (`system.handling` -> true) fires "Wielding" for all players.
 *
 * @param {ESCItem} item
 * @param {object} changed
 */
function onUpdateItem(item, changed) {
    if (foundry.utils.getProperty(changed, "system.handling") === true) triggerItemBark(item, "wielding");
}

/**
 * An item action's chat message fires the matching item trigger for all players: attacks/uses fire
 * "Using", reloads fire "Reloading". The message flags carry the item and originating token uuids.
 *
 * @param {ChatMessage} message
 */
function onCreateChatMessage(message) {
    const flags = message?.flags?.escalation;
    if (!flags?.actionType || !flags.itemId) return;
    let trigger;
    switch (flags.actionType) {
        case "reload":
            trigger = "reloading";
            break;
        case "attack":
        case "itemUse":
            trigger = "using";
            break;
        default:
            return;
    }
    const item = fromUuidSync(flags.itemId);
    if (!item) return;
    const token = flags.tokenId ? fromUuidSync(flags.tokenId) : null;
    triggerItemBark(item, trigger, { token });
}

/**
 * Taking a pawn as a target fires "Targeted" for the player doing the targeting, provided they do not own
 * that pawn — the bark answers the act of singling someone else's unit out, so marking up your own stays
 * silent. As with the "Clicked" triggers, a gamemaster owns every actor and so never fires this.
 *
 * Foundry broadcasts target changes, so `targetToken` is raised on every client for every user's targeting;
 * the `isSelf` check keeps playback on the acting client alone. Only acquiring a target barks — releasing
 * one does not.
 *
 * @param {User} user - The user whose target set changed.
 * @param {foundry.canvas.placeables.Token} token - The token that was targeted or untargeted.
 * @param {boolean} targeted - True when the token was taken as a target, false when released.
 */
function onTargetToken(user, token, targeted) {
    if (!targeted || !user?.isSelf) return;
    const actor = token?.actor;
    if (!actor || actor.isOwner) return;
    triggerActorBark(actor, "targeted", { token });
}

/**
 * Bind the bark triggers to game events. Called once at startup.
 *
 * The interaction-driven actor triggers — Selected, Clicked and Moving — are handled on the token itself
 * ({@link ESCToken}) so they fire only for the acting player and only on genuine clicks/drag-drops (not
 * box-select, keyboard nudges or programmatic moves). Targeted is the exception: core has no placeable-level
 * hook for it, so it is wired here to `targetToken` and narrowed to the acting client in the handler. The
 * remaining "for all players" triggers are wired here to document hooks that fire on every client.
 *
 * @returns {void}
 */
export function registerBarkTriggers() {
    Hooks.on("createActiveEffect", (effect) => onStatusChange(effect, true));
    Hooks.on("deleteActiveEffect", (effect) => onStatusChange(effect, false));
    Hooks.on("updateItem", onUpdateItem);
    Hooks.on("createChatMessage", onCreateChatMessage);
    Hooks.on("targetToken", onTargetToken);

    // Bracket token/actor deletion so cascading effect removals don't emit a stray "Revived".
    Hooks.on("preDeleteActor", suppressActorBarks);
    Hooks.on("deleteActor", unsuppressActorBarks);
    Hooks.on("preDeleteToken", (token) => suppressActorBarks(token.actor));
    Hooks.on("deleteToken", (token) => unsuppressActorBarks(token.actor));
}
