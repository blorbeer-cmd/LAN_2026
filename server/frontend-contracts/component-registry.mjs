export const components = [
  {
    "id": "button-progress",
    "role": "composite-part",
    "selector": ".btn-progress, .btn-progress-sizer, .btn-progress-label, .btn-progress-ring",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#rückmeldung-am-button",
    "purpose": "Pending, done and failed text inside a button; the button keeps its own geometry.",
    "control": false
  },
  {
    "id": "poll-option-switch-motion",
    "role": "composite-part",
    "selector": ".is-switched",
    "owner": "public/css/style.css",
    "contract": "components/poll-option-switch.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "State marker that allows the knob to squash after a real switch; no geometry.",
    "control": false,
    "properties": []
  },
  {
    "id": "kiosk-results",
    "role": "composite-part",
    "selector": ".kiosk-results, .kiosk-result-page, .kiosk-result-caption, .kiosk-result-meta, .kiosk-result-pages, .kiosk-result-player, .kiosk-result-name, .kiosk-result-table, .kiosk-result-table--market, .kiosk-result-table--ranking, .kiosk-result-win",
    "owner": "public/css/kiosk.css",
    "contract": "components/kiosk-results.md#3-css-eigentümerschaft",
    "purpose": "Read-only paginated result table shares the existing broadcast tournament tile.",
    "control": false
  },
  {
    "id": "area-tour-heading",
    "role": "composite-part",
    "selector": ".area-tour-heading",
    "owner": "public/css/style.css",
    "contract": "components/area-tour.md#geometrie",
    "purpose": "Heading layout keeps the standard icon action next to its title without changing the control interior.",
    "control": false,
    "properties": []
  },
  {
    "id": "area-tour-overlay",
    "role": "composite-part",
    "selector": ".area-tour-backdrop, .area-tour-shade, .area-tour-actions, .area-tour-chapters, .area-tour-backdrop .modal-body, .area-tour-explanation, .area-tour-scene-frame, .area-tour-demo-page",
    "owner": "public/css/overlays.css",
    "contract": "components/area-tour.md#geometrie",
    "purpose": "The manual tour is a named shared-modal presentation; its containers own positioning and spacing, never product controls.",
    "control": false
  },
  {
    "id": "area-tour-target",
    "role": "composite-part",
    "selector": ".area-tour-target",
    "owner": "public/css/overlays.css",
    "contract": "components/area-tour.md#geometrie",
    "purpose": "Noninteractive spotlight follows the visible target rectangle without modifying its control.",
    "control": false,
    "calls": [
      {
        "file": "public/js/areaTours.js",
        "callKey": "ring.style.width",
        "property": "width",
        "value": "`${Math.min(window.innerWidth, rect.right) - left}px`"
      },
      {
        "file": "public/js/areaTours.js",
        "callKey": "ring.style.height",
        "property": "height",
        "value": "`${Math.min(window.innerHeight, rect.bottom) - top}px`"
      }
    ]
  },
  {
    "id": "button",
    "role": "standard-control",
    "selector": ".btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Standard text button; meaning and width compose without changing its interior.",
    "dynamicUses": [
      {
        "file": "public/js/emptyState.js",
        "source": "class=\"${escapeHtml(className)}\"",
        "reason": "Concrete button caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/events.js",
        "source": "class=\"btn${primary ? ' btn-primary' : ''} btn-sm\"",
        "reason": "Concrete button caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "button-meaning",
    "role": "standard-control",
    "selector": ".btn-primary, .btn-danger, .btn-ready",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Color and state only; inherit the selected geometry.",
    "dynamicUses": [
      {
        "file": "public/js/modal.js",
        "source": "class=\"btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}\"",
        "reason": "The shared confirmation picks its confirm meaning at runtime; both footer buttons keep the standard small geometry inside .modal-actions."
      }
    ],
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "button-width",
    "role": "standard-control",
    "selector": ".btn-block, .btn-equal",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Width only; inherit the selected geometry.",
    "dynamicUses": [
      {
        "file": "public/js/views/foodOrders.js",
        "source": "class=\"btn btn-sm btn-equal ${danger ? 'btn-danger' : 'btn-primary'}\"",
        "reason": "Concrete button-width caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ],
    "properties": [
      "width",
      "min-width"
    ]
  },
  {
    "id": "button-small",
    "role": "standard-control",
    "selector": ".btn-sm",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Compact text at the same 32px minimum height.",
    "dynamicUses": [
      {
        "file": "public/js/resultDialog.js",
        "source": "class=\"btn btn-sm${scoreMode ? '' : ' btn-primary'}\"",
        "reason": "The shared result mode marks the selected standard button without changing its geometry."
      },
      {
        "file": "public/js/resultDialog.js",
        "source": "class=\"btn btn-sm${scoreMode ? ' btn-primary' : ''}\"",
        "reason": "The shared result mode marks the selected standard button without changing its geometry."
      },
      {
        "file": "public/js/arcade/views/arcadeScribble.js",
        "source": "class=\"btn btn-sm ${tool.mode === 'erase' ? 'btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/arcade/views/arcadeScribble.js",
        "source": "class=\"btn btn-sm ${tool.mode === 'fill' ? 'btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/arcade/views/arcadeWatch.js",
        "source": "class=\"btn btn-sm ${watchThumbActive ? 'btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/feedback.js",
        "source": "class=\"btn btn-sm${selectedSentiment === s.value ? ' is-selected' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/checklist.js",
        "source": "class=\"btn btn-sm${current === value ? ' is-selected' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/pollControls.js",
        "source": "class=\"btn btn-sm${selected === value ? ' is-selected' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/gameCatalog.js",
        "source": "class=\"btn btn-sm ${activeTab === 'catalog' ? 'btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/gameCatalog.js",
        "source": "class=\"btn btn-sm ${activeTab === 'suggestions' ? 'btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/gameCatalog.js",
        "source": "class=\"btn btn-sm ${activeTab === 'all' ? 'btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/matchmaking.js",
        "source": "class=\"btn btn-sm${teamsMode === 'draw' ? ' btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/matchmaking.js",
        "source": "class=\"btn btn-sm${teamsMode === 'draft' ? ' btn-primary' : ''}\"",
        "reason": "Concrete button-small caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/arcade/views/arcadeScribble.js",
        "source": "class=\"btn btn-sm ${selected ? 'btn-primary' : ''}\"",
        "reason": "The final Scribble favorite toggle marks the chosen drawing as primary; the compact button keeps its shared geometry."
      }
    ]
  },
  {
    "id": "button-square",
    "role": "standard-control",
    "selector": ".btn-square",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Shared 0-5 number scale (Vote, Umfragen, Bock/Skill): exactly 32 by 32px, including selected values.",
    "dynamicUses": [
      {
        "file": "public/js/ratingScale.js",
        "source": "class=\"btn btn-square${chosen === value ? ' is-selected' : ''}${isHint ? ' is-hint' : ''}\"",
        "reason": "The shared 0-5 number scale of Vote, Umfragen and Bock/Skill composes the selected-state and own-Bock hint classes; component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "icon-button",
    "role": "standard-control",
    "selector": ".icon-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "32px height and at least 44px width."
  },
  {
    "id": "native-fields",
    "role": "standard-control",
    "selector": "input[type='text'], input[type='password'], input[type='number'], input[type='url'], input[type='search'], input[type='datetime-local'], select, textarea",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "32px single-line fields; textarea rows/content may grow."
  },
  {
    "id": "visually-hidden-control",
    "role": "composite-part",
    "selector": ".visually-hidden",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Native input remains in the accessibility tree while its label supplies the visible target.",
    "properties": ["width", "height", "padding", "white-space"]
  },
  {
    "id": "selection-icons",
    "role": "standard-control",
    "selector": ".selection-toolbar-icon, .selection-toolbar-icon--clear, .selection-search-trigger, .selection-search-close",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Selection and search icons inherit icon-button geometry."
  },
  {
    "id": "selection-toolbar",
    "role": "composite-part",
    "selector": ".selection-toolbar, .selection-search",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Wrapping container preserves gap, whole controls and DOM order.",
    "control": false
  },
  {
    "id": "info-trigger",
    "role": "standard-control",
    "selector": ".info-tooltip-trigger",
    "owner": "public/css/style.css",
    "contract": "components/info-tooltip.md#6-komponenteneigene-invarianten",
    "purpose": "Help and warning use the same square 32 by 32px hit box with a pinned 16px glyph.",
    "dynamicUses": [
      {
        "file": "public/js/infoTooltip.js",
        "source": "class=\"${triggerClass}\"",
        "reason": "Concrete info-trigger caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "date-fields",
    "role": "standard-control",
    "selector": ".dt-date-input, .dt-time-input, .dt-month-select, .dt-year-select, .dt-calendar-btn, .dt-clear-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "DateTime manual fields, native selects and adjacent calendar/clear actions."
  },
  {
    "id": "calendar-days",
    "role": "structural-target",
    "selector": ".dt-day",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Permanent six-row calendar grid and its 44px day cells.",
    "dynamicUses": [
      {
        "file": "public/js/dateTimeField.js",
        "source": "class=\"${classes.join(' ')}\"",
        "reason": "Concrete calendar-days caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "number-stepper",
    "role": "composite-part",
    "selector": ".number-stepper, .number-stepper-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Two supplementary half-buttons inside a 32px number field."
  },
  {
    "id": "search-select",
    "role": "standard-control",
    "selector": ".search-select-toggle",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Field-integrated 44 by 32px dropdown trigger."
  },
  {
    "id": "search-options",
    "role": "structural-target",
    "selector": ".search-select-option, .search-select-action",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Permanent listbox option rows and the pinned popup action, at least 44px."
  },
  {
    "id": "profile-controls",
    "role": "standard-control",
    "selector": ".profile-color-trigger, .profile-color-picker-copy, .profile-color-picker-value",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Profile controls use the standard field/button/icon variants; the color trigger is a small dot on the avatar with an enlarged invisible hit area."
  },
  {
    "id": "row-icons",
    "role": "standard-control",
    "selector": ".tournament-lobby-copy, .notification-center-remove, .notification-highlight-dismiss",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Copy, dismiss and detail actions retain their 44px icon slot."
  },
  {
    "id": "checklist-item-remove",
    "role": "standard-control",
    "selector": ".checklist-item-remove",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Packliste remove action keeps the 44px icon slot, muted, and only renders while the list is in editing mode."
  },
  {
    "id": "checklist-task-title",
    "role": "composite-part",
    "selector": ".checklist-task-title",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "To-Do title opens the detail dialog: plain one-line text whose hit area covers the whole row, blue on row hover and struck through once done.",
    "properties": [
      "max-width",
      "padding"
    ]
  },
  {
    "id": "broadcast-table-open",
    "role": "composite-part",
    "selector": ".broadcast-table-open",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Durchsage message opens the detail dialog: plain one-line text whose hit area covers the whole row, blue on row hover and muted once past.",
    "properties": [
      "max-width",
      "padding",
      "white-space"
    ]
  },
  {
    "id": "profile-row-open",
    "role": "composite-part",
    "selector": ".profile-row-main, .profile-row-open",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "A profile invitation row's text opens its detail dialog: plain text without button chrome whose hit area covers the row's text column.",
    "properties": [
      "min-width",
      "width",
      "padding"
    ]
  },
  {
    "id": "profile-link-btn",
    "role": "composite-part",
    "selector": ".profile-link-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Quiet inline text action inside a muted meta line („Mehr erfahren“, „Key erneuern“); underlined text, no button chrome.",
    "properties": [
      "padding"
    ]
  },
  {
    "id": "notification-center-open",
    "role": "composite-part",
    "selector": ".notification-center-open",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "The whole notification text block is the link that opens its target and marks it read; it reads as text, not as a button.",
    "properties": [
      "min-width",
      "padding"
    ]
  },
  {
    "id": "game-catalog-suggest",
    "role": "standard-control",
    "selector": ".game-catalog-suggest",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Spiel vorschlagen closes the catalog tab row; below --bp-sm it collapses to a 32 by 32px plus with the same accessible name.",
    "properties": [
      "width",
      "padding"
    ]
  },
  {
    "id": "game-catalog-link-action",
    "role": "standard-control",
    "selector": ".game-icon-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-linkaktionen",
    "purpose": "Platform and trailer links use compact 32 by 32px slots next to the game details and use blue hover feedback."
  },
  {
    "id": "game-catalog-detail-trigger",
    "role": "composite-part",
    "selector": ".game-row-detail-trigger",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-detailauslöser",
    "purpose": "Game-name detail trigger has plain text and switches to blue on hover without a filled button surface.",
    "properties": [
      "justify-content",
      "padding-inline-start",
      "padding-inline-end",
      "background",
      "color",
      "text-align"
    ]
  },
  {
    "id": "game-catalog-toolbar",
    "role": "composite-part",
    "selector": ".game-catalog-toolbar, .game-catalog-sort-menu, .game-catalog-sort-panel, .game-catalog-filter-menu, .game-catalog-filter-panel, .game-catalog-filter-section, .game-catalog-filter-heading, .game-catalog-filter-reset",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "purpose": "Search, sorting and the filter trigger form one stable toolbar; variable filter choices live in a responsive menu.",
    "properties": [
      "width",
      "max-width",
      "max-height",
      "padding",
      "padding-top",
      "border-radius",
      "font-size"
    ]
  },
  {
    "id": "game-catalog-sort-trigger",
    "role": "standard-control",
    "selector": ".game-catalog-sort-trigger",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "purpose": "The compact sorting trigger matches the filter trigger's typography.",
    "properties": [
      "font-size",
      "font-weight",
      "width",
      "min-width"
    ]
  },
  {
    "id": "game-catalog-sort-option",
    "role": "composite-part",
    "selector": ".game-catalog-sort-option",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "purpose": "Sorting choices form compact rows inside the rounded sorting menu.",
    "properties": [
      "width",
      "border-color",
      "background",
      "color"
    ],
    "dynamicUses": [
      {
        "file": "public/js/views/checklist.js",
        "source": "class=\"btn btn-sm game-catalog-sort-option${value === current ? ' is-active' : ''}\"",
        "reason": "The To-Do sorting and filter menus reuse the catalog menu rows; the static inventory does not infer the active branch. Geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/adminFeedback.js",
        "source": "class=\"btn btn-sm game-catalog-sort-option${value === current ? ' is-active' : ''}\"",
        "reason": "The Feedback sorting and filter menus reuse the catalog menu rows; the static inventory does not infer the active branch. Geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "game-catalog-filter-trigger",
    "role": "standard-control",
    "selector": ".game-catalog-filter-trigger",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "purpose": "The filter trigger fills its grid column and aligns its label like the sorting field.",
    "properties": [
      "justify-content",
      "width",
      "min-width",
      "text-align"
    ]
  },
  {
    "id": "game-catalog-filter-chevron",
    "role": "composite-part",
    "selector": ".game-catalog-sort-trigger .ui-icon, .game-catalog-filter-trigger .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "purpose": "The filter chevron matches the native-looking sorting chevron.",
    "properties": [
      "width",
      "height",
      "color"
    ]
  },
  {
    "id": "game-detail-spacing",
    "role": "composite-part",
    "selector": ".game-detail-info-field, .game-detail-seat-option, .game-detail-process-title",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-detailformular",
    "purpose": "The seat-neighbor row and following section use only the dialog stack's standard spacing.",
    "properties": [
      "display",
      "padding-block",
      "margin"
    ]
  },
  {
    "id": "section-label",
    "role": "composite-part",
    "selector": ".section-title",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-detailformular",
    "purpose": "Section labels own their compact typography and standard vertical rhythm.",
    "properties": [
      "font-size",
      "margin"
    ]
  },
  {
    "id": "ui-icon-glyph-base",
    "role": "composite-part",
    "selector": ".ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "The shared icon glyph owns its default intrinsic size independently of surrounding controls.",
    "properties": [
      "width",
      "height"
    ]
  },
  {
    "id": "arrival-controls",
    "role": "standard-control",
    "selector": ".arrival-note-input, .arrivals-sort-button, .player-detail-sort-button",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Native textarea rows and 32px sorting buttons (An- & Abreise and the Spieler-Details Bock/Skill table).",
    "dynamicUses": [
      {
        "file": "public/js/views/arrivals.js",
        "source": "class=\"arrivals-sort-button${isActive ? ' is-active' : ''}\"",
        "reason": "Concrete arrival-controls caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/playerDetail.js",
        "source": "class=\"player-detail-sort-button${isActive ? ' is-active' : ''}\"",
        "reason": "Concrete arrival-controls caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "filter-chip",
    "role": "standard-control",
    "selector": ".chip",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Interactive filter chips use 32px; passive chip labels are outside this control variant.",
    "dynamicUses": [
      {
        "file": "public/js/views/matchmaking.js",
        "source": "class=\"chip${historyFilter === key ? ' is-active' : ''}\"",
        "reason": "Match type chips reuse the catalog filter sections and standard active-chip geometry."
      },
      {
        "file": "public/js/views/matchmaking.js",
        "source": "class=\"chip${mineOnly ? ' is-active' : ''}\"",
        "reason": "The participation chip uses the same catalog filter component."
      },
      {
        "file": "public/js/views/matchmaking.js",
        "source": "class=\"chip${tipFilter === key ? ' is-active' : ''}\"",
        "reason": "The personal tip-status chips reuse the catalog active-chip component."
      },
      {
        "file": "public/js/views/gameCatalog.js",
        "source": "class=\"chip${selectedGenres.has(g) ? ' is-active' : ''}\"",
        "reason": "Concrete filter-chip caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/gameListControls.js",
        "source": "class=\"chip${genreFilter.has(g) ? ' is-active' : ''}\"",
        "reason": "Concrete filter-chip caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/gameListControls.js",
        "source": "class=\"chip${ratingFilter.has('bock') ? ' is-active' : ''}\"",
        "reason": "Concrete filter-chip caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/gameListControls.js",
        "source": "class=\"chip${ratingFilter.has('skill') ? ' is-active' : ''}\"",
        "reason": "Concrete filter-chip caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "section-tab",
    "role": "standard-control",
    "selector": ".section-tab",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Navigation button composed with the base button and optional meaning modifier.",
    "dynamicUses": [
      {
        "file": "public/js/sectionNav.js",
        "source": "class=\"btn btn-sm section-tab${active ? ' btn-primary' : ''}\"",
        "reason": "Concrete section-tab caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "poll-option-switch",
    "role": "standard-control",
    "selector": ".poll-option-switch",
    "owner": "public/css/style.css",
    "contract": "components/poll-option-switch.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Poll options use an accessible switch for active voting state."
  },
  {
    "id": "event-poll-voter-stack",
    "role": "composite-part",
    "selector": ".event-poll-voter-stack",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#umfrage-stimmenstapel",
    "purpose": "Voter avatars beside a poll option open the vote dialog without a filled button surface.",
    "properties": [
      "min-width",
      "padding-inline",
      "padding-block",
      "background",
      "margin-block",
      "margin-inline-end"
    ]
  },
  {
    "id": "poll-choice",
    "role": "standard-control",
    "selector": ".event-poll-choice-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Compact choice text retains the standard minimum height.",
    "dynamicUses": [
      {
        "file": "public/js/pollControls.js",
        "source": "event-poll-choice-btn${selected ? ' is-selected' : ''}",
        "reason": "Literal class followed by the conditional selected-state marker; Umfragen and Vote share this exact choice-control template."
      }
    ]
  },
  {
    "id": "poll-disclosure",
    "role": "composite-part",
    "selector": ".event-poll-card-toggle",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Composite card header: title plus round/deadline metadata are a documented multiline state."
  },
  {
    "id": "food-fields",
    "role": "standard-control",
    "selector": ".food-order-desc-field, .food-order-price-input, .food-order-quantity-input, .food-order-add-button",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Standard fields and add button retain their form-column placement."
  },
  {
    "id": "payment-controls",
    "role": "standard-control",
    "selector": ".payment-paid-marker, .food-order-paid-marker, .event-calendar-marker, .payment-paypal-button, .event-paypal-button, .food-order-group-copy, .food-order-group-pay",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "32px payment/copy actions; icon actions inherit the shared minimum width.",
    "dynamicUses": [
      {
        "file": "public/js/views/events.js",
        "source": "class=\"payment-paid-marker ${participant.paid ? 'is-paid' : ''}\"",
        "reason": "Concrete payment-controls caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/views/events.js",
        "source": "class=\"payment-paid-marker ${isPaid ? 'is-paid' : ''}\"",
        "reason": "Concrete payment-controls caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/eventPresentation.js",
        "source": "class=\"payment-paid-marker event-calendar-marker ${confirmed ? 'is-paid' : ''}\"",
        "reason": "The Event card's \"Eingetragen\" calendar acknowledgement reuses the payment checkbox marker; the static inventory does not infer the runtime branch. Its wider label keeps the marker's minimum width."
      },
      {
        "file": "public/js/views/foodOrders.js",
        "source": "class=\"payment-paid-marker food-order-paid-marker ${allPaid ? 'is-paid' : ''}\"",
        "reason": "Concrete payment-controls caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "event-roster-controls",
    "role": "composite-part",
    "selector": ".event-roster-remove, .event-participant-excuse, .event-participant-excuse-toggle, .excuse-dialog-submit",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Event roster parts: the 32px remove icon, the shortened excuse that opens its full text as a text-styled button, and the excuse dialog's full-width submit."
  },
  {
    "id": "food-action-slots",
    "role": "composite-part",
    "selector": ".food-order-item-action, .food-order-item-copy, .food-order-item-remove",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Group-row icon actions keep 44 by 32px slots; the position remove action is an inline icon after the dish."
  },
  {
    "id": "food-disclosure",
    "role": "composite-part",
    "selector": ".food-order-card-header-toggle, .food-order-group-toggle, .event-participant-toggle",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Card/roster heading and person plus metadata form a composite, optionally multiline disclosure."
  },
  {
    "id": "result-fields",
    "role": "standard-control",
    "selector": ".tournament-result-score",
    "owner": "public/css/domains.css",
    "contract": "components/result-form.md#6-komponenteneigene-invarianten",
    "purpose": "Large score fields of the shared result dialog keep one tap-target height."
  },
  {
    "id": "result-actions",
    "role": "composite-part",
    "selector": ".tournament-fixture-action, .bracket-side",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Result action in the fixed trailing slot of fixtures, draw cards and bracket boxes: plus for an open result, pencil for a recorded one.",
    "dynamicUses": [
      {
        "file": "public/js/tournamentPresentation.js",
        "source": "class=\"${className}${decided ? '' : ' is-open'}\"",
        "reason": "Concrete result-actions caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "result-pick",
    "role": "composite-part",
    "selector": ".tournament-result-pick",
    "owner": "public/css/domains.css",
    "contract": "components/result-form.md#6-komponenteneigene-invarianten",
    "purpose": "Whole-row outcome choice in the shared result dialog: team name plus players at tap-target height.",
    "dynamicUses": [
      {
        "file": "public/js/resultDialog.js",
        "source": "class=\"tournament-result-pick${team.index === -1 ? ' is-draw' : ''}${winnerIndex === team.index ? ' is-selected' : ''}\"",
        "reason": "Concrete result-pick caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "result-score-row",
    "role": "composite-part",
    "selector": ".result-score-row",
    "owner": "public/css/domains.css",
    "contract": "components/result-form.md#6-komponenteneigene-invarianten",
    "purpose": "Stable rank, team and score columns shared by Match, tournament and Admin."
  },
  {
    "id": "match-history-disclosure",
    "role": "composite-part",
    "selector": ".matchmaking-history-toggle",
    "owner": "public/css/style.css",
    "contract": "components/match-history-tile.md#6-komponenteneigene-invarianten",
    "purpose": "Own disclosure target with a chevron, game and result, separate from header actions."
  },
  {
    "id": "result-state",
    "role": "composite-part",
    "selector": ".is-open, .is-primary, .is-draw",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Open, primary next-step and draw markers recolor their result host without changing its geometry.",
    "control": false,
    "properties": []
  },
  {
    "id": "result-open-hosts",
    "role": "composite-part",
    "selector": ".bracket-match.is-open, .tournament-fixture-score.is-open",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Open bracket boxes and open fixture scores only recolor their host; the static open result action shares the marker class.",
    "control": false,
    "properties": []
  },
  {
    "id": "poll-legend-open",
    "role": "composite-part",
    "selector": ".event-poll-legend-dot.is-open",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "The open-answer legend dot only recolors itself; it shares the open marker class with result actions.",
    "control": false,
    "properties": []
  },
  {
    "id": "bracket-row",
    "role": "composite-part",
    "selector": ".bracket-team-row",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Each team is one half of the fixed composite bracket match; states own no separate height.",
    "dynamicUses": [
      {
        "file": "public/js/tournamentPresentation.js",
        "source": "class=\"${cls}\"",
        "reason": "Concrete bracket-row caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "rating-suggestion",
    "role": "composite-part",
    "selector": ".skill-suggestion-chip",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Inline application shortcut belongs to the rating label, with its existing icon/value geometry.",
    "dynamicUses": [
      {
        "file": "public/js/views/gameCatalog.js",
        "source": "class=\"skill-suggestion-chip ${diverges ? 'skill-suggestion-chip-diverges' : ''}\"",
        "reason": "Concrete rating-suggestion caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "structural-cards",
    "role": "structural-target",
    "selector": ".card, .list-row, .more-card, .home-current-navigate, .home-todo-navigate, .notification-highlight-link, .tournament-list-card",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Whole navigation/result cards preserve their existing row or multiline card geometry.",
    "control": false
  },
  {
    "id": "global-search-result",
    "role": "structural-target",
    "selector": ".global-search-result",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Whole search-result row retains its icon, title and description geometry."
  },
  {
    "id": "player-card",
    "role": "structural-target",
    "selector": ".player-card, .team-player, .check-row",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Whole player/selection rows preserve avatar, metadata and existing row geometry."
  },
  {
    "id": "player-selection-actions",
    "role": "structural-target",
    "selector": ".draft-pool-player, .tournament-drag-player",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Whole roster cards for picking/reordering, not standalone text buttons."
  },
  {
    "id": "structural-disclosure",
    "role": "structural-target",
    "selector": ".collapsible-section-header, .desktop-nav-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Disclosure headers retain 44px; desktop rail rows use 32px with a hovering fine pointer and 44px otherwise."
  },
  {
    "id": "row-layout",
    "role": "composite-part",
    "selector": ".row",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Layout attachment; the semantic control variant still owns its interior.",
    "control": false,
    "properties": []
  },
  {
    "id": "selection-state",
    "role": "composite-part",
    "selector": ".is-active, .is-selected",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Context-owned selection markers; no standalone control geometry.",
    "control": false,
    "properties": [
      "outline",
      "outline-offset"
    ]
  },
  {
    "id": "payment-state",
    "role": "composite-part",
    "selector": ".is-paid",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Payment state marker inherits its host control geometry.",
    "control": false,
    "properties": []
  },
  {
    "id": "arcade-segment",
    "role": "composite-part",
    "selector": ".arcade-mode-toggle, .arcade-mode-toggle-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Package-1 segment/pill contract remains 32px.",
    "dynamicUses": [
      {
        "file": "public/js/arcade/lobbyReady.js",
        "source": "class=\"arcade-mode-toggle-btn${active ? ' is-active' : ''}\"",
        "reason": "Concrete arcade-segment caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/arcade/views/battleship.js",
        "source": "class=\"arcade-mode-toggle-btn${orientation === 'horizontal' ? ' is-active' : ''}\"",
        "reason": "The Battleship orientation switch reuses the Arcade segment and marks the active orientation at runtime."
      },
      {
        "file": "public/js/arcade/views/battleship.js",
        "source": "class=\"arcade-mode-toggle-btn${orientation === 'vertical' ? ' is-active' : ''}\"",
        "reason": "The Battleship orientation switch reuses the Arcade segment and marks the active orientation at runtime."
      }
    ]
  },
  {
    "id": "arcade-mute",
    "role": "standard-control",
    "selector": ".arcade-mute-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "44 by 32px mute action beside standard toolbar text buttons."
  },
  {
    "id": "battleship-grid",
    "role": "structural-target",
    "selector": ".battleship-cell",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Square game-board cells sized by the grid; ship and shot markers never change the cell geometry.",
    "dynamicUses": [
      {
        "file": "public/js/arcade/views/battleship.js",
        "source": "class=\"battleship-cell ${segment?.className ?? ''}\"",
        "reason": "Concrete battleship-grid caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/arcade/views/battleship.js",
        "source": "class=\"battleship-cell ${shot ? `is-${shot}` : ''} ${selected ? 'is-selected' : ''}\"",
        "reason": "Concrete battleship-grid caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "battleship-ship-display",
    "role": "structural-target",
    "selector": ".battleship-ship-segment",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Ship decoration and orientation markers retain the structural board cell's hit box.",
    "properties": []
  },
  {
    "id": "challenge-targets",
    "role": "structural-target",
    "selector": ".challenge-rush-circle, .challenge-rush-big-button, .challenge-rush-choice, .challenge-rush-memory-cell",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Existing game reaction targets, choice tiles and memory cells keep their dedicated geometry.",
    "dynamicUses": [
      {
        "file": "public/js/arcade/views/challengeRush.js",
        "source": "class=\"btn challenge-rush-memory-cell${selected.has(index) ? ' is-selected' : ''}\"",
        "reason": "Concrete challenge-targets caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "chimp-grid",
    "role": "structural-target",
    "selector": ".chimp-cell",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Square Chimp Test tiles sized by the grid; number, hidden, revealed and wrong states never change the cell geometry.",
    "dynamicUses": [
      {
        "file": "public/js/arcade/views/chimp.js",
        "source": "class=\"${classes.join(' ')}\"",
        "reason": "The Chimp Test grid composes the tile state classes at runtime; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "scribble-tools",
    "role": "composite-part",
    "selector": ".scribble-size-btn, .scribble-swatch",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Internal brush-width and color samples in the drawing palette retain existing dimensions.",
    "dynamicUses": [
      {
        "file": "public/js/arcade/views/arcadeScribble.js",
        "source": "class=\"scribble-swatch ${tool.mode !== 'erase' && tool.color === color ? 'scribble-swatch-active' : ''}\"",
        "reason": "Concrete scribble-tools caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      },
      {
        "file": "public/js/arcade/views/arcadeScribble.js",
        "source": "class=\"btn btn-sm scribble-size-btn ${tool.mode !== 'erase' && tool.size === size ? 'btn-primary' : ''}\"",
        "reason": "Concrete scribble-tools caller composes selection/state classes; the static inventory does not infer the runtime branch. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "scribble-word-choice",
    "role": "structural-target",
    "selector": ".scribble-word-choice-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Dedicated word-selection game target retains its large type and padded choice surface."
  },
  {
    "id": "music-controls",
    "role": "standard-control",
    "selector": ".music-pairing-copy, .music-result-type-button",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Pairing icon and result-type buttons inherit shared control geometry.",
    "dynamicUses": [
      {
        "file": "public/js/views/music.js",
        "source": "class=\"btn btn-sm music-result-type-button${activeType === type ? ' is-selected' : ''}\"",
        "reason": "Titel and Playlists share one compact button helper; only the chosen type gets the is-selected outline. Component geometry remains owned by this entry."
      }
    ]
  },
  {
    "id": "native-control-line",
    "role": "composite-part",
    "selector": "button, input",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "The shared native control line-height rule owns the element baseline."
  },
  {
    "id": "native-color",
    "role": "composite-part",
    "selector": "input[type='color']",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Existing native color swatch is a structural picker surface, not a text field."
  },
  {
    "id": "poll-option-link",
    "role": "composite-part",
    "selector": ".event-poll-option-link",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Link action composes icon-button; only nonshrinking placement belongs to this attachment.",
    "properties": []
  },
  {
    "id": "kiosk-open-link",
    "role": "composite-part",
    "selector": ".kiosk-open-link",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Literal event-card action hook inherits the base button; no independent interior geometry.",
    "control": false,
    "properties": []
  },
  {
    "id": "arcade-player-surface",
    "role": "composite-part",
    "selector": ".arcade-player-tile",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Winner emphasis belongs to the existing player surface, not to an independent control.",
    "control": false
  },
  {
    "id": "onboarding-target-ring",
    "role": "composite-part",
    "selector": ".onboarding-target-ring",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Noninteractive tour decoration follows the highlighted element rectangle; it never resizes that control.",
    "control": false,
    "calls": [
      {
        "file": "public/js/onboarding.js",
        "callKey": "ring.style.width",
        "property": "width",
        "value": "`${rect.width}px`"
      },
      {
        "file": "public/js/onboarding.js",
        "callKey": "ring.style.height",
        "property": "height",
        "value": "`${rect.height}px`"
      }
    ]
  },
  {
    "id": "empty-state",
    "role": "composite-part",
    "selector": ".empty-state, .empty-state-structured, .empty-state-actions",
    "owner": "public/css/style.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Shared empty-state text, structure and recovery layout.",
    "control": false
  },
  {
    "id": "empty-state-compact",
    "role": "composite-part",
    "selector": ".empty-state-compact",
    "owner": "public/css/style.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Preserves the individually inventoried 16px padding of shallow loading/result slots.",
    "control": false
  },
  {
    "id": "empty-state-food-items",
    "role": "composite-part",
    "selector": ".empty-state-food-items",
    "owner": "public/css/domains.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Preserves small copy and vertical spacing in the empty food-position list.",
    "control": false
  },
  {
    "id": "empty-state-kiosk-loading",
    "role": "composite-part",
    "selector": ".empty-state-kiosk-loading",
    "owner": "public/css/kiosk.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Preserves the TV loading canvas inset.",
    "control": false
  },
  {
    "id": "empty-state-vote",
    "role": "composite-part",
    "selector": ".vote-empty-state",
    "owner": "public/css/domains.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Centered result/history slot in Vote.",
    "control": false
  },
  {
    "id": "empty-state-notifications",
    "role": "composite-part",
    "selector": ".notification-center-empty",
    "owner": "public/css/style.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Shared empty/loading/error slot inside the notification panel.",
    "control": false
  },
  {
    "id": "empty-state-music",
    "role": "composite-part",
    "selector": ".grouped-page-section .empty-state.music-idle",
    "owner": "public/css/overlays.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Idle Jam playback line stays compact between the card header and the playback controls.",
    "control": false
  },
  {
    "id": "empty-state-kiosk",
    "role": "composite-part",
    "selector": ".kiosk-vote-empty, .kiosk-vote-state, .kiosk-empty-state",
    "owner": "public/css/kiosk.css",
    "contract": "components/empty-state.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "TV tile placeholders center one larger line in their dashboard tile.",
    "control": false
  },
  {
    "id": "invite-link-field",
    "role": "standard-control",
    "selector": "input[type='text'].invite-link-field",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "purpose": "Small invitation URL text moves from the Admin caller to its field owner; the control height is unchanged.",
    "properties": [
      "font-size"
    ]
  },
  {
    "id": "info-warning-state",
    "role": "composite-part",
    "selector": ".info-tooltip-trigger--warning",
    "owner": "public/css/style.css",
    "contract": "components/info-tooltip.md#4-varianten",
    "purpose": "Warning colors inherit the help trigger interior.",
    "control": false,
    "properties": []
  },
  {
    "id": "calendar-day-state",
    "role": "composite-part",
    "selector": ".dt-day-today, .dt-day-in-range, .dt-day-selected",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Calendar selection/today colors and inset emphasis preserve the day target.",
    "control": false,
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "bracket-state",
    "role": "composite-part",
    "selector": ".is-tbd, .is-winner, .is-loser",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Bracket availability and outcome preserve the host geometry; only winner elevation may differ.",
    "control": false,
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "bracket-own-team",
    "role": "composite-part",
    "selector": ".is-mine",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "The signed-in player's own bracket row keeps the host geometry; only its accent edge and the rounded outer corners of that edge may differ.",
    "control": false,
    "properties": [
      "box-shadow",
      "border-top-left-radius",
      "border-bottom-left-radius",
      "border-top-right-radius",
      "border-bottom-right-radius"
    ]
  },
  {
    "id": "rating-divergence-state",
    "role": "composite-part",
    "selector": ".skill-suggestion-chip-diverges",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Divergent suggestion only changes emphasis colors.",
    "control": false,
    "properties": []
  },
  {
    "id": "battleship-shot-state",
    "role": "composite-part",
    "selector": ".is-ship, .is-hit, .is-miss, .is-sunk",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Ship tiles and shot dots are decoration inside the unchanged cell: markers are sized pseudo-elements, ships drop the cell radius.",
    "control": false,
    "properties": [
      "outline",
      "outline-offset",
      "width",
      "height",
      "box-shadow",
      "border-radius"
    ]
  },
  {
    "id": "chimp-tile-state",
    "role": "composite-part",
    "selector": ".is-number, .is-hidden, .is-empty, .is-revealed, .is-wrong",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Chimp Test tile states only change colors and the cursor; the grid cell keeps its geometry.",
    "control": false,
    "properties": []
  },
  {
    "id": "battleship-orientation-state",
    "role": "composite-part",
    "selector": ".is-ship-horizontal, .is-ship-vertical, .is-ship-start, .is-ship-end, .has-next-segment",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Orientation rounds only the bow and stern of a continuous ship bar; the cell keeps its geometry.",
    "control": false,
    "properties": [
      "border-start-start-radius",
      "border-start-end-radius",
      "border-end-start-radius",
      "border-end-end-radius"
    ]
  },
  {
    "id": "scribble-swatch-state",
    "role": "composite-part",
    "selector": ".scribble-swatch-active",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Selected swatch changes its border color without resizing the palette control.",
    "control": false,
    "properties": []
  },
  {
    "id": "home-group-member",
    "role": "structural-target",
    "selector": ".home-group-member",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#gruppen-home-und-kompakte-aktuell-liste",
    "purpose": "Whole group member card keeps its existing row height as a navigation target into the member profile.",
    "control": false
  },
  {
    "id": "home-group-overview-open",
    "role": "standard-control",
    "selector": ".home-group-overview-open",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#gruppen-home-und-kompakte-aktuell-liste",
    "purpose": "Inline group overview action links into group management without a filled button surface."
  },
  {
    "id": "arcade-icon-button",
    "role": "standard-control",
    "selector": ".arcade-icon-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#tokens-und-einzeilige-controls",
    "purpose": "Square 32px icon actions (fullscreen, mute) in the game header beside the compact match buttons."
  },
  {
    "id": "battleship-ship-option",
    "role": "structural-target",
    "selector": ".battleship-ship-option",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#strukturziele-mit-44-px",
    "purpose": "Ship picker tile with name, length bar and placed check; selected and placed states keep the tile geometry.",
    "dynamicUses": [
      {
        "file": "public/js/arcade/views/battleship.js",
        "source": "class=\"battleship-ship-option${selectedShip === ship.id ? ' is-selected' : ''}${placed.has(ship.id) ? ' is-placed' : ''}\"",
        "reason": "The ship picker marks the selected and the placed ship at runtime; the tile geometry stays owned by this entry."
      }
    ]
  },
  {
    "id": "scribble-thumb",
    "role": "composite-part",
    "selector": ".scribble-thumb-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Thumbs-up action lines up its icon and count; the compact button owns the geometry.",
    "properties": [],
    "dynamicUses": [
      {
        "file": "public/js/arcade/views/arcadeScribble.js",
        "source": "class=\"btn btn-sm scribble-thumb-btn ${myThumbActive ? 'btn-primary' : ''}\"",
        "reason": "The live thumbs-up marks the own vote as primary at runtime; the compact button keeps its shared geometry."
      }
    ]
  },
  {
    "id": "arcade-stats-filter",
    "role": "composite-part",
    "selector": ".arcade-stats-filter",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "Hook for the statistics game filter; the native select keeps the shared field geometry.",
    "properties": []
  },
  {
    "id": "battleship-placed-state",
    "role": "composite-part",
    "selector": ".is-placed",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "purpose": "A placed ship in the picker only changes emphasis colors.",
    "control": false,
    "properties": []
  },
  {
    "id": "welcome-trailer-control",
    "role": "composite-part",
    "selector": ".onboarding-trailer-control, .onboarding-trailer-fullscreen, .onboarding-trailer-sound",
    "owner": "public/css/overlays.css",
    "contract": "components/welcome-trailer.md#6-komponenteneigene-invarianten",
    "purpose": "Translucent pill controls floating over the full-page welcome trailer; the muted sound control carries the accent gradient.",
    "properties": [
      "min-height",
      "padding",
      "font-size",
      "border-radius",
      "width",
      "box-shadow"
    ]
  },
  {
    "id": "welcome-trailer-start",
    "role": "composite-part",
    "selector": ".onboarding-trailer-start",
    "owner": "public/css/overlays.css",
    "contract": "components/welcome-trailer.md#6-komponenteneigene-invarianten",
    "purpose": "Large round play action, shown only when the browser blocks even muted autoplay.",
    "properties": [
      "width",
      "height",
      "border-radius",
      "box-shadow"
    ]
  }
];

export const permanentVariants = [
  {
    "id": "section-tab-gliding",
    "role": "standard-control",
    "selector": ".section-tabs.is-gliding .section-tab",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "While the highlight travels, tabs lend their surface to a layer below the label; the button's own geometry is unchanged.",
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "section-tab-glide-layer",
    "role": "composite-part",
    "selector": ".section-tabs.is-gliding .section-tab::before, .section-tabs.is-gliding .section-tab[aria-current]::after",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Temporary noninteractive surface layers behind the tab labels match the tab's box and radius.",
    "properties": [
      "border-radius",
      "width"
    ]
  },
  {
    "id": "area-tour-modal",
    "role": "composite-part",
    "selector": ".area-tour-backdrop .modal, .area-tour-backdrop .modal[data-tour-placement='top']",
    "owner": "public/css/overlays.css",
    "contract": "components/area-tour.md#geometrie",
    "reason": "Named manual-tour presentation retains the standard modal width; actual example views occupy a separate isolated frame across the viewport.",
    "control": false
  },
  {
    "id": "welcome-trailer-control-glyph",
    "role": "composite-part",
    "selector": ".onboarding-trailer-control .ui-icon",
    "owner": "public/css/overlays.css",
    "contract": "components/welcome-trailer.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Icons inside the floating trailer controls match the control text size."
  },
  {
    "id": "welcome-trailer-start-glyph",
    "role": "composite-part",
    "selector": ".onboarding-trailer-start .ui-icon",
    "owner": "public/css/overlays.css",
    "contract": "components/welcome-trailer.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The play glyph fills the large round start button and is optically centered."
  },
  {
    "id": "readiness-status-glyph",
    "role": "composite-part",
    "selector": ".readiness-status .ui-icon",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The Admin readiness status icon matches the size of its status text; the text keeps the meaning without color."
  },
  {
    "id": "admin-indicator-glyph",
    "role": "composite-part",
    "selector": ".admin-indicator .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The admin-mode shield on the topbar logo sizes its glyph to the small round badge; it is not interactive."
  },
  {
    "id": "invite-link-row-field",
    "role": "standard-control",
    "selector": ".profile-row-main > .invite-link-field",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The read-only invite URL fills the row's text column beside its copy action and may shrink below its intrinsic width."
  },
  {
    "id": "event-card-detail-glyph",
    "role": "composite-part",
    "selector": ".event-card-detail-icon .ui-icon",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Event detail actions size their internal glyph independently of the control surface."
  },
  {
    "id": "desktop-navigation-glyph",
    "role": "composite-part",
    "selector": ":root[data-layout-mode='desktop'] .desktop-nav-icon .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Desktop navigation uses a compact glyph inside the standard navigation target."
  },
  {
    "id": "list-row-glyph",
    "role": "composite-part",
    "selector": ".list-row-icon .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "List rows size their leading glyph independently of row geometry."
  },
  {
    "id": "navigation-glyph",
    "role": "composite-part",
    "selector": ".nav-icon .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Primary navigation uses a dedicated glyph size inside its touch target."
  },
  {
    "id": "badge-glyph",
    "role": "composite-part",
    "selector": ".badge .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Badge glyphs remain compact and do not define badge geometry."
  },
  {
    "id": "game-catalog-menu-glyph",
    "role": "composite-part",
    "selector": ".game-catalog-sort-trigger .ui-icon, .game-catalog-filter-trigger .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "reason": "Sorting and filter triggers share one compact chevron size."
  },
  {
    "id": "game-catalog-filter-divider",
    "role": "composite-part",
    "selector": ".game-catalog-filter-section + .game-catalog-filter-section",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "reason": "The second filter group adds spacing and a divider without changing its chip controls."
  },
  {
    "id": "game-catalog-mobile-menu-panel",
    "role": "composite-part",
    "selector": ".game-catalog-sort-menu .game-catalog-sort-panel, .game-catalog-filter-menu .game-catalog-filter-panel",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "reason": "Catalog menus become bounded fixed panels above mobile navigation."
  },
  {
    "id": "more-card-glyph",
    "role": "composite-part",
    "selector": ".more-card .list-row-icon .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "More cards reduce their list glyph within the existing icon slot."
  },
  {
    "id": "game-track-glyph",
    "role": "composite-part",
    "selector": ".game-track-indicator .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The game tracking indicator uses a compact status glyph."
  },
  {
    "id": "action-menu-trigger",
    "role": "standard-control",
    "selector": ".action-menu > summary.btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Bordered 32px trigger with chevron; short application-owned label."
  },
  {
    "id": "action-menu-entry",
    "role": "structural-target",
    "selector": ".action-menu-panel .btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent menu rows remain at least 44px high/wide and allow wrapping."
  },
  {
    "id": "topbar-icons",
    "role": "standard-control",
    "selector": ".topbar .icon-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Topbar placement reserves 44px width; interior belongs to icon-button."
  },
  {
    "id": "selection-buttons",
    "role": "standard-control",
    "selector": ".selection-toolbar .btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Selection actions keep the base minimum, including the numeric square variant."
  },
  {
    "id": "poll-secondary",
    "role": "standard-control",
    "selector": ".event-poll-response-toolbar .btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Only the secondary background is contextual."
  },
  {
    "id": "poll-text-width",
    "role": "standard-control",
    "selector": ".event-poll-response-toolbar .btn:not(.btn-square)",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "44px text minimum excludes numeric squares in both selected and unselected states."
  },
  {
    "id": "poll-choice-text",
    "role": "standard-control",
    "selector": ".event-poll-choice-control .selection-toolbar .event-poll-choice-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Compact text presentation keeps the standard 32px minimum."
  },
  {
    "id": "poll-selected-answer",
    "role": "standard-control",
    "selector": ".event-poll-response-toolbar .btn.is-selected",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The chosen answer is marked by a 1px inset accent outline instead of the gradient; geometry stays with the base or square variant.",
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "rating-scale-selected",
    "role": "standard-control",
    "selector": ".rating-scale .event-poll-response-toolbar .btn.is-selected",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "On the Bock/Skill scale the chosen number and its inset outline take that scale's saturated color; geometry stays with the square variant.",
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "rating-scale-hint",
    "role": "standard-control",
    "selector": ".rating-scale .event-poll-response-toolbar .btn.is-hint:not(.is-selected):not(:focus-visible)",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "On a Vote ballot the viewer's own Bock gets a faint dashed outline as orientation; geometry stays with the square variant.",
    "properties": [
      "outline",
      "outline-offset"
    ]
  },
  {
    "id": "checklist-table-action",
    "role": "standard-control",
    "selector": ".checklist-table-action > .btn",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Übernehmen and Abgeben fill the fixed To-Do action column, so both share one width and line up from row to row.",
    "properties": [
      "width"
    ]
  },
  {
    "id": "profile-row-action",
    "role": "standard-control",
    "selector": ".profile-row-action > .btn, .profile-row-action > select",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Mein Profil keeps one fixed right-hand action column across all cards, so compact buttons and the view select share one width; the select matches the compact buttons' type size.",
    "properties": [
      "width",
      "font-size"
    ]
  },
  {
    "id": "broadcast-table-action",
    "role": "standard-control",
    "selector": ".broadcast-table-action > .btn",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Beenden fills the fixed Durchsage action column, so it lines up from row to row.",
    "properties": [
      "width"
    ]
  },
  {
    "id": "broadcast-send",
    "role": "standard-control",
    "selector": ".broadcast-form-footer > .btn",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Senden is exactly as wide as the time field above it, so the form ends flush on one right edge.",
    "properties": [
      "width"
    ]
  },
  {
    "id": "music-row-action",
    "role": "standard-control",
    "selector": ".music-setup-step-action > .btn, .music-search-action > .btn",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Jam setup steps and search results keep one fixed right-hand action column, so their compact buttons share one width and line up from row to row.",
    "properties": [
      "width"
    ],
    "dynamicUses": [
      {
        "file": "public/js/views/music.js",
        "source": "class=\"btn btn-sm${current === 0 ? ' btn-primary' : ''}\"",
        "reason": "Paket herunterladen carries the gradient only while it is the next setup step."
      },
      {
        "file": "public/js/views/music.js",
        "source": "class=\"btn btn-sm${hasKnownController ? ' btn-primary' : ''}\"",
        "reason": "Code erzeugen carries the gradient only for a known controller that just needs a fresh code."
      }
    ]
  },
  {
    "id": "music-result-selected",
    "role": "standard-control",
    "selector": ".music-result-type-button.is-selected",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The chosen Jam result type is marked by a 1px inset accent outline instead of the gradient; geometry stays with the base variant.",
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "checklist-choice-selected",
    "role": "standard-control",
    "selector": ".checklist-choice-toolbar .btn.is-selected",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The chosen To-Do kind is marked by a 1px inset accent outline instead of the gradient; geometry stays with the base variant.",
    "properties": [
      "box-shadow"
    ]
  },
  {
    "id": "poll-note-field",
    "role": "standard-control",
    "selector": ".event-poll-note-input",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The poll description starts as one line and grows with its content up to four control heights.",
    "properties": [
      "max-height"
    ]
  },
  {
    "id": "poll-option-extra-toggle",
    "role": "standard-control",
    "selector": ".event-poll-option-extra-toggle[aria-expanded='true']",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Icon button that opens an option's note and link fields; only its expanded color is contextual."
  },
  {
    "id": "poll-flag-checkbox",
    "role": "composite-part",
    "selector": ".event-poll-flag input[type='checkbox']",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Native checkbox glyph is an internal 20px part of a labeled poll setting.",
    "properties": [
      "width",
      "height"
    ]
  },
  {
    "id": "search-field",
    "role": "standard-control",
    "selector": ".search-select-control > input",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Native field reserves the integrated dropdown action width."
  },
  {
    "id": "selection-search-actions",
    "role": "standard-control",
    "selector": ".selection-search-trigger, .selection-search-close",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Matching search/open/close icon boxes."
  },
  {
    "id": "profile-preview",
    "role": "composite-part",
    "selector": ".profile-color-picker-preview",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Noninteractive preview exactly mirrors the adjacent 32px field height."
  },
  {
    "id": "team-move-picker",
    "role": "standard-control",
    "selector": ".team-move-control select",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Transparent native team picker covers its icon slot on touch layouts."
  },
  {
    "id": "vote-game-toolbar",
    "role": "composite-part",
    "selector": ".game-catalog-toolbar.vote-game-toolbar",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "reason": "The Vote start dialog reuses the catalog toolbar with the bulk toggle beside sorting and filter below its full-width search."
  },
  {
    "id": "vote-game-menu-panel",
    "role": "composite-part",
    "selector": ".vote-game-toolbar .game-catalog-sort-menu .game-catalog-sort-panel, .vote-game-toolbar .game-catalog-filter-menu .game-catalog-filter-panel",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#spielkatalog-werkzeugleiste",
    "reason": "Inside the Vote start dialog the catalog's phone menus open below their trigger instead of above the covered bottom navigation."
  },
  {
    "id": "arrival-sort-mobile",
    "role": "standard-control",
    "selector": ".arrivals-mobile-sort .arrivals-sort-button",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Bordered phone sorting controls retain the same single-line height."
  },
  {
    "id": "interactive-chip",
    "role": "standard-control",
    "selector": "button.chip",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "32px filter control; passive chips keep their existing label geometry."
  },
  {
    "id": "food-position-slots",
    "role": "composite-part",
    "selector": ".food-order-item-action",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Group-row icon actions share one 44px slot width, so every row of an order card keeps the same controls column."
  },
  {
    "id": "food-payment-marker",
    "role": "standard-control",
    "selector": ".food-order-group-actions .payment-paid-marker",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Group paid marker keeps the same 32px action line."
  },
  {
    "id": "food-header",
    "role": "structural-target",
    "selector": ".food-order-card-header",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent 44px card header row, including its disclosure and other actions."
  },
  {
    "id": "food-open-section-action",
    "role": "standard-control",
    "selector": ".food-order-open-section > .grouped-page-section-title > .btn",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The primary header action stays on one line; the section title wraps on phones instead."
  },
  {
    "id": "food-amount-copy",
    "role": "standard-control",
    "selector": ".food-order-group-amount-wrap > .food-order-group-copy, .food-order-total-value > .food-order-item-copy",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The copy action directly before an amount is a 32px square, so person sums and the total share one right-aligned amount column."
  },
  {
    "id": "food-inline-remove",
    "role": "composite-part",
    "selector": ".food-order-item-main > .food-order-item-remove, .food-order-item-main > .food-order-item-remove .ui-icon",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "The own position remove action sits inline after the dish name, exactly one text line high with a 14px glyph, so position rows keep a single amount column."
  },
  {
    "id": "arcade-toolbar-buttons",
    "role": "standard-control",
    "selector": ".arcade-toolbar .btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Wrapped toolbar labels grow; no creation-row or segment geometry changes."
  },
  {
    "id": "challenge-test-disclosure",
    "role": "standard-control",
    "selector": ".challenge-rush-test-selector > summary",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "32px application-owned test-selector disclosure."
  },
  {
    "id": "topbar-title",
    "role": "structural-target",
    "selector": ".topbar-title",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent 44px brand/navigation row."
  },
  {
    "id": "desktop-navigation",
    "role": "structural-target",
    "selector": ":root[data-layout-mode='desktop'] .desktop-nav-btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Desktop navigation uses standard 32px rows for a hovering fine pointer and keeps 44px touch targets otherwise."
  },
  {
    "id": "page-heading",
    "role": "structural-target",
    "selector": ".view-container > .view-title, .page-title-row",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent page-header alignment row."
  },
  {
    "id": "subpage-heading",
    "role": "structural-target",
    "selector": ".more-subpage-title-row",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent compact page-header alignment row."
  },
  {
    "id": "tabbed-subpage-heading",
    "role": "structural-target",
    "selector": ".more-subpage-header--tabs",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Phone and laptop reserve two or three rows for tabs; desktop uses a compact single row."
  },
  {
    "id": "section-heading",
    "role": "structural-target",
    "selector": ".section-page-header",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent tabbed section-header reservation."
  },
  {
    "id": "section-title",
    "role": "structural-target",
    "selector": ".section-page-header .view-title",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent 44px heading line inside a section header."
  },
  {
    "id": "seating-seat",
    "role": "structural-target",
    "selector": "button.seating-seat",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "A seat of the physical table plan keeps the token-sized seat tile (--seating-seat-width/-height) with avatar, name and status instead of button chrome; it opens the seat dialog.",
    "dynamicUses": [
      {
        "file": "public/js/views/seating.js",
        "source": "class=\"seating-seat${player ? ' is-occupied' : ''}\"",
        "reason": "The editable seat marks an occupied seat at runtime; its geometry stays owned by this entry."
      }
    ]
  },
  {
    "id": "music-cover",
    "role": "structural-target",
    "selector": ".music-cover",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Noninteractive 76px artwork belongs to the music-card structure."
  },
  {
    "id": "kiosk-live-dot",
    "role": "structural-target",
    "selector": ".kiosk-live-dot, .kiosk-live-dot.is-active",
    "owner": "public/css/kiosk.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Noninteractive 8px pagination indicator for the TV Live-Status roster rotation, not a control."
  },
  {
    "id": "kiosk-match-row",
    "role": "structural-target",
    "selector": ".kiosk-match-team",
    "owner": "public/css/kiosk.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "reason": "Permanent 44px team row on the dedicated TV canvas."
  },
  {
    "id": "arcade-setting-row",
    "role": "composite-part",
    "selector": ".arcade-lobby-setting-options .check-row",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding"
    ],
    "reason": "Existing composite checkbox setting row, not a standalone text button."
  },
  {
    "id": "checkbox-in-row",
    "role": "composite-part",
    "selector": ".check-row input[type='checkbox']",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Native checkbox glyph is an internal 20px part of the labeled selection row."
  },
  {
    "id": "event-card-chevron",
    "role": "composite-part",
    "selector": ".event-card .food-order-card-chevron .ui-icon",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "A fixed 16px chevron lets the open Event card indent its sections exactly to the title edge."
  },
  {
    "id": "event-info-icon-actions",
    "role": "composite-part",
    "selector": ".event-info-actions .icon-btn",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width"
    ],
    "reason": "Copy and map icons sit tight beside the calendar controls in an Infos row."
  },
  {
    "id": "event-roster-slot",
    "role": "composite-part",
    "selector": ".event-roster-slot > .btn",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "\"Einladen\" fills the same fixed slot as the Bezahlt marker so both align flush right."
  },
  {
    "id": "nested-card-surface",
    "role": "composite-part",
    "selector": ".card .card, .card .card .card, .card .card .card .card, .card .card .card .card .card",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "box-shadow"
    ],
    "reason": "Nested card surfaces alternate colors by depth and omit redundant elevation."
  },
  {
    "id": "tournament-skill-field",
    "role": "composite-part",
    "selector": ".tournament-team-skill-header input",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "min-width"
    ],
    "reason": "Team skill field fits the header alongside the team label."
  },
  {
    "id": "vote-selection-row",
    "role": "composite-part",
    "selector": ".vote-game-grid .check-row",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width",
      "padding",
      "border-radius"
    ],
    "reason": "Existing game-selection card frame and inset; native checkbox owns its glyph."
  },
  {
    "id": "kiosk-login-field",
    "role": "composite-part",
    "selector": ".kiosk-login-card input",
    "owner": "public/css/kiosk.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "Native login field fills the centered TV login card."
  },
  {
    "id": "kiosk-winner",
    "role": "composite-part",
    "selector": ".kiosk-match-team.is-winner",
    "owner": "public/css/kiosk.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "box-shadow"
    ],
    "reason": "TV winner rail supplements its textual winner state."
  },
  {
    "id": "onboarding-rating-actions",
    "role": "composite-part",
    "selector": ".onboarding-rating-dialog .onboarding-rating-actions .btn",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width",
      "padding-inline",
      "font-size",
      "white-space"
    ],
    "reason": "Existing rating-panel composite action row keeps its short application labels and horizontal density at the shared minimum height."
  },
  {
    "id": "arrival-header-action",
    "role": "composite-part",
    "selector": ".arrivals-carpool-section > .grouped-page-section-title > .btn",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "white-space"
    ],
    "reason": "The carpool header action keeps one line while the long direction title wraps on phones."
  },
  {
    "id": "calendar-month-fields",
    "role": "composite-part",
    "selector": ".dt-popover-month-year select",
    "owner": "public/css/style.css",
    "contract": "components/date-time-field.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width",
      "padding",
      "font-size"
    ],
    "reason": "Month/year selectors are internal calendar parts at the shared control height."
  },
  {
    "id": "event-context-toggle",
    "role": "composite-part",
    "selector": ".event-context .search-select-toggle",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding-right"
    ],
    "reason": "On phones the topbar event switcher keeps its toggle's tap target but sits the chevron at the right edge, so the event name keeps its room and ends in an ellipsis before it."
  },
  {
    "id": "seating-count-field",
    "role": "composite-part",
    "selector": ".seating-count-input",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "Seat counts per side in the \"Tisch ändern\" dialog hold two digits; the field is only as wide as its content."
  },
  {
    "id": "info-board-content-field",
    "role": "composite-part",
    "selector": ".info-board-content-field",
    "owner": "public/css/overlays.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "max-height"
    ],
    "reason": "The info entry content starts on one line and grows with its text up to eight control heights."
  },
  {
    "id": "event-context-search-field",
    "role": "composite-part",
    "selector": ".event-context .search-select-control > input",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding-right"
    ],
    "reason": "Compact event switcher reserves its integrated selector action."
  },
  {
    "id": "search-status-reserve",
    "role": "composite-part",
    "selector": ".search-select.has-status-icon .search-select-control > input",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding-left"
    ],
    "reason": "Searchable select reserves the established status icon inside the field."
  },
  {
    "id": "number-stepper-reserve",
    "role": "composite-part",
    "selector": ".number-stepper input[type='number']",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding-right"
    ],
    "reason": "Native number field reserves the internal half-stepper column."
  },
  {
    "id": "selection-number-width",
    "role": "composite-part",
    "selector": ".selection-toolbar input[type='number']",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "Existing numeric selection field has a stable toolbar column."
  },
  {
    "id": "selection-search-field",
    "role": "composite-part",
    "selector": ".selection-search-field input",
    "owner": "public/css/style.css",
    "contract": "components/selection-search.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width",
      "width"
    ],
    "reason": "Shared search field fills its wrapping search container."
  },
  {
    "id": "tournament-count-width",
    "role": "composite-part",
    "selector": ".tournament-team-count-field input[type='number']",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "Team count fills its labeled field column."
  },
  {
    "id": "roster-selection-frame",
    "role": "composite-part",
    "selector": ".player-selection-grid .check-row",
    "owner": "public/css/style.css",
    "contract": "components/roster-picker.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width",
      "padding",
      "border-radius"
    ],
    "reason": "Shared roster owns the checkbox-card inset, border radius and safe name reflow."
  },
  {
    "id": "player-assignment-field",
    "role": "composite-part",
    "selector": ".player-assignment-row select",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "Player assignment select fills its row column."
  },
  {
    "id": "info-trigger-glyph",
    "role": "composite-part",
    "selector": ".info-tooltip-trigger .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/info-tooltip.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "The trigger is a button and inherits no font size, so its 16px glyph is pinned instead of resolved from 1.2em."
  },
  {
    "id": "icon-button-glyph",
    "role": "composite-part",
    "selector": ".icon-btn .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Base icon-button owns its 20px glyph independently of hit-box geometry."
  },
  {
    "id": "chip-glyph",
    "role": "composite-part",
    "selector": ".chip .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Chip component owns its 15px glyph."
  },
  {
    "id": "number-stepper-glyph",
    "role": "composite-part",
    "selector": ".number-stepper-btn .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Supplementary half-stepper owns its 11px arrow glyph."
  },
  {
    "id": "rating-suggestion-glyph",
    "role": "composite-part",
    "selector": ".skill-suggestion-chip .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Inline rating shortcut owns its 14px glyph."
  },
  {
    "id": "arrival-sort-glyph",
    "role": "composite-part",
    "selector": ".arrivals-sort-button .ui-icon, .player-detail-sort-button .ui-icon",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Sort control owns its font-relative glyph."
  },
  {
    "id": "poll-vote-cell-glyph",
    "role": "composite-part",
    "selector": ".event-poll-vote-cell .ui-icon",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "Answer symbols of the vote table keep one compact glyph size so every cell reads at the same weight."
  },
  {
    "id": "draw-tournament-options",
    "role": "composite-part",
    "selector": ".draw-tournament-options > .check-row",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding-block"
    ],
    "reason": "Checkbox options share one wrapping row in the compact tournament dialog; the row gap replaces the list-row padding."
  },
  {
    "id": "game-chip-focus-state",
    "role": "composite-part",
    "selector": ".player-card-games .chip.chip-foreground, .player-card-games .chip.chip-background",
    "owner": "public/css/domains.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "properties": [],
    "reason": "Existing gameChipsHtml in format.js marks focused/background games by color and opacity; these are passive labels, with no protected interior override."
  },
  {
    "id": "card-open-menu-state",
    "role": "composite-part",
    "selector": ".card.has-open-action-menu",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "properties": [],
    "reason": "actionMenu.js raises the card stacking order while its menu is open; it does not alter control interior."
  },
  {
    "id": "poll-card-container",
    "role": "composite-part",
    "selector": ".card.event-poll-card",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "properties": [
      "padding"
    ],
    "reason": "Poll cards delegate the standard card inset to their header and expanded content, so the outer container must not add it a second time."
  },
  {
    "id": "desktop-navigation-state",
    "role": "composite-part",
    "selector": ":root[data-layout-mode='desktop'] .desktop-nav-btn.active",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "properties": [],
    "reason": "app.js toggles the active desktop navigation entry; only colors, font weight and background change."
  },
  {
    "id": "player-dragging-state",
    "role": "composite-part",
    "selector": ".tournament-drag-player.is-dragging",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#zusatzklassen-und-zusammengesetzte-controls",
    "properties": [],
    "reason": "The tournament and matchmaking drag callers lower the moving roster row opacity without resizing it."
  },
  {
    "id": "home-current-compact-navigate",
    "role": "composite-part",
    "selector": ".home-current--compact .home-current-navigate",
    "owner": "public/css/style.css",
    "contract": "components/controls.md#gruppen-home-und-kompakte-aktuell-liste",
    "properties": [
      "min-height",
      "padding"
    ],
    "reason": "Compact current list tightens its existing navigation rows to the tap-target height and inset."
  },
  {
    "id": "arcade-game-icon",
    "role": "composite-part",
    "selector": ".arcade-game-icon .ui-icon",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "The game symbol in a lobby row is a 20px glyph inside its noninteractive icon tile."
  },
  {
    "id": "arcade-lobby-join-width",
    "role": "composite-part",
    "selector": ".arcade-lobby-row-action .btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "The join action fills the fixed action column of a lobby row so every row aligns."
  },
  {
    "id": "arcade-target-score-field",
    "role": "composite-part",
    "selector": ".arcade-lobby-target-score input, .arcade-lobby-target-score select",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "The score-target field in a lobby card only needs room for two digits."
  },
  {
    "id": "arcade-create-dialog-segment",
    "role": "composite-part",
    "selector": ".arcade-create-form .arcade-mode-toggle, .arcade-create-form .arcade-mode-toggle-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width"
    ],
    "reason": "Mode and opponent switches in the create dialog share one row with equal segment widths."
  },
  {
    "id": "arcade-stats-select-width",
    "role": "composite-part",
    "selector": ".arcade-stats-toolbar select",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "min-width"
    ],
    "reason": "The statistics filter sizes to its longest game name instead of the full card width."
  },
  {
    "id": "battleship-selected-cell",
    "role": "composite-part",
    "selector": ".battleship-cell.is-selected",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "box-shadow"
    ],
    "reason": "The aimed cell gets an inset accent ring inside the unchanged cell."
  },
  {
    "id": "battleship-ship-check",
    "role": "composite-part",
    "selector": ".battleship-ship-check .ui-icon",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "height"
    ],
    "reason": "The placed check is a 12px glyph inside the ship picker tile."
  },
  {
    "id": "battleship-orientation-segment",
    "role": "composite-part",
    "selector": ".battleship-setup .arcade-mode-toggle-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "padding-inline"
    ],
    "reason": "The orientation switch above the board uses wider segments for its longer labels."
  },
  {
    "id": "arcade-answer-input",
    "role": "composite-part",
    "selector": ".quiz-answer-row input, .scribble-guess-row input",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "min-width"
    ],
    "reason": "Answer and guess fields may shrink beside their submit button instead of overflowing on phones."
  },
  {
    "id": "arcade-header-mute",
    "role": "composite-part",
    "selector": ".arcade-game-header .arcade-mute-btn",
    "owner": "public/css/arcade.css",
    "contract": "components/controls.md#11-permanente-varianten-und-befristete-ausnahmen",
    "properties": [
      "width",
      "min-width",
      "min-height",
      "padding"
    ],
    "reason": "In the game header the mute toggle matches the 32px square fullscreen icon beside it."
  }
];

export const temporaryExceptions = [];
