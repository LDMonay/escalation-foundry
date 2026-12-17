import { ItemCompendiumConfig } from "./applications/item-compendiums.mjs";
import { TeamsConfig } from "./applications/teams-config.mjs";
import { SYSTEM } from "./const.mjs";
import { Team } from "./data/combat.mjs";
import { ItemCompendiumSettings } from "./data/settings.mjs";

function getDefaultTeams() {
    return [
        { _id: "blufor", name: "BLUFOR", color: "#3f6db4", sort: 1 },
        { _id: "opfor", name: "OPFOR", color: "#b43f3f", sort: 2 },
    ];
}

export async function ensureDefaultTeams() {
    if (!game.user?.isGM) return;

    const teams = game.settings.get(SYSTEM.ID, "defaultTeams");
    if (teams.length) return;

    await game.settings.set(SYSTEM.ID, "defaultTeams", getDefaultTeams());
}

/**
 * Toggle the body class that switches this system's chat cards (and their messages) to the
 * dark palette. Reads the current setting when no explicit value is supplied.
 *
 * @param {boolean} [enabled] - The desired state; defaults to the stored `darkChatCards` setting.
 * @returns {void}
 */
export function applyDarkChatCards(enabled = game.settings.get(SYSTEM.ID, "darkChatCards")) {
    document.body?.classList.toggle("escalation-dark-chat", Boolean(enabled));
}

/**
 * Register the system's settings.
 *
 * @returns {void}
 */
