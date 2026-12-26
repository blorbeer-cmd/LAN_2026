// Short share links ("Link teilen"/"Link kopieren"): one short path per kind.
//
//   /u/<pollId>   Umfrage           /t/<taskId>   To-Do
//   /m/<listId>   Mitbring-Liste    /b/<orderId>  Sammelbestellung
//
// The full deep link (/?eventId=<event>#<view>/<id>) is long, and a poll's
// breaks once a new round starts, because the card only carries its newest
// round id. These routes turn the short form into that deep link at click
// time. They are deliberately public: the redirect target is the SPA, which
// shows the login gate first and only then checks event participation through
// the normal API. Nothing beyond the event id of an already known id leaves
// the server.

import type { Express, Request, Response } from 'express';
import { db } from '../db';
import { getLatestDatePollRound } from '../eventDatePolls';

interface ShareTarget {
  eventId: string | null;
  hash: string;
}

interface ShareLinkKind {
  path: string;
  // Where a deleted entry or a mistyped link lands instead of an error page;
  // the reader sees the entries that do exist.
  fallbackHash: string;
  resolve: (id: string) => ShareTarget | undefined;
}

const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function eventIdFrom(sql: string, id: string): { eventId: string | null } | undefined {
  return db.prepare(sql).get(id) as { eventId: string | null } | undefined;
}

const SHARE_LINK_KINDS: ShareLinkKind[] = [
  {
    path: '/u/:id',
    fallbackHash: '#eventPolls',
    resolve: (id) => {
      const round = getLatestDatePollRound(id);
      return round && { eventId: round.eventId, hash: `#eventPolls/${encodeURIComponent(round.pollId)}` };
    },
  },
  {
    path: '/t/:id',
    fallbackHash: '#checklist',
    resolve: (id) => {
      const task = eventIdFrom(
        "SELECT event_id AS eventId FROM checklist_tasks WHERE id = ? AND status != 'cancelled'",
        id,
      );
      return task && { eventId: task.eventId, hash: `#checklist/${encodeURIComponent(id)}` };
    },
  },
  {
    path: '/m/:id',
    fallbackHash: '#foodOrders',
    resolve: (id) => {
      const list = eventIdFrom('SELECT event_id AS eventId FROM potluck_lists WHERE id = ?', id);
      return list && { eventId: list.eventId, hash: `#foodOrders/potluck/${encodeURIComponent(id)}` };
    },
  },
  {
    path: '/b/:id',
    fallbackHash: '#foodOrders',
    resolve: (id) => {
      const order = eventIdFrom('SELECT event_id AS eventId FROM food_orders WHERE id = ?', id);
      return order && { eventId: order.eventId, hash: `#foodOrders/${encodeURIComponent(id)}` };
    },
  },
];

export function registerShareLinks(app: Express): void {
  for (const kind of SHARE_LINK_KINDS) {
    app.get(kind.path, (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = String(req.params.id ?? '');
      const target = SHARE_ID_PATTERN.test(id) ? kind.resolve(id) : undefined;
      if (!target) {
        res.redirect(302, `/${kind.fallbackHash}`);
        return;
      }
      const query = target.eventId ? `?eventId=${encodeURIComponent(target.eventId)}` : '';
      res.redirect(302, `/${query}${target.hash}`);
    });
  }
}
