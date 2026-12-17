import { SYSTEM } from "../const.mjs";
import { Team } from "../data/combat.mjs";
import { generateId } from "../utils.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const { DragDrop, TextEditor } = foundry.applications.ux;

/**
 * An application responsible for configuring teams, either for a specific combat or for the default teams setting.
 */
export class TeamsConfig extends HandlebarsApplicationMixin(ApplicationV2) {
    /**
     * @param {Combat | undefined} combat - The combat to configure teams for, or undefined to configure the default teams.
     * @param {object} options - The application options.
     */
    constructor(combat, options = {}) {
        super(options);
        this.combat = combat instanceof Combat ? combat : null;
        const rawTeams = this.combat
            ? this.combat.system.toObject().teams
            : game.settings.get(SYSTEM.ID, "defaultTeams").map((team) => team.toObject());
        this.teams = rawTeams.map((team) => new Team(team, { parent: this.combat }));
        this.#sortTeams();
        this.activeTeamId = this.teams[0]?.id ?? null;
    }

    /** @override */
    static DEFAULT_OPTIONS = {
        id: `${SYSTEM.ID}-teams-config`,
        classes: [SYSTEM.ID, "teams-config"],
        tag: "form",
        position: { width: 600, height: "auto" },
        form: { handler: TeamsConfig._onSubmit, submitOnChange: true, closeOnSubmit: false },
        dragDrop: [{ dragSelector: ".team[data-drag]", dropSelector: ".tabs" }],
        actions: {
            activate: TeamsConfig._onActivateTeam,
            add: TeamsConfig._onAddTeam,
            remove: TeamsConfig._onRemoveTeam,
            save: TeamsConfig._onSaveTeams,
        },
    };

    /** @override */
    static PARTS = {
        form: {
            template: `systems/${SYSTEM.ID}/templates/applications/teams-config.hbs`,
        },
    };

    /** @override */
    get id() {
        const parts = [this.options.id ?? `${SYSTEM.ID}-teams-config`];
        if (this.combat) parts.push(this.combat.uuid.replace(/\./g, "-"));
        return parts.join("-");
    }

    /** @override */
    get title() {
        if (this.combat) return game.i18n.localize("ESC.Settings.TeamsConfig.TitleCombat");
        else return game.i18n.localize("ESC.Settings.TeamsConfig.TitleSettings");
    }

    /** @override */
    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        context.teams = this.teams.map((team) => ({
            id: team.id,
            name: team.name,
            color: team.color,
            active: team.id === this.activeTeamId,
        }));
        return context;
    }

    /** @override */
    _onRender(context, options) {
        super._onRender?.(context, options);

        new DragDrop.implementation({
            dragSelector: ".team[data-drag]",
            dropSelector: ".tabs",
            permissions: { dragstart: () => true, drop: () => true },
            callbacks: { dragstart: this._onDragStart.bind(this), drop: this._onDrop.bind(this) },
        }).bind(this.element);
    }

    /**
     * Activate a team tab for editing.
     *
     * @this {TeamsConfig}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static _onActivateTeam(event, target) {
        event.preventDefault();
        const id = target.dataset.id ?? target.closest("[data-id]")?.dataset.id;
        if (!id || this.activeTeamId === id) return;
        this.activeTeamId = id;
        this.render();
    }

    /**
     * Handle form change submissions — update in-memory teams without saving.
     *
     * @this {TeamsConfig} ApplicationV2 action handlers are called with the instance as `this`
     * @param {SubmitEvent} event
     * @param {HTMLFormElement} form
     * @param {FormDataExtended} formData
     */
    static async _onSubmit(event, form, formData) {
        const formTeams = foundry.utils.expandObject(formData.object);
        for (const [id, teamData] of Object.entries(formTeams)) {
            const team = this.teams.find((t) => t.id === id);
            if (team) team.updateSource(teamData);
        }
        this.#sortTeams();
        this.render();
    }

    /**
     * Add a new team to the in-memory array without saving it to the database.
     *
     * @this {TeamsConfig} ApplicationV2 action handlers are called with the instance as `this`
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static _onAddTeam(event, target) {
        event.preventDefault();
        const name = game.i18n.localize("ESC.Settings.TeamsConfig.NewTeam");
        const team = new Team({
            _id: generateId(name, { siblings: this.teams }),
            sort: this.teams.length + 2,
            name,
            color: "#3f6db4",
        });
        this.teams.push(team);
        this.activeTeamId = team.id;
        this.#sortTeams();
        this.render();
    }

    /**
     * Remove a team from the in-memory array without saving it to the database.
     *
     * @this {TeamsConfig} ApplicationV2 action handlers are called with the instance as `this`
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static _onRemoveTeam(event, target) {
        event.preventDefault();
        event.stopPropagation();
        const id = target.dataset.id ?? target.closest("[data-id]")?.dataset.id;
        if (!id) return;
        const removedIndex = this.teams.findIndex((team) => team.id === id);
        if (removedIndex === -1) return;

        this.teams.splice(removedIndex, 1);
        if (this.activeTeamId === id) {
            const fallback = this.teams[Math.max(0, removedIndex - 1)] ?? this.teams[0] ?? null;
            this.activeTeamId = fallback?.id ?? null;
        }

        this.#sortTeams();
        this.render();
    }

    /**
     * Sort teams by their `sort` and update that value to match their resulting position.
     * @private
     */
    #sortTeams() {
        this.teams.sort((a, b) => a.sort - b.sort);
        this.teams.forEach((team, index) => team.updateSource({ sort: index + 1 }));
    }

    /**
     * Submit the current form and save the teams to the database, updating either a combat or the default teams.
     *
     * @this {TeamsConfig} ApplicationV2 action handlers are called with the instance as `this`
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static async _onSaveTeams(event, target) {
        event.preventDefault();
        const teams = this.teams.map((team) => team.toObject());

        if (this.combat) {
            await this.combat.update({ [`flags.${SYSTEM.ID}.teams`]: teams });
            this.combat.render();
        } else {
            await game.settings.set(SYSTEM.ID, "defaultTeams", teams);
        }

        this.close();
    }

    /** @override */
    _onDragStart(event) {
        const li = event.currentTarget.closest(".team[data-tab]");
        const team = this.teams.find((entry) => entry.id === li?.dataset.tab);
        if (!team) return;
        event.dataTransfer.setData("text/plain", JSON.stringify({ type: "Team", teamId: team.id }));
        event.dataTransfer.dropEffect = "move";
    }

    /**
     * Handle dropping a team in the nav menu to change its sort order.
     *
     * @override
     */
    async _onDrop(event) {
        const data = TextEditor.implementation.getDragEventData(event);
        if (data.type !== "Team") return;

        const source = this.teams.find((team) => team.id === data.teamId);
        const dropTarget = event.target.closest(".team[data-tab]");
        if (!source || !dropTarget) return;

        const target = this.teams.find((team) => team.id === dropTarget.dataset.tab);
        if (!target || source.id === target.id) return;

        // Move the source to the target's position: after it when dragging down, before it when dragging up.
        const sorted = [...this.teams].sort((a, b) => a.sort - b.sort);
        const from = sorted.indexOf(source);
        sorted.splice(from, 1);
        let to = sorted.indexOf(target);
        if (from <= to) to += 1;
        sorted.splice(to, 0, source);

        // The new array order is authoritative here; renumber sort values from it directly
        // (#sortTeams would re-sort by the stale sort values and undo the move).
        sorted.forEach((team, index) => team.updateSource({ sort: index + 1 }));
        this.teams = sorted;
        this.activeTeamId = source.id;
        this.render();
    }
}
