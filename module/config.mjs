export const ESCALATION = {};

ESCALATION.weaponTypes = {
    ranged: "ESC.WeaponTypes.Ranged",
    melee: "ESC.WeaponTypes.Melee",
};

ESCALATION.defenseTypes = {
    profile: "ESC.DefenseTypes.Profile",
    defense: "ESC.DefenseTypes.Defense",
};

const baseDamageTypes = {
    untyped: "ESC.DamageTypes.Untyped",
    energy: "ESC.DamageTypes.Energy",
    explosive: "ESC.DamageTypes.Explosive",
    ballistic: "ESC.DamageTypes.Ballistic",
    piercing: "ESC.DamageTypes.Piercing",
    slashing: "ESC.DamageTypes.Slashing",
    blunt: "ESC.DamageTypes.Blunt",
    fire: "ESC.DamageTypes.Fire",
    gravity: "ESC.DamageTypes.Gravity",
    bleeding: "ESC.DamageTypes.Bleeding",
    toxic: "ESC.DamageTypes.Toxic",
    radiation: "ESC.DamageTypes.Radiation",
    magic: "ESC.DamageTypes.Magic",
    psi: "ESC.DamageTypes.Psi",
    holy: "ESC.DamageTypes.Holy",
    unholy: "ESC.DamageTypes.Unholy",
};

ESCALATION.damageTypes = {
    ...baseDamageTypes,
    true: "ESC.DamageTypes.True",
};

ESCALATION.armorTypes = {
    ...baseDamageTypes,
    all: "ESC.DamageTypes.All",
};

ESCALATION.effectTypes = {
    standard: "ESC.EffectTypes.Standard",
    token: "ESC.EffectTypes.Token",
    stance: "ESC.EffectTypes.Stance",
};

/**
 * Triggers a bark's sound effects may be bound to. Each key is a stable identifier stored on the bark
 * entry; the value is an i18n key. Barks are a single unified type usable on both actors and items, so
 * this holds every trigger — actor-oriented ones first, then item-oriented ones. The triggers themselves
 * are not yet wired to game events; only the data structure and sheet slot exist for now.
 *
 * @type {Record<string, string>}
 */
ESCALATION.barkTriggers = {
    selected: "ESC.Barks.Triggers.Selected",
    selectedInjured: "ESC.Barks.Triggers.SelectedInjured",
    clickedFriendly: "ESC.Barks.Triggers.ClickedFriendly",
    clickedNeutral: "ESC.Barks.Triggers.ClickedNeutral",
    clickedHostile: "ESC.Barks.Triggers.ClickedHostile",
    targeted: "ESC.Barks.Triggers.Targeted",
    moving: "ESC.Barks.Triggers.Moving",
    dying: "ESC.Barks.Triggers.Dying",
    revived: "ESC.Barks.Triggers.Revived",
    using: "ESC.Barks.Triggers.Using",
    reloading: "ESC.Barks.Triggers.Reloading",
    wielding: "ESC.Barks.Triggers.Wielding",
};

/**
 * Which radius group each trigger draws on. The radii themselves are world settings (`barkRadiusItemUse`,
 * `barkRadiusClicked`, `barkRadiusDeath`), measured in grid squares; a listener beyond the radius hears
 * nothing at all, and within it the volume is a cosine ease from full at the pawn to silence at the edge.
 *
 * Grouped by who the sound is for. `clicked` fires when someone pokes a pawn they do not own — by clicking
 * it or by taking it as a target — so it stays close to that pawn; `itemUse` and `death` announce events the
 * wider table cares about and carry further. Triggers absent from this map (Selected, Moving) only ever fire
 * on the acting client for a pawn it controls — that pawn is the listener, so the distance is always zero and
 * no radius applies.
 *
 * @type {Record<string, "itemUse"|"clicked"|"death">}
 */
ESCALATION.barkRadiusGroups = {
    clickedFriendly: "clicked",
    clickedNeutral: "clicked",
    clickedHostile: "clicked",
    targeted: "clicked",
    dying: "death",
    revived: "death",
    using: "itemUse",
    reloading: "itemUse",
    wielding: "itemUse",
};

/**
 * The complete list of status effects offered in the token HUD, replacing Foundry's defaults.
 *
 * These include Dead (the DEFEATED special status, toggled by the combat tracker's skull button),
 * Unconscious, a set of tactical stance/action statuses (Ready, Aiming, Feint, ...), and three
 * identical Reaper statuses. The Reaper entries share a name and icon but carry distinct ids so each
 * can be toggled independently and all three may be active at once.
 *
 * Each entry carries `type: "standard"` so the effect created by `Actor#toggleStatusEffect` uses one
 * of the system's registered ActiveEffect data models. A typeless (base) effect has no `system.changes`,
 * which crashes core's ActiveEffect data preparation.
 *
 * The HUD palette sorts by `order` first, then alphabetically by name. Dead, the three Reapers, and
 * Unconscious are given orders 1-5 so they fill the first row (five columns) regardless of name; the
 * tactical statuses take orders 10+ to keep them in a deliberate sequence (Ready, Aiming, Feint, ...)
 * rather than alphabetical.
 *
 * @type {{id: string, name: string, img: string, type: string, order: number, tint?: string}[]}
 */
ESCALATION.statusEffects = [
    {
        id: "dead",
        name: "ESC.StatusEffects.Dead",
        img: "systems/escalation/icons/x-mark.svg",
        tint: "#ff2020",
        type: "standard",
        order: 1,
    },
    ...[1, 2, 3].map((n) => ({
        id: `reaper${n}`,
        name: "ESC.StatusEffects.Reaper",
        img: "icons/svg/bones.svg",
        type: "standard",
        order: 1 + n,
    })),
    {
        id: "unconscious",
        name: "ESC.StatusEffects.Unconscious",
        img: "systems/escalation/icons/x-mark.svg",
        tint: "#20f0ff",
        type: "standard",
        order: 5,
    },
    {
        id: "ready",
        name: "ESC.StatusEffects.Ready",
        img: "icons/svg/upgrade.svg",
        type: "standard",
        order: 10,
    },
    {
        id: "aiming",
        name: "ESC.StatusEffects.Aiming",
        img: "icons/svg/eye.svg",
        type: "standard",
        order: 11,
    },
    {
        id: "feint",
        name: "ESC.StatusEffects.Feint",
        img: "icons/svg/sword.svg",
        type: "standard",
        order: 12,
    },
    {
        id: "defending",
        name: "ESC.StatusEffects.Defending",
        img: "icons/svg/shield.svg",
        type: "standard",
        order: 13,
    },
    {
        id: "stealthed",
        name: "ESC.StatusEffects.Stealthed",
        img: "icons/svg/mystery-man.svg",
        type: "standard",
        order: 14,
    },
    {
        id: "cloaked",
        name: "ESC.StatusEffects.Cloaked",
        img: "icons/svg/invisible.svg",
        type: "standard",
        order: 15,
    },
    {
        id: "surrendering",
        name: "ESC.StatusEffects.Surrendering",
        img: "icons/svg/tower-flag.svg",
        type: "standard",
        order: 16,
    },
    {
        id: "retreating",
        name: "ESC.StatusEffects.Retreating",
        img: "icons/svg/wingfoot.svg",
        type: "standard",
        order: 17,
    },
    {
        id: "asleep",
        name: "ESC.StatusEffects.Asleep",
        img: "icons/svg/sleep.svg",
        type: "standard",
        order: 18,
    },
];

ESCALATION.ACTIONS = {};
