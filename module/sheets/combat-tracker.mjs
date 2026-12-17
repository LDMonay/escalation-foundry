import { SYSTEM } from "../const.mjs";

const { DragDrop, TextEditor } = foundry.applications.ux;

/**
 * A team-aware combat tracker.
 *
 * Rendering is split across the core `header`, `tracker`, and `footer` parts. Only the `tracker` part
 * is replaced with a system template that groups combatants into teams; the header and footer continue
 * to use the core templates, whose combat controls dispatch to the team-aware {@link ESCCombat} overrides.
 *
 * @augments {foundry.applications.sidebar.tabs.CombatTracker}
 */
export class ESCCombatTracker extends foundry.applications.sidebar.tabs.CombatTracker {
    /** @override */
    static DEFAULT_OPTIONS = {
        actions: {
            toggleDone: ESCCombatTracker.#onToggleDone,
            selectTeam: ESCCombatTracker.#onSelectTeam,
        },
    };

    /** @override */
    static PARTS = {
        header: { template: "templates/sidebar/tabs/combat/header.hbs" },
        tracker: {
            template: `systems/${SYSTEM.ID}/templates/sheets/combat-tracker.hbs`,
            scrollable: [""],
        },
        footer: { template: "templates/sidebar/tabs/combat/footer.hbs" },
    };

    /**
     * Prepare the tracker part context, grouping the core-prepared turns into teams and teamless combatants.
     *
     * @override
     */
    async _prepareTrackerContext(context, options) {
        await super._prepareTrackerContext(context, options);
        const combat = this.viewed;
        if (!combat) return;

        // The client's selected "Enter Combat" target team (see the `selectedTeam` client setting).
        const selectedTeam = game.settings.get(SYSTEM.ID, "selectedTeam");

        // Build an ordered map of teams, each seeded with an empty `turns` array.
        const teams = new Map(
            combat.system.teams.contents
                .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
                .map((team) => [
                    team.id,
                    {
                        id: team.id,
                        name: team.name,
                        color: team.color,
                        sort: team.sort,
                        selected: team.id === selectedTeam,
                        turns: [],
                    },
                ]),
        );
        const teamless = [];

        for (const turn of context.turns ?? []) {
            const combatant = combat.combatants.get(turn.id);
            if (!combatant) continue;

            turn.done = combatant.system.done ?? false;
            // A combatant is active when its team is the active team (team.sort === combat.turn).
            turn.active = combat.started && combat.turn === combatant.initiative;

            // Recompute CSS classes so the active state reflects team turns rather than the core turn index.
            const css = new Set((turn.css ?? "").split(" ").filter(Boolean));
            css.delete("active");
            if (turn.active && !turn.done) {
                css.add("active");
                if (!game.user.isGM && turn.isOwner) css.add("owner");
            }
            turn.css = Array.from(css).join(" ");

            const teamId = combatant.system.team?.id;
            if (teamId && teams.has(teamId)) {
                teams.get(teamId).turns.push(turn);
            } else if (game.user.isGM || turn.isOwner) {
                // Hide unowned teamless combatants from non-GM users.
                teamless.push(turn);
            }
        }

        context.teams = Array.from(teams.values());
        context.teamless = teamless;
    }

    /**
     * Add a "Configure Teams" entry to the combat context menu.
     *
     * @override
     */
    _getCombatContextOptions() {
        const options = super._getCombatContextOptions();
        options.unshift({
            label: "ESC.Settings.TeamsConfig.TitleCombat",
            icon: "fa-solid fa-flag",
            visible: () => game.user.isGM && !!this.viewed,
            onClick: () => this.viewed?.configureTeams(),
        });
        return options;
    }

    /**
     * Bind drag-and-drop handlers for reordering teams and reassigning combatants between them.
     *
     * @override
     */
    _onRender(context, options) {
        super._onRender(context, options);
        if (!game.user.isGM) return;

        new DragDrop.implementation({
            dragSelector: "[data-drag]",
            dropSelector: ".combat-tracker",
            permissions: { dragstart: () => true, drop: () => true },
            callbacks: { dragstart: this._onDragStart.bind(this), drop: this._onDrop.bind(this) },
        }).bind(this.element);
    }

