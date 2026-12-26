# Produktregeln: Orga und Events

Diese Datei enthält die aus dem Designkern verschobenen Regeln zu Sitzstatus, Bestellungen, Orga-Abläufen, Events und An- beziehungsweise Abreise.

## Sitzstatus

- **Seating status** — `.seating-status-indicator` sits directly after the gamer name and mirrors
  the shared live state as green „Spielt“, blue „Online“, yellow „Pause“ or grey „Offline“
  (`--state-offline`, never the danger red). Its German title and accessible label preserve the
  meaning beyond color. All indicators are small static dots without motion.
  Every `.seating-seat` uses the same width and height on all four table sides, so vertical sides
  no longer stretch into wide rows. The long sides share their row: once they hold more seats than
  fit, every seat shrinks evenly instead of scrolling, and past eight seats a side shows the name
  below the avatar without the real name. On phones the table stands upright, turned a quarter
  clockwise: the long sides become two columns of full-width seats and the short sides the rows
  above and below, so every seat keeps its real neighbours and nothing scrolls sideways.

## Durchsagen, Bestellungen und Orga

- **Broadcasts** — The page holds three grouped sections: „Neue Durchsage“, „Aktuell“ and
  „Historie“. The form puts „Nachricht“ (a one-line textarea that grows with line breaks;
  Ctrl/Cmd+Enter sends) and „Sichtbar bis“ in one row, stacked on phones, and ends with a compact
  „Senden“ as wide as the time field. „Aktuell“ always shows the running broadcasts and collapses
  to the one-row empty card „Keine laufende Durchsage“. „Historie“ holds ended and expired
  broadcasts, starts collapsed, keeps its open state across live re-renders and is omitted while
  empty. Both use one calm table without column headers: the message cut at 40 characters (line
  breaks shown as „ · “), the sender (one's own name bold), a short state text („Bis 07:43 Uhr“,
  „Beendet …“, „Abgelaufen …“) and a fixed action column with a neutral „Beenden“ for one's own
  running broadcasts. The whole row opens a detail dialog with the full message, its line breaks,
  sender and times, where the creator can also end it. Web addresses in the message
  (`https://…`, `http://…`, `www.…`) are links there that open in a new tab; trailing sentence
  punctuation stays text. The table preview, notifications and the Kiosk banner keep plain text,
  because their whole surface is already one action or read-only. The Kiosk banner shows the message on up to
  two lines.
- **Newsticker** — The Broadcast screen starts with ten generated headlines. It adds one new
  headline after a randomly selected interval from three to ten minutes. All screens for the same
  event share the same feed and update time.
- **Mitbring-Listen** — Essen holds a „Mitbringen“ section below „Offene Bestellungen“ for
  things people bring along, such as a New Year's buffet. Every participant can open a list
  („Liste anlegen“: title, optional time and info, categories one per line, prefilled with
  Hauptgericht, Salat & Beilage, Dessert, Snacks, Getränke and Sonstiges; at most 12 categories of
  30 characters, no duplicates). Opening a list notifies the others with a toast. Each list is one
  full-width card: the title, a compact gradient „Eintragen“ and, for its creator or an admin, an
  „Aktion“ menu with „Bearbeiten“, the share link and „Löschen“; everyone else gets the share link
  as a direct button (see „Share links“ below). Below the meta line (time, creator, number of
  entries) the categories follow in the list's order, each with its entry count; an empty category
  reads „Noch nichts“, so gaps are visible at a glance. An entry names what someone brings, the
  category, optionally for how many people (1–99) and the hints vegetarisch, vegan, glutenfrei,
  laktosefrei, enthält Nüsse or enthält Alkohol. Everyone changes or removes only their own entries;
  admins may change or remove any. A category that still holds entries cannot be removed from the
  list. The lists belong to the `food` area and are hidden with it.
- **Share links** — Every participant can share one poll, To-Do (in its details), Mitbring-Liste or
  Sammelbestellung. On phones the button reads „Link teilen“ and opens the system share sheet,
  because the installed web app has no address bar; on laptops, and where the browser offers no
  share sheet, it reads „Link kopieren“. The short links `/u/<pollId>`, `/t/<taskId>`,
  `/m/<listId>` and `/b/<orderId>` lead, after the login gate if needed, to the entry's event and
  highlight its card; a To-Do opens its details once. A deleted entry's link opens its area. A link
  never grants access: whoever is not a confirmed participant of the event, or opens it after the
  event ended, stays in their own event and is told so, with a pointer to open invitations in „Mein
  Profil“.
