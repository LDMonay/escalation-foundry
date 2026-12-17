// Imports for side-effects
import "./less/escalation.less";
import "./module/hmr.mjs";

// Import ES module files
import { ESCALATION } from "./module/config.mjs";
import * as actions from "./module/actions/_module.mjs";
import * as barks from "./module/barks.mjs";
import * as applications from "./module/applications/_module.mjs";
import * as canvas from "./module/canvas/_module.mjs";
import * as dataModels from "./module/data/_module.mjs";
import * as dice from "./module/dice/_module.mjs";
import * as documents from "./module/documents/_module.mjs";
import * as sheets from "./module/sheets/_module.mjs";
import * as utils from "./module/utils.mjs";
import { applyDarkChatCards, ensureDefaultTeams, registerSettings } from "./module/settings.mjs";
import { applyEffectToControlledActors } from "./module/effects.mjs";
import { ensureWorldCompendiums } from "./module/world-packs.mjs";
import { registerSocket } from "./module/socket.mjs";
import { SYSTEM } from "./module/const.mjs";

// API
export { actions, barks, ESCALATION as config, dataModels, dice, documents, sheets };
globalThis.escalation = {
    actions,
    applications,
    barks,
    config: ESCALATION,
    dataModels,
    dice,
    documents,
    sheets,
    utils,
};

// Load tests in dev environment
if (import.meta.env.DEV) {
    await import("./module/tests/index.mjs");
}

Hooks.once("init", function () {
    console.log("Escalation | Initializing the battlefield...");

    CONFIG.ESCALATION = ESCALATION;

    // Actor configuration
    CONFIG.Actor.documentClass = documents.ESCActor;
    CONFIG.Actor.dataModels = {
        unit: dataModels.ESCUnit,
    };
    foundry.documents.collections.Actors.unregisterSheet("core", foundry.applications.sheets.ActorSheetV2);
    foundry.documents.collections.Actors.registerSheet("escalation", sheets.ESCUnitSheet, { makeDefault: true });

    // Item configuration
    CONFIG.Item.documentClass = documents.ESCItem;
    CONFIG.Item.dataModels = {
        ability: dataModels.ESCAbility,
        armor: dataModels.ESCArmor,
        bark: dataModels.ESCBark,
        equipment: dataModels.ESCEquipment,
        skill: dataModels.ESCSkill,
        unitTemplate: dataModels.ESCUnitTemplate,
        weapon: dataModels.ESCWeapon,
    };

    foundry.documents.collections.Items.unregisterSheet("core", foundry.applications.sheets.ItemSheetV2);
    foundry.documents.collections.Items.registerSheet("escalation", sheets.ESCItemSheet, {
        makeDefault: true,
        types: ["ability", "armor", "bark", "equipment", "skill", "weapon"],
    });
    // The unit template uses a dedicated sheet with Fields/Items/Effects tabs.
    foundry.documents.collections.Items.registerSheet("escalation", sheets.ESCUnitTemplateSheet, {
        makeDefault: true,
        types: ["unitTemplate"],
    });

    // Active Effects
    CONFIG.ActiveEffect.documentClass = documents.ESCActiveEffect;
    CONFIG.ActiveEffect.dataModels = {
        standard: dataModels.ESCStandardEffect,
        token: dataModels.ESCTokenEffect,
        stance: dataModels.ESCStanceEffect,
    };

    // Damage-over-Time reuses the core "custom" change type, but such changes must not alter the actor during
    // normal data preparation — they are applied once per round by ESCCombat#_applyDamageOverTime. Registering
    // a no-op handler makes Foundry route custom changes here instead of its default field application; without
    // it, a custom change targeting a real field (e.g. `system.health.value`) resets that field to its initial
    // value on every prep cycle (DataField#applyChange cleans the handler's `undefined` result back to `initial`).
    CONFIG.ActiveEffect.changeTypes ??= {};
    CONFIG.ActiveEffect.changeTypes.custom = {
        label: "EFFECT.CHANGES.TYPES.custom",
        defaultPriority: 0,
        handler: () => {},
    };
    foundry.applications.apps.DocumentSheetConfig.registerSheet(ActiveEffect, SYSTEM.ID, sheets.ESCActiveEffectConfig, {
        makeDefault: true,
    });
    // Ensure the Escalation ActiveEffect sheet is the runtime default even if a prior world preference exists.
    const aeSheetId = `${SYSTEM.ID}.${sheets.ESCActiveEffectConfig.name}`;
    const aeTypes = game.documentTypes?.ActiveEffect ?? [];
    for (const type of aeTypes) {
        const classes = CONFIG.ActiveEffect.sheetClasses?.[type];
        if (!classes?.[aeSheetId]) continue;
        for (const sheet of Object.values(classes)) sheet.default = false;
        classes[aeSheetId].default = true;
    }

    // Combat
    CONFIG.Combat.documentClass = documents.ESCCombat;
    CONFIG.Combatant.documentClass = documents.ESCCombatant;
    CONFIG.ui.combat = sheets.ESCCombatTracker;

    // Dice
    CONFIG.Dice.rolls.push(dice.DamageRoll);

    // Chat
    CONFIG.ChatMessage.documentClass = documents.ESCChatMessage;

    // Token
    CONFIG.Token.objectClass = canvas.ESCToken;
    CONFIG.Token.rulerClass = canvas.ESCTokenRuler;

    // Status effects: replace Foundry's defaults with the system's own set, and pin the DEFEATED
    // special status to "dead" so the combat tracker's skull button toggles the Dead status.
    // `CONFIG.statusEffects` is a Proxy that is simultaneously an array and an id-keyed record
    // (`Actor#toggleStatusEffect` looks statuses up as `CONFIG.statusEffects[id]`), so it must be
    // mutated in place — reassigning a plain array would break that string-key lookup.
    CONFIG.statusEffects.length = 0;
    for (const effect of ESCALATION.statusEffects) CONFIG.statusEffects.push(effect);
    CONFIG.specialStatusEffects.DEFEATED = "dead";

    // Compendium rows are built from the pack index, so the fields they show have to be indexed.
    applications.registerItemIndexFields();

    registerSettings();
    utils.preloadHandlebarsTemplates();

    Handlebars.registerHelper("sum", function (a, b) {
        return a + b;
    });
});