    /**
     * Handle the start of a drag operation for a team or a combatant.
     *
     * @param {DragEvent} event - The drag start event.
     * @protected
     */
    _onDragStart(event) {
        const element = event.currentTarget;
        const { combatantId, teamId, drag } = element.dataset;

        let dragData;
        if (drag === "team" && teamId) {
            dragData = { type: "Team", teamId };
        } else if (combatantId) {
            dragData = this.viewed?.combatants.get(combatantId)?.toDragData();
        }

        if (!dragData) return;
        event.dataTransfer.setData("text/plain", JSON.stringify(dragData));
    }

    /**
     * Handle dropping a team (reorder) or a combatant (reassign team) onto the tracker.
     *
     * @param {DragEvent} event - The drop event.
     * @protected
     */
    async _onDrop(event) {
        const data = TextEditor.implementation.getDragEventData(event);
        const combat = this.viewed;
        if (!combat) return;

        switch (data.type) {
            case "Combatant": {
                const combatant = await fromUuid(data.uuid);
                if (combatant?.combat !== combat) return;
                const teamId = event.target.closest("[data-team-id]")?.dataset.teamId ?? "";
                const team = combat.system.teams.get(teamId);
                return combatant.update({ [`flags.${SYSTEM.ID}.team`]: team ? teamId : "" });
            }
            case "Team": {
                const source = combat.system.teams.get(data.teamId);
                if (!source) return;
                return this.#onSortTeams(event, source);
            }
        }
    }

    /**
     * Reorder teams within the combat based on a drag-and-drop operation.
     *
     * @param {DragEvent} event - The drop event.
     * @param {Team} source - The team being dragged.
     * @returns {Promise<Combat> | void} The updated combat, or nothing if the drop was invalid.
     */
    #onSortTeams(event, source) {
        const teams = this.viewed.system.teams;
        const dropTarget = event.target.closest("[data-team-id]");
        if (!dropTarget) return;

        const target = teams.get(dropTarget.dataset.teamId);
        if (!target || target === source) return;

        // Reorder the sorted array, moving `source` to `target`'s position.
        const sorted = teams.contents.sort((a, b) => a.sort - b.sort);
        sorted.splice(sorted.indexOf(source), 1);
        sorted.splice(sorted.indexOf(target), 0, source);

        const sortedTeamData = sorted.map((team, index) => ({ ...team.toObject(), sort: index + 1 }));
        return this.viewed.update({ [`flags.${SYSTEM.ID}.teams`]: sortedTeamData });
    }

    /**
     * Toggle the "Done" state of a combatant.
     *
     * @this {ESCCombatTracker}
     * @param {PointerEvent} event - The triggering event.
     * @param {HTMLElement} target - The action target element.
     */
    static #onToggleDone(event, target) {
        const { combatantId } = target.closest("[data-combatant-id]")?.dataset ?? {};
        const combatant = this.viewed?.combatants.get(combatantId);
        return combatant?.toggleDone();
    }

    /**
     * Toggle the client's "Enter Combat" target team. Selecting a team makes tokens the client adds to
     * combat join it; selecting the already-selected team clears the choice so new tokens stay teamless.
     * Radio-style: only one team may be selected at a time. The state is client-scoped so each user
     * chooses independently.
     *
     * @this {ESCCombatTracker}
     * @param {PointerEvent} event - The triggering event.
     * @param {HTMLElement} target - The action target element.
     */
    static async #onSelectTeam(event, target) {
        const { teamId } = target.closest("[data-team-id]")?.dataset ?? {};
        if (!teamId) return;

        const current = game.settings.get(SYSTEM.ID, "selectedTeam");
        await game.settings.set(SYSTEM.ID, "selectedTeam", current === teamId ? "" : teamId);
        this.render({ parts: ["tracker"] });
    }
}