- **Food orders** — Open and historical orders use one full-width nested card per row with the
  standard hairline border and no accent rails or state badges. The card header holds the title and,
  for the creator or an admin, the next lock step as a compact neutral button (`Abschicken` for an
  open order, `Schließen` for a sent one) plus the shared `Aktion` menu with `Bestellübersicht`,
  `Info bearbeiten`, `Wieder öffnen`, the share link and `Löschen` as the state allows. Once an order has several
  orderer groups, the menu starts with `Alle ausklappen`/`Alle einklappen`; members who do not manage
  the order get that toggle and the share link as direct buttons instead of a menu. Below the header one compact meta line lists, in this
  order and leaving out empty values: the state in Historie (`Abgeschickt`/`Geschlossen`), the
  creator, `Versand 20.08. 19:30 Uhr` or else the creation time, the number of people, `offen <Betrag>`
  or `alle bezahlt`, `1 Preis fehlt`/`<n> Preise fehlen`, and a `Speisekarte` link. Free-text info
  follows as one gray line. The order-wide PayPal link is not repeated there; paying happens per
  person. The view keeps the free-text description suggestions, quantity field, optional unit price
  with euro suffix, consolidated list and lifecycle actions. The add form sits above the orderer
  groups so `Gesamt` stays the card's last row; its `Hinzufügen` button is compact and, on phones,
  sits at the bottom right below quantity and price.

  Beim Abschicken werden automatisch [Orga-Punkte im Kategorie-Journal](points-journal.md#orga-punkte-für-sammelbestellungen)
  verbucht: 3/4/5 für den Organisator ab 3/6/9 anderen Bestellern und je 1 pro
  abgegebener eigener Bestellung, unabhängig von der Bestellfrist. Mehrere Positionen derselben Person zählen nur einmal.
  Wiederöffnen und Löschen passen die Ansprüche nachvollziehbar an; Friständerungen verändern keine Punkte.
  Die sichtbare Kategorieansicht folgt separat; das bisherige Wettguthaben wird nicht erhöht.

  Payment is a per-person handoff, never a per-position action. The card reads like an invoice:
  every amount sits in one right-aligned last column. Each orderer group row carries the same
  controls so the columns never open gaps: the two-state paid marker, the PayPal action when the order
  has a link, then the copy action directly before the tip-inclusive person sum. Copy stays visible
  but disabled while no price is known. The paid marker is checkbox-like: an empty box while open, a
  green checked box once paid, always labelled `Bezahlt`, so its fixed width never changes. It is
  derived from the group's items, is available to every authenticated member, and is disabled only
  after finalization. Marking and reversing happen directly without a confirmation; the tooltip
  names existing confirmers. When a group is paid, its position descriptions and amounts are struck
  through; reversing removes that treatment. Finalization is not permanent: the creator/an admin can
  reopen a finalized ("Geschlossen") order back to "Abgeschickt" through the same `Wieder öffnen`
  entry, which restores paid marking and metadata edits (items stay frozen until a further reopen).

  The PayPal button is the only payment handoff. It opens a blank tab synchronously, clears its opener,
  refreshes the order immediately before navigation, aborts when the order or any group item vanished,
  was paid elsewhere, lost its link, or has an incomplete price, and then navigates to the exact
  stored URL, appending the amount only for a bare `paypal.me` recipient link. A `Bezahlt?` dialog
  opens immediately after navigation, explains whether the amount was prefilled, lists every displayed
  position amount, and offers copy actions for both the total and stored PayPal address; only the
  affirmative answer marks all group items paid. The local `paypal` icon is the filled brand path in
  `icons.js`; other icons remain line icons.

  Below `--bp-md` an orderer group keeps its sum and copy action on the name row, above the position
  amounts, and moves the paid marker and PayPal action to a right-aligned row of their own.

  Position rows contain only quantity × description, the unit price as `je 2,50 €` when the quantity
  is above one, and the amount in the last column. The tip is named once, at `Gesamt`, not per row.
  Own open positions carry a small inline delete icon right after the description, one text line
  high; paid positions disable it and it opens the existing confirmation. There is no group-wide
  delete, no position-level copy or paid marker, and no row divider inside a group; orderer groups are
  flat rows divided by hairlines. `Gesamt` names `inkl. x % Trinkgeld` and a missing price.

  `Bestellübersicht` is the orderer's tool and lives in the creator's/admin's `Aktion` menu. It is a
  small table (`Gericht`, `Einzeln`, `Summe`) that deliberately contains no names or paid state: it
  consolidates normalized descriptions by exact unit price and ends with subtotal, tip and
  tip-inclusive total as its footer. Every orderer group starts collapsed; adding an own position
  opens the own group. When more than one order is open, each card starts collapsed to its header and
  meta line; a sibling `aria-expanded` button controls its body, and a search/push target expands
  exactly that card. A single open order has no card-collapse chrome. The same rule applies
  independently inside Historie: once it holds more than one closed/finalized order, each of its
  cards gets the identical collapsible header/chevron and starts collapsed too, while a single
  history entry stays chrome-free. A target for a sent order opens the history section and expands
  that specific card within it (when Historie holds more than one entry) instead of only the section
  itself. Both expanded-state sets live in module state and survive live re-renders.

  Two hours after an order is sent, unpaid active members become eligible for a direct payment
  reminder, repeated at most once per rolling two-hour window. Home's „Meine To-Dos“ lists the
  account's own unpaid positions as soon as the order is sent, with „Bezahlen“ and the „Bezahlt“
  marker; „Aktuell“ shows only orders that are still open. The
  reminder uses the same order deep link and a durable per-player/event send timestamp independent of
  the bounded push history.
- **Orga** — the area that holds the LAN's preparation, reached through „Mehr“.
  LAN point visibility is controlled separately on the event card in „Events & Gruppen“ by an
  admin or the recorded event creator, including creators without current participation. This
  control never grants roster or financial access; see [LAN-Punkte](lan-points-and-betting-rules.md).
  Its four area tabs are „Umfragen“, „An- & Abreise“, „Packliste“ and
  „To-Do“ (the last two formerly the separate „Checkliste“ and „An- & Abreise“ areas;
  docs/KONZEPT-PACKLISTE-TICKETS.md Abschnitt 9 records the earlier „Packliste“→„Checkliste“
  rename). „Events & Gruppen“ is deliberately not an Orga tab either: Orga organises work *inside*
  the selected workspace, while that view picks and creates the workspaces themselves, which is one
  level up (see [„Bereichsseiten und Mehr-Navigation“](navigation-and-account-rules.md#bereichsseiten-und-mehr-navigation)).
  Packliste is its own switchable area rather than part of „Aufgaben & Mitbringen“, so a workspace
  can keep the shared To-Do board without a packing list. TV-Kiosk is deliberately not an Orga tab — it lives only behind Admin's
  „Broadcast“ tool card (see [„Admin tools“](navigation-and-account-rules.md#profile-und-admin)) since opening the shared-screen dashboard is an
  admin task, not something every member needs from Orga. „Mehr“ opens Orga on its first tab,
  „Umfragen“, like every other area (`sectionEntryView()` in `sectionNav.js`), so the tab row's
  top-left tab is the one actually selected on arrival; the already persisted push url `/#checklist`
  is unaffected and still lands directly on To-Do. Tab labels carry no counts. The checklist's former in-view
  toggle is gone — its two halves are area tabs now, so no tab row nests inside another.
  In a general event the same routes keep their data and deep links but lose the Orga wrapper:
  An- & Abreise, Packliste and To-Do are direct bottom-nav pages. Each page owns its concise title
  and shows no Orga tab row. Umfragen occupies
  the fifth bottom-nav slot and opens the shared event poll view directly. A group instead uses the
  game-night navigation Home, Match, Vote, Essen, Spiele and Mehr. Its remaining planning routes
  stay together in the Orga wrapper under Mehr: Umfragen and To-Do are its only tabs because An- &
  Abreise and Packliste do not exist for a workspace nobody travels to.
  The personal list is one card headed „Eingepackt“ with the packed/total count beside the title
  and a soft gradient progress bar below it. The add-item field/button row sits directly under the
  bar, followed by one alphabetical list of flat hairline rows (Grundstock plus freely added
  custom entries, two columns from `--bp-md`). A checked item stays in place, shown via muted,
  struck-through text instead of a separate badge or group. Removing is an editing task: the
  compact neutral „Bearbeiten“ header action reveals a muted remove button in every row and turns
  into „Fertig“; ticking items works in both modes. An empty list shows „Noch keine Einträge.“ and
  no „Bearbeiten“ action.
  Any active member — not only Owner/Admin — can create a To-Do of either Art (Aufgabe/
  Mitbring-Anfrage) through one „To-Do erstellen“ dialog: the Art choice (chosen option blue
  outlined, no gradient), Titel, a one-line Beschreibung whose placeholder follows the Art, and an
  optional „Fällig bis“ date using `dateTimeFieldHtml`'s `dateOnly` mode. Nobody is assigned on
  creation; switching Art mid-form keeps already-typed values. The creator can later edit Art,
  Titel, Beschreibung and Fälligkeit („To-Do bearbeiten“, `PATCH /api/checklist/tasks/:id`) or
  delete the To-Do until it is done.
  Ordinary tasks always earn 3 Orga points, independent of effort or task content. There is
  no amount picker or separate reward setup, including for admins. The first signed-up helper
  other than the creator receives the reward when the task is completed; direct assignment
  counts, shared assignment batches pay once, and bring-item requests earn no category reward.
  Creator, signed-up helpers and admins can reopen completed tasks and atomically reverse the
  category claim; recompletion restores it rather than adding another reward. Points keep
  accumulating while their display is hidden. Migration 130 adopts unfinished historical tasks
  without an old promise; completed uncredited legacy work stays uncredited. Existing old
  promises retain their original payout path and cannot yet be reopened. The old setup endpoint
  rejects new promises. New rewards never use the old wallet or its budget.
  All To-Dos form one table in one card without a card heading: a toolbar with „To-Do suchen“,
  a sort menu (Fälligkeit, Titel · A–Z, Wer · A–Z), a filter menu (Wer: Alle/Meine/Offen/Unterwegs/
  Erledigt/Von mir erstellt; Art: Alle/Aufgaben/Mitbring-Anfragen) and the compact gradient
  „To-Do erstellen“. The table has no column headers; every row is one line high with the title
  (cut after 40 characters, full in the details), „Wer“ (at most two names plus a muted „+N“, the
  current identity always first and bold, or a muted „offen“), a self-explaining due text
  („Überfällig“, „Fällig heute“, „Fällig morgen“, „Fällig in N Tagen“, „Fällig am TT.MM.“, no
  colour) and one fixed action column. Several people can take over the same To-Do: whoever has
  not yet taken it sees „Übernehmen“ (an optional comment belongs to that person), whoever has
  sees „Abgeben“; both share one width. Once the last person gives it back, it is open again.
  Clicking a row opens a compact detail dialog with the description, Art, „Erstellt von“,
  „Übernommen von“, comments and the due date, plus the share link and the actions „Löschen“, „Bearbeiten“,
  „Abgeben“ and the one gradient next step („Übernehmen“, „Erledigt“ or „Archivieren“). A done
  To-Do stays in the list, muted and struck through, until a participant, the creator or an admin
  archives it; archived To-Dos live in the initially collapsed „Historie“ section whose open state
  survives live re-renders, same as Food orders.
  The „Umfragen“ tab is the event-centric planning surface for free questions such as dates,
  locations, duration or budget. It always uses the active event from the existing top-right
  workspace switcher, including the permanently open „Allgemein“ base event: neither the tab nor
  its create dialog contains a second event picker. Visibility, creation and
  voting all require confirmed participation in that event; being Owner/Admin or merely invited
  never bypasses this boundary. Every confirmed participant may start a poll, while the creator of
  that poll manages its deadline, reminders and rounds. The create dialog uses labelled fields,
  repeatable free-text option rows and four explicit response modes: per-option „Passt / Notfalls
  / Nein“ with unanswered options counted as „offen“, exactly one choice, multiple choices with an optional maximum, or a
  per-option rating from 1 to 5. It never exposes
  a participant picker because the accepted event roster is the single source of truth.
  A rating round uses the shared 0–5 number scale of Vote and Bock/Skill; 0 rejects the option,
  lowers its average like any other value and is counted as „N lehnen ab“ beside it. While
  answering, a chosen 0 is marked „Lehne ich ab“ beside the numbers. The own rating uses the
  blue-to-violet Vote scale with its small fill line below the numbers, empty at 0 and dashed while unrated.
  While the viewer cannot see the interim result, the empty result column is dropped: the answer
  controls sit beside the option name. Each option keeps its title, result bar, voter avatars and
  answers in one horizontal row. Polls fill two columns, read down the left first, only when both
  complete rows fit; otherwise options use the full card width one below another. Phones stack the
  parts within each option.
  The tab adds no own page heading or explanatory subtitle below the Orga tabs because the active
  event is already visible in the top-right workspace switcher. Its compact „Umfrage starten“
  action has no decorative plus sign. The create dialog uses ordinary global text fields, one
  select for the four response modes („Jede Option bewerten“, „Einzelauswahl“, „Mehrfachauswahl“,
  „Bewertung 0 bis 5“) paired with the deadline in one row, and contextual info only beside the
  deadline and the two round settings. The response-mode select is the shared non-searchable app
  select: its list opens below the field in the style of every other dropdown. Every label, the
  options list's included, keeps the same small gap to its field. The Vote start dialog reuses
  the same round settings and field layout, but no response mode (a Vote always rates 0–5). The description starts as one line and grows with its text.
  Each option is one compact row with its name, a link icon that opens the note and link fields, the
  active switch and a remove action; the submit sits right-aligned at the dialog's end. Every free option
  may additionally carry a short note and a validated HTTP-/HTTPS-link. A poll can be marked
  anonymous in the same dialog; this permanently suppresses voter-to-answer mappings. The same
  dialog also offers „Zwischenstand verbergen“, preselected for every response mode including the
  0–5 rating: while such a round is open, only the people who manage it see counts, the leading
  option and the voters, and everyone else sees their own answer alone. The setting belongs to the
  round and is restated, not edited, in „Umfrage bearbeiten“; a follow-up round starts from the
  previous round's choice.
  Each poll is one collapsible card. Its header shows the title and one compact meta line (creator,
  the round from round 2 on, answered count and, while open, the deadline; an ended poll adds its
  winning option with the green „Win“ chip). The creator is the signed-in account that started the
  poll, set from the session on the server; a deleted account leaves the poll without a name, and
  an anonymous poll still names its creator. The TV kiosk shows no polls. An open round shows the viewer's answer state as
  „Deine Antwort fehlt“ or „Beantwortet“; rounds still waiting for the viewer's answer come first
  and start expanded. The creator's compact „Beenden“ (open) or „Neue Runde“ (ended) is a header
  button, while „Stimmen ansehen“, „Bearbeiten“, „Erinnern (N)“, „Wieder öffnen“, „Link kopieren“
  and „Löschen“ remain in the card header while collapsed and share one „Aktion“ menu. A viewer with
  only one of them (typically a member whose only action is „Link kopieren“) gets it as a direct
  button instead. „Link kopieren“ is available to every viewer and copies the short link
  `/u/<pollId>`; opening it (after the login gate if needed) switches to the poll's event and
  highlights the card of the series' newest round, so a link copied before „Neue Runde“ keeps
  working. A deleted poll's link opens Umfragen. Opening one
  poll's menu closes every other poll menu, clicking outside or pressing Escape closes it, and its
  card is raised above later siblings while the menu is open. Earlier rounds live in a nested,
  initially collapsed history with one compact row per round (round, end date, answered count and
  winning option) and a „Details“ button that opens the round's result dialog. Ended polls collect
  in the page's collapsible „Historie“; polls that ended without any answer in any round are not
  listed. Besides the creator, community admins taking part in the event can delete a poll.
  If no current poll exists, „Aktuelle Umfragen“ shows
  „Keine Aktuelle Umfrage“. Choosing the current feasibility answer again clears it
  back to „offen“, which is also the incomplete-response count. Repeated reminders reuse one stable notification-center
  entry per poll and recipient, moving it to the top; automatic sends run 48 hours and 2 hours before
  the deadline. While a round is open, its creator can edit title, description, deadline, option
  notes and links, add options, remove options or disable them. Removing an option
  deletes its votes after confirmation; at least one active option must remain.
  Disabled options and their previous votes remain visible until someone changes
  a single or multiple choice vote; they cannot receive new answers or win the
  recommendation. Changed option notes carry a visible
  „Bearbeitet“ marker directly beside the option title in the poll view, but not in
  the edit dialog. Every option starts active; the unlabeled visual switch in
  its option row can disable and later enable it again. In the edit dialog,
  a disabled option shows a struck-through option name that returns to normal
  immediately when enabled again. The switch's accessible
  name identifies the option. Existing votes remain visible, while
  inactive options no longer show an unanswered count. A new round only copies active options.
  Adding options informs everyone who had already completed the round and makes those responses
  incomplete until the added options have been answered. Removing or disabling a chosen option
  also informs voters whose response thereby became incomplete. Option rows are flat rows: on
  wider screens, the title and note, result bar and counts, voter avatars and response controls
  use fixed columns within each option, including a wide two-column poll. The bar is a soft brand gradient on a
  grey track (Passt blue, Notfalls violet and Nein pink for per-option ratings; blue to violet for
  choices and the 0 to 5 average). On single-row layouts, the complete title/note block,
  bar/count block, avatars and controls are centered between the row separators. Rows have equal top and
  bottom padding and no extra gap between them. The chosen
  answer is outlined in the accent color; single- and multiple-choice controls say „Wählen“ or
  „Ausgewählt“, and „Speichern“ sits in the round's footer beside the response progress. An ended
  round lists its options by result and marks the winner with the green „Win“ chip. These results
  use two columns only when each complete option row fits, filled down the left column before
  continuing at the top right; narrower cards use one column. Place numbers follow the Top 10 presentation; equal results
  share their place, counting prior entries for the next place (`1, 1, 3`). Rating polls compare
  the average, choices their votes, feasibility polls Passt/Notfalls/Nein in their result order.
  Participation and stored option position stabilize the order without separating tied places.
  All first places are gold, the others muted. Visible numbers have accompanying „Platz N“ text
  for screen readers. The voter column stays reserved for empty results,
  so every result bar shares its column's left edge. The passive „Win“ label follows the text
  height in headers and result rows without increasing the gap to the option note. Running rounds use no placement numbers
  and name no leader. A non-anonymous round shows the voters of an option as up to four overlapping
  avatars, left-aligned in their column, followed by the number of remaining voters; a rating round pictures everyone who rated the option, the
  other modes picture the people the option won over. The avatars open the same „Stimmen“ dialog as
  the poll's own action. That dialog is one compact table: a legend numbers the options (with the
  „Win“ chip after a decided round and the average, „N× Passt“ or the vote count on the right), and
  one row per person (alphabetical, avatar and name) has one equally narrow numbered column per
  option, however long the option labels are. Ratings show the number (a 0 as a faded cross named
  „Lehnt ab“, explained once above the table), availability rounds show a
  neutral symbol per answer (bright check for Passt, grey dash for Notfalls, faded cross for Nein,
  explained once above the table and named for assistive technology), choice rounds a check for the
  chosen option. Response timestamps are not shown. The server decides who receives those identities: an anonymous
  poll never exposes them, a round with a hidden interim result exposes them and its counts to its
  managers while it runs, and ending the round publishes both to every participant. The round's
  response mode and settings appear once as small tags above the options; a round that withholds its
  interim result says so there instead of repeating it per option, and
  its option rows keep the same height as a round that shows counts. Progress and
  deadline appear once in the card header, not again above the option rows. A round without a
  deadline simply shows no deadline; automatic deadline reminders apply
  only to dated rounds. Poll re-renders preserve
  the visible card's scroll anchor. Ending a round immediately turns
  its counts into the read-only result overview; there is no separate result-recording action. Event
  cards do not embed or link to poll controls. A poll result changes no event field, schedule revision
  or participation state.
  A future explicit „apply to event“ interaction is outside the current UI.
  „Events & Gruppen“ is reachable by every member, not only by owner/admin, because answering an
  invitation is a personal action. It lists the two workspace kinds in two separate sections —
  „Events“ first, then „Gruppen“ — each with its own create action („Event anlegen“ /
  „Gruppe anlegen“, which preselects that type in the shared dialog), its own empty text and its own
  „Abgesagt“ section and its own „Historie“.
  Creating either kind accepts its creator immediately: the roster row is written in the same
  transaction as the event, so a workspace never exists without its author on it and appears in
  their own switcher at once. They can still withdraw that acceptance like anyone else, under
  the same lock rules.
  What it shows depends on the role: owner/admin receive the full
  management surface — anlegen/bearbeiten, Spiele-Tracking starten/stoppen (the running/stopping button
  carries a tooltip naming the collected data and its purpose; its confirmation repeats the same
  scope sentence) and Teilnehmende einladen/entfernen — while a member gets read-only cards for the events they take
  part in, without the create action or administrative invitation/decline controls; the card
  includes the type badge, event-status badge plus the count and names of accepted
  participants. Cards sort from the earliest start date to the latest; events without a fixed date
  follow the scheduled events.
  A group card drops what a group does not have rather than disabling it: no period line, no
  calendar export, no cost or payment block and no „Spiele-Tracking starten“. „Beenden“
  stays, because it is the one lifecycle step a group shares with an event and the only way to
  retire one created by mistake; an ended group moves into the Gruppen section's „Historie“ and
  reports „Beendet“ instead of its own kind.
  With none of those, a group that carries neither a location nor a note has nothing left for the
  shared information box, so the box is dropped with them instead of framing an empty surface; it
  returns as soon as a location or note is saved. Its edit dialog hides the period for the same
  reason and therefore leaves it optional — a hidden required field would block „Speichern“ with
  nothing visible to correct — exactly as for an event that is still waiting for its date.
  Its roster reads „Mitglieder“ instead of „Teilnehmende“ and its empty state says „Noch keine
  Mitglieder.“ A finished event moves out of the active list into the Events section's own
  „Historie“ (the same collapsible-section pattern as Food orders): it starts collapsed and
  preserves its open state across live re-renders. Pending invitations for the current identity
  lead the active collection in „Events & Gruppen“, before accepted events and sorted by start
  within each answer state. Historie stays chronological regardless of the account's previous
  answer. Invitation cards start expanded and show name, period (or the open-date notice),
  location, note, contribution and payment deadline, with „Eingeladen“ and direct „Zusagen“ /
  „Absagen“ actions (`renderInvitationCard`). Reading never accepts an invitation or changes the
  active workspace. Owner/admin answer their own invitations on their existing management card,
  without a duplicate invitation card. An invitation additionally surfaces as a personal Home
  „Meine To-Dos“ row (see [„Home overview“](navigation-and-account-rules.md#mein-profil-auswertung-und-home)) with
  the same „Absagen“ menu (with or without excuse) and „Zusagen“ as the Events card
  (`ownParticipationAction`); opening the row, like the invitation notification, leads to the
  Events tab with the invitation card in focus (`searchTarget` type `event`). „Mein Profil“ no
  longer lists invitations; it only shows the „Einladung angenommen“ handoff after an answer given
  on Home (`pendingEventInvitations`/`wirePendingInvitationActions` in `events.js`
  keeps the wiring once).  All entry points share `answerPendingInvitation`; answering in Events stays there,
  preserves a stable keyboard focus and opens the accepted card or personal-decline section.
  Every card variant carries the account's
  own answer through `ownParticipationAction`: an „Absagen“ menu with „Absagen“ and, for an event
  still ahead, „Mit Ausrede absagen“ while the server reports `myParticipation.canDecline` (a group
  shows the plain „Absagen“ button), „Zusagen“ while it reports `canAccept`, and otherwise the
  reason in plain words (`lockReason`: recorded payment, running, ended or cancelled event) rather
  than a control that silently disappears. Member and management cards both keep a dedicated
  personal-participation footer. A management card marks its own decline with „Du: Abgesagt“ in
  its header — organizing an event is not the same as attending it, and administrative removal
  in the participant list only removes a roster row, which is a
  different act from answering for oneself.
  Declining is not leaving: for a member the event moves into this tab's own „Abgesagt“
  section — the same collapsible-section pattern as „Historie“, likewise collapsed by default and
  preserving its open state, where it stays as a teaser card with all planning facts, including
  contribution and deadline, and „Zusagen“
  (`renderDeclinedEventCard`). An owner/admin keeps seeing it as a management card instead, since
  that list already holds every event of the group, and it is therefore never listed twice. Only an
  organizer withdrawing the invitation removes the event from someone's app entirely, and that
  removal notifies them unless they had declined themselves. Ending or cancelling the event
  moves every retained invitation (open, accepted or personally declined) into „Historie“.
  Open and declined invitations keep teaser access without participant or payment data; accepted
  participants keep their existing member details. Personal answer actions are replaced by the
  explicit ended/cancelled reason. Closed invitations never appear as actionable invitations on
  Home/Profile or as selectable workspaces. Event
  cards stay in one vertical column at
  phone and laptop widths so payment and participant controls keep enough room. A card has no
  accent rail. Its header is the title with one meta line (type, and while collapsed also period and
  place, then the acceptance count), a „Trackt“ chip only while Tracking runs, and for owner/admin
  the „Aktion“ menu. The open card consists of flat sections that start at the title's left edge:
  „Infos“, then „Abrechnung“ (payment manager) or „Dein Beitrag“ (accepted member), then
  „Teilnehmende“ („Mitglieder“ for a group), and finally the own participation action right-aligned.
  Info rows keep label, value and actions in fixed columns and stack on phones. The collapse toggle
  repeats the header text in its accessible name instead of pointing an `aria-describedby` back into
  itself. Undated events keep „Termin wird noch abgestimmt“. Owner/admin cards expose
  „Bearbeiten“ and the state-dependent Tracking/Beenden/Wieder-starten always inside the one
  „Aktion“ menu, where „Beenden“ keeps its red danger text. There is no PDF
  export. Member Event cards have no organizer actions. „Beenden“ is not one
  of the dated controls: an event whose date is still being polled — or whose period was removed
  again — is exactly the kind that gets abandoned, so it closes like any other workspace, while
  Tracking and „Wieder starten“ stay bound to a fixed period. The period itself stays
  retractable in „Bearbeiten“: both boundaries are cleared together, never only one, and the event
  keeps the lifecycle state it had so the same period can be entered again and Tracking becomes
  available exactly as before. Without a period it cannot be tracked, and everyone invited or
  accepted is told that the date is open again instead of that it moved. A running Tracking refuses the
  removal until it is stopped, because live status and play sessions are attributed through that
  period. Cards in lists with
  multiple events start collapsed, keep their disclosure state through refreshes and preserve keyboard
  focus when toggled. A single event stays expanded without collapse controls. „Infos“ starts with
  „Zeitraum“ (weekday, date and time, joined with „bis“) and „Ort“, the two facts people look up and
  paste by selecting the text, without copy buttons; the place is a link to its stored web URL or else
  to a Google Maps search, without a separate open action. A current event with a complete start/end period offers a
  „Kalender“ menu in the period row with „Google“, „Outlook“ and „Download ics file“; the first two open a
  prefilled web event, while the RFC-5545 `.ics` download covers native and other compatible calendar
  apps. An accepted participant confirms the handoff with the visible checkbox „Eingetragen“ beside
  that menu, because external providers expose no reliable import callback. Once set it stays set and
  is bound to the event's current start/end period, so moving the date asks for confirmation again while
  the participant's acceptance itself deliberately stays valid. The confirmation names the period it
  exported; if the event moved in the meantime, the server rejects it (409) instead of acknowledging
  the new period, and Home's open „Eintragen“ dialog closes with a hint to add the new period. Pending invitations, ended events and
  incomplete periods omit the calendar controls. Until confirmed, an upcoming event is also a row in
  Home's „Meine To-Dos“ whose „Eintragen“ dialog offers the same „Google“, „Outlook“ and „Download ics file“
  and „Eingetragen“. Two-hour and weekly calendar nudges stop after
  confirmation; general one-week and one-day event reminders do not, and a moved period announces
  itself again on its own approach. Those two reminders add one sentence for what the participant
  still has to enter before the start, the same items „Meine To-Dos“ lists: the arrival time (while
  An- & Abreise is enabled and no arrival is entered) and the own skills in the game catalog (while
  Spiele is enabled and a catalog game has no own rating; „nie gespielt“ counts). With nothing open
  the reminder keeps its plain text. The
  account `$t3vYb0y` gets the deliberate Stefan gag: its confirmation opens one additional themed
  safety question, and one week after confirmation it receives one final direct calendar check while
  the event is still upcoming.
  The second deliberate gag of this area is the Ausreden-Generator (`eventExcuses.js`,
  `openExcuseDialog`/`wireEventExcuseActions` in `events.js`). It writes an excuse for whatever
  *other* appointment collides with the event, so no entry ever names the event itself. On an event
  card it is reached through „Absagen“ → „Mit Ausrede absagen“: the dialog switches between
  „Generieren“ (native „Kategorie“ select, the excuse in an editable text field, „Glaubwürdigkeit
  N von 5“, „Neue Ausrede“ and „Kopieren“) and „Eigene“ (an empty text field). „Übernehmen und
  absagen“ asks once more, then declines and stores the trimmed excuse (1 to 300 characters) on the
  participation. Every participant of the event sees it: a declined row shows it shortened, and
  clicking the excuse opens the full text in a dialog. Answering „Zusagen“ again or a new invitation
  removes it. A pending invitation's detail dialog keeps the plain generator as the button „Ausrede“
  beside „Ablehnen“ and „Annehmen“, with only „Neue Ausrede“ and „Kopieren“. The action disappears
  once an event has ended and never appears for a group. Periods inside excuses read „11.09. bis
  13.09.“.
  Every excuse is tagged with
  the absence lengths it fits: a single evening, a two-to-three-day weekend or a longer trip, so a
  three-day LAN never gets an excuse written for one afternoon. Every category stays usable at every
  length — the pool is kept wide enough that no category collapses to a handful of entries for long
  events. An event whose date is still being
  polled receives the date-free subset instead, because its texts cannot fill a period honestly. The
  „Glaubwürdigkeit N von 5“ line is part of the joke and derives from the rendered text itself — length
  plus concrete numbers — since detail is what the whole feature trades on. Event creation and editing may
  add one optional per-person cost plus the same PayPal input as food orders: either an e-mail address
  or a complete HTTPS address on `paypal.me`/`paypal.com`. Cost and PayPal controls reuse the food-order price suffix
  and contextual label layout so both fields stay aligned. Invitation cards disclose that cost
  and its optional deadline before acceptance, without offering payment actions yet. Accepted
  non-creators see only their own contribution and `Noch zu bezahlen`/`Bezahlt` state, the confirmer
  and timestamp of their own payment, plus a personal toggle for recording or correcting it; foreign
  payment states and aggregates are absent from both UI and API payload. A managing non-creator who
  lacks payment-management rights receives only the boolean `paymentLocked` removal guard on roster
  rows, without amount, actor or timestamp; the removal action is disabled until payment is reset. This is
  the sole administrative exception to the foreign-payment privacy rule. „Dein Beitrag“ shows the
  amount and deadline, then the own `Bezahlt` checkbox and, flush right, the PayPal icon button known
  from food orders. The handoff refreshes the event before opening PayPal,
  prefills the EUR amount for PayPal.me, attempts to copy an e-mail recipient for the generic PayPal
  flow and keeps that recipient visible in the confirmation if clipboard access is unavailable. It
  asks „Bezahlt?“ afterwards; only an affirmative answer records the payment.
  A cancelled event offers no member payment actions; existing payment proof
  remains readable. A fresh PayPal handoff check rejects a cancellation, and the server rejects
  every `paid: true` update for cancelled events with 409. Payment managers retain the reset
  control for existing payments so removal guards can still be cleared. The recorded event
  creator instead receives the aggregate overview and the same checkbox-like `Bezahlt` toggle used by
  food orders on every accepted participant row. There is no bulk-payment action. The edit form can also
  record the accommodation's total invoice separately from the fixed contribution per person. The
  creator's payment box compares snapshotted received contributions with that invoice. Confirmed
  payments remain in the received total after a decline or account deactivation; a paid roster row
  cannot be removed until its payment is explicitly reset. If the creator account becomes inactive
  or is deleted, the group owner becomes the payment manager. The box shows the
  current surplus/deficit, the projected result after every accepted person pays and the rounded
  accommodation price per current acceptance; pending and declined invitations never enter that
  per-head calculation. Payment controls keep the reset action visible for an already recorded
  payment even if the current contribution was subsequently cleared, so roster and account-removal
  guards never create a dead end. The card-level list
  includes every invited account; a row names a non-accepted state as muted text („Eingeladen“,
  „Abgesagt“, „Nicht eingeladen“) and the summary separates accepted, still-open and declined
  counts. Member cards show the accepted participants plus declines that left an excuse, and expose
  neither pending identities nor management status. The list is a flat section, not a nested card,
  with one row per person in one column on phones and two columns filled column by column from
  `--bp-lg`. Every row stays one line high; long text is shortened. Owner/admin rows show only the
  controls that apply, right-aligned and ending flush right: a remove icon (disabled while a payment
  is recorded), then `Bezahlt` for an accepted person (payment manager only) or „Einladen“ for a
  declined or uninvited one. The payment proof sits in the `Bezahlt` toggle's tooltip.
  Eligible people without an invitation follow existing roster entries with an Einladen action.
  Ended events omit those uninvited rows. Creating an event opens its card and roster directly;
  there is no separate participant-management dialog. State-specific blockers remain explicit: an ended event shows once that
  new invitations are unavailable, and a paid row disables its removal action until payment is reset.
  An optional date-only payment deadline starts reminders on that day; without one, contributions
  become eligible two hours after acceptance. Further reminders run at most once per rolling two-hour
  window, using durable reminder state independent of push history. Opening a payment reminder
  switches to its event, expands that event, and scrolls to its card.
  The open contribution is also a row in Home's „Meine To-Dos“ from acceptance on (with
  „Bezahlen“ and the „Bezahlt“ marker, „Überfällig“ after the deadline); whoever manages the
  payments sees „Beiträge prüfen“ there while contributions remain open after the deadline.
  TV-Kiosk (Admin's „Broadcast“
  card, not an Orga tab) stays one grouped section but lists only published, non-ended LAN events.
  Groups, drafts, cancelled events and ended events do not appear there. Each listed LAN event has
  its stable `kiosk-<eventId>` username. The event action opens a separate tab
  through a one-use, 60-second handoff. That tab exchanges the handoff for its own event-scoped
  Broadcast token. Each tab stores its token separately; a previously opened Broadcast cannot
  change the event selected by another action. If the handoff expires, the selected account is
  shown in the password form.
  The section leads directly with the shared login password itself (configured or generated once
  on first use — see server/OPERATIONS.md) as one compact label/value/copy-icon row, so admins never
  need server/.env access just to read out a working kiosk login. It has no repeated explanation or
  unscoped login action above the event cards. Each event card provides one primary `Broadcast öffnen`
  action for its event. The standalone page shows a centered account/password card if no
  event-scoped credential is available; this identity never
  becomes a player or a regular app session.

## An- und Abreise

- **Arrival carpools**: the „An- & Abreise“ tab of Orga. The page stacks the card „Meine An- &
  Abreise“ (its „Speichern“ right-aligned at the form's end), the two main cards „Fahrgemeinschaften
  Anreise“ and „Fahrgemeinschaften Abreise“ and the collapsible card „Alle Zeiten“. Each direction
  card carries „Fahrt anlegen“ as its compact primary header action; the action is absent while the
  player already drives or rides in a carpool of that direction, and an empty direction collapses to
  the shared one-row empty card. Carpool cards use two columns from `--bp-md`, but an odd final card
  deliberately keeps one-column width instead of spanning the row; phones stay single-column.
- **Carpool card**: the label with one muted meta line („ab Hamburg · Start 01.10., 08:21 ·
  Ankunft 10:21“) that leaves out unknown values and drops the arrival date when it matches the
  start day. One header action slot: „Eintragen“ for an eligible player while a seat is free,
  „Austragen“ for a passenger and „Bearbeiten“ for the driver (all compact neutral bordered
  buttons). Deleting lives in the driver's edit dialog as a neutral „Löschen“ beside „Speichern“ and
  still asks for confirmation; cancelling it keeps the edit dialog open. The driver row
  comes first with a muted „Fahrer“ label, passengers follow as flat hairline rows and every free
  seat is its own muted „Frei“ row aligned with the names.
- **Alle Zeiten**: starts collapsed with the participant count and keeps its open state across
  live re-renders. Rows list each accepted participant with Ankunft and Abreise (sortable; open
  values read a muted „offen“ and sort last), „mit <Fahrer>“ below a time that comes from someone
  else's carpool and the note as a muted line under the name.