// Show point costs on the rows of Item compendiums.
Hooks.on("renderCompendium", applications.onRenderCompendium);

// Add the system's measured templates to the Regions control group. Core's own Measured Templates are
// deprecated in v14 and their control group is hidden, so templates live among the Region shapes now.
Hooks.on("getSceneControlButtons", canvas.onGetSceneControlButtons);

// Ctrl-hovering a pawn lists its active effects beside it. The hook fires once per genuine hover
// transition — core refuses hover while a mouse button is down, and broadcasts hover-out to every other
// placeable — so the panel is driven from it rather than from a Token override.
Hooks.on("hoverToken", (token, hovered) =>
    hovered ? canvas.ESCTokenEffectsTooltip.hoverIn(token) : canvas.ESCTokenEffectsTooltip.hoverOut(token),
);

Hooks.once("i18nInit", function () {
    console.log("Escalation | Initializing translations...");
    const toTranslate = ["damageTypes", "armorTypes", "weaponTypes"];
    for (const configMember of toTranslate) {
        for (const [key, value] of Object.entries(ESCALATION[configMember])) {
            ESCALATION[configMember][key] = game.i18n.localize(value);
        }
    }
});

Hooks.once("ready", async function () {
    // GM relay for edits players may make without write access to the document (a unit's Notes box).
    registerSocket();

    await ensureDefaultTeams();

    // Give the world its own copy of the discoverable compendiums, once.
    await ensureWorldCompendiums();

    // Reflect the stored dark-chat preference onto the body once the DOM is available.
    applyDarkChatCards();

    // Bind actor/item bark triggers to game events (each client plays locally, gated by its setting).
    barks.registerBarkTriggers();

    // Wait to register hotbar drop hook on ready so that modules could register earlier if they want to
    Hooks.on("hotbarDrop", (bar, data, slot) => {
        if (data.type === "Item") documents.ESCItem.createMacro(data, slot);
        return false;
    });
    console.log("Escalation | Activated Macro Drag&Drop");
});

/**
 * Normalize hook-provided HTML wrappers to a root element across Foundry versions.
 *
 * @param {HTMLElement | JQuery | object} html
 * @returns {HTMLElement | null}
 */
function getHookHtmlRoot(html) {
    if (html?.querySelector) return html;
    if (html?.[0]?.querySelector) return html[0];
    if (html?.element?.querySelector) return html.element;
    return null;
}