export function registerSettings() {
    // Damage dice explosion
    game.settings.register(SYSTEM.ID, "criticals", {
        name: "ESC.Settings.Criticals.Name",
        hint: "ESC.Settings.Criticals.Hint",
        scope: "world",
        config: true,
        type: String,
        default: "unlimited",
        choices: {
            unlimited: "ESC.Settings.Criticals.Unlimited",
            limited: "ESC.Settings.Criticals.Limited",
            none: "ESC.Settings.Criticals.None",
        },
    });
    console.log("Escalation | Dice Explosion");

    // Compendium buttons
    game.settings.register(SYSTEM.ID, "itemCompendiums", {
        type: ItemCompendiumSettings,
        scope: "world",
        config: false,
        default: new ItemCompendiumSettings().toObject(),
    });
    game.settings.registerMenu(SYSTEM.ID, "itemCompendiums", {
        name: "ESC.Settings.ItemCompendiums.Name",
        label: "ESC.Settings.ItemCompendiums.Label",
        hint: "ESC.Settings.ItemCompendiums.Hint",
        icon: "fas fa-book",
        type: ItemCompendiumConfig,
        restricted: true,
    });

    // Names of the world compendiums this world has already been given (see world-packs.mjs). Recorded
    // so a pack the GM deletes stays deleted instead of coming back on the next load.
    game.settings.register(SYSTEM.ID, "provisionedWorldPacks", {
        scope: "world",
        config: false,
        type: Array,
        default: [],
    });

    // Per-pack cost sorting for Item compendium rows (see applications/compendium.mjs). Maps a pack's
    // collection id to "asc" or "desc"; a pack absent from the object uses core's own ordering. Stored per
    // client so each user sorts the packs they browse independently.
    game.settings.register(SYSTEM.ID, "compendiumCostSort", {
        scope: "client",
        config: false,
        type: Object,
        default: {},
    });

    console.log("Escalation | Compendium buttons");

    // Default teams
    game.settings.register(SYSTEM.ID, "defaultTeams", {
        scope: "world",
        config: false,
        type: (value) => value.map((team) => new Team(team)),
        default: getDefaultTeams(),
    });
    game.settings.registerMenu(SYSTEM.ID, "teamsConfig", {
        name: "ESC.Settings.TeamsConfig.Name",
        label: "ESC.Settings.TeamsConfig.Label",
        hint: "ESC.Settings.TeamsConfig.Hint",
        icon: "fas fa-flag",
        type: TeamsConfig,
        restricted: true,
    });

    console.log("Escalation | Default teams");

    // Item descriptions in chat
    game.settings.register(SYSTEM.ID, "expandDescriptions", {
        name: "ESC.Settings.ExpandDescriptions.Name",
        hint: "ESC.Settings.ExpandDescriptions.Hint",
        scope: "client",
        config: true,
        type: Boolean,
        default: false,
    });

    console.log("Escalation | Chat Items");

    // Dark chat cards — toggles a body class the chat-card stylesheet keys its dark palette off.
    game.settings.register(SYSTEM.ID, "darkChatCards", {
        name: "ESC.Settings.DarkChatCards.Name",
        hint: "ESC.Settings.DarkChatCards.Hint",
        scope: "client",
        config: true,
        type: Boolean,
        default: false,
        onChange: (value) => applyDarkChatCards(value),
    });

    console.log("Escalation | Dark Chat Cards");

    // Client-side team selection for the combat tracker "Enter Combat" radio. Holds the id of the team
    // new combatants join when the client toggles a token into combat, or "" for teamless. Stored per
    // client so each player picks a target team independently.
    game.settings.register(SYSTEM.ID, "selectedTeam", {
        scope: "client",
        config: false,
        type: String,
        default: "",
    });

    // Bark triggers — client-side gate controlling which interactions play barks for this client.
    game.settings.register(SYSTEM.ID, "barkTriggers", {
        name: "ESC.Settings.BarkTriggers.Name",
        hint: "ESC.Settings.BarkTriggers.Hint",
        scope: "client",
        config: true,
        type: String,
        default: "all",
        choices: {
            never: "ESC.Settings.BarkTriggers.Never",
            controlled: "ESC.Settings.BarkTriggers.Controlled",
            all: "ESC.Settings.BarkTriggers.All",
        },
    });

    console.log("Escalation | Bark Triggers");

    // Odds of actor barks — client-side chance (0–1) that any individual actor bark trigger actually plays.
    // Applies to actor triggers only, never item triggers. 0 = never, 1 = always.
    game.settings.register(SYSTEM.ID, "actorBarkOdds", {
        name: "ESC.Settings.ActorBarkOdds.Name",
        hint: "ESC.Settings.ActorBarkOdds.Hint",
        scope: "client",
        config: true,
        type: Number,
        range: { min: 0, max: 1, step: 0.05 },
        default: 0.5,
    });

    console.log("Escalation | Actor Bark Odds");

    // How far each group of barks carries, in grid squares. World-scoped so the whole table shares one
    // sense of earshot: a bark one player hears at the edge of its range should be at that same edge for
    // everyone. See ESCALATION.barkRadiusGroups for which trigger draws on which of these.
    game.settings.register(SYSTEM.ID, "barkRadiusItemUse", {
        name: "ESC.Settings.BarkRadiusItemUse.Name",
        hint: "ESC.Settings.BarkRadiusItemUse.Hint",
        scope: "world",
        config: true,
        type: Number,
        range: { min: 1, max: 100, step: 1 },
        default: 20,
    });

    game.settings.register(SYSTEM.ID, "barkRadiusClicked", {
        name: "ESC.Settings.BarkRadiusClicked.Name",
        hint: "ESC.Settings.BarkRadiusClicked.Hint",
        scope: "world",
        config: true,
        type: Number,
        range: { min: 1, max: 100, step: 1 },
        default: 6,
    });

    game.settings.register(SYSTEM.ID, "barkRadiusDeath", {
        name: "ESC.Settings.BarkRadiusDeath.Name",
        hint: "ESC.Settings.BarkRadiusDeath.Hint",
        scope: "world",
        config: true,
        type: Number,
        range: { min: 1, max: 100, step: 1 },
        default: 12,
    });

    console.log("Escalation | Bark Radii");

    // Whether a GM hears every bark at full volume regardless of distance. Foundry's own default; turning it
    // off subjects the GM to the same falloff as players, but core gives GMs no owned-token fallback, so a GM
    // with nothing selected then hears nothing at all.
    game.settings.register(SYSTEM.ID, "barkGmAlways", {
        name: "ESC.Settings.BarkGmAlways.Name",
        hint: "ESC.Settings.BarkGmAlways.Hint",
        scope: "world",
        config: true,
        type: Boolean,
        default: true,
    });

    console.log("Escalation | Bark GM Always");
}
