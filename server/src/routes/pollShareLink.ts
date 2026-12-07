// Short share link for a poll: GET /u/<pollId>.
//
// The full deep link (/?eventId=<event>#eventPolls/<poll>) is long and breaks
// once a new round starts, because the card only carries its newest round id.
// This route turns the short form into that deep link at click time. It is
// deliberately public: the redirect target is the SPA, which shows the login
// gate first and only then checks event participation through the normal API.
// Nothing beyond the event id of an already known poll id leaves the server.

import type { Request, Response } from 'express';
import { getLatestDatePollRound } from '../eventDatePolls';

export const POLL_SHARE_PATH = '/u/:pollId';

const POLL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function pollShareLinkHandler(req: Request, res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  const pollId = String(req.params.pollId ?? '');
  const target = POLL_ID_PATTERN.test(pollId) ? getLatestDatePollRound(pollId) : undefined;
  // A deleted poll or a mistyped link still opens Umfragen instead of an
  // error page; the reader sees the polls that do exist.
  if (!target) {
    res.redirect(302, '/#eventPolls');
    return;
  }
  res.redirect(
    302,
    `/?eventId=${encodeURIComponent(target.eventId)}#eventPolls/${encodeURIComponent(target.pollId)}`,
  );
}