Hooks.on("renderChatLog", (_app, html, _data) => {
    const root = getHookHtmlRoot(html);
    if (!root) return;
    root.addEventListener("click", (event) => {
        const applyButton = event.target.closest(".escalation button.apply");
        if (applyButton) {
            const message = game.messages.get(applyButton.closest(".message").dataset.messageId);
            const applyAction = applyButton.dataset.action;

            // A standalone effect card (posted from the sheet's effect bar) carries the effect data on the
            // message itself rather than reconstructing an action, so handle it before touching `message.action`.
            if (applyAction === "applyActiveEffect") {
                const effectData = message.getFlag("escalation", "effectData");
                if (!effectData) return;
                return applyEffectToControlledActors(effectData, {
                    appliedFrom: message.getFlag("escalation", "effectUuid"),
                });
            }

            // A summary card posted by `ESCItem#displayInChat` has no action to reconstruct — it records the
            // item it was posted from, and its applied-effect buttons work straight off that item.
            if (applyAction === "effect" && !message.flags.escalation?.actionType) {
                const itemUuid = message.getFlag("escalation", "itemUuid");
                const effect = itemUuid ? fromUuidSync(itemUuid)?.effects.get(applyButton.dataset.effectId) : null;
                if (!effect) return;
                return applyEffectToControlledActors(effect.toObject(), { appliedFrom: effect.uuid });
            }

            /** @type {actions.EscalationAction} */
            const messageAction = message.action;
            switch (applyAction) {
                case "damage": {
                    const targetId = applyButton.dataset.targetId;
                    return messageAction.applyTargetDamage(targetId);
                }
                case "effect": {
                    const effectId = applyButton.dataset.effectId;
                    return messageAction.applyEffect(effectId);
                }
                case "jamWeapon": {
                    // Offered after a natural 1; disable the button locally once the weapon is jammed so the
                    // card reflects that the offer was taken (the flag itself lives on the item).
                    return messageAction.jamWeapon().then((item) => {
                        if (item?.system?.jammed) applyButton.disabled = true;
                    });
                }
            }
        }

        const description = event.target.closest(".escalation .description");
        if (description) {
            // Toggle expanded state
            description.querySelector(".description-content").classList.toggle("expanded");
        }
    });
});

// Conditionally expand item descriptions in chat messages according to user setting
Hooks.on("renderChatMessageHTML", (_message, html, _data) => {
    const root = getHookHtmlRoot(html);
    if (!root) return;

    const description = root.querySelector(".escalation .description");
    if (description) {
        const expandDescriptions = game.settings.get(SYSTEM.ID, "expandDescriptions");
        if (expandDescriptions) {
            description.querySelector(".description-content").classList.add("expanded");
        }
    }
});

// Tint status-effect icons in the Token HUD to match each status's configured `tint`. Core renders the
// raw icon and ignores `tint`, so a white SVG silhouette stays white. We recolor it by masking a solid
// tint fill with the icon shape; the img's own bitmap is swapped for a transparent pixel so the fill
// shows through the mask. Statuses without a `tint` are left untouched.
const TRANSPARENT_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
Hooks.on("renderTokenHUD", (_hud, html, _data) => {
    for (const control of html.querySelectorAll(".status-effects .effect-control[data-status-id]")) {
        const status = CONFIG.statusEffects[control.dataset.statusId];
        const tint = status?.tint;
        if (!tint) continue;

        const mask = `url("${status.img}") center / contain no-repeat`;
        control.style.backgroundColor = tint;
        control.style.mask = mask;
        control.style.webkitMask = mask;
        control.src = TRANSPARENT_PIXEL;
    }
});

// Append the actor's own "standard" Active Effects to the Token HUD status palette, after the basic
// statuses. Stances (drawn separately as the enlarged icon) and Token effects (level/amount stacks) are
// excluded. Effects that back one of the basic statuses already appear as a palette entry — identified by
// a shared status id — so they are skipped to avoid duplicates. Clicking a control toggles the effect's
// enabled/disabled state rather than adding or removing it.
Hooks.on("renderTokenHUD", (hud, html, _data) => {
    const actor = hud.object?.actor;
    if (!actor) return;

    const palette = html.querySelector(".status-effects");
    if (!palette) return;

    // Status ids already represented by a basic-status control, so their backing effects aren't duplicated.
    const statusIds = new Set(
        [...palette.querySelectorAll(".effect-control[data-status-id]")].map((c) => c.dataset.statusId),
    );

    for (const effect of actor.effects) {
        if (effect.type !== "standard") continue;
        if (effect.statuses.intersection(statusIds).size) continue;
        if (!effect.img) continue;

        const control = document.createElement("img");
        control.className = effect.disabled ? "effect-control" : "effect-control active";
        control.src = effect.img;
        control.dataset.effectId = effect.id;
        control.dataset.tooltipText = effect.name;
        control.addEventListener("click", async () => {
            await effect.update({ disabled: !effect.disabled });
            control.classList.toggle("active", !effect.disabled);
        });
        palette.insertAdjacentElement("beforeend", control);
    }
});

// Add a toggle done button to the token HUD
Hooks.on("renderTokenHUD", (hud, html, _data) => {
    const combatant = hud.object.combatant;
    if (!combatant) return;
    if (!combatant.combat.team?.combatants.includes(combatant)) return;

    const isDone = hud.object.combatant.system?.done ?? false;
    const toggleDoneButton = document.createElement("div");
    toggleDoneButton.classList.add("control-icon", "toggle-done", SYSTEM.ID);
    if (isDone) toggleDoneButton.classList.add("active");
    toggleDoneButton.dataset.tooltip = "ESC.Combat.Done";
    toggleDoneButton.innerHTML = `<i class="fas fa-check"></i>`;
    toggleDoneButton.addEventListener("click", async () => {
        await combatant.toggleDone();
        hud.render();
    });
    html.querySelector(".col.right").insertAdjacentElement("beforeend", toggleDoneButton);
});
